import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { UNKNOWN_LEGALITY } from '../../shared/domain/deck-legality';
import { DeckStore } from '../../shared/domain/deck-store';
import type { Card, HydratedLine } from '../../shared/domain/models';
import type { AltArtChoice } from '../../shared/domain/ownership-api.service';
import { AcOverlayService } from '../../../ui/overlay';
import { DECK_ALT_ARTS } from '../deck-alt-arts';
import { DeckBoard } from './deck-board';

const BASE = 'ALT_CORE_B_AX_04_C';
const ALT = 'ALT_DUSTERTOP_P_AX_04_C';
const baseCard: Card = { reference: BASE, name: 'Kelon', cardType: { reference: 'CHARACTER' }, mainCost: 2 };
const altCard: Card = { reference: ALT, name: 'Kelon', cardType: { reference: 'CHARACTER' }, mainCost: 2 };
const choice: AltArtChoice = {
  family: { familyId: 302, faction: 'AX', rarity: 'C' },
  options: {
    options: [
      { reference: BASE, ownedQuantity: null },
      { reference: ALT, ownedQuantity: 2 },
    ],
    slots: [1, 2, 3].map((slotIndex) => ({ slotIndex, reference: ALT })),
  },
};

interface Harness {
  trackOf(line: HydratedLine): string;
  setQuantity(card: Card, quantity: number): void;
  zoom(card: Card): void;
}

describe('DeckBoard', () => {
  function setup(opts: { editable: boolean; steppersShown: boolean; lines: HydratedLine[]; warnings?: ReadonlyMap<string, string> }) {
    const lines = signal<HydratedLine[]>(opts.lines);
    const editable = signal(opts.editable);
    const setQuantity = vi.fn();
    const setFamilyQuantity = vi.fn();
    const overlayOpen = vi.fn();
    const stackPrints = signal(true);
    const warnings = signal<ReadonlyMap<string, string>>(opts.warnings ?? new Map());

    TestBed.configureTestingModule({
      providers: [
        { provide: AcOverlayService, useValue: { open: overlayOpen } },
        {
          provide: DeckStore,
          useValue: {
            opening: signal(false),
            lines,
            steppersShown: signal(opts.steppersShown),
            editable,
            legality: signal(UNKNOWN_LEGALITY),
            cardIssues: () => new Map(),
            quantities: computed(() => new Map(lines().map((l) => [l.card.reference, l.quantity]))),
            familyCap: () => 3,
            maxFor: () => 3,
            setQuantity,
          },
        },
        {
          provide: DECK_ALT_ARTS,
          useValue: {
            stackPrints,
            warnings,
            choiceFor: (ref: string) => (ref === BASE || ref === ALT ? choice : null),
            members: () => new Set(lines().map((l) => l.card.reference)),
            copyPrints: () => lines().flatMap((l) => Array<string>(l.quantity).fill(l.card.reference)),
            maxFor: () => 3,
            canIllustrate: () => true,
            pickerFor: () => null,
            setFamilyQuantity,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(DeckBoard);
    fixture.detectChanges();
    return {
      fixture,
      lines,
      editable,
      setQuantity,
      setFamilyQuantity,
      overlayOpen,
      cmp: fixture.componentInstance as unknown as Harness,
    };
  }

  it('tracks multi-art families by familyKey even when reduced to 1 print and routes edits via setFamilyQuantity (WND-033)', () => {
    const { fixture, lines, cmp, setFamilyQuantity, setQuantity } = setup({
      editable: true,
      steppersShown: true,
      lines: [
        { card: altCard, quantity: 1 },
        { card: baseCard, quantity: 1 },
      ],
    });
    const keyWithTwoPrints = cmp.trackOf({ card: altCard, quantity: 2 });

    // Reduce from 2 prints to 1 print: track key must stay identical (no <ac-card-pile> recreate).
    lines.set([{ card: altCard, quantity: 1 }]);
    fixture.detectChanges();
    expect(cmp.trackOf({ card: altCard, quantity: 1 })).toBe(keyWithTwoPrints);
    expect(keyWithTwoPrints).not.toBe(ALT);

    // Next edit routes through altArts.setFamilyQuantity instead of deck.setQuantity.
    cmp.setQuantity(altCard, 2);
    expect(setFamilyQuantity).toHaveBeenCalledWith(altCard, 2);
    expect(setQuantity).not.toHaveBeenCalled();
  });

  it('opens CardZoom without quantity steppers while deck.editable() is false even if steppersShown is true (WND-033)', () => {
    const { cmp, overlayOpen } = setup({
      editable: false,
      steppersShown: true,
      lines: [{ card: baseCard, quantity: 1 }],
    });
    cmp.zoom(baseCard);
    expect(overlayOpen).toHaveBeenCalledTimes(1);
    const config = overlayOpen.mock.calls[0][1] as { data: { quantity?: unknown } };
    expect(config.data.quantity).toBeUndefined();
  });

  it('shows the steppers but refuses their clicks until the owner is known, rather than show a count nobody keeps', () => {
    const { fixture, editable, setQuantity, setFamilyQuantity } = setup({
      editable: false,
      steppersShown: true,
      lines: [{ card: baseCard, quantity: 2 }],
    });
    const el = fixture.nativeElement as HTMLElement;
    const dec = el.querySelector<HTMLButtonElement>('ac-stepper .dec')!;
    expect(dec.getAttribute('aria-disabled')).toBe('true');
    dec.click();
    fixture.detectChanges();
    expect(setQuantity).not.toHaveBeenCalled();
    expect(setFamilyQuantity).not.toHaveBeenCalled();
    expect(el.querySelector('ac-stepper .value')!.textContent!.trim()).toBe('2');

    editable.set(true);
    fixture.detectChanges();
    expect(dec.getAttribute('aria-disabled')).toBe('false');
    dec.click();
    expect(setFamilyQuantity).toHaveBeenCalledWith(baseCard, 1);
  });

  it('ignores setQuantity when readonly input is true (WND-002)', () => {
    const { fixture, cmp, setFamilyQuantity, setQuantity } = setup({
      editable: true,
      steppersShown: true,
      lines: [{ card: altCard, quantity: 1 }],
    });
    fixture.componentRef.setInput('readonly', true);
    fixture.detectChanges();
    cmp.setQuantity(altCard, 2);
    expect(setFamilyQuantity).not.toHaveBeenCalled();
    expect(setQuantity).not.toHaveBeenCalled();
  });

  it('propagates ownership warnings from any print in a grouped stack onto the pile brush button', () => {
    const { fixture } = setup({
      editable: true,
      steppersShown: true,
      lines: [
        { card: baseCard, quantity: 1 },
        { card: altCard, quantity: 1 },
      ],
      warnings: new Map([[ALT, 'Illustration non possédée']]),
    });
    const el = fixture.nativeElement as HTMLElement;
    const brush = el.querySelector<HTMLButtonElement>('ac-card-pile button.illustrate');
    expect(brush?.classList).toContain('warn');
    expect(brush?.getAttribute('aria-description')).toBe('Illustration non possédée');
  });
});
