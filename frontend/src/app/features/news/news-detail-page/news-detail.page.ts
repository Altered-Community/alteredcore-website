import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { PageTitle } from '../../../core/router/ac-title.strategy';
import { SiteApiService, type SiteNewsDetailPayload } from '../../../core/site-api/site-api.service';
import { toSafeYoutubeUrl } from '../../../core/youtube';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';
import { AcRichContent } from '../../../ui/rich-content/rich-content';

@Component({
  selector: 'app-news-detail-page',
  imports: [RouterLink, AcButton, AcIcon, AcRichContent],
  templateUrl: './news-detail.page.html',
  styleUrl: './news-detail.page.scss',
})
export class NewsDetailPage {
  private readonly api = inject(SiteApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly pageTitle = inject(PageTitle);
  private readonly destroyRef = inject(DestroyRef);
  private loadToken = 0;
  private lastQuery: { slug: string; id: number; preview: boolean } = { slug: '', id: 0, preview: false };

  protected readonly loading = signal(true);
  protected readonly notFound = signal(false);
  protected readonly loadError = signal(false);
  protected readonly article = signal<SiteNewsDetailPayload | null>(null);
  protected readonly safeYoutube = computed<SafeResourceUrl | null>(() =>
    toSafeYoutubeUrl(this.sanitizer, this.article()?.youtubeEmbedUrl ?? null),
  );

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const slug = (params.get('slug') ?? '').trim();
      const id = Number(params.get('id') || '0');
      const preview = params.get('preview') === '1';
      this.lastQuery = { slug, id, preview };
      void this.load(slug, id, preview);
    });
  }

  protected retry(): void {
    const { slug, id, preview } = this.lastQuery;
    void this.load(slug, id, preview);
  }

  private markNotFound(): void {
    this.article.set(null);
    this.loadError.set(false);
    this.notFound.set(true);
    this.pageTitle.set($localize`:@@title.notFound:Page introuvable`);
  }

  private async load(slug: string, id: number, preview: boolean): Promise<void> {
    const token = ++this.loadToken;
    const validId = Number.isInteger(id) && id > 0;
    if (!slug && !validId) {
      this.loading.set(false);
      this.markNotFound();
      return;
    }
    this.loading.set(true);
    this.notFound.set(false);
    this.loadError.set(false);
    try {
      const res = await this.api.getNewsDetail({
        slug: slug || undefined,
        id: validId ? id : undefined,
        preview,
      });
      if (token !== this.loadToken || this.destroyRef.destroyed) return;
      this.article.set(res);
      this.pageTitle.set(res.title);
    } catch (err: unknown) {
      if (token !== this.loadToken || this.destroyRef.destroyed) return;
      if (err instanceof HttpErrorResponse && err.status !== 404) {
        this.article.set(null);
        this.loadError.set(true);
      } else {
        this.markNotFound();
      }
    } finally {
      if (token === this.loadToken && !this.destroyRef.destroyed) this.loading.set(false);
    }
  }
}
