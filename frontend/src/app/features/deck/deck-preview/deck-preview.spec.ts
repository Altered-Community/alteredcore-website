import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AcOverlayService } from '../../../ui/overlay';
import type { CardZoomData } from '../../shared/card-zoom/card-zoom.overlay';
import { DeckStore } from '../../shared/domain/deck-store';
import { FavoritesService } from '../../shared/domain/favorites.service';
import type { Card, HydratedLine } from '../../shared/domain/models';
import { DECK_ALT_ARTS } from '../deck-alt-arts';
import { DeckPreview } from './deck-preview';

const CARD: Card = { reference: 'ALT_CORE_B_AX_04_C', name: 'Kelon', cardType: { reference: 'CHARACTER' } };

interface Harness {
  zoom(card: Card): void;
  canIllustrate(card: Card): boolean;
}

describe('DeckPreview', () => {
  it('passes altArts.maxFor(c, false) into zoom() and respects steppersShown() in canIllustrate() (NDK-008)', () => {
    const lines = signal<HydratedLine[]>([{ card: CARD, quantity: 1 }]);
    const steppersShown = signal(true);
    const open = vi.fn();
    const altMaxFor = vi.fn(() => 2);
    const altCanIllustrate = vi.fn(() => true);

    TestBed.configureTestingModule({
      providers: [
        { provide: AcOverlayService, useValue: { open } },
        { provide: FavoritesService, useValue: { enabled: signal(false), has: () => false, toggle: vi.fn() } },
        {
          provide: DECK_ALT_ARTS,
          useValue: {
            maxFor: altMaxFor,
            canIllustrate: altCanIllustrate,
            pickerFor: () => null,
            openPicker: vi.fn(),
            warnings: signal(new Map()),
          },
        },
        {
          provide: DeckStore,
          useValue: {
            editable: signal(true),
            steppersShown,
            opening: signal(false),
            groups: computed(() => [{ id: 'CHARACTER', label: 'Personnages', total: 1, lines: lines() }]),
            quantities: computed(() => new Map(lines().map((l) => [l.card.reference, l.quantity]))),
            maxFor: () => 3,
            setQuantity: vi.fn(),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(DeckPreview);
    const cmp = fixture.componentInstance as unknown as Harness;

    cmp.zoom(CARD);
    expect(altMaxFor).toHaveBeenCalledWith(CARD, false);
    const cfg = open.mock.calls[0][1] as { data: CardZoomData };
    expect(cfg.data.quantity?.max).toBe(2);

    expect(cmp.canIllustrate(CARD)).toBe(true);
    steppersShown.set(false);
    expect(cmp.canIllustrate(CARD)).toBe(false);
  });
});
