import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DomSanitizer, Title, type SafeResourceUrl } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { SiteApiService, type SiteNewsDetailPayload } from '../../../core/site-api/site-api.service';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';
import { AcRichContent } from '../../../ui/rich-content/rich-content';

function toSafeYoutubeUrl(sanitizer: DomSanitizer, url: string | null): SafeResourceUrl | null {
  if (!url) return null;
  if (!/^https:\/\/www\.youtube(?:-nocookie)?\.com\/embed\/[A-Za-z0-9_-]+/.test(url)) return null;
  return sanitizer.bypassSecurityTrustResourceUrl(url);
}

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
  private readonly title = inject(Title);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(true);
  protected readonly notFound = signal(false);
  protected readonly article = signal<SiteNewsDetailPayload | null>(null);
  protected readonly safeYoutube = computed<SafeResourceUrl | null>(() =>
    toSafeYoutubeUrl(this.sanitizer, this.article()?.youtubeEmbedUrl ?? null),
  );

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const slug = params.get('slug') ?? '';
      const id = Number(params.get('id') || '0');
      const preview = params.get('preview') === '1';
      void this.load(slug, id, preview);
    });
  }

  private async load(slug: string, id: number, preview: boolean): Promise<void> {
    if (!slug && !id) {
      this.loading.set(false);
      this.notFound.set(true);
      return;
    }
    this.loading.set(true);
    this.notFound.set(false);
    try {
      const res = await this.api.getNewsDetail({
        slug: slug || undefined,
        id: id > 0 ? id : undefined,
        preview,
      });
      this.article.set(res);
      this.title.setTitle(`${res.title} — ${this.bootstrap.siteName()}`);
    } catch {
      this.notFound.set(true);
    } finally {
      this.loading.set(false);
    }
  }
}
