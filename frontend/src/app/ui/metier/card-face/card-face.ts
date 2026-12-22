import { Component, computed, inject, input, linkedSignal, viewChild } from '@angular/core';
import { cardLocale, uiLocale } from '../../../core/i18n/locale.service';
import { isUniqueReference } from '../card-art-urls';
import { AcCardArt } from '../card-art/card-art';
import { PrintedImageAvailability } from '../card-art/printed-image-availability';
import type { Card } from '../card-models';
import { canLiveRenderCard, toCardRenderData } from '../rendered-card/card-render-data';
import { AcRenderedCard } from '../rendered-card/rendered-card';
import { AcUniqueCard } from '../unique-card/unique-card';

/**
 * Unified 3-way card face renderer (`ac-card-face`):
 * - Unique prints → live `<ac-unique-card>` (with optional snapshot overlay)
 * - Non-Unique prints whose printed scan is missing/unprinted → memoized live `<ac-rendered-card>`
 * - Non-Unique prints otherwise → printed `<ac-card-art>` with `PrintedImageAvailability` tracking
 */
@Component({
  selector: 'ac-card-face',
  imports: [AcCardArt, AcRenderedCard, AcUniqueCard],
  templateUrl: './card-face.html',
  styleUrl: './card-face.scss',
})
export class AcCardFace {
  private readonly printedImages = inject(PrintedImageAvailability);
  private readonly uniqueCard = viewChild(AcUniqueCard);
  private readonly renderedCardView = viewChild(AcRenderedCard);
  private readonly artView = viewChild(AcCardArt);

  readonly card = input.required<Card>();
  /** Overrides `card().reference` (e.g. stacked alt-art prints in `AcCardPile`). */
  readonly reference = input<string | null>(null);
  readonly locale = input<string | null>(null);
  readonly flavorText = input<string | null>(null);
  readonly eager = input(false);
  readonly neutral = input(false);
  readonly position = input('center');
  readonly sources = input<string[] | null>(null);
  readonly decorative = input<boolean | undefined>(undefined);
  /** Enables background PNG snapshotting for Unique right-click copy (disable inside hover previews). */
  readonly snapshotEnabled = input(true);

  protected readonly effectiveLocale = computed(() => this.locale() ?? cardLocale());
  protected readonly effectiveRef = computed(() => this.reference() ?? this.card().reference);
  protected readonly isOwnPrint = computed(() => this.effectiveRef() === this.card().reference);
  protected readonly unique = computed(() => isUniqueReference(this.effectiveRef()));

  private readonly imageOpts = computed(() =>
    this.isOwnPrint()
      ? { hasCommunityImages: this.card().hasCommunityImages, imageVersion: this.card().imageVersion }
      : undefined,
  );

  private readonly localMissing = linkedSignal({
    source: () => {
      const opts = this.imageOpts();
      return `${this.effectiveRef()}|${this.effectiveLocale()}|${opts?.hasCommunityImages ? 1 : 0}|${opts?.imageVersion ?? 0}`;
    },
    computation: () => false,
  });

  protected readonly renderedCard = computed(() => {
    const c = this.card();
    if (this.unique() || !this.isOwnPrint() || !canLiveRenderCard(c)) return null;
    const missing =
      this.localMissing() ||
      this.printedImages.status(this.effectiveRef(), this.effectiveLocale(), this.imageOpts()) === 'missing';
    return missing
      ? toCardRenderData(c, this.effectiveLocale(), { fallbackLocale: uiLocale(), flavorText: this.flavorText() })
      : null;
  });

  protected onArtLoaded(): void {
    this.printedImages.markAvailable(this.effectiveRef(), this.effectiveLocale(), this.imageOpts());
  }

  protected onArtMissing(): void {
    this.localMissing.set(true);
    this.printedImages.markMissing(this.effectiveRef(), this.effectiveLocale(), this.imageOpts());
  }

  /** Captures the currently displayed card face (unique, live fallback, or printed image) as a PNG Blob. */
  captureBlob(): Promise<Blob | null> {
    return (
      this.uniqueCard()?.captureBlob() ??
      this.renderedCardView()?.captureBlob() ??
      this.artView()?.captureBlob() ??
      Promise.resolve(null)
    );
  }
}
