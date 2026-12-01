import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { OwnershipApiService } from '../../shared/domain/ownership-api.service';
import { OwnershipSubnav } from '../ownership-subnav/ownership-subnav';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';

interface OwnershipSummaryPayload {
  enabled: boolean;
  loggedIn: boolean;
  boosterCount: number | null;
  importUrl: string;
}

@Component({
  selector: 'app-ownership-page',
  imports: [RouterLink, AcButton, AcIcon, OwnershipSubnav],
  templateUrl: './ownership.page.html',
  styleUrl: './ownership.page.scss',
})
export class OwnershipPage implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly ownershipApi = inject(OwnershipApiService);
  private readonly bootstrap = inject(SiteBootstrapService);
  protected readonly features = inject(FeatureAccess);

  protected readonly loading = signal(true);
  protected readonly summary = signal<OwnershipSummaryPayload | null>(null);

  ngOnInit(): void {
    void this.load();
  }

  private async load(): Promise<void> {
    this.loading.set(true);
    const enabled = this.bootstrap.flags().ownershipActive && !!this.ownershipApi.baseUrl;
    const loggedIn = this.auth.isLoggedIn();
    const importUrl = this.bootstrap.ownershipWebUrl();
    let boosterCount: number | null = null;
    if (enabled && loggedIn) {
      try {
        const list = await firstValueFrom(this.ownershipApi.listBoosters());
        boosterCount = list.reduce((sum, b) => sum + (Number(b.quantity) || 0), 0);
      } catch {
        boosterCount = null;
      }
    }
    this.summary.set({ enabled, loggedIn, boosterCount, importUrl });
    this.loading.set(false);
  }
}
