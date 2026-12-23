import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { extractApiError } from '../../../../core/http/api-error';
import { AcButton } from '../../../../ui/buttons';
import { AcIcon } from '../../../../ui/icon';
import { AcOverlayService } from '../../../../ui/overlay';
import { openConfirm } from '../../../shared/confirm/confirm.overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import { AdminMediaPicker, AdminPageHeader } from '../../ui';

@Component({
  selector: 'app-admin-logo-page',
  imports: [AdminPageHeader, AdminMediaPicker, AcButton, AcIcon],
  templateUrl: './logo.page.html',
  styleUrl: './logo.page.scss',
})
export class AdminLogoPage {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly overlay = inject(AcOverlayService);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly deleting = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly currentPath = signal<string | null>(null);
  protected readonly currentUrl = signal<string | null>(null);
  protected readonly selectedPath = signal('');

  protected readonly canEdit = computed(() => this.session.canEdit('logo'));
  protected readonly canDelete = computed(() => this.session.canDelete('logo'));
  protected readonly busy = computed(() => this.saving() || this.deleting());

  protected readonly pageTitle = $localize`:@@admin.logo.title:Logo`;
  protected readonly currentLogoAlt = $localize`:@@admin.logo.currentAlt:Logo actuel du site`;

  constructor() {
    void this.load();
  }

  protected async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const data = await this.api.getLogo();
      this.currentPath.set(data.logoPath);
      this.currentUrl.set(data.logoUrl);
      this.selectedPath.set(data.logoPath ?? '');
    } catch (err: unknown) {
      this.error.set(extractApiError(err, $localize`:@@admin.logo.loadError:Impossible de charger le logo.`));
    } finally {
      this.loading.set(false);
    }
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canEdit() || this.busy()) return;
    const path = this.selectedPath().trim();
    if (!path) {
      this.error.set($localize`:@@admin.logo.selectRequired:Veuillez sélectionner ou téléverser une image de logo.`);
      return;
    }

    this.saving.set(true);
    this.error.set(null);
    try {
      const updated = await this.api.saveLogo(path);
      this.currentPath.set(updated.logoPath);
      this.currentUrl.set(updated.logoUrl);
      this.selectedPath.set(updated.logoPath ?? '');
      this.session.notify($localize`:@@admin.logo.saved:Logo mis à jour.`);
    } catch (err: unknown) {
      this.error.set(extractApiError(err, $localize`:@@admin.logo.saveError:Impossible d’enregistrer le logo.`));
    } finally {
      this.saving.set(false);
    }
  }

  protected async confirmDelete(): Promise<void> {
    if (!this.canDelete() || !this.currentPath() || this.busy()) return;

    const ok = await firstValueFrom(
      openConfirm(this.overlay, {
        title: $localize`:@@admin.logo.deleteTitle:Supprimer le logo`,
        message: $localize`:@@admin.logo.deleteMessage:Supprimer le logo personnalisé et revenir au logo SVG par défaut ?`,
        confirmLabel: $localize`:@@admin.common.delete:Supprimer`,
        icon: 'trash-2',
        danger: true,
      }),
    );
    if (!ok) return;

    this.deleting.set(true);
    this.error.set(null);
    try {
      await this.api.deleteLogo();
      this.currentPath.set(null);
      this.currentUrl.set(null);
      this.selectedPath.set('');
      this.session.notify($localize`:@@admin.logo.deleted:Logo supprimé.`);
    } catch (err: unknown) {
      this.error.set(extractApiError(err, $localize`:@@admin.logo.deleteError:Impossible de supprimer le logo.`));
    } finally {
      this.deleting.set(false);
    }
  }
}
