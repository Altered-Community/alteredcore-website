import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, linkedSignal, output } from '@angular/core';
import { isUniqueReference } from '../card-art-urls';
import { cardLocale, uiLocale } from '../../../core/i18n/locale.service';
import { localizedText, type Card } from '../card-models';
import { AcStepper } from '../../buttons';
import { AcIcon } from '../../icon';
import { AcCardArt } from '../card-art/card-art';
import { PrintedImageAvailability } from '../card-art/printed-image-availability';
import { canLiveRenderCard, toCardRenderData } from '../rendered-card/card-render-data';
import { AcRenderedCard } from '../rendered-card/rendered-card';
import { AcUniqueCard } from '../unique-card/unique-card';

/**
 * A card of the deck board (« Aperçu »): its copies stacked, each one a few pixels lower, « ×n » from 2 copies. Editable:
 * the « − n + » stepper over the card on hover or focus; faded at 0. A line
 * with legality issues gets an orange ring and marker.
 */
@Component({
  selector: 'ac-card-pile',
  imports: [NgTemplateOutlet, AcCardArt, AcRenderedCard, AcUniqueCard, AcStepper, AcIcon],
  host: {
    role: 'listitem',
    '[class.zero]': 'quantity() === 0',
    '[class.issue]': 'issues().length > 0 && quantity() > 0',
    '[class.editable]': '!readonly()',
    '[style.--pile-behind]': 'behind().length',
  },
  templateUrl: './card-pile.html',
  styleUrl: './card-pile.scss',
})
export class AcCardPile {
  private readonly printedImages = inject(PrintedImageAvailability);
  readonly card = input.required<Card>();
  readonly quantity = input(1);
  /** The copies' prints, front first (a pile of a card's illustrations); `null`: every copy shows `card`. */
  readonly prints = input<readonly string[] | null>(null);
  readonly max = input(3);
  readonly readonly = input(true);
  /** Why the line is not legal (the deck panel's tooltips). */
  readonly issues = input<readonly string[]>([]);
  readonly quantityChange = output<number>();
  /** The card was clicked: the page opens it large. */
  readonly zoom = output<void>();
  /** Brush over the front card (a card with several illustrations, in an editable deck): emits `illustrate`. */
  readonly illustrations = input(false);
  readonly illustrate = output<void>();

  protected readonly locale = computed(() => cardLocale());
  protected readonly name = computed(() => localizedText(this.card().name, this.locale()) || this.card().reference);
  protected readonly unique = computed(() => isUniqueReference(this.card().reference));
  private readonly localMissing = linkedSignal({
    source: () =>
      `${this.card().reference}|${this.locale()}|${this.card().hasCommunityImages ? 1 : 0}|${this.card().imageVersion ?? 0}`,
    computation: () => false,
  });

  protected renderedCardFor(reference: string) {
    const c = this.card();
    if (this.unique() || reference !== c.reference || !canLiveRenderCard(c)) return null;
    const missing =
      this.localMissing() ||
      this.printedImages.status(reference, this.locale(), {
        hasCommunityImages: c.hasCommunityImages,
        imageVersion: c.imageVersion,
      }) === 'missing';
    return missing ? toCardRenderData(c, this.locale(), { fallbackLocale: uiLocale() }) : null;
  }

  protected onArtLoaded(reference: string): void {
    const c = this.card();
    const opts =
      reference === c.reference
        ? { hasCommunityImages: c.hasCommunityImages, imageVersion: c.imageVersion }
        : undefined;
    this.printedImages.markAvailable(reference, this.locale(), opts);
  }

  protected onArtMissing(reference: string): void {
    const c = this.card();
    const opts =
      reference === c.reference
        ? { hasCommunityImages: c.hasCommunityImages, imageVersion: c.imageVersion }
        : undefined;
    if (reference === c.reference) {
      this.localMissing.set(true);
    }
    this.printedImages.markMissing(reference, this.locale(), opts);
  }
  /** Front card print (`prints[0]` when provided, otherwise `card().reference`). */
  protected readonly frontReference = computed(() => this.prints()?.[0] ?? this.card().reference);
  /** Copies behind the front one (a pile at 0 shows one card). */
  protected readonly behind = computed(() => Array.from({ length: Math.max(0, Math.min(this.quantity(), 3) - 1) }, (_, i) => i));
  /** The print of each copy behind the front one, back-most first (`i = 0` at `top: 0`). */
  protected readonly layers = computed(() => {
    const indices = this.behind();
    const prints = this.prints();
    const fallback = this.card().reference;
    return indices.map((i) => ({ i, reference: prints?.[indices.length - i] ?? fallback }));
  });
  protected readonly zoomLabel = computed(() => {
    const n = this.quantity();
    const singular = uiLocale() === 'fr' ? n <= 1 : n === 1;
    return singular
      ? $localize`:@@ui.cardPile.zoomOne:Agrandir ${this.name()}:name:, ${n}:count: exemplaire`
      : $localize`:@@ui.cardPile.zoom:Agrandir ${this.name()}:name:, ${n}:count: exemplaires`;
  });
  protected readonly copiesLabel = computed(() => $localize`:@@ui.cardTile.copiesInDeck:Exemplaires de ${this.name()}:name: dans le deck`);
  protected readonly issueLabel = computed(() => this.issues().join(' · '));
  protected readonly illustrateLabel = computed(() => $localize`:@@ui.cardTile.illustrate:Choisir les illustrations de ${this.name()}:name:`);
}
