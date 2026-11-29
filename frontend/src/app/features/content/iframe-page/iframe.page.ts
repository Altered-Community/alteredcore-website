import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DomSanitizer, Title, type SafeResourceUrl } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { SiteApiService, type SitePagePayload } from '../../../core/site-api/site-api.service';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';

@Component({
  selector: 'app-iframe-page',
  imports: [RouterLink, AcButton, AcIcon],
  templateUrl: './iframe.page.html',
  styleUrl: './iframe.page.scss',
})
export class IframePage {
  private readonly api = inject(SiteApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly title = inject(Title);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly doc = inject(DOCUMENT);
  private loadToken = 0;

  protected readonly loading = signal(true);
  protected readonly frameLoading = signal(true);
  protected readonly notFound = signal(false);
  protected readonly page = signal<SitePagePayload | null>(null);

  protected readonly safeHref = computed<string | null>(() => {
    const raw = (this.page()?.iframeUrl ?? '').trim();
    if (!/^https?:\/\//i.test(raw)) return null;
    try {
      const target = new URL(raw);
      const origin = this.doc.location?.origin;
      if (origin && target.origin === origin) return null;
      return target.href;
    } catch {
      return null;
    }
  });

  protected readonly safeUrl = computed<SafeResourceUrl | null>(() => {
    const raw = this.safeHref();
    if (!raw) return null;
    return this.sanitizer.bypassSecurityTrustResourceUrl(raw);
  });

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const nav = Number(params.get('nav') || '0');
      void this.load(nav);
    });
  }

  private async load(nav: number): Promise<void> {
    const token = ++this.loadToken;
    if (!nav || nav <= 0) {
      this.loading.set(false);
      this.frameLoading.set(false);
      this.notFound.set(true);
      return;
    }
    this.loading.set(true);
    this.frameLoading.set(true);
    this.notFound.set(false);
    try {
      const res = await this.api.getPage({ nav });
      if (token !== this.loadToken) return;
      this.page.set(res);
      const rawUrl = (res.iframeUrl ?? '').trim();
      const origin = this.doc.location?.origin;
      let urlValid = false;
      if (/^https?:\/\//i.test(rawUrl)) {
        try {
          urlValid = !origin || new URL(rawUrl).origin !== origin;
        } catch {
          urlValid = false;
        }
      }
      if (!urlValid) this.frameLoading.set(false);
      if (res.title) {
        this.title.setTitle(`${res.title} — ${this.bootstrap.siteName()}`);
      }
    } catch {
      if (token === this.loadToken) {
        this.frameLoading.set(false);
        this.notFound.set(true);
      }
    } finally {
      if (token === this.loadToken) this.loading.set(false);
    }
  }

  protected onFrameLoad(): void {
    this.frameLoading.set(false);
  }
}
