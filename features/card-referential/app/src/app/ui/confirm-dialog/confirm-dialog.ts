import { Component, effect, ElementRef, inject, viewChild } from '@angular/core';
import { AcIcon } from '../icon/icon';
import { ConfirmService } from './confirm.service';

@Component({
  selector: 'ac-confirm-dialog',
  imports: [AcIcon],
  templateUrl: './confirm-dialog.html',
  styleUrl: './confirm-dialog.scss',
})
export class ConfirmDialog {
  protected readonly confirm = inject(ConfirmService);
  private readonly dialogRef = viewChild<ElementRef<HTMLDialogElement>>('dlg');

  constructor() {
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
