import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, of, switchMap, tap } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { extractApiError } from '../../../core/http/api-error';
import { AcButton } from '../../../ui/buttons';
import { AcFeatureLink } from '../../../ui/feature-link/feature-link';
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
  imports: [AcButton, AcFeatureLink, AcIcon],
  templateUrl: './tournaments.page.html',
  styleUrl: './tournaments.page.scss',
})
export class TournamentsPage {
  protected readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly route = inject(ActivatedRoute);
  protected readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly thresholds = [0, 25, 50, 100];
  protected readonly loading = signal(true);
  protected readonly selectedMode = signal('');
  protected readonly minPlayers = signal(0);
  protected readonly currentPage = signal(1);
  protected readonly data = signal<TournamentsListResponse | null>(null);
  private readonly reloadTick = signal(0);
  private lastAuthKey: string | null | undefined = undefined;

  protected readonly pageItems = computed<readonly (number | 'ellipsis-start' | 'ellipsis-end')[]>(() => {
    const d = this.data();
    const total = d?.totalPages ?? 1;
    const current = Math.min(Math.max(1, d?.page ?? this.currentPage()), Math.max(1, total));
    if (total <= 7) {
      return Array.from({ length: total }, (_, idx) => idx + 1);
    }
    const items: (number | 'ellipsis-start' | 'ellipsis-end')[] = [1];
    const start = Math.max(2, current - 2);
    const end = Math.min(total - 1, current + 2);
    if (start === 3) items.push(2);
    else if (start > 3) items.push('ellipsis-start');
    for (let p = start; p <= end; p++) items.push(p);
    if (end === total - 2) items.push(total - 1);
    else if (end < total - 2) items.push('ellipsis-end');
    items.push(total);
    return items;
  });

  constructor() {
    effect(() => {
      const key = this.auth.isLoggedIn() ? (this.auth.username?.() ?? '') : null;
      if (this.lastAuthKey !== undefined && this.lastAuthKey !== key) {
        this.reloadTick.update((n) => n + 1);
      }
      this.lastAuthKey = key;
    });

    this.route.queryParamMap
      .pipe(
        tap((params) => {
          const mode = (params.get('mode') ?? '').trim();
          const mpRaw = Number(params.get('minPlayers') || '0');
          const mp = this.thresholds.includes(mpRaw) ? mpRaw : 0;
          const rawPage = (params.get('page') ?? '').trim();
          const parsedPage = /^\d+$/.test(rawPage) ? Number(rawPage) : NaN;
          const p =
            Number.isInteger(parsedPage) && parsedPage >= 1 && parsedPage <= Number.MAX_SAFE_INTEGER
              ? parsedPage
              : 1;
          this.selectedMode.set(mode);
          this.minPlayers.set(mp);
          this.currentPage.set(p);
          this.loading.set(true);
        }),
        switchMap(() => {
          return this.fetchList();
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((res) => {
        this.data.set(res);
        this.loading.set(false);
      });

    effect((onCleanup) => {
      if (this.reloadTick() === 0) return;
      this.loading.set(true);
      const sub = this.fetchList().subscribe((res) => {
        this.data.set(res);
        this.loading.set(false);
      });
      onCleanup(() => sub.unsubscribe());
    });
  }

  private fetchList() {
    let hp = new HttpParams().set('page', String(this.currentPage()));
    const mode = this.selectedMode();
    const minPlayers = this.minPlayers();
    if (mode) hp = hp.set('mode', mode);
    if (minPlayers > 0) hp = hp.set('minPlayers', String(minPlayers));
    return this.http.get<TournamentsListResponse>(this.bootstrap.siteUrl('/api/tournaments/list'), { params: hp }).pipe(
      catchError((err: unknown) => {
        const isUnauthorized = err instanceof HttpErrorResponse && err.status === 401;
        return of<TournamentsListResponse>({
          loggedIn: !isUnauthorized,
          modes: [],
          tournaments: [],
          totalCount: 0,
          totalPages: 0,
          page: 1,
          error: extractApiError(err, $localize`:@@common.error:Une erreur est survenue.`),
        });
      }),
    );
  }

  protected tournamentTitle(t: TournamentRow): string {
    return t.name || $localize`:@@tournaments.untitled:Tournoi #${t.id}:id:`;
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
