import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { type Observable, of, switchMap, timer } from 'rxjs';
import { AcButton } from '../../../ui/buttons';
import { AcChip } from '../../../ui/chips';
import { type AcOption, type AcSegment, type AcSuggestion, AcAutocomplete, AcCheckbox, AcSegmented, AcSelect } from '../../../ui/fields';
import { FACTIONS } from '../../../ui/metier';
import { AcOverlayRef } from '../../../ui/overlay';
import { SORTS } from '../decks-url-codec';
import { type Visibility, type DeckStatus, type DeckFilters, EMPTY_DECK_FILTERS } from '../deck-filters';

/** What the sheet closes with: the filters, and the card picked for the card filter (its name and picture). */
export type DeckFiltersResult = DeckFilters & { cardChoice: AcSuggestion | null };

/**
 * Mobile filter sheet of the decks page (format, hero, visibility, legality, tournament, card, faction: what the tab
 * supports), a panel on the right with the sort on a phone in landscape.
 */
@Component({
  selector: 'app-deck-filters-sheet',
  imports: [AcSelect, AcSegmented, AcCheckbox, AcAutocomplete, AcChip, AcButton],
  host: { class: 'ac-overlay-content' },
  templateUrl: './deck-filters-sheet.html',
  styleUrl: './deck-filters-sheet.scss',
})
export class DeckFiltersSheet {
  protected readonly ref = inject<
    AcOverlayRef<
      DeckFiltersResult,
      {
        filters: DeckFilters;
        formats: { value: string; label: string }[];
        heroes: AcOption[];
        /** Hero options for the factions chosen in the sheet. */
        heroesFor?: (factions: string[]) => AcOption[];
        /** A faction change clears the hero (contest tab, as on the site). */
        clearHeroOnFaction?: boolean;
        visibilities: AcSegment<Visibility>[];
        /** « Actifs | Archivés » (shown with the visibility, « Mes decks »). */
        statuses?: AcSegment<DeckStatus>[];
        showFormat: boolean;
        showHero: boolean;
        showVisibility: boolean;
        /** « Légaux uniquement » (community tab). */
        showLegalOnly?: boolean;
        /** The sort, when the page shows it nowhere else (a phone in landscape: one bar above the decks). */
        sorts?: typeof SORTS;
        /** The panel of a phone in landscape: the fields on two columns, « Réinitialiser » in the header. */
        panel?: boolean;
        /** How many decks the filters leave, when the page knows them all (« Mes decks »): said by the button. */
        countFor?: (filters: DeckFilters) => number;
        /** « Joués en tournoi » and the card filter (community tab). */
        showCommunity?: boolean;
        cardChoice?: AcSuggestion | null;
        suggestCards?: (q: string) => Observable<AcSuggestion[]>;
      }
    >
  >(AcOverlayRef);
  protected readonly draft = signal<DeckFilters>(this.ref.data.filters);
  protected readonly heroes = computed(() => this.ref.data.heroesFor?.(this.draft().factions) ?? this.ref.data.heroes);
  protected readonly factions = FACTIONS;
  protected readonly empty = EMPTY_DECK_FILTERS;
  protected readonly cardChoice = signal<AcSuggestion | null>(this.ref.data.cardChoice ?? null);
  private readonly cardQuery = signal('');
  private readonly cardSuggestRes = rxResource({
    params: () => (this.cardQuery().trim().length >= 2 && this.ref.data.suggestCards ? this.cardQuery().trim() : undefined),
    stream: ({ params }) => timer(250).pipe(switchMap(() => this.ref.data.suggestCards?.(params) ?? of([]))),
  });
  protected readonly cardOptions = linkedSignal<AcSuggestion[] | undefined, AcSuggestion[]>({
    source: () => (this.cardSuggestRes.hasValue() ? this.cardSuggestRes.value() : undefined),
    computation: (options, prev) => options ?? prev?.value ?? [],
  });
  protected readonly cardSuggesting = computed(() => this.cardSuggestRes.isLoading());

  protected readonly applyLabel = computed(() => {
    const n = this.ref.data.countFor?.(this.draft());
    if (n === undefined) return $localize`:@@decks.filters.apply:Appliquer`;
    if (n === 0) return $localize`:@@decks.filters.showNone:Aucun deck`;
    return n === 1 ? $localize`:@@decks.filters.showOne:Voir le deck` : $localize`:@@decks.filters.showMany:Voir les ${n}:count: decks`;
  });

  constructor() {
    // The panel keeps its height for the fields.
    if (this.ref.data.panel) this.ref.headerAction.set({ label: $localize`:@@decks.filters.reset:Réinitialiser`, run: () => this.reset() });
  }

  protected setSort(value: string): void {
    const sort = SORTS.find((s) => s.value === value)?.value;
    if (sort) this.patch({ sort });
  }

  protected onCardQuery(q: string): void {
    this.cardQuery.set(q);
  }

  protected setCard(choice: AcSuggestion | null): void {
    this.cardChoice.set(choice);
    this.patch({ card: choice?.value ?? '' });
  }

  protected reset(): void {
    this.draft.update((d) => ({ ...this.empty, q: d.q, sort: d.sort }));
    this.cardChoice.set(null);
  }

  protected apply(): void {
    this.ref.close({ ...this.draft(), cardChoice: this.cardChoice() });
  }

  patch(p: Partial<DeckFilters>): void {
    this.draft.update((d) => ({ ...d, ...p }));
  }
  toggle(code: string, on: boolean): void {
    this.draft.update((d) => {
      const factions = on ? [...d.factions, code] : d.factions.filter((f) => f !== code);
      const offered = !d.hero || (this.ref.data.heroesFor?.(factions) ?? this.ref.data.heroes).some((o) => o.value === d.hero);
      return { ...d, hero: this.ref.data.clearHeroOnFaction || !offered ? '' : d.hero, factions };
    });
  }
}
