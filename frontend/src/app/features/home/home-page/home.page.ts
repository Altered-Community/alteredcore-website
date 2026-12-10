import { Component, afterNextRender, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { extractApiError } from '../../../core/http/api-error';
import { SiteApiService, type SiteHomePayload } from '../../../core/site-api/site-api.service';
import { AcButton } from '../../../ui/buttons';
import { AcTextValue } from '../../../ui/fields';
import { AcIcon } from '../../../ui/icon';
import { AcRichContent } from '../../../ui/rich-content/rich-content';
import { resolveSiteRouteTarget, type SiteRouteTarget } from '../../../shell/site-route';
import { NewsCardComponent } from '../../news/news-card/news-card';

export type AnnouncementTone = 'info' | 'success' | 'warning' | 'danger' | 'neutral';

@Component({
  selector: 'app-home-page',
  imports: [RouterLink, AcButton, AcIcon, AcRichContent, AcTextValue, NewsCardComponent],
  templateUrl: './home.page.html',
  styleUrl: './home.page.scss',
})
export class HomePage {
  private readonly api = inject(SiteApiService);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly features = inject(FeatureAccess);

  protected readonly loading = signal(true);
  protected readonly error = signal(false);
  protected readonly data = signal<SiteHomePayload | null>(null);

  protected readonly nlEmail = signal('');
  protected readonly nlBusy = signal(false);
  protected readonly nlFeedback = signal<{ tone: 'success' | 'danger'; text: string } | null>(null);

  protected readonly newsCards = computed(() => this.data()?.news ?? []);

  protected readonly announcementParts = computed(() => {
    const ann = this.data()?.announcement;
    if (!ann) return null;
    const text = ann.text ?? '';
    const rawLinkUrl = ann.linkUrl ?? '';
    const linkUrl = rawLinkUrl && this.features.isUrlVisible(rawLinkUrl) ? rawLinkUrl : '';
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
    const cleanText = rawLinkUrl && !linkUrl && text.includes('{link}') ? text.replace('{link}', ann.linkLabel || '') : text;
    return { before: cleanText, linkLabel: '', linkUrl: '', isBlank: false, after: '' };
  });

  protected readonly showBannerCta = computed(() => {
    const b = this.data()?.banner;
    return !!b?.btnLabel && !!b?.btnUrl && this.features.isUrlVisible(b.btnUrl);
  });

  protected readonly emailPlaceholder = $localize`:@@home.newsletter.placeholder:Votre adresse e-mail`;
  protected readonly shopAlt = $localize`:@@home.shop.alt:Prototypes Dotouffu boutique`;

  protected bannerBgImage(rawUrl: string | null | undefined): string | null {
    const url = rawUrl?.trim();
    if (!url) return null;
    const escaped = url.replace(/["\\()\r\n]/g, (ch) => encodeURIComponent(ch));
    return `url("${escaped}")`;
  }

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

  protected routeOf(url: string): SiteRouteTarget | null {
    return resolveSiteRouteTarget(url, this.bootstrap.baseUrl());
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
      this.nlFeedback.set({
        tone: 'danger',
        text: extractApiError(err, $localize`:@@home.newsletter.error:Une erreur est survenue.`),
      });
    } finally {
      this.nlBusy.set(false);
    }
  }

  protected announcementTone(color: string): AnnouncementTone {
    switch (color) {
      case 'success':
      case 'warning':
      case 'danger':
        return color;
      case 'secondary':
      case 'light':
      case 'dark':
      case 'neutral':
        return 'neutral';
      default:
        return 'info';
    }
  }
}
