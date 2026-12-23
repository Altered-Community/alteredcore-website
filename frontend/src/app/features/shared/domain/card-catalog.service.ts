import { HttpClient, HttpErrorResponse, HttpHeaders, HttpParams } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable, catchError, finalize, forkJoin, from, map, mergeMap, of, shareReplay, switchMap, tap, throwError, toArray } from 'rxjs';
import type { SiteLang } from '../../../core/bootstrap/site-bootstrap.models';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { CommonCardBaselineService } from '../../../ui/metier/rendered-card/common-card-baseline.service';
import { LruCache } from '../../../core/lru-cache';
import type { AbilityRef } from './card-filters';
import { type CardSuggestion, looksLikeCollectorNumber, looksLikeReference, toSuggestions } from './card-suggestions';
import { ICONS, richText } from './card-text';
import { printKeywordCodes } from './card-vocabulary';
import { cardNeedsHydration, uniqueNeedsPrintedEffect } from './deck-view';
import { cardLocale, siteLocale } from '../../../core/i18n/locale.service';
import type {
  Card,
  CardCollection,
  CardOrder,
  CardSearchParams,
  EffectFilterBlock,
  Faction,
  HeroGroup,
  Locale,
  Localized,
} from './models';
import { localizedText, rarityFromReference } from './models';
import { isUniqueInstanceReference } from '@ac/card-renderer/cdn';
import { factionOfReference, isOutOfFactionReference, setOfReference } from './card-art';
import { encodeLegacyStat, encodeUnifiedStat } from './numeric-filter';

export type { HeroGroup } from './models';

export type AbilityKind = 'triggers' | 'conditions' | 'effects';

/** Level of inline rules reminders requested from CardApi (`printed` = physical card default). */
export type ReminderMode = 'printed' | 'beginner' | 'expert';

/** Where an effect block is matched: a main-effect slot (its index in `effects`) or the support line. */
export type EffectSlot = number | 'support';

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

/** CardV2 of `/api/v2/search` and `/api/v2/card/{reference}`: locale maps keyed `fr_FR`, `en_US`… */
interface CardV2 {
  kind?: 'unique' | 'nonunique';
  reference: string;
  name?: Localized;
  artist?: string;
  set?: { reference: string; name?: string; code?: string };
  cardType?: { reference?: string; name?: Localized };
  rarity?: { reference?: string; name?: string };
  cardSubTypes?: { reference?: string; name?: Localized }[];
  mainCost?: number | null;
  recallCost?: number | null;
  forestPower?: number | null;
  mountainPower?: number | null;
  oceanPower?: number | null;
  faction?: { code: string; name: string };
  mainEffect?: Localized;
  echoEffect?: Localized;
  collectorNumber?: string;
  product?: string;
  isSerialized?: boolean;
  isBanned?: boolean;
  isErrated?: boolean;
  isSuspended?: boolean;
  hasCommunityImages?: boolean;
  imageVersion?: number;
  permanent?: number | null;
  reserve?: number | null;
  legalFormats?: string[];
}

interface SearchResponse {
  iter?: { total?: number; cursor?: number | null; page?: number | null };
  cards?: CardV2[];
}

interface AbilityV2 {
  idGd: number;
  text?: Localized;
  isMain?: boolean;
  isEcho?: boolean;
  spellOnly?: boolean;
  cardTypes?: string[];
}

interface EffectsResponse {
  triggers?: AbilityV2[];
  conditions?: AbilityV2[];
  output?: AbilityV2[];
}

interface RawCardGroup {
  slug: string;
  name?: Localized | string;
  faction?: Faction;
  cards?: { reference: string; variation?: string }[];
}

export interface CardGroupRuling {
  id?: string;
  question?: Record<string, string> | string;
  answer?: Record<string, string> | string;
  rulingDate?: string;
  createdAt?: string;
}

export interface CardGroupLoreElement {
  type: 'FLAVOR_TEXT' | 'STORY' | 'NARRATOR' | 'DATE' | (string & {});
  text: string;
}

export interface CardGroupLore {
  id?: string;
  flavorText?: string;
  story?: string;
  narrator?: string;
  date?: string;
  elements?: CardGroupLoreElement[];
  title?: Record<string, string> | string;
  body?: Record<string, string> | string;
}

export interface CardGroupPrint {
  reference: string;
  cardSet?: { reference?: string; name?: string; names?: Localized };
  set?: { reference?: string; name?: string; names?: Localized };
  rarity?: { reference?: string };
  variation?: string;
  collectorNumberFormatedId?: string;
  hasCommunityImages?: boolean;
  imageVersion?: number;
}

export interface CardGroupDetails {
  rulings: CardGroupRuling[];
  lore: CardGroupLore[];
  prints: CardGroupPrint[];
}

export interface FrontierSeason {
  code?: string;
  label?: string;
  current?: boolean;
}

interface RawLoreElement {
  type?: string;
  text?: string;
}

interface RawLoreEntry {
  id?: string;
  title?: Record<string, string> | string;
  body?: Record<string, string> | string;
  elements?: RawLoreElement[];
}

interface RawSiblingCardGroup {
  name?: Localized | string;
  rarity?: { reference?: string };
  cards?: CardGroupPrint[];
}

interface CardGroupsDetailsResponse {
  member?: {
    cardRulings?: CardGroupRuling[] | Record<string, CardGroupRuling[]>;
    loreEntries?: RawLoreEntry[] | Record<string, RawLoreEntry[]>;
    cards?: CardGroupPrint[];
  }[];
}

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

  private searchBatchV2(refs: readonly string[]): Observable<Card[]> {
    const chunks: string[][] = [];
    for (let i = 0; i < refs.length; i += BATCH_CHUNK_SIZE) chunks.push(refs.slice(i, i + BATCH_CHUNK_SIZE));
    const headers = new HttpHeaders({ 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' });
    const fetchChunk = (chunk: string[]) => {
      const body = [...chunk.map((r) => `ref[]=${encodeURIComponent(r)}`), `limit=${chunk.length}`].join('&');
      return this.http.post<SearchResponse>(`${this.baseUrl}/api/v2/search`, body, { headers }).pipe(
        map((res) => (res.cards ?? []).map(toCard)),
      );
    };
    if (chunks.length === 1) return fetchChunk(chunks[0]);
    return from(chunks).pipe(
      mergeMap(fetchChunk, BATCH_CONCURRENCY),
      toArray(),
      map((pages) => pages.flat()),
    );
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
    if (!refs.length) return of([]);
    const chunks: string[][] = [];
    for (let i = 0; i < refs.length; i += BATCH_CHUNK_SIZE) chunks.push(refs.slice(i, i + BATCH_CHUNK_SIZE));
    const fetchChunk = (chunk: string[]) =>
      this.http
        .post<Card[] | { member: Card[] }>(`${this.cardApiBaseUrl}/api/cards/batch`, { references: chunk }, {
          params: { locale, reminders: 'expert' },
        })
        .pipe(map((body) => (Array.isArray(body) ? body : body.member ?? [])));
    if (chunks.length === 1) return fetchChunk(chunks[0]);
    return from(chunks).pipe(
      mergeMap(fetchChunk, BATCH_CONCURRENCY),
      toArray(),
      map((pages) => pages.flat()),
    );
  }
}

/** Enforces active faction and card-type constraints (including locked editor faction and HERO/TOKEN exclusions) on exact-reference lookups. */
function matchesExactRefConstraints(card: Card, params: CardSearchParams): boolean {
  if (params.factions?.length) {
    const code = card.faction?.code?.toUpperCase();
    if (!code || !params.factions.some((f) => f.toUpperCase() === code)) return false;
  }
  if (params.types?.length) {
    const cardType = card.cardType?.reference?.toUpperCase();
    if (!cardType || !params.types.some((t) => t.toUpperCase() === cardType)) return false;
  }
  return true;
}

// ── Unified query builders ───────────────────────────────────────────────────

const V2_LOCALE: Record<SiteLang, string> = {
  en: 'en_US',
  fr: 'fr_FR',
  de: 'de_DE',
  es: 'es_ES',
  it: 'it_IT',
};

const SORT_PARAM: Record<Exclude<CardOrder, 'random' | 'name-asc' | 'name-desc'>, string> = {
  'setDate-desc': 'setDate:desc',
  'setDate-asc': 'setDate:asc',
  'number-asc': 'reference:asc',
  'number-desc': 'reference:desc',
  'collector-asc': 'collector:asc',
  'collector-desc': 'collector:desc',
  'mainCost-asc': 'mainCost:asc',
  'mainCost-desc': 'mainCost:desc',
  'recallCost-asc': 'recallCost:asc',
  'recallCost-desc': 'recallCost:desc',
  'forestPower-asc': 'forestPower:asc',
  'forestPower-desc': 'forestPower:desc',
  'mountainPower-asc': 'mountainPower:asc',
  'mountainPower-desc': 'mountainPower:desc',
  'oceanPower-asc': 'oceanPower:asc',
  'oceanPower-desc': 'oceanPower:desc',
};

function sortParam(order: CardOrder | undefined, locale: SiteLang = siteLocale()): string | null {
  if (!order || order === 'random') return null;
  const v2 = V2_LOCALE[locale] ?? 'en_US';
  if (order === 'name-asc') return `name:${v2}:asc`;
  if (order === 'name-desc') return `name:${v2}:desc`;
  return SORT_PARAM[order];
}

function normalizeCostRelationParam(value: CardSearchParams['costRelation']): string | null {
  switch (value) {
    case 'eq':
    case 'equal':
      return 'equal';
    case 'main_gt':
    case 'mainHigher':
      return 'mainHigher';
    case 'recall_gt':
    case 'recallHigher':
      return 'recallHigher';
    default:
      return null;
  }
}

function appendUnifiedCriteria(hp: HttpParams, params: CardSearchParams): HttpParams {
  const q = params.q?.trim();
  if (q && looksLikeCollectorNumber(q)) {
    // Collector number lookup bypasses rarity/set/variation/stat defaults (mirroring exact ALT_
    // reference lookups and classic card-search.js), while preserving faction, cardType, and format.
    hp = hp.append('collectorNumber[]', q.toUpperCase());
    for (const f of params.factions ?? []) hp = hp.append('faction[]', f);
    for (const t of params.types ?? []) hp = hp.append('cardType[]', t);
    if (params.format) hp = hp.set('format', params.format);
    return hp;
  }
  if (q) hp = hp.set('q', q);
  const effectText = params.effectText?.trim();
  if (effectText) hp = hp.set('effectText', effectText);
  for (const f of params.factions ?? []) hp = hp.append('faction[]', f);
  for (const t of params.types ?? []) hp = hp.append('cardType[]', t);
  for (const r of params.rarities ?? []) hp = hp.append('rarity[]', r);
  for (const s of params.sets ?? []) hp = hp.append('set[]', s);
  for (const v of params.variations ?? []) if (v !== 'kickstarter') hp = hp.append('variation[]', v);
  for (const st of params.subtypes ?? []) hp = hp.append('subTypes[]', st);
  const costRel = normalizeCostRelationParam(params.costRelation);
  if (costRel) hp = hp.set('costRelation', costRel);
  if (params.hasNoEffect) hp = hp.set('hasNoEffect', 'true');
  if (params.hasZeroPower) hp = hp.set('hasZeroPower', 'true');
  if (params.outOfFaction !== undefined) hp = hp.set('outOfFaction', String(params.outOfFaction));
  if (params.isErrated !== undefined) hp = hp.set('isErrated', String(params.isErrated));
  for (const a of params.artists ?? []) hp = hp.append('artist[]', a);
  if (params.format) hp = hp.set('format', params.format);
  hp = encodeUnifiedStat(hp, 'mainCost', params.mainCosts);
  hp = encodeUnifiedStat(hp, 'recallCost', params.recallCosts);
  hp = encodeUnifiedStat(hp, 'forestPower', params.forestPowers);
  hp = encodeUnifiedStat(hp, 'mountainPower', params.mountainPowers);
  hp = encodeUnifiedStat(hp, 'oceanPower', params.oceanPowers);
  return hp;
}

/** Query string of `GET /api/v2/search` for unified card search (both uniques and non-uniques). */
export function buildUnifiedSearchParams(params: CardSearchParams): HttpParams {
  let hp = new HttpParams()
    .set('page', String(params.page ?? 1))
    .set('limit', String(params.itemsPerPage ?? 36));
  const sort = sortParam(params.order, params.locale ?? siteLocale());
  if (sort) hp = hp.set('sort', sort);
  hp = appendUnifiedCriteria(hp, params);
  const q = params.q?.trim();
  if (q && looksLikeCollectorNumber(q)) return hp;
  const effects = (params.effects ?? []).filter(hasCriteria);
  return appendSupport(appendEffects(hp, effects, effectMatchCounts(effects)), params.support);
}

const EDITING_PART: Record<AbilityKind, string> = { triggers: 'trigger', conditions: 'condition', effects: 'output' };

/**
 * Query string of `GET /api/v2/effects/filtered` using unified `CardSearchParams`:
 * keeps rarities, cardTypes, format, effectText, and all other active filters in sync.
 */
export function buildEffectsFilteredParams(
  params: CardSearchParams,
  slot: EffectSlot,
  block: EffectFilterBlock,
  kind: AbilityKind,
): HttpParams {
  let hp = appendUnifiedCriteria(new HttpParams(), params);
  const allEffects = params.effects ?? [];
  if (slot === 'support') {
    const effects = allEffects.filter(hasCriteria);
    hp = appendSupport(appendEffects(hp, effects, effectMatchCounts(effects)), block, true);
    return hp.set('editing', `${EDITING_PART[kind]}:support`);
  }
  const others = allEffects.filter((e, i) => i !== slot && hasCriteria(e));
  // Co-constraints currently fixed on the edited block (excluding the criterion being narrowed).
  const fixedBlock: EffectFilterBlock = {
    triggers: kind === 'triggers' ? [] : block.triggers,
    conditions: kind === 'conditions' ? [] : block.conditions,
    effects: kind === 'effects' ? [] : block.effects,
  };
  const othersCounts = hasCriteria(fixedBlock)
    ? effectMatchCounts([...others, fixedBlock]).slice(0, others.length)
    : effectMatchCounts(others);
  hp = appendEffects(hp, [...others, block], [...othersCounts, 1]);
  hp = appendSupport(hp, params.support);
  return hp.set('editing', `${EDITING_PART[kind]}:${others.length}`);
}

function appendSupport(hp: HttpParams, support: EffectFilterBlock | undefined, always = false): HttpParams {
  if (!support || (!always && !hasCriteria(support))) return hp;
  if (support.triggers.length) hp = hp.set('support[t]', support.triggers.join(','));
  if (support.conditions.length) hp = hp.set('support[c]', support.conditions.join(','));
  if (support.effects.length) hp = hp.set('support[o]', support.effects.join(','));
  return hp;
}

function hasCriteria(e: EffectFilterBlock): boolean {
  return e.triggers.length > 0 || e.conditions.length > 0 || e.effects.length > 0;
}

function appendEffects(hp: HttpParams, effects: EffectFilterBlock[], counts: number[]): HttpParams {
  effects.forEach((e, i) => {
    if (e.triggers.length) hp = hp.set(`effect[${i}][t]`, e.triggers.join(','));
    if (e.conditions.length) hp = hp.set(`effect[${i}][c]`, e.conditions.join(','));
    if (e.effects.length) hp = hp.set(`effect[${i}][o]`, e.effects.join(','));
    if (counts[i] > 1) hp = hp.set(`effect[${i}][matchCount]`, String(counts[i]));
  });
  if (effects.length > 1) hp = hp.set('effectMode', 'and');
  return hp;
}

const MAX_MATCH_COUNT = 4;

function covers(a: EffectFilterBlock, b: EffectFilterBlock): boolean {
  const part = (x: number[], y: number[]) => !x.length || (y.length > 0 && y.every((id) => x.includes(id)));
  return part(a.triggers, b.triggers) && part(a.conditions, b.conditions) && part(a.effects, b.effects);
}

/** `matchCount` of each effect block when nested/identical blocks require distinct matching abilities. */
export function effectMatchCounts(effects: readonly EffectFilterBlock[]): number[] {
  return effects.map((e, i) => Math.min(MAX_MATCH_COUNT, 1 + effects.filter((o, j) => j !== i && covers(e, o)).length));
}

// ── Legacy `/api/cards` fallback helpers ─────────────────────────────────────

const LEGACY_TIE_BREAK: [string, string][] = [['order[setDate]', 'desc'], ['order[collectorNumberFormatedId]', 'asc']];

const LEGACY_ORDER_PARAM: Record<string, [string, string][]> = {
  'setDate-desc': [['order[setDate]', 'desc'], ['order[cardNumber]', 'asc'], ['order[collectorNumberFormatedId]', 'asc']],
  'setDate-asc': [['order[setDate]', 'asc'], ['order[cardNumber]', 'asc'], ['order[collectorNumberFormatedId]', 'asc']],
  'name-asc': [['order[name]', 'asc'], ...LEGACY_TIE_BREAK],
  'name-desc': [['order[name]', 'desc'], ...LEGACY_TIE_BREAK],
  'number-asc': [['order[cardNumber]', 'asc'], ['order[collectorNumberFormatedId]', 'asc']],
  'number-desc': [['order[cardNumber]', 'desc'], ['order[collectorNumberFormatedId]', 'asc']],
  'collector-asc': [['order[collectorNumberFormatedId]', 'asc']],
  'collector-desc': [['order[collectorNumberFormatedId]', 'desc']],
  ...Object.fromEntries(
    ['mainCost', 'recallCost', 'forestPower', 'mountainPower', 'oceanPower'].flatMap((field) =>
      (['asc', 'desc'] as const).map((dir) => [`${field}-${dir}`, [[`order[${field}]`, dir], ...LEGACY_TIE_BREAK]]),
    ),
  ),
};

export function buildLegacyCardsSearchParams(params: CardSearchParams): HttpParams {
  let hp = new HttpParams()
    .set('page', String(params.page ?? 1))
    .set('itemsPerPage', String(params.itemsPerPage ?? 24));

  if (params.locale) hp = hp.set('locale', params.locale);

  const q = params.q?.trim();
  if (q) {
    hp = /^(?:ALT|FAN)_[A-Z0-9_]+$/i.test(q) ? hp.set('reference', q.toUpperCase()) : hp.set('name', q);
  }

  const factions = params.factions ?? [];
  if (factions.length === 1) hp = hp.set('faction.code', factions[0]);
  else for (const code of factions) hp = hp.append('faction.code[]', code);

  for (const t of params.types ?? []) hp = hp.append('cardType[]', t);
  for (const r of params.rarities ?? []) hp = hp.append('rarity[]', r);
  for (const s of params.sets ?? []) hp = hp.append('set.reference[]', s);
  for (const v of params.variations ?? ['standard']) hp = hp.append('variation[]', v);
  hp = encodeLegacyStat(hp, 'mainCost', params.mainCosts);
  hp = encodeLegacyStat(hp, 'recallCost', params.recallCosts);
  hp = encodeLegacyStat(hp, 'forestPower', params.forestPowers);
  hp = encodeLegacyStat(hp, 'mountainPower', params.mountainPowers);
  hp = encodeLegacyStat(hp, 'oceanPower', params.oceanPowers);
  for (const t of params.subtypes ?? []) hp = hp.append('subTypes[]', t);
  const costRel = normalizeCostRelationParam(params.costRelation);
  if (costRel) hp = hp.set('costRelation', costRel);
  if (params.hasNoEffect) hp = hp.set('hasNoEffect', 'true');
  if (params.isErrated !== undefined) hp = hp.set('isErrated', String(params.isErrated));

  const order = params.order;
  if (order === 'random') {
    hp = hp.set('random', 'true');
  } else if (order) {
    for (const [key, dir] of LEGACY_ORDER_PARAM[order] ?? []) hp = hp.set(key, dir);
  }
  return hp;
}

function unwrapLangArray<T>(raw: T[] | Record<string, T[]> | null | undefined, lang: string): T[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== 'object') return [];
  const byLang = raw[lang];
  if (Array.isArray(byLang) && byLang.length > 0) return byLang;
  const en = raw['en'];
  if (Array.isArray(en)) return en;
  return Array.isArray(byLang) ? byLang : [];
}

function isValidLoreText(text: string | undefined): text is string {
  if (!text) return false;
  const trimmed = text.trim();
  return trimmed !== '' && trimmed !== '#N/A' && trimmed !== 'N/A';
}

function normalizeLoreEntries(rawEntries: readonly RawLoreEntry[]): CardGroupLore[] {
  const parsed: CardGroupLore[] = [];
  for (const entry of rawEntries) {
    const validElements: CardGroupLoreElement[] = (entry.elements ?? [])
      .filter((el): el is { type: string; text: string } => typeof el?.type === 'string' && isValidLoreText(el.text))
      .map((el) => ({ type: el.type, text: el.text.trim() }));

    const flavorParts = validElements.filter((el) => el.type === 'FLAVOR_TEXT').map((el) => el.text);
    const storyParts = validElements.filter((el) => el.type === 'STORY').map((el) => el.text);
    const narrator = validElements.find((el) => el.type === 'NARRATOR')?.text;
    const date = validElements.find((el) => el.type === 'DATE')?.text;

    const flavorText = flavorParts.length ? flavorParts.join('\n\n') : undefined;
    const story = storyParts.length ? storyParts.join('\n\n') : undefined;

    if (!flavorText && !story && !entry.title && !entry.body) continue;

    parsed.push({
      ...(entry.id !== undefined ? { id: entry.id } : {}),
      ...(flavorText !== undefined ? { flavorText } : {}),
      ...(story !== undefined ? { story } : {}),
      ...(narrator !== undefined ? { narrator } : {}),
      ...(date !== undefined ? { date } : {}),
      ...(validElements.length ? { elements: validElements } : {}),
      ...(entry.title !== undefined ? { title: entry.title } : {}),
      ...(entry.body !== undefined ? { body: entry.body } : {}),
    });
  }

  // Deduplicate duplicate API entries sharing the same flavorText+story, keeping the one with narrator/date populated.
  const out: CardGroupLore[] = [];
  const byContent = new Map<string, number>();
  const completeness = (e: CardGroupLore) => (e.narrator ? 1 : 0) + (e.date ? 1 : 0);
  for (const item of parsed) {
    if (item.flavorText !== undefined || item.story !== undefined) {
      const key = `${item.flavorText ?? ''}\u0000${item.story ?? ''}`;
      const existingIdx = byContent.get(key);
      if (existingIdx !== undefined) {
        if (completeness(item) > completeness(out[existingIdx])) {
          out[existingIdx] = item;
        }
        continue;
      }
      byContent.set(key, out.length);
    }
    out.push(item);
  }
  return out;
}

function inferPrintVariation(reference: string): string {
  const parts = reference.toUpperCase().split('_');
  if (parts[2] === 'P') return 'promo';
  if (parts[2] === 'A') return 'alt-art';
  if (parts[1] === 'COREKS') return 'kickstarter';
  return 'standard';
}

function normalizeSiblingPrint(c: CardGroupPrint, groupRarity?: { reference?: string }): CardGroupPrint {
  const setFromRef = setOfReference(c.reference);
  const setObj = c.cardSet ?? c.set ?? (setFromRef ? { reference: setFromRef } : undefined);
  const rarity = c.rarity ?? groupRarity ?? { reference: rarityFromReference(c.reference) };
  return {
    reference: c.reference,
    ...(setObj ? { cardSet: setObj, set: setObj } : {}),
    rarity,
    variation: c.variation || inferPrintVariation(c.reference),
    ...(c.collectorNumberFormatedId ? { collectorNumberFormatedId: c.collectorNumberFormatedId } : {}),
    ...(typeof c.hasCommunityImages === 'boolean' ? { hasCommunityImages: c.hasCommunityImages } : {}),
    ...(c.imageVersion && c.imageVersion > 0 ? { imageVersion: c.imageVersion } : {}),
  };
}

function normalizeCollection(body: CardCollection | Card[]): CardCollection {
  if (Array.isArray(body)) {
    return { member: body, totalItems: body.length, currentPage: 1, itemsPerPage: body.length, lastPage: 1 };
  }
  const member = body.member ?? [];
  const totalItems = body.totalItems ?? member.length;
  const itemsPerPage = body.itemsPerPage ?? 24;
  const lastPage = body.lastPage ?? Math.max(1, Math.ceil(totalItems / Math.max(1, itemsPerPage)));
  return { member, totalItems, currentPage: body.currentPage ?? 1, itemsPerPage, lastPage };
}

function toHeroGroup(g: RawCardGroup): HeroGroup | null {
  const faction = g.faction?.code;
  const standard = (g.cards ?? []).filter((c) => c.variation === 'standard' && /_B_/.test(c.reference));
  const reference = standard[0]?.reference ?? g.cards?.[0]?.reference;
  if (!faction || !reference) return null;
  const prints = (g.cards ?? []).map((c) => ({ reference: c.reference, variation: c.variation ?? '' }));
  return { slug: g.slug, name: localizedText(g.name, cardLocale()) || reference, faction, reference, prints };
}

// ── CardV2 & AbilityV2 adaptation ────────────────────────────────────────────

function fromV2Locales(value: Localized | undefined): Localized | undefined {
  if (!value) return undefined;
  const out: Localized = {};
  for (const [key, text] of Object.entries(value)) if (text) out[key.slice(0, 2)] = text;
  return Object.keys(out).length ? out : undefined;
}

function fromV2Text(value: Localized | undefined): Localized | undefined {
  const out = fromV2Locales(value);
  if (out) for (const [key, text] of Object.entries(out)) if (text) out[key] = printKeywordCodes(text, key);
  return out;
}

const CHARACTER = {
  reference: 'CHARACTER',
  name: { fr: 'Personnage', en: 'Character', de: 'Charakter', es: 'Personaje', it: 'Personaggio' },
};

function heroVariation(c: CardV2): string {
  if (c.isSerialized) return 'serialized';
  if (c.product === 'P') return 'promo';
  if (c.product === 'A') return 'alt-art';
  if (c.set?.reference === 'COREKS' || setOfReference(c.reference) === 'COREKS') return 'kickstarter';
  return 'standard';
}

function groupHeroesFromV2(cards: readonly CardV2[]): HeroGroup[] {
  const byKey = new Map<string, { faction: string; name: string; prints: { reference: string; variation: string }[] }>();
  for (const c of cards) {
    const faction = c.faction?.code;
    if (!faction || !c.reference) continue;
    const names = fromV2Locales(c.name);
    const keyName = (c.name?.['en_US'] || c.name?.['en'] || Object.values(names ?? {})[0] || c.reference).toLowerCase();
    const key = `${faction}:${keyName}`;
    let entry = byKey.get(key);
    if (!entry) {
      entry = { faction, name: localizedText(names, cardLocale()) || c.reference, prints: [] };
      byKey.set(key, entry);
    }
    entry.prints.push({ reference: c.reference, variation: heroVariation(c) });
  }
  const groups: HeroGroup[] = [];
  for (const [slug, entry] of byKey) {
    const standard = entry.prints.filter((p) => p.variation === 'standard' && /_B_/.test(p.reference));
    const reference = standard[0]?.reference ?? entry.prints[0]?.reference;
    if (reference) groups.push({ slug, name: entry.name, faction: entry.faction, reference, prints: entry.prints });
  }
  return groups;
}

function isOutOfFactionV2(c: CardV2): boolean {
  if (isOutOfFactionReference(c.reference)) return true;
  const factionCode = c.faction?.code?.trim().toUpperCase();
  const refFaction = factionOfReference(c.reference.trim().toUpperCase()).toUpperCase();
  return !!(factionCode && refFaction && factionCode !== refFaction);
}

/** CardV2 → the app's Card (preserves rich non-unique metadata; defaults missing fields to Character/Unique). */
export function toCard(c: CardV2): Card {
  const cardType = c.cardType?.reference
    ? { reference: c.cardType.reference, name: fromV2Locales(c.cardType.name) }
    : CHARACTER;
  const transfuge = isOutOfFactionV2(c);
  return {
    reference: c.reference,
    name: fromV2Locales(c.name),
    rarity: { reference: c.rarity?.reference ?? 'UNIQUE', ...(c.rarity?.name ? { name: c.rarity.name } : {}) },
    faction: c.faction,
    cardType,
    cardSubTypes: (c.cardSubTypes ?? []).map((s) => ({ reference: s.reference, name: fromV2Locales(s.name) })),
    mainCost: c.mainCost,
    recallCost: c.recallCost,
    forestPower: c.forestPower,
    mountainPower: c.mountainPower,
    oceanPower: c.oceanPower,
    mainEffect: fromV2Text(c.mainEffect) ?? null,
    echoEffect: fromV2Text(c.echoEffect) ?? null,
    ...(c.collectorNumber ? { collectorNumberFormatedId: c.collectorNumber } : {}),
    ...(transfuge ? { transfuge: true } : {}),
    ...(c.reserve !== undefined ? { reserve: c.reserve } : {}),
    ...(c.permanent !== undefined ? { permanent: c.permanent } : {}),
    artists: c.artist ? [{ name: c.artist }] : [],
    set: c.set ? { reference: c.set.reference, name: c.set.name, code: c.set.code, englishOnly: true } : undefined,
    isBanned: c.isBanned,
    isErrated: c.isErrated,
    isSuspended: c.isSuspended,
    ...(typeof c.hasCommunityImages === 'boolean' ? { hasCommunityImages: c.hasCommunityImages } : {}),
    ...(c.imageVersion && c.imageVersion > 0 ? { imageVersion: c.imageVersion } : {}),
    gameplayFormat: c.legalFormats?.map((f) => f.toUpperCase()),
  };
}

/** Label of the conditions' `[]` row: the API matches it on abilities printed without a condition. */
export const NO_CONDITION = $localize`:@@rules.ability.noCondition:Sans condition`;

const PLAY_TRIGGERS = ['H', 'R', 'J'];

/**
 * Ordering tier for effect dropdown items (shared rule with `card-search-effects.js`):
 *   0 = present on at least one Character (including Uniques)
 *   1 = present on at least one Spell (and not on Characters)
 *   2 = rest (Permanents, Heroes, Tokens…)
 * Falls back to `spellOnly` when `cardTypes` is absent (older API responses).
 */
export function effectTypeRank(row: { cardTypes?: readonly string[]; spellOnly?: boolean }): 0 | 1 | 2 {
  const types = row.cardTypes;
  if (types && types.length) {
    if (types.includes('CHARACTER')) return 0;
    if (types.includes('SPELL')) return 1;
    return 2;
  }
  return row.spellOnly ? 1 : 0;
}

/**
 * Labels in the content language, sorted (Character → Spell → rest, then alphabetical), duplicates
 * merged via `extraIds` and placeholders dropped. With `emptyLabel`, the `[]` row stays first.
 */
export function toAbilityRefs(
  rows: { alteredId: number; text: Localized; spellOnly?: boolean; cardTypes?: readonly string[] }[],
  emptyLabel?: string,
): AbilityRef[] {
  const seen = new Map<string, AbilityRef>();
  const out: AbilityRef[] = [];
  let empty: AbilityRef | undefined;
  const loc = siteLocale();
  for (const row of rows) {
    const raw = localizedText(row.text, loc).trim();
    if (raw === '[]') {
      if (emptyLabel) {
        if (!empty) empty = { id: row.alteredId, text: emptyLabel };
        else if (row.alteredId !== empty.id && !empty.extraIds?.includes(row.alteredId)) {
          empty.extraIds = [...(empty.extraIds ?? []), row.alteredId];
        }
      }
      continue;
    }
    const rank = effectTypeRank(row);
    const code = /^\{([A-Z])\}[\s\u00a0]*:?$/.exec(raw)?.[1];
    if (code && (PLAY_TRIGGERS.includes(code) || code === 'T' || code === 'D' || code === 'I')) {
      const icon = ICONS[code];
      const existingIcon = seen.get(icon.title);
      if (!existingIcon) {
        const ref: AbilityRef = { id: row.alteredId, text: icon.title, glyph: icon.glyph };
        if (row.spellOnly) ref.spellOnly = true;
        if (rank > 0) ref.typeRank = rank;
        out.push(ref);
        seen.set(icon.title, ref);
      } else {
        if (row.alteredId !== existingIcon.id && !existingIcon.extraIds?.includes(row.alteredId)) {
          existingIcon.extraIds = [...(existingIcon.extraIds ?? []), row.alteredId];
        }
        if (!row.spellOnly) delete existingIcon.spellOnly;
        const merged = Math.min(existingIcon.typeRank ?? 0, rank) as 0 | 1 | 2;
        if (merged === 0) delete existingIcon.typeRank;
        else existingIcon.typeRank = merged;
      }
      continue;
    }
    const cleaned = cleanAbilityText(raw);
    if (!cleaned || cleaned === '•' || /^\{[A-Z]\}$/.test(cleaned)) continue;
    const { rich, plain: text } = richText(cleaned);
    if (!text) continue;
    const existing = seen.get(text);
    if (existing) {
      if (row.alteredId !== existing.id && !existing.extraIds?.includes(row.alteredId)) {
        existing.extraIds = [...(existing.extraIds ?? []), row.alteredId];
      }
      if (!row.spellOnly) delete existing.spellOnly;
      const merged = Math.min(existing.typeRank ?? 0, rank) as 0 | 1 | 2;
      if (merged === 0) delete existing.typeRank;
      else existing.typeRank = merged;
      continue;
    }
    const ref: AbilityRef = rich ? { id: row.alteredId, text, rich } : { id: row.alteredId, text };
    if (row.spellOnly) ref.spellOnly = true;
    if (rank > 0) ref.typeRank = rank;
    seen.set(text, ref);
    out.push(ref);
  }
  out.sort((a, b) => (a.typeRank ?? (a.spellOnly ? 1 : 0)) - (b.typeRank ?? (b.spellOnly ? 1 : 0)) || a.text.localeCompare(b.text, loc));
  return empty ? [empty, ...out] : out;
}

function cleanAbilityText(text: string): string {
  return text
    .replace(/^\{I\}[\s\u00a0]*/, '')
    .replace(/[\s\u00a0:\u2014\u2013]+$/g, '')
    .replace(/[\s\u00a0]+/g, ' ')
    .trim();
}
