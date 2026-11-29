import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable, catchError, map, of } from 'rxjs';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { cardLocale } from '../../../core/i18n/locale.service';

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

/**
 * Digital ownership (`OWNERSHIP_API_URL`, through the site's relay `AlteredCore.services.ownership`): the families of
 * illustrations, the copies the player owns and their default alt arts (`core/alt-art-defaults.ts`). Any error leaves
 * the cards as they are: the deck never fails because of this service.
 */
@Service()
export class OwnershipApiService {
  private readonly http = inject(HttpClient);
  private readonly bootstrap = inject(SiteBootstrapService);

  get baseUrl(): string {
    return this.bootstrap.ownershipApiUrl();
  }

  /**
   * Families and illustrations of `references`, by reference (none for a card with a single illustration), from the
   * site's `deck-alt-arts` (feature cards), which also finds the family of a reprint.
   */
  altArtChoices(references: string[]): Observable<Record<string, AltArtChoice>> {
    if (!this.baseUrl || !references.length) return of({});
    const params = references.reduce((p, r) => p.append('ref[]', r), new HttpParams());
    const url = this.bootstrap.siteUrl('/api/cards/deck-alt-arts');
    return this.http.get<{ groups?: Record<string, AltArtFamily>; options?: Record<string, AltArtOptions> }>(url, { params }).pipe(
      map((res) => {
        const out: Record<string, AltArtChoice> = {};
        for (const [ref, family] of Object.entries(res?.groups ?? {})) {
          const options = res.options?.[familyKey(family)];
          if (options?.options?.length) out[ref] = { family, options };
        }
        return out;
      }),
      catchError(() => of({})),
    );
  }

  /**
   * The token families with several illustrations (their prints: the player's preference, or a deck's own choice in its
   * `altArtOverrides.tokens`), from the site's `alt-art-search` (feature ownership).
   */
  tokenAltArts(): Observable<(AltArtChoice & { name: string })[]> {
    if (!this.baseUrl) return of([]);
    const params = ['TOKEN', 'TOKEN_LANDMARK_PERMANENT', 'TOKEN_MANA']
      .reduce((p, t) => p.append('type[]', t), new HttpParams())
      .set('hideNonChoices', 'false')
      .set('locale', cardLocale());
    const url = this.bootstrap.siteUrl('/api/ownership/alt-art-search');
    return this.http
      .get<{ families?: (AltArtFamily & { name?: string | Record<string, string> })[]; options?: Record<string, AltArtOptions> }>(url, { params })
      .pipe(
        map((res) =>
          (res?.families ?? []).flatMap((f) => {
            const options = res.options?.[familyKey(f)];
            const name = typeof f.name === 'string' ? f.name : f.name?.[cardLocale()] ?? '';
            return options?.options?.length ? [{ family: { familyId: f.familyId, faction: f.faction, rarity: f.rarity }, options, name }] : [];
          }),
        ),
      );
  }

  /** Paginated multi-art families and slot options for the Alt-Arts page (`/api/ownership/alt-art-search`). */
  searchAltArts(query: { name?: string; hideNonChoices?: boolean; skip?: number } = {}): Observable<AltArtSearchResult> {
    let params = new HttpParams()
      .set('locale', cardLocale())
      .set('hideNonChoices', query.hideNonChoices === false ? 'false' : 'true')
      .set('skip', String(query.skip ?? 0));
    const q = query.name?.trim();
    if (q) params = params.set('name', q);
    return this.http
      .get<{ families?: AltArtFamily[]; options?: Record<string, AltArtOptions>; hasMore?: boolean }>(
        this.bootstrap.siteUrl('/api/ownership/alt-art-search'),
        { params },
      )
      .pipe(
        map((res) => {
          const sortedOptions: Record<string, AltArtOptions> = {};
          for (const [key, val] of Object.entries(res?.options ?? {})) {
            sortedOptions[key] = {
              options: val.options,
              slots: [...val.slots].sort((a, b) => a.slotIndex - b.slotIndex),
            };
          }
          return {
            families: res?.families ?? [],
            options: sortedOptions,
            hasMore: !!res?.hasMore,
          };
        }),
      );
  }

  /** Which illustration each copy slot of a family shows (`PUT /api/alt-arts/preferences`); errors reach the caller. */
  setAltArtPreference(family: AltArtFamily, slotReferences: string[]): Observable<void> {
    return this.http.put<void>(`${this.baseUrl}/api/alt-arts/preferences`, {
      familyId: family.familyId,
      faction: family.faction,
      rarity: family.rarity,
      slotReferences,
    });
  }
}
