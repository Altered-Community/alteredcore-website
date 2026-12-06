import { DOCUMENT } from '@angular/common';
import { EnvironmentInjector, createEnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TierListStore } from '../../core/tier-list.store';
import { HeroDrag, POOL_LIST, moveRanking } from './hero-drag';

function pointerEvent(
  type: string,
  opts: { button?: number; pointerId?: number; pointerType?: string; clientX?: number; clientY?: number } = {},
): PointerEvent {
  const ev = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: opts.button ?? 0,
    clientX: opts.clientX ?? 10,
    clientY: opts.clientY ?? 20,
  });
  Object.defineProperty(ev, 'pointerId', { value: opts.pointerId ?? 1 });
  Object.defineProperty(ev, 'pointerType', { value: opts.pointerType ?? 'mouse' });
  return ev as unknown as PointerEvent;
}

function makeSlot(doc: Document): HTMLElement {
  const slot = doc.createElement('button');
  slot.className = 'slot';
  const tile = doc.createElement('ac-hero-tile');
  slot.appendChild(tile);
  doc.body.appendChild(slot);
  return slot;
}

describe('HeroDrag', () => {
  const storeStub = {
    apply: vi.fn(),
    dragEnded: vi.fn(),
  };

  let doc: Document;
  let win: Window;
  let childInjector: EnvironmentInjector | null = null;
  let slot: HTMLElement | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    storeStub.apply.mockReset();
    storeStub.dragEnded.mockReset();
    TestBed.configureTestingModule({
      providers: [{ provide: TierListStore, useValue: storeStub }],
    });
    doc = TestBed.inject(DOCUMENT);
    win = doc.defaultView!;
  });

  afterEach(() => {
    childInjector?.destroy();
    childInjector = null;
    slot?.remove();
    slot = null;
    doc.querySelectorAll('.ac-hero-drag-preview').forEach((n) => n.remove());
    doc.body.style.cursor = '';
    doc.body.style.userSelect = '';
    doc.body.style.removeProperty('-webkit-user-select');
    doc.body.style.removeProperty('--ac-hero-drag-cursor');
    vi.restoreAllMocks();
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  function createDrag(): { drag: HeroDrag; injector: EnvironmentInjector } {
    const parent = TestBed.inject(EnvironmentInjector);
    const injector = createEnvironmentInjector([HeroDrag], parent);
    childInjector = injector;
    return { drag: injector.get(HeroDrag), injector };
  }

  it('is not auto-provided in the root injector', () => {
    expect(TestBed.inject(HeroDrag, null, { optional: true })).toBeNull();
  });

  it('clears pending touch timer and removes listeners when destroyed mid-press', () => {
    const { drag, injector } = createDrag();
    slot = makeSlot(doc);
    const winRemove = vi.spyOn(win, 'removeEventListener');
    const docRemove = vi.spyOn(doc, 'removeEventListener');
    const slotRemove = vi.spyOn(slot, 'removeEventListener');

    drag.start(pointerEvent('pointerdown', { pointerId: 1, pointerType: 'touch' }), slot, 'hero-1', POOL_LIST);
    injector.destroy();
    childInjector = null;

    vi.advanceTimersByTime(500);

    expect(doc.querySelector('.ac-hero-drag-preview')).toBeNull();
    expect(drag.dragging()).toBeNull();
    expect(doc.body.style.cursor).toBe('');
    expect(winRemove).toHaveBeenCalledWith('pointermove', expect.any(Function));
    expect(winRemove).toHaveBeenCalledWith('pointerup', expect.any(Function));
    expect(winRemove).toHaveBeenCalledWith('pointercancel', expect.any(Function));
    expect(winRemove).toHaveBeenCalledWith('keydown', expect.any(Function));
    expect(docRemove).toHaveBeenCalledWith('touchmove', expect.any(Function));
    expect(docRemove).toHaveBeenCalledWith('touchend', expect.any(Function));
    expect(docRemove).toHaveBeenCalledWith('touchcancel', expect.any(Function));
    expect(slotRemove).toHaveBeenCalledWith('contextmenu', expect.any(Function));
  });

  it('removes preview clone, cancels rAF, removes listeners, and restores body styles when destroyed mid-drag', () => {
    const rafSpy = vi.spyOn(win, 'requestAnimationFrame').mockReturnValue(42);
    const cancelRafSpy = vi.spyOn(win, 'cancelAnimationFrame').mockImplementation(() => undefined);
    const docRemove = vi.spyOn(doc, 'removeEventListener');
    const winRemove = vi.spyOn(win, 'removeEventListener');

    doc.body.style.cursor = 'pointer';
    doc.body.style.userSelect = 'text';

    const { drag, injector } = createDrag();
    slot = makeSlot(doc);

    drag.start(pointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 0 }), slot, 'hero-1', POOL_LIST);
    win.dispatchEvent(pointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 20, clientY: 0 }));

    expect(rafSpy).toHaveBeenCalled();
    expect(drag.dragging()).toEqual({ heroId: 'hero-1', from: POOL_LIST });
    expect(doc.querySelector('.ac-hero-drag-preview')).not.toBeNull();
    expect(doc.body.style.cursor).toBe('grabbing');
    expect(doc.body.style.userSelect).toBe('none');
    expect(doc.body.style.getPropertyValue('--ac-hero-drag-cursor')).toBe('grabbing');

    injector.destroy();
    childInjector = null;

    expect(cancelRafSpy).toHaveBeenCalledWith(42);
    expect(doc.querySelector('.ac-hero-drag-preview')).toBeNull();
    expect(drag.dragging()).toBeNull();
    expect(drag.target()).toBeNull();
    expect(doc.body.style.cursor).toBe('pointer');
    expect(doc.body.style.userSelect).toBe('text');
    expect(doc.body.style.getPropertyValue('--ac-hero-drag-cursor')).toBe('');
    expect(winRemove).toHaveBeenCalledWith('pointermove', expect.any(Function));
    expect(docRemove).toHaveBeenCalledWith('touchmove', expect.any(Function));
  });

  it('ignores pointerup and pointercancel from a secondary pointerId during a pending touch press', () => {
    vi.spyOn(win, 'requestAnimationFrame').mockReturnValue(7);
    const { drag } = createDrag();
    slot = makeSlot(doc);

    drag.start(pointerEvent('pointerdown', { pointerId: 1, pointerType: 'touch' }), slot, 'hero-1', POOL_LIST);
    win.dispatchEvent(pointerEvent('pointerup', { pointerId: 2, pointerType: 'touch' }));
    win.dispatchEvent(pointerEvent('pointercancel', { pointerId: 3, pointerType: 'touch' }));

    vi.advanceTimersByTime(220);

    expect(drag.dragging()).toEqual({ heroId: 'hero-1', from: POOL_LIST });
    expect(doc.querySelector('.ac-hero-drag-preview')).not.toBeNull();
  });

  it('ignores pointerup and pointercancel from a secondary pointerId during an active mouse drag', () => {
    vi.spyOn(win, 'requestAnimationFrame').mockReturnValue(9);
    const { drag } = createDrag();
    slot = makeSlot(doc);

    drag.start(pointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 0 }), slot, 'hero-1', POOL_LIST);
    win.dispatchEvent(pointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 15, clientY: 0 }));

    win.dispatchEvent(pointerEvent('pointerup', { pointerId: 2, pointerType: 'mouse' }));
    win.dispatchEvent(pointerEvent('pointercancel', { pointerId: 2, pointerType: 'mouse' }));

    expect(drag.dragging()).toEqual({ heroId: 'hero-1', from: POOL_LIST });
    expect(storeStub.dragEnded).not.toHaveBeenCalled();
  });

  it('maps visible DOM drop indices past ghost hero IDs in tier.heroes (NPF-010)', () => {
    const ranking = {
      version: 1 as const,
      title: 'T',
      tiers: [{ id: 's', name: 'S', color: 'red' as const, heroes: ['ghost1', 'ghost2', 'a', 'b'] }],
    };
    const visible = new Set(['a', 'b', 'c']);

    // Drag 'a' after 'b' (visible index 1) -> must land after 'b', NOT between ghosts
    const movedAfter = moveRanking(ranking, 'a', { list: 's', index: 1 }, visible);
    expect(movedAfter.tiers[0].heroes).toEqual(['ghost1', 'ghost2', 'b', 'a']);

    // Drag 'a' onto its own visible index 0 -> identity no-op (no spurious undo entry)
    expect(moveRanking(ranking, 'a', { list: 's', index: 0 }, visible)).toBe(ranking);

    // Drag 'b' before 'a' (visible index 0) -> lands right before 'a'
    const movedBefore = moveRanking(ranking, 'b', { list: 's', index: 0 }, visible);
    expect(movedBefore.tiers[0].heroes).toEqual(['ghost1', 'ghost2', 'b', 'a']);

    // Drop 'c' from pool between 'a' and 'b' (visible index 1)
    const inserted = moveRanking(ranking, 'c', { list: 's', index: 1 }, visible);
    expect(inserted.tiers[0].heroes).toEqual(['ghost1', 'ghost2', 'a', 'c', 'b']);
  });
});
