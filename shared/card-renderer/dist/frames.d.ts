import type { BiomeVariant, CardLocale, CardRenderData, FactionCode, FrameCategory, FrameTypeId, FrameVariant } from './types';
export declare const CARD_WIDTH = 744;
export declare const CARD_HEIGHT = 1039;
export declare const VALID_FACTIONS: readonly FactionCode[];
/** Heroes printed with 3 Landmark slots instead of the standard 2. */
export declare const THREE_LANDMARK_HERO_RE: RegExp;
export declare const OFFICIAL_SET_LOGOS: Set<string>;
export type PermanentReminderKind = 'landmark' | 'expedition' | 'feat' | 'token_landmark';
export declare function permanentReminderText(kind: PermanentReminderKind, locale: CardLocale): string;
export declare function heroStatLabels(locale: CardLocale): {
    reserve: string;
    landmarks: string;
};
export declare function resolveFactionCode(card: CardRenderData): FactionCode;
export declare function resolveRarityRef(card: CardRenderData): 'COMMON' | 'RARE' | 'EXALTED' | 'UNIQUE';
export declare function isOutOfFactionRef(ref: string): boolean;
export declare function isFeatPermanent(card: CardRenderData): boolean;
export declare function isExpeditionPermanent(card: CardRenderData): boolean;
export declare function isLandmarkPermanent(card: CardRenderData): boolean;
export declare function hasTokenRecallCost(card: CardRenderData): boolean;
/** Auto-selects the frameType from rarity, card type, echo presence, and main effect length/lines. */
export declare function selectFrameType(card: CardRenderData, locale?: string): FrameTypeId;
/** Extract `T1`–`T4` suffix used for frameless illustration paths. */
export declare function frameVariantOf(frameType: FrameTypeId): FrameVariant;
export interface FrameLayoutSpec {
    category: FrameCategory;
    blackBleed: boolean;
    cardNameY: number;
    cardTypeY: number;
    showMainCost: boolean;
    showRecallCost: boolean;
    showBiomes: boolean;
    showHeroStats: boolean;
    effectsX: number;
    /** Exact top bound (% of card height) of the main effect box in the official PNG frame. */
    boxTop: number;
    /** Exact bottom bound (% of card height) of the main effect box in the official PNG frame. */
    boxBottom: number;
    effectsColor: string;
    hasEchoBox: boolean;
    permanentTextY?: number;
    permanentTextColor?: string;
    permanentReminderKind?: PermanentReminderKind;
    exaltedSpellPanel?: boolean;
    bakedFugueLogo?: boolean;
    maxEffectPx?: number;
    compactNarrow?: boolean;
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
export declare function collectorNumberOf(card: CardRenderData, locale?: string): string;
export declare function typeLineOf(card: CardRenderData, locale?: string): string;
export declare function artistNameOf(card: CardRenderData): string;
