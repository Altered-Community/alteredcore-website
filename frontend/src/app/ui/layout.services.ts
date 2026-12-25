import { DOCUMENT } from '@angular/common';
import { DestroyRef, InjectionToken, Service, computed, inject, signal, type Signal } from '@angular/core';
import { BREAKPOINTS, minWidthQuery, windowSizeFor, type WindowSize } from '../core/breakpoints';

/**
 * Logical window size: compact < 768, medium 768–1199, expanded ≥ 1200. The pages take their mobile layout (`compact`)
 * on a phone held upright (`narrow`) or in landscape (`landscape`: a medium window under 540 px high). Windows
 * (AcOverlayService) follow the width alone: `narrow`.
 *
 * Read from media queries, so that it always agrees with the stylesheets: on a phone showing the desktop site,
 * `window.innerWidth` may tell more than the width the media queries see.
 */
@Service()
export class AcBreakpointService {
  private readonly destroyRef = inject(DestroyRef);
  /** Sizes set by the tests, instead of the window's. */
  private readonly forcedWidth = signal<number | null>(null);
  private readonly forcedHeight = signal<number | null>(null);
  private readonly mediumUp = this.media(minWidthQuery(BREAKPOINTS.medium), () => window.innerWidth >= BREAKPOINTS.medium);
  private readonly expandedUp = this.media(minWidthQuery(BREAKPOINTS.expanded), () => window.innerWidth >= BREAKPOINTS.expanded);
  private readonly shortWindow = this.media(`(max-height: ${BREAKPOINTS.short - 0.02}px)`, () => window.innerHeight < BREAKPOINTS.short);

  readonly size = computed<WindowSize>(() => {
    const forced = this.forcedWidth();
    if (forced !== null) return windowSizeFor(forced);
    return this.expandedUp() ? 'expanded' : this.mediumUp() ? 'medium' : 'compact';
  });
  private readonly short = computed(() => {
    const forced = this.forcedHeight();
    return forced === null ? this.shortWindow() : forced < BREAKPOINTS.short;
  });
  /** Under 768 px wide: a phone held upright. */
  readonly narrow = computed(() => this.size() === 'compact');
  /** A phone in landscape. In CSS: `(min-width: 768px) and (max-width: 1199.98px) and (max-height: 539.98px)`. */
  readonly landscape = computed(() => this.size() === 'medium' && this.short());
  /** Mobile layout of the pages. In CSS, its contrary: `(min-width: 768px) and (min-height: 540px), (min-width: 1200px)`. */
  readonly compact = computed(() => this.narrow() || this.landscape());
  readonly expanded = computed(() => this.size() === 'expanded');

  /** Test hook. */
  setWidth(width: number): void {
    this.forcedWidth.set(width);
  }

  /** Test hook. */
  setHeight(height: number): void {
    this.forcedHeight.set(height);
  }

  /** Whether `query` matches, live; without `matchMedia`, `fallback` read again when the window is resized. */
  private media(query: string, fallback: () => boolean): Signal<boolean> {
    const list = typeof window.matchMedia === 'function' ? window.matchMedia(query) : null;
    const read = () => (list ? list.matches : fallback());
    const matches = signal(read());
    const update = () => matches.set(read());
    const target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> = list ?? window;
    const event = list ? 'change' : 'resize';
    target.addEventListener(event, update);
    this.destroyRef.onDestroy(() => target.removeEventListener(event, update));
    return matches;
  }
}

/**
 * Element carrying `data-density="pointer|touch"`: `<html>` on the site, or the shadow root's host
 * when embedded (`src/deckbuilder/start.ts`).
 */
export const AC_DENSITY_ROOT = new InjectionToken<HTMLElement>('AC_DENSITY_ROOT', {
  providedIn: 'root',
  factory: () => inject(DOCUMENT).documentElement,
});

/**
 * Density chosen by the site: the shell sets `data-density="pointer|touch"` on `<html>` (coarse
 * pointer or window < 768 px), or on `<ac-deckbuilder>` when embedded, and the --ac-* density tokens
 * follow. Read-only mirror for the few components that change layout, not only sizes, with the density.
 */
@Service()
export class AcDensityService {
  private readonly root = inject(AC_DENSITY_ROOT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly value = signal(readDensity(this.root));

  readonly density = this.value.asReadonly();

  constructor() {
    if (typeof MutationObserver === 'undefined') return;
    const observer = new MutationObserver(() => this.value.set(readDensity(this.root)));
    observer.observe(this.root, {
      attributes: true,
      attributeFilter: ['data-density'],
    });
    this.destroyRef.onDestroy(() => observer.disconnect());
  }

  set(mode: 'pointer' | 'touch'): void {
    this.root.setAttribute('data-density', mode);
    this.value.set(mode);
  }
}

function readDensity(root: HTMLElement): 'pointer' | 'touch' {
  return root.getAttribute('data-density') === 'touch' ? 'touch' : 'pointer';
}
