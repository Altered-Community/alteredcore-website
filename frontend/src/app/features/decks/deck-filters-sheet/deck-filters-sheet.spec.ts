import { TestBed } from '@angular/core/testing';
import { AcOverlayRef } from '../../../ui/overlay';
import { EMPTY_DECK_FILTERS } from '../deck-filters';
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
});
