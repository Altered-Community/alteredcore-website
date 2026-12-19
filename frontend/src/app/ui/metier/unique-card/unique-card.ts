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
import type { CardRenderData } from '@ac/card-renderer';
import type { RenderedCardHandle } from '@ac/card-renderer/dom';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { cardLocale } from '../../../core/i18n/locale.service';
import { localizedText, type Card } from '../card-models';
import { echoText, richText } from '../card-text';
import { mountRenderedCardStage, waitForRenderedCardReady } from '../rendered-card/rendered-card-stage';
import { AcUniqueSnapshot } from './unique-snapshot';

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

function toUniqueRenderData(c: Card, flavorText: string | null): CardRenderData {
  const hasStats =
    c.mainCost != null ||
    c.recallCost != null ||
    c.forestPower != null ||
    c.mountainPower != null ||
    c.oceanPower != null ||
    c.displayPowers != null;
  return {
    reference: c.reference,
    name: c.name ?? c.reference,
    faction: c.faction ?? null,
    cardType: c.cardType ?? { reference: 'CHARACTER' },
    cardSubTypes: c.cardSubTypes ?? null,
    rarity: { reference: 'UNIQUE' },
    cardRarity: { reference: 'UNIQUE' },
    mainCost: hasStats ? (c.mainCost ?? null) : null,
    recallCost: hasStats ? (c.recallCost ?? null) : null,
    forestPower: hasStats ? (c.forestPower ?? null) : null,
    mountainPower: hasStats ? (c.mountainPower ?? null) : null,
    oceanPower: hasStats ? (c.oceanPower ?? null) : null,
    displayPowers: hasStats ? (c.displayPowers ?? null) : null,
    mainEffect: hasStats ? (c.mainEffect ?? null) : null,
    echoEffect: hasStats ? (c.echoEffect ?? null) : null,
    flavorText: hasStats ? flavorText : null,
    collectorNumberFormatedId: c.collectorNumberFormatedId ?? null,
    artists: c.artists ?? null,
    set: c.set ?? null,
    hasCommunityImages: c.hasCommunityImages,
    imageVersion: c.imageVersion,
  };
}

/**
 * Unique card face powered by the unified `@alteredcore/card-renderer` engine (`renderCardElement`),
 * wrapped with lazy on-demand PNG snapshotting (`AcUniqueSnapshot`) so right-click "Copy / Save image"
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
  private readonly snapshots = inject(AcUniqueSnapshot);
  private readonly stageHost = viewChild<ElementRef<HTMLElement>>('stageHost');

  readonly card = input.required<Card>();
  readonly locale = input<string | null>(null);
  readonly flavorText = input<string | null>(null);
  readonly eager = input(false);
  /** True when nested inside an interactive `<button>` so inner roles (`list`/`listitem`/`img`) stay hidden from a11y trees. Auto-detected when unset. */
  readonly decorative = input<boolean | undefined>(undefined);

  protected readonly isDecorative = computed(() => {
    const explicit = this.decorative();
    if (explicit !== undefined) return explicit;
    return Boolean(this.host.nativeElement.closest('button, a[href], [role="button"]'));
  });

  private readonly effectiveLocale = computed(() => this.locale() ?? cardLocale());
  private readonly renderData = computed(() => toUniqueRenderData(this.card(), this.flavorText()));

  /** Structural render key: avoids tearing down and remounting the stage for equivalent card payloads. */
  private readonly renderKey = computed(() =>
    JSON.stringify([this.effectiveLocale(), this.eager(), this.renderData()]),
  );

  /** What the face prints: a card whose effect, faction, or flavor arrives later invalidates its cached snapshot. */
  private readonly snapshotKey = computed(() => {
    const c = this.card();
    return JSON.stringify([
      this.effectiveLocale(),
      c.reference,
      c.faction?.code ?? '',
      c.name ?? '',
      c.cardType?.reference ?? '',
      c.cardSubTypes?.map((s) => s.reference ?? s.name) ?? [],
      c.mainCost ?? null,
      c.recallCost ?? null,
      c.forestPower ?? c.displayPowers?.forest ?? null,
      c.mountainPower ?? c.displayPowers?.mountain ?? null,
      c.oceanPower ?? c.displayPowers?.ocean ?? null,
      c.mainEffect ?? null,
      c.echoEffect ?? null,
      this.flavorText() ?? null,
      c.collectorNumberFormatedId ?? null,
      c.artists?.map((a) => a.name) ?? [],
    ]);
  });

  protected readonly snapshot = linkedSignal<string, string | null>({ source: this.snapshotKey, computation: () => null });
  private activeHandle: RenderedCardHandle | null = null;
  private activeRenderKey: string | null = null;
  private activeStageEl: HTMLElement | null = null;
  private acquiredKey: string | null = null;
  private drawingKey: string | null = null;
  private observer?: IntersectionObserver;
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

      const handle = mountRenderedCardStage(container, this.doc, this.bootstrap, data, {
        locale,
        eager,
      });
      this.activeHandle = handle;
      this.activeRenderKey = key;
      this.activeStageEl = container;

      if (eager) {
        void handle.ready.then(() => {
          if (!this.destroyed && this.activeHandle === handle && this.eager()) {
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
        const node = this.host.nativeElement;
        if (typeof IntersectionObserver !== 'undefined') {
          this.observer = new IntersectionObserver(
            (entries) => {
              if (!entries.some((e) => e.isIntersecting)) return;
              this.snapshots.preload?.();
              if (this.eager()) this.prepareSnapshot();
              this.observer?.disconnect();
              this.observer = undefined;
            },
            { rootMargin: '120px' },
          );
          this.observer.observe(node);
        }
      },
      { injector: this.injector },
    );
  }

  protected prepareSnapshot(): void {
    const key = this.snapshotKey();
    if (this.snapshot() || this.drawingKey === key) return;
    this.snapshots.preload?.();
    void this.drawSnapshot();
  }

  /** Renders the full card face to a PNG Blob (for explicit "Copy image" buttons). */
  async captureBlob(): Promise<Blob | null> {
    if (this.destroyed) return null;
    const node = this.host.nativeElement;
    const isAlive = () => !this.destroyed && node.isConnected;
    if (!isAlive()) return null;
    if (!(await waitForRenderedCardReady(this.activeHandle, this.doc, this.bootstrap, isAlive))) {
      return null;
    }
    const key = this.snapshotKey();
    return this.snapshots.snapshotBlob(key, node);
  }

  private async drawSnapshot(): Promise<void> {
    if (this.destroyed) return;
    const key = this.snapshotKey();
    if (this.drawingKey === key) return;
    const node = this.host.nativeElement;
    if (!node.isConnected) return;
    const art = node.querySelector<HTMLImageElement>('.ac-card-art-img');
    // The illustration must be there, or the image would be a frame on grey.
    if (!art?.complete || !art.naturalWidth) return;
    this.drawingKey = key;
    try {
      if (this.doc.fonts?.ready) await this.doc.fonts.ready;
      if (this.destroyed || !node.isConnected || key !== this.snapshotKey()) return;
      this.activeHandle?.relayout();
      this.snapshots.acquire(key);
      let kept = false;
      try {
        const url = await this.snapshots.snapshot(key, node);
        if (!this.destroyed && node.isConnected && url && key === this.snapshotKey()) {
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
    this.observer?.disconnect();
    this.observer = undefined;
    this.activeHandle?.cleanup();
    this.activeHandle = null;
    if (this.acquiredKey) {
      const key = this.acquiredKey;
      this.acquiredKey = null;
      this.snapshots.release(key);
    }
  }
}
