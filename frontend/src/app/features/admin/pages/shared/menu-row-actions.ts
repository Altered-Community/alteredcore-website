import { Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AcIconButton } from '../../../../ui/buttons';
import type { AdminMoveDirection } from '../../core/admin.models';

export interface AdminMenuRowActionLabels {
  show: string;
  hide: string;
  moveUp: string;
  moveDown: string;
  edit: string;
  delete: string;
}

@Component({
  selector: 'app-admin-menu-row-actions',
  imports: [RouterLink, AcIconButton],
  templateUrl: './menu-row-actions.html',
  styleUrl: './menu-row-actions.scss',
})
export class AdminMenuRowActions {
  readonly isVisible = input.required<boolean>();
  readonly showToggle = input.required<boolean>();
  readonly canEdit = input.required<boolean>();
  readonly canMoveUp = input.required<boolean>();
  readonly canMoveDown = input.required<boolean>();
  readonly showEditLink = input.required<boolean>();
  readonly editLink = input.required<(string | number)[]>();
  readonly showDelete = input.required<boolean>();
  readonly busy = input.required<boolean>();
  readonly labels = input.required<AdminMenuRowActionLabels>();

  readonly toggleVisible = output<void>();
  readonly move = output<AdminMoveDirection>();
  readonly remove = output<void>();
}
