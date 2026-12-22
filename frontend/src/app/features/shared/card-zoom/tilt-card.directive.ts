import { DOCUMENT } from '@angular/common';
import { DestroyRef, Directive, ElementRef, inject, input } from '@angular/core';

interface TiltState {
  x: string;
  y: string;
  px: string;
  py: string;
  opacity: string;
}

const REST_TILT: TiltState = {
  x: '0deg',
  y: '0deg',
  px: '50%',
  py: '50%',
  opacity: '0',
};

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

/**
 * Applies pointer and device-orientation 3D tilt CSS custom properties (`--own-tilt-*`) to its host element.
 * Respects `prefers-reduced-motion: reduce`.
 */
@Directive({
  selector: '[acTiltCard]',
  host: {
    '(pointermove)': 'onPointerMove($event)',
    '(pointerleave)': 'reset()',
  },
})
export class AcTiltCardDirective {
  private readonly doc = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  readonly tiltEnabled = input(true);

  private rafId: number | null = null;
  private pending: TiltState | null = null;

  constructor() {
    this.apply(REST_TILT);
    const win = this.doc.defaultView;
    const onOrientation = (event: DeviceOrientationEvent): void => {
      if (!this.tiltEnabled() || this.prefersReducedMotion() || event.beta === null || event.gamma === null) return;
      const x = clamp(event.beta - 45, -18, 18);
      const y = clamp(event.gamma, -18, 18);
      const px = ((y + 18) / 36) * 100;
      const py = ((x + 18) / 36) * 100;
      this.pending = {
        x: `${x}deg`,
        y: `${-y}deg`,
        px: `${px}%`,
        py: `${py}%`,
        opacity: '1',
      };
      if (this.rafId !== null || !win) return;
      this.rafId = win.requestAnimationFrame(() => {
        this.rafId = null;
        if (this.pending) {
          this.apply(this.pending);
          this.pending = null;
        }
      });
    };
    win?.addEventListener('deviceorientation', onOrientation, { passive: true });
    this.destroyRef.onDestroy(() => {
      win?.removeEventListener('deviceorientation', onOrientation);
      if (this.rafId !== null) {
        win?.cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      this.pending = null;
    });
  }

  protected onPointerMove(event: PointerEvent): void {
    if (!this.tiltEnabled() || this.prefersReducedMotion()) return;
    const rect = this.host.nativeElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const px = clamp(((event.clientX - rect.left) / rect.width) * 100, 0, 100);
    const py = clamp(((event.clientY - rect.top) / rect.height) * 100, 0, 100);
    this.apply({
      x: `${(py - 50) / 3.5}deg`,
      y: `${-((px - 50) / 3.5)}deg`,
      px: `${px}%`,
      py: `${py}%`,
      opacity: '1',
    });
  }

  reset(): void {
    this.pending = null;
    this.apply(REST_TILT);
  }

  private prefersReducedMotion(): boolean {
    return this.doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  }

  private apply(state: TiltState): void {
    const s = this.host.nativeElement.style;
    s.setProperty('--own-tilt-x', state.x);
    s.setProperty('--own-tilt-y', state.y);
    s.setProperty('--own-tilt-px', state.px);
    s.setProperty('--own-tilt-py', state.py);
    s.setProperty('--own-tilt-opacity', state.opacity);
  }
}
