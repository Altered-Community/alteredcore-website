import { HttpClient } from '@angular/common/http';
import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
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
  imports: [RouterLink, AcButton, AcIcon],
  templateUrl: './ownership.page.html',
  styleUrl: './ownership.page.scss',
})
export class OwnershipPage implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly bootstrap = inject(SiteBootstrapService);
  protected readonly features = inject(FeatureAccess);

  protected readonly loading = signal(true);
  protected readonly summary = signal<OwnershipSummaryPayload | null>(null);

  ngOnInit(): void {
    void this.load();
  }

  private async load(): Promise<void> {
    this.loading.set(true);
    try {
      this.summary.set(await firstValueFrom(this.http.get<OwnershipSummaryPayload>(this.bootstrap.siteUrl('/api/ownership/summary'))));
    } catch {
      this.summary.set({ enabled: false, loggedIn: false, boosterCount: null, importUrl: '' });
    } finally {
      this.loading.set(false);
    }
  }
}
