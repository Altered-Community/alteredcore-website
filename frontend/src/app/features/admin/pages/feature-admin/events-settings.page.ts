import { Component, computed, inject, signal, viewChild } from '@angular/core';
import type { CanComponentDeactivate } from '../../../../app.routes';
import { extractApiError } from '../../../../core/http/api-error';
import { AcIcon } from '../../../../ui/icon';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminEventsSettingsResponse } from '../../core/admin.models';
import { useUnsavedChangesGuard } from '../../core/unsaved-changes';
import { AdminFeatureInactiveBanner, AdminPageHeader } from '../../ui';
import { AttApiKeyCard } from './events-settings/att-api-key-card';
import { BgaTournamentsCard } from './events-settings/bga-tournaments-card';
import { EventBrandsCard } from './events-settings/event-brands-card';
import { FrontierSeasonsCard } from './events-settings/frontier-seasons-card';

@Component({
  selector: 'app-admin-events-settings-page',
  imports: [
    AcIcon,
    AdminFeatureInactiveBanner,
    AdminPageHeader,
    AttApiKeyCard,
    BgaTournamentsCard,
    FrontierSeasonsCard,
    EventBrandsCard,
  ],
  templateUrl: './events-settings.page.html',
})
export class AdminEventsSettingsPage implements CanComponentDeactivate {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly unsaved = useUnsavedChangesGuard(() => this.isDirty());

  private readonly attCard = viewChild(AttApiKeyCard);
  private readonly bgaCard = viewChild(BgaTournamentsCard);
  private readonly frontierCard = viewChild(FrontierSeasonsCard);
  private readonly brandsCard = viewChild(EventBrandsCard);

  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly data = signal<AdminEventsSettingsResponse | null>(null);

  protected readonly featureActive = computed(() => this.data()?.featureActive ?? true);
  protected readonly canCreate = computed(() => this.session.canCreate('events-settings'));
  protected readonly canEdit = computed(() => this.session.canEdit('events-settings'));
  protected readonly canDelete = computed(() => this.session.canDelete('events-settings'));

  protected readonly isDirty = computed(() => {
    if (this.loading() || this.loadError() !== null) return false;
    return (
      (this.attCard()?.isDirty() ?? false) ||
      (this.bgaCard()?.isDirty() ?? false) ||
      (this.frontierCard()?.isDirty() ?? false) ||
      (this.brandsCard()?.isDirty() ?? false)
    );
  });

  protected readonly pageTitle = $localize`:@@admin.eventsSettings.title:Événements — Paramètres`;
  protected readonly featureName = $localize`:@@admin.eventsSettings.featureName:Événements`;

  constructor() {
    void this.load();
  }

  canDeactivate(): Promise<boolean> {
    return this.unsaved.canDeactivate();
  }

  protected async load(silent = false): Promise<void> {
    if (!silent) {
      this.loading.set(true);
      this.loadError.set(null);
    }
    try {
      const res = await this.api.getEventsSettings();
      this.data.set(res);
    } catch (err: unknown) {
      const msg = extractApiError(
        err,
        $localize`:@@admin.eventsSettings.loadError:Impossible de charger les paramètres des événements.`,
      );
      if (silent) {
        this.session.notify(msg, 'danger');
      } else {
        this.loadError.set(msg);
      }
    } finally {
      if (!silent) {
        this.loading.set(false);
      }
    }
  }

  protected onApiKeyConfigured(apiKeyConfigured: boolean): void {
    this.data.update((prev) => (prev ? { ...prev, apiKeyConfigured } : prev));
  }

  protected onFrontierLogoChanged(logo: { frontierLogoUrl: string; frontierLogoCustom: boolean }): void {
    this.data.update((prev) =>
      prev
        ? { ...prev, frontierLogoUrl: logo.frontierLogoUrl, frontierLogoCustom: logo.frontierLogoCustom }
        : prev,
    );
  }
}
