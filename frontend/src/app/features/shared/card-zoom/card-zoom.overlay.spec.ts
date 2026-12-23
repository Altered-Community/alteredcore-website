import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthSession } from '../../../core/host/auth-session';
import { DEFAULT_HOST_CONFIG, setHostConfig } from '../../../core/host/host-config';
import { HostService } from '../../../core/host/host.service';
import { AcOverlayRef, AcOverlayService } from '../../../ui/overlay';
import { ALT_ART_PICKER_OPENER } from '../domain/alt-art-picker.token';
import type { Card } from '../domain/models';
import { OwnershipApiService, type AltArtChoice } from '../domain/ownership-api.service';
import { CardZoomOverlay, type CardZoomData, openCardZoom } from './card-zoom.overlay';

@Component({ selector: 'ac-dummy-card-page', template: '<p>card</p>' })
class DummyCardPage {}

const SAMPLE_CARD: Card = {
  reference: 'ALT_CORE_B_AX_01_C',
  name: { fr: 'Automate', en: 'Automaton' },
  faction: { code: 'AX', name: 'Axiom' },
  cardType: { reference: 'CHARACTER' },
};

const SAMPLE_CARD_B: Card = {
  reference: 'ALT_CORE_B_AX_02_C',
  name: { fr: 'Automate Deux', en: 'Automaton Two' },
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
  const fixtures: ComponentFixture<unknown>[] = [];

  function track<T>(fixture: ComponentFixture<T>): ComponentFixture<T> {
    fixtures.push(fixture);
    return fixture;
  }

  function destroyFixtures(): void {
    while (fixtures.length) {
      fixtures.pop()?.destroy();
    }
  }

  afterEach(() => {
    destroyFixtures();
    vi.restoreAllMocks();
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
        { provide: AuthSession, useValue: { isLoggedIn: signal(opts.loggedIn ?? false).asReadonly() } },
        {
          provide: HostService,
          useValue: Object.assign(new HostService(), { ownershipEnabled: signal(opts.ownershipActive ?? false) }),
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

    const fixture = track(TestBed.createComponent(CardZoomOverlay));
    fixture.detectChanges();
    return { fixture, ref, altArtChoices, setAltArtPreference };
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

    destroyFixtures();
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

  it('navigates to /pages/card and closes the overlay when clicking View detail', async () => {
    TestBed.configureTestingModule({
      imports: [CardZoomOverlay],
      providers: [
        provideRouter([{ path: 'pages/card', component: DummyCardPage }]),
        { provide: AuthSession, useValue: { isLoggedIn: signal(false).asReadonly() } },
      ],
    });

    const router = TestBed.inject(Router);
    const overlay = TestBed.inject(AcOverlayService);
    await router.navigateByUrl('/');

    const goSpy = vi.spyOn(history, 'go').mockImplementation(() => undefined);
    openCardZoom(overlay, { card: SAMPLE_CARD });
    TestBed.tick();

    expect(overlay.openCount).toBe(1);
    const detailLink = document.querySelector('app-card-zoom a.detail') as HTMLAnchorElement;
    expect(detailLink).toBeTruthy();

    detailLink.click();
    await new Promise((r) => setTimeout(r, 0));
    TestBed.tick();

    expect(goSpy).not.toHaveBeenCalled();
    expect(overlay.openCount).toBe(0);
    expect(router.url).toMatch(/^\/pages\/card\?ref=ALT_CORE_B_AX_01_C&card_lang=/);
  });

  it('links to the card page of the site in a new tab where the page has no such route', () => {
    setHostConfig({ ...DEFAULT_HOST_CONFIG, baseUrl: 'https://site.test', features: { ...DEFAULT_HOST_CONFIG.features, cardPage: 'link' } });
    try {
      const { fixture } = setup({ data: { card: SAMPLE_CARD } });
      const link = (fixture.nativeElement as HTMLElement).querySelector<HTMLAnchorElement>('a.detail');
      expect(link?.href).toBe('https://site.test/pages/card?ref=ALT_CORE_B_AX_01_C&card_lang=fr');
      expect(link?.target).toBe('_blank');
    } finally {
      setHostConfig(DEFAULT_HOST_CONFIG);
    }
  });

  it('computes fresh sibling controls on returning to initial card and syncs dialog title', () => {
    let countA = 1;
    const controls = (card: Card) => ({
      quantity: {
        value: card.reference === SAMPLE_CARD.reference ? countA : 0,
        max: 3,
        change: (n: number) => {
          if (card.reference === SAMPLE_CARD.reference) countA = n;
        },
      },
    });
    const { fixture, ref } = setup({
      data: {
        card: SAMPLE_CARD,
        ...controls(SAMPLE_CARD),
        siblings: { cards: [SAMPLE_CARD, SAMPLE_UNIQUE], controls },
      },
    });
    const el = fixture.nativeElement as HTMLElement;
    expect(ref.title()).toBe('Automate');

    countA = 2;
    const arrows = Array.from(el.querySelectorAll('button.arrow')) as HTMLButtonElement[];
    arrows[1].click(); // -> SAMPLE_UNIQUE
    fixture.detectChanges();
    expect(ref.title()).toBe('Automate Unique');

    arrows[0].click(); // <- back to SAMPLE_CARD
    fixture.detectChanges();
    expect(ref.title()).toBe('Automate');
    expect((fixture.componentInstance as unknown as { quantity: () => number }).quantity()).toBe(2);
  });

  it('does not clear card B altArtSaving lock when card A in-flight save settles after navigation', async () => {
    const choiceB: AltArtChoice = {
      family: { familyId: 8, faction: 'AX', rarity: 'C' },
      options: {
        options: [
          { reference: SAMPLE_CARD_B.reference, ownedQuantity: null },
          { reference: 'ALT_COREKS_B_AX_02_C', ownedQuantity: 2 },
        ],
        slots: [
          { slotIndex: 1, reference: SAMPLE_CARD_B.reference, isExplicitChoice: false },
          { slotIndex: 2, reference: SAMPLE_CARD_B.reference, isExplicitChoice: false },
        ],
      },
    };
    const saveA = new Subject<void>();
    const saveB = new Subject<void>();
    const altArtChoices = vi.fn((refs: string[]) =>
      of(refs[0] === SAMPLE_CARD.reference ? { [SAMPLE_CARD.reference]: MULTI_CHOICE } : { [SAMPLE_CARD_B.reference]: choiceB }),
    );
    const setAltArtPreference = vi.fn().mockReturnValueOnce(saveA).mockReturnValueOnce(saveB).mockReturnValue(of(undefined));

    const { fixture } = setup({
      data: { card: SAMPLE_CARD, siblings: { cards: [SAMPLE_CARD, SAMPLE_CARD_B] } },
      loggedIn: true,
      ownershipActive: true,
      altArtChoices,
      setAltArtPreference,
    });
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    // Start save on card A (stays in flight).
    (el.querySelectorAll('.alt-arts__item')[1].querySelectorAll('.ac-key')[0] as HTMLButtonElement).click();
    expect(setAltArtPreference).toHaveBeenCalledTimes(1);

    // Navigate to card B and start save on card B.
    (el.querySelectorAll('button.arrow')[1] as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const bKeys = Array.from(el.querySelectorAll('.alt-arts__item')[1].querySelectorAll('.ac-key')) as HTMLButtonElement[];
    bKeys[0].click();
    expect(setAltArtPreference).toHaveBeenCalledTimes(2);

    // Card A's stale request finishes: must NOT clear card B's in-flight lock.
    saveA.next();
    saveA.complete();
    await Promise.resolve();
    await Promise.resolve();

    // Clicking slot 2 on card B while saveB is still running must queue instead of launching a 3rd concurrent PUT.
    bKeys[1].click();
    expect(setAltArtPreference).toHaveBeenCalledTimes(2);

    saveB.next();
    saveB.complete();
    for (let i = 0; i < 4; i++) await Promise.resolve();
    await fixture.whenStable();
    expect(setAltArtPreference).toHaveBeenCalledTimes(3);
  });

  it('ignores deviceorientation events so cards stay flat without touching the screen', () => {
    const { fixture } = setup({ data: { card: SAMPLE_CARD } });
    const cardEl = (fixture.nativeElement as HTMLElement).querySelector('.own-tilt-card') as HTMLElement;

    const ev = new Event('deviceorientation') as DeviceOrientationEvent;
    Object.defineProperties(ev, { beta: { value: 60 }, gamma: { value: 12 } });
    window.dispatchEvent(ev);
    fixture.detectChanges();

    expect(cardEl.style.getPropertyValue('--own-tilt-x')).toBe('0deg');
    expect(cardEl.style.getPropertyValue('--own-tilt-y')).toBe('0deg');
    expect(cardEl.style.getPropertyValue('--own-tilt-opacity')).toBe('0');
  });

  it('ignores idle touch pointermove, tilts during active touch drag, and resets on pointerup/pointercancel', () => {
    const { fixture } = setup({ data: { card: SAMPLE_CARD } });
    const cardEl = (fixture.nativeElement as HTMLElement).querySelector('.own-tilt-card') as HTMLElement;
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

    const mkPointer = (type: string, init: Record<string, unknown>) => {
      const ev = new MouseEvent(type, { clientX: 200, clientY: 0, buttons: (init['buttons'] as number) ?? 0 });
      Object.defineProperty(ev, 'pointerType', { value: init['pointerType'] });
      return ev;
    };

    cardEl.dispatchEvent(mkPointer('pointermove', { pointerType: 'touch', buttons: 0 }));
    expect(cardEl.style.getPropertyValue('--own-tilt-opacity')).toBe('0');

    cardEl.dispatchEvent(mkPointer('pointermove', { pointerType: 'touch', buttons: 1 }));
    expect(cardEl.style.getPropertyValue('--own-tilt-opacity')).toBe('1');
    expect(cardEl.style.getPropertyValue('--own-tilt-px')).toBe('100%');

    cardEl.dispatchEvent(mkPointer('pointerup', { pointerType: 'touch', buttons: 0 }));
    expect(cardEl.style.getPropertyValue('--own-tilt-x')).toBe('0deg');
    expect(cardEl.style.getPropertyValue('--own-tilt-y')).toBe('0deg');
    expect(cardEl.style.getPropertyValue('--own-tilt-opacity')).toBe('0');

    cardEl.dispatchEvent(mkPointer('pointermove', { pointerType: 'touch', buttons: 1 }));
    expect(cardEl.style.getPropertyValue('--own-tilt-opacity')).toBe('1');

    cardEl.dispatchEvent(mkPointer('pointercancel', { pointerType: 'touch', buttons: 0 }));
    expect(cardEl.style.getPropertyValue('--own-tilt-opacity')).toBe('0');
  });

  it('widens openCardZoom() for arrows only when data.card is inside siblings.cards', () => {
    const open = vi.fn();
    const fakeOverlay = { open } as unknown as AcOverlayService;
    const other: Card = { reference: 'ALT_CORE_B_BR_01_C', name: 'Other' };

    openCardZoom(fakeOverlay, { card: SAMPLE_CARD, siblings: { cards: [SAMPLE_UNIQUE, other] } });
    expect(open).toHaveBeenLastCalledWith(CardZoomOverlay, expect.objectContaining({ width: 360 + 2 * 24 }));

    openCardZoom(fakeOverlay, { card: SAMPLE_CARD, siblings: { cards: [SAMPLE_CARD, SAMPLE_UNIQUE] } });
    expect(open).toHaveBeenLastCalledWith(CardZoomOverlay, expect.objectContaining({ width: 360 + 2 * 56 }));
  });

  it('delegates chooseIllustrations() through ALT_ART_PICKER_OPENER after closing zoom (WNC-059)', () => {
    const opener = vi.fn();
    const overlayStub = { open: vi.fn() } as unknown as AcOverlayService;
    const illustrations = {
      choice: () => MULTI_CHOICE,
      prints: () => [SAMPLE_CARD.reference],
      cards: () => [SAMPLE_CARD.reference],
      copies: () => [SAMPLE_CARD.reference],
      pinned: () => false,
      setCards: () => of(undefined),
      reset: () => undefined,
    };
    const ref = new AcOverlayRef<void, CardZoomData>({ card: SAMPLE_CARD, illustrations });
    const closeSpy = vi.spyOn(ref, 'close');
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AcOverlayRef, useValue: ref },
        { provide: AcOverlayService, useValue: overlayStub },
        { provide: ALT_ART_PICKER_OPENER, useValue: opener },
      ],
    });
    const fixture = track(TestBed.createComponent(CardZoomOverlay));
    fixture.detectChanges();
    (fixture.componentInstance as unknown as { chooseIllustrations(): void }).chooseIllustrations();
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(opener).toHaveBeenCalledWith(overlayStub, 'Automate', illustrations);
  });

  it('does not reload altArtChoices when only the reactive sibling quantity changes (NSC-001)', async () => {
    const qty = signal(1);
    const controls = () => ({
      quantity: { value: qty(), max: 3, change: (n: number) => qty.set(n) },
    });
    const altArtChoices = vi.fn(() => of({ [SAMPLE_CARD.reference]: MULTI_CHOICE }));
    const { fixture } = setup({
      data: {
        card: SAMPLE_CARD,
        ...controls(),
        siblings: { cards: [SAMPLE_CARD, SAMPLE_UNIQUE], controls },
      },
      loggedIn: true,
      ownershipActive: true,
      altArtChoices,
    });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(altArtChoices).toHaveBeenCalledTimes(1);

    qty.set(2);
    fixture.detectChanges();
    qty.set(3);
    fixture.detectChanges();
    expect(altArtChoices).toHaveBeenCalledTimes(1);
  });

  it('flushes queued altArtPending choice even after navigating to another card (NSC-008)', async () => {
    const firstPut = new Subject<void>();
    const altArtChoices = vi.fn((refs: string[]) =>
      of(refs[0] === SAMPLE_CARD.reference ? { [SAMPLE_CARD.reference]: MULTI_CHOICE } : {}),
    );
    const setAltArtPreference = vi.fn().mockReturnValueOnce(firstPut).mockReturnValue(of(undefined));

    const { fixture } = setup({
      data: { card: SAMPLE_CARD, siblings: { cards: [SAMPLE_CARD, SAMPLE_UNIQUE] } },
      loggedIn: true,
      ownershipActive: true,
      altArtChoices,
      setAltArtPreference,
    });
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const keys = Array.from(el.querySelectorAll('.alt-arts__item')[1].querySelectorAll('.ac-key')) as HTMLButtonElement[];
    expect(keys).toHaveLength(3);

    // Click slot 1 (in flight), then queue slot 2, then navigate away before slot 1 completes.
    keys[0].click();
    keys[1].click();
    (el.querySelectorAll('button.arrow')[1] as HTMLButtonElement).click();
    fixture.detectChanges();

    firstPut.next();
    firstPut.complete();
    for (let i = 0; i < 4; i++) await Promise.resolve();
    await fixture.whenStable();
    expect(setAltArtPreference).toHaveBeenCalledTimes(2);
    expect(setAltArtPreference).toHaveBeenLastCalledWith(MULTI_CHOICE.family, [
      'ALT_COREKS_B_AX_01_C',
      'ALT_COREKS_B_AX_01_C',
      'ALT_CORE_B_AX_01_C',
    ]);
  });

  it('renders a single Choose/Selected key and sends 1 slot for 1-slot cards (Hero/Token)', async () => {
    const heroCard: Card = {
      reference: 'ALT_WCS25_P_BR_02_C',
      name: { fr: 'Atsadi & Surge', en: 'Atsadi & Surge' },
      faction: { code: 'BR', name: 'Bravos' },
      cardType: { reference: 'HERO' },
    };
    const heroChoice: AltArtChoice = {
      family: { familyId: 133, faction: 'BR', rarity: 'C' },
      options: {
        options: [
          { reference: 'ALT_BISE_B_BR_02_C', ownedQuantity: null },
          { reference: 'ALT_CORE_P_BR_02_C', ownedQuantity: 0 },
          { reference: 'ALT_WCS25_P_BR_02_C', ownedQuantity: 3 },
        ],
        slots: [{ slotIndex: 1, reference: 'ALT_BISE_B_BR_02_C', isExplicitChoice: false }],
      },
    };
    const altArtChoices = vi.fn(() => of({ [heroCard.reference]: heroChoice }));
    const setAltArtPreference = vi.fn(() => of(undefined));

    const { fixture } = setup({
      data: { card: heroCard },
      loggedIn: true,
      ownershipActive: true,
      altArtChoices,
      setAltArtPreference,
    });
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('#card-zoom-alt-arts-title')?.textContent?.trim()).toBe('Illustration par défaut');

    const items = Array.from(el.querySelectorAll('.alt-arts__item'));
    expect(items).toHaveLength(3);
    const keyGroups = items.map((item) => item.querySelector<HTMLElement>('.alt-arts__keys')!);
    expect(keyGroups.map((g) => g.style.getPropertyValue('--ac-keys-count'))).toEqual(['1', '1', '1']);

    const buttons = items.map((item) => Array.from(item.querySelectorAll<HTMLButtonElement>('.ac-key')));
    expect(buttons.map((b) => b.length)).toEqual([1, 1, 1]);
    expect(buttons[0][0].textContent?.trim()).toBe('Choisie');
    expect(buttons[0][0].getAttribute('aria-pressed')).toBe('true');
    expect(buttons[1][0].textContent?.trim()).toBe('Choisir');
    expect(buttons[1][0].disabled).toBe(true);
    expect(buttons[2][0].textContent?.trim()).toBe('Choisir');
    expect(buttons[2][0].disabled).toBe(false);

    buttons[2][0].click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(setAltArtPreference).toHaveBeenCalledWith(heroChoice.family, ['ALT_WCS25_P_BR_02_C']);
    expect(buttons[2][0].getAttribute('aria-pressed')).toBe('true');
    expect(buttons[2][0].textContent?.trim()).toBe('Choisie');
    expect(buttons[0][0].getAttribute('aria-pressed')).toBe('false');
    expect(buttons[0][0].textContent?.trim()).toBe('Choisir');
  });

  it('skips ownershipApi.altArtChoices for Foiler cards', () => {
    const foiler: Card = {
      reference: 'ALT_CORE_B_NE_01_FOILER',
      name: 'Foiler',
      cardType: { reference: 'FOILER' },
    };
    const { altArtChoices } = setup({
      data: { card: foiler },
      loggedIn: true,
      ownershipActive: true,
    });
    expect(altArtChoices).not.toHaveBeenCalled();
  });

  it('skips ownershipApi.altArtChoices for Unique cards and renders an explicit Copy image button (V-L7, V-M19)', () => {
    const { fixture, altArtChoices } = setup({
      data: { card: SAMPLE_UNIQUE },
      loggedIn: true,
      ownershipActive: true,
    });
    expect(altArtChoices).not.toHaveBeenCalled();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('button.copy-image')).not.toBeNull();

    destroyFixtures();
    TestBed.resetTestingModule();
    const common = setup({ data: { card: SAMPLE_CARD }, loggedIn: false });
    expect((common.fixture.nativeElement as HTMLElement).querySelector('button.copy-image')).toBeNull();
  });

  it('shows alt-art scroll controls and edge fades only on horizontal overflow, converts vertical wheel, and preserves scroll on selection', async () => {
    const altArtChoices = vi.fn(() => of({ [SAMPLE_CARD.reference]: MULTI_CHOICE }));
    const setAltArtPreference = vi.fn(() => of(undefined));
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
    const list = el.querySelector('.alt-arts__list') as HTMLUListElement;
    expect(list).not.toBeNull();
    // Default jsdom dimensions (0/0) -> no overflow controls or fades.
    expect(el.querySelector('.alt-arts__nav')).toBeNull();
    expect(list.classList.contains('alt-arts__list--fade-left')).toBe(false);
    expect(list.classList.contains('alt-arts__list--fade-right')).toBe(false);

    // Simulate horizontal overflow (clientWidth 300, scrollWidth 480).
    let scrollLeft = 0;
    Object.defineProperty(list, 'clientWidth', { configurable: true, get: () => 300 });
    Object.defineProperty(list, 'scrollWidth', { configurable: true, get: () => 480 });
    Object.defineProperty(list, 'scrollLeft', {
      configurable: true,
      get: () => scrollLeft,
      set: (v: number) => {
        scrollLeft = Math.max(0, Math.min(180, v));
      },
    });
    const scrollBySpy = vi.fn(({ left }: ScrollToOptions) => {
      scrollLeft = Math.max(0, Math.min(180, scrollLeft + (left ?? 0)));
    });
    list.scrollBy = scrollBySpy as unknown as typeof list.scrollBy;

    list.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();

    const navBtns = Array.from(el.querySelectorAll('.alt-arts__nav-btn')) as HTMLButtonElement[];
    expect(navBtns).toHaveLength(2);
    expect(navBtns[0].disabled).toBe(true);
    expect(navBtns[1].disabled).toBe(false);
    expect(list.classList.contains('alt-arts__list--fade-left')).toBe(false);
    expect(list.classList.contains('alt-arts__list--fade-right')).toBe(true);

    // Vertical wheel translates to horizontal scroll.
    const wheel = new WheelEvent('wheel', { deltaY: 60, cancelable: true });
    list.dispatchEvent(wheel);
    fixture.detectChanges();
    expect(wheel.defaultPrevented).toBe(true);
    expect(scrollLeft).toBe(60);
    expect(navBtns[0].disabled).toBe(false);
    expect(navBtns[1].disabled).toBe(false);
    expect(list.classList.contains('alt-arts__list--fade-left')).toBe(true);
    expect(list.classList.contains('alt-arts__list--fade-right')).toBe(true);

    // Selecting an illustration key preserves the current horizontal scroll offset.
    const secondKeys = Array.from(el.querySelectorAll('.alt-arts__item')[1].querySelectorAll('.ac-key')) as HTMLButtonElement[];
    secondKeys[0].click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(scrollLeft).toBe(60);

    // Clicking next button calls scrollBy and updates boundaries at the far right.
    navBtns[1].click();
    list.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();
    expect(scrollBySpy).toHaveBeenCalledTimes(1);
    expect(scrollLeft).toBe(180);
    expect(navBtns[1].disabled).toBe(true);
    expect(list.classList.contains('alt-arts__list--fade-right')).toBe(false);
  });
});
