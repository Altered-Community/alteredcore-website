import { LowerCasePipe, NgTemplateOutlet } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { AcButton, AcIconButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';
import { AcOverlayService } from '../../../ui/overlay';
import { heroPortraitUrl } from '../../shared/domain/card-art';
import {
  DeckVoteDetailOverlay,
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
  protected readonly auth = inject(AuthService);

  protected readonly loading = signal(true);
  protected readonly payload = signal<DeckVoteStatePayload | null>(null);
  protected readonly votes = signal<Record<string, BallotEntry>>({});
  protected readonly placedCount = signal(0);
  protected readonly selectedDeckId = signal<string | null>(null);
  protected readonly dragOverZone = signal<string | null>(null);
  protected readonly factionFilter = signal<string>('');
  protected readonly statusMessage = signal('');
  protected readonly statusError = signal(false);

  private activeDragDeckId: string | null = null;

  protected readonly legendDifficulties = LEGEND_DIFFICULTIES;
  protected readonly legendArchetypes = LEGEND_ARCHETYPES;

  protected readonly canVote = computed(() => {
    const p = this.payload();
    return p?.state === 'open' && this.auth.isLoggedIn();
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

  protected onEscape(): void {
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

  protected deckTileLabel(deck: VoteDeck): string {
    const parts = [deck.hero, deck.author, difficultyLabel(deck.difficulty), deck.archetypes.join('/')].filter(Boolean);
    return parts.join(' · ');
  }

  protected deckInfoAriaLabel(deck: VoteDeck): string {
    return $localize`:@@vote.deckDetailsFor:Détails du deck — ${deck.hero}:hero: (${deck.author}:author:)`;
  }

  protected decksInTier(points: number): VoteDeck[] {
    const decks = this.payload()?.decks ?? [];
    const map = this.votes();
    return decks.filter((d) => map[d.id]?.tier === points);
  }

  protected isFrustrating(deckId: string): boolean {
    return !!this.votes()[deckId]?.frustrating;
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
        canVote: this.canVote(),
        isFrustrating: () => this.isFrustrating(deck.id),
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

  protected onDragLeave(zoneKey: string): void {
    if (this.dragOverZone() === zoneKey) this.dragOverZone.set(null);
  }

  protected onDrop(tier: number | null, event: DragEvent): void {
    event.preventDefault();
    const id = this.activeDragDeckId || event.dataTransfer?.getData('text/plain') || null;
    this.activeDragDeckId = null;
    this.dragOverZone.set(null);
    if (id && this.canVote()) {
      this.moveDeck(id, tier);
    }
  }

  protected async toggleFrustrating(deckId: string): Promise<void> {
    if (!this.canVote()) return;
    const current = this.votes()[deckId] ?? { tier: null, frustrating: false };
    const next: BallotEntry = { tier: current.tier ?? null, frustrating: !current.frustrating };
    this.votes.update((map) => ({ ...map, [deckId]: next }));
    await this.saveVote(deckId, next);
  }

  private moveDeck(deckId: string, tier: number | null): void {
    const current = this.votes()[deckId] ?? { tier: null, frustrating: false };
    if (current.tier === tier) {
      this.selectedDeckId.set(null);
      return;
    }
    const next: BallotEntry = { tier, frustrating: !!current.frustrating };
    this.votes.update((map) => ({ ...map, [deckId]: next }));
    this.selectedDeckId.set(null);
    void this.saveVote(deckId, next);
  }

  private async saveVote(deckId: string, entry: BallotEntry): Promise<void> {
    this.statusError.set(false);
    try {
      const res = await firstValueFrom(
        this.http.post<{ ok: boolean; placed: number }>(this.bootstrap.siteUrl('/api/deck-vote/vote'), {
          deck: deckId,
          tier: entry.tier,
          frustrating: !!entry.frustrating,
        }),
      );
      this.placedCount.set(res.placed);
      this.statusMessage.set($localize`:@@vote.saved:Vote enregistré (${res.placed}:placed: classés).`);
    } catch {
      this.statusError.set(true);
      this.statusMessage.set($localize`:@@vote.saveError:Impossible d’enregistrer le vote.`);
    }
  }

  private async load(): Promise<void> {
    this.loading.set(true);
    try {
      const data = await firstValueFrom(
        this.http.get<DeckVoteStatePayload>(this.bootstrap.siteUrl('/api/deck-vote/state')),
      );
      this.payload.set(data);
      this.votes.set(data.votes ?? {});
      this.placedCount.set(data.placed ?? 0);
    } finally {
      this.loading.set(false);
    }
  }
}
