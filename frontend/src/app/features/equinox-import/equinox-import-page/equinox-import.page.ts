import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { EquinoxImport } from '../../decks/equinox/equinox-import';

@Component({
  selector: 'app-equinox-import-page',
  imports: [EquinoxImport],
  templateUrl: './equinox-import.page.html',
  styleUrl: './equinox-import.page.scss',
})
export class EquinoxImportPage {
  private readonly router = inject(Router);
  protected readonly auth = inject(AuthService);

  protected backToDecks(): void {
    void this.router.navigate(['/pages/decks']);
  }
}
