import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, firstValueFrom, of, switchMap, tap } from 'rxjs';
import { factionIconSrc } from '../../../core/assets';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { extractApiError } from '../../../core/http/api-error';
import { cardLocale, uiLocale } from '../../../core/i18n/locale.service';
import { matchesSearch } from '../../../core/text-search';
import { PageTitle } from '../../../core/router/ac-title.strategy';
import { AcButton, AcIconButton } from '../../../ui/buttons';
import { AcFeatureLink } from '../../../ui/feature-link/feature-link';
import { AcSelect, AcTextValue, type AcOption } from '../../../ui/fields';
import { AcIcon } from '../../../ui/icon';
import { AcCardArt } from '../../../ui/metier/card-art/card-art';
import { PrintedImageAvailability } from '../../../ui/metier/card-art/printed-image-availability';
import { factionColor, factionName } from '../../../ui/metier/factions';
import { canLiveRenderCard, toCardRenderData } from '../../../ui/metier/rendered-card/card-render-data';
import { AcRenderedCard } from '../../../ui/metier/rendered-card/rendered-card';
import { AcUniqueCard } from '../../../ui/metier/unique-card/unique-card';
import { AcOverlayService } from '../../../ui/overlay';
import { openCardZoom } from '../../shared/card-zoom/card-zoom.overlay';
import { heroPortraitUrl, isUniqueReference } from '../../shared/domain/card-art';
import { CardCatalogService } from '../../shared/domain/card-catalog.service';
import { DecksApiService } from '../../shared/domain/decks-api.service';
import { formatInfo } from '../../shared/domain/formats';
import { MAX_DECK_NAME_LENGTH, localizedText, type Card } from '../../shared/domain/models';
import { TournamentHeroesOverlay } from './tournament-heroes.overlay';
import {
  computeFactionDistribution,
  computeHeroDistribution,
  donutBackground,
  type DistributionSegment,
} from './tournament-stats';

export interface TournamentDeckCard {
  reference: string;
  quantity: number;
  name?: string;
}

export interface TournamentDeckVariant {
  games: number;
  cards: TournamentDeckCard[];
}

export interface TournamentPlayer {
  rank: number;
  id: string | number;
  name: string;
  faction: string;
  hero?: string | null;
  wins: number;
  losses: number;
  decks: TournamentDeckVariant[];
}

export interface TournamentDetailResponse {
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

export interface ResolvedDeckEntry {
  reference: string;
  quantity: number;
  name: string;
  isUnique: boolean;
  card: Card;
}

const HERO_TOP_COUNT = 6;

@Component({
  selector: 'app-tournament-detail-page',
  imports: [RouterLink, AcButton, AcIconButton, AcFeatureLink, AcIcon, AcCardArt, AcRenderedCard, AcUniqueCard, AcSelect, AcTextValue],
  templateUrl: './tournament-detail.page.html',
  styleUrl: './tournament-detail.page.scss',
})
export class TournamentDetailPage {
  protected readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly catalog = inject(CardCatalogService);
  private readonly printedImages = inject(PrintedImageAvailability);
  private readonly decksApi = inject(DecksApiService);
  private readonly overlay = inject(AcOverlayService);
  protected readonly features = inject(FeatureAccess);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly pageTitle = inject(PageTitle);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(true);
  protected readonly detail = signal<TournamentDetailResponse | null>(null);
  protected readonly factionFilter = signal('');
  protected readonly heroFilter = signal('');
  protected readonly searchPlayer = signal('');
  protected readonly selectedPlayerId = signal<string | number | null>(null);
  protected readonly selectedVariantIndex = signal(0);
  protected readonly deckViewMode = signal<'cards' | 'list'>('cards');
  protected readonly copying = signal(false);
  protected readonly duplicating = signal(false);
  protected readonly feedback = signal<{ tone: 'danger' | 'success'; message: string } | null>(null);
  private copyTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly currentTournamentId = signal('');
  private readonly authReloadTick = signal(0);
  private lastAuthKey: string | null | undefined = undefined;

  /** Hydrated cards from `CardCatalogService.batch()`, keyed by uppercase card reference. */
  protected readonly cardMap = signal<ReadonlyMap<string, Card>>(new Map());
  protected readonly locale = computed(() => cardLocale());
  private readonly missingPrinted = signal<ReadonlySet<string>>(new Set());
  private readonly requestedRefs = new Set<string>();

  protected readonly searchPh = $localize`:@@tournament.searchPh:Rechercher un joueur…`;
  protected readonly canDuplicateToDeck = computed(
    () => Boolean(this.decksApi.baseUrl) && this.features.canUse('rebuilder', 'decks'),
  );

  protected readonly factions = computed(() => {
    const set = new Set<string>();
    for (const p of this.detail()?.players ?? []) {
      if (p.faction) set.add(p.faction);
    }
    return Array.from(set).sort((a, b) => this.factionLabel(a).localeCompare(this.factionLabel(b)));
  });

  protected readonly heroes = computed(() => {
    const set = new Set<string>();
    for (const p of this.detail()?.players ?? []) {
      const ref = (p.hero ?? '').trim();
      if (ref) set.add(ref);
    }
    return Array.from(set)
      .map((ref) => ({ ref, name: this.resolveCardName(ref) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  protected readonly factionOptions = computed<AcOption[]>(() => [
    { value: '', label: $localize`:@@tournament.allFactions:Toutes les factions` },
    ...this.factions().map((f) => ({ value: f, label: this.factionLabel(f), color: factionColor(f) })),
  ]);

  protected readonly heroOptions = computed<AcOption[]>(() => [
    { value: '', label: $localize`:@@tournament.allHeroes:Tous les héros` },
    ...this.heroes().map((h) => ({ value: h.ref, label: h.name })),
  ]);

  protected readonly factionDist = computed(() => computeFactionDistribution(this.detail()?.players ?? []));
  protected readonly factionDonutBg = computed(() => donutBackground(this.factionDist().segments));

  protected readonly heroDist = computed(() =>
    computeHeroDistribution(this.detail()?.players ?? [], (ref) => this.resolveCardName(ref)),
  );
  protected readonly heroDonutBg = computed(() => donutBackground(this.heroDist().segments));
  protected readonly topHeroSegments = computed<DistributionSegment[]>(() =>
    this.heroDist().segments.slice(0, HERO_TOP_COUNT),
  );
  protected readonly hasMoreHeroes = computed(() => this.heroDist().segments.length > HERO_TOP_COUNT);

  protected readonly filteredPlayers = computed(() => {
    const f = this.factionFilter();
    const h = this.heroFilter();
    const q = this.searchPlayer().trim();
    return (this.detail()?.players ?? [])
      .filter((p) => !f || p.faction === f)
      .filter((p) => !h || (p.hero ?? '').trim() === h)
      .filter((p) => !q || matchesSearch(p.name, q));
  });

  protected readonly activePlayer = computed(() => {
    const id = this.selectedPlayerId();
    const list = this.filteredPlayers();
    return list.find((p) => p.id === id) ?? list[0] ?? null;
  });

  protected readonly activeVariantIndex = computed(() => {
    const decks = this.activePlayer()?.decks ?? [];
    const idx = this.selectedVariantIndex();
    return idx >= 0 && idx < decks.length ? idx : 0;
  });

  protected readonly activeDeck = computed<TournamentDeckVariant | null>(() => {
    const pl = this.activePlayer();
    if (!pl || !pl.decks.length) return null;
    return pl.decks[this.activeVariantIndex()] ?? pl.decks[0] ?? null;
  });

  protected readonly activeDeckHero = computed<Card | null>(() => {
    const pl = this.activePlayer();
    const deck = this.activeDeck();
    if (!pl) return null;
    const heroRef = this.findHeroRef(pl, deck);
    if (!heroRef) return null;
    return this.resolveCard(heroRef, pl.faction);
  });

  protected readonly activeDeckEntries = computed<ResolvedDeckEntry[]>(() => {
    const deck = this.activeDeck();
    if (!deck) return [];
    const heroRef = this.activeDeckHero()?.reference.toUpperCase() ?? null;
    const map = this.cardMap();
    const locale = cardLocale();
    return deck.cards
      .filter((c) => {
        const key = c.reference.trim().toUpperCase();
        if (!key) return false;
        if (heroRef && key === heroRef) return false;
        const hydrated = map.get(key);
        if (hydrated?.cardType?.reference === 'HERO') return false;
        return true;
      })
      .map((c) => {
        const key = c.reference.trim().toUpperCase();
        const card = this.resolveCard(c.reference, this.activePlayer()?.faction, c.name);
        const name = localizedText(card.name, locale) || c.name || c.reference;
        return {
          reference: c.reference,
          quantity: c.quantity,
          name,
          isUnique: isUniqueReference(key),
          card,
        };
      });
  });

  constructor() {
    this.destroyRef.onDestroy(() => clearTimeout(this.copyTimer));

    effect(() => {
      const pl = this.activePlayer();
      if (!pl) return;
      const refs: string[] = [];
      if (pl.hero) refs.push(pl.hero);
      for (const v of pl.decks) {
        for (const c of v.cards) {
          if (c.reference) refs.push(c.reference);
        }
      }
      this.hydrateReferences(refs);
    });

    effect(() => {
      const key = this.auth.isLoggedIn() ? (this.auth.username?.() ?? '') : null;
      if (this.lastAuthKey !== undefined && this.lastAuthKey !== key) {
        this.authReloadTick.update((n) => n + 1);
      }
      this.lastAuthKey = key;
    });

    effect((onCleanup) => {
      if (this.authReloadTick() === 0) return;
      const id = untracked(() => this.currentTournamentId());
      if (!id) return;
      this.loading.set(true);
      this.detail.set(null);
      const sub = this.fetchDetail(id).subscribe((res) => {
        this.detail.set(res);
        this.loading.set(false);
      });
      onCleanup(() => sub.unsubscribe());
    });

    this.route.queryParamMap
      .pipe(
        switchMap((params) => {
          const id = (params.get('id') ?? '').trim();
          this.currentTournamentId.set(id);
          if (!id) {
            this.detail.set(null);
            void this.router.navigateByUrl(this.features.isPageVisible('tournaments') ? '/pages/tournaments' : '/');
            return of<TournamentDetailResponse | null>(null);
          }
          this.loading.set(true);
          this.detail.set(null);
          this.feedback.set(null);
          this.selectedPlayerId.set(null);
          this.selectedVariantIndex.set(0);
          this.factionFilter.set('');
          this.heroFilter.set('');
          this.searchPlayer.set('');
          return this.fetchDetail(id);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((res) => {
        if (res !== null) {
          this.detail.set(res);
          this.loading.set(false);
          const heroRefs = (res.players ?? [])
            .map((p) => (p.hero ?? '').trim())
            .filter(Boolean);
          if (heroRefs.length) {
            this.hydrateReferences(heroRefs);
          }
        }
      });
  }

  private fetchDetail(id: string) {
    const hp = new HttpParams().set('id', id);
    const defaultTitle = $localize`:@@title.tournamentDetail:Tournoi`;
    return this.http.get<TournamentDetailResponse>(this.bootstrap.siteUrl('/api/tournaments/detail'), { params: hp }).pipe(
      tap((res) => {
        if (!this.destroyRef.destroyed) {
          this.pageTitle.set(res.tournamentName || defaultTitle);
        }
      }),
      catchError((err: unknown) => {
        if (err instanceof HttpErrorResponse) {
          if (err.status === 401) {
            if (!this.destroyRef.destroyed) this.pageTitle.set(defaultTitle);
            return of<TournamentDetailResponse>({
              loggedIn: false,
              tournamentId: id,
              error: extractApiError(
                err,
                $localize`:@@tournament.sessionExpired:Votre session a expiré. Veuillez vous reconnecter.`,
              ),
            });
          }
          if (err.status === 404) {
            const notFoundTitle = $localize`:@@tournament.notFound:Tournoi introuvable`;
            if (!this.destroyRef.destroyed) this.pageTitle.set(notFoundTitle);
            return of<TournamentDetailResponse>({
              loggedIn: true,
              tournamentId: id,
              error: extractApiError(err, notFoundTitle),
            });
          }
          if (!this.destroyRef.destroyed) this.pageTitle.set(defaultTitle);
          return of<TournamentDetailResponse>({
            loggedIn: true,
            tournamentId: id,
            error: extractApiError(
              err,
              $localize`:@@tournament.loadError:Impossible de charger ce tournoi.`,
            ),
          });
        }
        if (!this.destroyRef.destroyed) this.pageTitle.set(defaultTitle);
        return of<TournamentDetailResponse>({
          loggedIn: true,
          tournamentId: id,
          error: $localize`:@@tournament.loadError:Impossible de charger ce tournoi.`,
        });
      }),
    );
  }

  protected factionLabel(code: string | null | undefined): string {
    if (!code) return '';
    return factionName(code) || code;
  }

  protected factionIcon(code: string | null | undefined): string {
    return code ? factionIconSrc(code) : '';
  }

  protected loginReturnUrl(id: string): string {
    return '/pages/tournament?id=' + encodeURIComponent(id);
  }

  protected heroBannerUrl(ref: string): string {
    return heroPortraitUrl(ref);
  }

  protected heroBannerStyle(ref: string): string | null {
    const safeUrl = this.heroBannerUrl(ref).replace(/["\\\r\n]/g, '').trim();
    return safeUrl ? `url("${safeUrl}")` : null;
  }

  protected resolveCardName(ref: string | null | undefined, fallback?: string): string {
    const clean = (ref ?? '').trim();
    if (!clean) return fallback ?? '';
    const hydrated = this.cardMap().get(clean.toUpperCase());
    if (hydrated) {
      const name = localizedText(hydrated.name, cardLocale());
      if (name) return name;
    }
    return fallback || clean;
  }

  protected playerHeroLabel(p: TournamentPlayer): string {
    const ref = this.findHeroRef(p, p.decks[0] ?? null);
    if (!ref) return '';
    return this.resolveCardName(ref);
  }

  protected hasNoDeckData(p: TournamentPlayer): boolean {
    return p.decks.length === 0 || p.decks.every((d) => d.cards.length === 0);
  }

  protected variantLabel(index: number): string {
    return $localize`:@@tournament.deckVariant:Deck ${index}:index:`;
  }

  protected zoomAriaLabel(name: string): string {
    return $localize`:@@ui.cardTile.zoom:Agrandir ${name}:name:`;
  }

  protected onFactionChange(value: string): void {
    this.factionFilter.set(value);
  }

  protected onHeroChange(value: string): void {
    this.heroFilter.set(value);
  }

  protected onSearchInput(event: Event): void {
    const el = event.target;
    if (el instanceof HTMLInputElement) this.searchPlayer.set(el.value);
  }

  protected selectPlayer(p: TournamentPlayer): void {
    this.selectedPlayerId.set(p.id);
    this.selectedVariantIndex.set(0);
    this.feedback.set(null);
  }

  protected selectVariant(index: number): void {
    this.selectedVariantIndex.set(index);
    this.feedback.set(null);
  }

  protected openHeroesModal(): void {
    const segments = this.heroDist().segments;
    if (!segments.length) return;
    this.overlay.open(TournamentHeroesOverlay, {
      title: $localize`:@@tournament.allHeroesModalTitle:Tous les héros`,
      data: { segments },
      width: 640,
    });
  }

  protected renderedCardFor(card: Card) {
    if (isUniqueReference(card.reference) || !canLiveRenderCard(card)) return null;
    const key = card.reference.trim().toUpperCase();
    const loc = this.locale();
    const missing =
      this.missingPrinted().has(key) ||
      this.printedImages.status(card.reference, loc, {
        hasCommunityImages: card.hasCommunityImages,
        imageVersion: card.imageVersion,
      }) === 'missing';
    return missing ? toCardRenderData(card, loc, { fallbackLocale: uiLocale() }) : null;
  }

  protected onCardArtLoaded(card: Card): void {
    this.printedImages.markAvailable(card.reference, this.locale(), {
      hasCommunityImages: card.hasCommunityImages,
      imageVersion: card.imageVersion,
    });
  }

  protected onCardArtMissing(card: Card): void {
    const key = card.reference.trim().toUpperCase();
    this.missingPrinted.update((prev) => new Set([...prev, key]));
    this.printedImages.markMissing(card.reference, this.locale(), {
      hasCommunityImages: card.hasCommunityImages,
      imageVersion: card.imageVersion,
    });
  }

  protected openZoom(card: Card): void {
    const hero = this.activeDeckHero();
    const cards = [
      ...(hero ? [hero] : []),
      ...this.activeDeckEntries().map((e) => e.card),
    ];
    openCardZoom(this.overlay, {
      card,
      siblings: cards.length > 1 ? { cards } : undefined,
    });
  }

  protected async copyDecklist(cards: TournamentDeckCard[]): Promise<void> {
    const heroRef = this.activeDeckHero()?.reference ?? null;
    const lines: string[] = [];
    if (heroRef && !cards.some((c) => c.reference.toUpperCase() === heroRef.toUpperCase())) {
      lines.push(`1 ${heroRef}`);
    }
    for (const c of cards) {
      if (heroRef && c.reference.toUpperCase() === heroRef.toUpperCase()) {
        lines.unshift(`${c.quantity || 1} ${c.reference}`);
      } else {
        lines.push(`${c.quantity} ${c.reference}`);
      }
    }
    const clipboard = navigator.clipboard;
    if (!clipboard?.writeText) {
      this.copying.set(false);
      this.feedback.set({
        tone: 'danger',
        message: $localize`:@@deck.page.copyFailed:Copie impossible dans ce navigateur.`,
      });
      return;
    }
    try {
      await clipboard.writeText(lines.join('\n'));
      if (this.destroyRef.destroyed) return;
      this.feedback.set(null);
      this.copying.set(true);
      clearTimeout(this.copyTimer);
      this.copyTimer = setTimeout(() => {
        this.copyTimer = undefined;
        if (!this.destroyRef.destroyed) this.copying.set(false);
      }, 1800);
    } catch {
      if (this.destroyRef.destroyed) return;
      this.copying.set(false);
      this.feedback.set({
        tone: 'danger',
        message: $localize`:@@deck.page.copyFailed:Copie impossible dans ce navigateur.`,
      });
    }
  }

  protected async duplicateDeck(player: TournamentPlayer, cards: TournamentDeckCard[]): Promise<void> {
    const d = this.detail();
    if (!d || this.duplicating() || !this.decksApi.baseUrl) return;
    const deckCards = cards
      .filter((c) => !!c.reference)
      .map((c) => ({ cardReference: c.reference, quantity: Math.max(1, Math.round(c.quantity || 1)) }));
    const heroRef = this.activeDeckHero()?.reference?.trim() ?? '';
    if (heroRef && !deckCards.some((c) => c.cardReference.trim().toUpperCase() === heroRef.toUpperCase())) {
      deckCards.unshift({ cardReference: heroRef, quantity: 1 });
    }
    if (!deckCards.length) return;
    const startTournamentId = d.tournamentId;
    const fmt = formatInfo(d.deckFormat).value;
    const rawName = `${d.tournamentName ?? d.tournamentId} — ${player.name}`.trim() || 'Deck';
    const deckName = rawName.slice(0, MAX_DECK_NAME_LENGTH);
    this.duplicating.set(true);
    this.feedback.set(null);
    try {
      const created = await firstValueFrom(
        this.decksApi.create({
          name: deckName,
          format: fmt,
          isPublic: false,
          isDraft: false,
          deckCards,
        }),
      );
      if (this.destroyRef.destroyed || this.detail()?.tournamentId !== startTournamentId) return;
      if (created?.id) {
        if (this.features.isPageVisible('deck')) {
          void this.router.navigate(['/pages/decks', created.id]);
        } else {
          this.feedback.set({
            tone: 'success',
            message: $localize`:@@deck.page.duplicated:Deck dupliqué.`,
          });
        }
      } else {
        this.feedback.set({ tone: 'danger', message: $localize`:@@common.error:Une erreur est survenue.` });
      }
    } catch {
      if (this.destroyRef.destroyed || this.detail()?.tournamentId !== startTournamentId) return;
      this.feedback.set({ tone: 'danger', message: $localize`:@@common.error:Une erreur est survenue.` });
    } finally {
      if (!this.destroyRef.destroyed) this.duplicating.set(false);
    }
  }

  private findHeroRef(player: TournamentPlayer, deck: TournamentDeckVariant | null): string | null {
    const explicit = (player.hero ?? '').trim();
    if (explicit) return explicit;
    if (!deck) return null;
    const map = this.cardMap();
    for (const c of deck.cards) {
      const key = c.reference.trim().toUpperCase();
      if (map.get(key)?.cardType?.reference === 'HERO') return c.reference;
    }
    return null;
  }

  private resolveCard(ref: string, factionCode?: string | null, fallbackName?: string): Card {
    const key = ref.trim().toUpperCase();
    const hit = this.cardMap().get(key);
    if (hit) return hit;
    return {
      reference: ref,
      name: fallbackName || ref,
      faction: factionCode ? { code: factionCode, name: this.factionLabel(factionCode) } : undefined,
    };
  }

  private hydrateReferences(rawRefs: readonly string[]): void {
    const current = untracked(() => this.cardMap());
    const missing: string[] = [];
    for (const raw of rawRefs) {
      const key = raw.trim().toUpperCase();
      if (!key || current.has(key) || this.requestedRefs.has(key)) continue;
      this.requestedRefs.add(key);
      missing.push(key);
    }
    if (!missing.length) return;
    this.catalog
      .batch(missing, cardLocale())
      .pipe(
        catchError(() => {
          for (const key of missing) this.requestedRefs.delete(key);
          return of([] as Card[]);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((cards) => {
        if (!cards.length) return;
        this.cardMap.update((prev) => {
          const next = new Map(prev);
          for (const c of cards) {
            if (c.reference) next.set(c.reference.trim().toUpperCase(), c);
          }
          return next;
        });
      });
  }
}
