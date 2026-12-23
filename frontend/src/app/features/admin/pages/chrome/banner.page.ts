import { Component, computed, inject, signal } from '@angular/core';
import type { CanComponentDeactivate } from '../../../../app.routes';
import { SiteBootstrapService } from '../../../../core/bootstrap/site-bootstrap.service';
import { extractApiError } from '../../../../core/http/api-error';
import { AcButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import { useUnsavedChangesGuard } from '../../core/unsaved-changes';
import { AdminMediaPicker, AdminPageHeader } from '../../ui';

@Component({
  selector: 'app-admin-banner-page',
  imports: [AdminPageHeader, AdminMediaPicker, AcButton, AcIcon, AcTextValue],
  templateUrl: './banner.page.html',
  styleUrl: './banner.page.scss',
})
export class AdminBannerPage implements CanComponentDeactivate {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly unsaved = useUnsavedChangesGuard(() => this.isDirty());
  private readonly initialSnapshot = signal<string | null>(null);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly titleEn = signal('');
  protected readonly titleFr = signal('');
  protected readonly subtitleEn = signal('');
  protected readonly subtitleFr = signal('');
  protected readonly btnLabelEn = signal('');
  protected readonly btnLabelFr = signal('');
  protected readonly btnUrl = signal('');
  protected readonly bgImage = signal('');
  protected readonly originalBgImage = signal('');

  protected readonly canEdit = computed(() => this.session.canEdit('banner'));
  protected readonly canDelete = computed(() => this.session.canDelete('banner'));
  protected readonly viewSiteUrl = computed(() => this.bootstrap.siteUrl('/'));
  private readonly isDirty = computed(
    () =>
      !this.loading() &&
      this.canEdit() &&
      this.initialSnapshot() !== null &&
      this.formSnapshot() !== this.initialSnapshot(),
  );

  protected readonly pageTitle = $localize`:@@admin.banner.title:Bannière`;
  protected readonly btnUrlPlaceholder = '/pages/news';

  constructor() {
    void this.load();
  }

  canDeactivate(): Promise<boolean> {
    return this.unsaved.canDeactivate();
  }

  private formSnapshot(): string {
    return JSON.stringify([
      this.titleEn(),
      this.titleFr(),
      this.subtitleEn(),
      this.subtitleFr(),
      this.btnLabelEn(),
      this.btnLabelFr(),
      this.btnUrl(),
      this.bgImage(),
    ]);
  }

  protected async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const data = await this.api.getBanner();
      this.titleEn.set(data.titleEn ?? '');
      this.titleFr.set(data.titleFr ?? '');
      this.subtitleEn.set(data.subtitleEn ?? '');
      this.subtitleFr.set(data.subtitleFr ?? '');
      this.btnLabelEn.set(data.btnLabelEn ?? '');
      this.btnLabelFr.set(data.btnLabelFr ?? '');
      this.btnUrl.set(data.btnUrl ?? '');
      this.bgImage.set(data.bgImage ?? '');
      this.originalBgImage.set(data.bgImage ?? '');
      this.initialSnapshot.set(this.formSnapshot());
    } catch (err: unknown) {
      this.error.set(extractApiError(err, $localize`:@@admin.banner.loadError:Impossible de charger la bannière.`));
    } finally {
      this.loading.set(false);
    }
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
      const updated = await this.api.saveBanner({
        titleEn: this.titleEn().trim(),
        titleFr: this.titleFr().trim(),
        subtitleEn: this.subtitleEn().trim(),
        subtitleFr: this.subtitleFr().trim(),
        btnLabelEn: this.btnLabelEn().trim(),
        btnLabelFr: this.btnLabelFr().trim(),
        btnUrl: this.btnUrl().trim(),
        bgImage: this.bgImage().trim() || null,
      });
      this.bgImage.set(updated.bgImage ?? '');
      this.originalBgImage.set(updated.bgImage ?? '');
      this.initialSnapshot.set(this.formSnapshot());
      this.session.notify($localize`:@@admin.banner.saved:Bannière mise à jour.`);
    } catch (err: unknown) {
      this.error.set(extractApiError(err, $localize`:@@admin.banner.saveError:Impossible d’enregistrer la bannière.`));
    } finally {
      this.saving.set(false);
    }
  }
}
