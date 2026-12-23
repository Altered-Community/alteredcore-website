import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AcIcon } from '../../../../ui/icon';
import { AdminSessionService } from '../../core/admin-session.service';

@Component({
  selector: 'app-admin-feature-inactive-banner',
  imports: [RouterLink, AcIcon],
  templateUrl: './admin-feature-inactive-banner.html',
  styleUrl: './admin-feature-inactive-banner.scss',
})
export class AdminFeatureInactiveBanner {
  private readonly session = inject(AdminSessionService);

  readonly featureName = input.required<string>();
  readonly active = input<boolean>(true);

  protected readonly canManageFeatures = computed(() => this.session.hasSection('features'));
}
