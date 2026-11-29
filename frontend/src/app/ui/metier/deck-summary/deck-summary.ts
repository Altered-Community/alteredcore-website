import { Component, computed, input, output } from '@angular/core';
import { heroArtSources } from '../../../features/shared/domain/card-art';
import { type RarityCounts } from '../../../features/shared/domain/deck-rules';
import type { DeckHero } from '../../../features/shared/domain/models';
import { AcIconButton } from '../../buttons';
import { AcBadge, AcRaritySummary } from '../../chips';
import { AcIcon } from '../../icon';
import { AcCardArt } from '../card-art/card-art';

/** Hero thumbnail + deck meta + counters; the thumbnail opens « Choisir un héros », the settings button « Réglages du deck ». */
@Component({
  selector: 'ac-deck-summary',
  imports: [AcCardArt, AcIcon, AcIconButton, AcRaritySummary, AcBadge],
  host: { '[class]': "'ac-deck-summary--' + appearance()" },
  templateUrl: './deck-summary.html',
  styleUrl: './deck-summary.scss',
})
export class AcDeckSummary {
  readonly name = input('');
  readonly hero = input<DeckHero | null>(null);
  readonly formatLabel = input('');
  readonly isPublic = input(false);
  readonly total = input(0);
  readonly legal = input(false);
  /** Legality not known (guest deck, not validated by the decks API yet): no verdict shown. */
  readonly unknown = input(false);
  /** Failed rules of the decks API (`legalityDetail` keys: `hero`, `deckSize`, `faction`…). */
  readonly issues = input<string[]>([]);
  readonly rarity = input.required<RarityCounts>();
  readonly appearance = input<'card' | 'embedded'>('card');
  readonly editable = input(true);
  readonly openSettings = output<void>();
  /** Click on the hero thumbnail (editable only). */
  readonly changeHero = output<void>();
  /** Click on the validity badge: the format's rules, passed or failed. */
  readonly showLegality = output<void>();

  /** Frameless art: the card image shrunk to the thumbnail shows its frame and text. */
  protected readonly heroArt = computed(() => {
    const ref = this.hero()?.reference;
    return ref ? heroArtSources(ref) : null;
  });
  protected readonly changeHeroLabel = $localize`:@@ui.deckSummary.changeHero:Changer de héros`;
  protected readonly noHero = $localize`:@@ui.deckSummary.noHero:Aucun héros`;
  protected readonly publicLabel = $localize`:@@ui.deckSummary.public:Public`;
  protected readonly privateLabel = $localize`:@@ui.deckSummary.private:Privé`;
  protected readonly issueLabel = computed(() => {
    if (!this.hero() || this.issues().includes('hero')) return $localize`:@@ui.deckSummary.missingHero:Héros manquant`;
    if (this.unknown()) return $localize`:@@deck.legality.unknown:Légalité non vérifiée`;
    if (this.issues().includes('deckSize')) return $localize`:@@ui.deckSummary.invalidSize:Taille invalide`;
    if (this.issues().includes('faction')) return $localize`:@@ui.deckSummary.offFaction:Cartes hors faction`;
    return $localize`:@@ui.deckSummary.invalid:Non valide`;
  });
  protected readonly legalityLabel = computed(() =>
    this.legal()
      ? $localize`:@@ui.deckSummary.validDetails:Valide : voir les règles du format`
      : $localize`:@@ui.deckSummary.invalidDetails:${this.issueLabel()}:issue: : voir les règles du format`,
  );
}
