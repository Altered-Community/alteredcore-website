import { DatePipe } from '@angular/common';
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
import type { AdminAnnouncementColor, AdminAnnouncementItem } from '../../core/admin.models';
import { AdminPageHeader } from '../../ui';

@Component({
  selector: 'app-admin-announcements-list-page',
  imports: [RouterLink, DatePipe, AdminPageHeader, AcButton, AcIconButton, AcIcon],
  templateUrl: './announcements-list.page.html',
  styleUrl: './announcements-list.page.scss',
})
export class AdminAnnouncementsListPage {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly overlay = inject(AcOverlayService);

  protected readonly loading = signal(true);
  protected readonly busyId = signal<number | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly items = signal<AdminAnnouncementItem[]>([]);

  protected readonly canCreate = computed(() => this.session.canCreate('announcement'));
  protected readonly canEdit = computed(() => this.session.canEdit('announcement'));
  protected readonly canPublish = computed(() => this.session.canPublish('announcement'));
  protected readonly canDelete = computed(() => this.session.canDelete('announcement'));

  protected readonly pageTitle = $localize`:@@admin.announcements.title:Annonces`;
  protected readonly editLabel = $localize`:@@admin.common.edit:Modifier`;
  protected readonly deleteLabel = $localize`:@@admin.common.delete:Supprimer`;

  constructor() {
    void this.load();
  }

  protected async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.listAnnouncements();
      this.items.set(res.items ?? []);
    } catch (err: unknown) {
      this.error.set(
        extractApiError(err, $localize`:@@admin.announcements.loadError:Impossible de charger les annonces.`),
      );
    } finally {
      this.loading.set(false);
    }
  }

  protected displayTitle(item: AdminAnnouncementItem): string {
    return item.titleEn || item.titleFr || '—';
  }

  protected colorBadgeClass(color: AdminAnnouncementColor): string {
    switch (color) {
      case 'primary':
      case 'info':
        return 'ac-badge ac-badge--blue';
      case 'success':
        return 'ac-badge ac-badge--green';
      case 'warning':
        return 'ac-badge ac-badge--orange';
      case 'danger':
        return 'ac-badge ac-badge--red';
      case 'dark':
        return 'ac-badge ann-badge-dark';
      default:
        return 'ac-badge';
    }
  }

  protected async toggleActive(item: AdminAnnouncementItem): Promise<void> {
    if (!this.canPublish() || this.busyId() !== null) return;
    this.busyId.set(item.id);
    this.error.set(null);
    try {
      const res = await this.api.toggleAnnouncementActive(item.id);
      this.items.update((list) =>
        list.map((row) => {
          if (row.id === item.id) return { ...row, isActive: res.isActive };
          return res.isActive ? { ...row, isActive: false } : row;
        }),
      );
      this.session.notify(
        res.isActive
          ? $localize`:@@admin.announcements.activated:Annonce activée.`
          : $localize`:@@admin.announcements.deactivated:Annonce désactivée.`,
      );
    } catch (err: unknown) {
      this.error.set(
        extractApiError(err, $localize`:@@admin.announcements.toggleError:Impossible de modifier l’état de l’annonce.`),
      );
    } finally {
      this.busyId.set(null);
    }
  }

  protected async confirmDelete(item: AdminAnnouncementItem): Promise<void> {
    if (!this.canDelete() || this.busyId() !== null) return;
    const title = this.displayTitle(item);
    const ok = await firstValueFrom(
      openConfirm(this.overlay, {
        title: $localize`:@@admin.announcements.deleteTitle:Supprimer l’annonce`,
        message: $localize`:@@admin.announcements.deleteMessage:Supprimer l’annonce « ${title}:title: » ?`,
        confirmLabel: $localize`:@@admin.common.delete:Supprimer`,
        icon: 'trash-2',
        danger: true,
      }),
    );
    if (!ok) return;

    this.busyId.set(item.id);
    this.error.set(null);
    try {
      await this.api.deleteAnnouncement(item.id);
      this.items.update((list) => list.filter((row) => row.id !== item.id));
      this.session.notify($localize`:@@admin.announcements.deleted:Annonce supprimée.`);
    } catch (err: unknown) {
      this.error.set(
        extractApiError(err, $localize`:@@admin.announcements.deleteError:Impossible de supprimer l’annonce.`),
      );
    } finally {
      this.busyId.set(null);
    }
  }
}
