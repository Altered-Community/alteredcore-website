import { LowerCasePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { AcButton, AcIconButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';

interface DeckCardEntry {
  ref: string;
  name: string;
  qty: number;
  type: string;
  rarity: string;
}

interface VoteDeck {
  id: string;
  faction: string;
  author: string;
  difficulty: string;
  archetypes: string[];
  url: string;
  explanation: string;
  hero: string;
  heroRef: string;
  cards: DeckCardEntry[];
}

interface VoteTier {
  points: number;
  letter: string;
}

interface BallotEntry {
  tier: number | null;
  frustrating?: boolean;
}

interface DeckVoteStatePayload {
  loggedIn: boolean;
  state: 'before' | 'open' | 'closed';
  opensAt: string | null;
  tiers: VoteTier[];
  decks: VoteDeck[];
  votes: Record<string, BallotEntry>;
  placed: number;
  emoji: Record<string, string>;
}

const CARD_TYPE_ORDER = ['CHARACTER', 'SPELL', 'LANDMARK_PERMANENT', 'EXPEDITION_PERMANENT'];

@Component({
  selector: 'app-deck-vote-page',
  imports: [LowerCasePipe, AcButton, AcIconButton, AcIcon],
  host: { '(document:keydown.escape)': 'onEscape()' },
  templateUrl: './deck-vote.page.html',
  styleUrl: './deck-vote.page.scss',
})
export class DeckVotePage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly bootstrap = inject(SiteBootstrapService);
  protected readonly auth = inject(AuthService);

  protected readonly loading = signal(true);
  protected readonly payload = signal<DeckVoteStatePayload | null>(null);
  protected readonly votes = signal<Record<string, BallotEntry>>({});
  protected readonly placedCount = signal(0);
  protected readonly selectedDeckId = signal<string | null>(null);
  protected readonly draggingDeckId = signal<string | null>(null);
  protected readonly dragOverZone = signal<string | null>(null);
  protected readonly factionFilter = signal<string>('');
  protected readonly statusMessage = signal('');
  protected readonly statusError = signal(false);
  protected readonly detailDeck = signal<VoteDeck | null>(null);

  protected readonly closeLabel = $localize`:@@vote.closeDialog:Fermer`;
  protected readonly infoLabel = $localize`:@@vote.deckDetails:Détails du deck`;

  protected readonly canVote = computed(() => {
    const p = this.payload();
    return p?.state === 'open' && this.auth.isLoggedIn();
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

  protected readonly detailCardGroups = computed(() => {
    const deck = this.detailDeck();
    if (!deck) return [];
    const groups = new Map<string, DeckCardEntry[]>();
    for (const c of deck.cards) {
      const list = groups.get(c.type) ?? [];
      list.push(c);
      groups.set(c.type, list);
    }
    return [...groups.entries()]
      .sort(([a], [b]) => {
        const ia = CARD_TYPE_ORDER.indexOf(a);
        const ib = CARD_TYPE_ORDER.indexOf(b);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      })
      .map(([type, cards]) => ({
        type,
        count: cards.reduce((n, c) => n + c.qty, 0),
        cards,
      }));
  });

  protected onEscape(): void {
    if (this.detailDeck()) {
      this.detailDeck.set(null);
    } else if (this.selectedDeckId()) {
      this.selectedDeckId.set(null);
    }
  }

  ngOnInit(): void {
    void this.load();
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
    if (!heroRef) return '';
    const cdn = this.bootstrap.services().cdn.replace(/\/$/, '');
    const p = heroRef.split('_');
    if (p[2] === 'A' || p[2] === 'P') p[2] = 'B';
    if (p[1] === 'BISE') p[1] = 'CORE';
    if (p[1] && p[1].endsWith('TOP')) p[1] = p[1].slice(0, -3);
    return `${cdn}/cards/hero/${encodeURIComponent(p.join('_'))}_1.webp`;
  }

  protected cardImgUrl(ref: string): string {
    const cdn = this.bootstrap.services().cdn.replace(/\/$/, '');
    const lang = this.bootstrap.lang();
    const set = ref.split('_')[1] || 'CORE';
    return `${cdn}/cards/${encodeURIComponent(lang)}/${encodeURIComponent(set)}/${encodeURIComponent(ref)}.webp`;
  }

  protected onTileClick(deck: VoteDeck): void {
    if (!this.canVote()) {
      this.detailDeck.set(deck);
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
    this.draggingDeckId.set(deckId);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', deckId);
    }
  }

  protected onDragEnd(): void {
    this.draggingDeckId.set(null);
    this.dragOverZone.set(null);
  }

  protected onDragOver(zoneKey: string, event: DragEvent): void {
    if (!this.draggingDeckId() || !this.canVote()) return;
    event.preventDefault();
    this.dragOverZone.set(zoneKey);
  }

  protected onDragLeave(zoneKey: string): void {
    if (this.dragOverZone() === zoneKey) this.dragOverZone.set(null);
  }

  protected onDrop(tier: number | null, event: DragEvent): void {
    event.preventDefault();
    const id = this.draggingDeckId();
    this.draggingDeckId.set(null);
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
