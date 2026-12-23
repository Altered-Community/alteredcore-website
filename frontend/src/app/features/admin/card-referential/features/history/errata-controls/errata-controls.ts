import { Component, input, model } from '@angular/core';
import type { ChangeCategory, ErrataMode } from '../../../core/models';

@Component({
  selector: 'ac-errata-controls',
  templateUrl: './errata-controls.html',
  styleUrl: './errata-controls.scss',
})
export class ErrataControls {
  readonly idPrefix = input.required<string>();
  readonly category = model.required<ChangeCategory>();
  readonly errataMode = model.required<ErrataMode>();
  readonly disabled = input<boolean>(false);

  protected onCategoryChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value as ChangeCategory;
    this.category.set(val);
  }

  protected onErrataModeChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value as ErrataMode;
    this.errataMode.set(val);
  }
}
