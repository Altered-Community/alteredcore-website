import { Component, ViewEncapsulation, effect, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AcIcon } from '@ac/ui/icon';
import { AdminSessionService } from '../../core/admin-session.service';
import { AdminNavService } from '../core/admin-nav.service';
import { ReferentialStore } from '../core/referential.store';

@Component({
  selector: 'app-cardref-host',
  imports: [AcIcon, RouterOutlet],
  templateUrl: './cardref-host.html',
  styleUrl: './cardref-host.scss',
  // Load shared CardRef layout helpers once for the whole feature subtree (scoped under .cr-admin-root).
  // eslint-disable-next-line @angular-eslint/use-component-view-encapsulation
  encapsulation: ViewEncapsulation.None,
})
export class CardRefHostComponent {
  protected readonly store = inject(ReferentialStore);
  private readonly adminSession = inject(AdminSessionService, { optional: true });
  // Eagerly instantiate AdminNavService so router NavigationEnd events stay synced across all child routes.
  protected readonly nav = inject(AdminNavService);

  private lastPreviewGroupId: number | null | undefined = undefined;

  constructor() {
    void this.store.init();
    if (this.adminSession) {
      effect(() => {
        const previewGroupId = this.adminSession!.preview()?.activeGroupId ?? null;
        if (this.lastPreviewGroupId !== undefined && this.lastPreviewGroupId !== previewGroupId) {
          void this.store.init();
        }
        this.lastPreviewGroupId = previewGroupId;
      });
    }
  }
}
