import { Component, computed, inject } from '@angular/core';
import { AdminNavService } from '../../core/admin-nav.service';
import { ReferentialStore } from '../../core/referential.store';
import { ConfirmDialog } from '../../ui/confirm-dialog/confirm-dialog';
import { AcIcon } from '../../ui/icon/icon';
import { ToastService } from '../../ui/toast/toast.service';
import { CardsSection } from '../cards/cards-section/cards-section';
import { CatalogSection } from '../catalog/catalog-section/catalog-section';
import { EffectsSection } from '../effects/effects-section/effects-section';
import { HistorySection } from '../history/history-section/history-section';

@Component({
  selector: 'ac-cardref-admin',
  imports: [AcIcon, CardsSection, EffectsSection, CatalogSection, HistorySection, ConfirmDialog],
  templateUrl: './admin-shell.html',
  styleUrl: './admin-shell.scss',
})
export class AdminShell {
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  protected readonly toast = inject(ToastService);

  protected readonly section = computed(() => this.nav.state().section);

  constructor() {
    void this.store.init();
  }
}
