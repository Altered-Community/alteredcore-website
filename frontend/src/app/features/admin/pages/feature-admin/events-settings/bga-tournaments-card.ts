import { Component, computed, inject, input, output, signal } from '@angular/core';
import { extractApiError } from '../../../../../core/http/api-error';
import { AcButton } from '../../../../../ui/buttons';
import { AcFileInput, AcTextValue } from '../../../../../ui/fields';
import { AcIcon } from '../../../../../ui/icon';
import { AdminApiService } from '../../../core/admin-api.service';
import { AdminSessionService } from '../../../core/admin-session.service';
import type { AdminBgaTournamentAddPayload, AdminEventsSettingsResponse } from '../../../core/admin.models';

const DIGITS_ONLY_RE = /^\d+$/;
const TIME_HHMM_RE = /^\d{2}:\d{2}$/;
const HTTP_URL_RE = /^https?:\/\//i;
const MAX_BGA_JSON_BYTES = 2 * 1024 * 1024;

@Component({
  selector: 'app-bga-tournaments-card',
  imports: [AcButton, AcFileInput, AcIcon, AcTextValue],
  templateUrl: './bga-tournaments-card.html',
  styleUrl: './bga-tournaments-card.scss',
})
export class BgaTournamentsCard {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);

  readonly bga = input.required<AdminEventsSettingsResponse['bga']>();
  readonly canCreate = input.required<boolean>();
  readonly canEdit = input.required<boolean>();
  readonly changed = output<void>();

  protected readonly bgaDownloadUrl = this.api.eventsBgaDownloadUrl();
  protected readonly bgaJsonFile = signal<File | null>(null);
  protected readonly bgaUploading = signal(false);
  protected readonly bgaAddOpen = signal(false);
  protected readonly bgaAdding = signal(false);
  protected readonly bgaAddError = signal<string | null>(null);

  protected readonly bgaId = signal('');
  protected readonly bgaName = signal('');
  protected readonly bgaSeries = signal('');
  protected readonly bgaStartDate = signal('');
  protected readonly bgaStartTime = signal('20:00');
  protected readonly bgaPlayersMax = signal('');
  protected readonly bgaTournamentFormat = signal('');
  protected readonly bgaDeckFormat = signal('');
  protected readonly bgaGameMode = signal('');
  protected readonly bgaGamePace = signal('');
  protected readonly bgaAllowUndo = signal<'' | '1' | '0'>('');
  protected readonly bgaUrl = signal('');

  protected readonly bgaFileAriaLabel = $localize`:@@admin.eventsSettings.bgaFileAriaLabel:Fichier JSON des tournois BGA`;
  protected readonly bgaIdPlaceholder = $localize`:@@admin.eventsSettings.bgaIdPlaceholder:566604`;
  protected readonly bgaGameModePlaceholder = $localize`:@@admin.eventsSettings.bgaGameModePlaceholder:Normal - Custom Decks & Starter Decks`;
  protected readonly bgaUrlPlaceholder = $localize`:@@admin.eventsSettings.bgaUrlPlaceholder:https://boardgamearena.com/tournament?id=566604`;

  private readonly hasBgaDraft = computed(
    () =>
      this.bgaId() !== '' ||
      this.bgaName() !== '' ||
      this.bgaSeries() !== '' ||
      this.bgaStartDate() !== '' ||
      this.bgaStartTime() !== '20:00' ||
      this.bgaPlayersMax() !== '' ||
      this.bgaTournamentFormat() !== '' ||
      this.bgaDeckFormat() !== '' ||
      this.bgaGameMode() !== '' ||
      this.bgaGamePace() !== '' ||
      this.bgaAllowUndo() !== '' ||
      this.bgaUrl() !== '',
  );

  readonly isDirty = computed(
    () => (this.canEdit() && this.bgaJsonFile() !== null) || (this.canCreate() && this.hasBgaDraft()),
  );

  protected async uploadBgaJson(): Promise<void> {
    if (!this.canEdit() || this.bgaUploading()) return;
    const file = this.bgaJsonFile();
    if (!file) {
      this.session.notify($localize`:@@admin.eventsSettings.bgaNoFile:Aucun fichier sélectionné.`, 'warning');
      return;
    }
    if (file.size > MAX_BGA_JSON_BYTES) {
      this.session.notify(
        $localize`:@@admin.eventsSettings.bgaFileTooLarge:Le fichier JSON est trop volumineux (2 Mo maximum).`,
        'danger',
      );
      return;
    }

    this.bgaUploading.set(true);
    try {
      const res = await this.api.uploadEventsBgaJson(file);
      this.bgaJsonFile.set(null);
      const count = res.count;
      this.session.notify(
        $localize`:@@admin.eventsSettings.bgaUploadSuccess:JSON BGA enregistré (${count}:count: tournois).`,
      );
      this.changed.emit();
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(
          err,
          $localize`:@@admin.eventsSettings.bgaUploadError:Impossible d’importer le fichier JSON BGA.`,
        ),
        'danger',
      );
    } finally {
      this.bgaUploading.set(false);
    }
  }

  protected toggleBgaAddForm(): void {
    this.bgaAddOpen.update((v) => !v);
    this.bgaAddError.set(null);
  }

  protected onBgaInput(
    field: 'id' | 'name' | 'series' | 'startDate' | 'startTime' | 'playersMax' | 'gameMode' | 'url',
    event: Event,
  ): void {
    const val = (event.target as HTMLInputElement).value;
    switch (field) {
      case 'id':
        this.bgaId.set(val);
        break;
      case 'name':
        this.bgaName.set(val);
        break;
      case 'series':
        this.bgaSeries.set(val);
        break;
      case 'startDate':
        this.bgaStartDate.set(val);
        break;
      case 'startTime':
        this.bgaStartTime.set(val);
        break;
      case 'playersMax':
        this.bgaPlayersMax.set(val);
        break;
      case 'gameMode':
        this.bgaGameMode.set(val);
        break;
      case 'url':
        this.bgaUrl.set(val);
        break;
    }
    this.bgaAddError.set(null);
  }

  protected onBgaSelect(field: 'tournamentFormat' | 'deckFormat' | 'gamePace' | 'allowUndo', event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    switch (field) {
      case 'tournamentFormat':
        this.bgaTournamentFormat.set(val);
        break;
      case 'deckFormat':
        this.bgaDeckFormat.set(val);
        break;
      case 'gamePace':
        this.bgaGamePace.set(val);
        break;
      case 'allowUndo':
        this.bgaAllowUndo.set(val === '1' || val === '0' ? val : '');
        break;
    }
    this.bgaAddError.set(null);
  }

  protected async addBgaTournament(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canCreate() || this.bgaAdding()) return;

    const id = this.bgaId().trim();
    const name = this.bgaName().trim();
    const series = this.bgaSeries().trim();
    const startDate = this.bgaStartDate().trim();
    const startTime = this.bgaStartTime().trim();
    const playersMaxRaw = this.bgaPlayersMax().trim();
    const tournamentFormat = this.bgaTournamentFormat().trim();
    const deckFormat = this.bgaDeckFormat().trim();
    const gameMode = this.bgaGameMode().trim();
    const gamePace = this.bgaGamePace().trim();
    const allowUndo = this.bgaAllowUndo();
    const url = this.bgaUrl().trim();

    if (!DIGITS_ONLY_RE.test(id)) {
      this.bgaAddError.set(
        $localize`:@@admin.eventsSettings.bgaErrId:ID invalide — utilisez uniquement des chiffres (identifiant tournoi BGA).`,
      );
      return;
    }
    if (!name) {
      this.bgaAddError.set($localize`:@@admin.eventsSettings.bgaErrName:Le nom du tournoi est obligatoire.`);
      return;
    }
    if (!startDate) {
      this.bgaAddError.set($localize`:@@admin.eventsSettings.bgaErrDate:La date de début est obligatoire.`);
      return;
    }
    if (!TIME_HHMM_RE.test(startTime)) {
      this.bgaAddError.set(
        $localize`:@@admin.eventsSettings.bgaErrTime:Heure de début invalide (format HH:MM requis).`,
      );
      return;
    }
    let playersMax: number | null = null;
    if (playersMaxRaw !== '') {
      const parsedMax = Number(playersMaxRaw);
      if (!Number.isInteger(parsedMax) || parsedMax < 1) {
        this.bgaAddError.set(
          $localize`:@@admin.eventsSettings.bgaErrPlayersMax:Le nombre maximum de joueurs doit être un entier positif.`,
        );
        return;
      }
      playersMax = parsedMax;
    }
    if (!tournamentFormat) {
      this.bgaAddError.set(
        $localize`:@@admin.eventsSettings.bgaErrFormat:Le format de tournoi est obligatoire.`,
      );
      return;
    }
    if (!deckFormat) {
      this.bgaAddError.set($localize`:@@admin.eventsSettings.bgaErrDeck:Le format de deck est obligatoire.`);
      return;
    }
    if (!gameMode) {
      this.bgaAddError.set($localize`:@@admin.eventsSettings.bgaErrGameMode:Le mode de jeu est obligatoire.`);
      return;
    }
    if (!gamePace) {
      this.bgaAddError.set($localize`:@@admin.eventsSettings.bgaErrPace:Le rythme est obligatoire.`);
      return;
    }
    if (!HTTP_URL_RE.test(url)) {
      this.bgaAddError.set(
        $localize`:@@admin.eventsSettings.bgaErrUrl:L’URL est obligatoire et doit commencer par http:// ou https://.`,
      );
      return;
    }

    const payload: AdminBgaTournamentAddPayload = {
      id,
      name,
      series,
      startDate,
      startTime,
      tournamentFormat,
      deckFormat,
      gameMode,
      gamePace,
      allowUndo,
      playersMax,
      url,
    };

    this.bgaAdding.set(true);
    this.bgaAddError.set(null);
    try {
      const res = await this.api.addEventsBgaTournament(payload);
      const count = res.count;
      this.session.notify(
        $localize`:@@admin.eventsSettings.bgaAddSuccess:Tournoi ajouté (${count}:count: au total).`,
      );
      this.resetBgaAddForm();
      this.changed.emit();
    } catch (err: unknown) {
      this.bgaAddError.set(
        extractApiError(err, $localize`:@@admin.eventsSettings.bgaAddError:Impossible d’ajouter le tournoi BGA.`),
      );
    } finally {
      this.bgaAdding.set(false);
    }
  }

  private resetBgaAddForm(): void {
    this.bgaId.set('');
    this.bgaName.set('');
    this.bgaSeries.set('');
    this.bgaStartDate.set('');
    this.bgaStartTime.set('20:00');
    this.bgaPlayersMax.set('');
    this.bgaTournamentFormat.set('');
    this.bgaDeckFormat.set('');
    this.bgaGameMode.set('');
    this.bgaGamePace.set('');
    this.bgaAllowUndo.set('');
    this.bgaUrl.set('');
    this.bgaAddError.set(null);
  }
}
