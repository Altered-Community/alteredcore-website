import { Component, DestroyRef, effect, ElementRef, inject, viewChild } from '@angular/core';
import { AcIcon } from '../icon/icon';
import { ConfirmService } from './confirm.service';

let nextConfirmDialogId = 1;

@Component({
  selector: 'ac-confirm-dialog',
  imports: [AcIcon],
  templateUrl: './confirm-dialog.html',
  styleUrl: './confirm-dialog.scss',
})
export class ConfirmDialog {
  protected readonly confirm = inject(ConfirmService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialogRef = viewChild<ElementRef<HTMLDialogElement>>('dlg');
  private readonly instanceId = nextConfirmDialogId++;

  protected readonly titleId = `cr-confirm-title-${this.instanceId}`;
  protected readonly descId = `cr-confirm-desc-${this.instanceId}`;

  constructor() {
    this.destroyRef.onDestroy(() => this.confirm.decide(false));
    effect(() => {
      const pending = this.confirm.pending();
      const dlg = this.dialogRef()?.nativeElement;
      if (!dlg) return;
      if (pending && !dlg.open) {
        dlg.showModal();
      } else if (!pending && dlg.open) {
        dlg.close();
      }
    });
  }

  protected onCancel(event: Event): void {
    event.preventDefault();
    this.confirm.decide(false);
  }
}
