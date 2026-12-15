import { TestBed } from '@angular/core/testing';
import type { HydratedLine } from '../../shared/domain/models';
import { HandStats } from './hand-stats';

interface Harness {
  composition(): { key: string; value: number }[];
  expensiveBars(): { key: string; label: string }[];
  playBars(): { key: string; label: string }[];
}

describe('HandStats', () => {
  it('excludes TOKEN and unknown card types from permanent composition and handles LANDMARK_PERMANENT (WND-062)', () => {
    const lines: HydratedLine[] = [
      { quantity: 1, card: { reference: 'ALT_CORE_B_YZ_01_C', name: 'Hero', cardType: { reference: 'HERO' } } },
      { quantity: 3, card: { reference: 'ALT_CORE_B_YZ_11_C', name: 'Char', cardType: { reference: 'CHARACTER' }, mainCost: 2 } },
      { quantity: 2, card: { reference: 'ALT_CORE_B_YZ_10_C', name: 'Spell', cardType: { reference: 'SPELL' }, mainCost: 4 } },
      { quantity: 1, card: { reference: 'ALT_CORE_B_YZ_20_C', name: 'Landmark', cardType: { reference: 'LANDMARK_PERMANENT' }, mainCost: 3 } },
      { quantity: 4, card: { reference: 'ALT_CORE_B_YZ_30_C', name: 'Token', cardType: { reference: 'TOKEN' } } },
      { quantity: 2, card: { reference: 'ALT_CORE_B_YZ_31_C', name: 'Unknown' } },
    ];
    const fixture = TestBed.createComponent(HandStats);
    fixture.componentRef.setInput('lines', lines);
    fixture.detectChanges();
    const cmp = fixture.componentInstance as unknown as Harness;

    const comp = Object.fromEntries(cmp.composition().map((s) => [s.key, s.value]));
    expect(comp).toEqual({ character: 3, spell: 2, permanent: 1 });
  });

  it('uses French singular for 0 and 1 card/play bar labels (WND-065)', () => {
    const lines: HydratedLine[] = [
      { quantity: 6, card: { reference: 'ALT_CORE_B_YZ_11_C', name: 'Char', cardType: { reference: 'CHARACTER' }, mainCost: 2 } },
    ];
    const fixture = TestBed.createComponent(HandStats);
    fixture.componentRef.setInput('lines', lines);
    fixture.detectChanges();
    const cmp = fixture.componentInstance as unknown as Harness;

    expect(cmp.expensiveBars()[0].label).toBe('0 carte');
    expect(cmp.expensiveBars()[1].label).toBe('1 carte');
    expect(cmp.expensiveBars()[2].label).toBe('2 cartes');
    expect(cmp.playBars()[0].label).toBe('0 play');
    expect(cmp.playBars()[1].label).toBe('1 play');
    expect(cmp.playBars()[2].label).toBe('2 plays');
  });
});
