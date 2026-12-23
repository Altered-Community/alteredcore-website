import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AcButton } from '../../../../ui/buttons';
import { AcIcon, type AcIconName } from '../../../../ui/icon';

@Component({
  selector: 'app-admin-page-header',
  imports: [RouterLink, AcIcon, AcButton],
  templateUrl: './admin-page-header.html',
  styleUrl: './admin-page-header.scss',
})
export class AdminPageHeader {
  readonly title = input.required<string>();
  readonly icon = input<AcIconName | string | null>(null);
  readonly subtitle = input<string | null>(null);
  readonly count = input<number | null>(null);
  readonly backLink = input<string | string[] | null>(null);
  readonly backLabel = input<string>($localize`:@@admin.common.back:Retour`);
}
