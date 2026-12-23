import { DestroyRef, Service, inject, signal } from '@angular/core';

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'success' | 'danger' | 'neutral';
}

export type ToastPauseReason = 'hover' | 'focus';

@Service()
export class ToastService {
  private readonly destroyRef = inject(DestroyRef);

  readonly current = signal<ToastMessage | null>(null);
  private nextId = 1;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private startedAt = 0;
  private remainingMs = 0;
  private readonly pauseReasons = new Set<ToastPauseReason>();

  constructor() {
    this.destroyRef.onDestroy(() => this.clearTimer());
  }

  /**
   * Displays a toast notification. Danger toasts persist until dismissed (`durationMs = 0`)
   * unless an explicit timeout is passed.
   */
  show(text: string, tone: 'success' | 'danger' | 'neutral' = 'success', durationMs?: number): void {
    this.clearTimer();
    const effectiveDuration = durationMs ?? (tone === 'danger' ? 0 : 4000);
    const id = this.nextId++;
    this.current.set({ id, text, tone });
    this.remainingMs = effectiveDuration;
    this.pauseReasons.clear();
    if (effectiveDuration > 0) {
      this.schedule(id);
    }
  }

  /** WCAG 2.2.1: pause auto-dismiss while hovered or focused (tracked independently). */
  pause(reason: ToastPauseReason = 'hover'): void {
    const wasPaused = this.pauseReasons.size > 0;
    this.pauseReasons.add(reason);
    if (wasPaused || !this.timer) return;
    this.clearTimer();
    this.remainingMs = Math.max(0, this.remainingMs - (Date.now() - this.startedAt));
  }

  resume(reason: ToastPauseReason = 'hover'): void {
    this.pauseReasons.delete(reason);
    const active = this.current();
    if (this.pauseReasons.size > 0 || !active || this.remainingMs <= 0 || this.timer) return;
    this.schedule(active.id);
  }

  dismiss(): void {
    this.clearTimer();
    this.pauseReasons.clear();
    this.remainingMs = 0;
    this.current.set(null);
  }

  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private schedule(id: number): void {
    if (this.remainingMs <= 0) {
      if (this.current()?.id === id) this.current.set(null);
      return;
    }
    this.startedAt = Date.now();
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.current()?.id === id) this.current.set(null);
    }, this.remainingMs);
  }
}
