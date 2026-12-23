import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { extractApiError } from '../../../../core/http/api-error';
import { AcButton } from '../../../../ui/buttons';
import { AcIcon } from '../../../../ui/icon';
import { AdminApiService } from '../../core/admin-api.service';
import type { AdminUserMenuItem } from '../../core/admin.models';
import { AdminPageHeader } from '../../ui';
import {
  AdminMenuRowActions,
  type AdminMenuRowActionLabels,
  createMenuListState,
} from '../shared';

@Component({
  selector: 'app-admin-user-menu-list-page',
  imports: [RouterLink, AdminPageHeader, AdminMenuRowActions, AcButton, AcIcon],
  templateUrl: './user-menu-list.page.html',
  styleUrl: './user-menu-list.page.scss',
})
export class AdminUserMenuListPage {
  private readonly api = inject(AdminApiService);

  protected readonly list = createMenuListState<AdminUserMenuItem>({
    section: 'user-menu',
    listItems: () => this.api.listUserMenuItems(),
    toggleItem: (id) => this.api.toggleUserMenuItem(id),
    moveItem: (id, direction) => this.api.moveUserMenuItem(id, direction),
    deleteItem: (id) => this.api.deleteUserMenuItem(id),
    canDeleteItem: (item) => item.type !== 'system',
    errors: {
      load: $localize`:@@admin.userMenu.loadError:Impossible de charger le menu utilisateur.`,
      toggle: $localize`:@@admin.userMenu.toggleError:Impossible de modifier la visibilité.`,
      move: $localize`:@@admin.userMenu.moveError:Impossible de réordonner l’élément.`,
      delete: $localize`:@@admin.userMenu.deleteError:Impossible de supprimer l’élément.`,
    },
    deletedMessage: $localize`:@@admin.userMenu.deleted:Élément supprimé.`,
    deleteConfirm: {
      title: $localize`:@@admin.userMenu.deleteTitle:Supprimer l’élément`,
      message: (item) => {
        const label =
          item.type === 'separator'
            ? $localize`:@@admin.userMenu.separatorNoun:ce séparateur`
            : item.labelFr || item.labelEn || `#${item.id}`;
        return $localize`:@@admin.userMenu.deleteMessage:Supprimer « ${label}:label: » du menu utilisateur ?`;
      },
      confirmLabel: $localize`:@@admin.common.delete:Supprimer`,
    },
  });

  protected readonly pageTitle = $localize`:@@admin.userMenu.title:Menu utilisateur`;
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

  protected isAdminAudience(item: AdminUserMenuItem): boolean {
    return item.adminOnly || (item.type === 'system' && item.systemKey === 'admin');
  }

  protected isAllUsersAudience(item: AdminUserMenuItem): boolean {
    return item.type === 'system' && (item.systemKey === 'theme' || item.systemKey === 'language');
  }

  protected async addSeparator(): Promise<void> {
    if (!this.list.canCreate() || this.list.isBusy()) return;
    this.list.busyId.set(-1);
    this.list.error.set(null);
    try {
      await this.api.addUserMenuSeparator();
      const res = await this.api.listUserMenuItems();
      this.list.items.set(res.items ?? []);
      this.list.session.notify(
        $localize`:@@admin.userMenu.separatorAdded:Séparateur ajouté. Utilisez les flèches pour le positionner.`,
      );
    } catch (err: unknown) {
      this.list.error.set(
        extractApiError(err, $localize`:@@admin.userMenu.separatorError:Impossible d’ajouter un séparateur.`),
      );
    } finally {
      this.list.busyId.set(null);
    }
  }
}
