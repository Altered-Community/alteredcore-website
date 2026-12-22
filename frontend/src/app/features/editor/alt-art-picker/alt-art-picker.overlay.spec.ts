import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import type { AltArtChoice } from '../../shared/domain/ownership-api.service';
import { AcOverlayRef, AcOverlayService } from '../../../ui/overlay';
import { AltArtPickerOverlay, openAltArtPicker, type AltArtPickerData } from './alt-art-picker.overlay';

const BASE = 'ALT_CORE_B_AX_04_C';
const ALT = 'ALT_CORE_A_AX_04_C';

function makeChoice(slotCount = 3): AltArtChoice {
  return {
    family: { familyId: 302, faction: 'AX', rarity: 'C' },
    options: {
      options: [
        { reference: BASE, ownedQuantity: null },
        { reference: ALT, ownedQuantity: 3 },
      ],
      slots: Array.from({ length: slotCount }, (_, i) => ({ slotIndex: i + 1, reference: BASE })),
    },
  };
}

describe('AltArtPickerOverlay', () => {
  it('shows accurate 0-copy subtitle in openAltArtPicker (WND-027)', () => {
    const open = vi.fn();
    const overlay = { open } as unknown as AcOverlayService;
    const data: AltArtPickerData = {
      choice: () => makeChoice(),
      prints: () => [],
      cards: () => [BASE, BASE, BASE],
      copies: () => [],
      pinned: () => false,
      setCards: () => new Subject<void>(),
      reset: vi.fn(),
    };
    openAltArtPicker(overlay, 'Kelon', data);
    expect((open.mock.calls[0][1] as { subtitle: string }).subtitle).toBe('Aucun exemplaire dans ce deck');
  });

  it('disables slots >= copies in deck scope, caps ranks to slots.length, guards saving(), surfaces HTTP 409 details, and links /pages/alt-arts (WND-027, WND-078)', () => {
    const save$ = new Subject<void>();
    const setCards = vi.fn(() => save$.asObservable());
    const reset = vi.fn();
    const choiceSig = signal(makeChoice(3));
    const data: AltArtPickerData = {
      choice: choiceSig,
      prints: () => [BASE], // only 1 copy in deck
      cards: () => [BASE, BASE, BASE],
      copies: () => [BASE],
      pinned: () => true,
      setCards,
      reset,
    };
    const ref = new AcOverlayRef<void, AltArtPickerData>(data);
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AcOverlayRef, useValue: ref }],
    });
    const fixture = TestBed.createComponent(AltArtPickerOverlay);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    // Link points to canonical /pages/alt-arts (WND-078).
    expect(el.querySelector<HTMLAnchorElement>('a.settings')!.getAttribute('href')).toBe('/pages/alt-arts');

    // Second illustration's 3 keys: rank 0 enabled, ranks 1 and 2 disabled because copies === 1.
    const altKeys = Array.from(el.querySelectorAll('li.print')[1].querySelectorAll<HTMLButtonElement>('button.ac-key'));
    expect(altKeys.map((b) => b.disabled)).toEqual([false, true, true]);

    // Click rank 0 -> saving() disables reset button and blocks resetToDefaults().
    altKeys[0].click();
    fixture.detectChanges();
    const resetBtn = el.querySelector<HTMLButtonElement>('.secondary-action')!;
    expect(resetBtn.disabled).toBe(true);
    (fixture.componentInstance as unknown as { resetToDefaults(): void }).resetToDefaults();
    expect(reset).not.toHaveBeenCalled();

    // Emit HTTP 409 shortfall conflict.
    save$.error(new HttpErrorResponse({ status: 409, error: [{ reference: ALT, requested: 2, owned: 1 }] }));
    fixture.detectChanges();
    const alert = el.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain(`${ALT} (2/1)`);

    // 1-slot family caps displayed keys to 1, sets --ac-keys-count: 1, and renders Choose/Selected labels (WND-027).
    choiceSig.set(makeChoice(1));
    fixture.detectChanges();
    const firstPrint = el.querySelectorAll('li.print')[0];
    const secondPrint = el.querySelectorAll('li.print')[1];
    expect(firstPrint.querySelector<HTMLElement>('.ac-keys')?.style.getPropertyValue('--ac-keys-count')).toBe('1');
    const cappedKeys = firstPrint.querySelectorAll('button.ac-key');
    expect(cappedKeys).toHaveLength(1);
    expect(cappedKeys[0].textContent?.trim()).toBe('Choisie');
    expect(secondPrint.querySelector('button.ac-key')?.textContent?.trim()).toBe('Choisir');
    expect(el.querySelector('#alt-art-picker-hint')?.textContent?.trim()).toBe('Choisissez l’illustration de cette carte');
    expect(el.querySelector('.summary')?.textContent?.trim()).toBe('Le deck utilise l’illustration choisie.');
  });

  it('shows a non-blocking shortfall notice when the deck currently uses an unowned illustration and clears it once fixed', () => {
    const unownedChoice: AltArtChoice = {
      family: { familyId: 521, faction: 'LY', rarity: 'R' },
      options: {
        options: [
          { reference: BASE, ownedQuantity: null },
          { reference: ALT, ownedQuantity: 0 },
        ],
        slots: [1, 2, 3].map((slotIndex) => ({ slotIndex, reference: BASE })),
      },
    };
    const prints = signal<readonly string[]>([BASE, ALT]);
    const data: AltArtPickerData = {
      choice: () => unownedChoice,
      prints,
      cards: () => [BASE, ALT, BASE],
      copies: () => prints(),
      pinned: () => true,
      setCards: () => new Subject<void>(),
      reset: vi.fn(),
    };
    const ref = new AcOverlayRef<void, AltArtPickerData>(data);
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AcOverlayRef, useValue: ref }],
    });
    const fixture = TestBed.createComponent(AltArtPickerOverlay);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.shortfall')?.textContent).toContain('Board Game Arena');

    prints.set([BASE, BASE]);
    fixture.detectChanges();
    expect(el.querySelector('.shortfall')).toBeNull();
  });
});
