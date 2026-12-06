import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injector, Service, afterNextRender, inject, signal } from '@angular/core';
import { moveHero, tierOf, type Ranking } from '../../core/ranking';
import { TierListStore } from '../../core/tier-list.store';

/** Id of the pool's drop zone (the tiers use their own ids). */
export const POOL_LIST = 'pool';

/** Where the dragged hero would land: a list, and its final place in that list (heroes other than itself). */
export interface DropTarget {
  list: string;
  index: number;
}

interface Zone {
  list: string;
  /** Area that catches the pointer (a whole tier row, its label included). */
  hit: HTMLElement;
  /** Element whose `.slot` children are the list's heroes, in order. */
  items: HTMLElement;
  /** Scrolls on its own (the pool next to the board): scrolled when the pointer nears its edges. */
  readonly scrolls: boolean;
}

interface Press {
  slot: HTMLElement;
  heroId: string;
  from: string;
  pointerId: number;
  touch: boolean;
  x0: number;
  y0: number;
  x: number;
  y: number;
  timer?: ReturnType<typeof setTimeout>;
}

interface Session extends Press {
  preview: HTMLElement;
  dx: number;
  dy: number;
  frame?: number;
}

/** Mouse: a drag starts after this many pixels. Touch: after a press this long, without moving more than TOUCH_SLOP. */
const MOUSE_THRESHOLD = 4;
const TOUCH_DELAY = 220;
const TOUCH_SLOP = 10;
/** Distance to a scrolling edge (viewport, pool) where auto-scroll starts, and its top speed per frame. */
const EDGE = 72;
const MAX_SCROLL = 18;
const SETTLE_MS = 160;
/**
 * The dragged art, tilted and a bit larger. In the transform, after the translation: the `rotate` / `scale` CSS
 * properties apply before it, around the top-left corner of the page, and would move the art away from the pointer.
 */
const LIFT = 'rotate(-3deg) scale(1.08)';
const SLIDE = { duration: 170, easing: 'cubic-bezier(0.2, 0, 0, 1)' };

/**
 * Drag and drop of the heroes, on pointer events, for wrapping lists:
 * - the hero's art follows the pointer (a copy of its tile, in the SPA's shadow root);
 * - the landing place is a slot shown in the list, computed in reading order (row by row, left to right), so the
 *   empty end of a tier means « last », the start of a row « before its first hero »;
 * - the other heroes slide to make room (FLIP with the Web Animations API), the dropped one settles into its slot;
 * - the viewport and the pool auto-scroll near their edges; Escape or a drop outside the lists puts it back.
 * Touch: a short press starts the drag, so a swipe over the heroes still scrolls the page. The Angular CDK's drag
 * and drop was not used: its wrapping (« mixed ») lists insert before the nearest hero, so the end of a tier could
 * not be reached.
 */
@Service({ autoProvided: false })
export class HeroDrag {
  private readonly store = inject(TierListStore);
  private readonly doc = inject(DOCUMENT);
  private readonly injector = inject(Injector);

  readonly dragging = signal<{ heroId: string; from: string } | null>(null);
  readonly target = signal<DropTarget | null>(null);

  private readonly zones = new Set<Zone>();
  private readonly activeAnims = new Set<Animation>();
  private press: Press | null = null;
  private session: Session | null = null;
  private activePreview: HTMLElement | null = null;
  private settling = false;
  private destroyed = false;
  private savedBodyStyles: { cursor: string; userSelect: string; webkitUserSelect: string; dragCursor: string } | null = null;

  private get win(): Window | null {
    return this.doc.defaultView;
  }

  constructor() {
    inject(DestroyRef).onDestroy(() => this.teardown());
  }

  register(zone: Zone): () => void {
    this.zones.add(zone);
    return () => this.zones.delete(zone);
  }

  /** `pointerdown` on a hero's slot. */
  start(event: PointerEvent, slot: HTMLElement, heroId: string, from: string): void {
    if (this.destroyed || event.button !== 0 || this.press || this.session || this.settling) return;
    const win = this.win;
    if (!win) return;
    const touch = event.pointerType !== 'mouse';
    this.press = { slot, heroId, from, pointerId: event.pointerId, touch, x0: event.clientX, y0: event.clientY, x: event.clientX, y: event.clientY };
    if (touch) {
      this.press.timer = setTimeout(() => {
        if (!this.destroyed && this.press) this.begin(this.press);
      }, TOUCH_DELAY);
    }
    win.addEventListener('pointermove', this.onMove, { passive: true });
    win.addEventListener('pointerup', this.onUp);
    win.addEventListener('pointercancel', this.onCancel);
    win.addEventListener('keydown', this.onKey);
    // Not passive: once a touch drag has started, its moves must not scroll the page. The touch events also carry the
    // drag on their own when the browser sends `pointercancel` (it took the gesture for a scroll) after the long press.
    this.doc.addEventListener('touchmove', this.onTouchMove, { passive: false });
    this.doc.addEventListener('touchend', this.onTouchEnd);
    this.doc.addEventListener('touchcancel', this.onTouchCancel);
    slot.addEventListener('contextmenu', this.onContextMenu);
  }

  private readonly onMove = (e: PointerEvent): void => {
    const p = this.session ?? this.press;
    if (!p || e.pointerId !== p.pointerId) return;
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.session) {
      this.placePreview();
      this.scheduleFrame();
      return;
    }
    const distance = Math.hypot(p.x - p.x0, p.y - p.y0);
    if (p.touch) {
      // Moved before the press was long enough: a scroll, not a drag.
      if (distance > TOUCH_SLOP) this.release();
    } else if (distance > MOUSE_THRESHOLD) {
      this.begin(p);
    }
  };

  private readonly onUp = (e: PointerEvent): void => {
    const active = this.session ?? this.press;
    if (!active || e.pointerId !== active.pointerId) return;
    if (this.session) this.finish(true);
    else this.release();
  };

  private readonly onCancel = (e: PointerEvent): void => {
    const active = this.session ?? this.press;
    if (!active || e.pointerId !== active.pointerId) return;
    // A touch drag goes on with the touch events (onTouchMove / onTouchEnd).
    if (this.session?.touch) return;
    if (this.session) this.finish(false);
    else this.release();
  };

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && this.session) {
      e.preventDefault();
      this.finish(false);
    }
  };

  private readonly onTouchMove = (e: TouchEvent): void => {
    const s = this.session;
    if (!s?.touch) return;
    if (e.cancelable) e.preventDefault();
    const t = e.touches[0];
    if (!t) return;
    s.x = t.clientX;
    s.y = t.clientY;
    this.placePreview();
    this.scheduleFrame();
  };

  private readonly onTouchEnd = (e: TouchEvent): void => {
    if (this.session?.touch && e.touches.length === 0) this.finish(true);
  };

  private readonly onTouchCancel = (): void => {
    if (this.session?.touch) this.finish(false);
  };

  private readonly onContextMenu = (e: Event): void => {
    e.preventDefault();
  };

  private begin(p: Press): void {
    clearTimeout(p.timer);
    this.press = null;
    if (this.destroyed) return;
    const tile = p.slot.querySelector('ac-hero-tile') as HTMLElement | null;
    const rect = (tile ?? p.slot).getBoundingClientRect();
    const preview = (tile ?? p.slot).cloneNode(true) as HTMLElement;
    preview.classList.add('ac-hero-drag-preview');
    preview.setAttribute('aria-hidden', 'true');
    // Inline: the tile's own `position: relative` would win over a stylesheet rule of the same weight,
    // and keeps drag-preview presentation inside the hero-tier-list feature instead of global styles.scss.
    Object.assign(preview.style, {
      position: 'fixed',
      top: '0',
      left: '0',
      margin: '0',
      width: `${rect.width}px`,
      zIndex: 'var(--ac-z-overlay)',
      boxShadow: 'var(--ac-shadow-dialog)',
      pointerEvents: 'none',
      willChange: 'transform',
    });
    this.doc.body.appendChild(preview);
    this.activePreview = preview;
    this.setBodyDragStyles();
    // Grab point: where the button went down on the tile, not where the pointer is now (a quick gesture is already
    // far from it at its first move), so the art stays under the finger at the spot it was taken by.
    this.session = { ...p, preview, dx: p.x0 - rect.left, dy: p.y0 - rect.top };
    this.placePreview();
    this.win?.navigator?.vibrate?.(8);

    const zone = [...this.zones].find((z) => z.list === p.from);
    const index = zone ? this.slotsOf(zone).indexOf(p.slot) : -1;
    this.dragging.set({ heroId: p.heroId, from: p.from });
    this.target.set(p.from === POOL_LIST ? { list: POOL_LIST, index: 0 } : { list: p.from, index: Math.max(0, index) });
    this.scheduleFrame();
  }

  private placePreview(): void {
    const s = this.session;
    if (s) s.preview.style.transform = `translate3d(${s.x - s.dx}px, ${s.y - s.dy}px, 0) ${LIFT}`;
  }

  /** One frame: auto-scroll, then the landing place under the pointer. Runs while the drag lasts. */
  private scheduleFrame(): void {
    const s = this.session;
    const win = this.win;
    if (!s || s.frame !== undefined || !win || this.destroyed) return;
    s.frame = win.requestAnimationFrame(() => {
      s.frame = undefined;
      if (this.destroyed || this.session !== s) return;
      const scrolled = this.autoScroll(s);
      this.updateTarget(s);
      if (scrolled) this.scheduleFrame();
    });
  }

  private autoScroll(s: Session): boolean {
    const speed = (d: number) => Math.ceil(MAX_SCROLL * Math.min(1, (EDGE - d) / EDGE));
    for (const z of this.zones) {
      if (!z.scrolls) continue;
      const r = z.items.getBoundingClientRect();
      if (s.x < r.left || s.x > r.right || s.y < r.top || s.y > r.bottom) continue;
      const before = z.items.scrollTop;
      if (s.y - r.top < EDGE / 2) z.items.scrollTop -= speed((s.y - r.top) * 2);
      else if (r.bottom - s.y < EDGE / 2) z.items.scrollTop += speed((r.bottom - s.y) * 2);
      if (z.items.scrollTop !== before) return true;
    }
    const win = this.win;
    if (!win) return false;
    const top = this.pageTop();
    const before = win.scrollY;
    if (s.y - top < EDGE) win.scrollBy(0, -speed(Math.max(0, s.y - top)));
    else if (win.innerHeight - s.y < EDGE) win.scrollBy(0, speed(win.innerHeight - s.y));
    return win.scrollY !== before;
  }

  /** Top of the page content, under the site's fixed header. */
  private pageTop(): number {
    const win = this.win;
    return win ? parseFloat(win.getComputedStyle(this.doc.documentElement).getPropertyValue('--ac-page-top')) || 0 : 0;
  }

  private prefersReducedMotion(): boolean {
    return Boolean(this.win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  }

  private updateTarget(s: Session): void {
    const zone = [...this.zones].find((z) => contains(z.hit.getBoundingClientRect(), s.x, s.y));
    const current = this.target();
    let next: DropTarget | null = null;
    if (zone?.list === POOL_LIST) next = { list: POOL_LIST, index: 0 };
    else if (zone) {
      // Over the slot already shown: stay, or the slot would chase the pointer as the heroes move around it.
      const slot = zone.items.querySelector(':scope > .drop-slot');
      if (slot && current?.list === zone.list && contains(slot.getBoundingClientRect(), s.x, s.y)) return;
      next = { list: zone.list, index: this.indexAt(zone, s.x, s.y) };
    }
    if (next?.list === current?.list && next?.index === current?.index) return;
    this.animateLayout(() => this.target.set(next));
  }

  /** Place in reading order: after every hero on a row above the pointer, and before those right of it on its row. */
  private indexAt(zone: Zone, x: number, y: number): number {
    const slots = this.slotsOf(zone).filter((el) => !el.classList.contains('is-drag-source'));
    let index = 0;
    for (const el of slots) {
      const r = el.getBoundingClientRect();
      const before = y > r.bottom || (y >= r.top && x > r.left + r.width / 2);
      if (!before) break;
      index++;
    }
    return index;
  }

  private slotsOf(zone: Zone): HTMLElement[] {
    return [...zone.items.querySelectorAll<HTMLElement>(':scope > .slot')];
  }

  /** Runs `change`, then slides every hero of the lists from where it was to where the new layout puts it. */
  private animateLayout(change: () => void): void {
    if (this.destroyed || this.prefersReducedMotion()) {
      change();
      return;
    }
    const before = new Map<HTMLElement, DOMRect>();
    for (const z of this.zones) {
      for (const el of z.items.querySelectorAll<HTMLElement>(':scope > .slot, :scope > .drop-slot')) before.set(el, el.getBoundingClientRect());
    }
    change();
    afterNextRender(
      {
        earlyRead: () => {
          if (this.destroyed) return [] as { el: HTMLElement; dx: number; dy: number }[];
          const moves: { el: HTMLElement; dx: number; dy: number }[] = [];
          for (const [el, old] of before) {
            if (!el.isConnected) continue;
            const now = el.getBoundingClientRect();
            const dx = old.left - now.left;
            const dy = old.top - now.top;
            if (Math.abs(dx) >= 1 || Math.abs(dy) >= 1) moves.push({ el, dx, dy });
          }
          return moves;
        },
        write: (moves) => {
          if (this.destroyed) return;
          for (const { el, dx, dy } of moves) {
            el.animate?.([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], SLIDE);
          }
        },
      },
      { injector: this.injector },
    );
  }

  /** Drop (`commit`) or put back: the art flies to its slot, then the ranking changes under it. */
  private finish(commit: boolean): void {
    const s = this.session;
    if (!s) return;
    if (s.frame !== undefined) this.win?.cancelAnimationFrame(s.frame);
    this.session = null;
    this.removeListeners(s.slot);
    this.settling = true;
    // Now, not after the animation: the browser sends its `click` right after the release, and it is not a tap.
    this.store.dragEnded();

    if (commit) this.updateTargetNow(s);
    const target = commit ? this.target() : null;
    const back = !target || (target.list === POOL_LIST && s.from === POOL_LIST);
    const done = () => {
      if (this.destroyed) {
        s.preview.remove();
        if (this.activePreview === s.preview) this.activePreview = null;
        return;
      }
      if (!back && target) {
        const heroMap = (this.store as { heroById?: () => ReadonlyMap<string, unknown> }).heroById?.();
        const visibleIds = heroMap ? new Set(heroMap.keys()) : undefined;
        this.store.apply((r) => moveRanking(r, s.heroId, target, visibleIds));
      }
      this.dragging.set(null);
      this.target.set(null);
      afterNextRender(
        {
          write: () => {
            s.preview.remove();
            if (this.activePreview === s.preview) this.activePreview = null;
            this.restoreBodyDragStyles();
          },
        },
        { injector: this.injector },
      );
      this.settling = false;
    };

    if (back && s.from !== POOL_LIST) {
      // Back where it was: show its slot again, and fly there.
      const zone = [...this.zones].find((z) => z.list === s.from);
      const index = zone ? this.slotsOf(zone).indexOf(s.slot) : 0;
      this.animateLayout(() => this.target.set({ list: s.from, index: Math.max(0, index) }));
    }
    afterNextRender(
      {
        earlyRead: () => {
          if (this.destroyed) return null;
          const to = back && s.from === POOL_LIST ? s.slot : (this.doc.querySelector('.drop-slot') as HTMLElement | null);
          const fade = !to || (!back && this.target()?.list === POOL_LIST);
          return { fade, rect: !fade && to ? to.getBoundingClientRect() : null };
        },
        write: (info) => {
          if (this.destroyed || !info) return;
          this.settle(s, info.fade, info.rect, done);
        },
      },
      { injector: this.injector },
    );
  }

  /** The target under the release point, without waiting for the next frame. */
  private updateTargetNow(s: Session): void {
    this.session = s;
    this.updateTarget(s);
    this.session = null;
  }

  private settle(s: Session, fade: boolean, rect: DOMRect | null, done: () => void): void {
    if (this.prefersReducedMotion() || typeof s.preview.animate !== 'function') {
      done();
      return;
    }
    const track = (anim: Animation) => {
      this.activeAnims.add(anim);
      const onDone = () => {
        this.activeAnims.delete(anim);
        done();
      };
      anim.finished.then(onDone, onDone);
    };
    if (fade || !rect) {
      const anim = s.preview.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120 });
      s.preview.style.opacity = '0';
      track(anim);
      return;
    }
    s.preview.classList.add('is-settling');
    const anim = s.preview.animate(
      [{ transform: s.preview.style.transform }, { transform: `translate3d(${rect.left}px, ${rect.top}px, 0) rotate(0deg) scale(1)` }],
      { duration: SETTLE_MS, easing: 'cubic-bezier(0.2, 0, 0, 1)', fill: 'forwards' },
    );
    track(anim);
  }

  private teardown(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.release();
    if (this.session) {
      if (this.session.frame !== undefined) this.win?.cancelAnimationFrame(this.session.frame);
      this.removeListeners(this.session.slot);
      this.session.preview.remove();
      this.session = null;
    }
    if (this.activePreview) {
      this.activePreview.remove();
      this.activePreview = null;
    }
    for (const anim of this.activeAnims) anim.cancel();
    this.activeAnims.clear();
    this.settling = false;
    this.dragging.set(null);
    this.target.set(null);
    this.zones.clear();
    this.restoreBodyDragStyles();
  }

  private release(): void {
    if (!this.press) return;
    clearTimeout(this.press.timer);
    this.removeListeners(this.press.slot);
    this.press = null;
  }

  private setBodyDragStyles(): void {
    if (this.savedBodyStyles) return;
    const style = this.doc.body.style;
    this.savedBodyStyles = {
      cursor: style.cursor,
      userSelect: style.userSelect,
      webkitUserSelect: style.getPropertyValue('-webkit-user-select'),
      dragCursor: style.getPropertyValue('--ac-hero-drag-cursor'),
    };
    style.cursor = 'grabbing';
    style.userSelect = 'none';
    style.setProperty('-webkit-user-select', 'none');
    style.setProperty('--ac-hero-drag-cursor', 'grabbing');
  }

  private restoreBodyDragStyles(): void {
    const saved = this.savedBodyStyles;
    if (!saved) return;
    this.savedBodyStyles = null;
    const style = this.doc.body.style;
    style.cursor = saved.cursor;
    style.userSelect = saved.userSelect;
    if (saved.webkitUserSelect) style.setProperty('-webkit-user-select', saved.webkitUserSelect);
    else style.removeProperty('-webkit-user-select');
    if (saved.dragCursor) style.setProperty('--ac-hero-drag-cursor', saved.dragCursor);
    else style.removeProperty('--ac-hero-drag-cursor');
  }

  private removeListeners(slot: HTMLElement): void {
    const win = this.win;
    win?.removeEventListener('pointermove', this.onMove);
    win?.removeEventListener('pointerup', this.onUp);
    win?.removeEventListener('pointercancel', this.onCancel);
    win?.removeEventListener('keydown', this.onKey);
    this.doc.removeEventListener('touchmove', this.onTouchMove);
    this.doc.removeEventListener('touchend', this.onTouchEnd);
    this.doc.removeEventListener('touchcancel', this.onTouchCancel);
    slot.removeEventListener('contextmenu', this.onContextMenu);
  }
}

function contains(r: DOMRect, x: number, y: number): boolean {
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

/** Maps a visible DOM drop index (among resolved heroes excluding `heroId`) to the raw splice index in `heroes`. */
function visibleToRawIndex(
  heroes: readonly string[],
  heroId: string,
  visibleIndex: number,
  visibleIds?: ReadonlySet<string>,
): number {
  const others = heroes.filter((id) => id !== heroId);
  if (!visibleIds) return Math.max(0, Math.min(visibleIndex, others.length));
  const target = Math.max(0, visibleIndex);
  let seen = 0;
  for (let i = 0; i < others.length; i++) {
    if (!visibleIds.has(others[i])) continue;
    if (seen === target) return i;
    seen++;
  }
  return others.length;
}

/** The ranking with the hero at `target`; the same ranking (no history entry) when it is already there. */
export function moveRanking(
  r: Ranking,
  heroId: string,
  target: DropTarget,
  visibleIds?: ReadonlySet<string>,
): Ranking {
  const tier = tierOf(r, heroId);
  if (target.list === POOL_LIST) {
    return !tier ? r : moveHero(r, heroId, null, target.index);
  }
  if (tier?.id === target.list) {
    const visibleInTier = visibleIds ? tier.heroes.filter((id) => visibleIds.has(id)) : tier.heroes;
    if (visibleInTier.indexOf(heroId) === target.index) return r;
  }
  const dest = r.tiers.find((t) => t.id === target.list);
  const rawIndex = dest ? visibleToRawIndex(dest.heroes, heroId, target.index, visibleIds) : target.index;
  return moveHero(r, heroId, target.list, rawIndex);
}
