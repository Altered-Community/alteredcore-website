import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { SiteApiService, type SiteNewsListPayload } from '../../../core/site-api/site-api.service';
import { AcButton } from '../../../ui/buttons';
import { AcTextValue } from '../../../ui/fields';
import { AcIcon } from '../../../ui/icon';
import { NewsCardComponent } from '../news-card/news-card';

@Component({
  selector: 'app-news-list-page',
  imports: [AcButton, AcIcon, AcTextValue, NewsCardComponent],
  templateUrl: './news-list.page.html',
  styleUrl: './news-list.page.scss',
})
export class NewsListPage {
  private readonly api = inject(SiteApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private loadToken = 0;

  protected readonly loading = signal(true);
  protected readonly error = signal(false);
  protected readonly activeCat = signal<number | null>(null);
  protected readonly activePage = signal(1);
  protected readonly searchQuery = signal('');
  private readonly committedQuery = signal('');
  protected readonly payload = signal<SiteNewsListPayload | null>(null);

  protected readonly items = computed(() => this.payload()?.items ?? []);

  protected readonly pages = computed<(number | 'ellipsis-start' | 'ellipsis-end')[]>(() => {
    const total = this.payload()?.totalPages ?? 1;
    if (total <= 7) {
      return Array.from({ length: total }, (_, idx) => idx + 1);
    }
    const cur = Math.min(total, Math.max(1, this.activePage()));
    const start = Math.max(2, cur - 2);
    const end = Math.min(total - 1, cur + 2);
    const out: (number | 'ellipsis-start' | 'ellipsis-end')[] = [1];
    if (start > 2) out.push('ellipsis-start');
    for (let p = start; p <= end; p++) out.push(p);
    if (end < total - 1) out.push('ellipsis-end');
    out.push(total);
    return out;
  });

  protected readonly searchPlaceholder = $localize`:@@news.search.placeholder:Rechercher une actualité…`;

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const catRaw = params.get('cat');
      const cat = catRaw ? Number(catRaw) : null;
      const pRaw = params.get('p') ?? params.get('page');
      const parsedPage = Number(pRaw || '1');
      const page = Number.isFinite(parsedPage) ? Math.max(1, Math.floor(parsedPage)) : 1;
      const q = (params.get('q') ?? '').trim();
      this.activeCat.set(cat !== null && Number.isInteger(cat) && cat > 0 ? cat : null);
      this.activePage.set(page);
      this.committedQuery.set(q);
      this.searchQuery.set(q);
      void this.load();
    });
  }

  protected async load(): Promise<void> {
    const token = ++this.loadToken;
    this.loading.set(true);
    this.error.set(false);
    try {
      const res = await this.api.getNews({
        cat: this.activeCat(),
        page: this.activePage(),
        q: this.committedQuery(),
      });
      if (token !== this.loadToken) return;
      this.payload.set(res);
    } catch {
      if (token === this.loadToken) this.error.set(true);
    } finally {
      if (token === this.loadToken) this.loading.set(false);
    }
  }

  protected onSearchInput(event: Event): void {
    const target = event.target;
    if (target instanceof HTMLInputElement) this.searchQuery.set(target.value);
  }

  protected submitSearch(event: Event): void {
    event.preventDefault();
    void this.router.navigate(['/pages/news'], {
      queryParams: {
        cat: this.activeCat() ?? undefined,
        q: this.searchQuery().trim() || undefined,
      },
    });
  }

  protected selectCategory(catId: number | null): void {
    void this.router.navigate(['/pages/news'], {
      queryParams: {
        cat: catId ?? undefined,
        q: this.committedQuery() || undefined,
      },
    });
  }

  protected goPage(page: number): void {
    void this.router.navigate(['/pages/news'], {
      queryParams: {
        cat: this.activeCat() ?? undefined,
        p: page > 1 ? page : undefined,
        q: this.committedQuery() || undefined,
      },
    });
  }
}
