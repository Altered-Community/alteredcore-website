import { Service, signal } from '@angular/core';

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'success' | 'danger' | 'neutral';
}

@Service()
export class ToastService {
  readonly current = signal<ToastMessage | null>(null);
  private nextId = 1;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private startedAt = 0;
  private remainingMs = 0;
  private paused = false;

  show(text: string, tone: 'success' | 'danger' | 'neutral' = 'success', durationMs = 4000): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const id = this.nextId++;
    this.current.set({ id, text, tone });
    this.remainingMs = durationMs;
    this.paused = false;
    this.schedule(id);
  }

  /** WCAG 2.2.1: pause auto-dismiss while hovered or focused. */
  pause(): void {
    if (this.paused || !this.timer) return;
    this.paused = true;
    clearTimeout(this.timer);
    this.timer = null;
    this.remainingMs = Math.max(0, this.remainingMs - (Date.now() - this.startedAt));
  }

  resume(): void {
    const active = this.current();
    if (!this.paused || !active) return;
    this.paused = false;
    this.schedule(active.id);
  }

  dismiss(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.paused = false;
    this.remainingMs = 0;
    this.current.set(null);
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
