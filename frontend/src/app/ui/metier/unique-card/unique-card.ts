import { DOCUMENT } from '@angular/common';
import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  viewChild,
  type OnDestroy,
} from '@angular/core';
import type { RenderedCardHandle } from '@ac/card-renderer/dom';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { cardLocale, uiLocale } from '../../../core/i18n/locale.service';
import { AcViewportLoader } from '../card-art/card-art';
import { localizedText, type Card } from '../card-models';
import { echoText, richText } from '../card-text';
import { toCardRenderData } from '../rendered-card/card-render-data';
import { AcCardSnapshot } from '../rendered-card/card-snapshot.service';
import { mountRenderedCardStage, waitForRenderedCardReady } from '../rendered-card/rendered-card-stage';

const BIOMES = [
  { key: 'forest', label: $localize`:@@ui.terrain.forest:Forêt` },
  { key: 'mountain', label: $localize`:@@ui.terrain.mountain:Montagne` },
  { key: 'ocean', label: $localize`:@@ui.terrain.ocean:Océan` },
] as const;

/** Plain screen-reader summary of a Unique's stats and abilities (used via `aria-describedby` outside zoom buttons). */
export function uniqueAccessibleSummary(card: Card): string {
  const parts: string[] = [];
  if (card.mainCost != null) {
    parts.push($localize`:@@ui.uniqueCard.mainCost:Coût de main ${card.mainCost}:cost:`);
  }
  if (card.recallCost != null) {
    parts.push($localize`:@@ui.uniqueCard.reserveCost:Coût de réserve ${card.recallCost}:cost:`);
  }
  if (card.mainCost != null || card.forestPower != null || card.mountainPower != null || card.oceanPower != null) {
    const p = card.displayPowers;
    const vals = [card.forestPower ?? p?.forest, card.mountainPower ?? p?.mountain, card.oceanPower ?? p?.ocean].map((v) => Number(v ?? 0));
    parts.push(BIOMES.map((b, i) => `${b.label} ${vals[i]}`).join(', '));
  }
  const main = richText(localizedText(card.mainEffect, cardLocale())).plain;
  if (main) parts.push(main);
  const echo = richText(echoText(card.echoEffect)).plain;
  if (echo) parts.push(echo);
  return parts.join(' · ');
}

/**
 * Unique card face powered by the unified `@alteredcore/card-renderer` engine (`renderCardElement`),
 * wrapped with lazy on-demand PNG snapshotting (`AcCardSnapshot`) so right-click "Copy / Save image"
 * stays instant across grids of Uniques.
 */
@Component({
  selector: 'ac-unique-card',
  host: {
    '[attr.aria-hidden]': "isDecorative() ? 'true' : null",
    '(pointerenter)': 'prepareSnapshot()',
    '(pointerdown)': 'prepareSnapshot()',
    '(contextmenu)': 'prepareSnapshot()',
    '(focusin)': 'prepareSnapshot()',
  },
  templateUrl: './unique-card.html',
  styleUrl: './unique-card.scss',
})
export class AcUniqueCard implements OnDestroy {
  private readonly doc = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly snapshots = inject(AcCardSnapshot);
  private readonly viewport = inject(AcViewportLoader);
  private readonly stageHost = viewChild<ElementRef<HTMLElement>>('stageHost');

  readonly card = input.required<Card>();
  readonly locale = input<string | null>(null);
  readonly flavorText = input<string | null>(null);
  readonly eager = input(false);
  /** Enables background PNG snapshot capture for right-click "Copy image" (disable in pointer-events:none previews). */
  readonly snapshotEnabled = input(true);
  /** True when nested inside an interactive `<button>` so inner roles (`list`/`listitem`/`img`) stay hidden from a11y trees. Auto-detected when unset. */
  readonly decorative = input<boolean | undefined>(undefined);

  protected readonly isDecorative = computed(() => {
    const explicit = this.decorative();
    if (explicit !== undefined) return explicit;
    return Boolean(this.host.nativeElement.closest('button, a[href], [role="button"]'));
  });

  private readonly effectiveLocale = computed(() => this.locale() ?? cardLocale());
  private readonly renderData = computed(() =>
    toCardRenderData(this.card(), this.effectiveLocale(), {
      fallbackLocale: uiLocale(),
      flavorText: this.flavorText(),
      forceUnique: true,
    }),
  );

  /** Structural render key: avoids tearing down and remounting the stage for equivalent card payloads. */
  private readonly renderKey = computed(() =>
    JSON.stringify([this.effectiveLocale(), this.eager(), this.renderData()]),
  );

  /** Derived directly from `renderData()` so set/community/imageVersion updates invalidate cached snapshots. */
  private readonly snapshotKey = computed(() => JSON.stringify(['unique', this.effectiveLocale(), this.renderData()]));

  protected readonly snapshot = linkedSignal<string, string | null>({ source: this.snapshotKey, computation: () => null });
  private activeHandle: RenderedCardHandle | null = null;
  private activeRenderKey: string | null = null;
  private activeStageEl: HTMLElement | null = null;
  private activeArtStatus: 'loaded' | 'fallback' | null = null;
  private snapshotRequested = false;
  private acquiredKey: string | null = null;
  private drawingKey: string | null = null;
  private observing = false;
  private destroyed = false;

  constructor() {
    effect(() => {
      const container = this.stageHost()?.nativeElement;
      const key = this.renderKey();
      const data = this.renderData();
      const locale = this.effectiveLocale();
      const eager = this.eager();

      if (!container) return;
      if (this.activeHandle && this.activeRenderKey === key && this.activeStageEl === container) {
        return;
      }

      this.activeHandle?.cleanup();
      this.activeHandle = null;
      this.activeArtStatus = null;
      this.snapshotRequested = false;

      const handle = mountRenderedCardStage(container, this.doc, this.bootstrap, data, {
        locale,
        eager,
        onArtStatus: (status) => {
          if (this.activeHandle !== handle) return;
          this.activeArtStatus = status;
          if (status === 'loaded' && this.snapshotRequested && !this.destroyed && this.snapshotEnabled()) {
            this.prepareSnapshot();
          }
        },
      });
      this.activeHandle = handle;
      this.activeRenderKey = key;
      this.activeStageEl = container;

      if (eager && this.snapshotEnabled()) {
        void handle.ready.then(() => {
          if (!this.destroyed && this.activeHandle === handle && this.eager() && this.snapshotEnabled()) {
            this.prepareSnapshot();
          }
        });
      }
    });

    effect((onCleanup) => {
      const key = this.snapshotKey();
      onCleanup(() => {
        if (this.acquiredKey === key) {
          this.acquiredKey = null;
          this.snapshots.release(key);
        }
      });
    });

    afterNextRender(
      () => {
        if (!this.snapshotEnabled()) return;
        this.observing = true;
        this.viewport.observe(this.host.nativeElement, () => {
          this.observing = false;
          if (!this.snapshotEnabled()) return;
          this.snapshots.preload?.();
          if (this.eager()) this.prepareSnapshot();
        });
      },
      { injector: this.injector },
    );
  }

  protected prepareSnapshot(): void {
    if (!this.snapshotEnabled()) return;
    this.snapshotRequested = true;
    const key = this.snapshotKey();
    if (this.snapshot() || this.drawingKey === key) return;
    this.snapshots.preload?.();
    void this.drawSnapshot();
  }

  /** Renders the full card face to a PNG Blob (for explicit "Copy image" buttons). */
  async captureBlob(): Promise<Blob | null> {
    if (this.destroyed || !this.activeHandle) return null;
    const handle = this.activeHandle;
    const el = handle.element;
    const key = this.snapshotKey();
    const isAlive = () => !this.destroyed && this.activeHandle === handle && el.isConnected;
    if (!isAlive()) return null;
    if (!(await waitForRenderedCardReady(handle, this.doc, this.bootstrap, isAlive))) {
      return null;
    }
    return this.snapshots.snapshotBlob(key, el);
  }

  private async drawSnapshot(): Promise<void> {
    if (this.destroyed || !this.activeHandle || !this.snapshotEnabled()) return;
    if (this.activeArtStatus === 'fallback') return;
    const handle = this.activeHandle;
    const el = handle.element;
    const key = this.snapshotKey();
    if (this.drawingKey === key) return;
    const node = this.host.nativeElement;
    if (!node.isConnected || !el.isConnected) return;
    // Wait until real illustration art has resolved (avoid baking a frame on grey or logo fallback).
    const art = el.querySelector<HTMLImageElement>('.ac-card-art-img');
    if (this.activeArtStatus !== 'loaded' && (!art?.complete || !art.naturalWidth)) return;
    this.drawingKey = key;
    try {
      if (this.doc.fonts?.ready) await this.doc.fonts.ready;
      const isAlive = () => !this.destroyed && this.activeHandle === handle && el.isConnected && key === this.snapshotKey();
      if (!isAlive()) return;
      handle.relayout();
      this.snapshots.acquire(key);
      let kept = false;
      try {
        const url = await this.snapshots.snapshot(key, el);
        if (isAlive() && url) {
          const prev = this.acquiredKey;
          this.acquiredKey = key;
          kept = true;
          if (prev) this.snapshots.release(prev);
          this.snapshot.set(url);
        }
      } finally {
        if (!kept) this.snapshots.release(key);
      }
    } finally {
      if (this.drawingKey === key) this.drawingKey = null;
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    if (this.observing) {
      this.observing = false;
      this.viewport.unobserve(this.host.nativeElement);
    }
    this.activeHandle?.cleanup();
    this.activeHandle = null;
    if (this.acquiredKey) {
      const key = this.acquiredKey;
      this.acquiredKey = null;
      this.snapshots.release(key);
    }
  }
}
