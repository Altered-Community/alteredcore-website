import { Component, computed, inject } from '@angular/core';
import { AdminNavService } from '../../core/admin-nav.service';
import type { AdminContext, AdminSectionSlug } from '../../core/models';
import { ReferentialStore } from '../../core/referential.store';
import { ConfirmDialog } from '../../ui/confirm-dialog/confirm-dialog';
import { AcIcon } from '../../ui/icon/icon';
import { ToastService } from '../../ui/toast/toast.service';
import { BanlistsSection } from '../banlists/banlists-section/banlists-section';
import { CardsSection } from '../cards/cards-section/cards-section';
import { CatalogSection } from '../catalog/catalog-section/catalog-section';
import { EffectsSection } from '../effects/effects-section/effects-section';
import { FormatsSection } from '../formats/formats-section/formats-section';
import { HistorySection } from '../history/history-section/history-section';
import { LoreSection } from '../lore/lore-section/lore-section';
import { ReleasesSection } from '../releases/releases-section/releases-section';
import { RulingsSection } from '../rulings/rulings-section/rulings-section';
import { SearchIndexSection } from '../search-index/search-index-section/search-index-section';

const SECTION_TO_PERM_KEY: Record<AdminSectionSlug, keyof AdminContext['sections']> = {
  'cardref-cards': 'cards',
  'cardref-effects': 'effects',
  'cardref-catalog': 'catalog',
  'cardref-lore': 'lore',
  'cardref-rulings': 'rulings',
  'cardref-history': 'history',
  'cardref-releases': 'releases',
  'cardref-index': 'index',
  'cardref-formats': 'formats',
  'cardref-banlists': 'banlists',
};

const SECTION_FALLBACK_ORDER: readonly AdminSectionSlug[] = [
  'cardref-cards',
  'cardref-history',
  'cardref-releases',
  'cardref-effects',
  'cardref-catalog',
  'cardref-lore',
  'cardref-rulings',
  'cardref-index',
  'cardref-formats',
  'cardref-banlists',
];

@Component({
  selector: 'ac-cardref-admin',
  imports: [
    AcIcon,
    BanlistsSection,
    CardsSection,
    CatalogSection,
    ConfirmDialog,
    EffectsSection,
    FormatsSection,
    HistorySection,
    LoreSection,
    ReleasesSection,
    RulingsSection,
    SearchIndexSection,
  ],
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
    const canAccess = (slug: AdminSectionSlug): boolean => !!sections[SECTION_TO_PERM_KEY[slug]]?.access;
    const requested = this.nav.state().section;
    if (canAccess(requested)) return requested;
    return SECTION_FALLBACK_ORDER.find(canAccess) ?? null;
  });

  constructor() {
    void this.store.init();
  }
}
