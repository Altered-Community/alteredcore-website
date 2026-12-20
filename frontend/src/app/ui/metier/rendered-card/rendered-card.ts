import { DOCUMENT } from '@angular/common';
import { Component, ElementRef, computed, effect, inject, input, viewChild, type OnDestroy } from '@angular/core';
import type { CardRenderData } from '@ac/card-renderer';
import type { RenderedCardHandle } from '@ac/card-renderer/dom';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { AcUniqueSnapshot } from '../unique-card/unique-snapshot';
import { mountRenderedCardStage, waitForRenderedCardReady } from './rendered-card-stage';

/**
 * Live-rendered Altered card face backed by `@alteredcore/card-renderer` (`renderCardElement`).
 * Supports all rarities and card types so non-unique cards react immediately to language or
 * rules-reminder toggles without waiting for pre-baked CDN images.
 */
@Component({
  selector: 'ac-rendered-card',
  host: {
    '[attr.aria-hidden]': "isDecorative() ? 'true' : null",
  },
  templateUrl: './rendered-card.html',
  styleUrl: './rendered-card.scss',
})
export class AcRenderedCard implements OnDestroy {
  private readonly doc = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly snapshots = inject(AcUniqueSnapshot);
  private readonly stageHost = viewChild<ElementRef<HTMLElement>>('stageHost');

  readonly card = input.required<CardRenderData>();
  readonly locale = input<string>('en');
  readonly eager = input<boolean>(false);
  /** True when nested inside an interactive `<button>` so inner roles stay hidden from a11y trees. Auto-detected when unset. */
  readonly decorative = input<boolean | undefined>(undefined);
  readonly footerCredit = input<string>('Altered Fan Content');

  protected readonly isDecorative = computed(() => {
    const explicit = this.decorative();
    if (explicit !== undefined) return explicit;
    return Boolean(this.host.nativeElement.closest('button, a[href], [role="button"]'));
  });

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

  /** Renders the live card face to a canonical 744x1039 PNG Blob (for the "Copy image" action). */
  async captureBlob(): Promise<Blob | null> {
    if (this.destroyed || !this.activeHandle) return null;
    const handle = this.activeHandle;
    const el = handle.element;
    const isAlive = () => !this.destroyed && el.isConnected;
    if (!isAlive()) return null;

    if (!(await waitForRenderedCardReady(handle, this.doc, this.bootstrap, isAlive))) {
      return null;
    }

    const key = JSON.stringify(['rendered', this.locale(), this.footerCredit(), this.card()]);
    return this.snapshots.snapshotBlob(key, el);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.activeHandle?.cleanup();
    this.activeHandle = null;
  }
}
