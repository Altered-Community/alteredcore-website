import { Component, DestroyRef, computed, inject, viewChild } from '@angular/core';
import { AdminNavService, type CatalogTab } from '../../../core/admin-nav.service';
import { ReferentialStore } from '../../../core/referential.store';
import { ReleaseStatusService } from '../../../core/release-status.service';
import { AcIcon } from '@ac/ui/icon';
import { ReferentialHeaderActions } from '../../../ui/referential-header-actions/referential-header-actions';
import { CatalogArtistsTab } from '../catalog-artists-tab/catalog-artists-tab';
import { CatalogOrgsTab } from '../catalog-orgs-tab/catalog-orgs-tab';
import { CatalogSetsTab } from '../catalog-sets-tab/catalog-sets-tab';

@Component({
  selector: 'ac-catalog-section',
  imports: [AcIcon, CatalogArtistsTab, CatalogOrgsTab, CatalogSetsTab, ReferentialHeaderActions],
  templateUrl: './catalog-section.html',
  styleUrl: './catalog-section.scss',
})
export class CatalogSection {
  private readonly destroyRef = inject(DestroyRef);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  private readonly releaseStatus = inject(ReleaseStatusService);

  private readonly setsTab = viewChild(CatalogSetsTab);
  private readonly orgsTab = viewChild(CatalogOrgsTab);
  private readonly artistsTab = viewChild(CatalogArtistsTab);

  protected readonly catalogState = computed(() => this.nav.state().catalog);
  protected readonly activeTab = computed<CatalogTab>(() => this.catalogState().tab);
  protected readonly selectedItem = computed(() => this.catalogState().ref ?? '');
  protected readonly artistQuery = computed(() => this.catalogState().q);

  protected readonly canEdit = computed(() => !!this.store.context()?.sections.catalog.canEdit);
  protected readonly canDelete = computed(() => !!this.store.context()?.sections.catalog.canDelete);

  constructor() {
    void this.store.ensureReferentialsLoaded();
    void this.releaseStatus.refresh();

    // Register unsaved-changes guard for cross-section and cross-tab navigation (incl. browser back/forward).
    const unregister = this.nav.registerUnsavedGuard((next, current) => {
      if (current.section !== 'cardref-catalog') return true;
      if (next.section !== 'cardref-catalog') return this.canLeave();
      if (next.catalog.tab !== current.catalog.tab) return this.canLeave();
      return true;
    });
    this.destroyRef.onDestroy(unregister);

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (this.hasUnsavedChanges()) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    this.destroyRef.onDestroy(() => window.removeEventListener('beforeunload', onBeforeUnload));
  }

  hasUnsavedChanges(): boolean {
    switch (this.activeTab()) {
      case 'sets':
        return !!this.setsTab()?.dirty();
      case 'orgs':
        return !!this.orgsTab()?.dirty();
      case 'artists':
        return !!this.artistsTab()?.dirty();
    }
  }

  async canLeave(): Promise<boolean> {
    switch (this.activeTab()) {
      case 'sets':
        return this.setsTab() ? this.setsTab()!.canLeave() : true;
      case 'orgs':
        return this.orgsTab() ? this.orgsTab()!.canLeave() : true;
      case 'artists':
        return this.artistsTab() ? this.artistsTab()!.canLeave() : true;
    }
  }

  protected switchTab(tab: CatalogTab): void {
    if (this.activeTab() === tab) return;
    this.nav.openCatalog({ tab, ref: null, creating: false, q: tab === 'artists' ? this.artistQuery() : '' });
  }

  protected onSelectedItemChange(item: string): void {
    this.nav.runWithoutGuard(() => {
      this.nav.openCatalog({ ref: item || null, creating: false }, true);
    });
  }

  protected onArtistQueryChange(q: string): void {
    this.nav.runWithoutGuard(() => {
      this.nav.openCatalog({ q }, true);
    });
  }
}
