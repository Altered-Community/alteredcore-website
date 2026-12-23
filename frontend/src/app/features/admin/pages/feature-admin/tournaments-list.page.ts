import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { SiteBootstrapService } from '../../../../core/bootstrap/site-bootstrap.service';
import { extractApiError } from '../../../../core/http/api-error';
import { AcIconButton } from '../../../../ui/buttons';
import { AcIcon } from '../../../../ui/icon';
import { AdminApiService } from '../../core/admin-api.service';
import { formatShortDate } from '../../core/admin-format';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminTournamentListItem, AdminTournamentModeBadge } from '../../core/admin.models';
import { AdminFeatureInactiveBanner, AdminPageHeader, AdminPagination } from '../../ui';

const PLAYER_THRESHOLDS = [0, 25, 50, 100] as const;
const PAGE_SIZE = 20;

@Component({
  selector: 'app-admin-tournaments-list-page',
  imports: [RouterLink, AcIconButton, AcIcon, AdminFeatureInactiveBanner, AdminPageHeader, AdminPagination],
  templateUrl: './tournaments-list.page.html',
  styleUrl: './tournaments-list.page.scss',
})
export class AdminTournamentsListPage {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly playerThresholds = PLAYER_THRESHOLDS;

  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly configured = signal(true);
  protected readonly featureActive = signal(true);
  protected readonly liveError = signal<string | null>(null);

  protected readonly modes = signal<AdminTournamentModeBadge[]>([]);
  protected readonly items = signal<AdminTournamentListItem[]>([]);
  protected readonly totalCount = signal(0);
  protected readonly page = signal(1);
  protected readonly totalPages = signal(1);

  protected readonly selectedMode = signal('');
  protected readonly selectedMinPlayers = signal<number>(0);

  protected readonly canViewSettings = computed(() => this.session.hasSection('tournament-settings'));
  protected readonly hasActiveFilters = computed(
    () => this.selectedMode() !== '' || this.selectedMinPlayers() > 0,
  );

  protected readonly pageTitle = $localize`:@@admin.tournaments.title:Tournois`;
  protected readonly featureName = $localize`:@@admin.tournaments.featureName:Tournois`;
  protected readonly viewOnSiteLabel = $localize`:@@admin.tournaments.actionViewOnSite:Voir sur le site`;
  protected readonly rankingActionLabel = $localize`:@@admin.tournaments.actionPlayersRanking:Joueurs et corrections`;

  private loadSeq = 0;
  private lastQueryKey: string | null = null;

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((qp) => {
      const mode = (qp.get('mode') ?? '').trim();
      const rawMinPlayers = Number(qp.get('minPlayers') ?? 0);
      const minPlayers = (PLAYER_THRESHOLDS as readonly number[]).includes(rawMinPlayers) ? rawMinPlayers : 0;
      const rawPage = Number(qp.get('page') ?? 1);
      const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
      const key = JSON.stringify([mode, minPlayers, page]);
      if (key === this.lastQueryKey) return;
      this.lastQueryKey = key;
      this.selectedMode.set(mode);
      this.selectedMinPlayers.set(minPlayers);
      this.page.set(page);
      void this.load();
    });
  }

  protected async load(): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.loadError.set(null);
    this.liveError.set(null);
    try {
      const res = await this.api.listTournaments({
        mode: this.selectedMode() || undefined,
        minPlayers: this.selectedMinPlayers() > 0 ? this.selectedMinPlayers() : undefined,
        page: this.page(),
        pageSize: PAGE_SIZE,
      });
      if (seq !== this.loadSeq) return;
      this.configured.set(res.configured);
      this.featureActive.set(res.featureActive);
      this.liveError.set(res.error ?? null);
      this.modes.set(res.modes);
      this.items.set(res.items);
      this.totalCount.set(res.totalCount);
      this.page.set(Math.max(1, res.page));
      this.totalPages.set(Math.max(1, res.totalPages));
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.loadError.set(
        extractApiError(err, $localize`:@@admin.tournaments.loadError:Impossible de charger la liste des tournois.`),
      );
    } finally {
      if (seq === this.loadSeq) {
        this.loading.set(false);
      }
    }
  }

  protected selectMode(modeKey: string): void {
    if (this.selectedMode() === modeKey || this.loading()) return;
    this.selectedMode.set(modeKey);
    this.page.set(1);
    this.syncQueryParams();
    void this.load();
  }

  protected selectMinPlayers(threshold: number): void {
    if (this.selectedMinPlayers() === threshold || this.loading()) return;
    this.selectedMinPlayers.set(threshold);
    this.page.set(1);
    this.syncQueryParams();
    void this.load();
  }

  protected onPageChange(nextPage: number): void {
    this.page.set(nextPage);
    this.syncQueryParams();
    void this.load();
  }

  protected tournamentFallbackName(id: string): string {
    return $localize`:@@admin.tournaments.fallbackName:Tournoi #${id}:id:`;
  }

  protected externalIdText(id: string): string {
    return $localize`:@@admin.tournaments.externalId:ID externe : ${id}:id:`;
  }

  protected formatDate(raw: string | null): string {
    return formatShortDate(raw);
  }

  protected thresholdLabel(threshold: number): string {
    if (threshold === 0) {
      return $localize`:@@admin.tournaments.minPlayersAny:Tous`;
    }
    return `${threshold}+`;
  }

  protected publicTournamentUrl(tournamentId: string): string {
    return this.bootstrap.siteUrl(`/pages/tournament?id=${encodeURIComponent(tournamentId)}`);
  }

  private syncQueryParams(): void {
    const mode = this.selectedMode();
    const minPlayers = this.selectedMinPlayers();
    const page = this.page();
    this.lastQueryKey = JSON.stringify([mode, minPlayers, page]);
    const queryParams: Record<string, string | number | null> = {
      mode: mode || null,
      minPlayers: minPlayers > 0 ? minPlayers : null,
      page: page > 1 ? page : null,
    };
    void this.router.navigate([], { relativeTo: this.route, queryParams, replaceUrl: true });
  }
}
