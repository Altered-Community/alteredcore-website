import type { CardLocale } from './types';
export declare const DEFAULT_ASSETS_BASE = "/assets/card-renderer";
export declare const DEFAULT_CARDS_API = "https://cards.alteredcore.org";
export declare const SVG_NS = "http://www.w3.org/2000/svg";
export declare const ADOBE_RGB_TO_SRGB_MATRIX = "1.3983 -0.3983 0 0 0  0 1 0 0 0  0 -0.0429 1.0429 0 0  0 0 0 1 0";
export declare const ALL_CARD_LOCALES: readonly CardLocale[];
export declare const FEAT_COMPLETED_LINE_RE: RegExp;
export interface CardFontSpec {
    readonly family: string;
    readonly weight: string;
    readonly style: 'normal' | 'italic';
    readonly woff2: string;
    readonly ttf?: string;
    readonly format: 'woff2' | 'opentype';
    readonly mime: string;
    readonly loadSpec: string;
}
/** Active fonts required by `@alteredcore/card-renderer` (excludes unused legacy `NotoSansSymbols-circled`). */
export declare const CARD_FONT_MANIFEST: readonly CardFontSpec[];
export declare function cleanBase(url: string | undefined, fallback: string): string;
/**
 * Validates and CSS-escapes a base URL before interpolating it into `@font-face src: url('...')`.
 * Rejects control characters and non-http(s)/non-relative schemes, falling back to `fallback`.
 */
export declare function sanitizeCssUrl(url: string | undefined, fallback?: string): string;
export declare function escapeHtml(text: string): string;
export declare function splitEffectRawLines(text: string): string[];
/** Tiny bounded LRU Map that touches entries on read and evicts the least-recently-used key on overflow. */
export declare class LruMap<K, V> {
    private readonly maxSize;
    private readonly map;
    constructor(maxSize: number);
    get(key: K): V | undefined;
    set(key: K, value: V): void;
    delete(key: K): boolean;
    clear(): void;
}
