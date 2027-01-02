import { Component, computed, inject, signal } from '@angular/core';
import type { CanComponentDeactivate } from '../../../../app.routes';
import { extractApiError } from '../../../../core/http/api-error';
import { AcButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminTournamentSettingsResponse } from '../../core/admin.models';
import { useUnsavedChangesGuard } from '../../core/unsaved-changes';
import { AdminFeatureInactiveBanner, AdminPageHeader } from '../../ui';

function hasControlChars(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function isValidHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

@Component({
  selector: 'app-admin-tournament-settings-page',
  imports: [AcButton, AcIcon, AcTextValue, AdminFeatureInactiveBanner, AdminPageHeader],
  templateUrl: './tournament-settings.page.html',
  styleUrl: './tournament-settings.page.scss',
})
export class AdminTournamentSettingsPage implements CanComponentDeactivate {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly unsaved = useUnsavedChangesGuard(() => this.isDirty());

  private readonly savedApiUrl = signal<string | null>(null);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly formError = signal<string | null>(null);

  protected readonly featureActive = signal(true);
  protected readonly apiUrl = signal('');
  protected readonly apiUrlManagedByConfig = signal(false);
  protected readonly apiKeyConfigured = signal(false);
  protected readonly apiKeyManagedByConfig = signal(false);

  protected readonly apiKeyInput = signal('');
  protected readonly clearApiKey = signal(false);

  protected readonly canEdit = computed(() => this.session.canEdit('tournament-settings'));
  protected readonly allLocked = computed(
    () => !this.canEdit() || (this.apiUrlManagedByConfig() && this.apiKeyManagedByConfig()),
  );
  protected readonly isDirty = computed(() => {
    const savedUrl = this.savedApiUrl();
    if (this.loading() || this.allLocked() || savedUrl === null) return false;
    const urlDirty = !this.apiUrlManagedByConfig() && this.apiUrl() !== savedUrl;
    const keyDirty = !this.apiKeyManagedByConfig() && (this.apiKeyInput() !== '' || this.clearApiKey());
    return urlDirty || keyDirty;
  });
  protected readonly apiKeyPlaceholder = computed(() => {
    if (this.apiKeyManagedByConfig()) {
      return $localize`:@@admin.tournamentSettings.apiKeyManagedPlaceholder:Géré par la configuration serveur (TOURNAMENTS_API_KEY)`;
    }
    if (this.apiKeyConfigured()) {
      return $localize`:@@admin.tournamentSettings.apiKeyConfiguredPlaceholder:Clé configurée — laisser vide pour conserver`;
    }
    return $localize`:@@admin.tournamentSettings.apiKeyEmptyPlaceholder:Collez la clé API de correction ici`;
  });

  protected readonly pageTitle = $localize`:@@admin.tournamentSettings.title:Paramètres des tournois`;
  protected readonly featureName = $localize`:@@admin.tournamentSettings.featureName:Tournois`;
  protected readonly apiUrlPlaceholder = computed(() =>
    this.apiUrlManagedByConfig()
      ? $localize`:@@admin.tournamentSettings.apiUrlManagedPlaceholder:Géré par la configuration serveur (TOURNAMENTS_API_URL)`
      : $localize`:@@admin.tournamentSettings.apiUrlPlaceholder:https://gameapi.example.com`,
  );

  constructor() {
    void this.load();
  }

  canDeactivate(): Promise<boolean> {
    return this.unsaved.canDeactivate();
  }

  protected async load(): Promise<void> {
    this.loading.set(true);
    this.loadError.set(null);
    this.formError.set(null);
    this.savedApiUrl.set(null);
    try {
      const res = await this.api.getTournamentSettings();
      this.applySettings(res);
    } catch (err: unknown) {
      this.loadError.set(
        extractApiError(
          err,
          $localize`:@@admin.tournamentSettings.loadError:Impossible de charger les paramètres des tournois.`,
        ),
      );
    } finally {
      this.loading.set(false);
    }
  }

  private applySettings(res: AdminTournamentSettingsResponse): void {
    this.apiUrl.set(res.apiUrl);
    this.savedApiUrl.set(res.apiUrl);
    this.apiUrlManagedByConfig.set(res.apiUrlManagedByConfig);
    this.apiKeyConfigured.set(res.apiKeyConfigured);
    this.apiKeyManagedByConfig.set(res.apiKeyManagedByConfig);
    this.featureActive.set(res.featureActive);
    this.apiKeyInput.set('');
    this.clearApiKey.set(false);
  }

  protected onApiUrlInput(event: Event): void {
    this.apiUrl.set((event.target as HTMLInputElement).value);
    this.formError.set(null);
  }

  protected onApiKeyInput(event: Event): void {
    this.apiKeyInput.set((event.target as HTMLInputElement).value);
    this.formError.set(null);
  }

  protected onClearApiKeyChange(event: Event): void {
    this.clearApiKey.set((event.target as HTMLInputElement).checked);
    this.formError.set(null);
  }

  protected async onSave(event: Event): Promise<void> {
    event.preventDefault();
    if (this.allLocked() || this.saving()) return;

    const payload: { apiUrl?: string; apiKey?: string; clearApiKey?: boolean } = {};

    if (!this.apiUrlManagedByConfig()) {
      const trimmedUrl = this.apiUrl().trim();
      if (trimmedUrl !== '' && !isValidHttpsUrl(trimmedUrl)) {
        this.formError.set(
          $localize`:@@admin.tournamentSettings.errInvalidUrl:URL GameApi invalide : une URL https:// valide (ou vide) est requise.`,
        );
        return;
      }
      payload.apiUrl = trimmedUrl;
    }

    if (!this.apiKeyManagedByConfig()) {
      const clear = this.clearApiKey();
      const trimmedKey = this.apiKeyInput().trim();
      if (trimmedKey !== '' && hasControlChars(trimmedKey)) {
        this.formError.set(
          $localize`:@@admin.tournamentSettings.errInvalidKey:Clé API invalide : les caractères de contrôle ne sont pas autorisés.`,
        );
        return;
      }
      if (clear) {
        payload.clearApiKey = true;
      } else if (trimmedKey !== '') {
        payload.apiKey = trimmedKey;
      }
    }

    this.saving.set(true);
    this.formError.set(null);
    try {
      const updated = await this.api.saveTournamentSettings(payload);
      this.applySettings(updated);
      this.session.notify($localize`:@@admin.tournamentSettings.saved:Paramètres des tournois enregistrés.`);
    } catch (err: unknown) {
      this.formError.set(
        extractApiError(
          err,
          $localize`:@@admin.tournamentSettings.saveError:Impossible d’enregistrer les paramètres des tournois.`,
        ),
      );
    } finally {
      this.saving.set(false);
    }
  }
}
