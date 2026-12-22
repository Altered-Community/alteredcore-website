import { OverlayContainer } from '@angular/cdk/overlay';
import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { UNKNOWN_LEGALITY } from '../../shared/domain/deck-legality';
import { DeckStore } from '../../shared/domain/deck-store';
import type { Card, HydratedLine } from '../../shared/domain/models';
import { AcOverlayService } from '../../../ui/overlay';
import { EditorAltArts } from '../editor-alt-arts';
import { DeckPanel } from './deck-panel';

const UNIQUE: Card = {
  reference: 'ALT_CORE_B_AX_04_U_42',
  name: { fr: 'Élémentaire de Kélon' },
  cardType: { reference: 'CHARACTER' },
  rarity: { reference: 'UNIQUE' },
  mainCost: 2,
  recallCost: 2,
};

const COMMON: Card = {
  reference: 'ALT_CORE_B_AX_04_C',
  name: { fr: 'Élémentaire de Kélon' },
  cardType: { reference: 'CHARACTER' },
  rarity: { reference: 'COMMON' },
  mainCost: 2,
  recallCost: 2,
};

function dispatchPointer(el: Element, type: string, pointerType: string): void {
  const ev = new Event(type, { bubbles: false });
  Object.defineProperty(ev, 'pointerType', { value: pointerType });
  el.dispatchEvent(ev);
}

describe('DeckPanel', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function setup(initialLines: HydratedLine[] = [{ card: UNIQUE, quantity: 1 }]) {
    const lines = signal<HydratedLine[]>(initialLines);
    const open = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: AcOverlayService, useValue: { open } },
        {
          provide: DeckStore,
          useValue: {
            opening: signal(false),
            editable: signal(true),
            steppersShown: signal(true),
            legality: signal(UNKNOWN_LEGALITY),
            cardIssues: () => new Map(),
            lines,
            groups: computed(() => [{ id: 'characters', label: 'Personnages', count: lines().reduce((n, l) => n + l.quantity, 0), distinct: lines().length, lines: lines() }]),
            quantities: computed(() => new Map(lines().map((l) => [l.card.reference, l.quantity]))),
            maxFor: () => 3,
            setQuantity: vi.fn(),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(DeckPanel);
    fixture.detectChanges();
    const overlayEl = TestBed.inject(OverlayContainer).getContainerElement();
    return { fixture, lines, open, overlayEl, el: fixture.nativeElement as HTMLElement };
  }

  it('opens CardZoomOverlay when clicking a card row name and hides any active hover preview (FV-2)', () => {
    vi.useFakeTimers();
    const { fixture, open, overlayEl, el } = setup();
    const row = el.querySelector('ac-deck-row')!;
    dispatchPointer(row, 'pointerenter', 'mouse');
    vi.advanceTimersByTime(100);
    fixture.detectChanges();
    expect(overlayEl.querySelector('.hover-preview__face')).not.toBeNull();

    const nameBtn = el.querySelector<HTMLButtonElement>('ac-deck-row button.name-btn');
    expect(nameBtn).not.toBeNull();
    nameBtn!.click();
    fixture.detectChanges();
    expect(open).toHaveBeenCalledTimes(1);
    expect(overlayEl.querySelector('.hover-preview__face')).toBeNull();
  });

  it('shows a Unique preview after 100ms on mouse hover and switches immediately to a non-Unique card', () => {
    vi.useFakeTimers();
    const { fixture, overlayEl, el } = setup([
      { card: UNIQUE, quantity: 1 },
      { card: COMMON, quantity: 2 },
    ]);
    const rows = el.querySelectorAll('ac-deck-row');

    dispatchPointer(rows[0], 'pointerenter', 'mouse');
    vi.advanceTimersByTime(99);
    fixture.detectChanges();
    expect(overlayEl.querySelector('.hover-preview__face')).toBeNull();

    vi.advanceTimersByTime(1);
    fixture.detectChanges();
    expect(overlayEl.querySelector('.hover-preview__face ac-unique-card')).not.toBeNull();
    expect(overlayEl.querySelector('.hover-preview__face ac-card-art')).toBeNull();

    dispatchPointer(rows[0], 'pointerleave', 'mouse');
    dispatchPointer(rows[1], 'pointerenter', 'mouse');
    fixture.detectChanges();
    expect(overlayEl.querySelector('.hover-preview__face ac-card-art')).not.toBeNull();
    expect(overlayEl.querySelector('.hover-preview__face ac-unique-card')).toBeNull();
  });

  it('ignores touch pointer events', () => {
    vi.useFakeTimers();
    const { fixture, overlayEl, el } = setup();
    const row = el.querySelector('ac-deck-row')!;
    dispatchPointer(row, 'pointerenter', 'touch');
    vi.advanceTimersByTime(500);
    fixture.detectChanges();
    expect(overlayEl.querySelector('.hover-preview__face')).toBeNull();
  });

  it('hides the preview on scroll, leaving .rows, removing the hovered card, or destroy', () => {
    vi.useFakeTimers();
    const { fixture, lines, overlayEl, el } = setup();
    const rowsContainer = el.querySelector('.rows')!;
    const getRow = () => el.querySelector('ac-deck-row')!;

    // Scroll hides preview
    dispatchPointer(getRow(), 'pointerenter', 'mouse');
    vi.advanceTimersByTime(100);
    fixture.detectChanges();
    expect(overlayEl.querySelector('.hover-preview__face')).not.toBeNull();
    rowsContainer.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();
    expect(overlayEl.querySelector('.hover-preview__face')).toBeNull();

    // Pointer leave on .rows hides preview
    dispatchPointer(getRow(), 'pointerenter', 'mouse');
    vi.advanceTimersByTime(100);
    fixture.detectChanges();
    expect(overlayEl.querySelector('.hover-preview__face')).not.toBeNull();
    dispatchPointer(rowsContainer, 'pointerleave', 'mouse');
    fixture.detectChanges();
    expect(overlayEl.querySelector('.hover-preview__face')).toBeNull();

    // Removing the last copy of the hovered card hides preview
    dispatchPointer(getRow(), 'pointerenter', 'mouse');
    vi.advanceTimersByTime(100);
    fixture.detectChanges();
    expect(overlayEl.querySelector('.hover-preview__face')).not.toBeNull();
    lines.set([]);
    fixture.detectChanges();
    expect(overlayEl.querySelector('.hover-preview__face')).toBeNull();

    // Destroy disposes overlay
    lines.set([{ card: UNIQUE, quantity: 1 }]);
    fixture.detectChanges();
    dispatchPointer(getRow(), 'pointerenter', 'mouse');
    vi.advanceTimersByTime(100);
    fixture.detectChanges();
    expect(overlayEl.querySelector('.hover-preview__face')).not.toBeNull();
    fixture.destroy();
    expect(overlayEl.querySelector('.hover-preview__face')).toBeNull();
  });

  it('cancels pending 100ms preview when card is removed, keeps 60ms grace across rows, dismisses on Escape/blur, hydrates Unique live, and falls back for unprinted FAN', () => {
    vi.useFakeTimers();
    const { fixture, lines, overlayEl, el } = setup([
      { card: UNIQUE, quantity: 1 },
      { card: { ...COMMON, reference: 'FAN_NEW_B_AX_01_C', hasCommunityImages: false }, quantity: 1 },
    ]);
    const getRows = () => el.querySelectorAll('ac-deck-row');

    // Removing the card before 100ms timer fires cancels the preview.
    dispatchPointer(getRows()[0], 'pointerenter', 'mouse');
    vi.advanceTimersByTime(50);
    lines.set([{ card: { ...COMMON, reference: 'FAN_NEW_B_AX_01_C', hasCommunityImages: false }, quantity: 1 }]);
    fixture.detectChanges();
    vi.advanceTimersByTime(60);
    fixture.detectChanges();
    expect(overlayEl.querySelector('.hover-preview__face')).toBeNull();

    // Unprinted FAN card falls back to <ac-rendered-card>.
    dispatchPointer(getRows()[0], 'pointerenter', 'mouse');
    vi.advanceTimersByTime(100);
    fixture.detectChanges();
    expect(overlayEl.querySelector('.hover-preview__face ac-rendered-card')).not.toBeNull();

    // Escape dismisses preview.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(overlayEl.querySelector('.hover-preview__face')).toBeNull();

    // Restore both rows to verify 60ms grace period & live Unique hydration & window blur.
    lines.set([
      { card: UNIQUE, quantity: 1 },
      { card: COMMON, quantity: 1 },
    ]);
    fixture.detectChanges();
    dispatchPointer(getRows()[0], 'pointerenter', 'mouse');
    vi.advanceTimersByTime(100);
    fixture.detectChanges();
    expect(overlayEl.querySelector('.hover-preview__face ac-unique-card')).not.toBeNull();

    // Late Unique hydration updates the preview live.
    lines.set([
      { card: { ...UNIQUE, mainCost: 5, mainEffect: { fr: '{J} Piochez.' } }, quantity: 1 },
      { card: COMMON, quantity: 1 },
    ]);
    fixture.detectChanges();
    expect(overlayEl.querySelector('.hover-preview__face .ac-card-cost--main')?.textContent?.trim()).toBe('5');

    // 60ms grace period keeps preview open while switching rows.
    dispatchPointer(getRows()[0], 'pointerleave', 'mouse');
    vi.advanceTimersByTime(40);
    dispatchPointer(getRows()[1], 'pointerenter', 'mouse');
    vi.advanceTimersByTime(30);
    fixture.detectChanges();
    expect(overlayEl.querySelector('.hover-preview__face ac-card-art')).not.toBeNull();

    // window:blur dismisses preview.
    window.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    expect(overlayEl.querySelector('.hover-preview__face')).toBeNull();
    fixture.destroy();
  });

  it('opens the card alt-art picker when clicking the ownership warning brush on a deck row', () => {
    const openPicker = vi.fn();
    const lines = signal<HydratedLine[]>([{ card: COMMON, quantity: 1 }]);
    TestBed.configureTestingModule({
      providers: [
        { provide: AcOverlayService, useValue: { open: vi.fn() } },
        {
          provide: DeckStore,
          useValue: {
            opening: signal(false),
            editable: signal(true),
            steppersShown: signal(true),
            legality: signal(UNKNOWN_LEGALITY),
            cardIssues: () => new Map(),
            lines,
            groups: computed(() => [{ id: 'characters', label: 'Personnages', count: 1, distinct: 1, lines: lines() }]),
            quantities: computed(() => new Map(lines().map((l) => [l.card.reference, l.quantity]))),
            maxFor: () => 3,
            setQuantity: vi.fn(),
          },
        },
        {
          provide: EditorAltArts,
          useValue: {
            warnings: signal(new Map([[COMMON.reference, 'Illustration non possédée']])),
            maxFor: () => 1,
            canIllustrate: () => true,
            openPicker,
            pickerFor: () => null,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(DeckPanel);
    fixture.detectChanges();

    const warnBtn = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('ac-deck-row button.warning--btn');
    expect(warnBtn).not.toBeNull();
    warnBtn!.click();
    expect(openPicker).toHaveBeenCalledTimes(1);
    expect(openPicker).toHaveBeenCalledWith(expect.anything(), COMMON);
    fixture.destroy();
  });
});
