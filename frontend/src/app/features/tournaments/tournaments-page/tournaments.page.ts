import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';

interface TournamentMode {
  id: string;
  label: string;
  color: string;
}

interface TournamentRow {
  id: string;
  name: string;
  players: number;
  games: number;
  mode: { label: string; color: string };
  lastGameAt: string | null;
}

interface TournamentsListResponse {
  loggedIn: boolean;
  modes: TournamentMode[];
  tournaments: TournamentRow[];
  totalCount: number;
  totalPages: number;
  page: number;
  error: string | null;
}

@Component({
  selector: 'app-tournaments-page',
  imports: [RouterLink, AcButton, AcIcon],
  templateUrl: './tournaments.page.html',
  styleUrl: './tournaments.page.scss',
})
export class TournamentsPage {
  private readonly http = inject(HttpClient);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly thresholds = [0, 25, 50, 100];
  protected readonly loading = signal(true);
  protected readonly selectedMode = signal('');
  protected readonly minPlayers = signal(0);
  protected readonly currentPage = signal(1);
  protected readonly data = signal<TournamentsListResponse | null>(null);

  protected readonly pages = computed(() => {
    const total = this.data()?.totalPages ?? 1;
    return Array.from({ length: total }, (_, idx) => idx + 1);
  });

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const mode = (params.get('mode') ?? '').trim();
      const mpRaw = Number(params.get('minPlayers') || '0');
      const mp = this.thresholds.includes(mpRaw) ? mpRaw : 0;
      const p = Math.max(1, Number(params.get('page') || '1') || 1);
      this.selectedMode.set(mode);
      this.minPlayers.set(mp);
      this.currentPage.set(p);
      void this.load(mode, mp, p);
    });
  }

  private async load(mode: string, minPlayers: number, page: number): Promise<void> {
    this.loading.set(true);
    try {
      let hp = new HttpParams().set('page', String(page));
      if (mode) hp = hp.set('mode', mode);
      if (minPlayers > 0) hp = hp.set('minPlayers', String(minPlayers));
      this.data.set(await firstValueFrom(this.http.get<TournamentsListResponse>(this.bootstrap.siteUrl('/api/tournaments/list'), { params: hp })));
    } catch {
      this.data.set({ loggedIn: true, modes: [], tournaments: [], totalCount: 0, totalPages: 0, page: 1, error: 'Network error' });
    } finally {
      this.loading.set(false);
    }
  }

  protected navigateFilters(mode: string, minPlayers: number, page = 1): void {
    void this.router.navigate(['/pages/tournaments'], {
      queryParams: {
        mode: mode || undefined,
        minPlayers: minPlayers > 0 ? minPlayers : undefined,
        page: page > 1 ? page : undefined,
      },
    });
  }
}
