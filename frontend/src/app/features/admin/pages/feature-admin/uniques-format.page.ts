import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { CanComponentDeactivate } from '../../../../app.routes';
import { extractApiError } from '../../../../core/http/api-error';
import { AcButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminUniquesFormatResponse } from '../../core/admin.models';
import { useUnsavedChangesGuard } from '../../core/unsaved-changes';
import { AdminFeatureInactiveBanner, AdminPageHeader } from '../../ui';

const FORMAT_ID_RE = /^[A-Za-z0-9_.-]{1,32}$/;

@Component({
  selector: 'app-admin-uniques-format-page',
  imports: [RouterLink, AcButton, AcIcon, AcTextValue, AdminFeatureInactiveBanner, AdminPageHeader],
  templateUrl: './uniques-format.page.html',
  styleUrl: './uniques-format.page.scss',
})
export class AdminUniquesFormatPage implements CanComponentDeactivate {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly unsaved = useUnsavedChangesGuard(() => this.isDirty());

  private readonly savedFormatId = signal<string | null>(null);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly formError = signal<string | null>(null);

  protected readonly data = signal<AdminUniquesFormatResponse | null>(null);
  protected readonly selectedFormatId = signal('');

  protected readonly featureActive = computed(() => this.data()?.featureActive ?? true);
  protected readonly canEdit = computed(() => this.session.canEdit('uniques-format'));
  protected readonly isDirty = computed(() => {
    const currentData = this.data();
    const saved = this.savedFormatId();
    return (
      !this.loading() &&
      !!currentData &&
      !currentData.cardApiDrives &&
      this.canEdit() &&
      saved !== null &&
      this.selectedFormatId() !== saved
    );
  });

  protected readonly pageTitle = $localize`:@@admin.uniquesFormat.title:Format des Uniques`;
  protected readonly featureName = $localize`:@@admin.uniquesFormat.featureName:Cartes Altered`;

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
    this.savedFormatId.set(null);
    try {
      const res = await this.api.getUniquesFormat();
      this.data.set(res);
      this.selectedFormatId.set(res.current);
      this.savedFormatId.set(res.current);
    } catch (err: unknown) {
      this.loadError.set(
        extractApiError(err, $localize`:@@admin.uniquesFormat.loadError:Impossible de charger la configuration du format Frontier.`),
      );
    } finally {
      this.loading.set(false);
    }
  }

  protected formatManifestOption(entry: { id: string; name: string; version: number | null }): string {
    const versionPart = entry.version !== null ? `, v${entry.version}` : '';
    return `${entry.name} (${entry.id}${versionPart})`;
  }

  protected notInManifestOption(current: string): string {
    return $localize`:@@admin.uniquesFormat.notInManifest:${current}:formatId: (absent du manifeste)`;
  }

  protected onFormatChange(event: Event): void {
    this.selectedFormatId.set((event.target as HTMLSelectElement).value);
    this.formError.set(null);
  }

  protected onFormatInput(event: Event): void {
    this.selectedFormatId.set((event.target as HTMLInputElement).value);
    this.formError.set(null);
  }

  protected async onSave(event: Event): Promise<void> {
    event.preventDefault();
    const currentData = this.data();
    if (!currentData || currentData.cardApiDrives || !this.canEdit() || this.saving()) return;

    const value = this.selectedFormatId().trim();
    if (!FORMAT_ID_RE.test(value)) {
      this.formError.set(
        $localize`:@@admin.uniquesFormat.errInvalid:Identifiant invalide — utilisez uniquement des lettres, chiffres, « . », « _ » ou « - » (32 caractères max).`,
      );
      return;
    }

    this.saving.set(true);
    this.formError.set(null);
    try {
      const res = await this.api.saveUniquesFormat(value);
      const savedId = res.formatId;
      let message = $localize`:@@admin.uniquesFormat.saved:Identifiant du format Frontier défini sur « ${savedId}:formatId: ».`;
      let tone: 'success' | 'warning' = 'success';

      if (res.deckApi) {
        if (res.deckApi.ok) {
          const season = res.deckApi.season ?? savedId;
          const deckOk = $localize`:@@admin.uniquesFormat.deckApiOk:API des decks : la saison Frontier ${season}:season: est maintenant active, les decks Frontier sont en cours de revalidation.`;
          message = `${message} ${deckOk}`;
        } else {
          const reason = res.deckApi.error ?? $localize`:@@admin.uniquesFormat.unknownError:erreur inconnue`;
          const deckErr = $localize`:@@admin.uniquesFormat.deckApiError:API des decks non mise à jour (${reason}:error:) : la validité des decks suit toujours la saison précédente.`;
          message = `${message} ${deckErr}`;
          tone = 'warning';
        }
      }

      this.savedFormatId.set(savedId);
      this.session.notify(message, tone);
      await this.load();
    } catch (err: unknown) {
      this.formError.set(
        extractApiError(err, $localize`:@@admin.uniquesFormat.saveError:Impossible d’enregistrer l’identifiant du format Frontier.`),
      );
    } finally {
      this.saving.set(false);
    }
  }
}
