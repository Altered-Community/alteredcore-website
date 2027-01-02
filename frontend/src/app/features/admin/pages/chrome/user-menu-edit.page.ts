import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { CanComponentDeactivate } from '../../../../app.routes';
import { extractApiError } from '../../../../core/http/api-error';
import { AcButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminIconPicker, AdminPageHeader } from '../../ui';
import { createMenuEditState } from '../shared';

@Component({
  selector: 'app-admin-user-menu-edit-page',
  imports: [RouterLink, AdminPageHeader, AdminIconPicker, AcButton, AcIcon, AcTextValue],
  templateUrl: './user-menu-edit.page.html',
  styleUrl: './user-menu-edit.page.scss',
})
export class AdminUserMenuEditPage implements CanComponentDeactivate {
  private readonly api = inject(AdminApiService);

  protected readonly labelEn = signal('');
  protected readonly labelFr = signal('');
  protected readonly url = signal('');
  protected readonly icon = signal('');
  protected readonly sortOrder = signal(0);
  protected readonly adminOnly = signal(false);

  protected readonly edit = createMenuEditState({
    section: 'user-menu',
    backLink: '/admin/user-menu',
    snapshot: () =>
      JSON.stringify([
        this.labelEn(),
        this.labelFr(),
        this.url(),
        this.icon(),
        this.sortOrder(),
        this.adminOnly(),
      ]),
  });

  protected readonly pageTitle = computed(() =>
    this.edit.isNew()
      ? $localize`:@@admin.userMenu.newTitle:Ajouter un lien au menu utilisateur`
      : $localize`:@@admin.userMenu.editTitle:Modifier le lien du menu utilisateur`,
  );

  protected readonly urlPlaceholder = $localize`:@@admin.userMenu.urlPlaceholder:/pages/account ou https://…`;

  constructor() {
    this.edit.observeRouteId((editId, seq) => {
      this.resetForm();
      if (editId !== null) {
        void this.load(editId, seq);
      } else {
        this.edit.loading.set(false);
        void this.edit.applyDefaultSortOrder(seq, () => this.api.listUserMenuItems(), 10, (order) =>
          this.sortOrder.set(order),
        );
      }
    });
  }

  canDeactivate(): Promise<boolean> {
    return this.edit.canDeactivate();
  }

  private resetForm(): void {
    this.labelEn.set('');
    this.labelFr.set('');
    this.url.set('');
    this.icon.set('');
    this.sortOrder.set(0);
    this.adminOnly.set(false);
    this.edit.markClean();
  }

  private async load(id: number, seq: number): Promise<void> {
    this.edit.loading.set(true);
    this.edit.error.set(null);
    try {
      const res = await this.api.getUserMenuItem(id);
      if (!this.edit.isCurrentSeq(seq)) return;
      const item = res.item;
      this.labelEn.set(item.labelEn ?? '');
      this.labelFr.set(item.labelFr ?? '');
      this.url.set(item.url ?? '');
      this.icon.set(item.icon ?? '');
      this.sortOrder.set(item.sortOrder ?? 0);
      this.adminOnly.set(item.adminOnly);
      this.edit.markClean();
    } catch (err: unknown) {
      if (!this.edit.isCurrentSeq(seq)) return;
      this.edit.error.set(
        extractApiError(err, $localize`:@@admin.userMenu.loadOneError:Impossible de charger ce lien.`),
      );
    } finally {
      if (this.edit.isCurrentSeq(seq)) {
        this.edit.loading.set(false);
      }
    }
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.edit.canSave() || this.edit.saving()) return;

    const labelEn = this.labelEn().trim();
    if (!labelEn) {
      this.edit.error.set($localize`:@@admin.userMenu.labelEnRequired:Le libellé anglais est obligatoire.`);
      return;
    }

    const payload = {
      labelEn,
      labelFr: this.labelFr().trim(),
      url: this.url().trim(),
      icon: this.icon().trim(),
      sortOrder: this.sortOrder(),
      adminOnly: this.adminOnly(),
    };

    const id = this.edit.editingId();
    await this.edit.runSave(
      async () => {
        if (id !== null) {
          await this.api.updateUserMenuLink(id, payload);
        } else {
          await this.api.createUserMenuLink(payload);
        }
      },
      id !== null
        ? $localize`:@@admin.userMenu.updated:Lien mis à jour.`
        : $localize`:@@admin.userMenu.created:Lien ajouté.`,
      $localize`:@@admin.userMenu.saveError:Impossible d’enregistrer le lien.`,
    );
  }
}
