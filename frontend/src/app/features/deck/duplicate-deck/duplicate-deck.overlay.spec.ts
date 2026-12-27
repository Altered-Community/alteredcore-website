import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { AuthSession } from '../../../core/host/auth-session';
import { DeckStore } from '../../shared/domain/deck-store';
import { clampDeckName } from '../../shared/domain/models';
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

  it('never cuts an emoji in half: the decks API refuses a lone surrogate', () => {
    const base = `${'A'.repeat(141)}😀😀😀😀`;
    expect(clampDuplicateName(base, `${base} (copie)`)).toBe(`${'A'.repeat(141)} (copie)`);
    expect(clampDeckName(`${'A'.repeat(149)}😀`)).toBe('A'.repeat(149));
    expect(clampDeckName(`${'A'.repeat(148)}😀`)).toBe(`${'A'.repeat(148)}😀`);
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

  function openFor(deck: Record<string, unknown>) {
    const ref = new AcOverlayRef<string, { deckId: string }>({ deckId: 'other' });
    TestBed.configureTestingModule({
      providers: [
        { provide: AcOverlayRef, useValue: ref },
        { provide: AuthSession, useValue: { isLoggedIn: signal(true).asReadonly(), username: signal('alice').asReadonly(), login: vi.fn() } },
        { provide: DeckStore, useValue: deck },
      ],
    });
    const fixture = TestBed.createComponent(DuplicateDeckOverlay);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, submit: () => el.querySelector<HTMLButtonElement>('.ac-overlay-footer button:last-child')! };
  }

  it('reads a deck of a list before it can be copied', () => {
    const opening = signal(true);
    const name = signal('');
    const load = vi.fn();
    const { fixture, el, submit } = openFor({ load, opening, name, deckId: signal('other'), loadError: signal(null), error: signal(null), duplicateName: () => `${name()} (copie)` });
    expect(load).toHaveBeenCalledWith('other');
    expect(submit().disabled).toBe(true);
    expect(el.textContent).toContain('Lecture du deck');

    name.set('Yzmir aggro');
    opening.set(false);
    fixture.detectChanges();
    expect(el.querySelector('input')!.value).toBe('Yzmir aggro (copie)');
    expect(submit().disabled).toBe(false);
  });

  it('says why a deck of a list cannot be read, with nothing to copy', () => {
    const { el, submit } = openFor({ load: vi.fn(), opening: signal(false), name: signal(''), deckId: signal('other'), loadError: signal('private'), error: signal('Ce deck est privé.'), duplicateName: () => '' });
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Ce deck est privé.');
    expect(submit().disabled).toBe(true);
  });
});
