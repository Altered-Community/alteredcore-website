import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, firstValueFrom, of, switchMap, tap } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { PageTitle } from '../../../core/router/ac-title.strategy';
import { DecksApiService } from '../../shared/domain/decks-api.service';
import { formatInfo } from '../../shared/domain/formats';
import { AcButton } from '../../../ui/buttons';
import { AcFeatureLink } from '../../../ui/feature-link/feature-link';
import { AcIcon } from '../../../ui/icon';

interface TournamentDeckCard {
  reference: string;
  quantity: number;
  name?: string;
}

interface TournamentPlayer {
  rank: number;
  id: string | number;
  name: string;
  faction: string;
  wins: number;
  losses: number;
  decks: { games: number; cards: TournamentDeckCard[] }[];
}

interface TournamentDetailResponse {
  loggedIn: boolean;
  tournamentId: string;
  tournamentName?: string;
  localization?: string;
  description?: string;
  totalGames?: number;
  deckFormat?: string;
  mode?: { label: string; color: string };
  bgaUrl?: string;
  players?: TournamentPlayer[];
  error: string | null;
}

@Component({
  selector: 'app-tournament-detail-page',
  imports: [RouterLink, AcButton, AcFeatureLink, AcIcon],
  templateUrl: './tournament-detail.page.html',
  styleUrl: './tournament-detail.page.scss',
})
export class TournamentDetailPage {
  protected readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly decksApi = inject(DecksApiService);
  protected readonly features = inject(FeatureAccess);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly pageTitle = inject(PageTitle);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(true);
  protected readonly detail = signal<TournamentDetailResponse | null>(null);
  protected readonly factionFilter = signal('');
  protected readonly searchPlayer = signal('');
  protected readonly selectedPlayerId = signal<string | number | null>(null);
  protected readonly copying = signal(false);
  protected readonly duplicating = signal(false);
  protected readonly feedback = signal<string | null>(null);

  protected readonly searchPh = $localize`:@@tournament.searchPh:Rechercher un joueur…`;
  protected readonly canDuplicateToDeck = computed(() => this.features.canUse('rebuilder', 'decks'));

  protected readonly factions = computed(() => {
    const set = new Set<string>();
    for (const p of this.detail()?.players ?? []) {
      if (p.faction) set.add(p.faction);
    }
    return Array.from(set).sort();
  });

  protected readonly filteredPlayers = computed(() => {
    const f = this.factionFilter();
    const q = this.searchPlayer().trim().toLowerCase();
    return (this.detail()?.players ?? [])
      .filter((p) => !f || p.faction === f)
      .filter((p) => !q || p.name.toLowerCase().includes(q));
  });

  protected readonly activePlayer = computed(() => {
    const id = this.selectedPlayerId();
    const list = this.filteredPlayers();
    return list.find((p) => p.id === id) ?? list[0] ?? null;
  });

  constructor() {
    this.route.queryParamMap
      .pipe(
        switchMap((params) => {
          const id = (params.get('id') ?? '').trim();
          if (!id) {
            void this.router.navigateByUrl(this.features.isPageVisible('tournaments') ? '/pages/tournaments' : '/');
            return of<TournamentDetailResponse | null>(null);
          }
          this.loading.set(true);
          this.feedback.set(null);
          const hp = new HttpParams().set('id', id);
          return this.http.get<TournamentDetailResponse>(this.bootstrap.siteUrl('/api/tournaments/detail'), { params: hp }).pipe(
            tap((res) => {
              if (res.tournamentName) {
                this.pageTitle.set(res.tournamentName);
              }
            }),
            catchError(() =>
              of<TournamentDetailResponse>({
                loggedIn: true,
                tournamentId: id,
                error: $localize`:@@tournament.notFound:Tournoi introuvable`,
              }),
            ),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((res) => {
        if (res !== null) {
          this.detail.set(res);
          this.loading.set(false);
        }
      });
  }

  protected onFactionChange(event: Event): void {
    const el = event.target;
    if (el instanceof HTMLSelectElement) this.factionFilter.set(el.value);
  }

  protected onSearchInput(event: Event): void {
    const el = event.target;
    if (el instanceof HTMLInputElement) this.searchPlayer.set(el.value);
  }

  protected selectPlayer(p: TournamentPlayer): void {
    this.selectedPlayerId.set(p.id);
    this.feedback.set(null);
  }

  protected copyDecklist(cards: TournamentDeckCard[]): void {
    const lines = cards.map((c) => `${c.quantity} ${c.reference}`).join('\n');
    void navigator.clipboard?.writeText(lines);
    this.copying.set(true);
    setTimeout(() => this.copying.set(false), 1800);
  }

  protected async duplicateDeck(player: TournamentPlayer, cards: TournamentDeckCard[]): Promise<void> {
    const d = this.detail();
    if (!d || this.duplicating() || !this.decksApi.baseUrl) return;
    const deckCards = cards
      .filter((c) => !!c.reference)
      .map((c) => ({ cardReference: c.reference, quantity: Math.max(1, Math.round(c.quantity || 1)) }));
    if (!deckCards.length) return;
    const fmt = formatInfo(d.deckFormat).value;
    this.duplicating.set(true);
    this.feedback.set(null);
    try {
      const created = await firstValueFrom(
        this.decksApi.create({
          name: `${d.tournamentName ?? d.tournamentId} — ${player.name}`.trim() || 'Deck',
          format: fmt,
          isPublic: false,
          isDraft: false,
          deckCards,
        }),
      );
      if (created?.id) {
        if (this.features.isPageVisible('deck')) {
          void this.router.navigate(['/pages/deck'], { queryParams: { id: created.id } });
        }
      } else {
        this.feedback.set($localize`:@@common.error:Une erreur est survenue.`);
      }
    } catch {
      this.feedback.set($localize`:@@common.error:Une erreur est survenue.`);
    } finally {
      this.duplicating.set(false);
    }
  }
}
