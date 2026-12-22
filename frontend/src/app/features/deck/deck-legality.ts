import type { DeckLegality } from '../shared/domain/deck-legality';
import { printKey } from '../shared/domain/deck-prints';
import type { DeckStore } from '../shared/domain/deck-store';
import { formatInfo } from '../shared/domain/formats';
import type { Card } from '../shared/domain/models';
import type { AcOverlayService } from '../../ui/overlay';
import { openLegalityDetails } from '../shared/legality-details/legality-details.overlay';

/** Legality shown in the editor: the decks API's answer to the last save (or to the GET); see `DeckStore.legality` for a guest deck. */
export function editorLegality(deck: DeckStore): DeckLegality {
  return deck.legality();
}

/** The problems shown on each deck line, by card reference (`DeckStore.cardIssues`: every print of the card). */
export function lineIssues(deck: DeckStore): ReadonlyMap<string, readonly string[]> {
  const issues = deck.cardIssues();
  const out = new Map<string, readonly string[]>();
  if (!issues.size) return out;
  for (const { card } of deck.lines()) {
    const messages = issues.get(printKey(card.reference));
    if (messages) out.set(card.reference, messages);
  }
  return out;
}

/** The problems of `card` in the deck as one text, for its zoom; empty when none. */
export function cardIssueOf(deck: DeckStore, card: Pick<Card, 'reference'>): string {
  return (deck.cardIssues().get(printKey(card.reference)) ?? []).join(' · ');
}

export function openEditorLegality(overlay: AcOverlayService, deck: DeckStore): void {
  openLegalityDetails(overlay, { format: formatInfo(deck.format()).label, legality: editorLegality(deck), guest: deck.isGuest() });
}
