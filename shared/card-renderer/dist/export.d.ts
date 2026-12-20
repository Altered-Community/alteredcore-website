import type { BgTransform, CardRenderData, ExportCardBlobs, ExportCardLocalesBlobs, ExportCardLocalesOptions, ExportCardOptions } from './types';
export declare function buildEmbeddedFontCss(assetsBaseUrl?: string): Promise<string>;
/**
 * Determines whether a fetched `Blob` (e.g. from CardApi `/source-art` fallback) originates from
 * an official Equinox `CORE..EOLE` `.webp` whose Adobe RGB ICC profile was stripped.
 * Local user `File` uploads, `FAN_` prints, prints with existing `hasCommunityImages`, and non-WebP
 * formats are already `sRGB`.
 */
export declare function inferAdobeRgbSourceForBlob(card: CardRenderData, source: Blob): boolean;
export declare function drawTransformedArtwork(img: HTMLImageElement, transform: BgTransform, width?: number, height?: number): HTMLCanvasElement;
export declare function extractHeroPortraitCanvas(artworkCanvas: HTMLCanvasElement): HTMLCanvasElement;
export declare function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob>;
/**
 * Renders a card offscreen at 744x1039 and exports:
 * - `sdWebp`: 744x1039 rendered card WebP
 * - `hdJpg`: 744x1039 high-quality JPEG
 * - `assetWebp`: 744x1039 cropped illustration WebP (`cards/assets/`)
 * - `heroWebp`: 640x227 hero portrait crop WebP when `cardType === 'HERO'` (`cards/hero/`)
 */
export declare function exportCardImages(card: CardRenderData, options?: ExportCardOptions): Promise<ExportCardBlobs>;
/**
 * Exports all requested locales (default `en`, `fr`, `es`, `de`, `it`) for a card while decoding,
 * color-correcting, and encoding `assetWebp` and `heroWebp` ONCE instead of once per locale.
 */
export declare function exportCardLocales(card: CardRenderData, options?: ExportCardLocalesOptions): Promise<ExportCardLocalesBlobs>;
