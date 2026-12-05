import { TestBed } from '@angular/core/testing';
import type { HydratedLine } from '../../shared/domain/models';
import { HandCalculators } from './hand-calculators';

const lines: HydratedLine[] = [
  { quantity: 3, card: { reference: 'ALT_CORE_B_YZ_10_C', name: 'Zou', cardType: { reference: 'SPELL' }, mainCost: 2 } },
  { quantity: 3, card: { reference: 'ALT_CORE_B_YZ_11_C', name: 'Baba', cardType: { reference: 'CHARACTER' }, mainCost: 3 } },
  { quantity: 34, card: { reference: 'ALT_CORE_B_YZ_12_C', name: 'Filler', cardType: { reference: 'CHARACTER' }, mainCost: 1 } },
];

interface Harness {
  options(): { id: number; text: string; thumb?: string }[];
  cards: { (): { id: number; text: string; thumb?: string }[]; set(v: { id: number; text: string }[]): void };
  groupA: { (): { id: number; text: string }[]; set(v: { id: number; text: string }[]): void };
  groupB: { (): { id: number; text: string }[]; set(v: { id: number; text: string }[]): void };
  cardBars(): { p: number | null }[];
  comboBars(): { p: number | null }[];
  cardRatio(): string;
  drawnInput: { set(v: string): void };
  drawn(): number;
}

describe('HandCalculators', () => {
  it('gives the odds of the chosen cards and of a combo, for the number of cards drawn', () => {
    const fixture = TestBed.createComponent(HandCalculators);
    fixture.componentRef.setInput('lines', lines);
    fixture.detectChanges();
    const c = fixture.componentInstance as unknown as Harness;
    expect(c.cardBars().every((b) => b.p === null)).toBe(true);

    c.cards.set([{ id: 1, text: 'Baba' }]);
    // 3 copies among 40, 6 drawn: P(≥ 1) = 1 − C(37,6)/C(40,6) ≈ 0.3943.
    expect(c.cardBars()[1].p).toBeCloseTo(1 - 2324784 / 3838380, 6);
    expect(c.cardRatio()).toBe('≈ 2 sur 5 mains');

    c.groupA.set([{ id: 0, text: 'Zou' }]);
    c.groupB.set([{ id: 0, text: 'Zou' }]);
    expect(c.comboBars()[2].p).toBeNull(); // B minus A is empty: no combo
    c.groupB.set([{ id: 1, text: 'Baba' }]);
    expect(c.comboBars()[2].p).toBeGreaterThan(0);

    c.drawnInput.set('99');
    expect(c.drawn()).toBe(40);
    expect(c.cardBars()[1].p).toBe(1);
  });

  it('keeps stable option IDs, refreshes labels on quantity change, and drops removed cards (WND-009)', () => {
    const fixture = TestBed.createComponent(HandCalculators);
    fixture.componentRef.setInput('lines', lines);
    fixture.detectChanges();
    const c = fixture.componentInstance as unknown as Harness;
    const baba = c.options().find((o) => o.text.startsWith('Baba'))!;
    const zou = c.options().find((o) => o.text.startsWith('Zou'))!;
    c.cards.set([baba]);
    c.groupA.set([zou]);
    c.groupB.set([baba]);

    // Remove Zou (former index 0) and reduce Baba from 3 to 2 copies.
    fixture.componentRef.setInput('lines', [
      { quantity: 2, card: { reference: 'ALT_CORE_B_YZ_11_C', name: 'Baba', cardType: { reference: 'CHARACTER' }, mainCost: 3 } },
      { quantity: 34, card: { reference: 'ALT_CORE_B_YZ_12_C', name: 'Filler', cardType: { reference: 'CHARACTER' }, mainCost: 1 } },
    ]);
    fixture.detectChanges();

    // Baba keeps its stable ID, label updates to ×2, and removed Zou is dropped from groupA.
    expect(c.cards().map((o) => o.id)).toEqual([baba.id]);
    expect(c.cards()[0].text).toContain('×2');
    expect(c.groupA()).toEqual([]);
    expect(c.groupB().map((o) => o.id)).toEqual([baba.id]);
    // 2 copies among 36, 6 drawn: P(≥ 1) = 1 − C(34,6)/C(36,6).
    const expected = 1 - (34 * 33 * 32 * 31 * 30 * 29) / (36 * 35 * 34 * 33 * 32 * 31);
    expect(c.cardBars()[1].p).toBeCloseTo(expected, 6);
  });

  it('clamps drawn input 0 to 1 instead of jumping to 6, and uses singular copy at 1 card (WND-062, WND-065)', () => {
    const fixture = TestBed.createComponent(HandCalculators);
    fixture.componentRef.setInput('lines', lines);
    fixture.detectChanges();
    const c = fixture.componentInstance as unknown as Harness;

    c.drawnInput.set('0');
    fixture.detectChanges();
    expect(c.drawn()).toBe(1);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('en piochant 1 carte');
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('en piochant 1 cartes');

    c.drawnInput.set('');
    expect(c.drawn()).toBe(6);
  });
});
