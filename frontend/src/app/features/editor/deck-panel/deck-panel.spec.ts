import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { UNKNOWN_LEGALITY } from '../../shared/domain/deck-legality';
import { DeckStore } from '../../shared/domain/deck-store';
import type { Card, HydratedLine } from '../../shared/domain/models';
import { AcOverlayService } from '../../../ui/overlay';
import { DeckPanel } from './deck-panel';

const UNIQUE: Card = {
  reference: 'ALT_CORE_B_AX_04_U_42',
  name: { fr: 'Élémentaire de Kélon' },
  cardType: { reference: 'CHARACTER' },
  rarity: { reference: 'UNIQUE' },
  mainCost: 2,
  recallCost: 2,
};

describe('DeckPanel', () => {
  it('opens CardZoomOverlay when clicking a card row name (FV-2)', () => {
    const lines = signal<HydratedLine[]>([{ card: UNIQUE, quantity: 1 }]);
    const open = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: AcOverlayService, useValue: { open } },
        {
          provide: DeckStore,
          useValue: {
            opening: signal(false),
            editable: signal(true),
            steppersShown: signal(true),
            legality: signal(UNKNOWN_LEGALITY),
            lines,
            groups: computed(() => [{ id: 'characters', label: 'Personnages', count: 1, distinct: 1, lines: lines() }]),
            quantities: computed(() => new Map(lines().map((l) => [l.card.reference, l.quantity]))),
            maxFor: () => 1,
            setQuantity: vi.fn(),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(DeckPanel);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const nameBtn = el.querySelector<HTMLButtonElement>('ac-deck-row button.name-btn');
    expect(nameBtn).not.toBeNull();
    nameBtn!.click();
    expect(open).toHaveBeenCalledTimes(1);
  });
});
