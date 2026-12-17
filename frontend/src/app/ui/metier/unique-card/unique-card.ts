import { Component, ElementRef, Injector, afterNextRender, computed, effect, inject, input, linkedSignal, type OnDestroy } from '@angular/core';
import { factionOfReference, setOfReference, uniqueArtSources } from '../card-art-urls';
import { PEN_GLYPH, cardEffects, echoText, printedLength, richText } from '../card-text';
import { FACTION_OPTIONS, localizedText, type Card } from '../card-models';
import { EFFECT_Y, biomeVariants, collectorNumber, cqw, effectFontPx, qrModules, supportFontPx, typeLine, uniqueFrame } from './unique-layout';
import { AcCardArt } from '../card-art/card-art';
import { assetUrl } from '../../../core/asset-url';
import { cardLocale } from '../../../core/i18n/locale.service';
import { AcUniqueSnapshot } from './unique-snapshot';

const ASSETS = assetUrl('assets/unique-card');
const FACTIONS: readonly string[] = FACTION_OPTIONS.map((f) => f.code);
const SET_LOGOS = ['ALIZE', 'BISE', 'CORE', 'COREKS', 'CYCLONE', 'DUSTER', 'EOLE', 'FUGUE'];
const BIOMES = [
  { key: 'forest', file: 'FOREST', label: $localize`:@@ui.terrain.forest:Forêt`, row: 'f' },
  { key: 'mountain', file: 'MOUNTAIN', label: $localize`:@@ui.terrain.mountain:Montagne`, row: 'm' },
  { key: 'ocean', file: 'OCEAN', label: $localize`:@@ui.terrain.ocean:Océan`, row: 'o' },
] as const;
const BADGE_FILE = { zero: 'ZERO', small: 'SMALL', normal: 'MID', best: 'BIG' } as const;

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
 * A unique card drawn from its own data, laid out like the Altered site (Altered-Card-Renderer) with
 * its official frames, biome badges and fonts. Nobody publishes a rendered image per unique, only
 * the illustration shared by every unique of a printed card: the stats and effects differ.
 */
@Component({
  selector: 'ac-unique-card',
  imports: [AcCardArt],
  host: {
    '[class.bravos]': "faction() === 'BR'",
    '[attr.aria-hidden]': "decorative() ? 'true' : null",
    '[style.--main-fs]': 'mainSize()',
    '[style.--support-fs]': 'supportSize()',
    '[style.--effect-y]': 'effectY()',
    '(pointerenter)': 'prepareSnapshot()',
    '(pointerdown)': 'prepareSnapshot()',
    '(contextmenu)': 'prepareSnapshot()',
    '(focusin)': 'prepareSnapshot()',
  },
  templateUrl: './unique-card.html',
  styleUrl: './unique-card.scss',
})
export class AcUniqueCard implements OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly snapshots = inject(AcUniqueSnapshot);
  readonly card = input.required<Card>();
  readonly eager = input(false);
  /** True when nested inside an interactive `<button>` so inner roles (`list`/`listitem`/`img`) stay hidden from a11y trees. */
  readonly decorative = input(false);

  protected readonly pen = PEN_GLYPH;
  protected readonly frame = computed(() => uniqueFrame(this.card()));
  protected readonly faction = computed(() => {
    const code = this.card().faction?.code ?? factionOfReference(this.card().reference);
    return FACTIONS.includes(code) ? code : 'AX';
  });
  protected readonly swirlSrc = `${ASSETS}/logos/Altered-Swirl.svg`;
  protected readonly frameSrc = computed(() => `${ASSETS}/frames/${this.faction()}_${this.frame()}.webp`);
  protected readonly sources = computed(() =>
    uniqueArtSources(this.card().reference, this.frame(), {
      hasCommunityImages: this.card().hasCommunityImages,
      imageVersion: this.card().imageVersion,
    }),
  );
  protected readonly setLogo = computed(() => {
    const set = setOfReference(this.card().reference);
    return `${ASSETS}/logos/${SET_LOGOS.includes(set) ? set : 'Altered-Swirl'}.svg`;
  });
  protected readonly name = computed(() => localizedText(this.card().name, cardLocale()) || this.card().reference);
  protected readonly type = computed(() => typeLine(this.card()));
  protected readonly mainCostLabel = computed(() => $localize`:@@ui.uniqueCard.mainCost:Coût de main ${this.card().mainCost}:cost:`);
  protected readonly reserveCostLabel = computed(() => $localize`:@@ui.uniqueCard.reserveCost:Coût de réserve ${this.card().recallCost}:cost:`);
  protected readonly hasStats = computed(() => this.card().mainCost != null);
  protected readonly biomes = computed(() => {
    const c = this.card();
    const p = c.displayPowers;
    const values = [c.forestPower ?? p?.forest, c.mountainPower ?? p?.mountain, c.oceanPower ?? p?.ocean].map((v) => Number(v ?? 0));
    const variants = biomeVariants(values);
    return BIOMES.map((b, i) => ({
      ...b,
      value: values[i],
      badge: `${ASSETS}/biomes/ALT_COMPONENT_${b.file}_${BADGE_FILE[variants[i]]}.svg`,
    }));
  });

  protected readonly effects = computed(() => cardEffects(this.card()));
  /** T3 / T4 have no support box: their text runs beside the QR code after two lines. */
  protected readonly narrow = computed(() => this.frame() === 'T3' || this.frame() === 'T4');
  protected readonly showSupport = computed(() => !this.narrow() && this.effects().echo.length > 0);
  protected readonly mainSize = computed(() => {
    const main = this.effects().main;
    return `${cqw(effectFontPx(printedLength(main), main.length))}cqw`;
  });
  protected readonly supportSize = computed(() => `${cqw(supportFontPx(printedLength(this.effects().echo)))}cqw`);
  protected readonly effectY = computed(() => `${EFFECT_Y[this.frame()]}%`);
  protected safeScale(scale: number): number {
    return Number.isFinite(scale) ? scale : 1;
  }

  /** `{number} · ` + ` {pen} {artist} · ` + `Altered Fan Content`, spaces kept (`elements.json`, infoLine). */
  protected readonly foot = computed(() => {
    const artist = this.card().artists?.[0]?.name ?? '';
    return artist
      ? { before: `${collectorNumber(this.card())} ·  `, artist: ` ${artist}`, after: ' · Altered Fan Content' }
      : { before: `${collectorNumber(this.card())} · `, artist: '', after: 'Altered Fan Content' };
  });

  /**
   * Printed QR code: the unique's reference, error correction M, no quiet zone (as the site).
   * Modules are cached per reference and drawn as horizontal runs, not one rect per module.
   */
  protected readonly qr = computed(() => qrModules(this.card().reference));

  /**
   * PNG of the whole face, laid transparent over it: right-click (long press on touch) "Copy image" / "Save image"
   * then gives the card, not its illustration alone. Drawn on demand (pointer resting on the card, or a touch),
   * since a grid shows dozens of uniques and most are never copied.
   */
  /** What the face prints: a card whose effect arrives later is drawn again. */
  private readonly snapshotKey = computed(() =>
    JSON.stringify([
      cardLocale(),
      this.card().reference,
      this.faction(),
      this.name(),
      this.type(),
      this.card().mainCost,
      this.card().recallCost,
      this.biomes().map((b) => b.value),
      this.effects(),
      this.frame(),
      this.foot(),
    ]),
  );
  protected readonly snapshot = linkedSignal<string, string | null>({ source: this.snapshotKey, computation: () => null });
  private acquiredKey: string | null = null;
  private drawingKey: string | null = null;
  private observer?: IntersectionObserver;
  private destroyed = false;

  constructor() {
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
        const art = node.querySelector<HTMLImageElement>('ac-card-art img');
        if (art && this.eager()) {
          const onLoad = () => {
            if (!this.destroyed && this.eager()) this.prepareSnapshot();
          };
          art.addEventListener('load', onLoad, { once: true });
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
    if (!node.isConnected) return null;
    const art = node.querySelector<HTMLImageElement>('ac-card-art img');
    if (art && !art.complete) {
      await new Promise<void>((resolve) => {
        const done = () => resolve();
        art.addEventListener('load', done, { once: true });
        art.addEventListener('error', done, { once: true });
      });
    }
    if (this.destroyed || !node.isConnected) return null;
    if (document.fonts?.ready) await document.fonts.ready;
    if (this.destroyed || !node.isConnected) return null;
    const key = this.snapshotKey();
    return this.snapshots.snapshotBlob(key, node);
  }

  private async drawSnapshot(): Promise<void> {
    if (this.destroyed) return;
    const key = this.snapshotKey();
    if (this.drawingKey === key) return;
    const node = this.host.nativeElement;
    if (!node.isConnected) return;
    const art = node.querySelector<HTMLImageElement>('ac-card-art img');
    // The illustration must be there, or the image would be a frame on grey.
    if (!art?.complete || !art.naturalWidth) return;
    this.drawingKey = key;
    try {
      if (document.fonts?.ready) await document.fonts.ready;
      if (this.destroyed || !node.isConnected || key !== this.snapshotKey()) return;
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
    if (this.acquiredKey) {
      const key = this.acquiredKey;
      this.acquiredKey = null;
      this.snapshots.release(key);
    }
  }
}
