import type { RarityCounts } from '../../../ui/chips/rarity';
import { rarityOf } from '../../../ui/metier/card-models';
import type { Card } from './models';
import { rarityFromReference } from './models';

export { rarityOf, type RarityCounts };

/**
 * Card helpers shared by the deck views (rarity, type, rarity counts). A deck's legality is the decks API's
 * (`deck-legality.ts`); the formats' rules are read from it too (`format-rules.ts`).
 */

export function typeOf(card: Card): string {
  return (card.cardType?.reference || '').toUpperCase();
}

/** Copies by rarity of deck lines, the hero left out. */
export function rarityCountsFromRefs(
  lines: { cardReference: string; quantity: number; cardTypeReference?: string | null }[],
  heroReference?: string | null,
): RarityCounts {
  const out: RarityCounts = { C: 0, R: 0, U: 0, E: 0 };
  for (const l of lines) {
    if (l.cardTypeReference === 'HERO' || l.cardReference === heroReference) continue;
    const r = rarityFromReference(l.cardReference);
    if (r === 'RARE') out.R += l.quantity;
    else if (r === 'UNIQUE') out.U += l.quantity;
    else if (r === 'EXALTED') out.E += l.quantity;
    else out.C += l.quantity;
  }
  return out;
}
