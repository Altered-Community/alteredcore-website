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

  show(text: string, tone: 'success' | 'danger' | 'neutral' = 'success', durationMs = 4000): void {
    if (this.timer) clearTimeout(this.timer);
    const id = this.nextId++;
    this.current.set({ id, text, tone });
    this.timer = setTimeout(() => {
      if (this.current()?.id === id) this.current.set(null);
    }, durationMs);
  }

  dismiss(): void {
    if (this.timer) clearTimeout(this.timer);
    this.current.set(null);
  }
}
