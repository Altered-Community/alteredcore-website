import { TestBed } from '@angular/core/testing';
import { AcOverlayRef } from '../../../ui/overlay';
import { PlayActionsSheet, type PlayAction } from '../play-actions/play-actions.sheet';
import { DeckActionsSheet, type DeckActionsData, type DeckActionsResult } from './deck-actions-sheet';
import type { PlayZone } from '../../shared/domain/test-hand';

describe('DeckActionsSheet', () => {
  it('fails closed on missing canDelete and exposes valid menu/menuitem ARIA roles (WND-059, WND-076)', () => {
    const ref = new AcOverlayRef<DeckActionsResult, DeckActionsData>({});
    TestBed.configureTestingModule({
      providers: [{ provide: AcOverlayRef, useValue: ref }],
    });
    const fixture = TestBed.createComponent(DeckActionsSheet);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const menu = el.querySelector('[role="menu"]');
    const items = Array.from(el.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    expect(menu).not.toBeNull();
    expect(items.length).toBe(2);
    expect(el.querySelector('button.danger')).toBeNull();
  });

  it('renders delete button only when canDelete is explicitly true and supports arrow/Home/End navigation (WND-059, WND-076)', () => {
    const ref = new AcOverlayRef<DeckActionsResult, DeckActionsData>({ canDelete: true, archived: false });
    TestBed.configureTestingModule({
      providers: [{ provide: AcOverlayRef, useValue: ref }],
    });
    const fixture = TestBed.createComponent(DeckActionsSheet);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const menu = el.querySelector<HTMLElement>('[role="menu"]')!;
    const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    expect(el.querySelector('button.danger')).not.toBeNull();
    expect(el.textContent).toContain('Archiver');
    expect(items.length).toBe(4);

    items[0].focus();
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(items[1]);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(document.activeElement).toBe(items[3]);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(items[0]);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(document.activeElement).toBe(items[3]);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(document.activeElement).toBe(items[0]);
  });

  it('PlayActionsSheet exposes menu/menuitem roles with keyboard navigation (WND-059)', () => {
    const ref = new AcOverlayRef<PlayAction, { zone: PlayZone }>({ zone: 'hand' });
    TestBed.configureTestingModule({
      providers: [{ provide: AcOverlayRef, useValue: ref }],
    });
    const fixture = TestBed.createComponent(PlayActionsSheet);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const menu = el.querySelector<HTMLElement>('[role="menu"]')!;
    const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    expect(items.length).toBe(4);
    expect(items[0].textContent).toContain('Jouer sur le plateau');
    items[0].focus();
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(document.activeElement).toBe(items[3]);
  });
});
