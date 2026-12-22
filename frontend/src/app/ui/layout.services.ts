import { DOCUMENT } from '@angular/common';
import { DestroyRef, Service, computed, inject, signal } from '@angular/core';
import { BREAKPOINTS, minWidthQuery, windowSizeFor, type WindowSize } from '../core/breakpoints';

function readWidth(): number {
  if (typeof window === 'undefined') return 1440;
  return window.document?.documentElement?.clientWidth || window.innerWidth;
}

/** Logical window size aligned with CSS media queries: compact < 768, medium 768–1199, expanded ≥ 1200. */
@Service()
export class AcBreakpointService {
  private readonly destroyRef = inject(DestroyRef);
  private readonly forcedWidth = signal<number | null>(null);
  private readonly mqSize = signal<WindowSize | null>(null);
  readonly width = signal(readWidth());
  readonly size = computed<WindowSize>(() => {
    const forced = this.forcedWidth();
    if (forced !== null) return windowSizeFor(forced);
    return this.mqSize() ?? windowSizeFor(this.width());
  });
  readonly compact = computed(() => this.size() === 'compact');
  readonly expanded = computed(() => this.size() === 'expanded');

  constructor() {
    if (typeof window === 'undefined') return;
    let syncMedia: (() => void) | null = null;
    if (typeof window.matchMedia === 'function') {
      const mediumMq = window.matchMedia(minWidthQuery(BREAKPOINTS.medium));
      const expandedMq = window.matchMedia(minWidthQuery(BREAKPOINTS.expanded));
      syncMedia = () => {
        this.mqSize.set(expandedMq.matches ? 'expanded' : mediumMq.matches ? 'medium' : 'compact');
      };
      syncMedia();
      if (typeof mediumMq.addEventListener === 'function') {
        mediumMq.addEventListener('change', syncMedia);
        expandedMq.addEventListener('change', syncMedia);
      } else {
        mediumMq.addListener?.(syncMedia);
        expandedMq.addListener?.(syncMedia);
      }
      this.destroyRef.onDestroy(() => {
        if (typeof mediumMq.removeEventListener === 'function') {
          mediumMq.removeEventListener('change', syncMedia!);
          expandedMq.removeEventListener('change', syncMedia!);
        } else {
          mediumMq.removeListener?.(syncMedia!);
          expandedMq.removeListener?.(syncMedia!);
        }
      });
    }
    let frame = 0;
    const onResize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        this.width.set(readWidth());
        syncMedia?.();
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
    this.forcedWidth.set(width);
    this.width.set(width);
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
