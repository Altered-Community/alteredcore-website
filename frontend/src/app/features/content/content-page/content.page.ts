import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { PageTitle } from '../../../core/router/ac-title.strategy';
import { SiteApiService, type SitePagePayload } from '../../../core/site-api/site-api.service';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';
import { AcRichContent } from '../../../ui/rich-content/rich-content';
import { NotFoundPage } from '../not-found-page/not-found.page';

@Component({
  selector: 'app-content-page',
  imports: [AcButton, AcIcon, AcRichContent, NotFoundPage],
  templateUrl: './content.page.html',
  styleUrl: './content.page.scss',
})
export class ContentPage {
  private readonly api = inject(SiteApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly pageTitle = inject(PageTitle);
  private readonly destroyRef = inject(DestroyRef);
  private loadToken = 0;
  private lastSlug = '';

  protected readonly loading = signal(true);
  protected readonly notFound = signal(false);
  protected readonly loadError = signal(false);
  protected readonly page = signal<SitePagePayload | null>(null);

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const slug = String(params.get('slug') ?? this.route.snapshot.data['slug'] ?? '');
      this.lastSlug = slug;
      void this.load(slug);
    });
  }

  protected allowScripts(page: SitePagePayload): boolean {
    if (page.type === 'privacy' || page.slug === 'privacy') return false;
    return (page as SitePagePayload & { allowScripts?: boolean }).allowScripts === true;
  }

  protected retry(): void {
    void this.load(this.lastSlug);
  }

  private markNotFound(): void {
    this.page.set(null);
    this.loadError.set(false);
    this.notFound.set(true);
    this.pageTitle.set($localize`:@@title.notFound:Page introuvable`);
  }

  private async load(slug: string): Promise<void> {
    const token = ++this.loadToken;
    if (!slug) {
      this.loading.set(false);
      this.markNotFound();
      return;
    }
    this.loading.set(true);
    this.notFound.set(false);
    this.loadError.set(false);
    try {
      const res = await this.api.getPage({ slug });
      if (token !== this.loadToken || this.destroyRef.destroyed) return;
      this.page.set(res);
      if (res.title) {
        this.pageTitle.set(res.title);
      }
    } catch (err: unknown) {
      if (token !== this.loadToken || this.destroyRef.destroyed) return;
      if (err instanceof HttpErrorResponse && err.status !== 404) {
        this.page.set(null);
        this.loadError.set(true);
      } else {
        this.markNotFound();
      }
    } finally {
      if (token === this.loadToken && !this.destroyRef.destroyed) this.loading.set(false);
    }
  }
}
