import { afterNextRender, Component, computed, inject, signal } from '@angular/core';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { SiteApiService, type SiteHomePayload, type SiteNewsItem } from '../../../core/site-api/site-api.service';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';
import { AcRichContent } from '../../../ui/rich-content/rich-content';

function toSafeYoutubeUrl(sanitizer: DomSanitizer, url: string | null): SafeResourceUrl | null {
  if (!url) return null;
  if (!/^https:\/\/www\.youtube(?:-nocookie)?\.com\/embed\/[A-Za-z0-9_-]+/.test(url)) return null;
  return sanitizer.bypassSecurityTrustResourceUrl(url);
}

@Component({
  selector: 'app-home-page',
  imports: [RouterLink, AcButton, AcIcon, AcRichContent],
  templateUrl: './home.page.html',
  styleUrl: './home.page.scss',
})
export class HomePage {
  private readonly api = inject(SiteApiService);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly sanitizer = inject(DomSanitizer);

  protected readonly loading = signal(true);
  protected readonly error = signal(false);
  protected readonly data = signal<SiteHomePayload | null>(null);

  protected readonly nlEmail = signal('');
  protected readonly nlBusy = signal(false);
  protected readonly nlFeedback = signal<{ tone: 'success' | 'danger'; text: string } | null>(null);

  protected readonly newsCards = computed(() => {
    const items = this.data()?.news ?? [];
    return items.map((item) => ({
      ...item,
      safeYoutube: toSafeYoutubeUrl(this.sanitizer, item.youtubeEmbedUrl),
      routePath: item.isRss ? item.url : `/pages/news-detail`,
      routeQuery: item.isRss ? undefined : item.slug ? { slug: item.slug } : { id: item.id },
    }));
  });

  protected readonly announcementParts = computed(() => {
    const ann = this.data()?.announcement;
    if (!ann) return null;
    const text = ann.text ?? '';
    const linkUrl = ann.linkUrl ?? '';
    if (linkUrl && text.includes('{link}')) {
      const idx = text.indexOf('{link}');
      return {
        before: text.slice(0, idx),
        linkLabel: ann.linkLabel || linkUrl,
        linkUrl,
        isBlank: ann.linkTarget === '_blank',
        after: text.slice(idx + 6),
      };
    }
    return { before: text, linkLabel: '', linkUrl: '', isBlank: false, after: '' };
  });

  protected readonly emailPlaceholder = $localize`:@@home.newsletter.placeholder:Votre adresse e-mail`;
  protected readonly shopAlt = $localize`:@@home.shop.alt:Prototypes Dotouffu boutique`;

  constructor() {
    afterNextRender(() => {
      void this.load();
    });
  }

  protected async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(false);
    try {
      const res = await this.api.getHome();
      this.data.set(res);
    } catch {
      this.error.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  protected isExternal(url: string): boolean {
    return /^https?:\/\//i.test(url);
  }

  protected toInternalRoute(url: string): string {
    const base = this.bootstrap.baseUrl().replace(/\/+$/, '');
    if (base && url.startsWith(base)) return url.slice(base.length) || '/';
    return url.startsWith('/') ? url : `/${url}`;
  }

  protected onEmailInput(event: Event): void {
    const target = event.target;
    if (target instanceof HTMLInputElement) this.nlEmail.set(target.value);
  }

  protected async submitNewsletter(event: Event, useAccount = false): Promise<void> {
    event.preventDefault();
    if (this.nlBusy()) return;
    this.nlBusy.set(true);
    this.nlFeedback.set(null);
    try {
      const res = await this.api.subscribeNewsletter(useAccount ? '' : this.nlEmail().trim(), useAccount);
      this.nlFeedback.set({
        tone: res.ok ? 'success' : 'danger',
        text: res.message ?? res.error ?? $localize`:@@home.newsletter.done:Inscription mise à jour.`,
      });
      if (res.ok && !useAccount) this.nlEmail.set('');
    } catch (err: unknown) {
      const e = err as { error?: { error?: string } };
      this.nlFeedback.set({
        tone: 'danger',
        text: e.error?.error ?? $localize`:@@home.newsletter.error:Une erreur est survenue.`,
      });
    } finally {
      this.nlBusy.set(false);
    }
  }

  protected trackNews(item: SiteNewsItem): number {
    return item.id;
  }
}
