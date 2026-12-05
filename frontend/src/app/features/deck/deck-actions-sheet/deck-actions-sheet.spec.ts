import { TestBed } from '@angular/core/testing';
import { AcOverlayRef } from '../../../ui/overlay';
import { DeckActionsSheet, type DeckActionsData, type DeckActionsResult } from './deck-actions-sheet';

describe('DeckActionsSheet', () => {
  it('fails closed on missing canDelete and omits broken menu/menuitem ARIA roles (WND-059, WND-076)', () => {
    const ref = new AcOverlayRef<DeckActionsResult, DeckActionsData>({});
    TestBed.configureTestingModule({
      providers: [{ provide: AcOverlayRef, useValue: ref }],
    });
    const fixture = TestBed.createComponent(DeckActionsSheet);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="menu"]')).toBeNull();
    expect(el.querySelector('[role="menuitem"]')).toBeNull();
    expect(el.querySelector('button.danger')).toBeNull();
  });

  it('renders delete button only when canDelete is explicitly true (WND-076)', () => {
    const ref = new AcOverlayRef<DeckActionsResult, DeckActionsData>({ canDelete: true, archived: false });
    TestBed.configureTestingModule({
      providers: [{ provide: AcOverlayRef, useValue: ref }],
    });
    const fixture = TestBed.createComponent(DeckActionsSheet);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('button.danger')).not.toBeNull();
    expect(el.textContent).toContain('Archiver');
  });
});
