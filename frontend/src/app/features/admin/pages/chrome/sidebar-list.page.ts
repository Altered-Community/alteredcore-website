import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AcButton } from '../../../../ui/buttons';
import { AcIcon } from '../../../../ui/icon';
import { AdminApiService } from '../../core/admin-api.service';
import type { AdminSidebarItem } from '../../core/admin.models';
import { AdminPageHeader } from '../../ui';
import {
  AdminMenuRowActions,
  type AdminMenuRowActionLabels,
  createMenuListState,
} from '../shared';

@Component({
  selector: 'app-admin-sidebar-list-page',
  imports: [RouterLink, AdminPageHeader, AdminMenuRowActions, AcButton, AcIcon],
  templateUrl: './sidebar-list.page.html',
  styleUrl: './sidebar-list.page.scss',
})
export class AdminSidebarListPage {
  private readonly api = inject(AdminApiService);

  protected readonly list = createMenuListState<AdminSidebarItem>({
    section: 'sidebar',
    listItems: () => this.api.listSidebarItems(),
    toggleItem: (id) => this.api.toggleSidebarItem(id),
    moveItem: (id, direction) => this.api.moveSidebarItem(id, direction),
    deleteItem: (id) => this.api.deleteSidebarItem(id),
    canToggle: (item) => !this.isSeparator(item),
    errors: {
      load: $localize`:@@admin.sidebarAdmin.loadError:Impossible de charger la barre latérale.`,
      toggle: $localize`:@@admin.sidebarAdmin.toggleError:Impossible de modifier la visibilité.`,
      move: $localize`:@@admin.sidebarAdmin.moveError:Impossible de réordonner l’élément.`,
      delete: $localize`:@@admin.sidebarAdmin.deleteError:Impossible de supprimer l’élément.`,
    },
    deletedMessage: $localize`:@@admin.sidebarAdmin.deleted:Élément supprimé.`,
    deleteConfirm: {
      title: $localize`:@@admin.sidebarAdmin.deleteTitle:Supprimer l’élément`,
      message: (item) => {
        const label = item.labelFr || item.labelEn || `#${item.id}`;
        return $localize`:@@admin.sidebarAdmin.deleteMessage:Supprimer l’élément de barre latérale « ${label}:label: » ?`;
      },
      confirmLabel: $localize`:@@admin.common.delete:Supprimer`,
    },
  });

  protected readonly pageTitle = $localize`:@@admin.sidebarAdmin.title:Barre latérale`;
  protected readonly actionLabels: AdminMenuRowActionLabels = {
    moveUp: $localize`:@@admin.common.moveUp:Monter`,
    moveDown: $localize`:@@admin.common.moveDown:Descendre`,
    edit: $localize`:@@admin.common.edit:Modifier`,
    delete: $localize`:@@admin.common.delete:Supprimer`,
    hide: $localize`:@@admin.common.hide:Masquer`,
    show: $localize`:@@admin.common.show:Afficher`,
  };

  constructor() {
    void this.list.load();
  }

  protected isSeparator(item: AdminSidebarItem): boolean {
    return item.itemType === 'separator' || item.isSeparator;
  }

  protected isSectionHeader(item: AdminSidebarItem): boolean {
    return item.itemType === 'section_header' || item.isSectionHeader;
  }
}
