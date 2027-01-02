import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';
import { cardLocale, uiLocale } from '../../../core/i18n/locale-state';
import { localizedText, type Card } from '../card-models';
import { AcStepper } from '../../buttons';
import { AcIcon } from '../../icon';
import { AcCardFace } from '../card-face/card-face';

/**
 * A card of the deck board (« Aperçu »): its copies stacked, each one a few pixels lower, « ×n » from 2 copies. Editable:
 * the « − n + » stepper over the card on hover or focus; faded at 0. A line
 * with legality issues gets an orange ring and marker.
 */
@Component({
  selector: 'ac-card-pile',
  imports: [NgTemplateOutlet, AcCardFace, AcStepper, AcIcon],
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
  readonly card = input.required<Card>();
  readonly quantity = input(1);
  /** The copies' prints, front first (a pile of a card's illustrations); `null`: every copy shows `card`. */
  readonly prints = input<readonly string[] | null>(null);
  readonly max = input(3);
  readonly readonly = input(true);
  /** The deck's owner is not known yet: the stepper is there, its buttons wait (see `DeckStore.steppersShown`). */
  readonly stepperDisabled = input(false);
  /** Why the line is not legal (the deck panel's tooltips). */
  readonly issues = input<readonly string[]>([]);
  /** Non-blocking ownership warning (an alt art used more times than owned): highlights the brush button. */
  readonly warning = input<string | null>(null);
  readonly quantityChange = output<number>();
  /** The card was clicked: the page opens it large. */
  readonly zoom = output<void>();
  /** Brush over the front card (a card with several illustrations, in an editable deck): emits `illustrate`. */
  readonly illustrations = input(false);
  readonly illustrate = output<void>();

  protected readonly locale = cardLocale();
  protected readonly name = computed(() => localizedText(this.card().name, this.locale) || this.card().reference);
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
  protected readonly illustrateTitle = computed(() => {
    const warn = this.warning();
    return warn ? `${this.illustrateLabel()} — ${warn}` : this.illustrateLabel();
  });
}
