import { Component, computed, inject } from '@angular/core';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { cardLocale } from '../../../core/i18n/locale.service';
import { cardImageUrl } from '../../shared/domain/card-art';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';
import { AcOverlayRef } from '../../../ui/overlay';

export interface VoteDeckCardEntry {
  ref: string;
  name: string;
  qty: number;
  type: string;
  rarity: string;
}

export interface VoteDeck {
  id: string;
  faction: string;
  author: string;
  difficulty: string;
  archetypes: string[];
  url: string;
  explanation: string;
  hero: string;
  heroRef: string;
  cards: VoteDeckCardEntry[];
}

export interface DeckVoteDetailData {
  deck: VoteDeck;
  canVote: boolean;
  isFrustrating: () => boolean;
  toggleFrustrating: () => Promise<void>;
}

const CARD_TYPE_ORDER = ['CHARACTER', 'SPELL', 'LANDMARK_PERMANENT', 'EXPEDITION_PERMANENT'];

@Component({
  selector: 'app-deck-vote-detail-overlay',
  imports: [AcButton, AcIcon],
  host: { class: 'ac-overlay-content' },
  templateUrl: './deck-vote-detail.overlay.html',
  styleUrl: './deck-vote-detail.overlay.scss',
})
export class DeckVoteDetailOverlay {
  private readonly ref = inject<AcOverlayRef<void, DeckVoteDetailData>>(AcOverlayRef);
  private readonly features = inject(FeatureAccess, { optional: true });
  protected readonly data = this.ref.data;
  protected readonly showDeckLink = computed(
    () => !!this.data.deck.url && (this.features?.isUrlVisible(this.data.deck.url) ?? true),
  );

  protected readonly cardGroups = groupCardsByType(this.data.deck.cards);

  protected cardImgUrl(ref: string): string {
    return cardImageUrl(ref, cardLocale());
  }

  protected toggleFrustrating(): void {
    void this.data.toggleFrustrating();
  }

  protected close(): void {
    this.ref.close();
  }
}

function groupCardsByType(cards: VoteDeckCardEntry[]): { type: string; count: number; cards: VoteDeckCardEntry[] }[] {
  const groups = new Map<string, VoteDeckCardEntry[]>();
  for (const c of cards) {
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
    .map(([type, list]) => ({
      type,
      count: list.reduce((n, c) => n + c.qty, 0),
      cards: list,
    }));
}
