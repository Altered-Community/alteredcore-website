import { Service, computed, inject } from '@angular/core';
import { AdminSessionService } from '../../../core/admin-session.service';

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'success' | 'danger' | 'neutral';
}

@Service()
export class ToastService {
  private readonly adminSession = inject(AdminSessionService);

  readonly current = computed<ToastMessage | null>(() => {
    const active = this.adminSession.toast();
    if (!active) return null;
    const tone: ToastMessage['tone'] =
      active.tone === 'danger' ? 'danger' : active.tone === 'success' ? 'success' : 'neutral';
    return { id: active.id, text: active.text, tone };
  });

  /**
   * Displays a toast notification via `AdminSessionService`. Danger toasts persist until dismissed
   * (`durationMs = 0`) unless an explicit timeout is passed.
   */
  show(text: string, tone: 'success' | 'danger' | 'neutral' = 'success', durationMs?: number): void {
    const mappedTone = tone === 'neutral' ? 'info' : tone;
    const effectiveDuration = durationMs ?? (tone === 'danger' ? 0 : 4000);
    this.adminSession.notify(text, mappedTone, effectiveDuration);
  }

  dismiss(): void {
    this.adminSession.dismissToast();
  }
}
