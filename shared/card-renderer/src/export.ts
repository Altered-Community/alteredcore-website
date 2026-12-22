import { toCanvas } from 'html-to-image';
import {
  cardIllustrationSources,
  isAdobeRgbCdnSet,
  isFanReference,
  needsAdobeRgbToSrgbCorrection,
  normalizeLocale,
  setOfReference,
} from './cdn';
import {
  buildFontFaceCss,
  ensureCardFontsLoaded,
  normalizeBgTransform,
  renderCardElement,
} from './dom';
import { CARD_WIDTH, CARD_HEIGHT, FRAME_LAYOUTS, frameVariantOf, selectFrameType } from './frames';
import {
  ALL_CARD_LOCALES,
  CARD_FONT_MANIFEST,
  cleanBase,
  DEFAULT_ASSETS_BASE,
  sanitizeCssUrl,
} from './internal-utils';
import {
  DEFAULT_BG_TRANSFORM,
  type BgTransform,
  type CardLocale,
  type CardRenderData,
  type ExportCardBlobs,
  type ExportCardLocalesBlobs,
  type ExportCardLocalesOptions,
  type ExportCardOptions,
} from './types';

const HERO_PORTRAIT_WIDTH = 640;
const HERO_PORTRAIT_HEIGHT = 227;
const EXPORT_READY_TIMEOUT_MS = 5000;

const fontCssCache = new Map<string, Promise<string>>();

export function clearEmbeddedFontCssCache(): void {
  fontCssCache.clear();
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function inlineFontDataUrl(url: string, mime = 'font/woff2'): Promise<string | null> {
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    return `data:${mime};base64,${bytesToBase64(new Uint8Array(buf))}`;
  } catch {
    return null;
  }
}

export function buildEmbeddedFontCss(assetsBaseUrl?: string): Promise<string> {
  const base = cleanBase(assetsBaseUrl, DEFAULT_ASSETS_BASE);
  const safeBase = sanitizeCssUrl(base, DEFAULT_ASSETS_BASE);
  const existing = fontCssCache.get(base);
  if (existing) return existing;

  let promise!: Promise<string>;
  promise = (async () => {
    const results = await Promise.all(
      CARD_FONT_MANIFEST.map(async (font) => ({
        font,
        dataUrl: await inlineFontDataUrl(`${base}/fonts/${font.woff2}`, font.mime),
      })),
    );
    const allLoaded = results.every((r) => Boolean(r.dataUrl));
    if (!allLoaded) {
      // Never permanently cache partial font failures: fall back to URL @font-face for missing faces.
      if (fontCssCache.get(base) === promise) {
        fontCssCache.delete(base);
      }
      if (!results.some((r) => Boolean(r.dataUrl))) {
        return buildFontFaceCss(base);
      }
      return results
        .map(({ font, dataUrl }) => {
          if (dataUrl) {
            return `@font-face{font-family:'${font.family}';src:url('${dataUrl}') format('${font.format}');font-weight:${font.weight};font-style:${font.style};}`;
          }
          const srcs = [`url('${safeBase}/fonts/${font.woff2}') format('${font.format}')`];
          if (font.ttf) srcs.push(`url('${safeBase}/fonts/${font.ttf}') format('truetype')`);
          return `@font-face{font-family:'${font.family}';src:${srcs.join(',')};font-weight:${font.weight};font-style:${font.style};font-display:swap;}`;
        })
        .join('\n');
    }
    return results
      .map(
        ({ font, dataUrl }) =>
          `@font-face{font-family:'${font.family}';src:url('${dataUrl}') format('${font.format}');font-weight:${font.weight};font-style:${font.style};}`,
      )
      .join('\n');
  })();

  fontCssCache.set(base, promise);
  return promise.catch((err) => {
    if (fontCssCache.get(base) === promise) {
      fontCssCache.delete(base);
    }
    throw err;
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    img.src = src;
  });
}

let adobeLinearLut: Float32Array | null = null;
function getAdobeLinearLut(): Float32Array {
  if (!adobeLinearLut) {
    const lut = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      lut[i] = Math.pow(i / 255, 563 / 256);
    }
    adobeLinearLut = lut;
  }
  return adobeLinearLut;
}

function linearToSrgbByte(v: number): number {
  if (v <= 0) return 0;
  if (v >= 1) return 255;
  const s = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(s * 255)));
}

function convertCanvasAdobeRgbToSrgb(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const lut = getAdobeLinearLut();
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const r = lut[d[i]];
    const g = lut[d[i + 1]];
    const b = lut[d[i + 2]];
    d[i] = linearToSrgbByte(1.3983 * r - 0.3983 * g);
    d[i + 1] = linearToSrgbByte(g);
    d[i + 2] = linearToSrgbByte(-0.0429 * g + 1.0429 * b);
  }
  ctx.putImageData(imgData, 0, 0);
}

/**
 * Determines whether a fetched `Blob` (e.g. from CardApi `/source-art` fallback) originates from
 * an official Equinox `CORE..EOLE` `.webp` whose Adobe RGB ICC profile was stripped.
 * Local user `File` uploads, `FAN_` prints, prints with existing `hasCommunityImages`, and non-WebP
 * formats are already `sRGB`.
 */
export function inferAdobeRgbSourceForBlob(card: CardRenderData, source: Blob): boolean {
  if (typeof File !== 'undefined' && source instanceof File) return false;
  const ref = (card.reference ?? '').trim();
  if (!ref || isFanReference(ref) || card.hasCommunityImages) return false;
  const set = (card.set?.reference || setOfReference(ref)).trim();
  if (!isAdobeRgbCdnSet(set)) return false;
  const mime = (source.type ?? '').toLowerCase();
  return mime === '' || mime === 'image/webp';
}

async function resolveArtworkImage(
  card: CardRenderData,
  options: ExportCardOptions,
  assetsBase: string,
): Promise<{ img: HTMLImageElement; cleanup: () => void; adobeRgbSource: boolean; isFallback: boolean }> {
  const source = options.illustrationSource;
  if (source) {
    if (typeof source === 'string') {
      const adobeRgbSource =
        typeof options.adobeRgbSource === 'boolean'
          ? options.adobeRgbSource
          : needsAdobeRgbToSrgbCorrection(source);
      return {
        img: await loadImage(source),
        cleanup: () => {},
        adobeRgbSource,
        isFallback: false,
      };
    }
    const blobUrl = URL.createObjectURL(source);
    try {
      const img = await loadImage(blobUrl);
      const adobeRgbSource =
        typeof options.adobeRgbSource === 'boolean'
          ? options.adobeRgbSource
          : inferAdobeRgbSourceForBlob(card, source);
      return { img, cleanup: () => URL.revokeObjectURL(blobUrl), adobeRgbSource, isFallback: false };
    } catch (err) {
      URL.revokeObjectURL(blobUrl);
      throw err;
    }
  }

  const locale = normalizeLocale(options.locale ?? card.forge?.lang);
  const variant = frameVariantOf(selectFrameType(card, locale));
  const fallbackUrl = `${assetsBase}/img/ALT_OFFICIAL_CARDBACK.png`;
  const sources = [
    ...cardIllustrationSources(card, variant, {
      cdnUrl: options.cdnUrl,
      communityCdnUrl: options.communityCdnUrl,
      locale,
    }),
    fallbackUrl,
  ];

  for (const url of sources) {
    try {
      const img = await loadImage(url);
      const adobeRgbSource =
        typeof options.adobeRgbSource === 'boolean'
          ? options.adobeRgbSource
          : needsAdobeRgbToSrgbCorrection(url);
      return {
        img,
        cleanup: () => {},
        adobeRgbSource,
        isFallback: url === fallbackUrl,
      };
    } catch {
      // try next fallback source
    }
  }
  throw new Error(`No illustration could be loaded for ${card.reference}`);
}

export function drawTransformedArtwork(
  img: HTMLImageElement,
  transform: BgTransform,
  width = CARD_WIDTH,
  height = CARD_HEIGHT,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');

  const iw = img.naturalWidth || img.width || width;
  const ih = img.naturalHeight || img.height || height;
  const scale = Math.max(width / iw, height / ih) * (transform.zoom / 100);
  const dw = iw * scale;
  const dh = ih * scale;
  const ox = transform.x / 100;
  const oy = transform.y / 100;
  const dy = (height - dh) * oy;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);

  if (transform.flipX) {
    ctx.save();
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
    const dx = (width - dw) * (1 - ox);
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();
  } else {
    const dx = (width - dw) * ox;
    ctx.drawImage(img, dx, dy, dw, dh);
  }
  return canvas;
}

export function extractHeroPortraitCanvas(artworkCanvas: HTMLCanvasElement): HTMLCanvasElement {
  const heroCanvas = document.createElement('canvas');
  heroCanvas.width = HERO_PORTRAIT_WIDTH;
  heroCanvas.height = HERO_PORTRAIT_HEIGHT;
  const ctx = heroCanvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');

  const sw = artworkCanvas.width;
  const sh = Math.round((sw * HERO_PORTRAIT_HEIGHT) / HERO_PORTRAIT_WIDTH);
  const sy = Math.round(artworkCanvas.height * 0.21);
  ctx.drawImage(artworkCanvas, 0, sy, sw, sh, 0, 0, HERO_PORTRAIT_WIDTH, HERO_PORTRAIT_HEIGHT);
  return heroCanvas;
}

export function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error(`Canvas export returned null for ${type}`));
      },
      type,
      quality,
    );
  });
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

async function prepareExportArtwork(
  card: CardRenderData,
  options: ExportCardOptions,
  assetsBase: string,
): Promise<{ assetDataUrl: string; assetWebp: Blob; heroWebp?: Blob }> {
  const bg = normalizeBgTransform(options.bgTransform ?? card.artConfig ?? card.forge?.bgTransform);
  const assetQuality = options.assetWebpQuality ?? 0.92;

  const { img, cleanup: cleanupArt, adobeRgbSource, isFallback } = await resolveArtworkImage(card, options, assetsBase);
  let assetCanvas: HTMLCanvasElement | null = null;
  let heroCanvas: HTMLCanvasElement | null = null;
  try {
    assetCanvas = drawTransformedArtwork(img, isFallback ? DEFAULT_BG_TRANSFORM : bg, CARD_WIDTH, CARD_HEIGHT);
    if (adobeRgbSource) {
      convertCanvasAdobeRgbToSrgb(assetCanvas);
    }
    const assetDataUrl = assetCanvas.toDataURL('image/png');
    const assetWebp = await canvasToBlob(assetCanvas, 'image/webp', assetQuality);
    let heroWebp: Blob | undefined;
    if ((card.cardType?.reference ?? '').trim().toUpperCase() === 'HERO') {
      heroCanvas = extractHeroPortraitCanvas(assetCanvas);
      heroWebp = await canvasToBlob(heroCanvas, 'image/webp', assetQuality);
    }
    return { assetDataUrl, assetWebp, ...(heroWebp ? { heroWebp } : {}) };
  } finally {
    cleanupArt();
    if (heroCanvas) {
      heroCanvas.width = 0;
      heroCanvas.height = 0;
    }
    if (assetCanvas) {
      assetCanvas.width = 0;
      assetCanvas.height = 0;
    }
  }
}

async function renderLocaleCardBlobs(
  card: CardRenderData,
  locale: CardLocale,
  assetDataUrl: string,
  fontEmbedCSS: string,
  assetsBase: string,
  options: ExportCardOptions,
): Promise<{ sdWebp: Blob; hdJpg: Blob }> {
  const frameType = selectFrameType(card, locale);
  const blackBleed = FRAME_LAYOUTS[frameType].blackBleed;
  const sdQuality = options.sdWebpQuality ?? 0.9;
  const hdQuality = options.hdJpgQuality ?? 0.95;

  const host = document.createElement('div');
  host.style.cssText =
    `position:fixed;left:-99999px;top:0;width:${CARD_WIDTH}px;height:${CARD_HEIGHT}px;` +
    'overflow:hidden;pointer-events:none;z-index:-1;';

  const { onReady: _ignoredReady, onArtStatus: _ignoredArtStatus, ...baseRenderOpts } = options;
  const handle = renderCardElement(card, {
    ...baseRenderOpts,
    locale,
    assetsBaseUrl: assetsBase,
    illustrationSource: assetDataUrl,
    bgTransform: DEFAULT_BG_TRANSFORM,
    qrNonce: options.qrNonce ?? false,
  });
  handle.element.style.width = `${CARD_WIDTH}px`;
  handle.element.style.height = `${CARD_HEIGHT}px`;
  host.appendChild(handle.element);
  document.body.appendChild(host);

  let renderedCanvas: HTMLCanvasElement | null = null;
  let jpgCanvas: HTMLCanvasElement | null = null;
  let readyTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      handle.ready,
      new Promise<void>((resolve) => {
        readyTimer = setTimeout(resolve, EXPORT_READY_TIMEOUT_MS);
      }),
    ]);
    if (readyTimer !== undefined) {
      clearTimeout(readyTimer);
      readyTimer = undefined;
    }
    if ('fonts' in document && document.fonts?.ready) {
      await document.fonts.ready;
    }
    handle.relayout();
    await nextFrame();
    handle.relayout();
    await nextFrame();

    renderedCanvas = await toCanvas(handle.element, {
      width: CARD_WIDTH,
      height: CARD_HEIGHT,
      pixelRatio: 1,
      fontEmbedCSS,
      cacheBust: false,
    });

    const sdWebp = await canvasToBlob(renderedCanvas, 'image/webp', sdQuality);

    jpgCanvas = document.createElement('canvas');
    jpgCanvas.width = CARD_WIDTH;
    jpgCanvas.height = CARD_HEIGHT;
    const jctx = jpgCanvas.getContext('2d');
    if (!jctx) throw new Error('2D canvas context unavailable');
    jctx.fillStyle = blackBleed ? '#000000' : '#ffffff';
    jctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
    jctx.drawImage(renderedCanvas, 0, 0, CARD_WIDTH, CARD_HEIGHT);
    const hdJpg = await canvasToBlob(jpgCanvas, 'image/jpeg', hdQuality);

    return { sdWebp, hdJpg };
  } finally {
    if (readyTimer !== undefined) clearTimeout(readyTimer);
    if (jpgCanvas) {
      jpgCanvas.width = 0;
      jpgCanvas.height = 0;
    }
    if (renderedCanvas) {
      renderedCanvas.width = 0;
      renderedCanvas.height = 0;
    }
    handle.cleanup();
    host.remove();
  }
}

/**
 * Renders a card offscreen at 744x1039 and exports:
 * - `sdWebp`: 744x1039 rendered card WebP
 * - `hdJpg`: 744x1039 high-quality JPEG
 * - `assetWebp`: 744x1039 cropped illustration WebP (`cards/assets/`)
 * - `heroWebp`: 640x227 hero portrait crop WebP when `cardType === 'HERO'` (`cards/hero/`)
 */
export async function exportCardImages(
  card: CardRenderData,
  options: ExportCardOptions = {},
): Promise<ExportCardBlobs> {
  const assetsBase = cleanBase(options.assetsBaseUrl, DEFAULT_ASSETS_BASE);
  const locale = normalizeLocale(options.locale ?? card.forge?.lang);

  await ensureCardFontsLoaded(assetsBase);
  const fontEmbedCSS = await buildEmbeddedFontCss(assetsBase);

  const { assetDataUrl, assetWebp, heroWebp } = await prepareExportArtwork(card, { ...options, locale }, assetsBase);
  const { sdWebp, hdJpg } = await renderLocaleCardBlobs(card, locale, assetDataUrl, fontEmbedCSS, assetsBase, options);

  return {
    sdWebp,
    hdJpg,
    assetWebp,
    ...(heroWebp ? { heroWebp } : {}),
  };
}

/**
 * Exports all requested locales (default `en`, `fr`, `es`, `de`, `it`) for a card while caching
 * decoded, color-corrected artwork per resolved `(variant, artKey)`.
 */
export async function exportCardLocales(
  card: CardRenderData,
  options: ExportCardLocalesOptions = {},
): Promise<ExportCardLocalesBlobs> {
  const assetsBase = cleanBase(options.assetsBaseUrl, DEFAULT_ASSETS_BASE);
  const locales = options.locales?.length ? options.locales : ALL_CARD_LOCALES;

  await ensureCardFontsLoaded(assetsBase);
  const fontEmbedCSS = await buildEmbeddedFontCss(assetsBase);

  const artworkByKey = new Map<string, { assetDataUrl: string; assetWebp: Blob; heroWebp?: Blob }>();
  let primaryArtwork: { assetDataUrl: string; assetWebp: Blob; heroWebp?: Blob } | undefined;

  const sd = {} as Record<CardLocale, Blob>;
  const hd = {} as Record<CardLocale, Blob>;
  for (const locale of locales) {
    const variant = frameVariantOf(selectFrameType(card, locale));
    const artKey = typeof options.illustrationSource === 'string'
      ? `src:${options.illustrationSource}`
      : options.illustrationSource
        ? 'blob'
        : `variant:${variant}|${card.imagePath ? locale : 'shared'}`;
    let artwork = artworkByKey.get(artKey);
    if (!artwork) {
      artwork = await prepareExportArtwork(card, { ...options, locale }, assetsBase);
      artworkByKey.set(artKey, artwork);
    }
    if (!primaryArtwork) primaryArtwork = artwork;
    const { sdWebp, hdJpg } = await renderLocaleCardBlobs(card, locale, artwork.assetDataUrl, fontEmbedCSS, assetsBase, options);
    sd[locale] = sdWebp;
    hd[locale] = hdJpg;
  }

  return {
    sd,
    hd,
    assetWebp: primaryArtwork!.assetWebp,
    ...(primaryArtwork!.heroWebp ? { heroWebp: primaryArtwork!.heroWebp } : {}),
  };
}
