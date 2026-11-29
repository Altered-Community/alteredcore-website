import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute } from '@angular/router';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { SiteApiService, type SitePagePayload } from '../../../core/site-api/site-api.service';
import { AcIcon } from '../../../ui/icon';
import { AcRichContent } from '../../../ui/rich-content/rich-content';

@Component({
  selector: 'app-content-page',
  imports: [AcIcon, AcRichContent],
  templateUrl: './content.page.html',
  styleUrl: './content.page.scss',
})
export class ContentPage {
  private readonly api = inject(SiteApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly title = inject(Title);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly destroyRef = inject(DestroyRef);
  private loadToken = 0;

  protected readonly loading = signal(true);
  protected readonly notFound = signal(false);
  protected readonly page = signal<SitePagePayload | null>(null);

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const slug = params.get('slug') ?? this.route.snapshot.data['slug'] ?? '';
      void this.load(String(slug));
    });
  }

  private async load(slug: string): Promise<void> {
    const token = ++this.loadToken;
    if (!slug) {
      this.loading.set(false);
      this.notFound.set(true);
      return;
    }
    this.loading.set(true);
    this.notFound.set(false);
    try {
      const res = await this.api.getPage({ slug });
      if (token !== this.loadToken) return;
      this.page.set(res);
      if (res.title) {
        this.title.setTitle(`${res.title} — ${this.bootstrap.siteName()}`);
      }
    } catch {
      if (token === this.loadToken) this.notFound.set(true);
    } finally {
      if (token === this.loadToken) this.loading.set(false);
    }
  }
}
