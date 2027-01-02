import { TestBed } from '@angular/core/testing';
import { AcOverlayRef } from '../../../ui/overlay';
import { EMPTY_DECK_FILTERS, type DeckFilters } from '../deck-filters';
import { SORTS } from '../decks-url-codec';
import { DeckFiltersSheet, type DeckFiltersResult } from './deck-filters-sheet';

describe('DeckFiltersSheet', () => {
  it('preserves q and sort on reset() because both controls live outside the mobile sheet (WND-024)', () => {
    const ref = new AcOverlayRef<DeckFiltersResult, Record<string, unknown>>({
      filters: {
        ...EMPTY_DECK_FILTERS,
        q: 'Moyo',
        sort: 'likes',
        format: 'frontier',
        factions: ['YZ'],
        visibility: 'public',
      },
      formats: [
        { value: '', label: 'Tous' },
        { value: 'frontier', label: 'Frontier' },
      ],
      heroes: [{ value: '', label: 'Tous les héros' }],
      visibilities: [
        { value: 'all', label: 'Tous' },
        { value: 'public', label: 'Publics' },
      ],
      showFormat: true,
      showHero: true,
      showVisibility: true,
      cardChoice: { value: 'ALT_CORE_B_YZ_01_C', label: 'Moyo' },
    });
    let closed: DeckFiltersResult | undefined;
    ref.dialogRef = { close: (v) => (closed = v as DeckFiltersResult) };

    TestBed.configureTestingModule({
      imports: [DeckFiltersSheet],
      providers: [{ provide: AcOverlayRef, useValue: ref }],
    });
    const fixture = TestBed.createComponent(DeckFiltersSheet);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const buttons = el.querySelectorAll<HTMLButtonElement>('.ac-overlay-footer button');
    buttons[0].click(); // Réinitialiser
    buttons[1].click(); // Appliquer

    expect(closed).toEqual({
      ...EMPTY_DECK_FILTERS,
      q: 'Moyo',
      sort: 'likes',
      cardChoice: null,
    });
  });

  it('as the panel of a phone in landscape: the sort, « Réinitialiser » in the header, the number of decks on the button', () => {
    const ref = new AcOverlayRef<DeckFiltersResult, Record<string, unknown>>({
      filters: { ...EMPTY_DECK_FILTERS, sort: 'name', factions: ['YZ'] },
      formats: [{ value: '', label: 'Tous' }],
      heroes: [{ value: '', label: 'Tous les héros' }],
      visibilities: [{ value: 'all', label: 'Tous' }],
      showFormat: true,
      showHero: true,
      showVisibility: true,
      panel: true,
      sorts: SORTS,
      countFor: (f: DeckFilters) => (f.factions.length ? 1 : 12),
    });
    TestBed.configureTestingModule({ imports: [DeckFiltersSheet], providers: [{ provide: AcOverlayRef, useValue: ref }] });
    const fixture = TestBed.createComponent(DeckFiltersSheet);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const buttons = () => [...el.querySelectorAll('.ac-overlay-footer button')].map((b) => b.textContent?.trim());
    expect(el.textContent).toContain('Trier par');
    expect(buttons()).toEqual(['Voir le deck']);

    ref.headerAction()!.run();
    fixture.detectChanges();
    expect(buttons()).toEqual(['Voir les 12 decks']);
  });
});
