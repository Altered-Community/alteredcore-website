import { LowerCasePipe, NgTemplateOutlet } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { AcButton, AcIconButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';
import { AcOverlayService } from '../../../ui/overlay';
import { heroPortraitUrl } from '../../shared/domain/card-art';
import {
  DeckVoteDetailOverlay,
  archetypeLabel,
  difficultyLabel,
  type DeckVoteDetailData,
  type VoteDeck,
} from './deck-vote-detail.overlay';

interface VoteTier {
  points: number;
  letter: string;
  label?: string;
}

interface BallotEntry {
  tier: number | null;
  frustrating?: boolean;
}

interface DeckVoteStatePayload {
  state: 'before' | 'open' | 'closed';
  loggedIn?: boolean;
  opensAt: string | null;
  tiers: VoteTier[];
  decks: VoteDeck[];
  votes: Record<string, BallotEntry>;
  placed: number;
  emoji: Record<string, string>;
}

const LEGEND_DIFFICULTIES = ['Easy', 'Medium', 'Complex'] as const;
const LEGEND_ARCHETYPES = ['Combo', 'Aggro', 'Balanced', 'Control', 'Buildup'] as const;

@Component({
  selector: 'app-deck-vote-page',
  imports: [LowerCasePipe, NgTemplateOutlet, AcButton, AcIconButton, AcIcon],
  host: { '(document:keydown.escape)': 'onEscape()' },
  templateUrl: './deck-vote.page.html',
  styleUrl: './deck-vote.page.scss',
})
export class DeckVotePage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly overlay = inject(AcOverlayService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly auth = inject(AuthService);

  protected readonly loading = signal(true);
  protected readonly loadError = signal(false);
  protected readonly payload = signal<DeckVoteStatePayload | null>(null);
  protected readonly votes = signal<Record<string, BallotEntry>>({});
  protected readonly placedCount = computed(() => {
    const decks = this.payload()?.decks ?? [];
    const map = this.votes();
    let count = 0;
    for (const d of decks) {
      const tier = map[d.id]?.tier;
      if (tier !== null && tier !== undefined) count++;
    }
    return count;
  });
  protected readonly selectedDeckId = signal<string | null>(null);
  protected readonly dragOverZone = signal<string | null>(null);
  protected readonly factionFilter = signal<string>('');
  protected readonly statusMessage = signal('');
  protected readonly statusError = signal(false);
  protected readonly savingDecks = signal<ReadonlySet<string>>(new Set());

  private activeDragDeckId: string | null = null;
  private loadToken = 0;
  private lastAuthKey: string | null | undefined = undefined;
  private readonly confirmedVotes = new Map<string, BallotEntry | undefined>();
  private readonly pendingDecks = new Set<string>();

  protected readonly legendDifficulties = LEGEND_DIFFICULTIES;
  protected readonly legendArchetypes = LEGEND_ARCHETYPES;

  protected readonly canVote = computed(() => {
    const p = this.payload();
    return p?.state === 'open' && this.auth.isLoggedIn() && p.loggedIn !== false;
  });

  protected readonly opensAtMessage = computed(() => {
    const opensAt = this.payload()?.opensAt;
    if (!opensAt) return $localize`:@@vote.notOpenYet:Les votes ouvriront prochainement.`;
    return $localize`:@@vote.opensAtParis:Le vote ouvre le ${opensAt}:date: (heure de Paris).`;
  });

  protected readonly factions = computed(() => {
    const decks = this.payload()?.decks ?? [];
    return [...new Set(decks.map((d) => d.faction))].sort();
  });

  protected readonly poolDecks = computed(() => {
    const p = this.payload();
    if (!p) return [];
    const map = this.votes();
    const faction = this.factionFilter();
    return p.decks.filter((d) => {
      const entry = map[d.id];
      if (entry && entry.tier !== null && entry.tier !== undefined) return false;
      if (faction && d.faction !== faction) return false;
      return true;
    });
  });

  protected readonly decksByTier = computed<ReadonlyMap<number, VoteDeck[]>>(() => {
    const decks = this.payload()?.decks ?? [];
    const votes = this.votes();
    const out = new Map<number, VoteDeck[]>();
    for (const d of decks) {
      const tier = votes[d.id]?.tier;
      if (tier === null || tier === undefined) continue;
      let bucket = out.get(tier);
      if (!bucket) {
        bucket = [];
        out.set(tier, bucket);
      }
      bucket.push(d);
    }
    return out;
  });

  constructor() {
    effect(() => {
      const key = this.auth.isLoggedIn() ? (this.auth.username?.() ?? '') : null;
      if (this.lastAuthKey !== undefined && this.lastAuthKey !== key) {
        this.lastAuthKey = key;
        untracked(() => void this.load());
        return;
      }
      this.lastAuthKey = key;
    });
  }

  protected onEscape(): void {
    if ((this.overlay.openCount ?? 0) > 0) return;
    if (this.selectedDeckId()) {
      this.selectedDeckId.set(null);
    }
  }

  ngOnInit(): void {
    void this.load();
  }

  protected difficultyText(raw: string): string {
    return difficultyLabel(raw);
  }

  protected archetypeText(raw: string): string {
    return archetypeLabel(raw);
  }

  protected deckTileLabel(deck: VoteDeck): string {
    const parts = [
      deck.hero,
      deck.author,
      difficultyLabel(deck.difficulty),
      deck.archetypes.map((a) => archetypeLabel(a)).join('/'),
      this.isFrustrating(deck.id) ? $localize`:@@vote.toggleFrustrating:Frustrant` : '',
    ].filter(Boolean);
    return parts.join(' · ');
  }

  protected deckInfoAriaLabel(deck: VoteDeck): string {
    return $localize`:@@vote.deckDetailsFor:Détails du deck — ${deck.hero}:hero: (${deck.author}:author:)`;
  }

  protected decksInTier(points: number): VoteDeck[] {
    return this.decksByTier().get(points) ?? [];
  }

  protected isFrustrating(deckId: string): boolean {
    return !!this.votes()[deckId]?.frustrating;
  }

  protected isDeckSaving(deckId: string): boolean {
    return this.savingDecks().has(deckId);
  }

  protected badges(deck: VoteDeck): string {
    const emoji = this.payload()?.emoji ?? {};
    return [deck.difficulty, ...deck.archetypes].map((k) => emoji[k] ?? '').join('');
  }

  protected heroImgUrl(heroRef: string): string {
    return heroPortraitUrl(heroRef);
  }

  protected openDetail(deck: VoteDeck): void {
    this.overlay.open<DeckVoteDetailOverlay, void, DeckVoteDetailData>(DeckVoteDetailOverlay, {
      title: `${deck.hero} — ${deck.faction}`,
      width: 896,
      data: {
        deck,
        canVote: () => this.canVote(),
        isFrustrating: () => this.isFrustrating(deck.id),
        isSaving: () => this.isDeckSaving(deck.id),
        toggleFrustrating: () => this.toggleFrustrating(deck.id),
      },
    });
  }

  protected onTileClick(deck: VoteDeck): void {
    if (!this.canVote()) {
      this.openDetail(deck);
      return;
    }
    this.selectedDeckId.update((cur) => (cur === deck.id ? null : deck.id));
  }

  protected onZoneClick(tier: number | null): void {
    const sel = this.selectedDeckId();
    if (!sel || !this.canVote()) return;
    this.moveDeck(sel, tier);
  }

  protected onDragStart(deckId: string, event: DragEvent): void {
    if (!this.canVote()) return;
    this.activeDragDeckId = deckId;
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', deckId);
    }
  }

  protected onDragEnd(): void {
    this.activeDragDeckId = null;
    this.dragOverZone.set(null);
  }

  protected onDragOver(zoneKey: string, event: DragEvent): void {
    if (!this.activeDragDeckId || !this.canVote()) return;
    event.preventDefault();
    this.dragOverZone.set(zoneKey);
  }

  protected onDragLeave(zoneKey: string, event: DragEvent): void {
    const current = event.currentTarget;
    const related = event.relatedTarget;
    if (current instanceof HTMLElement && related instanceof Node && current.contains(related)) {
      return;
    }
    if (this.dragOverZone() === zoneKey) this.dragOverZone.set(null);
  }

  protected onDrop(tier: number | null, event: DragEvent): void {
    event.preventDefault();
    const id = this.activeDragDeckId || event.dataTransfer?.getData('text/plain') || null;
    this.activeDragDeckId = null;
    this.dragOverZone.set(null);
    const known = !!id && (this.payload()?.decks.some((d) => d.id === id) ?? false);
    if (id && known && this.canVote()) {
      this.moveDeck(id, tier);
    }
  }

  protected async toggleFrustrating(deckId: string): Promise<void> {
    if (!this.canVote()) return;
    const current = this.votes()[deckId];
    if (!this.confirmedVotes.has(deckId)) {
      this.confirmedVotes.set(deckId, current ? { ...current } : undefined);
    }
    const next: BallotEntry = { tier: current?.tier ?? null, frustrating: !current?.frustrating };
    this.votes.update((map) => ({ ...map, [deckId]: next }));
    await this.enqueueVote(deckId);
  }

  private moveDeck(deckId: string, tier: number | null): void {
    const current = this.votes()[deckId];
    const currentTier = current?.tier ?? null;
    if (currentTier === tier) {
      this.selectedDeckId.set(null);
      return;
    }
    if (!this.confirmedVotes.has(deckId)) {
      this.confirmedVotes.set(deckId, current ? { ...current } : undefined);
    }
    const next: BallotEntry = { tier, frustrating: !!current?.frustrating };
    this.votes.update((map) => ({ ...map, [deckId]: next }));
    this.selectedDeckId.set(null);
    void this.enqueueVote(deckId);
  }

  private async enqueueVote(deckId: string): Promise<void> {
    if (this.savingDecks().has(deckId)) {
      this.pendingDecks.add(deckId);
      return;
    }
    const gen = this.loadToken;
    this.setDeckSaving(deckId, true);
    let failKind: 'generic' | 'closed' | 'unauthorized' | null;

    try {
      do {
        this.pendingDecks.delete(deckId);
        if (gen !== this.loadToken || this.destroyRef.destroyed) return;
        const entry = this.votes()[deckId] ?? { tier: null, frustrating: false };
        this.statusError.set(false);
        try {
          const res = await firstValueFrom(
            this.http.post<{ ok: boolean; placed: number }>(this.bootstrap.siteUrl('/api/deck-vote/vote'), {
              deck: deckId,
              tier: entry.tier,
              frustrating: !!entry.frustrating,
            }),
          );
          if (gen !== this.loadToken || this.destroyRef.destroyed) return;
          if (!res?.ok) {
            failKind = 'generic';
            continue;
          }
          this.confirmedVotes.set(deckId, { tier: entry.tier, frustrating: !!entry.frustrating });
          failKind = null;
          const placed = this.placedCount();
          this.statusMessage.set($localize`:@@vote.saved:Vote enregistré (${placed}:placed: classés).`);
        } catch (err: unknown) {
          if (gen !== this.loadToken || this.destroyRef.destroyed) return;
          if (err instanceof HttpErrorResponse && err.status === 409) {
            const code = (err.error as { error?: unknown } | null)?.error;
            if (code === 'closed') {
              failKind = 'closed';
              this.pendingDecks.delete(deckId);
              this.selectedDeckId.set(null);
              this.payload.update((p) => (p ? { ...p, state: 'closed' } : p));
              break;
            }
          }
          if (err instanceof HttpErrorResponse && err.status === 401) {
            failKind = 'unauthorized';
            this.pendingDecks.delete(deckId);
            this.selectedDeckId.set(null);
            this.payload.update((p) => (p ? { ...p, loggedIn: false } : p));
            this.auth.markUnauthenticated();
            break;
          }
          failKind = 'generic';
        }
      } while (this.pendingDecks.has(deckId) && gen === this.loadToken && !this.destroyRef.destroyed);
    } finally {
      if (gen === this.loadToken && !this.destroyRef.destroyed) {
        this.setDeckSaving(deckId, false);
      }
    }

    if (failKind !== null && gen === this.loadToken && !this.destroyRef.destroyed) {
      const confirmed = this.confirmedVotes.get(deckId);
      this.votes.update((map) => {
        const next = { ...map };
        if (confirmed) {
          next[deckId] = { ...confirmed };
        } else {
          delete next[deckId];
        }
        return next;
      });
      this.statusError.set(true);
      this.statusMessage.set(
        failKind === 'closed'
          ? $localize`:@@vote.closed:Le vote est terminé. Consultation uniquement.`
          : failKind === 'unauthorized'
            ? $localize`:@@vote.loginToVote:Connectez-vous pour enregistrer votre classement.`
            : $localize`:@@vote.saveError:Impossible d’enregistrer le vote.`,
      );
    }
  }

  private setDeckSaving(deckId: string, saving: boolean): void {
    this.savingDecks.update((prev) => {
      const next = new Set(prev);
      if (saving) next.add(deckId);
      else next.delete(deckId);
      return next;
    });
  }

  protected async load(): Promise<void> {
    const token = ++this.loadToken;
    this.loading.set(true);
    this.loadError.set(false);
    try {
      const data = await firstValueFrom(
        this.http.get<DeckVoteStatePayload>(this.bootstrap.siteUrl('/api/deck-vote/state')),
      );
      if (token !== this.loadToken || this.destroyRef.destroyed) return;
      const initialVotes = data.votes ?? {};
      this.confirmedVotes.clear();
      this.pendingDecks.clear();
      this.savingDecks.set(new Set());
      for (const [id, entry] of Object.entries(initialVotes)) {
        this.confirmedVotes.set(id, { tier: entry.tier ?? null, frustrating: !!entry.frustrating });
      }
      this.payload.set(data);
      this.votes.set(initialVotes);
      if (data.loggedIn === false) {
        this.selectedDeckId.set(null);
      }
    } catch {
      if (token !== this.loadToken || this.destroyRef.destroyed) return;
      this.loadError.set(true);
    } finally {
      if (token === this.loadToken && !this.destroyRef.destroyed) {
        this.loading.set(false);
      }
    }
  }
}
