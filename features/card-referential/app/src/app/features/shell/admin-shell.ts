import { Component, computed, inject } from '@angular/core';
import { AdminNavService } from '../../core/admin-nav.service';
import type { AdminSectionSlug } from '../../core/models';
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

  protected readonly resolvedSection = computed<AdminSectionSlug | null>(() => {
    const sections = this.store.context()?.sections;
    if (!sections) return null;
    const requested = this.nav.state().section;
    const canAccess = (slug: AdminSectionSlug): boolean => {
      switch (slug) {
        case 'cardref-cards':
          return !!sections.cards?.access;
        case 'cardref-effects':
          return !!sections.effects?.access;
        case 'cardref-catalog':
          return !!sections.catalog?.access;
        case 'cardref-history':
          return !!sections.history?.access;
      }
    };
    if (canAccess(requested)) return requested;
    for (const candidate of ['cardref-cards', 'cardref-history', 'cardref-effects', 'cardref-catalog'] as const) {
      if (canAccess(candidate)) return candidate;
    }
    return null;
  });

  constructor() {
    void this.store.init();
  }
}
