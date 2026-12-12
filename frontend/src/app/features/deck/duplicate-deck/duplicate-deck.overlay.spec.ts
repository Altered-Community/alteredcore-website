import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { AuthSession } from '../../../core/auth/auth.service';
import { DeckStore } from '../../shared/domain/deck-store';
import { AcOverlayRef } from '../../../ui/overlay';
import { DuplicateDeckOverlay, MAX_DECK_NAME_LENGTH, clampDuplicateName } from './duplicate-deck.overlay';

describe('DuplicateDeckOverlay', () => {
  it('clamps pre-filled duplicate names to 150 chars while keeping the suffix (WND-061)', () => {
    const base = 'A'.repeat(150);
    const clamped = clampDuplicateName(base, `${base} (copie)`);
    expect(clamped.length).toBe(MAX_DECK_NAME_LENGTH);
    expect(clamped.endsWith(' (copie)')).toBe(true);
    expect(clampDuplicateName('Short', 'Short (copie)')).toBe('Short (copie)');
  });

  it('guards dismiss and disables Cancel while duplicate() is in flight, clamping submitted names (WND-034, WND-061)', () => {
    const subject = new Subject<string>();
    const duplicate = vi.fn<(name: string) => ReturnType<typeof subject.asObservable>>(() => subject.asObservable());
    const closed: (string | undefined)[] = [];
    const ref = new AcOverlayRef<string>(undefined);
    ref.dialogRef = { close: (r) => closed.push(r as string | undefined) };

    const longName = 'B'.repeat(150);
    TestBed.configureTestingModule({
      providers: [
        { provide: AcOverlayRef, useValue: ref },
        { provide: AuthSession, useValue: { isLoggedIn: signal(true).asReadonly(), username: signal('alice').asReadonly(), login: vi.fn() } },
        {
          provide: DeckStore,
          useValue: {
            name: signal(longName),
            duplicateName: () => `${longName} (copie)`,
            duplicate,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(DuplicateDeckOverlay);
    fixture.detectChanges();

    expect(ref.dismiss()).toBe(true);
    closed.length = 0;

    fixture.componentInstance.submit();
    fixture.detectChanges();
    expect(duplicate).toHaveBeenCalledTimes(1);
    expect(duplicate.mock.calls[0][0].length).toBe(MAX_DECK_NAME_LENGTH);
    expect(ref.dismiss()).toBe(false);
    const cancelBtn = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.secondary-action')!;
    expect(cancelBtn.disabled).toBe(true);

    subject.next('new-deck-id');
    expect(closed).toEqual(['new-deck-id']);
  });
});
