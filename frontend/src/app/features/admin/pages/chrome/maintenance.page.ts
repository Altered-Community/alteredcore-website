import { Component, computed, inject, signal } from '@angular/core';
import type { CanComponentDeactivate } from '../../../../app.routes';
import { extractApiError } from '../../../../core/http/api-error';
import { AcButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import { useUnsavedChangesGuard } from '../../core/unsaved-changes';
import { AdminPageHeader } from '../../ui';

@Component({
  selector: 'app-admin-maintenance-page',
  imports: [AdminPageHeader, AcButton, AcIcon, AcTextValue],
  templateUrl: './maintenance.page.html',
  styleUrl: './maintenance.page.scss',
})
export class AdminMaintenancePage implements CanComponentDeactivate {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly unsaved = useUnsavedChangesGuard(() => this.isDirty());
  private readonly initialSnapshot = signal<string | null>(null);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly enabled = signal(false);
  protected readonly titleEn = signal('');
  protected readonly titleFr = signal('');
  protected readonly textEn = signal('');
  protected readonly textFr = signal('');

  protected readonly canEdit = computed(() => this.session.canEdit('maintenance'));
  private readonly isDirty = computed(
    () =>
      !this.loading() &&
      this.canEdit() &&
      this.initialSnapshot() !== null &&
      this.formSnapshot() !== this.initialSnapshot(),
  );

  protected readonly pageTitle = $localize`:@@admin.maintenance.title:Maintenance`;
  protected readonly titleEnPlaceholder = 'Under Maintenance';
  protected readonly titleFrPlaceholder = $localize`:@@admin.maintenance.titleFrPlaceholder:Site en maintenance`;
  protected readonly textEnPlaceholder = 'The site is temporarily unavailable. Please come back soon.';
  protected readonly textFrPlaceholder = $localize`:@@admin.maintenance.textFrPlaceholder:Le site est temporairement indisponible. Merci de revenir bientôt.`;

  constructor() {
    void this.load();
  }

  canDeactivate(): Promise<boolean> {
    return this.unsaved.canDeactivate();
  }

  private formSnapshot(): string {
    return JSON.stringify([this.enabled(), this.titleEn(), this.titleFr(), this.textEn(), this.textFr()]);
  }

  protected async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const data = await this.api.getMaintenance();
      this.enabled.set(data.enabled);
      this.titleEn.set(data.titleEn ?? '');
      this.titleFr.set(data.titleFr ?? '');
      this.textEn.set(data.textEn ?? '');
      this.textFr.set(data.textFr ?? '');
      this.initialSnapshot.set(this.formSnapshot());
    } catch (err: unknown) {
      this.error.set(
        extractApiError(err, $localize`:@@admin.maintenance.loadError:Impossible de charger les paramètres de maintenance.`),
      );
    } finally {
      this.loading.set(false);
    }
  }

  protected onToggle(event: Event): void {
    this.enabled.set((event.target as HTMLInputElement).checked);
  }

  protected onTextInput(target: ReturnType<typeof signal<string>>, event: Event): void {
    target.set((event.target as HTMLInputElement | HTMLTextAreaElement).value);
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canEdit() || this.saving()) return;

    this.saving.set(true);
    this.error.set(null);
    try {
      const updated = await this.api.saveMaintenance({
        enabled: this.enabled(),
        titleEn: this.titleEn().trim(),
        titleFr: this.titleFr().trim(),
        textEn: this.textEn().trim(),
        textFr: this.textFr().trim(),
      });
      this.enabled.set(updated.enabled);
      this.titleEn.set(updated.titleEn ?? '');
      this.titleFr.set(updated.titleFr ?? '');
      this.textEn.set(updated.textEn ?? '');
      this.textFr.set(updated.textFr ?? '');
      this.initialSnapshot.set(this.formSnapshot());
      await this.session.ensureLoaded(true);
      this.session.notify($localize`:@@admin.maintenance.saved:Paramètres de maintenance enregistrés.`);
    } catch (err: unknown) {
      this.error.set(
        extractApiError(err, $localize`:@@admin.maintenance.saveError:Impossible d’enregistrer les paramètres de maintenance.`),
      );
    } finally {
      this.saving.set(false);
    }
  }
}
