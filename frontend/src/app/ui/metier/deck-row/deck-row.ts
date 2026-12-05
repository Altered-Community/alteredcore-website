import { Component, computed, input, output } from '@angular/core';
import { rarityOf } from '../../../features/shared/domain/deck-rules';
import type { Card } from '../../../features/shared/domain/models';
import { localizedText } from '../../../features/shared/domain/models';
import { AcStepper } from '../../buttons';
import { AcBadge, rarityIcon } from '../../chips';
import { AcIcon } from '../../icon';
import { cardLocale } from '../../../core/i18n/locale.service';

/** Deck row: rarity icon, name, rule marker, stepper (edit) or ×n + costs (read-only). */
@Component({
  selector: 'ac-deck-row',
  imports: [AcStepper, AcIcon, AcBadge],
  host: {
    '[class.readonly]': 'readonly() || plain()',
    '[class.panel]': "appearance() === 'panel'",
    '[class.invalid]': 'issues().length > 0',
  },
  templateUrl: './deck-row.html',
  styleUrl: './deck-row.scss',
})
export class AcDeckRow {
  readonly card = input.required<Card>();
  readonly quantity = input(0);
  readonly max = input(3);
  readonly readonly = input(false);
  /** Card browser: rarity, name and costs, without quantity. */
  readonly plain = input(false);
  readonly appearance = input<'list' | 'panel'>('list');
  /** Rules this line breaks (off-faction, too many copies, banned…): alert marker with the reasons. */
  readonly issues = input<readonly string[]>([]);
  /** A warning that does not break a rule (an illustration used more times than owned): amber marker. */
  readonly warning = input<string | null>(null);
  /** Why the card cannot be added (`max` is 0), shown in place of the stepper. */
  readonly blockedReason = input<string | null>(null);
  readonly quantityChange = output<number>();
  protected readonly name = computed(() => localizedText(this.card().name, cardLocale()) || this.card().reference);
  protected readonly rarity = computed(() => rarityIcon(rarityOf(this.card())));
  protected readonly issuesLabel = computed(() => this.issues().join(' · '));
  protected readonly blocked = computed(() => !!this.blockedReason() && this.max() === 0 && this.quantity() === 0);
  protected readonly blockedShort = $localize`:@@ui.deckRow.blocked:Interdite`;
  protected readonly mainCostLabel = computed(() => {
    const cost = this.card().mainCost ?? '–';
    return $localize`:@@ui.uniqueCard.mainCost:Coût de main ${cost}:cost:`;
  });
  protected readonly reserveCostLabel = computed(() => {
    const cost = this.card().recallCost ?? '–';
    return $localize`:@@ui.uniqueCard.reserveCost:Coût de réserve ${cost}:cost:`;
  });
}
