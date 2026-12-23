import { DOCUMENT } from '@angular/common';
import { DestroyRef, Service, computed, inject, signal } from '@angular/core';
import { BREAKPOINTS, windowSizeFor, type WindowSize } from '../core/breakpoints';

function readWidth(): number {
  return typeof window === 'undefined' ? 1440 : window.innerWidth;
}

function readHeight(): number {
  return typeof window === 'undefined' ? 900 : window.innerHeight;
}

/**
 * Logical window size: compact < 768, medium 768–1199, expanded ≥ 1200. The pages take their mobile layout (`compact`)
 * on a phone held upright (`narrow`) or in landscape (`landscape`: a medium window under 540 px high). Windows
 * (AcOverlayService) follow the width alone: `narrow`.
 */
@Service()
export class AcBreakpointService {
  private readonly destroyRef = inject(DestroyRef);
  readonly width = signal(readWidth());
  readonly height = signal(readHeight());
  readonly size = computed<WindowSize>(() => windowSizeFor(this.width()));
  /** Under 768 px wide: a phone held upright. */
  readonly narrow = computed(() => this.size() === 'compact');
  /** A phone in landscape. In CSS: `(min-width: 768px) and (max-width: 1199.98px) and (max-height: 539.98px)`. */
  readonly landscape = computed(() => this.size() === 'medium' && this.height() < BREAKPOINTS.short);
  /** Mobile layout of the pages. In CSS, its contrary: `(min-width: 768px) and (min-height: 540px), (min-width: 1200px)`. */
  readonly compact = computed(() => this.narrow() || this.landscape());
  readonly expanded = computed(() => this.size() === 'expanded');

  constructor() {
    if (typeof window === 'undefined') return;
    let frame = 0;
    const onResize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        this.width.set(readWidth());
        this.height.set(readHeight());
      });
    };
    window.addEventListener('resize', onResize, { passive: true });
    this.destroyRef.onDestroy(() => {
      window.removeEventListener('resize', onResize);
      cancelAnimationFrame(frame);
    });
  }

  /** Test hook. */
  setWidth(width: number): void {
    this.width.set(width);
  }

  /** Test hook. */
  setHeight(height: number): void {
    this.height.set(height);
  }
}

/**
 * Density chosen by the site: the shell sets `data-density="pointer|touch"` on `<html>` (coarse
 * pointer or window < 768 px) and the --ac-* density tokens follow. Read-only mirror for the few
 * components that change layout, not only sizes, with the density.
 */
@Service()
export class AcDensityService {
  private readonly root = inject(DOCUMENT).documentElement;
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
