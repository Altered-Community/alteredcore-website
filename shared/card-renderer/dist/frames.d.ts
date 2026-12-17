import type { BiomeVariant, CardRenderData, FactionCode, FrameCategory, FrameTypeId, FrameVariant } from './types';
export declare const CARD_WIDTH = 744;
export declare const CARD_HEIGHT = 1039;
export declare const VALID_FACTIONS: readonly FactionCode[];
export declare const OFFICIAL_SET_LOGOS: Set<string>;
export declare function resolveFactionCode(card: CardRenderData): FactionCode;
export declare function resolveRarityRef(card: CardRenderData): 'COMMON' | 'RARE' | 'EXALTED' | 'UNIQUE';
export declare function isExpeditionPermanent(card: CardRenderData): boolean;
export declare function isLandmarkPermanent(card: CardRenderData): boolean;
/** Auto-selects the frameType from rarity, card type, echo presence, and main effect length. */
export declare function selectFrameType(card: CardRenderData, locale?: string): FrameTypeId;
/** Extract `T1`–`T4` suffix used for frameless illustration paths. */
export declare function frameVariantOf(frameType: FrameTypeId): FrameVariant;
export interface FrameLayoutSpec {
    category: FrameCategory;
    blackBleed: boolean;
    cardNameY: number;
    cardTypeY: number;
    showCosts: boolean;
    showBiomes: boolean;
    showHeroStats: boolean;
    effectsX: number;
    effectsY: number;
    effectsColor: string;
    hasEchoBox: boolean;
}
export declare const FRAME_LAYOUTS: Record<FrameTypeId, FrameLayoutSpec>;
/** Resolve relative frame PNG path under `assetsBaseUrl`. */
export declare function frameAssetPath(faction: FactionCode, frameType: FrameTypeId): string;
export declare function biomeVariants(values: number[]): BiomeVariant[];
export declare const BADGE_VARIANT_FILE: Record<BiomeVariant, 'ZERO' | 'SMALL' | 'MID' | 'BIG'>;
export declare const BIOME_SPECS: readonly [{
    readonly key: "forest";
    readonly file: "FOREST";
    readonly row: "f";
    readonly label: "Forest";
}, {
    readonly key: "mountain";
    readonly file: "MOUNTAIN";
    readonly row: "m";
    readonly label: "Mountain";
}, {
    readonly key: "ocean";
    readonly file: "OCEAN";
    readonly row: "o";
    readonly label: "Ocean";
}];
export declare function collectorNumberOf(card: CardRenderData): string;
export declare function typeLineOf(card: CardRenderData, locale?: string): string;
export declare function artistNameOf(card: CardRenderData): string;
