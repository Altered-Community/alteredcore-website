import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../../core/auth/auth.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { AcOverlayRef, AcOverlayService } from '../../../ui/overlay';
import type { Card } from '../domain/models';
import { OwnershipApiService, type AltArtChoice } from '../domain/ownership-api.service';
import { CardZoomOverlay, type CardZoomData } from './card-zoom.overlay';

const SAMPLE_CARD: Card = {
  reference: 'ALT_CORE_B_AX_01_C',
  name: { fr: 'Automate', en: 'Automaton' },
  faction: { code: 'AX', name: 'Axiom' },
  cardType: { reference: 'CHARACTER' },
};

const SAMPLE_UNIQUE: Card = {
  reference: 'ALT_CORE_B_AX_10_U_42',
  name: { fr: 'Automate Unique', en: 'Unique Automaton' },
  faction: { code: 'AX', name: 'Axiom' },
  rarity: { reference: 'UNIQUE' },
  cardType: { reference: 'CHARACTER' },
};

const MULTI_CHOICE: AltArtChoice = {
  family: { familyId: 7, faction: 'AX', rarity: 'C' },
  options: {
    options: [
      { reference: 'ALT_CORE_B_AX_01_C', ownedQuantity: null },
      { reference: 'ALT_COREKS_B_AX_01_C', ownedQuantity: 2 },
      { reference: 'ALT_PROMO_B_AX_01_C', ownedQuantity: 0 },
    ],
    slots: [
      { slotIndex: 1, reference: 'ALT_CORE_B_AX_01_C', isExplicitChoice: false },
      { slotIndex: 2, reference: 'ALT_CORE_B_AX_01_C', isExplicitChoice: false },
      { slotIndex: 3, reference: 'ALT_CORE_B_AX_01_C', isExplicitChoice: false },
    ],
  },
};

describe('CardZoomOverlay', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  function setup(opts: {
    data: CardZoomData;
    loggedIn?: boolean;
    ownershipActive?: boolean;
    altArtChoices?: ReturnType<typeof vi.fn>;
    setAltArtPreference?: ReturnType<typeof vi.fn>;
  }) {
    const ref = new AcOverlayRef<void, CardZoomData>(opts.data);
    const altArtChoices = opts.altArtChoices ?? vi.fn(() => of({}));
    const setAltArtPreference = opts.setAltArtPreference ?? vi.fn(() => of(undefined));

    TestBed.configureTestingModule({
      imports: [CardZoomOverlay],
      providers: [
        provideRouter([]),
        { provide: AcOverlayRef, useValue: ref },
        { provide: AcOverlayService, useValue: { open: vi.fn() } },
        { provide: AuthService, useValue: { isLoggedIn: signal(opts.loggedIn ?? false).asReadonly() } },
        {
          provide: FeatureAccess,
          useValue: {
            isPageVisible: () => true,
            canUse: (id: string) => id === 'ownership' && (opts.ownershipActive ?? false),
          },
        },
        {
          provide: OwnershipApiService,
          useValue: {
            baseUrl: '/api/v1/services/ownership',
            altArtChoices,
            setAltArtPreference,
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(CardZoomOverlay);
    fixture.detectChanges();
    return { fixture, altArtChoices, setAltArtPreference };
  }

  it('applies 3D pointer tilt CSS variables and renders holo layers only on Unique cards', () => {
    const { fixture } = setup({ data: { card: SAMPLE_UNIQUE } });
    const el = fixture.nativeElement as HTMLElement;
    const cardEl = el.querySelector('.own-tilt-card') as HTMLElement;
    expect(cardEl.classList.contains('own-tilt-holo')).toBe(true);
    expect(el.querySelector('.own-tilt-shine')).not.toBeNull();
    expect(el.querySelector('.own-tilt-glare')).not.toBeNull();

    vi.spyOn(cardEl, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 200,
      height: 280,
      right: 200,
      bottom: 280,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    cardEl.dispatchEvent(new MouseEvent('pointermove', { clientX: 200, clientY: 0 }));
    fixture.detectChanges();
    expect(cardEl.style.getPropertyValue('--own-tilt-opacity')).toBe('1');
    expect(cardEl.style.getPropertyValue('--own-tilt-px')).toBe('100%');
    expect(cardEl.style.getPropertyValue('--own-tilt-py')).toBe('0%');

    cardEl.dispatchEvent(new MouseEvent('pointerleave'));
    fixture.detectChanges();
    expect(cardEl.style.getPropertyValue('--own-tilt-opacity')).toBe('0');

    TestBed.resetTestingModule();
    const { fixture: commonFixture } = setup({ data: { card: SAMPLE_CARD } });
    const commonEl = commonFixture.nativeElement as HTMLElement;
    expect(commonEl.querySelector('.own-tilt-card')?.classList.contains('own-tilt-holo')).toBe(false);
    expect(commonEl.querySelector('.own-tilt-shine')).toBeNull();
  });

  it('does not fetch ownership alt arts when signed out', () => {
    const { altArtChoices } = setup({
      data: { card: SAMPLE_CARD },
      loggedIn: false,
      ownershipActive: true,
    });
    expect(altArtChoices).not.toHaveBeenCalled();
  });

  it('renders ownership alt-art strip when signed in, saves preference, and rolls back on failure', async () => {
    const altArtChoices = vi.fn(() => of({ [SAMPLE_CARD.reference]: MULTI_CHOICE }));
    const setAltArtPreference = vi
      .fn()
      .mockReturnValueOnce(of(undefined))
      .mockReturnValueOnce(throwError(() => new Error('409 conflict')));

    const { fixture } = setup({
      data: { card: SAMPLE_CARD },
      loggedIn: true,
      ownershipActive: true,
      altArtChoices,
      setAltArtPreference,
    });
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const items = Array.from(el.querySelectorAll('.alt-arts__item'));
    expect(items.length).toBe(3);
    expect(items[2].classList.contains('alt-arts__item--unowned')).toBe(true);

    // Click slot 1 on second illustration (ownedQuantity = 2) -> succeeds
    const secondKeys = Array.from(items[1].querySelectorAll('.ac-key')) as HTMLButtonElement[];
    secondKeys[0].click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(setAltArtPreference).toHaveBeenCalledWith(MULTI_CHOICE.family, [
      'ALT_COREKS_B_AX_01_C',
      'ALT_CORE_B_AX_01_C',
      'ALT_CORE_B_AX_01_C',
    ]);
    expect(secondKeys[0].getAttribute('aria-pressed')).toBe('true');

    // Click slot 2 on second illustration -> fails with 409, rolls back to confirmed slot state
    secondKeys[1].click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(secondKeys[0].getAttribute('aria-pressed')).toBe('true');
    expect(secondKeys[1].getAttribute('aria-pressed')).toBe('false');
    expect(el.querySelector('.alt-arts__error')?.textContent).toBeTruthy();
  });
});
