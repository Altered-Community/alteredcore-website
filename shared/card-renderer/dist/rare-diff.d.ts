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
/**
 * Highlights divergences in a Rare card's effect slot relative to the family's Common card slot
 * using Equinox's `#...#` markup. Already-marked inputs (`#`) are returned unchanged, and
 * parenthetical rules reminders `(…)` are never highlighted.
 */
export declare function highlightRareEffectDiff(commonSlot: string | null | undefined, rareSlot: string | null | undefined): string;
