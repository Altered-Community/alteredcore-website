import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Service, effect, inject, untracked } from '@angular/core';
import { EMPTY, Observable, Subject, catchError, expand, forkJoin, map, of, reduce, switchMap, tap, throwError } from 'rxjs';
import { AuthSession } from '../../../core/host/auth-session';
import { HostService } from '../../../core/host/host.service';
import { LruCache } from '../../../core/lru-cache';
import { cardLocale, uiLocale } from '../../../core/i18n/locale-state';
import { ALL_CARDS_SETS } from './card-filters';
import { PROMO_SETS } from './card-vocabulary';
import { TOKEN_CARD_TYPES, localizedText } from './models';

export interface BoosterItem {
  boosterTypeKey: string;
  name?: string;
  quantity: number;
  imagePath: string | null;
}

export interface OpenedCard {
  reference: string;
  cardReference?: string;
  name?: string;
  rarity?: string;
}

interface RawOpenedCard {
  reference?: string;
  cardReference?: string;
  name?: string;
  rarity?: string;
}

export interface HistoryPreviewItem {
  reference: string;
  name?: string;
  quantity: number;
  imagePath?: string | null;
  isUnique?: boolean;
  isBooster?: boolean;
}

export interface HistoryEventSummary {
  id: number;
  name: string;
  kind?: string;
  type?: string;
  occurredAt?: string;
  createdAt?: string;
  cardCount?: number;
  cardsReceived?: number;
  boostersReceived?: number;
  cardsGiven?: number;
  boostersGiven?: number;
  preview?: HistoryPreviewItem[];
}

export interface AltArtSearchQuery {
  name?: string;
  hideNonChoices?: boolean;
  skip?: number;
  factions?: string[];
  cardTypes?: string[];
  rarities?: string[];
  cost?: number | null;
}

/** A multi-art family of the ownership catalog. */
export interface AltArtFamily {
  familyId: number;
  faction: string;
  rarity: string;
  cardType?: string;
  name?: string;
  reference?: string;
}

/**
 * The illustrations of a family, the plain one first (`ownedQuantity`: `null` = unlimited), and the player's default
 * alt arts: one slot a copy (1st, 2nd, 3rd), `isExplicitChoice` when the player chose it (else the plain one).
 */
export interface AltArtOptions {
  options: { reference: string; ownedQuantity: number | null }[];
  slots: { slotIndex: number; reference: string; isExplicitChoice?: boolean }[];
}

export interface AltArtChoice {
  family: AltArtFamily;
  options: AltArtOptions;
}

export interface AltArtPreferenceSaved {
  family: AltArtFamily;
  slotReferences: readonly string[];
}

export interface AltArtSearchResult {
  families: AltArtFamily[];
  options: Record<string, AltArtOptions>;
  hasMore: boolean;
}

export function familyKey(f: AltArtFamily): string {
  return `${f.familyId}:${f.faction}:${f.rarity}`;
}

/** Formats an HTTP 409 shortfall payload from alt-art preference updates into `"REF (req/owned), ..."`. */
export function formatAltArtConflict(err: unknown): string | null {
  if (!(err instanceof HttpErrorResponse) || err.status !== 409 || !Array.isArray(err.error)) return null;
  const parts = err.error
    .filter(
      (x): x is { reference: string; requested: number; owned: number } =>
        !!x && typeof x === 'object' && typeof x.reference === 'string',
    )
    .map((x) => `${x.reference} (${x.requested}/${x.owned})`);
  return parts.length > 0 ? parts.join(', ') : null;
}

interface RawAltArtOptionsGroup extends AltArtOptions {
  familyId: number;
  faction: string;
  rarity: string;
}

interface RawAltArtSearchResponse {
  families?: (AltArtFamily & { name?: string | Record<string, string> })[];
  options?: RawAltArtOptionsGroup[] | Record<string, AltArtOptions>;
  hasMore?: boolean;
}

function normalizeAltArtOptions(val: AltArtOptions): AltArtOptions {
  return {
    options: val.options ?? [],
    slots: [...(val.slots ?? [])].sort((a, b) => a.slotIndex - b.slotIndex),
  };
}

function indexAltArtOptions(raw: RawAltArtSearchResponse['options']): Record<string, AltArtOptions> {
  const out: Record<string, AltArtOptions> = {};
  if (!raw) return out;
  if (Array.isArray(raw)) {
    for (const g of raw) {
      if (g) out[familyKey(g)] = normalizeAltArtOptions(g);
    }
    return out;
  }
  for (const [key, val] of Object.entries(raw)) {
    out[key] = normalizeAltArtOptions(val);
  }
  return out;
}

interface RawResolvedReference {
  reference?: string;
  familyId?: number;
  faction?: string;
  rarity?: string;
}

function isValidResolvedRef(g: RawResolvedReference | null | undefined): g is Required<RawResolvedReference> {
  return !!g && typeof g.reference === 'string' && g.familyId != null && !!g.faction && !!g.rarity;
}

const KNOWN_SET_CODES: readonly string[] = [...new Set([...ALL_CARDS_SETS, ...PROMO_SETS.map((s) => s.code)])];
const FALLBACK_CHUNK_SIZE = 200;
const TOKEN_PAGE_SIZE = 25;
const MAX_TOKEN_PAGES = 20;
const ALT_ART_CACHE_MAX = 500;

/**
 * Digital ownership (`OWNERSHIP_API_URL`, through the site's relay `AlteredCore.services.ownership`): the families of
 * illustrations, the copies the player owns and their default alt arts (`core/alt-art-defaults.ts`). Any error leaves
 * the cards as they are: the deck never fails because of this service.
 */
@Service()
export class OwnershipApiService {
  private readonly http = inject(HttpClient);
  private readonly host = inject(HostService);
  private readonly auth = inject(AuthSession);
  private readonly choiceCache = new LruCache<string, AltArtChoice | null>(ALT_ART_CACHE_MAX);
  private readonly preferenceSavedSubject = new Subject<AltArtPreferenceSaved>();
  /** Emits after a family's default alt-art preference is saved so open views stay synchronized. */
  readonly preferenceSaved$ = this.preferenceSavedSubject.asObservable();
  private cacheGen = 0;
  private lastAuthUser: string | null | undefined = undefined;

  constructor() {
    effect(() => {
      const user = this.auth.isLoggedIn() ? this.auth.username() : null;
      untracked(() => {
        if (this.lastAuthUser !== undefined && this.lastAuthUser !== user) {
          this.invalidateAltArtCache();
        }
        this.lastAuthUser = user;
      });
    });
  }

  get baseUrl(): string {
    return this.host.ownershipApiUrl();
  }

  private invalidateAltArtCache(): void {
    this.cacheGen++;
    this.choiceCache.clear();
  }

  private setCacheEntry(ref: string, choice: AltArtChoice | null): void {
    this.choiceCache.set(ref, choice);
  }

  /**
   * Families and illustrations of `references`, by reference (none for a card with a single illustration), directly
   * via the ownership service relay (`POST /api/alt-arts/resolve-references` + `POST /api/alt-arts/options`), with
   * set-code reprint fallback for cards catalogued under another printing.
   */
  altArtChoices(references: string[]): Observable<Record<string, AltArtChoice>> {
    const unique = [...new Set(references.filter((r): r is string => typeof r === 'string' && r !== ''))];
    if (!this.baseUrl || !unique.length) return of({});
    const base = this.baseUrl;
    const cachedOut: Record<string, AltArtChoice> = {};
    const toFetch: string[] = [];
    for (const ref of unique) {
      if (this.choiceCache.has(ref)) {
        const hit = this.choiceCache.get(ref);
        if (hit) cachedOut[ref] = hit;
      } else {
        toFetch.push(ref);
      }
    }
    if (!toFetch.length) return of(cachedOut);
    const reqGen = this.cacheGen;
    const requestedSet = new Set(toFetch);

    return this.http.post<RawResolvedReference[]>(`${base}/api/alt-arts/resolve-references`, toFetch).pipe(
      switchMap((resolved) => {
        const groups = new Map<string, AltArtFamily>();
        if (Array.isArray(resolved)) {
          for (const g of resolved) {
            if (isValidResolvedRef(g)) {
              groups.set(g.reference, { familyId: g.familyId, faction: g.faction, rarity: g.rarity });
            }
          }
        }

        const unresolved = toFetch.filter((r) => !groups.has(r));
        const candidateToOriginal = new Map<string, string[]>();
        for (const ref of unresolved) {
          const parts = ref.split('_');
          if (parts.length !== 6) continue;
          const origSet = parts[1];
          for (const setCode of KNOWN_SET_CODES) {
            if (setCode === origSet) continue;
            const candidateParts = [...parts];
            candidateParts[1] = setCode;
            const candidate = candidateParts.join('_');
            if (requestedSet.has(candidate)) continue;
            const list = candidateToOriginal.get(candidate) ?? [];
            list.push(ref);
            candidateToOriginal.set(candidate, list);
          }
        }

        const candidateKeys = [...candidateToOriginal.keys()];
        const chunks: string[][] = [];
        for (let i = 0; i < candidateKeys.length; i += FALLBACK_CHUNK_SIZE) {
          chunks.push(candidateKeys.slice(i, i + FALLBACK_CHUNK_SIZE));
        }

        const failedOriginals = new Set<string>();
        const resolveFallback$: Observable<Map<string, AltArtFamily>> = chunks.length
          ? forkJoin(
              chunks.map((chunk) =>
                this.http
                  .post<RawResolvedReference[]>(`${base}/api/alt-arts/resolve-references`, chunk)
                  .pipe(
                    catchError(() => {
                      for (const candidate of chunk) {
                        for (const origRef of candidateToOriginal.get(candidate) ?? []) {
                          failedOriginals.add(origRef);
                        }
                      }
                      return of<RawResolvedReference[]>([]);
                    }),
                  ),
              ),
            ).pipe(
              map((batches) => {
                for (const altResolved of batches) {
                  if (!Array.isArray(altResolved)) continue;
                  for (const g of altResolved) {
                    if (!isValidResolvedRef(g)) continue;
                    for (const origRef of candidateToOriginal.get(g.reference) ?? []) {
                      if (groups.has(origRef)) continue;
                      groups.set(origRef, { familyId: g.familyId, faction: g.faction, rarity: g.rarity });
                    }
                  }
                }
                return groups;
              }),
            )
          : of(groups);

        return resolveFallback$.pipe(
          switchMap((allGroups) => {
            const seen = new Set<string>();
            const groupKeys: { familyId: number; faction: string; rarity: string }[] = [];
            for (const g of allGroups.values()) {
              const key = familyKey(g);
              if (!seen.has(key)) {
                seen.add(key);
                groupKeys.push({ familyId: g.familyId, faction: g.faction, rarity: g.rarity });
              }
            }
            if (!groupKeys.length) {
              if (reqGen === this.cacheGen) {
                for (const ref of toFetch) {
                  if (!failedOriginals.has(ref)) this.setCacheEntry(ref, null);
                }
              }
              return of(cachedOut);
            }

            return this.http.post<RawAltArtOptionsGroup[]>(`${base}/api/alt-arts/options`, groupKeys).pipe(
              map((optionGroups) => {
                const optionsByKey = indexAltArtOptions(optionGroups);
                const fetched: Record<string, AltArtChoice> = {};
                for (const [ref, family] of allGroups.entries()) {
                  const options = optionsByKey[familyKey(family)];
                  if (options?.options?.length) fetched[ref] = { family, options };
                }
                if (reqGen === this.cacheGen) {
                  for (const ref of toFetch) {
                    if (fetched[ref]) {
                      this.setCacheEntry(ref, fetched[ref]);
                    } else if (!failedOriginals.has(ref)) {
                      this.setCacheEntry(ref, null);
                    }
                  }
                  for (const choice of Object.values(fetched)) {
                    for (const o of choice.options.options) this.setCacheEntry(o.reference, choice);
                  }
                }
                return { ...cachedOut, ...fetched };
              }),
            );
          }),
        );
      }),
    );
  }

  /**
   * The token families with several illustrations (their prints: the player's preference, or a deck's own choice in its
   * `altArtOverrides.tokens`), directly via the ownership service relay (`GET /api/alt-arts/search`).
   */
  tokenAltArts(): Observable<(AltArtChoice & { name: string })[]> {
    if (!this.baseUrl) return of([]);
    const locale = cardLocale();
    const fetchPage = (page: number) => {
      const params = TOKEN_CARD_TYPES.reduce((p, t) => p.append('type[]', t), new HttpParams())
        .set('hideNonChoices', 'false')
        .set('locale', locale)
        .set('skip', String(page * TOKEN_PAGE_SIZE))
        .set('take', String(TOKEN_PAGE_SIZE));
      return this.http
        .get<RawAltArtSearchResponse>(`${this.baseUrl}/api/alt-arts/search`, { params })
        .pipe(map((res) => ({ page, res })));
    };
    return fetchPage(0).pipe(
      expand(({ page, res }) => (res?.hasMore && page + 1 < MAX_TOKEN_PAGES ? fetchPage(page + 1) : EMPTY)),
      reduce((all: (AltArtChoice & { name: string })[], { res }) => {
        const optionsByKey = indexAltArtOptions(res?.options);
        const families = (res?.families ?? []).filter(
          (f) => !f.cardType || (TOKEN_CARD_TYPES as readonly string[]).includes(f.cardType),
        );
        const items = families.flatMap((f) => {
          const options = optionsByKey[familyKey(f)];
          const name = localizedText(f.name, locale);
          return options?.options?.length ? [{ family: { familyId: f.familyId, faction: f.faction, rarity: f.rarity }, options, name }] : [];
        });
        return [...all, ...items];
      }, []),
      map((all) => [...new Map(all.map((it) => [familyKey(it.family), it])).values()]),
    );
  }

  /** Paginated multi-art families and slot options for the Alt-Arts page (`GET /api/alt-arts/search`). */
  searchAltArts(query: AltArtSearchQuery = {}): Observable<AltArtSearchResult> {
    if (!this.baseUrl) return of({ families: [], options: {}, hasMore: false });
    let params = new HttpParams()
      .set('locale', cardLocale())
      .set('hideNonChoices', query.hideNonChoices === false ? 'false' : 'true')
      .set('skip', String(Math.max(0, query.skip ?? 0)))
      .set('take', '25');
    const q = query.name?.trim();
    if (q) params = params.set('name', q);
    for (const f of query.factions ?? []) {
      if (f) params = params.append('faction[]', f);
    }
    for (const t of query.cardTypes ?? []) {
      if (t) params = params.append('type[]', t);
    }
    for (const r of query.rarities ?? []) {
      if (r) params = params.append('rarity[]', r);
    }
    if (query.cost !== undefined && query.cost !== null && !Number.isNaN(query.cost)) {
      params = params.set('mainCost', String(query.cost));
    }
    const locale = cardLocale();
    return this.http.get<RawAltArtSearchResponse>(`${this.baseUrl}/api/alt-arts/search`, { params }).pipe(
      map((res) => ({
        families: (res?.families ?? []).map((f) => ({
          ...f,
          name: f.name === undefined ? undefined : localizedText(f.name, locale),
        })),
        options: indexAltArtOptions(res?.options),
        hasMore: !!res?.hasMore,
      })),
    );
  }

  /** Which illustration each copy slot of a family shows (`PUT /api/alt-arts/preferences`); errors reach the caller. */
  setAltArtPreference(family: AltArtFamily, slotReferences: string[]): Observable<void> {
    if (!this.baseUrl) return throwError(() => new Error('Ownership API not configured'));
    const savedRefs = [...slotReferences];
    return this.http
      .put<void>(`${this.baseUrl}/api/alt-arts/preferences`, {
        familyId: family.familyId,
        faction: family.faction,
        rarity: family.rarity,
        slotReferences: savedRefs,
      })
      .pipe(
        tap(() => {
          this.invalidateAltArtCache();
          this.preferenceSavedSubject.next({ family, slotReferences: savedRefs });
        }),
      );
  }

  /** Lists unopened boosters (`GET /api/boosters`) with local cover image mapping. */
  listBoosters(): Observable<BoosterItem[]> {
    if (!this.baseUrl) return of([]);
    const params = new HttpParams().set('locale', uiLocale());
    return this.http.get<BoosterItem[]>(`${this.baseUrl}/api/boosters`, { params }).pipe(
      map((list) =>
        (Array.isArray(list) ? list : []).map((b) => ({
          ...b,
          imagePath: this.mapBoosterImage(b.imagePath),
        })),
      ),
    );
  }

  /** Opens `quantity` boosters of `boosterTypeKey` (`POST /api/boosters/{key}/open`). */
  openBooster(boosterTypeKey: string, quantity = 1): Observable<OpenedCard[]> {
    if (!this.baseUrl) return of([]);
    const params = new HttpParams().set('locale', cardLocale());
    return this.http
      .post<RawOpenedCard[]>(`${this.baseUrl}/api/boosters/${encodeURIComponent(boosterTypeKey)}/open`, { quantity }, { params })
      .pipe(
        tap(() => this.invalidateAltArtCache()),
        map((cards) =>
          (Array.isArray(cards) ? cards : []).map((c) => ({
            ...c,
            reference: c.reference ?? c.cardReference ?? '',
          })),
        ),
      );
  }

  /** Lists ownership history events (`GET /api/history`). */
  listHistory(): Observable<HistoryEventSummary[]> {
    if (!this.baseUrl) return of([]);
    const params = new HttpParams().set('locale', uiLocale());
    return this.http
      .get<HistoryEventSummary[]>(`${this.baseUrl}/api/history`, { params })
      .pipe(map((res) => (Array.isArray(res) ? res : [])));
  }

  /** Loads details of a single ownership history event (`GET /api/history/{id}`). */
  historyDetail<T>(id: number): Observable<T> {
    if (!this.baseUrl) return throwError(() => new Error('Ownership API not configured'));
    const params = new HttpParams().set('locale', uiLocale());
    return this.http.get<T>(`${this.baseUrl}/api/history/${encodeURIComponent(String(id))}`, { params });
  }

  private mapBoosterImage(rawPath: string | null | undefined): string | null {
    if (!rawPath) return null;
    const file = rawPath.split('/').pop()?.trim() ?? '';
    if (!file || file === '.' || file === '..' || !/^[A-Za-z0-9._-]+$/.test(file)) return null;
    return this.host.siteUrl(`/features/ownership/assets/boosters/${file}`);
  }
}
