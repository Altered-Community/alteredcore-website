import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { extractApiError } from '../../../../core/http/api-error';
import { AcButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminTournamentStanding } from '../../core/admin.models';
import { AdminFeatureInactiveBanner, AdminPageHeader } from '../../ui';

function formatSignedInt(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`;
}

@Component({
  selector: 'app-admin-tournament-ranking-page',
  imports: [AcButton, AcIcon, AcTextValue, AdminFeatureInactiveBanner, AdminPageHeader],
  templateUrl: './tournament-ranking.page.html',
  styleUrl: './tournament-ranking.page.scss',
})
export class AdminTournamentRankingPage {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly route = inject(ActivatedRoute);

  protected readonly tournamentId = signal('');
  protected readonly tournamentName = signal('');
  protected readonly featureActive = signal(true);
  protected readonly standings = signal<AdminTournamentStanding[]>([]);

  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);

  protected readonly expandedPlayerId = signal<string | null>(null);
  protected readonly winsAdjustment = signal('0');
  protected readonly lossesAdjustment = signal('0');
  protected readonly adjustmentNote = signal('');
  protected readonly adjustmentError = signal<string | null>(null);
  protected readonly savingAdjustment = signal(false);

  protected readonly canEdit = computed(() => this.session.canEdit('tournament-ranking'));
  protected readonly pageTitle = computed(() => {
    const label = this.tournamentName() || this.tournamentId();
    if (!label) {
      return $localize`:@@admin.tournamentRanking.titleFallback:Classement du tournoi`;
    }
    return $localize`:@@admin.tournamentRanking.title:Joueurs : ${label}:name:`;
  });

  protected readonly featureName = $localize`:@@admin.tournamentRanking.featureName:Tournois`;
  protected readonly backLabel = $localize`:@@admin.tournamentRanking.backToTournaments:Retour aux tournois`;
  protected readonly notePlaceholder = $localize`:@@admin.tournamentRanking.notePlaceholder:Raison de cette correction…`;

  private loadSeq = 0;

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const id = (params.get('id') ?? '').trim();
      this.tournamentId.set(id);
      this.expandedPlayerId.set(null);
      if (id) {
        void this.load(id);
      } else {
        this.loadSeq++;
        this.loading.set(false);
        this.loadError.set(
          $localize`:@@admin.tournamentRanking.missingId:Aucun identifiant de tournoi spécifié.`,
        );
      }
    });
  }

  protected async load(id: string): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.loadError.set(null);
    try {
      const res = await this.api.getTournamentRanking(id);
      if (seq !== this.loadSeq) return;
      this.tournamentId.set(res.tournamentId);
      this.tournamentName.set(res.tournamentName);
      this.featureActive.set(res.featureActive);
      this.standings.set(res.standings);
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.loadError.set(
        extractApiError(
          err,
          $localize`:@@admin.tournamentRanking.loadError:Impossible de charger le classement de ce tournoi depuis GameApi.`,
        ),
      );
    } finally {
      if (seq === this.loadSeq) {
        this.loading.set(false);
      }
    }
  }

  protected toggleCorrect(player: AdminTournamentStanding): void {
    if (!this.canEdit()) return;
    if (this.expandedPlayerId() === player.id) {
      this.cancelCorrect();
      return;
    }
    this.expandedPlayerId.set(player.id);
    this.winsAdjustment.set(String(player.adminWinsAdjustment));
    this.lossesAdjustment.set(String(player.adminLossesAdjustment));
    this.adjustmentNote.set(player.adminAdjustmentNote ?? '');
    this.adjustmentError.set(null);
  }

  protected cancelCorrect(): void {
    this.expandedPlayerId.set(null);
    this.adjustmentError.set(null);
  }

  protected onWinsInput(event: Event): void {
    this.winsAdjustment.set((event.target as HTMLInputElement).value);
    this.adjustmentError.set(null);
  }

  protected onLossesInput(event: Event): void {
    this.lossesAdjustment.set((event.target as HTMLInputElement).value);
    this.adjustmentError.set(null);
  }

  protected onNoteInput(event: Event): void {
    this.adjustmentNote.set((event.target as HTMLInputElement).value);
    this.adjustmentError.set(null);
  }

  protected formatExistingCorrection(player: AdminTournamentStanding): string {
    const wins = formatSignedInt(player.adminWinsAdjustment);
    const losses = formatSignedInt(player.adminLossesAdjustment);
    const note = player.adminAdjustmentNote ?? '';
    return $localize`:@@admin.tournamentRanking.existingCorrection:Correction actuelle : ${wins}:wins:/${losses}:losses: — ${note}:note:`;
  }

  protected heroOrFaction(player: AdminTournamentStanding): string {
    if (player.hero && player.faction) {
      return `${player.hero} (${player.faction})`;
    }
    return player.hero ?? player.faction ?? '—';
  }

  protected async submitAdjustment(event: Event, player: AdminTournamentStanding): Promise<void> {
    event.preventDefault();
    if (!this.canEdit() || this.savingAdjustment()) return;

    const tid = this.tournamentId();
    if (!tid) return;

    const note = this.adjustmentNote().trim();
    if (!note) {
      this.adjustmentError.set(
        $localize`:@@admin.tournamentRanking.errNoteRequired:Une note est obligatoire.`,
      );
      return;
    }

    const wins = Number.parseInt(this.winsAdjustment().trim() || '0', 10);
    const losses = Number.parseInt(this.lossesAdjustment().trim() || '0', 10);
    if (!Number.isFinite(wins) || !Number.isFinite(losses)) {
      this.adjustmentError.set(
        $localize`:@@admin.tournamentRanking.errInvalidAdjustment:Les ajustements doivent être des nombres entiers.`,
      );
      return;
    }

    this.savingAdjustment.set(true);
    this.adjustmentError.set(null);
    try {
      const res = await this.api.submitTournamentAdjustment(tid, {
        bgaUserId: player.id,
        winsAdjustment: wins,
        lossesAdjustment: losses,
        adjustmentNote: note,
      });
      if (!res.ok) {
        this.adjustmentError.set(
          res.error ||
            $localize`:@@admin.tournamentRanking.saveError:Impossible d’enregistrer la correction.`,
        );
        return;
      }
      this.session.notify($localize`:@@admin.tournamentRanking.saved:Correction enregistrée.`);
      if (this.tournamentId() === tid) {
        this.expandedPlayerId.set(null);
        await this.load(tid);
      }
    } catch (err: unknown) {
      this.adjustmentError.set(
        extractApiError(
          err,
          $localize`:@@admin.tournamentRanking.saveError:Impossible d’enregistrer la correction.`,
        ),
      );
    } finally {
      this.savingAdjustment.set(false);
    }
  }
}
