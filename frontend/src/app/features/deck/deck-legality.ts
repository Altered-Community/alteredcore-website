import { lineIssuesOf, type DeckLegality } from '../shared/domain/deck-legality';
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

/** The problems shown on each deck line, by card reference: the API's (every print of the card it names) and the copy limits. */
export function lineIssues(deck: DeckStore): ReadonlyMap<string, string[]> {
  return lineIssuesOf(deck.legality(), deck.lines().map((l) => l.card.reference), deck.copyIssues());
}

/** The copy limits `card` exceeds in the deck, all its prints together; empty when none. */
export function copyIssueOf(deck: DeckStore, card: Pick<Card, 'reference'>): string {
  return (deck.copyIssues()?.get(printKey(card.reference)) ?? []).join(' · ');
}

export function openEditorLegality(overlay: AcOverlayService, deck: DeckStore): void {
  openLegalityDetails(overlay, { format: formatInfo(deck.format()).label, legality: editorLegality(deck), guest: deck.isGuest() });
}
