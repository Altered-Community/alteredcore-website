import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { extractApiError } from '../../../../../core/http/api-error';
import { AcButton, AcIconButton } from '../../../../../ui/buttons';
import { AcTextValue } from '../../../../../ui/fields';
import { AcIcon } from '../../../../../ui/icon';
import { AcOverlayService } from '../../../../../ui/overlay';
import { openConfirm } from '../../../../shared/confirm/confirm.overlay';
import { AdminApiService } from '../../../core/admin-api.service';
import { AdminSessionService } from '../../../core/admin-session.service';
import type { AdminFrontierSeason } from '../../../core/admin.models';

const DEFAULT_FRONTIER_COLOR = '#2f6fed';
const BLANK_FRONTIER_SNAPSHOT = JSON.stringify({
  id: null,
  name: '',
  startDate: '',
  endDate: '',
  color: DEFAULT_FRONTIER_COLOR,
});
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

@Component({
  selector: 'app-frontier-seasons-card',
  imports: [AcButton, AcIconButton, AcIcon, AcTextValue],
  templateUrl: './frontier-seasons-card.html',
  styleUrl: './frontier-seasons-card.scss',
})
export class FrontierSeasonsCard {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly overlay = inject(AcOverlayService);

  readonly seasons = input.required<AdminFrontierSeason[]>();
  readonly canCreate = input.required<boolean>();
  readonly canEdit = input.required<boolean>();
  readonly canDelete = input.required<boolean>();
  readonly changed = output<void>();

  private readonly frontierBaseline = signal(BLANK_FRONTIER_SNAPSHOT);

  protected readonly editingFrontierId = signal<string | null>(null);
  protected readonly frontierName = signal('');
  protected readonly frontierStartDate = signal('');
  protected readonly frontierEndDate = signal('');
  protected readonly frontierColor = signal(DEFAULT_FRONTIER_COLOR);
  protected readonly frontierSaving = signal(false);
  protected readonly frontierDeletingId = signal<string | null>(null);
  protected readonly frontierError = signal<string | null>(null);

  protected readonly frontierNamePlaceholder = $localize`:@@admin.eventsSettings.frontierNamePlaceholder:Saison 3`;
  protected readonly frontierColorPickerLabel = $localize`:@@admin.eventsSettings.frontierColorPickerLabel:Sélecteur de couleur Frontier`;
  protected readonly editActionLabel = $localize`:@@admin.common.edit:Modifier`;
  protected readonly deleteActionLabel = $localize`:@@admin.common.delete:Supprimer`;

  protected readonly frontierColorPickerValue = computed(() => {
    const val = this.frontierColor().trim();
    return HEX_COLOR_RE.test(val) ? val : DEFAULT_FRONTIER_COLOR;
  });

  protected readonly canSaveFrontier = computed(() =>
    this.editingFrontierId() !== null ? this.canEdit() : this.canCreate(),
  );

  private readonly frontierSnapshot = computed(() =>
    JSON.stringify({
      id: this.editingFrontierId(),
      name: this.frontierName(),
      startDate: this.frontierStartDate(),
      endDate: this.frontierEndDate(),
      color: this.frontierColor(),
    }),
  );

  readonly isDirty = computed(
    () => this.canSaveFrontier() && this.frontierSnapshot() !== this.frontierBaseline(),
  );

  protected editFrontierSeason(season: AdminFrontierSeason): void {
    const color = season.color || DEFAULT_FRONTIER_COLOR;
    this.editingFrontierId.set(season.id);
    this.frontierName.set(season.name);
    this.frontierStartDate.set(season.startDate);
    this.frontierEndDate.set(season.endDate);
    this.frontierColor.set(color);
    this.frontierBaseline.set(
      JSON.stringify({
        id: season.id,
        name: season.name,
        startDate: season.startDate,
        endDate: season.endDate,
        color,
      }),
    );
    this.frontierError.set(null);
  }

  protected cancelFrontierEdit(): void {
    this.editingFrontierId.set(null);
    this.frontierName.set('');
    this.frontierStartDate.set('');
    this.frontierEndDate.set('');
    this.frontierColor.set(DEFAULT_FRONTIER_COLOR);
    this.frontierBaseline.set(BLANK_FRONTIER_SNAPSHOT);
    this.frontierError.set(null);
  }

  protected onFrontierInput(field: 'name' | 'startDate' | 'endDate' | 'color', event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    switch (field) {
      case 'name':
        this.frontierName.set(val);
        break;
      case 'startDate':
        this.frontierStartDate.set(val);
        break;
      case 'endDate':
        this.frontierEndDate.set(val);
        break;
      case 'color':
        this.frontierColor.set(val);
        break;
    }
    this.frontierError.set(null);
  }

  protected onFrontierColorPickerInput(event: Event): void {
    this.frontierColor.set((event.target as HTMLInputElement).value);
    this.frontierError.set(null);
  }

  protected async saveFrontierSeason(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canSaveFrontier() || this.frontierSaving()) return;

    const name = this.frontierName().trim();
    const startDate = this.frontierStartDate().trim();
    const endDate = this.frontierEndDate().trim();
    const color = this.frontierColor().trim();

    if (!name || !startDate || !endDate || startDate > endDate || !HEX_COLOR_RE.test(color)) {
      this.frontierError.set(
        $localize`:@@admin.eventsSettings.frontierErrInvalid:Saison invalide — vérifiez le nom, les dates (début ≤ fin) et la couleur (#RRGGBB).`,
      );
      return;
    }

    this.frontierSaving.set(true);
    this.frontierError.set(null);
    try {
      const editId = this.editingFrontierId();
      const payload = { name, startDate, endDate, color };
      if (editId !== null) {
        await this.api.updateFrontierSeason(editId, payload);
      } else {
        await this.api.createFrontierSeason(payload);
      }
      this.session.notify($localize`:@@admin.eventsSettings.frontierSaved:Saison Frontier enregistrée.`);
      this.cancelFrontierEdit();
      this.changed.emit();
    } catch (err: unknown) {
      this.frontierError.set(
        extractApiError(
          err,
          $localize`:@@admin.eventsSettings.frontierSaveError:Impossible d’enregistrer la saison Frontier.`,
        ),
      );
    } finally {
      this.frontierSaving.set(false);
    }
  }

  protected async deleteFrontierSeason(season: AdminFrontierSeason): Promise<void> {
    if (!this.canDelete() || this.frontierDeletingId() !== null) return;
    const name = season.name;
    const confirmed = await firstValueFrom(
      openConfirm(this.overlay, {
        title: $localize`:@@admin.eventsSettings.frontierDeleteTitle:Supprimer la saison Frontier`,
        message: $localize`:@@admin.eventsSettings.frontierDeleteMessage:Supprimer définitivement la saison « ${name}:name: » ?`,
        confirmLabel: $localize`:@@admin.common.delete:Supprimer`,
        icon: 'trash-2',
        danger: true,
      }),
    );
    if (!confirmed) return;

    this.frontierDeletingId.set(season.id);
    try {
      await this.api.deleteFrontierSeason(season.id);
      if (this.editingFrontierId() === season.id) {
        this.cancelFrontierEdit();
      }
      this.session.notify($localize`:@@admin.eventsSettings.frontierDeleted:Saison Frontier supprimée.`);
      this.changed.emit();
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(
          err,
          $localize`:@@admin.eventsSettings.frontierDeleteError:Impossible de supprimer la saison Frontier.`,
        ),
        'danger',
      );
    } finally {
      this.frontierDeletingId.set(null);
    }
  }
}
