import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, of } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { AcOverlayService } from '../../../ui/overlay';
import { EquinoxImport } from '../../decks/equinox/equinox-import';
import { openConfirm } from '../../shared/confirm/confirm.overlay';

@Component({
  selector: 'app-equinox-import-page',
  imports: [EquinoxImport],
  templateUrl: './equinox-import.page.html',
  styleUrl: './equinox-import.page.scss',
})
export class EquinoxImportPage {
  private readonly router = inject(Router);
  private readonly features = inject(FeatureAccess);
  private readonly overlay = inject(AcOverlayService);
  protected readonly auth = inject(AuthService);
  protected readonly importBusy = signal(false);

  canDeactivate(): Observable<boolean> {
    if (!this.importBusy()) return of(true);
    return openConfirm(this.overlay, {
      title: $localize`:@@decks.equinox.leaveTitle:Quitter l’import en cours ?`,
      message: $localize`:@@decks.equinox.leaveMessage:Un import est en cours. Si vous quittez cette page, l’import sera interrompu.`,
      confirmLabel: $localize`:@@common.leave:Quitter`,
      icon: 'triangle-alert',
      danger: true,
    });
  }

  protected backToDecks(): void {
    void this.router.navigate([this.features.isPageVisible('decks') ? '/pages/decks' : '/']);
  }
}
