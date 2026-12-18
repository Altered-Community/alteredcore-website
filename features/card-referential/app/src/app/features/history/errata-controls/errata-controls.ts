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
}
