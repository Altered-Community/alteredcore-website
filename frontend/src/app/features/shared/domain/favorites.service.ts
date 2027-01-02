import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Service, computed, effect, inject, signal, untracked } from '@angular/core';
import { EMPTY, expand, map, reduce, type Observable } from 'rxjs';
import { AuthSession } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { cardLocale } from '../../../core/i18n/locale.service';
import { setOfReference } from './card-art';
import type { Card } from './models';

interface FavoritesPage {
  member: { reference?: string }[];
  lastPage: number;
}

/**
 * The user's favorite cards, the site's (feature cards: `favorites-search`, `favorites-toggle`, table
 * `{favorites}`), so a star set here shows on the site and the other way round. Signed in only.
 */
@Service()
export class FavoritesService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthSession);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly features = inject(FeatureAccess);
  private readonly refs = signal<ReadonlySet<string>>(new Set());
  private readonly pending = new Set<string>();
  private readonly localOverrides = new Map<string, boolean>();
  private loading = false;
  private readonly retryTick = signal(0);
  private sessionGen = 0;
  /** Favorites can be read and changed: a signed-in user on the site while cards feature is active. */
  readonly enabled = computed(() => this.auth.isLoggedIn() && this.features.isActive('cards'));
  /** True when the initial favorites load failed (recoverable via `retry()`). */
  readonly loadError = signal(false);
  /** Monotonically incremented whenever a `toggle()` fails (HTTP error or `{ ok: false }`). */
  readonly lastError = signal(0);

  constructor() {
    effect((onCleanup) => {
      const user = this.enabled() ? this.auth.username() : null;
      this.retryTick();
      const gen = ++this.sessionGen;
      untracked(() => {
        this.refs.set(new Set());
        this.pending.clear();
        this.localOverrides.clear();
        this.loading = false;
        this.loadError.set(false);
        if (!user) return;
        this.loading = true;
        const sub = this.loadAll().subscribe({
          next: (refs) => {
            if (gen !== this.sessionGen) return;
            this.loading = false;
            this.loadError.set(false);
            const merged = new Set(refs);
            for (const [ref, favorited] of this.localOverrides) {
              if (favorited) merged.add(ref);
              else merged.delete(ref);
            }
            this.localOverrides.clear();
            this.refs.set(merged);
          },
          error: () => {
            if (gen !== this.sessionGen) return;
            this.loading = false;
            this.loadError.set(true);
            this.localOverrides.clear();
          },
        });
        onCleanup(() => sub.unsubscribe());
      });
    });
  }

  retry(): void {
    this.retryTick.update((n) => n + 1);
  }

  has(reference: string): boolean {
    return this.refs().has(reference);
  }

  /** Adds or removes `card`; the star follows the site's answer. */
  toggle(card: Card): void {
    if (!this.enabled()) return;
    const ref = card.reference;
    if (this.pending.has(ref)) return;
    const gen = this.sessionGen;
    this.pending.add(ref);
    const body = new URLSearchParams({
      card_ref: ref,
      faction: card.faction?.code ?? '',
      rarity: card.rarity?.reference ?? '',
      card_set: card.set?.reference ?? setOfReference(ref),
    }).toString();
    this.http
      .post<{ ok?: boolean; favorited?: boolean }>(`${this.base()}/favorites-toggle`, body, {
        headers: new HttpHeaders({ 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }),
      })
      .subscribe({
        next: (res) => {
          if (gen !== this.sessionGen) return;
          this.pending.delete(ref);
          if (!res?.ok) {
            this.lastError.update((n) => n + 1);
            return;
          }
          const favorited = Boolean(res.favorited);
          if (this.loading) this.localOverrides.set(ref, favorited);
          this.refs.update((set) => {
            const next = new Set(set);
            if (favorited) next.add(ref);
            else next.delete(ref);
            return next;
          });
        },
        error: () => {
          if (gen !== this.sessionGen) return;
          this.pending.delete(ref);
          this.lastError.update((n) => n + 1);
        },
      });
  }

  /** Every favorite reference, page after page (200 a page, the batch limit of the endpoint). */
  private loadAll(): Observable<string[]> {
    const base = this.base();
    const page = (n: number) =>
      this.http
        .get<FavoritesPage>(`${base}/favorites-search`, { params: { page: n, itemsPerPage: 200, locale: cardLocale() } })
        .pipe(map((res) => ({ n, res })));
    return page(1).pipe(
      expand(({ n, res }) => (n < (res.lastPage ?? 1) && n < 50 ? page(n + 1) : EMPTY)),
      reduce((all: string[], { res }) => [...all, ...(res.member ?? []).map((c) => c.reference ?? '').filter(Boolean)], []),
    );
  }

  private base(): string {
    return this.bootstrap.siteUrl('/api/cards');
  }
}
