/** Visible area of the page, from `window.visualViewport`. */
export interface VisibleArea {
  /** Layout viewport height (`innerHeight`). */
  layoutHeight: number;
  /** Visual viewport height and top offset. */
  height: number;
  offsetTop: number;
  /** Pinch-zoom: above 1, the visual viewport is smaller without any keyboard. */
  scale: number;
}

/** What the on-screen keyboard hides at the bottom of the layout viewport, `null` when it hides nothing. */
export interface KeyboardInset {
  /** Height hidden under the keyboard, from the bottom of the layout viewport (px). */
  inset: number;
  /** Height still visible above it (px). */
  height: number;
}

/** Smaller shrinks are the browser's bars moving, not a keyboard. */
const MIN_KEYBOARD = 80;

export function keyboardInset(a: VisibleArea): KeyboardInset | null {
  if (Math.abs(a.scale - 1) > 0.01) return null;
  const inset = Math.round(a.layoutHeight - a.height - a.offsetTop);
  return inset >= MIN_KEYBOARD ? { inset, height: Math.round(a.height) } : null;
}

/**
 * While an overlay is open, the space the on-screen keyboard leaves: `--ac-keyboard-inset` (hidden height at the
 * bottom), `--ac-visible-height` and the `data-ac-keyboard` attribute on the overlay container, read by the sheet and
 * full-screen panes so they stay above the keyboard (`100dvh` doesn't shrink for it, the browser draws the keyboard
 * over the page). All unset when no keyboard shows.
 */
export class KeyboardInsetTracker {
  private stop: (() => void) | null = null;
  private shown = false;

  /** The touch keyboard is up (while tracking). */
  get visible(): boolean {
    return this.shown;
  }

  constructor(private readonly target: () => HTMLElement | null) {}

  start(): void {
    const vv = typeof window === 'undefined' ? null : window.visualViewport;
    if (this.stop || !vv) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const el = this.target();
      if (!el) return;
      const k = keyboardInset({ layoutHeight: window.innerHeight, height: vv.height, offsetTop: vv.offsetTop, scale: vv.scale });
      this.shown = !!k;
      if (k) set(el, k);
      else clear(el);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    vv.addEventListener('resize', schedule);
    vv.addEventListener('scroll', schedule);
    update();
    this.stop = () => {
      vv.removeEventListener('resize', schedule);
      vv.removeEventListener('scroll', schedule);
      if (frame) cancelAnimationFrame(frame);
      const el = this.target();
      if (el) clear(el);
    };
  }

  end(): void {
    this.stop?.();
    this.stop = null;
    this.shown = false;
  }
}

function set(el: HTMLElement, k: KeyboardInset): void {
  el.style.setProperty('--ac-keyboard-inset', `${k.inset}px`);
  el.style.setProperty('--ac-visible-height', `${k.height}px`);
  el.setAttribute('data-ac-keyboard', '');
}

function clear(el: HTMLElement): void {
  el.style.removeProperty('--ac-keyboard-inset');
  el.style.removeProperty('--ac-visible-height');
  el.removeAttribute('data-ac-keyboard');
}
