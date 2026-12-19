import { Component, computed, input, model, output } from '@angular/core';
import type { ChangeCategory, ErrataMode } from '../../../../core/models';
import { AcIcon } from '../../../../ui/icon/icon';
import { ErrataControls } from '../../../history/errata-controls/errata-controls';

@Component({
  selector: 'ac-card-forge-save-footer',
  imports: [AcIcon, ErrataControls],
  templateUrl: './card-forge-save-footer.html',
  styleUrl: './card-forge-save-footer.scss',
})
export class CardForgeSaveFooter {
  readonly level = input.required<1 | 2 | 3>();
  readonly saving = input(false);
  readonly disabled = input(false);
  readonly showErrata = input(false);
  readonly idPrefix = input('');

  readonly reason = model('');
  readonly category = model<ChangeCategory>('correction');
  readonly errataMode = model<ErrataMode>('auto');

  readonly save = output<void>();

  protected readonly reasonInputId = computed(() => `${this.idPrefix() || `cr-l${this.level()}`}-reason`);
}
