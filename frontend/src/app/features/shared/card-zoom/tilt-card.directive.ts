import { DOCUMENT } from '@angular/common';
import { Directive, ElementRef, inject, input } from '@angular/core';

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
 * Applies pointer-only 3D tilt CSS custom properties (`--own-tilt-*`) to its host element.
 * Respects `prefers-reduced-motion: reduce`.
 */
@Directive({
  selector: '[acTiltCard]',
  host: {
    '(pointermove)': 'onPointerMove($event)',
    '(pointerleave)': 'reset()',
    '(pointerup)': 'onPointerUp($event)',
    '(pointercancel)': 'reset()',
  },
})
export class AcTiltCardDirective {
  private readonly doc = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly tiltEnabled = input(true);

  constructor() {
    this.apply(REST_TILT);
  }

  protected onPointerMove(event: PointerEvent): void {
    if (!this.tiltEnabled() || this.prefersReducedMotion()) return;
    if (event.pointerType === 'touch' && event.buttons === 0) return;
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

  protected onPointerUp(event: PointerEvent): void {
    if (event.pointerType !== 'mouse') this.reset();
  }

  reset(): void {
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
