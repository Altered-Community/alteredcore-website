import { DOCUMENT } from '@angular/common';
import { Component, ElementRef, OnDestroy, afterRenderEffect, computed, inject, input } from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { SiteBootstrapService } from '../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../core/features/feature-access.service';
import { AcOverlayService } from '../overlay';
import { parseCardEmbedDataset, resolveRichLinkRoute } from './rich-links';
import { RichScriptRunner } from './rich-scripts';
import { StickyTabbarScrollGuard, adaptLegacyDarkCmsHtml } from './rich-theme';

const UNSAFE_HREF_SCHEME = /^\s*(?:javascript|data|vbscript):/i;

/**
 * Renders trusted server-rendered CMS / shortcode HTML, wiring `.altered-card-embed` lightboxes,
 * intercepting internal site links for SPA navigation, and optionally delegating embedded CMS
 * `<script>` execution to `RichScriptRunner` (for admin-authored interactive data/contest pages).
 */
@Component({
  selector: 'ac-rich-content',
  host: {
    '(click)': 'onClick($event)',
    '(keydown)': 'onKeydown($event)',
    '[class.ac-prose]': 'prose()',
    '[class.ac-cms-themed]': 'adapted().adapted',
    '[innerHTML]': 'rendered()',
  },
  templateUrl: './rich-content.html',
  styleUrl: './rich-content.scss',
})
export class AcRichContent implements OnDestroy {
  private readonly sanitizer = inject(DomSanitizer);
  private readonly router = inject(Router);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly features = inject(FeatureAccess);
  private readonly overlay = inject(AcOverlayService);
  private readonly doc = inject(DOCUMENT);
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly scripts = new RichScriptRunner();
  private readonly tabbarScrollGuard = new StickyTabbarScrollGuard();
  private readonly blockedAnchors = new WeakMap<HTMLSpanElement, HTMLAnchorElement>();
  private readonly onCaptureClickBound = (event: MouseEvent) => {
    if (this.trusted() && this.executeScripts()) {
      this.tabbarScrollGuard.handleCaptureClick(event, this.el, this.doc);
    }
  };
  private destroyed = false;

  readonly html = input('');
  readonly trusted = input(false);
  readonly prose = input(false);
  readonly executeScripts = input(false);

  protected readonly adapted = computed(() => {
    const raw = this.html();
    if (!raw || !this.trusted()) return { html: raw, adapted: false };
    return adaptLegacyDarkCmsHtml(raw);
  });

  protected readonly rendered = computed<SafeHtml>(() => {
    const { html } = this.adapted();
    if (!html) return '';
    if (this.trusted()) {
      return this.sanitizer.bypassSecurityTrustHtml(html);
    }
    return html;
  });

  constructor() {
    this.el.addEventListener('click', this.onCaptureClickBound, true);
    afterRenderEffect(() => {
      const raw = this.html();
      const run = this.trusted() && this.executeScripts() && !!raw;
      this.enhanceCardEmbeds();
      if (run) {
        void this.scripts.run(this.el, this.doc);
      } else {
        this.scripts.cleanup();
      }
    });
    afterRenderEffect(() => {
      this.html();
      this.trusted();
      this.bootstrap.flags();
      this.bootstrap.isAdmin();
      this.neutralizeBlockedAnchors();
    });
  }

  private enhanceCardEmbeds(): void {
    const embeds = Array.from(this.el.querySelectorAll<HTMLElement>('.altered-card-embed'));
    for (const embed of embeds) {
      if (embed.matches('a[href], button')) continue;
      if (!embed.hasAttribute('tabindex')) embed.setAttribute('tabindex', '0');
      if (!embed.hasAttribute('role')) embed.setAttribute('role', 'button');
      if (!embed.hasAttribute('aria-haspopup')) embed.setAttribute('aria-haspopup', 'dialog');
      if (!embed.hasAttribute('aria-label') && !embed.hasAttribute('aria-labelledby')) {
        const hasText = !!embed.textContent?.trim();
        const hasImgAlt = !!embed.querySelector('img')?.alt?.trim();
        if (!hasText && !hasImgAlt) {
          const ref = embed.dataset['ref']?.trim();
          embed.setAttribute(
            'aria-label',
            ref
              ? $localize`:@@ui.cardTile.zoom:Agrandir ${ref}:name:`
              : $localize`:@@ui.richContent.enlargeCard:Agrandir la carte`,
          );
        }
      }
    }
  }

  private async openCardEmbed(embed: HTMLElement): Promise<void> {
    const img = embed.querySelector('img');
    const data = parseCardEmbedDataset(embed.dataset, img?.src ?? '', img?.alt ?? '');
    const { RichCardLightboxOverlay } = await import('./rich-card-lightbox');
    if (this.destroyed) return;
    this.overlay.open(RichCardLightboxOverlay, {
      title: data.ref || $localize`:@@cardZoom.detail:Accéder au détail`,
      width: 400,
      bare: true,
      data,
    });
  }

  private ensureBlankRel(anchor: HTMLAnchorElement): void {
    if (anchor.target.toLowerCase() !== '_blank') return;
    const tokens = new Set(
      (anchor.getAttribute('rel') ?? '')
        .split(/\s+/)
        .filter(Boolean)
        .map((t) => t.toLowerCase()),
    );
    tokens.add('noopener');
    tokens.add('noreferrer');
    anchor.setAttribute('rel', Array.from(tokens).join(' '));
  }

  private neutralizeBlockedAnchors(): void {
    const spans = Array.from(this.el.querySelectorAll<HTMLSpanElement>('span[data-ac-blocked-link]'));
    for (const span of spans) {
      const orig = this.blockedAnchors.get(span);
      if (!orig) continue;
      const href = orig.getAttribute('href') ?? '';
      if (this.features.isUrlVisible(href)) {
        this.ensureBlankRel(orig);
        while (span.firstChild) orig.appendChild(span.firstChild);
        span.replaceWith(orig);
        this.blockedAnchors.delete(span);
      }
    }
    const anchors = Array.from(this.el.querySelectorAll<HTMLAnchorElement>('a[href]'));
    for (const anchor of anchors) {
      const href = anchor.getAttribute('href') ?? '';
      if (!this.features.isUrlVisible(href)) {
        const span = this.doc.createElement('span');
        span.setAttribute('data-ac-blocked-link', '');
        while (anchor.firstChild) span.appendChild(anchor.firstChild);
        this.blockedAnchors.set(span, anchor);
        anchor.replaceWith(span);
      } else {
        this.ensureBlankRel(anchor);
      }
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.el.removeEventListener('click', this.onCaptureClickBound, true);
    this.tabbarScrollGuard.cleanup();
    this.scripts.cleanup();
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const embed = target.closest<HTMLElement>('.altered-card-embed');
    if (!embed || !this.el.contains(embed)) return;
    event.preventDefault();
    void this.openCardEmbed(embed);
  }

  protected onClick(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const embed = target.closest<HTMLElement>('.altered-card-embed');
    if (embed && this.el.contains(embed)) {
      event.preventDefault();
      void this.openCardEmbed(embed);
      return;
    }

    const anchor = target.closest<HTMLAnchorElement>('a[href]');
    if (!anchor || !this.el.contains(anchor)) return;
    const href = anchor.getAttribute('href') ?? '';
    if (UNSAFE_HREF_SCHEME.test(href) || !this.features.isUrlVisible(href)) {
      event.preventDefault();
      return;
    }
    this.ensureBlankRel(anchor);
    if (
      anchor.target.toLowerCase() === '_blank' ||
      anchor.hasAttribute('download') ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    const spaPath = resolveRichLinkRoute(href, this.bootstrap.baseUrl(), this.bootstrap.codePageSlugs());
    if (spaPath) {
      event.preventDefault();
      void this.router.navigateByUrl(spaPath);
    }
  }
}
