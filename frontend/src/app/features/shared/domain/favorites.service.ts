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
  /** Favorites can be read and changed: a signed-in user on the site while cards feature is active. */
  readonly enabled = computed(() => this.auth.isLoggedIn() && this.features.isActive('cards'));

  constructor() {
    effect(() => {
      const user = this.enabled() ? this.auth.username() : null;
      untracked(() => {
        this.refs.set(new Set());
        if (user) this.loadAll().subscribe({ next: (refs) => this.refs.set(new Set(refs)), error: () => undefined });
      });
    });
  }

  has(reference: string): boolean {
    return this.refs().has(reference);
  }

  /** Adds or removes `card`; the star follows the site's answer. */
  toggle(card: Card): void {
    const ref = card.reference;
    if (this.pending.has(ref)) return;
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
          this.pending.delete(ref);
          if (!res?.ok) return;
          this.refs.update((set) => {
            const next = new Set(set);
            if (res.favorited) next.add(ref);
            else next.delete(ref);
            return next;
          });
        },
        error: () => this.pending.delete(ref),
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
