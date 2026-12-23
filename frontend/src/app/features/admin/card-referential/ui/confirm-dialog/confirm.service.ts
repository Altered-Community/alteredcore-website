import { Service, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { AcIconName } from '@ac/ui/icon';
import { AcOverlayService } from '@ac/ui/overlay';
import { openConfirm } from '../../../../shared/confirm/confirm.overlay';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  icon?: AcIconName;
}

@Service()
export class ConfirmService {
  private readonly overlay = inject(AcOverlayService);

  ask(options: ConfirmOptions): Promise<boolean> {
    return firstValueFrom(
      openConfirm(this.overlay, {
        title: options.title,
        message: options.message,
        confirmLabel: options.confirmLabel,
        ...(options.icon ? { icon: options.icon } : {}),
        ...(options.danger !== undefined ? { danger: options.danger } : {}),
      }),
    );
  }
}
