import { Service, signal } from '@angular/core';
import type { AcIconName } from '../icon/icon';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  icon?: AcIconName;
}

interface PendingConfirm extends ConfirmOptions {
  resolve: (accepted: boolean) => void;
}

@Service()
export class ConfirmService {
  readonly pending = signal<PendingConfirm | null>(null);

  ask(options: ConfirmOptions): Promise<boolean> {
    const prev = this.pending();
    if (prev) prev.resolve(false);
    return new Promise<boolean>((resolve) => {
      this.pending.set({ ...options, resolve });
    });
  }

  decide(accepted: boolean): void {
    const cur = this.pending();
    if (!cur) return;
    this.pending.set(null);
    cur.resolve(accepted);
  }
}
