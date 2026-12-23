import { Component, ElementRef, effect, inject, input, output } from '@angular/core';

/**
 * Short notice at the bottom of the screen (`role=status`), with an optional action (« Annuler »): `ac-toast`.
 * When `duration` (ms) is set, the auto-dismiss timer automatically pauses while hovered (`mouseenter`)
 * or focused within (`focusin`) and resumes with the remaining time on leave/blur (WCAG 2.2.1).
 * Callers managing their own timer can also bind `(pausedChange)`.
 */
@Component({
  selector: 'ac-toast',
  host: {
    class: 'ac-toast',
    '[attr.role]': "tone() === 'danger' ? 'alert' : 'status'",
    '[attr.aria-live]': "tone() === 'danger' ? 'assertive' : 'polite'",
    '(mouseenter)': 'onPointerEnter()',
    '(mouseleave)': 'onPointerLeave()',
    '(focusin)': 'onFocusIn()',
    '(focusout)': 'onFocusOut($event)',
  },
  templateUrl: './toast.html',
  styleUrl: './toast.scss',
})
export class AcToast {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** Unique identifier for the current message so replacing a toast resets the auto-dismiss timer. */
  readonly toastId = input<number | string | null>(null);
  readonly tone = input<'default' | 'danger'>('default');
  readonly actionLabel = input('');
  /** Optional accessible close button label (WCAG 2.2.1, e.g. for persistent error toasts). */
  readonly dismissLabel = input('');
  /** Optional auto-dismiss duration in milliseconds (`null` or `<= 0` disables built-in auto-dismiss). */
  readonly duration = input<number | null>(null);
  readonly action = output<void>();
  readonly dismissed = output<void>();
  /** Emits `true` while hovered or focused within so external timers can pause (WCAG 2.2.1). */
  readonly pausedChange = output<boolean>();

  private hovered = false;
  private focused = false;
  private paused = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private startedAt = 0;
  private remainingMs = 0;

  constructor() {
    effect((onCleanup) => {
      this.toastId();
      const ms = this.duration();
      this.clearTimer();
      if (ms !== null && Number.isFinite(ms) && ms > 0) {
        this.remainingMs = ms;
        if (!this.paused) {
          this.startTimer();
        }
      } else {
        this.remainingMs = 0;
      }
      onCleanup(() => {
        this.clearTimer();
        this.remainingMs = 0;
      });
    });
  }

  protected onPointerEnter(): void {
    this.hovered = true;
    this.syncPause();
  }

  protected onPointerLeave(): void {
    this.hovered = false;
    this.syncPause();
  }

  protected onFocusIn(): void {
    this.focused = true;
    this.syncPause();
  }

  protected onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget;
    if (next instanceof Node && this.el.contains(next)) return;
    this.focused = false;
    this.syncPause();
  }

  private syncPause(): void {
    const next = this.hovered || this.focused;
    if (next === this.paused) return;
    this.paused = next;
    this.pausedChange.emit(next);
    if (next) {
      if (this.timer !== null) {
        this.remainingMs = Math.max(0, this.remainingMs - (Date.now() - this.startedAt));
        this.clearTimer();
      }
    } else if (this.remainingMs > 0) {
      this.startTimer();
    }
  }

  private startTimer(): void {
    this.clearTimer();
    this.startedAt = Date.now();
    this.timer = setTimeout(() => {
      this.timer = null;
      this.remainingMs = 0;
      this.dismissed.emit();
    }, this.remainingMs);
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
