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
import type { AdminMoveDirection, AdminRssFeedItem } from '../../core/admin.models';
import { AdminPageHeader } from '../../ui';

@Component({
  selector: 'app-admin-rss-list-page',
  imports: [RouterLink, AcButton, AcIconButton, AcIcon, AdminPageHeader],
  templateUrl: './rss-list.page.html',
  styleUrl: './rss-list.page.scss',
})
export class AdminRssListPage {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly overlay = inject(AcOverlayService);

  protected readonly items = signal<AdminRssFeedItem[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly busyId = signal<number | null>(null);
  protected readonly refreshingId = signal<number | null>(null);

  protected readonly canCreate = computed(() => this.session.canCreate('rss'));
  protected readonly canEdit = computed(() => this.session.canEdit('rss'));
  protected readonly canPublish = computed(() => this.session.canPublish('rss'));
  protected readonly canDelete = computed(() => this.session.canDelete('rss'));

  protected readonly pageTitle = $localize`:@@admin.rss.listTitle:Flux RSS`;
  protected readonly moveUpLabel = $localize`:@@admin.common.moveUp:Monter`;
  protected readonly moveDownLabel = $localize`:@@admin.common.moveDown:Descendre`;
  protected readonly showLabel = $localize`:@@admin.common.show:Afficher`;
  protected readonly hideLabel = $localize`:@@admin.common.hide:Masquer`;
  protected readonly refreshLabel = $localize`:@@admin.rss.refreshNow:Actualiser maintenant`;
  protected readonly editLabel = $localize`:@@admin.common.edit:Modifier`;
  protected readonly deleteLabel = $localize`:@@admin.common.delete:Supprimer`;

  constructor() {
    void this.load();
  }

  protected async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.listRssFeeds();
      this.items.set(res.items);
    } catch (err: unknown) {
      this.error.set(
        extractApiError(err, $localize`:@@admin.rss.loadError:Impossible de charger les flux RSS.`),
      );
    } finally {
      this.loading.set(false);
    }
  }

  protected formatRefresh(minutes: number): string {
    return $localize`:@@admin.rss.refreshMinutes:${minutes}:minutes: min`;
  }

  protected async move(row: AdminRssFeedItem, direction: AdminMoveDirection): Promise<void> {
    if (!this.canEdit() || this.busyId() !== null) return;
    this.busyId.set(row.id);
    try {
      await this.api.moveRssFeed(row.id, direction);
      await this.load();
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(err, $localize`:@@admin.rss.moveError:Impossible de réordonner les flux RSS.`),
        'danger',
      );
    } finally {
      this.busyId.set(null);
    }
  }

  protected async toggleVisible(row: AdminRssFeedItem): Promise<void> {
    if (!this.canPublish() || this.busyId() !== null) return;
    this.busyId.set(row.id);
    try {
      const res = await this.api.toggleRssFeed(row.id);
      this.items.update((list) =>
        list.map((it) => (it.id === row.id ? { ...it, isVisible: res.isVisible } : it)),
      );
      this.session.notify($localize`:@@admin.rss.visibilityUpdated:Visibilité du flux mise à jour.`);
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(err, $localize`:@@admin.rss.toggleError:Impossible de modifier la visibilité.`),
        'danger',
      );
    } finally {
      this.busyId.set(null);
    }
  }

  protected async refreshFeed(row: AdminRssFeedItem): Promise<void> {
    if (!this.canEdit() || this.refreshingId() !== null) return;
    this.refreshingId.set(row.id);
    try {
      const res = await this.api.refreshRssFeed(row.id);
      if (res.lastFetchedAt) {
        this.items.update((list) =>
          list.map((it) => (it.id === row.id ? { ...it, lastFetchedAt: res.lastFetchedAt ?? it.lastFetchedAt } : it)),
        );
      } else {
        await this.load();
      }
      this.session.notify($localize`:@@admin.rss.refreshed:Flux actualisé avec succès.`);
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(err, $localize`:@@admin.rss.refreshError:Échec de la récupération du flux — vérifiez l’URL.`),
        'danger',
      );
    } finally {
      this.refreshingId.set(null);
    }
  }

  protected async deleteItem(row: AdminRssFeedItem): Promise<void> {
    if (!this.canDelete() || this.busyId() !== null) return;
    const name = row.name;
    const confirmed = await firstValueFrom(
      openConfirm(this.overlay, {
        title: $localize`:@@admin.rss.deleteTitle:Supprimer le flux RSS`,
        message: $localize`:@@admin.rss.deleteMessage:Supprimer le flux « ${name}:name: » ainsi que tous ses articles mis en cache ?`,
        confirmLabel: $localize`:@@admin.common.delete:Supprimer`,
        icon: 'trash-2',
        danger: true,
      }),
    );
    if (!confirmed) return;

    this.busyId.set(row.id);
    try {
      await this.api.deleteRssFeed(row.id);
      this.session.notify($localize`:@@admin.rss.deleted:Flux RSS supprimé.`);
      await this.load();
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(err, $localize`:@@admin.rss.deleteError:Impossible de supprimer le flux RSS.`),
        'danger',
      );
    } finally {
      this.busyId.set(null);
    }
  }
}
