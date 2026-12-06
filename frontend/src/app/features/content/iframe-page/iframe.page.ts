import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { PageTitle } from '../../../core/router/ac-title.strategy';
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
  private readonly pageTitle = inject(PageTitle);
  private readonly destroyRef = inject(DestroyRef);
  private readonly doc = inject(DOCUMENT);
  private loadToken = 0;
  private lastNav = 0;

  protected readonly loading = signal(true);
  protected readonly frameLoading = signal(true);
  protected readonly notFound = signal(false);
  protected readonly loadError = signal(false);
  protected readonly page = signal<SitePagePayload | null>(null);

  protected readonly safeHref = computed<string | null>(() => this.externalUrl(this.page()?.iframeUrl));

  protected readonly safeUrl = computed<SafeResourceUrl | null>(() => {
    const raw = this.safeHref();
    if (!raw) return null;
    return this.sanitizer.bypassSecurityTrustResourceUrl(raw);
  });

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const nav = Number(params.get('nav') || '0');
      this.lastNav = nav;
      void this.load(nav);
    });
  }

  protected retry(): void {
    void this.load(this.lastNav);
  }

  private markNotFound(): void {
    this.page.set(null);
    this.frameLoading.set(false);
    this.loadError.set(false);
    this.notFound.set(true);
    this.pageTitle.set($localize`:@@title.notFound:Page introuvable`);
  }

  private async load(nav: number): Promise<void> {
    const token = ++this.loadToken;
    if (!Number.isInteger(nav) || nav <= 0) {
      this.loading.set(false);
      this.markNotFound();
      return;
    }
    this.loading.set(true);
    this.frameLoading.set(true);
    this.notFound.set(false);
    this.loadError.set(false);
    try {
      const res = await this.api.getPage({ nav });
      if (token !== this.loadToken || this.destroyRef.destroyed) return;
      if (!this.externalUrl(res.iframeUrl)) {
        this.markNotFound();
        return;
      }
      this.page.set(res);
      if (res.title) {
        this.pageTitle.set(res.title);
      }
    } catch (err: unknown) {
      if (token !== this.loadToken || this.destroyRef.destroyed) return;
      if (err instanceof HttpErrorResponse && err.status !== 404) {
        this.page.set(null);
        this.frameLoading.set(false);
        this.loadError.set(true);
      } else {
        this.markNotFound();
      }
    } finally {
      if (token === this.loadToken && !this.destroyRef.destroyed) this.loading.set(false);
    }
  }

  private externalUrl(raw: string | null | undefined): string | null {
    const trimmed = (raw ?? '').trim();
    if (!/^https?:\/\//i.test(trimmed)) return null;
    try {
      const target = new URL(trimmed);
      if (target.username || target.password) return null;
      const isHttps = target.protocol === 'https:';
      const isLocalHttp =
        target.protocol === 'http:' && (target.hostname === 'localhost' || target.hostname === '127.0.0.1');
      if (!isHttps && !isLocalHttp) return null;
      const origin = this.doc.location?.origin;
      if (origin && target.origin === origin) return null;
      return target.href;
    } catch {
      return null;
    }
  }

  protected onFrameLoad(): void {
    this.frameLoading.set(false);
  }
}
