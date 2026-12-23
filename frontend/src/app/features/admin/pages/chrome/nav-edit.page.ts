import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { CanComponentDeactivate } from '../../../../app.routes';
import { extractApiError } from '../../../../core/http/api-error';
import { AcButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AdminApiService } from '../../core/admin-api.service';
import type { AdminMenuItemType, AdminNavItem } from '../../core/admin.models';
import { AdminIconPicker, AdminPageHeader } from '../../ui';
import { createMenuEditState, resolveMenuItemType } from '../shared';

@Component({
  selector: 'app-admin-nav-edit-page',
  imports: [RouterLink, AdminPageHeader, AdminIconPicker, AcButton, AcIcon, AcTextValue],
  templateUrl: './nav-edit.page.html',
  styleUrl: './nav-edit.page.scss',
})
export class AdminNavEditPage implements CanComponentDeactivate {
  private readonly api = inject(AdminApiService);

  protected readonly topLevelParents = signal<AdminNavItem[]>([]);

  protected readonly itemType = signal<AdminMenuItemType>('link');
  protected readonly parentId = signal<number | null>(null);
  protected readonly labelEn = signal('');
  protected readonly labelFr = signal('');
  protected readonly descriptionEn = signal('');
  protected readonly descriptionFr = signal('');
  protected readonly url = signal('#');
  protected readonly icon = signal('link');
  protected readonly sortOrder = signal(0);
  protected readonly isVisible = signal(true);
  protected readonly isIframe = signal(false);
  protected readonly isBlank = signal(false);
  protected readonly isFullwidth = signal(false);
  protected readonly hideLabel = signal(false);
  protected readonly isSidebarToggle = signal(false);

  protected readonly edit = createMenuEditState({
    section: 'nav',
    backLink: '/admin/nav',
    snapshot: () =>
      JSON.stringify([
        this.itemType(),
        this.parentId(),
        this.labelEn(),
        this.labelFr(),
        this.descriptionEn(),
        this.descriptionFr(),
        this.url(),
        this.icon(),
        this.sortOrder(),
        this.isVisible(),
        this.isIframe(),
        this.isBlank(),
        this.isFullwidth(),
        this.hideLabel(),
        this.isSidebarToggle(),
      ]),
  });

  protected readonly pageTitle = computed(() =>
    this.edit.isNew()
      ? $localize`:@@admin.navAdmin.newTitle:Ajouter un élément de navigation`
      : $localize`:@@admin.navAdmin.editTitle:Modifier l’élément de navigation`,
  );

  protected readonly urlPlaceholder = $localize`:@@admin.navAdmin.urlPlaceholder:/pages/cards ou https://… (# pour un menu déroulant)`;

  constructor() {
    this.edit.observeRouteId((editId, seq) => {
      this.resetForm();
      void this.load(editId, seq);
    });
  }

  canDeactivate(): Promise<boolean> {
    return this.edit.canDeactivate();
  }

  private resetForm(): void {
    this.itemType.set('link');
    this.parentId.set(null);
    this.labelEn.set('');
    this.labelFr.set('');
    this.descriptionEn.set('');
    this.descriptionFr.set('');
    this.url.set('#');
    this.icon.set('link');
    this.sortOrder.set(0);
    this.isVisible.set(true);
    this.isIframe.set(false);
    this.isBlank.set(false);
    this.isFullwidth.set(false);
    this.hideLabel.set(false);
    this.isSidebarToggle.set(false);
    this.edit.markClean();
  }

  private async load(id: number | null, seq: number): Promise<void> {
    this.edit.loading.set(true);
    this.edit.error.set(null);
    try {
      const [listRes, itemRes] = await Promise.all([
        this.api.listNavItems(),
        id !== null ? this.api.getNavItem(id) : Promise.resolve(null),
      ]);
      if (!this.edit.isCurrentSeq(seq)) return;
      const all = listRes.items ?? [];
      this.topLevelParents.set(all.filter((row) => row.parentId === null && row.id !== id));

      if (itemRes) {
        const item = itemRes.item;
        this.itemType.set(resolveMenuItemType(item));
        this.parentId.set(item.parentId);
        this.labelEn.set(item.labelEn ?? '');
        this.labelFr.set(item.labelFr ?? '');
        this.descriptionEn.set(item.descriptionEn ?? '');
        this.descriptionFr.set(item.descriptionFr ?? '');
        this.url.set(item.url ?? '#');
        this.icon.set(item.icon ?? '');
        this.sortOrder.set(item.sortOrder ?? 0);
        this.isVisible.set(item.isVisible);
        this.isIframe.set(item.isIframe);
        this.isBlank.set(item.isBlank);
        this.isFullwidth.set(item.isFullwidth);
        this.hideLabel.set(item.hideLabel);
        this.isSidebarToggle.set(item.isSidebarToggle);
      } else {
        const maxOrder = all.reduce((max, row) => Math.max(max, row.sortOrder), 0);
        this.sortOrder.set(maxOrder + 1);
        this.isVisible.set(this.edit.canPublish());
      }
      this.edit.markClean();
    } catch (err: unknown) {
      if (!this.edit.isCurrentSeq(seq)) return;
      this.edit.error.set(
        extractApiError(err, $localize`:@@admin.navAdmin.loadOneError:Impossible de charger cet élément de navigation.`),
      );
    } finally {
      if (this.edit.isCurrentSeq(seq)) {
        this.edit.loading.set(false);
      }
    }
  }

  protected onTypeChange(type: AdminMenuItemType): void {
    this.itemType.set(type);
  }

  protected onParentChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    this.parentId.set(val ? Number(val) : null);
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.edit.canSave() || this.edit.saving()) return;

    const type = this.itemType();
    const isSep = type === 'separator';
    const isHdr = type === 'section_header';
    const labelEn = this.labelEn().trim();
    const labelFr = this.labelFr().trim();

    if (!isSep && (!labelEn || !labelFr)) {
      this.edit.error.set($localize`:@@admin.navAdmin.labelsRequired:Les libellés anglais et français sont obligatoires.`);
      return;
    }

    const payload = {
      parentId: this.parentId(),
      itemType: type,
      labelEn: isSep ? '' : labelEn,
      labelFr: isSep ? '' : labelFr,
      descriptionEn: isSep || isHdr ? '' : this.descriptionEn().trim().slice(0, 160),
      descriptionFr: isSep || isHdr ? '' : this.descriptionFr().trim().slice(0, 160),
      url: isSep || isHdr || this.isSidebarToggle() ? '#' : this.url().trim(),
      icon: this.icon().trim(),
      sortOrder: this.sortOrder(),
      isVisible: this.edit.canPublish() ? this.isVisible() : false,
      isIframe: isSep || isHdr ? false : this.isIframe(),
      isBlank: isSep || isHdr ? false : this.isBlank(),
      isFullwidth: isSep || isHdr ? false : this.isFullwidth(),
      hideLabel: isSep ? false : this.hideLabel(),
    };

    const id = this.edit.editingId();
    await this.edit.runSave(
      async () => {
        if (id !== null) {
          await this.api.updateNavItem(id, payload);
        } else {
          await this.api.createNavItem(payload);
        }
      },
      id !== null
        ? $localize`:@@admin.navAdmin.updated:Élément mis à jour.`
        : $localize`:@@admin.navAdmin.created:Élément ajouté.`,
      $localize`:@@admin.navAdmin.saveError:Impossible d’enregistrer l’élément de navigation.`,
    );
  }
}
