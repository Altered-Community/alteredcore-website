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
import type { AdminShortcodeDef } from '../../core/admin.models';
import { AdminPageHeader, AdminShortcodeRegistry } from '../../ui';

@Component({
  selector: 'app-admin-shortcodes-list-page',
  imports: [RouterLink, AdminPageHeader, AcButton, AcIconButton, AcIcon],
  templateUrl: './shortcodes-list.page.html',
  styleUrl: './shortcodes-list.page.scss',
})
export class AdminShortcodesListPage {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly overlay = inject(AcOverlayService);
  private readonly registry = inject(AdminShortcodeRegistry);

  protected readonly loading = signal(true);
  protected readonly busyTag = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly items = signal<AdminShortcodeDef[]>([]);

  protected readonly canCreate = computed(() => this.session.canCreate('shortcodes'));
  protected readonly canEdit = computed(() => this.session.canEdit('shortcodes'));
  protected readonly canDelete = computed(() => this.session.canDelete('shortcodes'));

  protected readonly pageTitle = $localize`:@@admin.shortcodes.title:Shortcodes`;
  protected readonly editLabel = $localize`:@@admin.common.edit:Modifier`;
  protected readonly deleteLabel = $localize`:@@admin.common.delete:Supprimer`;

  constructor() {
    void this.load();
  }

  protected async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.listShortcodes();
      this.items.set(res.shortcodes ?? []);
    } catch (err: unknown) {
      this.error.set(
        extractApiError(err, $localize`:@@admin.shortcodes.loadError:Impossible de charger les shortcodes.`),
      );
    } finally {
      this.loading.set(false);
    }
  }

  protected async confirmDelete(item: AdminShortcodeDef): Promise<void> {
    if (!this.canDelete() || this.busyTag() !== null) return;
    const tag = item.tag;
    const ok = await firstValueFrom(
      openConfirm(this.overlay, {
        title: $localize`:@@admin.shortcodes.deleteTitle:Supprimer le shortcode`,
        message: $localize`:@@admin.shortcodes.deleteMessage:Supprimer le shortcode [${tag}:tag:] ? Les contenus existants qui l’utilisent afficheront la balise brute.`,
        confirmLabel: $localize`:@@admin.common.delete:Supprimer`,
        icon: 'trash-2',
        danger: true,
      }),
    );
    if (!ok) return;

    this.busyTag.set(tag);
    this.error.set(null);
    try {
      await this.api.deleteShortcode(tag);
      this.registry.invalidate();
      this.items.update((list) => list.filter((row) => row.tag !== tag));
      this.session.notify($localize`:@@admin.shortcodes.deleted:Shortcode supprimé.`);
    } catch (err: unknown) {
      this.error.set(
        extractApiError(err, $localize`:@@admin.shortcodes.deleteError:Impossible de supprimer le shortcode.`),
      );
    } finally {
      this.busyTag.set(null);
    }
  }
}
