import { DOCUMENT } from '@angular/common';
import { Component, ElementRef, OnDestroy, afterRenderEffect, computed, inject, input } from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { SiteBootstrapService } from '../../core/bootstrap/site-bootstrap.service';
import { AcOverlayService } from '../overlay';
import { RichCardLightboxOverlay } from './rich-card-lightbox';
import { parseCardEmbedDataset, resolveRichLinkRoute } from './rich-links';
import { RichScriptRunner } from './rich-scripts';

/**
 * Renders trusted server-rendered CMS / shortcode HTML, wiring `.altered-card-embed` lightboxes,
 * intercepting internal site links for SPA navigation, and optionally delegating embedded CMS
 * `<script>` execution to `RichScriptRunner` (for admin-authored interactive data/contest pages).
 */
@Component({
  selector: 'ac-rich-content',
  host: {
    '(click)': 'onClick($event)',
    '[class.ac-prose]': 'prose()',
    '[innerHTML]': 'rendered()',
  },
  templateUrl: './rich-content.html',
  styleUrl: './rich-content.scss',
})
export class AcRichContent implements OnDestroy {
  private readonly sanitizer = inject(DomSanitizer);
  private readonly router = inject(Router);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly overlay = inject(AcOverlayService);
  private readonly doc = inject(DOCUMENT);
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly scripts = new RichScriptRunner();

  readonly html = input('');
  readonly trusted = input(false);
  readonly prose = input(false);
  readonly executeScripts = input(false);

  protected readonly rendered = computed<SafeHtml>(() => {
    const raw = this.html();
    if (!raw) return '';
    if (this.trusted()) {
      return this.sanitizer.bypassSecurityTrustHtml(raw);
    }
    return raw;
  });

  constructor() {
    afterRenderEffect(() => {
      const raw = this.html();
      const run = this.trusted() && this.executeScripts() && !!raw;
      if (run) {
        void this.scripts.run(this.el, this.doc);
      } else {
        this.scripts.cleanup();
      }
    });
  }

  ngOnDestroy(): void {
    this.scripts.cleanup();
  }

  protected onClick(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const embed = target.closest<HTMLElement>('.altered-card-embed');
    if (embed && this.el.contains(embed)) {
      event.preventDefault();
      const data = parseCardEmbedDataset(embed.dataset, embed.querySelector('img')?.src ?? '');
      this.overlay.open(RichCardLightboxOverlay, {
        title: data.ref || $localize`:@@cardZoom.detail:Accéder au détail`,
        width: 400,
        bare: true,
        data,
      });
      return;
    }

    const anchor = target.closest<HTMLAnchorElement>('a[href]');
    if (!anchor || !this.el.contains(anchor)) return;
    if (anchor.target === '_blank' || anchor.hasAttribute('download') || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
      return;
    }
    const spaPath = resolveRichLinkRoute(anchor.getAttribute('href') ?? '', this.bootstrap.baseUrl());
    if (spaPath) {
      event.preventDefault();
      void this.router.navigateByUrl(spaPath);
    }
  }
}
