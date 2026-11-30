import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { storedFlag } from '../../../core/stored-flag';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';

const STORAGE_KEY = 'bgatester';

@Component({
  selector: 'app-bgatester-page',
  imports: [RouterLink, AcButton, AcIcon],
  templateUrl: './bgatester.page.html',
  styleUrl: './bgatester.page.scss',
})
export class BgatesterPage {
  private readonly features = inject(FeatureAccess);
  protected readonly active = storedFlag(STORAGE_KEY, false);
  protected readonly decksAvailable = computed(() => this.features.isPageVisible('decks'));

  protected activate(): void {
    this.active.set(true);
  }

  protected deactivate(): void {
    this.active.set(false);
  }
}
