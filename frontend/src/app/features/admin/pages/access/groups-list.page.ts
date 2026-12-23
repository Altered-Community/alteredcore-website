import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { extractApiError } from '../../../../core/http/api-error';
import { AcButton, AcIconButton } from '../../../../ui/buttons';
import { AcIcon } from '../../../../ui/icon';
import { AcOverlayService } from '../../../../ui/overlay';
import { openConfirm } from '../../../shared/confirm/confirm.overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminGroupListItem } from '../../core/admin.models';
import { AdminPageHeader } from '../../ui';

@Component({
  selector: 'app-admin-groups-list-page',
  imports: [RouterLink, AcButton, AcIconButton, AcIcon, AdminPageHeader],
  templateUrl: './groups-list.page.html',
  styleUrl: './groups-list.page.scss',
})
export class AdminGroupsListPage {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly overlay = inject(AcOverlayService);

  protected readonly items = signal<AdminGroupListItem[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly busyId = signal<number | null>(null);

  protected readonly canCreate = computed(() => this.session.canCreate('groups'));
  protected readonly canEdit = computed(() => this.session.canEdit('groups'));
  protected readonly canDelete = computed(() => this.session.canDelete('groups'));

  protected readonly pageTitle = $localize`:@@admin.groups.listTitle:Groupes`;
  protected readonly editLabel = $localize`:@@admin.groups.editAction:Modifier le groupe`;
  protected readonly deleteLabel = $localize`:@@admin.groups.deleteAction:Supprimer le groupe`;
  protected readonly deleteBlockedHint = $localize`:@@admin.groups.deleteBlockedHint:Impossible de supprimer : ce groupe contient encore des utilisateurs`;

  private loadSeq = 0;

  constructor() {
    void this.load();
  }

  protected async load(): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.listGroups();
      if (seq !== this.loadSeq) return;
      this.items.set(res.items);
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.error.set(
        extractApiError(err, $localize`:@@admin.groups.loadError:Impossible de charger les groupes.`),
      );
    } finally {
      if (seq === this.loadSeq) {
        this.loading.set(false);
      }
    }
  }

  protected async deleteGroup(group: AdminGroupListItem): Promise<void> {
    if (!this.canDelete() || !group.canManage || group.userCount > 0 || this.busyId() !== null) return;
    const name = group.name;
    const confirmed = await firstValueFrom(
      openConfirm(this.overlay, {
        title: $localize`:@@admin.groups.deleteTitle:Supprimer le groupe`,
        message: $localize`:@@admin.groups.deleteMessage:Supprimer définitivement le groupe « ${name}:name: » ?`,
        confirmLabel: $localize`:@@admin.common.delete:Supprimer`,
        icon: 'trash-2',
        danger: true,
      }),
    );
    if (!confirmed) return;

    this.busyId.set(group.id);
    try {
      await this.api.deleteGroup(group.id);
      this.session.notify($localize`:@@admin.groups.deleteSuccess:Groupe supprimé.`);
      await this.load();
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(err, $localize`:@@admin.groups.deleteError:Impossible de supprimer le groupe.`),
        'danger',
      );
    } finally {
      this.busyId.set(null);
    }
  }
}
