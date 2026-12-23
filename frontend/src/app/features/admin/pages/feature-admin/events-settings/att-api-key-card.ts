import { Component, computed, inject, input, output, signal } from '@angular/core';
import { extractApiError } from '../../../../../core/http/api-error';
import { AcButton } from '../../../../../ui/buttons';
import { AcTextValue } from '../../../../../ui/fields';
import { AcIcon } from '../../../../../ui/icon';
import { AdminApiService } from '../../../core/admin-api.service';
import { AdminSessionService } from '../../../core/admin-session.service';

@Component({
  selector: 'app-att-api-key-card',
  imports: [AcButton, AcIcon, AcTextValue],
  templateUrl: './att-api-key-card.html',
})
export class AttApiKeyCard {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);

  readonly apiKeyConfigured = input.required<boolean>();
  readonly canEdit = input.required<boolean>();
  readonly apiKeyConfiguredChange = output<boolean>();

  protected readonly apiKeyInput = signal('');
  protected readonly clearApiKey = signal(false);
  protected readonly apiKeyBusy = signal(false);

  protected readonly apiKeyPlaceholder = computed(() =>
    this.apiKeyConfigured()
      ? $localize`:@@admin.eventsSettings.apiKeyPlaceholderSet:Clé API configurée — laisser vide pour conserver`
      : $localize`:@@admin.eventsSettings.apiKeyPlaceholderEmpty:att_xxxxxxxxxxxxxxxxxxxxxxxx`,
  );

  readonly isDirty = computed(
    () => this.canEdit() && (this.apiKeyInput() !== '' || this.clearApiKey()),
  );

  protected onApiKeyInput(event: Event): void {
    this.apiKeyInput.set((event.target as HTMLInputElement).value);
  }

  protected onClearApiKeyChange(event: Event): void {
    this.clearApiKey.set((event.target as HTMLInputElement).checked);
  }

  protected async saveApiKey(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canEdit() || this.apiKeyBusy()) return;

    const clear = this.clearApiKey();
    const trimmed = this.apiKeyInput().trim();
    const payload: { apiKey?: string; clear?: boolean } = clear
      ? { clear: true }
      : trimmed !== ''
        ? { apiKey: trimmed }
        : {};

    this.apiKeyBusy.set(true);
    try {
      const res = await this.api.saveEventsApiKey(payload);
      this.apiKeyConfiguredChange.emit(res.apiKeyConfigured);
      this.apiKeyInput.set('');
      this.clearApiKey.set(false);
      this.session.notify($localize`:@@admin.eventsSettings.apiKeySaved:Configuration API enregistrée.`);
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(err, $localize`:@@admin.eventsSettings.apiKeySaveError:Impossible d’enregistrer la clé API.`),
        'danger',
      );
    } finally {
      this.apiKeyBusy.set(false);
    }
  }

  protected async testApiKey(): Promise<void> {
    if (!this.canEdit() || this.apiKeyBusy()) return;
    const candidate = this.apiKeyInput().trim();
    if (candidate === '' && !this.apiKeyConfigured()) {
      this.session.notify(
        $localize`:@@admin.eventsSettings.apiKeyTestMissing:Veuillez d’abord saisir ou enregistrer une clé API.`,
        'warning',
      );
      return;
    }

    this.apiKeyBusy.set(true);
    try {
      const res = await this.api.testEventsApiKey(candidate !== '' ? candidate : undefined);
      if (res.ok) {
        this.session.notify(
          res.message || $localize`:@@admin.eventsSettings.apiKeyTestSuccess:Connexion API réussie !`,
          'success',
        );
      } else {
        this.session.notify(
          res.message ||
            $localize`:@@admin.eventsSettings.apiKeyTestFailed:Connexion API échouée. Vérifiez votre clé API.`,
          'danger',
        );
      }
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(
          err,
          $localize`:@@admin.eventsSettings.apiKeyTestFailed:Connexion API échouée. Vérifiez votre clé API.`,
        ),
        'danger',
      );
    } finally {
      this.apiKeyBusy.set(false);
    }
  }
}
