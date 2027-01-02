import { Component, computed, input, output } from '@angular/core';
import { biomeIconSrc, factionIconSrc } from '../../../core/assets';
import { cardLocale } from '../../../core/i18n/locale-state';
import { AcStepper } from '../../buttons';
import { AcBadge, rarityIcon } from '../../chips';
import { AcIcon } from '../../icon';
import { factionOfReference, isOutOfFactionReference, isUniqueReference } from '../card-art-urls';
import { collectorNumber, localizedText, rarityOf, type Card } from '../card-models';
import { echoText, richText } from '../card-text';
import { factionName } from '../factions';

const BIOMES = [
  { key: 'forest', icon: biomeIconSrc('F'), label: $localize`:@@ui.terrain.forest:Forêt` },
  { key: 'mountain', icon: biomeIconSrc('M'), label: $localize`:@@ui.terrain.mountain:Montagne` },
  { key: 'ocean', icon: biomeIconSrc('O'), label: $localize`:@@ui.terrain.ocean:Océan` },
] as const;

/** Deck / search list row: rarity icon, name (optionally zoomable), metadata, rule markers, costs, stepper or ×n. */
@Component({
  selector: 'ac-deck-row',
  imports: [AcStepper, AcIcon, AcBadge],
  host: {
    '[class.readonly]': 'readonly() || plain()',
    '[class.panel]': "appearance() === 'panel'",
    '[class.detailed]': 'detailed()',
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
  /** The deck's owner is not known yet: the stepper is there, its buttons wait (see `DeckStore.steppersShown`). */
  readonly stepperDisabled = input(false);
  /** Card browser: rarity, name and costs, without quantity. */
  readonly plain = input(false);
  readonly appearance = input<'list' | 'panel'>('list');
  /** Unified search list view: shows faction, OOF tag, costs alongside steppers, powers, serial, and Unique effect preview. */
  readonly detailed = input(false);
  /** Show costs even when the stepper is active. */
  readonly showCosts = input(false);
  /** Makes the card name a button emitting `zoom` (e.g. DeckPanel / DeckListView / search list). */
  readonly zoomable = input(false);
  /** Rules this line breaks (off-faction, too many copies, banned…): alert marker with the reasons. */
  readonly issues = input<readonly string[]>([]);
  /** A warning that does not break a rule (an illustration used more times than owned): amber brush marker. */
  readonly warning = input<string | null>(null);
  /** Makes the warning marker a button emitting `warningClick` (e.g. to open the card's alt-art brush). */
  readonly warningAction = input(false);
  /** Why the card cannot be added (`max` is 0), shown in place of the stepper. */
  readonly blockedReason = input<string | null>(null);
  readonly quantityChange = output<number>();
  readonly zoom = output<void>();
  readonly warningClick = output<void>();

  protected readonly name = computed(() => localizedText(this.card().name, cardLocale()) || this.card().reference);
  protected readonly zoomLabel = computed(() => $localize`:@@ui.cardTile.zoom:Agrandir ${this.name()}:name:`);
  protected readonly rarity = computed(() => rarityIcon(rarityOf(this.card())));
  protected readonly isUnique = computed(() => isUniqueReference(this.card().reference));
  protected readonly factionCode = computed(() => {
    const code = this.card().faction?.code || factionOfReference(this.card().reference);
    return code ? code.toUpperCase() : '';
  });
  protected readonly factionIcon = computed(() => (this.detailed() ? factionIconSrc(this.factionCode()) : ''));
  protected readonly factionLabel = computed(() => factionName(this.factionCode()) || this.factionCode());
  protected readonly outOfFaction = computed(() => {
    if (!this.detailed()) return false;
    const c = this.card();
    if (isOutOfFactionReference(c.reference) || c.transfuge) return true;
    const refFaction = factionOfReference(c.reference).toUpperCase();
    const cardFaction = (c.faction?.code ?? '').toUpperCase();
    return this.isUnique() && !!cardFaction && !!refFaction && cardFaction !== refFaction;
  });
  protected readonly oofShort = $localize`:@@ui.deckRow.oofShort:HF`;
  protected readonly oofLabel = $localize`:@@cardDetail.oofRarity:Hors-faction`;
  protected readonly serialTag = computed(() => (this.detailed() && this.isUnique() ? collectorNumber(this.card()) : ''));
  protected readonly hasCosts = computed(() => this.card().mainCost != null || this.card().recallCost != null);
  protected readonly costsVisible = computed(() =>
    this.readonly() || this.plain() ? true : (this.showCosts() || this.detailed()) && this.hasCosts(),
  );
  protected readonly powers = computed(() => {
    if (!this.detailed()) return [];
    const c = this.card();
    const p = c.displayPowers;
    const raw = [c.forestPower ?? p?.forest, c.mountainPower ?? p?.mountain, c.oceanPower ?? p?.ocean];
    if (!this.isUnique() && raw.every((v) => v == null)) return [];
    if (this.isUnique() && c.mainCost == null && raw.every((v) => v == null)) return [];
    return BIOMES.map((b, i) => ({ ...b, value: Number(raw[i] ?? 0) }));
  });
  protected readonly effectPreview = computed(() => {
    if (!this.detailed() || !this.isUnique()) return '';
    const c = this.card();
    const parts: string[] = [];
    const main = richText(localizedText(c.mainEffect, cardLocale())).plain;
    if (main) parts.push(main);
    const echo = richText(echoText(c.echoEffect)).plain;
    if (echo) parts.push(echo);
    return parts.join(' · ');
  });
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
