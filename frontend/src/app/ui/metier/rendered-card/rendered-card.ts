import { DOCUMENT } from '@angular/common';
import { Component, ElementRef, computed, effect, inject, input, viewChild, type OnDestroy } from '@angular/core';
import type { CardRenderData } from '@ac/card-renderer';
import type { RenderedCardHandle } from '@ac/card-renderer/dom';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { AcCardSnapshot } from './card-snapshot.service';
import { mountRenderedCardStage, waitForRenderedCardReady } from './rendered-card-stage';

/**
 * Live-rendered Altered card face backed by `@alteredcore/card-renderer` (`renderCardElement`).
 * Deduplicates structural `renderKey` changes so Angular CD cycles never tear down & remount cards.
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
  private readonly snapshots = inject(AcCardSnapshot);
  private readonly stageHost = viewChild<ElementRef<HTMLElement>>('stageHost');

  readonly card = input.required<CardRenderData>();
  readonly locale = input<string>('en');
  readonly eager = input<boolean>(false);
  /** True when nested inside an interactive `<button>` so inner roles stay hidden from a11y trees. Auto-detected when unset. */
  readonly decorative = input<boolean | undefined>(undefined);
  readonly footerCredit = input<string>('Altered Fan Content');
  readonly commonCard = input<CardRenderData | null>(null);

  protected readonly isDecorative = computed(() => {
    const explicit = this.decorative();
    if (explicit !== undefined) return explicit;
    return Boolean(this.host.nativeElement.closest('button, a[href], [role="button"]'));
  });

  private readonly renderKey = computed(() =>
    JSON.stringify([this.locale(), this.eager(), this.footerCredit(), this.card(), this.commonCard()]),
  );

  private activeHandle: RenderedCardHandle | null = null;
  private activeRenderKey: string | null = null;
  private activeStageEl: HTMLElement | null = null;
  private destroyed = false;

  constructor() {
    effect(() => {
      const container = this.stageHost()?.nativeElement;
      const key = this.renderKey();
      const cardData = this.card();
      const locale = this.locale();
      const eager = this.eager();
      const footerCredit = this.footerCredit();
      const commonCard = this.commonCard();

      if (!container) return;
      if (this.activeHandle && this.activeRenderKey === key && this.activeStageEl === container) {
        return;
      }

      this.activeHandle?.cleanup();
      this.activeHandle = null;

      this.activeHandle = mountRenderedCardStage(container, this.doc, this.bootstrap, cardData, {
        locale,
        eager,
        footerCredit,
        commonCard,
      });
      this.activeRenderKey = key;
      this.activeStageEl = container;
    });
  }

  /** Renders the live card face to a canonical 744x1039 PNG Blob (for the "Copy image" action). */
  async captureBlob(): Promise<Blob | null> {
    if (this.destroyed || !this.activeHandle) return null;
    const handle = this.activeHandle;
    const el = handle.element;
    const key = this.renderKey();
    const isAlive = () => !this.destroyed && this.activeHandle === handle && el.isConnected;
    if (!isAlive()) return null;

    if (!(await waitForRenderedCardReady(handle, this.doc, this.bootstrap, isAlive))) {
      return null;
    }

    return this.snapshots.snapshotBlob(key, el);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.activeHandle?.cleanup();
    this.activeHandle = null;
  }
}
