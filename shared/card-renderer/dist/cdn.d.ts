import type { CardLocale, CardRenderData, CdnResolveOptions, FrameVariant } from './types';
export declare const DEFAULT_CDN_URL = "https://cdn.alteredcore.org";
/**
 * Early Equinox CDN `.webp` illustrations (`CORE` through `EOLE`) had their `Adobe RGB (1998)` ICC
 * profile stripped without converting pixel values to `sRGB`, washing out reds and greens.
 * `DUSTER`, `FUGUE`, `community/` uploads, custom blobs, and JPEGs are already `sRGB`.
 */
export declare function needsAdobeRgbToSrgbCorrection(url: string | null | undefined): boolean;
export declare function normalizeLocale(locale?: string | null): CardLocale;
export declare function resolveLocalizedText(value: Record<string, string | undefined> | string | null | undefined, locale?: string): string;
export interface ParsedCardReference {
    prefix: 'ALT' | 'FAN' | string;
    set: string;
    product: string;
    faction: string;
    number: string;
    rarity: string;
    serial: string | null;
}
export declare function isCardReference(ref: string): boolean;
export declare function parseCardReference(ref: string): ParsedCardReference | null;
export declare function setOfReference(ref: string): string;
export declare function factionOfReference(ref: string): string;
export declare function isFanReference(ref: string): boolean;
export declare function isUniqueReference(ref: string): boolean;
/** Printed card id a Unique belongs to: `ALT_EOLE_B_OR_109_U_374` -> `ALT_EOLE_B_OR_109`. */
export declare function uniqueCardId(ref: string): string | null;
/** Strip trailing serial from a Unique reference (`_U_1234` -> `_U`). */
export declare function assetRefOf(ref: string): string;
/** Collector Booster DUSTERCB hero serials share DUSTER_A portrait crops. */
export declare function heroPortraitRef(ref: string): string;
export declare function rarityFromReference(ref: string): 'COMMON' | 'RARE' | 'UNIQUE' | 'EXALTED';
/**
 * Full rendered card image URL (`cards/{lang}/{SET}/{REF}.webp`), prioritizing `community/` when
 * `hasCommunityImages` is true (with `?v={N}` cache-busting when `imageVersion > 0`).
 */
export declare function cardImageUrl(ref: string, opts?: CdnResolveOptions): string;
/** Cropped card artwork URL (`cards/assets/{SET}/{ASSET_REF}.webp`), with `community/` priority and `?v={N}`. */
export declare function cardAssetUrl(ref: string, opts?: CdnResolveOptions): string;
/** Hero portrait crop URL (`cards/hero/{REF}_1.webp`), with `community/` priority and `?v={N}`. */
export declare function heroPortraitUrl(ref: string, opts?: CdnResolveOptions): string;
/**
 * Illustration sources (ordered fallback chain) for rendering a card face.
 * Handles `community/` priority, `FAN_` references, `UNIQUE` frameless art, and standard non-unique
 * `cards/assets/{SET}/{REF}.webp` / frameless art / `imagePath`.
 */
export declare function cardIllustrationSources(card: CardRenderData, frameVariant?: FrameVariant, opts?: CdnResolveOptions): string[];
/** Resolve community set logo URL if the set has a custom uploaded logo (`hasLogo: true`). */
export declare function communitySetLogoUrl(set: CardRenderData['set'] | undefined | null, opts?: CdnResolveOptions): string | null;
