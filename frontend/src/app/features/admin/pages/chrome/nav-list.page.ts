import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AcButton } from '../../../../ui/buttons';
import { AcIcon } from '../../../../ui/icon';
import { AdminApiService } from '../../core/admin-api.service';
import type { AdminNavItem } from '../../core/admin.models';
import { AdminPageHeader } from '../../ui';
import {
  AdminMenuRowActions,
  type AdminMenuRowActionLabels,
  createMenuListState,
} from '../shared';

interface NavDisplayRow {
  item: AdminNavItem;
  depth: number;
  canMoveUp: boolean;
  canMoveDown: boolean;
}

@Component({
  selector: 'app-admin-nav-list-page',
  imports: [RouterLink, AdminPageHeader, AdminMenuRowActions, AcButton, AcIcon],
  templateUrl: './nav-list.page.html',
  styleUrl: './nav-list.page.scss',
})
export class AdminNavListPage {
  private readonly api = inject(AdminApiService);

  protected readonly list = createMenuListState<AdminNavItem>({
    section: 'nav',
    listItems: () => this.api.listNavItems(),
    toggleItem: (id) => this.api.toggleNavItem(id),
    moveItem: (id, direction) => this.api.moveNavItem(id, direction),
    deleteItem: (id) => this.api.deleteNavItem(id),
    canDeleteItem: (item) => !item.isSidebarToggle,
    errors: {
      load: $localize`:@@admin.navAdmin.loadError:Impossible de charger les éléments de navigation.`,
      toggle: $localize`:@@admin.navAdmin.toggleError:Impossible de modifier la visibilité.`,
      move: $localize`:@@admin.navAdmin.moveError:Impossible de réordonner l’élément.`,
      delete: $localize`:@@admin.navAdmin.deleteError:Impossible de supprimer l’élément.`,
    },
    deletedMessage: $localize`:@@admin.navAdmin.deleted:Élément supprimé.`,
    deleteConfirm: {
      title: $localize`:@@admin.navAdmin.deleteTitle:Supprimer l’élément`,
      message: (item) => {
        const label = item.labelFr || item.labelEn || `#${item.id}`;
        return $localize`:@@admin.navAdmin.deleteMessage:Supprimer l’élément de navigation « ${label}:label: » ?`;
      },
      confirmLabel: $localize`:@@admin.common.delete:Supprimer`,
    },
  });

  protected readonly pageTitle = $localize`:@@admin.navAdmin.title:Navigation`;
  protected readonly actionLabels: AdminMenuRowActionLabels = {
    moveUp: $localize`:@@admin.common.moveUp:Monter`,
    moveDown: $localize`:@@admin.common.moveDown:Descendre`,
    edit: $localize`:@@admin.common.edit:Modifier`,
    delete: $localize`:@@admin.common.delete:Supprimer`,
    hide: $localize`:@@admin.common.hide:Masquer`,
    show: $localize`:@@admin.common.show:Afficher`,
  };

  protected readonly rows = computed<NavDisplayRow[]>(() => {
    const all = this.list.items();
    const topLevel: AdminNavItem[] = [];
    const byParent = new Map<number, AdminNavItem[]>();

    for (const item of all) {
      if (item.parentId === null) {
        topLevel.push(item);
      } else {
        const children = byParent.get(item.parentId) ?? [];
        children.push(item);
        byParent.set(item.parentId, children);
      }
    }

    const ordered: { item: AdminNavItem; depth: number }[] = [];
    const topIds = new Set<number>();
    for (const parent of topLevel) {
      topIds.add(parent.id);
      ordered.push({ item: parent, depth: 0 });
      for (const child of byParent.get(parent.id) ?? []) {
        ordered.push({ item: child, depth: 1 });
      }
    }

    for (const [pid, children] of byParent.entries()) {
      if (!topIds.has(pid)) {
        for (const child of children) {
          ordered.push({ item: child, depth: 1 });
        }
      }
    }

    const groupTotals = new Map<string, number>();
    const groupPos = new Map<number, number>();
    for (const entry of ordered) {
      const key = entry.item.parentId === null ? 'root' : `p-${entry.item.parentId}`;
      const pos = groupTotals.get(key) ?? 0;
      groupPos.set(entry.item.id, pos);
      groupTotals.set(key, pos + 1);
    }

    return ordered.map(({ item, depth }) => {
      const key = item.parentId === null ? 'root' : `p-${item.parentId}`;
      const pos = groupPos.get(item.id) ?? 0;
      const total = groupTotals.get(key) ?? 1;
      return {
        item,
        depth,
        canMoveUp: pos > 0,
        canMoveDown: pos < total - 1,
      };
    });
  });

  constructor() {
    void this.list.load();
  }

  protected isSeparator(item: AdminNavItem): boolean {
    return item.itemType === 'separator' || item.isSeparator;
  }

  protected isSectionHeader(item: AdminNavItem): boolean {
    return item.itemType === 'section_header' || item.isSectionHeader;
  }
}
