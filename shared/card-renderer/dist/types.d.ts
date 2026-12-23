export type CardLocale = 'en' | 'fr' | 'es' | 'de' | 'it';
export type CardRarityRef = 'COMMON' | 'RARE' | 'EXALTED' | 'UNIQUE' | string;
export type CardTypeRef = 'CHARACTER' | 'SPELL' | 'PERMANENT' | 'LANDMARK_PERMANENT' | 'EXPEDITION_PERMANENT' | 'HERO' | 'TOKEN' | 'TOKEN_LANDMARK_PERMANENT' | 'TOKEN_MANA' | string;
export type FactionCode = 'AX' | 'BR' | 'LY' | 'MU' | 'OR' | 'YZ' | 'NE';
export type LocalizedText = Record<string, string | undefined>;
export interface BgTransform {
    zoom: number;
    x: number;
    y: number;
    flipX: boolean;
}
export declare const DEFAULT_BG_TRANSFORM: Readonly<BgTransform>;
export interface CardRenderFaction {
    code?: string;
    name?: string;
}
export interface CardRenderType {
    reference?: CardTypeRef;
    name?: LocalizedText | string;
}
export interface CardRenderSubType {
    reference?: string;
    name?: LocalizedText | string;
}
export interface CardRenderRarity {
    reference?: CardRarityRef;
    name?: LocalizedText | string;
}
export interface CardRenderSet {
    reference?: string;
    code?: string;
    name?: LocalizedText | string;
    hasLogo?: boolean;
    logoVersion?: number;
    logoExtension?: string | null;
}
export interface CardRenderArtist {
    name?: string;
    nickName?: string;
}
export interface CardRenderData {
    reference: string;
    name?: LocalizedText | string | null;
    faction?: CardRenderFaction | null;
    cardType?: CardRenderType | null;
    cardSubTypes?: CardRenderSubType[] | null;
    cardRarity?: CardRenderRarity | null;
    rarity?: CardRenderRarity | null;
    mainCost?: number | null;
    recallCost?: number | null;
    /** Optional formatted costs (`"#5#"` marks a Rare divergence from the family's Common print). */
    displayCosts?: {
        main?: number | string | null;
        recall?: number | string | null;
    } | null;
    forestPower?: number | null;
    mountainPower?: number | null;
    oceanPower?: number | null;
    displayPowers?: {
        forest?: number | string | null;
        mountain?: number | string | null;
        ocean?: number | string | null;
    } | null;
    reserve?: number | null;
    permanent?: number | null;
    mainEffect?: LocalizedText | string | null;
    echoEffect?: LocalizedText | string | (LocalizedText | string)[] | null;
    /**
     * Effect lines of a Rare whose gold zones were set by hand, with their `#…#` marks, one per line. They replace the
     * zones found by comparing with the Common.
     */
    goldText?: LocalizedText | string | null;
    /** Optional flavor text rendered in italic beneath a thin divider when space allows on non-echo frames. */
    flavorText?: LocalizedText | string | null;
    collectorNumberFormatedId?: string | null;
    collectorNumberFormatted?: string | null;
    artists?: CardRenderArtist[] | null;
    artist?: CardRenderArtist | string | null;
    set?: CardRenderSet | null;
    assets?: (string | null | undefined)[] | null;
    imagePath?: LocalizedText | string | null;
    hasCommunityImages?: boolean;
    imageVersion?: number;
    artConfig?: Partial<BgTransform> | null;
    forge?: {
        lang?: string;
        collection?: string;
        frameType?: string;
        bgTransform?: Partial<BgTransform> | null;
    } | null;
}
export interface CdnResolveOptions {
    /** Base CDN URL for official Equinox assets (default: `https://cdn.alteredcore.org`). */
    cdnUrl?: string;
    /** Base CDN URL for `community/` uploads (defaults to `cdnUrl`). */
    communityCdnUrl?: string;
    /** Card content locale (`en` | `fr` | `es` | `de` | `it`). */
    locale?: CardLocale | string;
    /** Whether the print has community-rendered images (`community/`). */
    hasCommunityImages?: boolean;
    /** Cache-busting query version for community images (`?v={imageVersion}`). */
    imageVersion?: number;
    /** Set logo metadata for `community/assets/logos/{SET}.{ext}`. */
    setHasLogo?: boolean;
    setLogoVersion?: number;
    setLogoExtension?: string | null;
}
export interface CardRenderOptions {
    /** Content language (`en` | `fr` | `es` | `de` | `it`). */
    locale?: CardLocale | string;
    /** Base URL for local renderer assets (`frames/`, `biomes/`, `logos/`, `fonts/`, `img/`). */
    assetsBaseUrl?: string;
    /** Base CDN URL for card art and community images (`https://cdn.alteredcore.org`). */
    cdnUrl?: string;
    /** Optional separate community CDN origin (e.g. local dev `http://localhost:8008/storage/cdn`). */
    communityCdnUrl?: string;
    /** Live illustration override for editor preview / export (File, Blob, data URL, or URL). */
    illustrationSource?: File | Blob | string | null;
    /** Live illustration crop/focal/mirror transform override. */
    bgTransform?: Partial<BgTransform> | null;
    /** Live set logo override (File, Blob, data URL, or URL). */
    setLogoSource?: File | Blob | string | null;
    /** Eager image loading (`fetchpriority="high"`). */
    eager?: boolean;
    /** Append a random anti-cache nonce to non-Unique QR codes (default `false` in DOM, `true` in standalone). */
    qrNonce?: boolean;
    /** Optional footer credit suffix (default `'Altered Fan Content'`). */
    footerCredit?: string;
    /** Optional Common (`C`) print of the same family used to highlight Rare (`R`) stat and effect divergences in gold. */
    commonCard?: CardRenderData | null;
    /** Optional callback when illustration resolves to real artwork (`'loaded'`) or placeholder (`'fallback'`). */
    onArtStatus?: (status: 'loaded' | 'fallback') => void;
    /** Optional callback when illustration or frame fails/loads. */
    onReady?: () => void;
}
export interface ExportCardOptions extends CardRenderOptions {
    /** WebP quality `0..1` for SD card image (default `0.90`). */
    sdWebpQuality?: number;
    /** JPEG quality `0..1` for HD card image (default `0.95`). */
    hdJpgQuality?: number;
    /** WebP quality `0..1` for cropped asset and hero portrait (default `0.92`). */
    assetWebpQuality?: number;
    /** Override Adobe RGB -> sRGB conversion for stripped-ICC Equinox `CORE..EOLE` artwork. */
    adobeRgbSource?: boolean;
}
export interface ExportCardBlobs {
    /** 744x1039 rendered card WebP blob. */
    sdWebp: Blob;
    /** 744x1039 high-quality rendered card JPEG blob. */
    hdJpg: Blob;
    /** 744x1039 cropped illustration WebP blob (for `cards/assets/`). */
    assetWebp: Blob;
    /** 640x227 portrait crop WebP blob when cardType is `HERO` (for `cards/hero/`). */
    heroWebp?: Blob;
}
export interface ExportCardLocalesOptions extends Omit<ExportCardOptions, 'locale'> {
    /** Locales to export (default `['en', 'fr', 'es', 'de', 'it']`). */
    locales?: readonly CardLocale[];
}
export interface ExportCardLocalesBlobs {
    /** 744x1039 rendered card WebP blobs keyed by locale. */
    sd: Record<CardLocale, Blob>;
    /** 744x1039 high-quality rendered card JPEG blobs keyed by locale. */
    hd: Record<CardLocale, Blob>;
    /** 744x1039 cropped illustration WebP blob (encoded once for all locales). */
    assetWebp: Blob;
    /** 640x227 portrait crop WebP blob when cardType is `HERO` (encoded once). */
    heroWebp?: Blob;
}
export type BiomeVariant = 'zero' | 'small' | 'normal' | 'best';
export type FrameCategory = 'character' | 'landpermanent' | 'exppermanent' | 'feat' | 'spell' | 'token' | 'hero';
export type FrameVariant = 'T1' | 'T2' | 'T3' | 'T4';
export type FrameTypeId = 'char_c_1' | 'char_c_2' | 'char_c_3' | 'char_c_4' | 'char_r_1' | 'char_r_2' | 'char_r_3' | 'char_r_4' | 'char_u_1' | 'char_u_2' | 'char_u_3' | 'char_u_4' | 'char_e_1' | 'char_e_2' | 'char_e_3' | 'char_e_4' | 'perm_c_1' | 'perm_c_2' | 'perm_c_3' | 'perm_c_4' | 'perm_r_1' | 'perm_r_2' | 'perm_r_3' | 'perm_r_4' | 'perm_e_1' | 'perm_e_2' | 'perm_e_3' | 'perm_e_4' | 'expperm_c_1' | 'expperm_c_2' | 'expperm_c_3' | 'expperm_c_4' | 'expperm_r_1' | 'expperm_r_2' | 'expperm_r_3' | 'expperm_r_4' | 'feat_c_1' | 'feat_c_2' | 'feat_r_1' | 'feat_r_2' | 'feat_r_oof_1' | 'feat_r_oof_2' | 'feat_e_1' | 'feat_e_2' | 'spell_c_1' | 'spell_c_2' | 'spell_c_3' | 'spell_c_4' | 'spell_r_1' | 'spell_r_2' | 'spell_r_3' | 'spell_r_4' | 'spell_e_1' | 'spell_e_2' | 'spell_e_3' | 'spell_e_4' | 'hero_c_1' | 'tok_c_1' | 'tok_c_2' | 'tok_recall_1' | 'tok_recall_2' | 'tok_perm' | 'tok_ne_1' | 'tok_ne_2' | 'tok_mana' | 'tok_ne_perm';
