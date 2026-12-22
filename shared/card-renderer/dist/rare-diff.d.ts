import type { CardRenderData } from './types';
export interface RareStatDiffs {
    mainCost: boolean;
    recallCost: boolean;
    forest: boolean;
    mountain: boolean;
    ocean: boolean;
}
/** True when a formatted display stat string is wrapped in Equinox's `#...#` Rare-divergence markers. */
export declare function isRareDiffMarked(value: unknown): boolean;
/** Strips outer `#...#` Rare-divergence markers from a formatted stat string. */
export declare function stripRareDiffMarker(value: number | string | null | undefined): string;
/**
 * Determines which cost and biome numbers should be rendered in Rare-divergence gold (`#f6cc64`).
 * Honors explicit `#...#` markers in `displayCosts` / `displayPowers` AND optional comparison
 * against the family's `commonCard` (for live Card Forge previews & exports).
 */
export declare function resolveRareStatDiffs(card: CardRenderData, commonCard?: CardRenderData | null): RareStatDiffs;
/** Characters that carry gold offsets: the line without reminders nor spaces. */
export declare function goldBody(line: string): string;
/**
 * Key of a Rare line in `OFFICIAL_GOLD`: FNV-1a (32 bits) of its {@link goldBody}. The Common slot is part of the key of
 * a line that is not marked the same way on every card.
 */
export declare function goldKey(body: string, commonSlot?: string): string;
/**
 * Highlights divergences in a Rare card's effect slot relative to the family's Common card slot
 * using Equinox's `#...#` markup. Already-marked inputs (`#`) are returned unchanged, and
 * parenthetical rules reminders `(…)` are never highlighted.
 *
 * Lines known to be printed otherwise than this comparison guesses take their zones from `OFFICIAL_GOLD`.
 */
export declare function highlightRareEffectDiff(commonSlot: string | null | undefined, rareSlot: string | null | undefined): string;
