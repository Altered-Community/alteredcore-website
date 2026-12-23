import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { CanComponentDeactivate } from '../../../../app.routes';
import { extractApiError } from '../../../../core/http/api-error';
import { uiLocale } from '../../../../core/i18n/locale-state';
import { AcButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AcOverlayService } from '../../../../ui/overlay';
import { openConfirm } from '../../../shared/confirm/confirm.overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { utf8ByteLength } from '../../core/admin-format';
import { AdminSessionService } from '../../core/admin-session.service';
import { useUnsavedChangesGuard } from '../../core/unsaved-changes';
import { AdminFeatureInactiveBanner, AdminPageHeader } from '../../ui';

const MAX_JSON_BYTES = 2 * 1024 * 1024;

interface JsonValidationResult {
  ok: boolean;
  message: string;
}

function isTopLevelJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function formatJsonByteSize(bytes: number): string {
  const formatted = bytes.toLocaleString(uiLocale() === 'fr' ? 'fr-FR' : 'en-GB');
  if (bytes < 1024) {
    return $localize`:@@admin.cardsJson.sizeBytes:${formatted}:bytes: octets`;
  }
  const kb = (bytes / 1024).toFixed(1);
  return $localize`:@@admin.cardsJson.sizeKb:${kb}:kb: Ko (${formatted}:bytes: octets)`;
}

@Component({
  selector: 'app-admin-altered-json-page',
  imports: [AcButton, AcIcon, AcTextValue, AdminFeatureInactiveBanner, AdminPageHeader],
  templateUrl: './altered-json.page.html',
  styleUrl: './altered-json.page.scss',
})
export class AdminAlteredJsonPage implements CanComponentDeactivate {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly overlay = inject(AcOverlayService);
  private readonly unsaved = useUnsavedChangesGuard(() => this.isDirty());

  private loadSeq = 0;

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly saveError = signal<string | null>(null);
  protected readonly featureActive = signal(true);

  protected readonly availableFiles = signal<string[]>([]);
  protected readonly selectedFile = signal('');
  protected readonly content = signal('');
  protected readonly originalContent = signal('');
  protected readonly sizeBytes = signal(0);
  protected readonly modifiedAt = signal<string | null>(null);
  protected readonly validationStatus = signal<JsonValidationResult | null>(null);

  protected readonly canEdit = computed(() => this.session.canEdit('altered-json'));
  protected readonly isDirty = computed(() => this.content() !== this.originalContent());
  protected readonly formattedSize = computed(() => formatJsonByteSize(this.sizeBytes()));
  protected readonly formattedModifiedAt = computed(() => this.modifiedAt() ?? '—');

  protected readonly pageTitle = $localize`:@@admin.cardsJson.title:Altered JSON`;
  protected readonly featureName = $localize`:@@admin.cardsJson.featureName:Cartes Altered`;

  constructor() {
    void this.load();
  }

  canDeactivate(): Promise<boolean> {
    return this.unsaved.canDeactivate();
  }

  protected async load(file?: string): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.loadError.set(null);
    this.saveError.set(null);
    this.validationStatus.set(null);
    try {
      const res = await this.api.getCardsJson(file);
      if (seq !== this.loadSeq) return;
      this.availableFiles.set(res.availableFiles);
      this.selectedFile.set(res.selectedFile);
      this.content.set(res.content);
      this.originalContent.set(res.content);
      this.sizeBytes.set(res.sizeBytes);
      this.modifiedAt.set(res.modifiedAt);
      this.featureActive.set(res.featureActive);
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.loadError.set(
        extractApiError(err, $localize`:@@admin.cardsJson.loadError:Impossible de charger le fichier JSON.`),
      );
    } finally {
      if (seq === this.loadSeq) {
        this.loading.set(false);
      }
    }
  }

  protected async selectFile(file: string): Promise<void> {
    if (file === this.selectedFile() || this.loading() || this.saving()) return;
    if (this.isDirty()) {
      const confirmed = await firstValueFrom(
        openConfirm(this.overlay, {
          title: $localize`:@@admin.cardsJson.unsavedTitle:Modifications non enregistrées`,
          message: $localize`:@@admin.cardsJson.unsavedMessage:Vous avez des modifications non enregistrées. Changer de fichier et les abandonner ?`,
          confirmLabel: $localize`:@@admin.cardsJson.unsavedConfirm:Abandonner`,
          icon: 'triangle-alert',
          danger: true,
        }),
      );
      if (!confirmed) return;
    }
    await this.load(file);
  }

  protected onContentInput(event: Event): void {
    this.content.set((event.target as HTMLTextAreaElement).value);
    if (this.validationStatus() !== null) {
      this.validationStatus.set(null);
    }
    if (this.saveError() !== null) {
      this.saveError.set(null);
    }
  }

  protected validateJson(): boolean {
    const raw = this.content();
    if (raw.trim() === '') {
      this.validationStatus.set({
        ok: false,
        message: $localize`:@@admin.cardsJson.errEmpty:JSON invalide : contenu vide.`,
      });
      return false;
    }
    if (utf8ByteLength(raw) > MAX_JSON_BYTES) {
      this.validationStatus.set({
        ok: false,
        message: $localize`:@@admin.cardsJson.errTooLarge:Le contenu JSON dépasse la taille maximale autorisée (2 Mio).`,
      });
      return false;
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!isTopLevelJsonObject(parsed)) {
        this.validationStatus.set({
          ok: false,
          message: $localize`:@@admin.cardsJson.errNotObject:Schéma JSON invalide : la valeur racine doit être un objet JSON.`,
        });
        return false;
      }
      this.validationStatus.set({
        ok: true,
        message: $localize`:@@admin.cardsJson.validOk:JSON valide (objet racine).`,
      });
      return true;
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : String(err);
      this.validationStatus.set({
        ok: false,
        message: $localize`:@@admin.cardsJson.errSyntax:JSON invalide : ${detail}:detail:`,
      });
      return false;
    }
  }

  protected formatJson(): void {
    if (!this.canEdit() || this.saving()) return;
    const raw = this.content();
    if (raw.trim() === '') {
      this.validationStatus.set({
        ok: false,
        message: $localize`:@@admin.cardsJson.errEmpty:JSON invalide : contenu vide.`,
      });
      return;
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!isTopLevelJsonObject(parsed)) {
        this.validationStatus.set({
          ok: false,
          message: $localize`:@@admin.cardsJson.errNotObject:Schéma JSON invalide : la valeur racine doit être un objet JSON.`,
        });
        return;
      }
      this.content.set(JSON.stringify(parsed, null, 4));
      this.validationStatus.set({
        ok: true,
        message: $localize`:@@admin.cardsJson.formattedOk:JSON formaté (indentation 4 espaces).`,
      });
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : String(err);
      this.validationStatus.set({
        ok: false,
        message: $localize`:@@admin.cardsJson.errFormatSyntax:Impossible de formater — JSON invalide : ${detail}:detail:`,
      });
    }
  }

  protected resetContent(): void {
    if (this.saving()) return;
    this.content.set(this.originalContent());
    this.validationStatus.set(null);
    this.saveError.set(null);
  }

  protected async onSave(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canEdit() || this.saving()) return;
    const file = this.selectedFile();
    if (!file) return;

    this.saveError.set(null);
    if (!this.validateJson()) {
      return;
    }

    this.saving.set(true);
    try {
      const raw = this.content();
      const res = await this.api.saveCardsJson(file, raw);
      this.originalContent.set(raw);
      this.sizeBytes.set(res.sizeBytes);
      this.modifiedAt.set(res.modifiedAt);
      this.validationStatus.set(null);
      this.session.notify(
        $localize`:@@admin.cardsJson.saved:${res.file}:file: enregistré avec succès.`,
      );
    } catch (err: unknown) {
      this.saveError.set(
        extractApiError(err, $localize`:@@admin.cardsJson.saveError:Impossible d’enregistrer le fichier JSON.`),
      );
    } finally {
      this.saving.set(false);
    }
  }
}
