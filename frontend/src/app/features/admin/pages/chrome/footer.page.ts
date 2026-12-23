import { Component, computed, inject, signal, viewChild } from '@angular/core';
import type { CanComponentDeactivate } from '../../../../app.routes';
import { extractApiError } from '../../../../core/http/api-error';
import { AcIcon } from '../../../../ui/icon';
import { AcTabs, type AcTab } from '../../../../ui/nav';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminFooterColumnData, AdminFooterResponse } from '../../core/admin.models';
import { useUnsavedChangesGuard } from '../../core/unsaved-changes';
import { AdminPageHeader } from '../../ui';
import { FooterColumnsTab } from './footer/footer-columns-tab';
import { FooterGeneralTab } from './footer/footer-general-tab';
import { FooterLinksTab } from './footer/footer-links-tab';

type ColumnNum = AdminFooterColumnData['num'];
type ColumnTitlesMap = Record<ColumnNum, { titleEn: string; titleFr: string }>;

const COLUMN_NUMBERS: ColumnNum[] = [1, 2, 3, 4];

function emptyColumnTitles(): ColumnTitlesMap {
  return {
    1: { titleEn: '', titleFr: '' },
    2: { titleEn: '', titleFr: '' },
    3: { titleEn: '', titleFr: '' },
    4: { titleEn: '', titleFr: '' },
  };
}

@Component({
  selector: 'app-admin-footer-page',
  imports: [AdminPageHeader, AcTabs, AcIcon, FooterGeneralTab, FooterColumnsTab, FooterLinksTab],
  templateUrl: './footer.page.html',
})
export class AdminFooterPage implements CanComponentDeactivate {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly unsaved = useUnsavedChangesGuard(() => this.isDirty());

  private readonly generalTab = viewChild(FooterGeneralTab);
  private readonly columnsTab = viewChild(FooterColumnsTab);
  private readonly linksTab = viewChild(FooterLinksTab);

  protected readonly loading = signal(true);
  protected readonly loaded = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly activeTab = signal('text');
  protected readonly columnsTabMounted = signal(false);

  protected readonly initialTagline = signal<AdminFooterResponse['tagline']>({ en: '', fr: '' });
  protected readonly initialLegal = signal<AdminFooterResponse['legal']>({
    rightsEn: '',
    rightsFr: '',
    fanLabelEn: '',
    fanLabelFr: '',
    unofficialEn: '',
    unofficialFr: '',
  });
  protected readonly initialColumns = signal<AdminFooterColumnData[]>([]);
  protected readonly columnTitles = signal<ColumnTitlesMap>(emptyColumnTitles());

  protected readonly canEdit = computed(() => this.session.canEdit('footer'));
  protected readonly canCreate = computed(() => this.session.canCreate('footer'));
  protected readonly canDelete = computed(() => this.session.canDelete('footer'));

  protected readonly isDirty = computed(() => {
    if (this.loading() || !this.loaded()) return false;
    return (
      (this.generalTab()?.isDirty() ?? false) ||
      (this.columnsTab()?.isDirty() ?? false) ||
      (this.linksTab()?.isDirty() ?? false)
    );
  });

  protected readonly pageTitle = $localize`:@@admin.footerAdmin.title:Pied de page`;
  protected readonly tabsAriaLabel = $localize`:@@admin.footerAdmin.tabsAria:Sections du pied de page`;

  protected readonly tabs: AcTab[] = [
    { id: 'text', label: $localize`:@@admin.footerAdmin.tabText:Textes`, icon: 'text' },
    { id: 'columns', label: $localize`:@@admin.footerAdmin.tabColumns:Colonnes`, icon: 'columns-3' },
    { id: 'links', label: $localize`:@@admin.footerAdmin.tabLinks:Liens`, icon: 'link' },
  ];

  constructor() {
    void this.load();
  }

  canDeactivate(): Promise<boolean> {
    return this.unsaved.canDeactivate();
  }

  protected onTabChange(tab: string): void {
    this.activeTab.set(tab);
    if (tab === 'columns') {
      this.columnsTabMounted.set(true);
    }
  }

  protected onTitlesSaved(saved: { num: ColumnNum; titleEn: string; titleFr: string }[]): void {
    const next = emptyColumnTitles();
    for (const item of saved) {
      next[item.num] = { titleEn: item.titleEn, titleFr: item.titleFr };
    }
    this.columnTitles.set(next);
  }

  protected async load(): Promise<void> {
    this.loading.set(true);
    this.loaded.set(false);
    this.columnsTabMounted.set(false);
    this.error.set(null);
    try {
      const data = await this.api.getFooter();
      this.initialTagline.set({
        en: data.tagline?.en ?? '',
        fr: data.tagline?.fr ?? '',
      });
      this.initialLegal.set({
        rightsEn: data.legal?.rightsEn ?? '',
        rightsFr: data.legal?.rightsFr ?? '',
        fanLabelEn: data.legal?.fanLabelEn ?? '',
        fanLabelFr: data.legal?.fanLabelFr ?? '',
        unofficialEn: data.legal?.unofficialEn ?? '',
        unofficialFr: data.legal?.unofficialFr ?? '',
      });

      const byNum = new Map<ColumnNum, AdminFooterColumnData>();
      for (const col of data.columns ?? []) {
        byNum.set(col.num, col);
      }
      const normalized = COLUMN_NUMBERS.map(
        (num) =>
          byNum.get(num) ?? {
            num,
            titleEn: '',
            titleFr: '',
            contentEn: '',
            contentFr: '',
            links: [],
          },
      );
      this.initialColumns.set(normalized);

      const titles = emptyColumnTitles();
      for (const col of normalized) {
        titles[col.num] = { titleEn: col.titleEn, titleFr: col.titleFr };
      }
      this.columnTitles.set(titles);
      this.loaded.set(true);
    } catch (err: unknown) {
      this.error.set(
        extractApiError(err, $localize`:@@admin.footerAdmin.loadError:Impossible de charger le pied de page.`),
      );
    } finally {
      this.loading.set(false);
    }
  }
}
