import { NgTemplateOutlet } from '@angular/common';
import { _getFocusedElementPierceShadowDom } from '@angular/cdk/platform';
import { Component, ElementRef, Injector, afterNextRender, computed, inject, input, linkedSignal, output, viewChild } from '@angular/core';
import { isUniqueReference } from '../card-art-urls';
import { localizedText, type Card } from '../card-models';
import { AcCardAdd, AcStepper } from '../../buttons';
import { AcBadge } from '../../chips';
import { AcIcon } from '../../icon';
import { AcCardArt } from '../card-art/card-art';
import { PrintedImageAvailability } from '../card-art/printed-image-availability';
import { canLiveRenderCard, toCardRenderData } from '../rendered-card/card-render-data';
import { AcRenderedCard } from '../rendered-card/rendered-card';
import { AcUniqueCard, uniqueAccessibleSummary } from '../unique-card/unique-card';
import { nextId } from '../../fields/value-accessor';
import { cardLocale, uiLocale } from '../../../core/i18n/locale.service';

/** Search / preview / consultation tile — ac-card-tile (DS-Metier). */
@Component({
  selector: 'ac-card-tile',
  imports: [NgTemplateOutlet, AcCardArt, AcCardAdd, AcStepper, AcRenderedCard, AcUniqueCard, AcBadge, AcIcon],
  host: { role: 'article', '[attr.aria-label]': 'name()', '[class.has-copies]': 'quantity() > 0' },
  templateUrl: './card-tile.html',
  styleUrl: './card-tile.scss',
})
export class AcCardTile {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly printedImages = inject(PrintedImageAvailability);
  readonly card = input.required<Card>();
  readonly quantity = input(0);
  readonly max = input(3);
  readonly readonly = input(false);
  /** Card browser: the card alone, without « + », stepper or ×n. */
  readonly plain = input(false);
  /** What the copies are counted in: the deck, or the physical collection (card browser). */
  readonly target = input<'deck' | 'collection'>('deck');
  readonly eager = input(false);
  /** Why the card cannot be added (`max` is 0), shown in place of « + ». */
  readonly blockedReason = input<string | null>(null);
  readonly quantityChange = output<number>();
  /** Favorite star over the visual (the site's favorites): `null` hides it (signed out). */
  readonly favorite = input<boolean | null>(null);
  readonly favoriteToggle = output<void>();
  /** The visual is a button that emits `zoom` (the page opens the card large). */
  readonly zoomable = input(false);
  readonly zoom = output<void>();
  /** Brush over the visual (a card with several illustrations, in an editable deck): emits `illustrate`. */
  readonly illustrations = input(false);
  readonly illustrate = output<void>();

  protected readonly blockedShort = $localize`:@@ui.deckRow.blocked:Interdite`;
  protected readonly name = computed(() => localizedText(this.card().name, cardLocale()) || this.card().reference);
  protected readonly favoriteLabel = computed(() =>
    this.favorite() ? $localize`:@@ui.cardTile.unfavorite:Retirer ${this.name()}:name: des favoris` : $localize`:@@ui.cardTile.favorite:Ajouter ${this.name()}:name: aux favoris`,
  );
  protected readonly zoomLabel = computed(() => $localize`:@@ui.cardTile.zoom:Agrandir ${this.name()}:name:`);
  protected readonly illustrateLabel = computed(() => $localize`:@@ui.cardTile.illustrate:Choisir les illustrations de ${this.name()}:name:`);
  protected readonly addLabel = computed(() =>
    this.target() === 'collection'
      ? $localize`:@@ui.cardTile.addToCollection:Ajouter ${this.name()}:name: à la collection physique`
      : $localize`:@@ui.cardTile.add:Ajouter ${this.name()}:name: au deck`,
  );
  protected readonly copiesLabel = computed(() =>
    this.target() === 'collection'
      ? $localize`:@@ui.cardTile.copiesInCollection:Exemplaires de ${this.name()}:name: dans la collection physique`
      : $localize`:@@ui.cardTile.copiesInDeck:Exemplaires de ${this.name()}:name: dans le deck`,
  );
  protected readonly quantityLabel = computed(() => {
    const n = this.quantity();
    const singular = uiLocale() === 'fr' ? n <= 1 : n === 1;
    return singular
      ? $localize`:@@ui.cardTile.quantityOne:${n}:count: exemplaire`
      : $localize`:@@ui.cardTile.quantity:${n}:count: exemplaires`;
  });
  private readonly uniqueCard = viewChild(AcUniqueCard);
  private readonly renderedCardView = viewChild(AcRenderedCard);
  protected readonly locale = computed(() => cardLocale());
  protected readonly unique = computed(() => isUniqueReference(this.card().reference));
  private readonly localMissing = linkedSignal({
    source: () =>
      `${this.card().reference}|${this.locale()}|${this.card().hasCommunityImages ? 1 : 0}|${this.card().imageVersion ?? 0}`,
    computation: () => false,
  });
  protected readonly renderedCard = computed(() => {
    const c = this.card();
    if (this.unique() || !canLiveRenderCard(c)) return null;
    const missing =
      this.localMissing() ||
      this.printedImages.status(c.reference, this.locale(), {
        hasCommunityImages: c.hasCommunityImages,
        imageVersion: c.imageVersion,
      }) === 'missing';
    return missing ? toCardRenderData(c, this.locale(), { fallbackLocale: uiLocale() }) : null;
  });
  protected readonly summaryId = nextId('ac-tile-desc');
  protected readonly uniqueSummary = computed(() => (this.unique() && this.zoomable() ? uniqueAccessibleSummary(this.card()) : ''));

  protected onArtLoaded(): void {
    const c = this.card();
    this.printedImages.markAvailable(c.reference, this.locale(), {
      hasCommunityImages: c.hasCommunityImages,
      imageVersion: c.imageVersion,
    });
  }

  protected onArtMissing(): void {
    const c = this.card();
    this.localMissing.set(true);
    this.printedImages.markMissing(c.reference, this.locale(), {
      hasCommunityImages: c.hasCommunityImages,
      imageVersion: c.imageVersion,
    });
  }

  /** Captures the rendered Unique or live fallback card face as a PNG blob (returns null on render failure). */
  captureUniqueBlob(): Promise<Blob | null> {
    return this.uniqueCard()?.captureBlob() ?? this.renderedCardView()?.captureBlob() ?? Promise.resolve(null);
  }

  /**
   * « + » becomes a stepper at 1 copy, and back at 0: the focused button is replaced, so the focus
   * moves to the new control instead of falling to the page (keyboard, screen readers).
   */
  protected changeQuantity(quantity: number): void {
    const focused = _getFocusedElementPierceShadowDom();
    const hadFocus = !!focused && this.host.nativeElement.contains(focused);
    this.quantityChange.emit(quantity);
    if (!hadFocus) return;
    afterNextRender(
      () => {
        const active = _getFocusedElementPierceShadowDom();
        if (active && this.host.nativeElement.contains(active)) return;
        this.host.nativeElement.querySelector<HTMLElement>(quantity > 0 ? '.action .inc' : '.action button')?.focus();
      },
      { injector: this.injector },
    );
  }
}
