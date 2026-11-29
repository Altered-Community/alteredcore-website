import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DomSanitizer } from '@angular/platform-browser';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { SiteApiService, type SiteNewsListPayload } from '../../../core/site-api/site-api.service';
import { toSafeYoutubeUrl } from '../../../core/youtube';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';

@Component({
  selector: 'app-news-list-page',
  imports: [RouterLink, AcButton, AcIcon],
  templateUrl: './news-list.page.html',
  styleUrl: './news-list.page.scss',
})
export class NewsListPage {
  private readonly api = inject(SiteApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly destroyRef = inject(DestroyRef);
  private loadToken = 0;

  protected readonly loading = signal(true);
  protected readonly error = signal(false);
  protected readonly activeCat = signal<number | null>(null);
  protected readonly activePage = signal(1);
  protected readonly searchQuery = signal('');
  protected readonly payload = signal<SiteNewsListPayload | null>(null);

  protected readonly items = computed(() =>
    (this.payload()?.items ?? []).map((item) => ({
      ...item,
      safeYoutube: toSafeYoutubeUrl(this.sanitizer, item.youtubeEmbedUrl),
      routeQuery: item.slug ? { slug: item.slug } : { id: item.id },
    })),
  );

  protected readonly pages = computed(() => {
    const total = this.payload()?.totalPages ?? 1;
    return Array.from({ length: total }, (_, idx) => idx + 1);
  });

  protected readonly searchPlaceholder = $localize`:@@news.search.placeholder:Rechercher une actualité…`;

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const catRaw = params.get('cat');
      const cat = catRaw ? Number(catRaw) : null;
      const pRaw = params.get('p') ?? params.get('page');
      const page = Math.max(1, Number(pRaw || '1') || 1);
      const q = (params.get('q') ?? '').trim();
      this.activeCat.set(cat && Number.isFinite(cat) ? cat : null);
      this.activePage.set(page);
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
        q: this.searchQuery(),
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
        q: this.searchQuery().trim() || undefined,
      },
    });
  }

  protected goPage(page: number): void {
    void this.router.navigate(['/pages/news'], {
      queryParams: {
        cat: this.activeCat() ?? undefined,
        p: page > 1 ? page : undefined,
        q: this.searchQuery().trim() || undefined,
      },
    });
  }
}
