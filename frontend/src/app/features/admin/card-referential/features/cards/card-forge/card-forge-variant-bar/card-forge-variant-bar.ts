import { Component, computed, inject, input, model, output } from '@angular/core';
import { localizedValue, printShortLabel, raritySegmentOf, type CardPrint } from '../../../../core/models';
import { ReferentialStore } from '../../../../core/referential.store';
import { selectValue } from '../../../../core/utils';
import { AcIcon } from '@ac/ui/icon';

@Component({
  selector: 'ac-card-forge-variant-bar',
  imports: [AcIcon],
  templateUrl: './card-forge-variant-bar.html',
  styleUrl: './card-forge-variant-bar.scss',
})
export class CardForgeVariantBar {
  protected readonly store = inject(ReferentialStore);
  protected readonly selectValue = selectValue;

  readonly prints = input.required<readonly CardPrint[]>();
  readonly activePrint = input<CardPrint | null>(null);
  readonly canEdit = input(false);
  readonly canDelete = input(false);
  readonly disableSelect = input(false);
  readonly creatingVariant = input(false);

  readonly showR2Picker = model(false);
  readonly showAltArtForm = model(false);
  readonly altSetRef = model('');
  readonly altProductRef = model('A');
  readonly altArtistId = model('');

  readonly selectPrint = output<string>();
  readonly quickAdd = output<{ raritySegment: 'R1' | 'R2' | 'E'; faction?: string }>();
  readonly openAltArt = output<void>();
  readonly submitAltArt = output<void>();
  readonly deletePrint = output<void>();

  protected readonly hasR1 = computed(() => this.prints().some((p) => raritySegmentOf(p.reference) === 'R1'));
  protected readonly hasR2 = computed(() => this.prints().some((p) => raritySegmentOf(p.reference) === 'R2'));
  protected readonly hasE = computed(() => this.prints().some((p) => raritySegmentOf(p.reference) === 'E'));

  protected readonly outOfFactionChoices = computed(() => {
    const baseFaction = this.prints()[0]?.factionReference ?? '';
    return (this.store.referentials()?.factions ?? []).filter((f) => f.reference !== baseFaction);
  });

  protected shortLabel(p: CardPrint): string {
    return printShortLabel(p);
  }

  protected printChipTag(p: CardPrint): { label: string; title: string } | null {
    if (!p.isPublic) {
      return {
        label: $localize`:@@cardref.forge.draftTag:Brouillon`,
        title: $localize`:@@cardref.forge.draftTagTitle:Non publiée : visible uniquement dans l’administration.`,
      };
    }
    return null;
  }

  protected refLabel(entry: { reference: string; name?: Record<string, string> }): string {
    return localizedValue(entry.name, this.store.uiLang()) || entry.reference;
  }
}
