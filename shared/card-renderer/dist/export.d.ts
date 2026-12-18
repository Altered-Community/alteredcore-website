import type { BgTransform, CardRenderData, ExportCardBlobs, ExportCardOptions } from './types';
export declare function buildEmbeddedFontCss(assetsBaseUrl?: string): Promise<string>;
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
