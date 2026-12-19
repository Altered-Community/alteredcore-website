import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, of } from 'rxjs';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { cardLocale, uiLocale } from '../../../core/i18n/locale.service';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';
import { AcCardArt } from '../../../ui/metier/card-art/card-art';
import { PrintedImageAvailability } from '../../../ui/metier/card-art/printed-image-availability';
import { canLiveRenderCard, toCardRenderData } from '../../../ui/metier/rendered-card/card-render-data';
import { AcRenderedCard } from '../../../ui/metier/rendered-card/rendered-card';
import { AcUniqueCard } from '../../../ui/metier/unique-card/unique-card';
import { AcOverlayRef, AcOverlayService } from '../../../ui/overlay';
import { openCardZoom } from '../../shared/card-zoom/card-zoom.overlay';
import { isUniqueReference } from '../../shared/domain/card-art';
import { CardCatalogService } from '../../shared/domain/card-catalog.service';
import type { Card } from '../../shared/domain/models';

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
  canVote: boolean | (() => boolean);
  isFrustrating: () => boolean;
  isSaving?: () => boolean;
  toggleFrustrating: () => Promise<void>;
}

const CARD_TYPE_ORDER = ['CHARACTER', 'SPELL', 'LANDMARK_PERMANENT', 'EXPEDITION_PERMANENT'];

export function difficultyLabel(raw: string): string {
  switch (raw) {
    case 'Easy':
      return $localize`:@@vote.difficulty.easy:Facile`;
    case 'Medium':
      return $localize`:@@vote.difficulty.medium:Moyen`;
    case 'Complex':
      return $localize`:@@vote.difficulty.complex:Complexe`;
    default:
      return raw;
  }
}

export function archetypeLabel(raw: string): string {
  switch (raw) {
    case 'Balanced':
      return $localize`:@@vote.archetype.balanced:Équilibré`;
    case 'Control':
      return $localize`:@@vote.archetype.control:Contrôle`;
    case 'Buildup':
      return $localize`:@@vote.archetype.buildup:Montée en puissance`;
    default:
      return raw;
  }
}

export function cardTypeLabel(raw: string): string {
  switch (raw) {
    case 'CHARACTER':
      return $localize`:@@core.deckGroup.characters:Personnages`;
    case 'SPELL':
      return $localize`:@@core.deckGroup.spells:Sorts`;
    case 'LANDMARK_PERMANENT':
      return $localize`:@@core.deckGroup.permanents:Permanents`;
    case 'EXPEDITION_PERMANENT':
      return $localize`:@@vote.type.expedition:Permanents d’expédition`;
    default:
      return raw;
  }
}

@Component({
  selector: 'app-deck-vote-detail-overlay',
  imports: [AcButton, AcIcon, AcCardArt, AcRenderedCard, AcUniqueCard],
  host: { class: 'ac-overlay-content' },
  templateUrl: './deck-vote-detail.overlay.html',
  styleUrl: './deck-vote-detail.overlay.scss',
})
export class DeckVoteDetailOverlay {
  private readonly ref = inject<AcOverlayRef<void, DeckVoteDetailData>>(AcOverlayRef);
  private readonly overlay = inject(AcOverlayService);
  private readonly catalog = inject(CardCatalogService);
  private readonly printedImages = inject(PrintedImageAvailability);
  private readonly destroyRef = inject(DestroyRef);
  private readonly features = inject(FeatureAccess, { optional: true });

  protected readonly data = this.ref.data;
  protected readonly locale = cardLocale();
  protected readonly showDeckLink = computed(
    () => !!this.data.deck.url && (this.features?.isUrlVisible(this.data.deck.url) ?? true),
  );
  protected readonly difficultyText = difficultyLabel(this.data.deck.difficulty);
  protected readonly cardGroups = groupCardsByType(this.data.deck.cards);
  private readonly hydratedUniques = signal<ReadonlyMap<string, Card>>(new Map());
  private readonly missingPrinted = signal<ReadonlySet<string>>(new Set());
  private readonly resolvedCards = computed<ReadonlyMap<string, Card>>(() => {
    const hydrated = this.hydratedUniques();
    const out = new Map<string, Card>();
    for (const entry of this.data.deck.cards) {
      const key = entry.ref.trim().toUpperCase();
      if (out.has(key)) continue;
      out.set(
        key,
        hydrated.get(key) ?? {
          reference: entry.ref,
          name: entry.name || entry.ref,
          cardType: entry.type ? { reference: entry.type } : undefined,
          rarity: entry.rarity ? { reference: entry.rarity } : undefined,
        },
      );
    }
    return out;
  });

  constructor() {
    const allRefs = [...new Set(this.data.deck.cards.map((c) => c.ref).filter(Boolean))];
    if (allRefs.length) {
      this.catalog
        .batch(allRefs, cardLocale())
        .pipe(
          catchError(() => of([] as Card[])),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe((cards) => {
          if (!cards.length) return;
          this.hydratedUniques.set(new Map(cards.map((c) => [c.reference.trim().toUpperCase(), c])));
        });
    }
  }

  protected renderedCardFor(entry: VoteDeckCardEntry) {
    if (isUniqueReference(entry.ref)) return null;
    const card = this.resolveCard(entry);
    if (!canLiveRenderCard(card)) return null;
    const key = entry.ref.trim().toUpperCase();
    const missing =
      this.missingPrinted().has(key) ||
      this.printedImages.status(card.reference, this.locale, {
        hasCommunityImages: card.hasCommunityImages,
        imageVersion: card.imageVersion,
      }) === 'missing';
    return missing ? toCardRenderData(card, this.locale, { fallbackLocale: uiLocale() }) : null;
  }

  protected onArtLoaded(entry: VoteDeckCardEntry): void {
    const card = this.resolveCard(entry);
    this.printedImages.markAvailable(card.reference, this.locale, {
      hasCommunityImages: card.hasCommunityImages,
      imageVersion: card.imageVersion,
    });
  }

  protected onArtMissing(entry: VoteDeckCardEntry): void {
    const card = this.resolveCard(entry);
    const key = entry.ref.trim().toUpperCase();
    this.missingPrinted.update((prev) => new Set([...prev, key]));
    this.printedImages.markMissing(card.reference, this.locale, {
      hasCommunityImages: card.hasCommunityImages,
      imageVersion: card.imageVersion,
    });
  }

  protected isUnique(ref: string): boolean {
    return isUniqueReference(ref);
  }

  protected resolveCard(entry: VoteDeckCardEntry): Card {
    const key = entry.ref.trim().toUpperCase();
    return (
      this.resolvedCards().get(key) ?? {
        reference: entry.ref,
        name: entry.name || entry.ref,
        cardType: entry.type ? { reference: entry.type } : undefined,
        rarity: entry.rarity ? { reference: entry.rarity } : undefined,
      }
    );
  }

  protected zoomLabel(name: string): string {
    return $localize`:@@ui.cardTile.zoom:Agrandir ${name}:name:`;
  }

  protected openZoom(entry: VoteDeckCardEntry): void {
    const orderedCards = this.cardGroups.flatMap((g) => g.cards.map((c) => this.resolveCard(c)));
    openCardZoom(this.overlay, {
      card: this.resolveCard(entry),
      siblings: orderedCards.length > 1 ? { cards: orderedCards } : undefined,
    });
  }

  protected canVote(): boolean {
    const v = this.data.canVote;
    return typeof v === 'function' ? v() : v;
  }

  protected isSaving(): boolean {
    return this.data.isSaving?.() ?? false;
  }

  protected archetypeText(raw: string): string {
    return archetypeLabel(raw);
  }

  protected toggleFrustrating(): void {
    if (this.isSaving() || !this.canVote()) return;
    void this.data.toggleFrustrating();
  }

  protected close(): void {
    this.ref.close();
  }
}

function groupCardsByType(
  cards: VoteDeckCardEntry[],
): { type: string; label: string; count: number; cards: VoteDeckCardEntry[] }[] {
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
      label: cardTypeLabel(type),
      count: list.reduce((n, c) => n + c.qty, 0),
      cards: list,
    }));
}
