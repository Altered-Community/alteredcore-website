import type { CardLocale, CardRenderData, CdnResolveOptions, FrameVariant } from './types';
export type { CardLocale, CardRenderData, CdnResolveOptions, FrameVariant };
export declare const DEFAULT_CDN_URL = "https://cdn.alteredcore.org";
export declare function isAdobeRgbCdnSet(set: string | null | undefined): boolean;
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
/**
 * Loose Unique check used by art helpers: a `_U` rarity segment with an optional serial
 * (`ALT_CORE_B_AX_04_U` and `ALT_CORE_B_AX_04_U_1234` both match).
 */
export declare function isUniqueReference(ref: string): boolean;
/**
 * Strict Unique *instance* check: requires the serial (`_U_\d+$`). A bare `_U` (asset/printed id
 * without serial) is not a Unique instance and is never resolvable as one by CardApi / SearchApi.
 */
export declare function isUniqueInstanceReference(ref: string): boolean;
/** Printed card id a Unique belongs to: `ALT_EOLE_B_OR_109_U_374` -> `ALT_EOLE_B_OR_109`. */
export declare function uniqueCardId(ref: string): string | null;
/** Strip trailing serial from a Unique reference (`_U_1234` -> `_U`). */
export declare function assetRefOf(ref: string): string;
/**
 * Canonical hero portrait reference (matching PHP `CardRef::heroPortraitRef()`).
 * - When `preserveVariant` is true (`FAN_` or `hasCommunityImages`), keeps the exact uppercased ref
 *   (including `_A_`/`_P_` and 7-segment `DUSTERCB` serials) to match CardApi's `CommunityMediaPaths.HeroPath(ref)`.
 * - Otherwise (official Equinox CDN), maps 7-segment serialized `DUSTERCB` to `{p0}_DUSTER_A_{p3}_{p4}_{p5}`,
 *   and for standard 6-segment refs strips `TOP|CB|OP`, maps `BISE -> CORE`, and maps `A|P -> B`.
 */
export declare function heroPortraitRef(ref: string, preserveVariant?: boolean): string;
export declare function rarityFromReference(ref: string): 'COMMON' | 'RARE' | 'UNIQUE' | 'EXALTED';
export declare function safeSegment(value: string): string | null;
/**
 * Full rendered card image URL (`cards/{lang}/{SET}/{REF}.webp`), routing `FAN_` references and
 * prints with `hasCommunityImages` to `{communityBase}/community/` (with `?v={N}` when `imageVersion > 0`).
 */
export declare function cardImageUrl(ref: string, opts?: CdnResolveOptions): string;
/** Cropped card artwork URL (`cards/assets/{SET}/{ASSET_REF}.webp`), routing `FAN_` and `hasCommunityImages` to `community/`. */
export declare function cardAssetUrl(ref: string, opts?: CdnResolveOptions): string;
/**
 * Hero portrait crop URL (`cards/hero/{REF}_1.webp`).
 * - `FAN_` or `hasCommunityImages`: keeps the exact uppercased ref (including `_A_`/`_P_` and 7-segment `DUSTERCB`)
 *   under `{communityBase}/community/cards/hero/{REF}_1.webp[?v={N}]`.
 * - Official Equinox (`!isFan && !hasCommunityImages`): normalizes 7-segment `DUSTERCB -> DUSTER_A` and `TOP|CB|OP` +
 *   `BISE -> CORE` + `A|P -> B` under `{cdnBase}/cards/hero/{NORMALIZED}_1.webp` (matching PHP `CardRef::heroPortraitRef()`).
 */
export declare function heroPortraitUrl(ref: string, opts?: CdnResolveOptions): string;
/**
 * Ordered unique artwork URLs matching PHP `deckUniqueArtUrls()`:
 * - `FAN_` or `hasCommunityImages`: checks `{communityBase}/community/cards/assets/{SET}/{ID}_U.webp[?v={N}]` first.
 * - `FAN_` refs return ZERO official Equinox CDN fallback URLs.
 * - Official `ALT_` refs follow with frameless `{frame}` (preferring `CORE` before `COREKS` since KS frameless art
 *   lives under `illustrations/CORE/`), and `cards/assets/`.
 */
export declare function uniqueArtUrls(ref: string, frame?: FrameVariant | string, opts?: CdnResolveOptions): string[];
/**
 * Ordered hero illustration URLs without card frame (for small portraits):
 * community asset first when `FAN_` or `hasCommunityImages`, official frameless + assets for non-`FAN_`,
 * then full rendered card image. Never emits official Equinox CDN URLs for `FAN_` heroes.
 */
export declare function heroArtUrls(ref: string, opts?: CdnResolveOptions): string[];
/**
 * Illustration sources (ordered fallback chain) for rendering a card face.
 * Handles `community/` priority, `FAN_` references (zero Equinox CDN fallbacks), `UNIQUE` frameless art,
 * and standard non-unique `cards/assets/{SET}/{REF}.webp` / frameless art / `imagePath`.
 */
export declare function cardIllustrationSources(card: CardRenderData, frameVariant?: FrameVariant, opts?: CdnResolveOptions): string[];
/** Resolve community set logo URL if the set has a custom uploaded logo (`hasLogo: true`). */
export declare function communitySetLogoUrl(set: CardRenderData['set'] | undefined | null, opts?: CdnResolveOptions): string | null;
