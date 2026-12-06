import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { OwnershipApiService } from '../../shared/domain/ownership-api.service';
import { OwnershipSubnav } from '../ownership-subnav/ownership-subnav';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';

@Component({
  selector: 'app-ownership-page',
  imports: [RouterLink, AcButton, AcIcon, OwnershipSubnav],
  templateUrl: './ownership.page.html',
  styleUrl: './ownership.page.scss',
})
export class OwnershipPage {
  protected readonly auth = inject(AuthService);
  private readonly ownershipApi = inject(OwnershipApiService);
  private readonly bootstrap = inject(SiteBootstrapService);
  protected readonly features = inject(FeatureAccess);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly isLoggedIn = this.auth.isLoggedIn;
  protected readonly ownedEnabled = computed(() => this.features.canUse('ownership', 'ownership'));
  protected readonly importUrl = computed(() => this.bootstrap.ownershipWebUrl());
  protected readonly boosterCount = signal<number | null>(null);
  private loadToken = 0;

  constructor() {
    effect(() => {
      const enabled = this.ownedEnabled();
      const loggedIn = this.isLoggedIn();
      const boostersVisible = this.features.isPageVisible('boosters');
      if (!enabled || !loggedIn || !boostersVisible) {
        this.loadToken++;
        this.boosterCount.set(null);
        return;
      }
      untracked(() => void this.loadBoosterCount());
    });
    this.destroyRef.onDestroy(() => {
      this.loadToken++;
    });
  }

  private async loadBoosterCount(): Promise<void> {
    const token = ++this.loadToken;
    try {
      const list = await firstValueFrom(this.ownershipApi.listBoosters());
      if (token !== this.loadToken || this.destroyRef.destroyed) return;
      this.boosterCount.set(list.reduce((sum, b) => sum + (Number(b.quantity) || 0), 0));
    } catch {
      if (token !== this.loadToken || this.destroyRef.destroyed) return;
      this.boosterCount.set(null);
    }
  }
}
