import { HttpClient, HttpErrorResponse, HttpHeaders, HttpParams } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable, catchError, finalize, forkJoin, from, map, mergeMap, of, shareReplay, switchMap, tap, throwError, toArray } from 'rxjs';
import { isUniqueInstanceReference } from '@ac/card-renderer/cdn';
import { LruCache } from '../../../core/lru-cache';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { cardLocale } from '../../../core/i18n/locale.service';
import { CommonCardBaselineService } from '../../../ui/metier/rendered-card/common-card-baseline.service';
import {
  fromV2Text,
  groupHeroesFromV2,
  normalizeCollection,
  normalizeLoreEntries,
  normalizeSiblingPrint,
  toAbilityRefs,
  toCard,
  toHeroGroup,
  unwrapLangArray,
  type CardGroupDetails,
  type CardGroupPrint,
  type CardGroupsDetailsResponse,
  type CardV2,
  type EffectsResponse,
  type FrontierSeason,
  type RawCardGroup,
  type RawSiblingCardGroup,
  type SearchResponse,
  NO_CONDITION,
} from './card-catalog-normalize';
import {
  buildEffectsFilteredParams,
  buildLegacyCardsSearchParams,
  buildUnifiedSearchParams,
  matchesExactRefConstraints,
  type AbilityKind,
  type EffectSlot,
} from './card-catalog-query';
import type { AbilityRef } from './card-filters';
import { type CardSuggestion, looksLikeCollectorNumber, looksLikeReference, toSuggestions } from './card-suggestions';
import { cardNeedsHydration, uniqueNeedsPrintedEffect } from './deck-view';
import type { Card, CardCollection, CardSearchParams, EffectFilterBlock, HeroGroup, Locale } from './models';
import { localizedText } from './models';

export type { HeroGroup } from './models';
export type { AbilityKind, EffectSlot } from './card-catalog-query';
export { buildEffectsFilteredParams, buildLegacyCardsSearchParams, buildUnifiedSearchParams, effectMatchCounts } from './card-catalog-query';
export type {
  CardGroupDetails,
  CardGroupLore,
  CardGroupLoreElement,
  CardGroupPrint,
  CardGroupRuling,
  FrontierSeason,
} from './card-catalog-normalize';
export { effectTypeRank, NO_CONDITION, toAbilityRefs, toCard } from './card-catalog-normalize';

/** Level of inline rules reminders requested from CardApi (`printed` = physical card default). */
export type ReminderMode = 'printed' | 'beginner' | 'expert';

/** Pages kept in memory, least recently used first out (a search page is ~90 KB of JSON). */
const SEARCH_CACHE_SIZE = 80;
/** Hydrated Unique card faces kept in memory per session (LRU cap). */
const FACES_CACHE_SIZE = 2000;
/** Maximum references sent in a single V2 or legacy batch request. */
const BATCH_CHUNK_SIZE = 200;
/** Maximum parallel batch requests in flight at once. */
const BATCH_CONCURRENCY = 4;
/** Defensive page cap for hero listing pagination. */
const MAX_HERO_PAGES = 20;
/** Unified search pages are replayed for at most this long, so a (un)publication shows up within a minute. */
const UNIFIED_CACHE_TTL_MS = 60_000;

/**
 * Single deep card catalog boundary for Re:Builder.
 *
 * Uses `uniques-search-api` (`/api/v2/search`, `/api/v2/card/{ref}`, `/api/v2/effects`,
 * `/api/v2/effects/filtered`, `/api/v2/search/facets`, `/api/v2/artists`) as primary backend
 * and isolates legacy `cards-api` (`/api/cards`, `/api/cards/batch`, `/api/card_groups`)
 * behind internal fallback adapters when `uniquesApiUrl` is unconfigured or missing a print.
 */
@Service()
export class CardCatalogService {
  private readonly http = inject(HttpClient);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly commonBaseline = inject(CommonCardBaselineService);

  get baseUrl(): string {
    return this.bootstrap.uniquesApiUrl();
  }

  get legacyBaseUrl(): string {
    return this.bootstrap.cardsApiUrl();
  }

  get cardApiBaseUrl(): string {
    return this.bootstrap.cardApiUrl();
  }

  private readonly unifiedCache = new LruCache<string, Observable<CardCollection>>(SEARCH_CACHE_SIZE, UNIFIED_CACHE_TTL_MS);
  /** In-flight `byReference()` requests keyed by `norm|locale|reminders`, shared between concurrent callers. */
  private readonly byReferenceInFlight = new Map<string, Observable<Card>>();
  private readonly legacyCache = new LruCache<string, Observable<CardCollection>>(SEARCH_CACHE_SIZE);
  private readonly facetsCache = new LruCache<string, Observable<Record<string, number> | null>>(SEARCH_CACHE_SIZE);
  private effects$?: Observable<EffectsResponse>;
  private artists$?: Observable<string[]>;
  private heroes$?: Observable<HeroGroup[]>;
  /** Unique faces fetched this session, by `locale|reference` (bounded LRU). */
  private readonly faces = new LruCache<string, Card>(FACES_CACHE_SIZE);
  /** In-flight `uniqueFaces()` batch requests keyed by `locale|sortedRefs`. */
  private readonly facesInFlight = new Map<string, Observable<Map<string, Card>>>();

  /** True when the unified search API (`uniquesApiUrl`) is configured. */
  get supportsUnified(): boolean {
    return !!this.baseUrl;
  }

  /**
   * Unified card search (`GET /api/v2/search`, page-based), falling back to legacy `/api/cards`
   * when `uniquesApiUrl` is unconfigured or fails with a 5xx / network error. Pages already
   * fetched this session are replayed; errors are not cached.
   */
  search(params: CardSearchParams): Observable<CardCollection> {
    if (!this.baseUrl) return this.searchLegacy(params);

    const page = params.page ?? 1;
    const limit = params.itemsPerPage ?? 36;
    const q = params.q?.trim();
    if (q && looksLikeReference(q)) {
      if (page > 1) return of({ member: [], totalItems: 0, currentPage: page, itemsPerPage: limit, lastPage: 1 });
      return this.byReferenceV2OrEmpty(q, params.format).pipe(
        map((cards) => {
          const filtered = cards.filter((c) => matchesExactRefConstraints(c, params));
          return { member: filtered, totalItems: filtered.length, currentPage: page, itemsPerPage: limit, lastPage: 1 };
        }),
        catchError((err: unknown) => {
          if (this.shouldFallbackFromUnified(err)) {
            return this.searchLegacy(params);
          }
          return throwError(() => err);
        }),
      );
    }

    const hp = buildUnifiedSearchParams(params);
    const key = hp.toString();
    const hit = this.unifiedCache.get(key);
    if (hit) return hit;

    const page$ = this.http.get<SearchResponse>(`${this.baseUrl}/api/v2/search`, { params: hp }).pipe(
      map((body): CardCollection => {
        const member = (body.cards ?? []).map(toCard);
        this.commonBaseline.seedMany(member);
        const totalItems = body.iter?.total ?? member.length;
        const lastPage = Math.max(1, Math.ceil(totalItems / Math.max(1, limit)));
        return { member, totalItems, currentPage: page, itemsPerPage: limit, lastPage };
      }),
      catchError((err: unknown) => {
        this.unifiedCache.delete(key);
        if (this.shouldFallbackFromUnified(err)) {
          return this.searchLegacy(params);
        }
        return throwError(() => err);
      }),
      shareReplay({ bufferSize: 1, refCount: true }),
    );
    this.unifiedCache.set(key, page$);
    return page$;
  }

  /**
   * Fetch a single Unique or non-Unique card by reference (CardApi first per PR #218, `/api/v2/card/{ref}` fallback).
   * Non-Unique `404` and `400` from CardApi are authoritative and propagate (no SearchApi retry);
   * any other failure, or any failure on a Unique instance (`_U_<serial>`), falls back to SearchApi.
   * Concurrent identical calls share a single request.
   */
  byReference(reference: string, locale = 'en', reminders: ReminderMode = 'printed'): Observable<Card> {
    const norm = reference.trim().toUpperCase();
    const key = `${norm}|${locale}|${reminders}`;
    const inFlight = this.byReferenceInFlight.get(key);
    if (inFlight) return inFlight;
    const request$ = this.fetchByReference(norm, locale, reminders).pipe(
      tap((card) => this.commonBaseline.seed(card, locale)),
      finalize(() => this.byReferenceInFlight.delete(key)),
      shareReplay({ bufferSize: 1, refCount: true }),
    );
    this.byReferenceInFlight.set(key, request$);
    return request$;
  }

  private fetchByReference(norm: string, locale: string, reminders: ReminderMode): Observable<Card> {
    if (!this.cardApiBaseUrl && !this.baseUrl) {
      return throwError(() => new Error('No card API configured'));
    }
    const unified$ = (): Observable<Card> =>
      this.http.get<CardV2>(`${this.baseUrl}/api/v2/card/${encodeURIComponent(norm)}`).pipe(map(toCard));
    if (!this.cardApiBaseUrl && this.baseUrl) return unified$();
    const params: Record<string, string> = { locale };
    if (reminders !== 'printed') params['reminders'] = reminders;
    const cardApi$ = this.http.get<Card>(`${this.cardApiBaseUrl}/api/cards/reference/${encodeURIComponent(norm)}`, { params });
    if (!this.baseUrl) return cardApi$;
    return cardApi$.pipe(
      catchError((err: unknown) => {
        if (
          !isUniqueInstanceReference(norm) &&
          err instanceof HttpErrorResponse &&
          (err.status === 404 || err.status === 400)
        ) {
          return throwError(() => err);
        }
        return unified$();
      }),
    );
  }

  /**
   * Hydrate Unique and non-Unique cards by reference via `POST /api/v2/search` in chunks of 200,
   * falling back to legacy `POST /api/cards/batch` only for references missing from the unified index.
   */
  batch(references: string[], locale = 'en'): Observable<Card[]> {
    const refs = [...new Set(references.map((r) => r.trim().toUpperCase()).filter(Boolean))];
    if (!refs.length) return of([]);
    if (!this.baseUrl) return this.batchFromLegacy(refs, locale);

    return this.searchBatchV2(refs).pipe(
      switchMap((found) => {
        const seen = new Set(found.map((c) => c.reference));
        const missing = refs.filter((r) => !seen.has(r));
        if (!missing.length) return of(found);
        return this.batchFromLegacy(missing, locale).pipe(
          map((rest) => [...found, ...rest]),
          catchError(() => of(found)),
        );
      }),
      catchError(() => this.batchFromLegacy(refs, locale)),
      tap((cards) => this.commonBaseline.seedMany(cards, locale)),
    );
  }

  /**
   * Faces of the Uniques in `cards` missing their printed effect (`uniqueNeedsPrintedEffect`),
   * cached for the session by `locale|reference`.
   */
  uniqueFaces(cards: Card[]): Observable<Map<string, Card>> {
    return this.fetchFaces(cards.filter(uniqueNeedsPrintedEffect));
  }

  /**
   * Metadata and Expert/printed faces for any cards (unique or non-unique) missing type, name,
   * or effect text (`cardNeedsHydration`), cached for the session by `locale|reference`.
   */
  hydrateCards(cards: Card[]): Observable<Map<string, Card>> {
    if (!this.baseUrl && !this.cardApiBaseUrl) return of(new Map());
    return this.fetchFaces(cards.filter(cardNeedsHydration));
  }

  private fetchFaces(targets: readonly Card[]): Observable<Map<string, Card>> {
    const locale = cardLocale();
    const rawRefs = [...new Set(targets.map((c) => c.reference).filter(Boolean))];
    const normalized = rawRefs.map((raw) => ({ raw, norm: raw.trim().toUpperCase() }));
    const known = () => {
      const out = new Map<string, Card>();
      for (const { raw, norm } of normalized) {
        const hit = this.faces.get(`${locale}|${norm}`);
        if (hit) out.set(raw, hit);
      }
      return out;
    };
    const missing = [...new Set(normalized.filter(({ norm }) => !this.faces.has(`${locale}|${norm}`)).map(({ norm }) => norm))];
    if (!missing.length) return of(known());
    const flightKey = `${locale}|${missing.slice().sort().join(',')}`;
    let batch$ = this.facesInFlight.get(flightKey);
    if (!batch$) {
      batch$ = this.batch(missing, locale).pipe(
        map((full) => {
          const fetched = new Map<string, Card>();
          for (const c of full) {
            const norm = c.reference.trim().toUpperCase();
            this.faces.set(`${locale}|${norm}`, c);
            fetched.set(norm, c);
          }
          return fetched;
        }),
        catchError(() => of(new Map<string, Card>())),
        finalize(() => this.facesInFlight.delete(flightKey)),
        shareReplay({ bufferSize: 1, refCount: true }),
      );
      this.facesInFlight.set(flightKey, batch$);
    }
    return batch$.pipe(map(() => known()));
  }

  /** All heroes (36 groups), cached for the session (primary `/api/v2/search?cardType[]=HERO`, CardApi fallback). */
  heroes(): Observable<HeroGroup[]> {
    const cardApi$ = this.http
      .get<{ member: RawCardGroup[] }>(`${this.cardApiBaseUrl}/api/card_groups`, {
        params: { cardType: 'HERO', itemsPerPage: 100 },
      })
      .pipe(map((body) => (body.member ?? []).map(toHeroGroup).filter((h): h is HeroGroup => !!h)));

    const source$ = this.baseUrl ? this.heroesFromV2().pipe(catchError(() => cardApi$)) : cardApi$;
    this.heroes$ ??= source$.pipe(
      catchError((err: unknown) => {
        this.heroes$ = undefined;
        return throwError(() => err);
      }),
      shareReplay(1),
    );
    return this.heroes$;
  }

  /** Rulings, lore entries, and sibling prints of a card's group (`GET /api/card_groups`). */
  groupDetails(reference: string, lang: string = cardLocale()): Observable<CardGroupDetails> {
    if (!this.cardApiBaseUrl || !reference) return of({ rulings: [], lore: [], prints: [] });
    return this.http
      .get<CardGroupsDetailsResponse>(`${this.cardApiBaseUrl}/api/card_groups`, {
        params: { 'cards.reference': reference, itemsPerPage: '1' },
      })
      .pipe(
        map((resp) => {
          const g = resp.member?.[0];
          const rulings = unwrapLangArray(g?.cardRulings, lang).map((r) => ({
            ...(r.id !== undefined ? { id: r.id } : {}),
            ...(r.question !== undefined ? { question: r.question } : {}),
            ...(r.answer !== undefined ? { answer: r.answer } : {}),
            ...(r.rulingDate !== undefined ? { rulingDate: r.rulingDate } : {}),
            ...(r.createdAt !== undefined ? { createdAt: r.createdAt } : {}),
          }));
          const lore = normalizeLoreEntries(unwrapLangArray(g?.loreEntries, lang));
          return {
            rulings,
            lore,
            prints: g?.cards ?? [],
          };
        }),
        catchError(() => of({ rulings: [], lore: [], prints: [] })),
      );
  }

  /**
   * Non-Unique sibling prints sharing `name` (in `lang`) and `factionCode` across sets/rarities/variations
   * (`GET /api/card_groups`), excluding `UNIQUE` groups and 3-digit serialized prints.
   */
  siblingPrints(name: string, factionCode: string, lang: string = cardLocale()): Observable<CardGroupPrint[]> {
    const trimmedName = name.trim();
    if (!this.cardApiBaseUrl || !trimmedName) return of([]);
    let params = new HttpParams().set(`name[${lang}]`, trimmedName).set('itemsPerPage', '20');
    if (factionCode) params = params.append('faction.code[]', factionCode);
    return this.http.get<{ member?: RawSiblingCardGroup[] }>(`${this.cardApiBaseUrl}/api/card_groups`, { params }).pipe(
      map((resp) => {
        const out: CardGroupPrint[] = [];
        const seen = new Set<string>();
        for (const cg of resp.member ?? []) {
          const groupName = localizedText(cg.name, lang);
          if (groupName !== trimmedName) continue;
          if (cg.rarity?.reference?.toUpperCase() === 'UNIQUE') continue;
          for (const c of cg.cards ?? []) {
            if (!c.reference || seen.has(c.reference)) continue;
            if (/_(C|R1|R2|E)_(\d{3,}|XXX)$/i.test(c.reference)) continue;
            seen.add(c.reference);
            out.push(normalizeSiblingPrint(c, cg.rarity));
          }
        }
        return out;
      }),
      catchError(() => of([])),
    );
  }

  /**
   * Frontier seasons whose pool held this Unique (`GET /api/formats/frontier/seasons/unique/{ref}`),
   * oldest first, or `null` when CardApi is unconfigured/unreachable.
   */
  frontierSeasons(reference: string): Observable<FrontierSeason[] | null> {
    if (!this.cardApiBaseUrl || !reference) return of(null);
    return this.http
      .get<{ seasons?: FrontierSeason[] }>(
        `${this.cardApiBaseUrl}/api/formats/frontier/seasons/unique/${encodeURIComponent(reference)}`,
      )
      .pipe(
        map((res) => (Array.isArray(res?.seasons) ? res.seasons : null)),
        catchError(() => of(null)),
      );
  }

  /** Cards per subtype for a search query (`GET /api/v2/search/facets`), LRU cached. */
  subtypeFacets(params: HttpParams): Observable<Record<string, number> | null> {
    if (!this.baseUrl) return of(null);
    const key = params.toString();
    const hit = this.facetsCache.get(key);
    if (hit) return hit;

    const facets$ = this.http.get<{ subTypes?: Record<string, number> }>(`${this.baseUrl}/api/v2/search/facets`, { params }).pipe(
      map((res) => res.subTypes ?? {}),
      catchError(() => {
        this.facetsCache.delete(key);
        return of(null);
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    this.facetsCache.set(key, facets$);
    return facets$;
  }

  /** Every artist of the catalog (`GET /api/v2/artists`), once per session. */
  artists(): Observable<string[]> {
    if (!this.baseUrl) return of([]);
    this.artists$ ??= this.http.get<{ artists?: string[] }>(`${this.baseUrl}/api/v2/artists`).pipe(
      map((res) => (res.artists ?? []).filter((a) => !!a?.trim())),
      catchError((err: unknown) => {
        this.artists$ = undefined;
        return throwError(() => err);
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    return this.artists$.pipe(catchError(() => of([])));
  }

  /** Trigger / condition / effect vocabularies from `GET /api/v2/effects` (main or echo/support). */
  abilities(kind: AbilityKind, support = false): Observable<AbilityRef[]> {
    if (!this.baseUrl) return of([]);
    this.effects$ ??= this.http.get<EffectsResponse>(`${this.baseUrl}/api/v2/effects`).pipe(
      catchError((err: unknown) => {
        this.effects$ = undefined;
        return throwError(() => err);
      }),
      shareReplay(1),
    );
    return this.effects$.pipe(
      map((body) => {
        const rows = (kind === 'triggers' ? body.triggers : kind === 'conditions' ? body.conditions : body.output) ?? [];
        return toAbilityRefs(
          rows
            .filter((r) => (support ? r.isEcho === true : r.isMain !== false))
            .map((r) => ({ alteredId: r.idGd, text: fromV2Text(r.text) ?? {}, spellOnly: r.spellOnly, cardTypes: r.cardTypes })),
          kind === 'conditions' ? NO_CONDITION : undefined,
        );
      }),
    );
  }

  /**
   * Ids of `kind` that still give a matching card once set in `block` at `slot` of `params`.
   * Accepts the single unified `CardSearchParams` query shape.
   */
  narrowAbilities(params: CardSearchParams, slot: EffectSlot, block: EffectFilterBlock, kind: AbilityKind): Observable<Set<number>> {
    if (!this.baseUrl) return of(new Set<number>());
    const hp = buildEffectsFilteredParams(params, slot, block, kind);
    return this.http
      .get<{ idGds?: number[] }>(`${this.baseUrl}/api/v2/effects/filtered`, { params: hp })
      .pipe(map((res) => new Set(res.idGds ?? [])));
  }

  /** Card suggestions for the community deck filter (`GET /api/v2/search`). */
  suggestCards(query: string, locale: Locale, limit = 12): Observable<CardSuggestion[]> {
    const q = query.trim();
    if (!q || !this.baseUrl) return of([]);
    const url = `${this.baseUrl}/api/v2/search`;
    const byName = () =>
      this.http
        .get<SearchResponse>(url, {
          params: new HttpParams()
            .set('name', q)
            .append('rarity[]', 'COMMON')
            .append('rarity[]', 'RARE')
            .append('rarity[]', 'EXALTED')
            .append('variation[]', 'standard')
            .set('limit', '80'),
        })
        .pipe(map((res) => toSuggestions((res.cards ?? []).map(toCard), q, locale, limit)));
    if (looksLikeReference(q)) {
      return this.http
        .get<SearchResponse>(url, { params: new HttpParams().append('ref[]', q.toUpperCase()).set('limit', '1') })
        .pipe(
          switchMap((res) => {
            const cards = (res.cards ?? []).map(toCard);
            return cards.length ? of(toSuggestions(cards, '', locale, limit)) : byName();
          }),
        );
    }
    if (looksLikeCollectorNumber(q)) {
      return this.http
        .get<SearchResponse>(url, {
          params: new HttpParams().append('collectorNumber[]', q.toUpperCase()).set('limit', '80'),
        })
        .pipe(
          switchMap((res) => {
            const cards = (res.cards ?? []).map(toCard);
            return cards.length ? of(toSuggestions(cards, '', locale, limit)) : byName();
          }),
        );
    }
    return byName();
  }

  /** Suggestion of one canonical reference (card filter read from URL), or `null`. */
  suggestionOf(reference: string, locale: Locale): Observable<CardSuggestion | null> {
    return this.suggestCards(reference, locale, 1).pipe(
      map((list) => list.find((s) => s.reference === reference.toUpperCase()) ?? list[0] ?? null),
    );
  }

  // ── Internal V2 & legacy fallback adapters ─────────────────────────────────

  /**
   * An exact reference. With a `format` (Frontier), through `GET /api/v2/search?ref[]=&format=`:
   * `/api/v2/card/{ref}` has no `format` and would return a Unique off the season's list.
   */
  private byReferenceV2OrEmpty(reference: string, format?: string): Observable<Card[]> {
    if (format) {
      const params = new HttpParams().append('ref[]', reference.toUpperCase()).set('format', format).set('limit', '1');
      return this.http.get<SearchResponse>(`${this.baseUrl}/api/v2/search`, { params }).pipe(
        map((res) => (res.cards ?? []).map(toCard)),
      );
    }
    if (!isUniqueInstanceReference(reference) && this.cardApiBaseUrl) {
      // CardApi is authoritative for non-Uniques: a just-(un)published card must not contradict `/pages/card`.
      return this.byReference(reference, cardLocale()).pipe(
        map((card) => [card]),
        catchError((err: unknown) =>
          err instanceof HttpErrorResponse && (err.status === 400 || err.status === 404) ? of([] as Card[]) : throwError(() => err),
        ),
      );
    }
    return this.http.get<CardV2>(`${this.baseUrl}/api/v2/card/${encodeURIComponent(reference.toUpperCase())}`).pipe(
      map((card) => [toCard(card)]),
      catchError((err: unknown) =>
        err instanceof HttpErrorResponse && (err.status === 400 || err.status === 404) ? of([] as Card[]) : throwError(() => err),
      ),
    );
  }

  private fetchBatchedChunks(refs: readonly string[], fetchChunk: (chunk: string[]) => Observable<Card[]>): Observable<Card[]> {
    if (!refs.length) return of([]);
    const chunks: string[][] = [];
    for (let i = 0; i < refs.length; i += BATCH_CHUNK_SIZE) chunks.push(refs.slice(i, i + BATCH_CHUNK_SIZE));
    if (chunks.length === 1) return fetchChunk(chunks[0]);
    return from(chunks).pipe(
      mergeMap(fetchChunk, BATCH_CONCURRENCY),
      toArray(),
      map((pages) => pages.flat()),
    );
  }

  private searchBatchV2(refs: readonly string[]): Observable<Card[]> {
    const headers = new HttpHeaders({ 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' });
    return this.fetchBatchedChunks(refs, (chunk) => {
      const body = [...chunk.map((r) => `ref[]=${encodeURIComponent(r)}`), `limit=${chunk.length}`].join('&');
      return this.http.post<SearchResponse>(`${this.baseUrl}/api/v2/search`, body, { headers }).pipe(
        map((res) => (res.cards ?? []).map(toCard)),
      );
    });
  }

  private heroesFromV2(): Observable<HeroGroup[]> {
    const fetchPage = (page: number) =>
      this.http.get<SearchResponse>(`${this.baseUrl}/api/v2/search`, {
        params: new HttpParams().append('cardType[]', 'HERO').set('limit', '200').set('page', String(page)),
      });
    return fetchPage(1).pipe(
      switchMap((first) => {
        const firstCards = first.cards ?? [];
        const total = first.iter?.total ?? firstCards.length;
        const totalPages = Math.min(MAX_HERO_PAGES, Math.max(1, Math.ceil(total / 200)));
        if (totalPages <= 1) return of(firstCards);
        const rest$ = Array.from({ length: totalPages - 1 }, (_, i) => fetchPage(i + 2).pipe(map((r) => r.cards ?? [])));
        return forkJoin(rest$).pipe(map((pages) => [...firstCards, ...pages.flat()]));
      }),
      map(groupHeroesFromV2),
    );
  }

  private shouldFallbackFromUnified(err: unknown): boolean {
    if (!(this.legacyBaseUrl || this.cardApiBaseUrl)) return false;
    return err instanceof HttpErrorResponse && (err.status === 0 || err.status >= 500);
  }

  private searchLegacy(params: CardSearchParams): Observable<CardCollection> {
    const legacyBase = this.legacyBaseUrl || this.cardApiBaseUrl;
    if (!legacyBase) return throwError(() => new Error('No card API configured'));
    const hp = buildLegacyCardsSearchParams(params);
    if (params.order === 'random') {
      return this.http.get<CardCollection | Card[]>(`${legacyBase}/api/cards`, { params: hp }).pipe(map(normalizeCollection));
    }
    const key = hp.toString();
    const hit = this.legacyCache.get(key);
    if (hit) return hit;

    const page$ = this.http.get<CardCollection | Card[]>(`${legacyBase}/api/cards`, { params: hp }).pipe(
      map(normalizeCollection),
      tap((col) => this.commonBaseline.seedMany(col.member, params.locale)),
      catchError((err: unknown) => {
        this.legacyCache.delete(key);
        return throwError(() => err);
      }),
      shareReplay({ bufferSize: 1, refCount: true }),
    );
    this.legacyCache.set(key, page$);
    return page$;
  }

  private batchFromLegacy(refs: readonly string[], locale: string): Observable<Card[]> {
    return this.fetchBatchedChunks(refs, (chunk) =>
      this.http
        .post<Card[] | { member: Card[] }>(`${this.cardApiBaseUrl}/api/cards/batch`, { references: chunk }, {
          params: { locale, reminders: 'expert' },
        })
        .pipe(map((body) => (Array.isArray(body) ? body : body.member ?? []))),
    );
  }
}
