import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { extractApiError } from '../../../../../core/http/api-error';
import { AcButton, AcIconButton } from '../../../../../ui/buttons';
import { AcFileInput, AcTextValue } from '../../../../../ui/fields';
import { AcIcon } from '../../../../../ui/icon';
import { AcOverlayService } from '../../../../../ui/overlay';
import { openConfirm } from '../../../../shared/confirm/confirm.overlay';
import { AdminApiService } from '../../../core/admin-api.service';
import { AdminSessionService } from '../../../core/admin-session.service';
import type { AdminEventBrand } from '../../../core/admin.models';

const BLANK_BRAND_SNAPSHOT = JSON.stringify({
  id: null,
  name: '',
  matchName: '',
  matchSeries: '',
  source: 'all',
  showEveryWeekday: false,
  hasFile: false,
});

@Component({
  selector: 'app-event-brands-card',
  imports: [AcButton, AcIconButton, AcFileInput, AcIcon, AcTextValue],
  templateUrl: './event-brands-card.html',
  styleUrl: './event-brands-card.scss',
})
export class EventBrandsCard {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly overlay = inject(AcOverlayService);

  readonly frontierLogoUrl = input.required<string>();
  readonly frontierLogoCustom = input.required<boolean>();
  readonly eventBrands = input.required<AdminEventBrand[]>();
  readonly canCreate = input.required<boolean>();
  readonly canEdit = input.required<boolean>();
  readonly canDelete = input.required<boolean>();

  readonly frontierLogoChanged = output<{ frontierLogoUrl: string; frontierLogoCustom: boolean }>();
  readonly brandsChanged = output<void>();

  private readonly brandBaseline = signal(BLANK_BRAND_SNAPSHOT);

  protected readonly frontierLogoFile = signal<File | null>(null);
  protected readonly frontierLogoBusy = signal(false);

  protected readonly editingBrandId = signal<string | null>(null);
  protected readonly brandName = signal('');
  protected readonly brandMatchName = signal('');
  protected readonly brandMatchSeries = signal('');
  protected readonly brandSource = signal<'all' | 'bga' | 'physical'>('all');
  protected readonly brandShowEveryWeekday = signal(false);
  protected readonly brandLogoFile = signal<File | null>(null);
  protected readonly brandSaving = signal(false);
  protected readonly brandDeletingId = signal<string | null>(null);
  protected readonly brandError = signal<string | null>(null);

  protected readonly frontierLogoAriaLabel = $localize`:@@admin.eventsSettings.frontierLogoAriaLabel:Fichier image du logo Frontier`;
  protected readonly brandLogoAriaLabel = $localize`:@@admin.eventsSettings.brandLogoAriaLabel:Fichier image du logo d’événement`;
  protected readonly brandNamePlaceholder = $localize`:@@admin.eventsSettings.brandNamePlaceholder:Monday Night TOPCUT`;
  protected readonly brandMatchNamePlaceholder = $localize`:@@admin.eventsSettings.brandMatchNamePlaceholder:monday night topcut`;
  protected readonly brandMatchSeriesPlaceholder = $localize`:@@admin.eventsSettings.brandMatchSeriesPlaceholder:official altered reunion`;
  protected readonly editActionLabel = $localize`:@@admin.common.edit:Modifier`;
  protected readonly deleteActionLabel = $localize`:@@admin.common.delete:Supprimer`;

  protected readonly canSaveBrand = computed(() =>
    this.editingBrandId() !== null ? this.canEdit() : this.canCreate(),
  );

  private readonly brandSnapshot = computed(() =>
    JSON.stringify({
      id: this.editingBrandId(),
      name: this.brandName(),
      matchName: this.brandMatchName(),
      matchSeries: this.brandMatchSeries(),
      source: this.brandSource(),
      showEveryWeekday: this.brandShowEveryWeekday(),
      hasFile: this.brandLogoFile() !== null,
    }),
  );

  readonly isDirty = computed(
    () =>
      (this.canEdit() && this.frontierLogoFile() !== null) ||
      (this.canSaveBrand() && this.brandSnapshot() !== this.brandBaseline()),
  );

  protected async uploadFrontierLogo(): Promise<void> {
    if (!this.canEdit() || this.frontierLogoBusy()) return;
    const file = this.frontierLogoFile();
    if (!file) {
      this.session.notify(
        $localize`:@@admin.eventsSettings.logoEmptyFile:Choisissez un fichier image à importer.`,
        'warning',
      );
      return;
    }

    this.frontierLogoBusy.set(true);
    try {
      const res = await this.api.uploadEventsFrontierLogo(file);
      this.frontierLogoFile.set(null);
      this.frontierLogoChanged.emit({
        frontierLogoUrl: res.frontierLogoUrl,
        frontierLogoCustom: res.frontierLogoCustom,
      });
      this.session.notify($localize`:@@admin.eventsSettings.frontierLogoSaved:Logo Frontier enregistré.`);
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(
          err,
          $localize`:@@admin.eventsSettings.frontierLogoSaveError:Impossible d’importer le logo Frontier.`,
        ),
        'danger',
      );
    } finally {
      this.frontierLogoBusy.set(false);
    }
  }

  protected async deleteFrontierLogo(): Promise<void> {
    if (!this.canDelete() || this.frontierLogoBusy()) return;
    const confirmed = await firstValueFrom(
      openConfirm(this.overlay, {
        title: $localize`:@@admin.eventsSettings.frontierLogoDeleteTitle:Supprimer le logo Frontier`,
        message: $localize`:@@admin.eventsSettings.frontierLogoDeleteMessage:Supprimer le logo Frontier personnalisé ?`,
        confirmLabel: $localize`:@@admin.common.delete:Supprimer`,
        icon: 'trash-2',
        danger: true,
      }),
    );
    if (!confirmed) return;

    this.frontierLogoBusy.set(true);
    try {
      const res = await this.api.deleteEventsFrontierLogo();
      this.frontierLogoChanged.emit({
        frontierLogoUrl: res.frontierLogoUrl,
        frontierLogoCustom: res.frontierLogoCustom,
      });
      this.session.notify($localize`:@@admin.eventsSettings.frontierLogoDeleted:Logo Frontier supprimé.`);
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(
          err,
          $localize`:@@admin.eventsSettings.frontierLogoDeleteError:Impossible de supprimer le logo Frontier.`,
        ),
        'danger',
      );
    } finally {
      this.frontierLogoBusy.set(false);
    }
  }

  protected formatBrandMatchSummary(brand: AdminEventBrand): string {
    const parts: string[] = [];
    if (brand.matchName) {
      const val = brand.matchName;
      parts.push($localize`:@@admin.eventsSettings.matchNamePart:nom : ${val}:value:`);
    }
    if (brand.matchSeries) {
      const val = brand.matchSeries;
      parts.push($localize`:@@admin.eventsSettings.matchSeriesPart:série : ${val}:value:`);
    }
    if (brand.showEveryWeekday) {
      parts.push($localize`:@@admin.eventsSettings.matchWeekdayPart:chaque même jour de la semaine`);
    }
    return parts.join(' · ') || '—';
  }

  protected formatBrandSource(source: AdminEventBrand['source']): string {
    switch (source) {
      case 'bga':
        return $localize`:@@admin.eventsSettings.sourceBga:En ligne uniquement`;
      case 'physical':
        return $localize`:@@admin.eventsSettings.sourcePhysical:Physique uniquement`;
      default:
        return $localize`:@@admin.eventsSettings.sourceAll:Tous les événements`;
    }
  }

  protected editEventBrand(brand: AdminEventBrand): void {
    this.editingBrandId.set(brand.id);
    this.brandName.set(brand.name);
    this.brandMatchName.set(brand.matchName);
    this.brandMatchSeries.set(brand.matchSeries);
    this.brandSource.set(brand.source);
    this.brandShowEveryWeekday.set(brand.showEveryWeekday);
    this.brandLogoFile.set(null);
    this.brandBaseline.set(
      JSON.stringify({
        id: brand.id,
        name: brand.name,
        matchName: brand.matchName,
        matchSeries: brand.matchSeries,
        source: brand.source,
        showEveryWeekday: brand.showEveryWeekday,
        hasFile: false,
      }),
    );
    this.brandError.set(null);
  }

  protected cancelBrandEdit(): void {
    this.editingBrandId.set(null);
    this.brandName.set('');
    this.brandMatchName.set('');
    this.brandMatchSeries.set('');
    this.brandSource.set('all');
    this.brandShowEveryWeekday.set(false);
    this.brandLogoFile.set(null);
    this.brandBaseline.set(BLANK_BRAND_SNAPSHOT);
    this.brandError.set(null);
  }

  protected onBrandInput(field: 'name' | 'matchName' | 'matchSeries', event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    switch (field) {
      case 'name':
        this.brandName.set(val);
        break;
      case 'matchName':
        this.brandMatchName.set(val);
        break;
      case 'matchSeries':
        this.brandMatchSeries.set(val);
        break;
    }
    this.brandError.set(null);
  }

  protected onBrandSourceChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    this.brandSource.set(val === 'bga' || val === 'physical' ? val : 'all');
    this.brandError.set(null);
  }

  protected onBrandWeekdayChange(event: Event): void {
    this.brandShowEveryWeekday.set((event.target as HTMLInputElement).checked);
    this.brandError.set(null);
  }

  protected async saveEventBrand(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canSaveBrand() || this.brandSaving()) return;

    const editId = this.editingBrandId();
    const name = this.brandName().trim();
    const matchName = this.brandMatchName().trim();
    const matchSeries = this.brandMatchSeries().trim();
    const showEveryWeekday = this.brandShowEveryWeekday();
    const file = this.brandLogoFile();

    if (!name || (!matchName && !matchSeries && !showEveryWeekday)) {
      this.brandError.set(
        $localize`:@@admin.eventsSettings.brandErrInvalid:Logo invalide — indiquez un nom et au moins un critère de correspondance (nom, série ou règle du jour de la semaine).`,
      );
      return;
    }
    if (editId === null && !file) {
      this.brandError.set(
        $localize`:@@admin.eventsSettings.brandErrFileRequired:Un fichier image est obligatoire lors de la création d’un logo d’événement.`,
      );
      return;
    }

    this.brandSaving.set(true);
    this.brandError.set(null);
    try {
      await this.api.saveEventBrand(editId, {
        name,
        matchName,
        matchSeries,
        source: this.brandSource(),
        showEveryWeekday,
        file,
      });
      this.session.notify($localize`:@@admin.eventsSettings.brandSaved:Logo d’événement enregistré.`);
      this.cancelBrandEdit();
      this.brandsChanged.emit();
    } catch (err: unknown) {
      this.brandError.set(
        extractApiError(
          err,
          $localize`:@@admin.eventsSettings.brandSaveError:Impossible d’enregistrer le logo d’événement.`,
        ),
      );
    } finally {
      this.brandSaving.set(false);
    }
  }

  protected async deleteEventBrand(brand: AdminEventBrand): Promise<void> {
    if (!this.canDelete() || this.brandDeletingId() !== null) return;
    const name = brand.name;
    const confirmed = await firstValueFrom(
      openConfirm(this.overlay, {
        title: $localize`:@@admin.eventsSettings.brandDeleteTitle:Supprimer le logo d’événement`,
        message: $localize`:@@admin.eventsSettings.brandDeleteMessage:Supprimer définitivement le logo « ${name}:name: » ?`,
        confirmLabel: $localize`:@@admin.common.delete:Supprimer`,
        icon: 'trash-2',
        danger: true,
      }),
    );
    if (!confirmed) return;

    this.brandDeletingId.set(brand.id);
    try {
      await this.api.deleteEventBrand(brand.id);
      if (this.editingBrandId() === brand.id) {
        this.cancelBrandEdit();
      }
      this.session.notify($localize`:@@admin.eventsSettings.brandDeleted:Logo d’événement supprimé.`);
      this.brandsChanged.emit();
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(
          err,
          $localize`:@@admin.eventsSettings.brandDeleteError:Impossible de supprimer le logo d’événement.`,
        ),
        'danger',
      );
    } finally {
      this.brandDeletingId.set(null);
    }
  }
}
