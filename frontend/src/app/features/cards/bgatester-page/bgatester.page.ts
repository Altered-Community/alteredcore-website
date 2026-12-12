import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { bgaTesterEnabled, setBgaTesterEnabled } from '../../shared/domain/formats';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';

@Component({
  selector: 'app-bgatester-page',
  imports: [RouterLink, AcButton, AcIcon],
  templateUrl: './bgatester.page.html',
  styleUrl: './bgatester.page.scss',
})
export class BgatesterPage {
  private readonly features = inject(FeatureAccess);
  protected readonly active = bgaTesterEnabled;
  protected readonly decksAvailable = computed(() => this.features.isPageVisible('decks'));

  protected activate(): void {
    setBgaTesterEnabled(true);
  }

  protected deactivate(): void {
    setBgaTesterEnabled(false);
  }
}
