import { CdkDropList, type CdkDragDrop } from '@angular/cdk/drag-drop';
import { By } from '@angular/platform-browser';
import { TestBed } from '@angular/core/testing';
import type { HydratedLine } from '../../shared/domain/models';
import type { PlayState, PlayZone } from '../../shared/domain/test-hand';
import { AcOverlayService } from '../../../ui/overlay';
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

  it('keeps the hand when the default alt arts arrive: the same cards, in other prints', () => {
    const fixture = TestBed.createComponent(TestHand);
    fixture.componentRef.setInput('lines', lines);
    fixture.detectChanges();
    const hand = () => (fixture.componentInstance as unknown as { hand(): { id: number; card: { reference: string } }[] }).hand();
    const before = hand().map((c) => c.id);
    const spy = vi.spyOn(fixture.componentInstance, 'newHand');

    const [zou, baba, apprenti] = lines;
    fixture.componentRef.setInput('lines', [
      { ...zou, quantity: 2, card: { ...zou.card, reference: 'ALT_CORE_A_YZ_10_C' } },
      { ...zou, quantity: 1 },
      { ...baba, card: { ...baba.card, reference: 'ALT_CORE_A_YZ_11_C' } },
      apprenti,
    ]);
    fixture.detectChanges();
    expect(spy).not.toHaveBeenCalled();
    expect(hand().map((c) => c.id)).toEqual(before);
    expect(hand().some((c) => c.card.reference.startsWith('ALT_CORE_A_'))).toBe(true);
  });

  it('exposes mana pill as a sibling cdkDropList connected to hand/board, highlights on hover, accepts drops, and preserves click-to-view (WND-064)', () => {
    const overlayOpen = vi.fn();
    TestBed.configureTestingModule({
      providers: [{ provide: AcOverlayService, useValue: { open: overlayOpen } }],
    });
    const fixture = TestBed.createComponent(TestHand);
    fixture.componentRef.setInput('lines', lines);
    fixture.detectChanges();

    const cmp = fixture.componentInstance as unknown as {
      toggleGame(): void;
      cardClick(card: { id: number; card: HydratedLine['card'] }, zone: PlayZone): void;
      commitMana(): void;
      drop(event: CdkDragDrop<PlayZone, PlayZone, number>): void;
      game(): PlayState | null;
      hand(): { id: number; card: HydratedLine['card'] }[];
      board(): { id: number; card: HydratedLine['card'] }[];
      manaCount(): number;
      manaHover(): boolean;
    };

    cmp.toggleGame();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const boardSection = el.querySelector('section.board')!;
    const manaDropDe = fixture.debugElement.query(By.css('.mana-drop'));
    const manaDropEl = manaDropDe.nativeElement as HTMLElement;
    const manaList = manaDropDe.injector.get(CdkDropList<PlayZone>);
    const manaBtn = manaDropEl.querySelector<HTMLButtonElement>('button.mana')!;

    // Mana drop list is a sibling of board (never nested inside it) so board cannot steal hits.
    expect(boardSection.contains(manaDropEl)).toBe(false);
    expect(manaDropEl.getAttribute('aria-label')).toBeTruthy();
    expect(manaBtn.getAttribute('aria-label')).toBe('Cartes en mana');
    expect(manaList.data).toBe('mana');
    expect(manaList.sortingDisabled).toBe(true);
    // Disabled during setup phase until 3 starting mana cards are committed.
    expect(manaList.disabled).toBe(true);

    // Commit 3 starting mana cards to enter play phase.
    for (const c of cmp.hand().slice(0, 3)) cmp.cardClick(c, 'hand');
    cmp.commitMana();
    fixture.detectChanges();
    expect(manaList.disabled).toBe(false);
    expect(cmp.manaCount()).toBe(3);

    // Hover highlight toggles cleanly via entered/exited events.
    manaList.entered.emit({} as never);
    fixture.detectChanges();
    expect(manaDropEl.classList.contains('is-hover')).toBe(true);
    manaList.exited.emit({} as never);
    fixture.detectChanges();
    expect(manaDropEl.classList.contains('is-hover')).toBe(false);

    // Verify hand and board lists connect to manaList.
    const boardList = fixture.debugElement.query(By.css('section.board')).injector.get(CdkDropList<PlayZone>);
    const handList = fixture.debugElement.query(By.css('ul.hand-zone')).injector.get(CdkDropList<PlayZone>);
    expect(handList.connectedTo).toContain(manaList);
    expect(boardList.connectedTo).toContain(manaList);

    // Drop a card from hand into mana (clears hover highlight too).
    const fromHand = cmp.hand()[0];
    manaList.entered.emit({} as never);
    manaList.dropped.emit({
      container: { data: 'mana' },
      previousContainer: { data: 'hand' },
      item: { data: fromHand.id },
      currentIndex: 0,
      previousIndex: 0,
      isPointerOverContainer: true,
      distance: { x: 0, y: 0 },
      dropPoint: { x: 0, y: 0 },
      event: new MouseEvent('mouseup'),
    } as unknown as CdkDragDrop<PlayZone, PlayZone, number>);
    fixture.detectChanges();
    expect(cmp.manaHover()).toBe(false);
    expect(cmp.manaCount()).toBe(4);
    expect(cmp.game()?.mana.at(-1)).toBe(fromHand.id);
    expect(cmp.hand().some((c) => c.id === fromHand.id)).toBe(false);

    // Move another card to board, then drop it from board into mana.
    const toBoard = cmp.hand()[0];
    boardList.dropped.emit({
      container: { data: 'board' },
      previousContainer: { data: 'hand' },
      item: { data: toBoard.id },
      currentIndex: 0,
    } as unknown as CdkDragDrop<PlayZone, PlayZone, number>);
    fixture.detectChanges();
    expect(cmp.board().map((c) => c.id)).toContain(toBoard.id);

    manaList.dropped.emit({
      container: { data: 'mana' },
      previousContainer: { data: 'board' },
      item: { data: toBoard.id },
      currentIndex: 0,
    } as unknown as CdkDragDrop<PlayZone, PlayZone, number>);
    fixture.detectChanges();
    expect(cmp.manaCount()).toBe(5);
    expect(cmp.game()?.mana.at(-1)).toBe(toBoard.id);
    expect(cmp.board().some((c) => c.id === toBoard.id)).toBe(false);

    // Clicking the mana button still opens the mana overlay.
    manaBtn.click();
    expect(overlayOpen).toHaveBeenCalledTimes(1);
  });
});
