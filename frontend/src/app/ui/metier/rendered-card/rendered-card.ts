import { DOCUMENT } from '@angular/common';
import { Component, ElementRef, effect, inject, input, viewChild, type OnDestroy } from '@angular/core';
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  buildEmbeddedFontCss,
  type CardRenderData,
  type RenderedCardHandle,
} from '@ac/card-renderer';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { mountRenderedCardStage, waitForRenderedCardReady } from './rendered-card-stage';

/**
 * Live-rendered Altered card face backed by `@alteredcore/card-renderer` (`renderCardElement`).
 * Supports all rarities and card types so non-unique cards react immediately to language or
 * rules-reminder toggles without waiting for pre-baked CDN images.
 */
@Component({
  selector: 'ac-rendered-card',
  host: {
    '[attr.aria-hidden]': "decorative() ? 'true' : null",
  },
  templateUrl: './rendered-card.html',
  styleUrl: './rendered-card.scss',
})
export class AcRenderedCard implements OnDestroy {
  private readonly doc = inject(DOCUMENT);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly stageHost = viewChild<ElementRef<HTMLElement>>('stageHost');

  readonly card = input.required<CardRenderData>();
  readonly locale = input<string>('en');
  readonly eager = input<boolean>(false);
  /** True when nested inside an interactive `<button>` so inner roles stay hidden from a11y trees. */
  readonly decorative = input<boolean>(false);
  readonly footerCredit = input<string>('Altered Fan Content');

  private activeHandle: RenderedCardHandle | null = null;
  private destroyed = false;

  constructor() {
    effect(() => {
      const container = this.stageHost()?.nativeElement;
      const cardData = this.card();
      const locale = this.locale();
      const eager = this.eager();
      const footerCredit = this.footerCredit();

      if (!container) return;

      this.activeHandle?.cleanup();
      this.activeHandle = null;

      this.activeHandle = mountRenderedCardStage(container, this.doc, this.bootstrap, cardData, {
        locale,
        eager,
        footerCredit,
      });
    });
  }

  /** Renders the live card face to a 744x1039 PNG Blob (for the "Copy image" action). */
  async captureBlob(): Promise<Blob | null> {
    if (this.destroyed || !this.activeHandle) return null;
    const handle = this.activeHandle;
    const el = handle.element;
    const isAlive = () => !this.destroyed && el.isConnected;
    if (!isAlive()) return null;

    if (!(await waitForRenderedCardReady(handle, this.doc, this.bootstrap, isAlive))) {
      return null;
    }

    const assetsBaseUrl = this.bootstrap.siteUrl('/assets/card-renderer');
    const [{ toBlob }, fontEmbedCSS] = await Promise.all([
      import('html-to-image'),
      buildEmbeddedFontCss(assetsBaseUrl),
    ]);
    if (!isAlive()) return null;
    const width = el.offsetWidth || CARD_WIDTH;
    const pixelRatio = Math.max(1, CARD_WIDTH / width);
    return toBlob(el, {
      width,
      height: Math.round((width * CARD_HEIGHT) / CARD_WIDTH),
      pixelRatio,
      fontEmbedCSS,
      cacheBust: false,
    });
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.activeHandle?.cleanup();
    this.activeHandle = null;
  }
}
