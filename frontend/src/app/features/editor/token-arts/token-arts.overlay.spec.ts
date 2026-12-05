import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { DeckStore } from '../../shared/domain/deck-store';
import { OwnershipApiService, type AltArtChoice } from '../../shared/domain/ownership-api.service';
import { AcOverlayRef } from '../../../ui/overlay';
import { TokenArtsOverlay } from './token-arts.overlay';

const tokenA: AltArtChoice & { name: string } = {
  name: 'Recrue',
  family: { familyId: 1, faction: 'OR', rarity: 'C' },
  options: {
    options: [
      { reference: 'TOK_A_1', ownedQuantity: 3 },
      { reference: 'TOK_A_2', ownedQuantity: 2 },
    ],
    slots: [{ slotIndex: 1, reference: 'TOK_A_1' }],
  },
};
const tokenB: AltArtChoice & { name: string } = {
  name: 'Robot',
  family: { familyId: 2, faction: 'AX', rarity: 'C' },
  options: {
    options: [
      { reference: 'TOK_B_1', ownedQuantity: 3 },
      { reference: 'TOK_B_2', ownedQuantity: 2 },
    ],
    slots: [{ slotIndex: 1, reference: 'TOK_B_1' }],
  },
};

describe('TokenArtsOverlay', () => {
  it('rolls back only the failed token key during concurrent global saves and guards setTokenPrint by deckId (WND-028)', () => {
    const putA$ = new Subject<void>();
    const putB$ = new Subject<void>();
    const deckId = signal<string | null>('deck-1');
    const setTokenPrint = vi.fn();

    TestBed.configureTestingModule({
      providers: [
        { provide: AcOverlayRef, useValue: new AcOverlayRef(undefined) },
        {
          provide: OwnershipApiService,
          useValue: {
            tokenAltArts: () => of([tokenA, tokenB]),
            setAltArtPreference: (family: AltArtChoice['family']) => (family.familyId === 1 ? putA$.asObservable() : putB$.asObservable()),
          },
        },
        {
          provide: DeckStore,
          useValue: {
            deckId,
            editable: signal(false), // starts directly in 'global' scope
            tokenPrintOf: () => 'TOK_B_1',
            setTokenPrint,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(TokenArtsOverlay);
    fixture.detectChanges();

    const groups = (fixture.nativeElement as HTMLElement).querySelectorAll('[role="radiogroup"]');
    const radiosA = groups[0].querySelectorAll<HTMLButtonElement>('button[role="radio"]');
    const radiosB = groups[1].querySelectorAll<HTMLButtonElement>('button[role="radio"]');

    // Roving tabindex: first (checked) radio has tabindex=0, second has tabindex=-1 (WND-059).
    expect(radiosA[0].getAttribute('tabindex')).toBe('0');
    expect(radiosA[1].getAttribute('tabindex')).toBe('-1');

    // Start concurrent saves for Token A and Token B.
    radiosA[1].click();
    radiosB[1].click();
    fixture.detectChanges();

    // Switch deck before Token B finishes: Token B's deck override clear must be skipped!
    deckId.set('deck-2');
    putB$.next();
    putB$.complete();
    expect(setTokenPrint).not.toHaveBeenCalled();

    // Token A fails with 409: only Token A rolls back; Token B stays on TOK_B_2!
    putA$.error(new HttpErrorResponse({ status: 409 }));
    fixture.detectChanges();

    const afterGroups = (fixture.nativeElement as HTMLElement).querySelectorAll('[role="radiogroup"]');
    expect(afterGroups[0].querySelectorAll('button[role="radio"]')[0].getAttribute('aria-checked')).toBe('true');
    expect(afterGroups[1].querySelectorAll('button[role="radio"]')[1].getAttribute('aria-checked')).toBe('true');
  });

  it('shows loadError alert instead of empty message when tokenAltArts fails (WND-059)', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: AcOverlayRef, useValue: new AcOverlayRef(undefined) },
        { provide: OwnershipApiService, useValue: { tokenAltArts: () => throwError(() => new Error('down')) } },
        { provide: DeckStore, useValue: { deckId: signal('deck-1'), editable: signal(true), tokenPrintOf: () => null, setTokenPrint: vi.fn() } },
      ],
    });
    const fixture = TestBed.createComponent(TokenArtsOverlay);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Impossible de charger');
    expect(el.textContent).not.toContain('Aucun jeton');
  });

  it('supports arrow-key selection across enabled radio buttons (WND-059)', () => {
    const setTokenPrint = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: AcOverlayRef, useValue: new AcOverlayRef(undefined) },
        { provide: OwnershipApiService, useValue: { tokenAltArts: () => of([tokenA]) } },
        { provide: DeckStore, useValue: { deckId: signal('deck-1'), editable: signal(true), tokenPrintOf: () => null, setTokenPrint } },
      ],
    });
    const fixture = TestBed.createComponent(TokenArtsOverlay);
    fixture.detectChanges();

    const radios = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button[role="radio"]');
    radios[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }));
    expect(setTokenPrint).toHaveBeenCalledWith(['TOK_A_1', 'TOK_A_2'], 'TOK_A_2');
  });
});
