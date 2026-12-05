import { TestBed } from '@angular/core/testing';
import type { HydratedLine } from '../../shared/domain/models';
import { TestHand } from './test-hand';

const lines: HydratedLine[] = [
  { quantity: 3, card: { reference: 'ALT_CORE_B_YZ_10_C', name: 'Zou !', cardType: { reference: 'SPELL' }, mainCost: 2 } },
  { quantity: 3, card: { reference: 'ALT_CORE_B_YZ_11_C', name: 'Baba', cardType: { reference: 'CHARACTER' }, mainCost: 3 } },
  { quantity: 1, card: { reference: 'ALT_CORE_B_YZ_12_C', name: 'Apprenti', cardType: { reference: 'CHARACTER' }, mainCost: 1 } },
];

describe('TestHand', () => {
  it('deals 6 cards, draws one more, then deals a new hand', () => {
    const fixture = TestBed.createComponent(TestHand);
    fixture.componentRef.setInput('lines', lines);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const tiles = () => el.querySelectorAll('ac-card-tile').length;
    expect(tiles()).toBe(6);
    expect(el.textContent).toContain('1 carte dans le deck');

    const [, draw] = Array.from(el.querySelectorAll('button'));
    draw.click();
    fixture.detectChanges();
    expect(tiles()).toBe(7);
    expect(el.textContent).toContain('Deck vide');
    expect(draw.disabled).toBe(true);

    fixture.componentInstance.newHand();
    fixture.detectChanges();
    expect(tiles()).toBe(6);
  });

  it('disables new hand and game mode on hero-only or empty pools and clears ghost game state (WND-030)', () => {
    const fixture = TestBed.createComponent(TestHand);
    fixture.componentRef.setInput('lines', lines);
    fixture.detectChanges();
    const cmp = fixture.componentInstance as unknown as {
      toggleGame(): void;
      game(): unknown;
      remaining(): number;
      manaCount(): number;
    };
    cmp.toggleGame();
    fixture.detectChanges();
    expect(cmp.game()).not.toBeNull();

    // Empty to a hero-only deck: game state, drawn count, and remaining must reset and buttons disable.
    fixture.componentRef.setInput('lines', [
      { quantity: 1, card: { reference: 'ALT_CORE_B_YZ_01_C', name: 'Hero', cardType: { reference: 'HERO' } } },
    ]);
    fixture.detectChanges();
    const buttons = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.toolbar button'));
    expect(buttons[0].disabled).toBe(true);
    expect(buttons[2].disabled).toBe(true);
    expect(cmp.game()).toBeNull();
    expect(cmp.remaining()).toBe(0);
    expect(cmp.manaCount()).toBe(0);
  });

  it('disables game mode when pool has fewer than 3 cards and redeals on equal-size deck switch (WND-030)', () => {
    const fixture = TestBed.createComponent(TestHand);
    fixture.componentRef.setInput('lines', [
      { quantity: 2, card: { reference: 'ALT_CORE_B_YZ_10_C', name: 'Zou', cardType: { reference: 'SPELL' }, mainCost: 2 } },
    ]);
    fixture.detectChanges();
    const buttons = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.toolbar button'));
    expect(buttons[0].disabled).toBe(false);
    expect(buttons[2].disabled).toBe(true);

    // Switch to another 2-card deck with different reference: newHand() must run.
    const spy = vi.spyOn(fixture.componentInstance, 'newHand');
    fixture.componentRef.setInput('lines', [
      { quantity: 2, card: { reference: 'ALT_CORE_B_AX_99_C', name: 'Other', cardType: { reference: 'SPELL' }, mainCost: 1 } },
    ]);
    fixture.detectChanges();
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
