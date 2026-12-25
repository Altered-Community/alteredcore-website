import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Service, effect, inject, signal, untracked } from '@angular/core';
import { EMPTY, Observable, Subject, catchError, defer, expand, map, reduce, switchMap, tap, throwError } from 'rxjs';
import { AuthSession } from '../../../core/host/auth-session';
import { HostService } from '../../../core/host/host.service';
import type { FormatRules } from './format-rules';
import { deckApiUrl } from '../../../core/http/deck-api-url';
import { uiLocale } from '../../../core/i18n/locale-state';
import { canonicalOf } from './card-suggestions';
import { expand as expandPrints, isPinnedPrint, printKey, runs } from './deck-prints';
import type { AltArtOverrides, Deck, DeckWrite, PrintQuantity } from './models';

/** Builds the PATCH payload that increments or appends one copy of `cardRef` while preserving `altArtOverrides`. */
export function buildAddCardPatch(deck: Deck, cardRef: string): Partial<DeckWrite> {
  const normalize = (lines: readonly { cardReference?: string; quantity?: number }[] | null | undefined) =>
    (lines ?? [])
      .filter(
        (l): l is { cardReference: string; quantity: number } =>
          typeof l?.cardReference === 'string' && l.cardReference !== '' && Math.round(l.quantity ?? 0) > 0,
      )
      .map((l) => ({ cardReference: l.cardReference, quantity: Math.round(l.quantity) }));

  const canonical = normalize(deck.canonicalCards);
  let deckCards: { cardReference: string; quantity: number }[];
  let altArtOverrides: AltArtOverrides | null = null;

  if (canonical.length > 0) {
    deckCards = canonical;
    if (deck.altArtOverrides != null) {
      const cardsCopy: Record<string, PrintQuantity[]> = {};
      for (const [k, v] of Object.entries(deck.altArtOverrides.cards ?? {})) {
        cardsCopy[k] = v.map((r) => ({ reference: r.reference, quantity: r.quantity }));
      }
      altArtOverrides = {
        cards: cardsCopy,
        tokens: Array.isArray(deck.altArtOverrides.tokens)
          ? deck.altArtOverrides.tokens.map((t) => ({ reference: t.reference, quantity: t.quantity }))
          : [],
      };
    }
    const targetKey = printKey(cardRef);
    const existing = deckCards.find((line) => printKey(line.cardReference) === targetKey);
    let canonRef: string;
    if (existing) {
      existing.quantity += 1;
      canonRef = existing.cardReference;
    } else {
      canonRef = canonicalOf(cardRef);
      deckCards.push({ cardReference: canonRef, quantity: 1 });
    }
    if (isPinnedPrint(cardRef, canonRef)) {
      altArtOverrides ??= { cards: {}, tokens: [] };
      const cards = altArtOverrides.cards ?? (altArtOverrides.cards = {});
      cards[canonRef] = runs([...expandPrints(cards[canonRef]), cardRef]);
    }
  } else {
    const prints = normalize(deck.cards);
    deckCards = prints.length > 0 ? prints : normalize(deck.deckCards);
    const existing = deckCards.find((line) => line.cardReference === cardRef);
    if (existing) existing.quantity += 1;
    else deckCards.push({ cardReference: cardRef, quantity: 1 });
  }

  const patch: Partial<DeckWrite> = { deckCards };
  if (altArtOverrides !== null) patch.altArtOverrides = altArtOverrides;
  return patch;
}

export interface PublicDeckQuery {
  page?: number;
  itemsPerPage?: number;
  name?: string;
  faction?: string;
  /** Hero reference (the API matches its base and promo prints). */
  hero?: string;
  format?: string;
  /** Canonical reference of a card the deck holds (exact match on the decks API's stored references). */
  cardReference?: string;
  /** Optional legality filter forwarded as `legal=true|false` to `GET /api/decks/public` (`WND-047`). */
  legal?: boolean;
  /**
   * Which decks: without it the API lists the deckbuilders' decks only (`user`); `tournament`: the decks imported from
   * the BGA tournament lists only; `all`: both.
   */
  source?: 'user' | 'tournament' | 'all';
  order?: 'updatedAt' | 'createdAt' | 'name' | 'upvoteCount' | 'viewCount';
  /** Direction of `order`: ascending for `name`, descending otherwise when absent. */
  dir?: 'asc' | 'desc';
}

export interface PublicDeckPage {
  member: Deck[];
  totalItems: number;
  currentPage: number;
  lastPage: number;
}

/** A hero that has public decks (`GET /api/decks/public/heroes`). */
export interface PublicDeckHero {
  reference: string;
  name: string;
  imagePath?: string | null;
}

export interface DeckUpvote {
  upvoteCount: number;
  hasUpvoted: boolean;
}

@Service()
export class DecksApiService {
  private readonly http = inject(HttpClient);
  private readonly host = inject(HostService);
  private readonly auth = inject(AuthSession);
  private readonly deckMutatedSubject = new Subject<string>();
  /** Emits a deck ID whenever a deck is mutated externally (e.g. `addCardToDeck`, `create`, `delete`). */
  readonly deckMutated$ = this.deckMutatedSubject.asObservable();
  /** Deck IDs created by the current authenticated user in this tab. */
  private readonly createdIdsState = signal<ReadonlySet<string>>(new Set());
  readonly createdIds = this.createdIdsState.asReadonly();
  private lastAuthUser: string | null | undefined = undefined;

  constructor() {
    effect(() => {
      const user = this.auth.isLoggedIn() ? this.auth.username() : null;
      untracked(() => {
        if (this.lastAuthUser !== undefined && this.lastAuthUser !== user) {
          this.createdIdsState.set(new Set());
        }
        this.lastAuthUser = user;
      });
    });
  }

  get baseUrl(): string {
    return this.host.decksApiUrl();
  }

  notifyMutated(id: string): void {
    this.deckMutatedSubject.next(id);
  }

  private missingBaseError<T>(): Observable<T> {
    return throwError(() => new Error('Decks API not configured'));
  }

  /**
   * Ids of the caller's decks, to tell whether a deck is theirs. On the site, from the endpoint `my-deck-ids`,
   * which reads the account list server side and sends the ids only: `GET /api/decks` sends every deck of the
   * account in full, unpaginated (docs/api-limitations/decks-api.md), seconds of download on a slow network for a
   * large account. Elsewhere, or when the endpoint fails, from that list.
   */
  mineIds(): Observable<Set<string>> {
    const fromList = defer(() => this.listMine(1, 1000)).pipe(
      map((body) => new Set((Array.isArray(body) ? body : (body.member ?? [])).map((d) => d.id))),
    );
    if (!this.host.siteApi()) return fromList;
    const url = this.host.siteUrl('/api/rebuilder/my-deck-ids');
    return this.http.get<{ ids?: unknown }>(url, { headers: new HttpHeaders({ Accept: 'application/json' }) }).pipe(
      map((body) => {
        const ids = body?.ids;
        if (!Array.isArray(ids)) throw new Error('my-deck-ids: no ids');
        return new Set(ids.filter((id): id is string => typeof id === 'string'));
      }),
      catchError(() => fromList),
    );
  }

  listMine(page = 1, itemsPerPage = 30): Observable<Deck[] | { member: Deck[] }> {
    if (!this.baseUrl) return this.missingBaseError();
    return this.http.get<Deck[] | { member: Deck[] }>(`${this.baseUrl}/api/decks`, {
      headers: this.headers(),
      params: {
        page,
        itemsPerPage,
        'order[updatedAt]': 'desc',
        locale: uiLocale(),
      },
    });
  }

  /**
   * Every deck of the caller: `listMine` page after page until a page comes back shorter than
   * `itemsPerPage` (or empty), at most `maxPages` requests. `GET /api/decks` ignores `page` and
   * `itemsPerPage` today and returns every deck at once: a page longer than `itemsPerPage`, or one
   * that brings no new deck, ends the loop (each further request would return the same decks).
   */
  listAllMine(itemsPerPage = 100, maxPages = 50): Observable<Deck[]> {
    return defer(() => {
      const seen = new Set<string>();
      const fetch = (page: number) =>
        this.listMine(page, itemsPerPage).pipe(
          map((body) => {
            const decks = Array.isArray(body) ? body : (body.member ?? []);
            const fresh = decks.filter((d) => !seen.has(d.id)).length;
            decks.forEach((d) => seen.add(d.id));
            return { page, decks, last: decks.length !== itemsPerPage || fresh === 0 };
          }),
        );
      return fetch(1).pipe(
        expand(({ page, last }) => (last || page >= maxPages ? EMPTY : fetch(page + 1))),
        reduce((all: Deck[], { decks }) => [...all, ...decks], []),
        map((all) => [...new Map(all.map((d) => [d.id, d])).values()]),
      );
    });
  }

  /**
   * `GET /api/decks/public` is anonymous; when signed in through the site relay, each deck's `hasUpvoted` reflects the caller.
   */
  listPublic(query: PublicDeckQuery = {}): Observable<PublicDeckPage> {
    if (!this.baseUrl) return this.missingBaseError();
    const params: Record<string, string | number> = {
      page: query.page ?? 1,
      itemsPerPage: query.itemsPerPage ?? 30,
      locale: uiLocale(),
    };
    if (query.name) params['name'] = query.name;
    if (query.faction) params['faction'] = query.faction;
    if (query.hero) params['hero'] = query.hero;
    if (query.format) params['format'] = query.format;
    if (query.cardReference) params['cardReference'] = query.cardReference;
    if (query.legal !== undefined) params['legal'] = query.legal ? 'true' : 'false';
    if (query.source) params['source'] = query.source;
    if (query.order) params[`order[${query.order}]`] = query.dir ?? (query.order === 'name' ? 'asc' : 'desc');
    return this.http.get<PublicDeckPage>(`${this.baseUrl}/api/decks/public`, { headers: this.headers(), params });
  }

  /** Heroes of the public decks, for the hero filter of the community tab (anonymous). */
  publicHeroes(locale = 'en'): Observable<PublicDeckHero[]> {
    if (!this.baseUrl) return this.missingBaseError();
    return this.http
      .get<PublicDeckHero[]>(`${this.baseUrl}/api/decks/public/heroes`, { headers: new HttpHeaders({ Accept: 'application/json' }), params: { locale } })
      .pipe(map((heroes) => (Array.isArray(heroes) ? heroes : [])));
  }

  /** Formats and their rules (anonymous), hidden ones included (`test`, for the BGA test team). */
  formats(): Observable<FormatRules[]> {
    if (!this.baseUrl) return this.missingBaseError();
    return this.http
      .get<FormatRules[]>(`${this.baseUrl}/api/formats`, { headers: new HttpHeaders({ Accept: 'application/json' }), params: { hiddenFormats: 'true' } })
      .pipe(map((list) => (Array.isArray(list) ? list : [])));
  }

  /**
   * Public decks are readable anonymously by UUID; private ones need the owner's session. `locale`: card names and the
   * legality messages (`errors`).
   */
  get(id: string, locale: string = uiLocale()): Observable<Deck> {
    if (!this.baseUrl) return this.missingBaseError();
    const [url, query] = deckApiUrl(this.baseUrl, id, locale).split('?');
    return this.http.get<Deck>(url, {
      headers: this.headers(),
      params: new HttpParams({ fromString: query }),
    });
  }

  /** Toggles the caller's like on a public deck (401 when signed out). */
  upvote(id: string): Observable<DeckUpvote> {
    if (!this.baseUrl) return this.missingBaseError();
    return this.http.post<DeckUpvote>(`${this.baseUrl}/api/decks/${encodeURIComponent(id)}/upvote`, {}, {
      headers: this.headers(),
    });
  }

  /** The answer's legality messages (`errors`) are in the interface language. */
  create(body: DeckWrite): Observable<Deck> {
    if (!this.baseUrl) return this.missingBaseError();
    return this.http
      .post<Deck>(`${this.baseUrl}/api/decks`, body, {
        headers: this.headers(),
        params: { locale: uiLocale() },
      })
      .pipe(
        tap((created) => {
          if (created?.id) {
            this.createdIdsState.update((ids) => new Set([...ids, created.id]));
            this.deckMutatedSubject.next(created.id);
          }
        }),
      );
  }

  /**
   * `keepalive`: the request outlives the page (tab closed, site link followed), like `sendBeacon`
   * but through the same client, so it keeps the relay's CSRF header. The answer's
   * legality messages (`errors`) are in the interface language.
   */
  patch(id: string, body: Partial<DeckWrite>, options: { keepalive?: boolean } = {}): Observable<Deck> {
    if (!this.baseUrl) return this.missingBaseError();
    return this.http.patch<Deck>(`${this.baseUrl}/api/decks/${encodeURIComponent(id)}`, body, {
      headers: this.headers(true),
      params: { locale: uiLocale() },
      keepalive: !!options.keepalive,
    });
  }

  delete(id: string): Observable<void> {
    if (!this.baseUrl) return this.missingBaseError();
    return this.http
      .delete<void>(`${this.baseUrl}/api/decks/${encodeURIComponent(id)}`, {
        headers: this.headers(),
      })
      .pipe(
        tap(() => {
          this.createdIdsState.update((ids) => {
            if (!ids.has(id)) return ids;
            const next = new Set(ids);
            next.delete(id);
            return next;
          });
          this.deckMutatedSubject.next(id);
        }),
      );
  }

  /** Appends one copy of `cardRef` to `deckId` directly via GET + PATCH on the decks service relay. */
  addCardToDeck(deckId: string, cardRef: string): Observable<void> {
    if (!this.baseUrl) return this.missingBaseError();
    return this.get(deckId).pipe(
      switchMap((deck) => this.patch(deckId, buildAddCardPatch(deck, cardRef))),
      tap(() => this.deckMutatedSubject.next(deckId)),
      map(() => undefined),
    );
  }

  private headers(mergePatch = false): HttpHeaders {
    let h = new HttpHeaders({ Accept: 'application/json' });
    if (mergePatch) h = h.set('Content-Type', 'application/merge-patch+json');
    return h;
  }
}
