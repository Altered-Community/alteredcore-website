import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { CanComponentDeactivate } from '../../../../app.routes';
import { extractApiError } from '../../../../core/http/api-error';
import { AcButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AdminApiService } from '../../core/admin-api.service';
import type { AdminMenuItemType } from '../../core/admin.models';
import { AdminIconPicker, AdminPageHeader } from '../../ui';
import { createMenuEditState, resolveMenuItemType } from '../shared';

@Component({
  selector: 'app-admin-sidebar-edit-page',
  imports: [RouterLink, AdminPageHeader, AdminIconPicker, AcButton, AcIcon, AcTextValue],
  templateUrl: './sidebar-edit.page.html',
  styleUrl: './sidebar-edit.page.scss',
})
export class AdminSidebarEditPage implements CanComponentDeactivate {
  private readonly api = inject(AdminApiService);

  protected readonly itemType = signal<AdminMenuItemType>('link');
  protected readonly labelEn = signal('');
  protected readonly labelFr = signal('');
  protected readonly url = signal('#');
  protected readonly icon = signal('');
  protected readonly sortOrder = signal(0);
  protected readonly isVisible = signal(true);
  protected readonly isBlank = signal(false);

  protected readonly edit = createMenuEditState({
    section: 'sidebar',
    backLink: '/admin/sidebar',
    snapshot: () =>
      JSON.stringify([
        this.itemType(),
        this.labelEn(),
        this.labelFr(),
        this.url(),
        this.icon(),
        this.sortOrder(),
        this.isVisible(),
        this.isBlank(),
      ]),
  });

  protected readonly pageTitle = computed(() =>
    this.edit.isNew()
      ? $localize`:@@admin.sidebarAdmin.newTitle:Ajouter un élément de barre latérale`
      : $localize`:@@admin.sidebarAdmin.editTitle:Modifier l’élément de barre latérale`,
  );

  protected readonly urlPlaceholder = $localize`:@@admin.sidebarAdmin.urlPlaceholder:/pages/cards ou https://…`;

  constructor() {
    this.edit.observeRouteId((editId, seq) => {
      this.resetForm();
      if (editId !== null) {
        void this.load(editId, seq);
      } else {
        this.edit.loading.set(false);
        this.isVisible.set(this.edit.canPublish());
        this.edit.markClean();
        void this.edit.applyDefaultSortOrder(seq, () => this.api.listSidebarItems(), 1, (order) =>
          this.sortOrder.set(order),
        );
      }
    });
  }

  canDeactivate(): Promise<boolean> {
    return this.edit.canDeactivate();
  }

  private resetForm(): void {
    this.itemType.set('link');
    this.labelEn.set('');
    this.labelFr.set('');
    this.url.set('#');
    this.icon.set('');
    this.sortOrder.set(0);
    this.isVisible.set(true);
    this.isBlank.set(false);
    this.edit.markClean();
  }

  private async load(id: number, seq: number): Promise<void> {
    this.edit.loading.set(true);
    this.edit.error.set(null);
    try {
      const res = await this.api.getSidebarItem(id);
      if (!this.edit.isCurrentSeq(seq)) return;
      const item = res.item;
      this.itemType.set(resolveMenuItemType(item));
      this.labelEn.set(item.labelEn ?? '');
      this.labelFr.set(item.labelFr ?? '');
      this.url.set(item.url ?? '#');
      this.icon.set(item.icon ?? '');
      this.sortOrder.set(item.sortOrder ?? 0);
      this.isVisible.set(item.isVisible);
      this.isBlank.set(item.isBlank);
      this.edit.markClean();
    } catch (err: unknown) {
      if (!this.edit.isCurrentSeq(seq)) return;
      this.edit.error.set(
        extractApiError(err, $localize`:@@admin.sidebarAdmin.loadOneError:Impossible de charger cet élément.`),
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

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.edit.canSave() || this.edit.saving()) return;

    const type = this.itemType();
    const isSep = type === 'separator';
    const isHdr = type === 'section_header';
    const labelEn = this.labelEn().trim();
    const labelFr = this.labelFr().trim();

    if (!isSep && (!labelEn || !labelFr)) {
      this.edit.error.set(
        $localize`:@@admin.sidebarAdmin.labelsRequired:Les libellés anglais et français sont obligatoires.`,
      );
      return;
    }

    const payload = {
      itemType: type,
      labelEn: isSep ? '' : labelEn,
      labelFr: isSep ? '' : labelFr,
      url: isSep || isHdr ? '#' : this.url().trim() || '#',
      icon: isSep || isHdr ? '' : this.icon().trim(),
      sortOrder: this.sortOrder(),
      isVisible: this.edit.canPublish() ? this.isVisible() : false,
      isBlank: isSep || isHdr ? false : this.isBlank(),
    };

    const id = this.edit.editingId();
    await this.edit.runSave(
      async () => {
        if (id !== null) {
          await this.api.updateSidebarItem(id, payload);
        } else {
          await this.api.createSidebarItem(payload);
        }
      },
      id !== null
        ? $localize`:@@admin.sidebarAdmin.updated:Élément mis à jour.`
        : $localize`:@@admin.sidebarAdmin.created:Élément ajouté.`,
      $localize`:@@admin.sidebarAdmin.saveError:Impossible d’enregistrer l’élément.`,
    );
  }
}
