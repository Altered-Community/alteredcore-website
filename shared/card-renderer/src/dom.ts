import {
  cardIllustrationSources,
  communitySetLogoUrl,
  needsAdobeRgbToSrgbCorrection,
  normalizeLocale,
  resolveLocalizedText,
  setOfReference,
} from './cdn';
import {
  artistNameOf,
  BADGE_VARIANT_FILE,
  BIOME_SPECS,
  biomeVariants,
  CARD_HEIGHT,
  CARD_WIDTH,
  collectorNumberOf,
  FRAME_LAYOUTS,
  frameAssetPath,
  frameVariantOf,
  heroStatLabels,
  OFFICIAL_SET_LOGOS,
  permanentReminderText,
  resolveFactionCode,
  resolveRarityRef,
  selectFrameType,
  THREE_LANDMARK_HERO_RE,
  typeLineOf,
} from './frames';
import { buildQrPayload, qrModules } from './qr';
import { highlightRareEffectDiff, resolveRareStatDiffs, stripRareDiffMarker } from './rare-diff';
import {
  echoText,
  effectFontPx,
  effectLines,
  linesHtml,
  PEN_GLYPH,
  printedLength,
  splitFeatCompletedEffect,
  supportFontPx,
} from './text';
import {
  DEFAULT_BG_TRANSFORM,
  type BgTransform,
  type CardLocale,
  type CardRenderData,
  type CardRenderOptions,
} from './types';

const STYLE_ELEMENT_ID = 'ac-card-renderer-styles';
const FONT_STYLE_ID = 'ac-card-renderer-fonts';
const DEFAULT_ASSETS_BASE = '/assets/card-renderer';
const SVG_NS = 'http://www.w3.org/2000/svg';
const ADOBE_RGB_TO_SRGB_MATRIX = '1.3983 -0.3983 0 0 0  0 1 0 0 0  0 -0.0429 1.0429 0 0  0 0 0 1 0';
export const ADOBE_RGB_FILTER_ID = 'ac-cr-adobe-rgb';
const ADOBE_RGB_FILTER_SVG_ID = 'ac-cr-adobe-rgb-defs';

export function createAdobeRgbFilterSvg(doc: Document, filterId = ADOBE_RGB_FILTER_ID): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'ac-card-color-filter');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.setAttribute('aria-hidden', 'true');

  const defs = doc.createElementNS(SVG_NS, 'defs');
  const filter = doc.createElementNS(SVG_NS, 'filter');
  filter.setAttribute('id', filterId);
  filter.setAttribute('color-interpolation-filters', 'linearRGB');

  const matrix = doc.createElementNS(SVG_NS, 'feColorMatrix');
  matrix.setAttribute('type', 'matrix');
  matrix.setAttribute('values', ADOBE_RGB_TO_SRGB_MATRIX);

  filter.appendChild(matrix);
  defs.appendChild(filter);
  svg.appendChild(defs);
  return svg;
}

export function ensureAdobeRgbFilter(doc: Document): string {
  if (!doc.getElementById(ADOBE_RGB_FILTER_ID) && doc.body) {
    const svg = createAdobeRgbFilterSvg(doc, ADOBE_RGB_FILTER_ID);
    svg.id = ADOBE_RGB_FILTER_SVG_ID;
    doc.body.appendChild(svg);
  }
  return ADOBE_RGB_FILTER_ID;
}

function cleanBase(url?: string): string {
  return (url && url.trim() ? url : DEFAULT_ASSETS_BASE).replace(/\/+$/, '');
}

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function cardCqw(px: number): string {
  return `${((px / CARD_WIDTH) * 100).toFixed(3)}cqw`;
}

export function normalizeBgTransform(
  input?: Partial<BgTransform> | null,
): BgTransform {
  const zoom = Number.isFinite(input?.zoom) ? Math.min(300, Math.max(100, Number(input!.zoom))) : DEFAULT_BG_TRANSFORM.zoom;
  const x = Number.isFinite(input?.x) ? Math.min(100, Math.max(0, Number(input!.x))) : DEFAULT_BG_TRANSFORM.x;
  const y = Number.isFinite(input?.y) ? Math.min(100, Math.max(0, Number(input!.y))) : DEFAULT_BG_TRANSFORM.y;
  const flipX = Boolean(input?.flipX);
  return { zoom, x, y, flipX };
}

export function buildFontFaceCss(assetsBaseUrl?: string): string {
  const base = cleanBase(assetsBaseUrl);
  return `
@font-face {
  font-family: 'HapticPro';
  src: url('${base}/fonts/HapticPro-Regular.woff2') format('woff2'),
       url('${base}/fonts/HapticPro-Regular.ttf') format('truetype');
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: 'HapticPro';
  src: url('${base}/fonts/HapticPro-Extrabold.woff2') format('woff2'),
       url('${base}/fonts/HapticPro-Extrabold.ttf') format('truetype');
  font-weight: 800;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: 'HapticPro';
  src: url('${base}/fonts/Jali_Greek_Variable_Italic.otf') format('opentype');
  font-weight: 400;
  font-style: italic;
  font-display: swap;
}
@font-face {
  font-family: 'alteredicons';
  src: url('${base}/fonts/alteredicons.woff2') format('woff2');
  font-weight: normal;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: 'NotoSansSymbols-circled';
  src: url('${base}/fonts/NotoSansSymbols-circled.woff2') format('woff2');
  font-weight: normal;
  font-style: normal;
  font-display: swap;
}
`;
}

export const CARD_RENDERER_STYLES = `
.ac-card-face {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 744 / 1039;
  container-type: inline-size;
  border-radius: 4.5% / 3.22%;
  overflow: hidden;
  background: #141414;
  color: #ffffff;
  font-family: 'HapticPro', 'Helvetica Neue', Arial, sans-serif;
  line-height: 1;
  text-align: left;
  isolation: isolate;
  user-select: none;
  -webkit-font-smoothing: antialiased;
  box-sizing: border-box;
}

.ac-card-face.is-black-bleed {
  background: #000000;
}

.ac-card-face *,
.ac-card-face *::before,
.ac-card-face *::after {
  box-sizing: border-box;
}

.ac-card-color-filter {
  position: absolute;
  width: 0;
  height: 0;
  overflow: hidden;
  pointer-events: none;
}

.ac-card-art-stage {
  position: absolute;
  inset: 0;
  overflow: hidden;
  z-index: 1;
  background: #1c1917;
}

.ac-card-face.is-black-bleed .ac-card-art-stage {
  inset: 0.27%;
}

.ac-card-art-pan {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.ac-card-art-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.ac-card-art-img.is-loading {
  opacity: 0;
}

.ac-card-art-img.is-broken,
.ac-card-set-logo.is-broken {
  visibility: hidden;
}

/* Biome badges sit UNDER the frame PNG so the frame edge masks their left border cleanly. */
.ac-card-biome-badges {
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
}

.ac-card-biome-badge {
  position: absolute;
  left: 14.75%;
  width: 25.5cqw;
  height: auto;
  transform: translate(-50%, -50%);
  filter: drop-shadow(0 0.42cqw 0.85cqw rgba(0, 0, 0, 0.52));
}

.ac-card-biome-badge--f { top: 23.3%; }
.ac-card-biome-badge--m { top: 30.0%; }
.ac-card-biome-badge--o { top: 36.8%; }

.ac-card-frame-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: fill;
  z-index: 3;
  pointer-events: none;
}

.ac-card-perm-badge {
  position: absolute;
  z-index: 4;
  left: 12.35%;
  width: 9.4cqw;
  height: 9.0cqw;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 0.8cqw;
  pointer-events: none;
}

.ac-card-perm-badge svg {
  display: block;
  width: 82%;
  height: 82%;
}

.ac-card-cost {
  position: absolute;
  z-index: 4;
  transform: translate(-50%, -50%);
  font-weight: 800;
  color: #ffffff;
  text-shadow: 0 0.28cqw 0.58cqw rgba(0, 0, 0, 0.58), 0 0 0.24cqw rgba(0, 0, 0, 0.34);
  line-height: 1;
  white-space: nowrap;
  pointer-events: none;
}

.ac-card-cost--main {
  left: 10.25%;
  top: 8.33%;
  font-size: 7.796cqw;
}

.ac-card-cost--main.is-double-digit {
  font-size: 6.586cqw;
  letter-spacing: -0.05em;
}

.ac-card-cost--recall {
  left: 17.35%;
  top: 12.0%;
  font-size: 6.452cqw;
}

.ac-card-cost--recall.is-double-digit {
  font-size: 5.376cqw;
  letter-spacing: -0.05em;
}

.ac-card-cost.is-rare-diff {
  color: #fad669;
  text-shadow: 0 0.28cqw 0.62cqw rgba(0, 0, 0, 0.70), 0 0 0.28cqw rgba(0, 0, 0, 0.45);
}

.ac-card-title {
  position: absolute;
  z-index: 4;
  left: 50%;
  max-width: 61%;
  transform: translate(-50%, -50%);
  text-align: center;
  font-weight: 800;
  font-size: 4.570cqw;
  color: #ffffff;
  line-height: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}

.ac-card-face.is-hero .ac-card-title,
.ac-card-face.is-permanent .ac-card-title {
  max-width: 68%;
}

.ac-card-type {
  position: absolute;
  z-index: 4;
  left: 50%;
  max-width: 61%;
  transform: translate(-50%, -50%);
  text-align: center;
  font-weight: 400;
  font-size: 3.763cqw;
  color: #000000;
  line-height: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}

.ac-card-face.is-hero .ac-card-type,
.ac-card-face.is-permanent .ac-card-type {
  max-width: 68%;
}

.ac-card-biomes {
  position: absolute;
  z-index: 4;
  inset: 0;
  pointer-events: none;
}

.ac-card-biome-row {
  position: absolute;
  left: 12.1%;
  transform: translate(-50%, -50%);
  font-weight: 400;
  font-size: 6.183cqw;
  line-height: 1;
  color: #ffffff;
  text-shadow: 0 0.22cqw 0.48cqw rgba(0, 0, 0, 0.52), 0 0 0.18cqw rgba(0, 0, 0, 0.28);
}

.ac-card-biome-row--f { top: 24.08%; }
.ac-card-biome-row--m { top: 30.52%; }
.ac-card-biome-row--o { top: 36.86%; }

.ac-card-biome-row.is-double-digit {
  font-size: 5.108cqw;
  letter-spacing: -0.05em;
}

.ac-card-biome-row.is-rare-diff {
  color: #fad669;
  text-shadow: 0 0.22cqw 0.52cqw rgba(0, 0, 0, 0.68), 0 0 0.22cqw rgba(0, 0, 0, 0.42);
}

.ac-card-hero-stats {
  position: absolute;
  z-index: 4;
  left: 0;
  right: 0;
  top: 64.73%;
  transform: translateY(-50%);
  pointer-events: none;
}

.ac-card-hero-slot-group {
  position: absolute;
  top: 50%;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.68cqw;
}

.ac-card-hero-slot-group--reserve {
  left: 31.15%;
}

.ac-card-hero-slot-group--landmarks {
  left: 67.45%;
}

.ac-card-hero-slot-label {
  font-size: 2.487cqw;
  font-weight: 400;
  letter-spacing: 0.025em;
  color: #ffffff;
  text-transform: uppercase;
  white-space: nowrap;
  transform: translateY(0.10em);
}

.ac-card-hero-slots {
  display: flex;
  align-items: center;
  gap: 0.48cqw;
}

.ac-card-hero-rect {
  display: block;
  width: 1.58cqw;
  height: 2.38cqw;
  border-radius: 0.08cqw;
  background: #ffffff;
}

.ac-card-perm-reminder {
  position: absolute;
  z-index: 4;
  left: 17.8%;
  right: 6.8%;
  transform: translateY(-50%);
  font-style: italic;
  font-weight: 400;
  line-height: 1.15;
  pointer-events: none;
}

.ac-card-effects {
  position: absolute;
  z-index: 4;
  overflow: hidden;
  font-weight: 400;
  line-height: 1.2;
  pointer-events: none;
}

.ac-card-effects.is-flex {
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding-top: 0.45cqw;
  padding-bottom: 0.25cqw;
}

.ac-card-vpad {
  display: block;
  height: 0;
}

.ac-card-effects .ac-card-line {
  display: block;
  margin: 0 0 0.22em;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}

.ac-card-effects .ac-card-line.is-bullet {
  padding-left: 0.72em;
  text-indent: -0.72em;
}

.ac-card-effects .ac-card-line:last-child {
  margin-bottom: 0;
}

.ac-card-flavor {
  display: block;
}

.ac-card-flavor.is-hidden {
  display: none;
}

.ac-card-flavor-rule {
  display: block;
  width: 72%;
  height: 0.2cqw;
  margin: 0.48em 0 0.36em;
  background: currentColor;
  opacity: 0.35;
}

.ac-card-effects.is-flex .ac-card-flavor-rule {
  width: 92%;
}

.ac-card-flavor-text {
  display: block;
  font-style: italic;
  font-weight: 400;
  font-size: 0.92em;
  line-height: 1.18;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}

.ac-card-effects .b {
  font-weight: 800;
}

.ac-card-effects .i {
  font-style: italic;
}

.ac-card-effects .u {
  text-decoration: underline;
  text-underline-offset: 0.1em;
}

.ac-card-effects .rem {
  font-size: 0.87em;
  color: #544d46;
}

.ac-card-effects.is-dark-box .rem {
  color: rgba(255, 255, 255, 0.72);
}

.ac-card-effects .gold {
  color: #8c6314;
}

.ac-card-effects.is-dark-box .gold {
  color: #f9cf5e;
}

.ac-card-effects .glyph {
  display: inline-block;
  vertical-align: -0.09em;
  margin: 0 0.04em 0 0.01em;
  font-family: 'alteredicons', sans-serif;
  font-style: normal;
  font-weight: 400;
  line-height: 1;
}

.ac-card-effects .num {
  display: inline-block;
  vertical-align: -0.09em;
  margin: 0 0.03em;
  font-family: 'alteredicons', sans-serif;
  font-size: 1.04em;
  font-style: normal;
  font-weight: 400;
  line-height: 1;
}

.ac-card-effects .num.rem {
  font-size: 0.905em;
}

.ac-card-qr-spacer-top {
  float: right;
  width: 0;
}

.ac-card-qr-spacer {
  float: right;
  clear: right;
  width: 21cqw;
  height: 100cqw;
}

.ac-card-echo {
  position: absolute;
  z-index: 4;
  left: 8%;
  width: 63.8%;
  top: 82.4%;
  bottom: 6.5%;
  padding-top: 0.45cqw;
  padding-bottom: 0.25cqw;
  display: flex;
  align-items: center;
  color: #ffffff;
  font-weight: 400;
  line-height: 1.18;
  overflow: hidden;
  pointer-events: none;
}

.ac-card-echo-inner {
  display: block;
  width: 100%;
}

.ac-card-echo .ac-card-line {
  display: block;
  margin: 0 0 0.18em;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}

.ac-card-echo .ac-card-line:last-child {
  margin-bottom: 0;
}

.ac-card-echo .b { font-weight: 800; }
.ac-card-echo .i { font-style: italic; }
.ac-card-echo .u { text-decoration: underline; text-underline-offset: 0.1em; }
.ac-card-echo .rem {
  font-size: 0.87em;
  color: rgba(255, 255, 255, 0.72);
}
.ac-card-echo .gold { color: #f9cf5e; }
.ac-card-echo .glyph {
  display: inline-block;
  vertical-align: -0.09em;
  margin: 0 0.04em 0 0.01em;
  font-family: 'alteredicons', sans-serif;
  font-style: normal;
  font-weight: 400;
  line-height: 1;
}
.ac-card-echo .num {
  display: inline-block;
  vertical-align: -0.09em;
  margin: 0 0.03em;
  font-family: 'alteredicons', sans-serif;
  font-size: 1.04em;
  font-style: normal;
  font-weight: 400;
  line-height: 1;
}
.ac-card-echo .num.rem {
  font-size: 0.905em;
}

.ac-card-qr {
  position: absolute;
  z-index: 4;
  left: 84.6%;
  top: 86.5%;
  width: 17.0cqw;
  height: 17.0cqw;
  transform: translate(-50%, -50%);
  background: #ffffff;
  pointer-events: none;
}

.ac-card-qr svg {
  display: block;
  width: 100%;
  height: 100%;
  shape-rendering: crispEdges;
}

.ac-card-qr-logo {
  position: absolute;
  z-index: 5;
  left: 84.6%;
  top: 86.5%;
  width: calc(17.0cqw * 0.22 * 1.24);
  height: calc(17.0cqw * 0.22 * 1.24);
  padding: calc(17.0cqw * 0.22 * 0.12);
  transform: translate(-50%, -50%);
  background: #ffffff;
  pointer-events: none;
}

.ac-card-qr-logo img {
  display: block;
  width: 100%;
  height: 100%;
}

.ac-card-set-logo {
  position: absolute;
  z-index: 4;
  left: 7.3%;
  top: 95.15%;
  width: 5.8cqw;
  height: 3.3%;
  object-fit: contain;
  transform: translate(-50%, -50%);
  filter: brightness(0) invert(1);
  pointer-events: none;
}

.ac-card-set-logo.is-custom {
  filter: none;
}

.ac-card-foot {
  position: absolute;
  z-index: 4;
  left: 52%;
  top: 95.25%;
  transform: translate(-50%, -50%);
  font-size: 2.688cqw;
  font-weight: 400;
  color: rgba(255, 255, 255, 0.92);
  white-space: pre;
  line-height: 1;
  pointer-events: none;
}

.ac-card-pen {
  font-family: 'alteredicons', sans-serif;
  font-style: normal;
  font-weight: 400;
  line-height: 0;
}
`;

export function injectCardRendererStyles(targetDocument?: Document, assetsBaseUrl?: string): void {
  const doc = targetDocument ?? (typeof document !== 'undefined' ? document : undefined);
  if (!doc?.head) return;

  const existingStyle = doc.getElementById(STYLE_ELEMENT_ID);
  if (!existingStyle) {
    const style = doc.createElement('style');
    style.id = STYLE_ELEMENT_ID;
    style.textContent = CARD_RENDERER_STYLES;
    doc.head.appendChild(style);
  } else if (existingStyle.textContent !== CARD_RENDERER_STYLES) {
    existingStyle.textContent = CARD_RENDERER_STYLES;
  }

  const fontCss = buildFontFaceCss(assetsBaseUrl);
  const existingFontStyle = doc.getElementById(FONT_STYLE_ID);
  if (!existingFontStyle) {
    const fontStyle = doc.createElement('style');
    fontStyle.id = FONT_STYLE_ID;
    fontStyle.textContent = fontCss;
    doc.head.appendChild(fontStyle);
  } else if (existingFontStyle.textContent !== fontCss) {
    existingFontStyle.textContent = fontCss;
  }
}

export async function ensureCardFontsLoaded(assetsBaseUrl?: string): Promise<void> {
  injectCardRendererStyles(undefined, assetsBaseUrl);
  if (typeof document === 'undefined' || !('fonts' in document) || typeof document.fonts?.load !== 'function') {
    return;
  }
  await Promise.allSettled([
    document.fonts.load('400 24px HapticPro'),
    document.fonts.load('800 24px HapticPro'),
    document.fonts.load('italic 400 24px HapticPro'),
    document.fonts.load('24px alteredicons'),
    document.fonts.load('24px NotoSansSymbols-circled'),
  ]);
}

function resolveBlobOrUrl(source: File | Blob | string | null | undefined): { url: string; revoke: boolean } | null {
  if (!source) return null;
  if (typeof source === 'string') return { url: source, revoke: false };
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    return { url: URL.createObjectURL(source), revoke: true };
  }
  return null;
}

function attachImgFallback(
  img: HTMLImageElement,
  sources: string[],
  onDone?: (loadedSrc: string | null) => void,
): () => void {
  let idx = 0;
  let currentSrc: string | null = null;
  let done = false;
  let aborted = false;
  const clearHandlers = () => {
    img.onload = null;
    img.onerror = null;
  };
  const commit = (loadedSrc: string | null) => {
    if (done || aborted) return;
    done = true;
    clearHandlers();
    img.classList.remove('is-loading');
    if (loadedSrc === null) {
      img.classList.add('is-broken');
    } else {
      img.classList.remove('is-broken');
    }
    onDone?.(loadedSrc);
  };
  const finish = (loadedSrc: string | null) => {
    if (done || aborted) return;
    if (loadedSrc !== null && img.naturalWidth > 0 && typeof img.decode === 'function') {
      void img.decode().catch(() => undefined).finally(() => commit(loadedSrc));
      return;
    }
    commit(loadedSrc);
  };
  const tryNext = () => {
    if (aborted) return;
    if (idx >= sources.length) {
      finish(null);
      return;
    }
    const next = sources[idx++];
    if (!next) {
      tryNext();
      return;
    }
    currentSrc = next;
    img.src = next;
    if (img.complete && img.naturalWidth > 0) {
      finish(currentSrc);
    }
  };
  img.onload = () => finish(currentSrc);
  img.onerror = () => {
    if (aborted) return;
    if (idx < sources.length) {
      tryNext();
    } else {
      finish(null);
    }
  };
  tryNext();
  return () => {
    aborted = true;
    clearHandlers();
  };
}

function buildQrSvgMarkup(payload: string): string {
  const { size, path } = qrModules(payload);
  return `<svg viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" aria-label="${esc(payload)}"><rect width="${size}" height="${size}" fill="#ffffff"/><path d="${path}" fill="#000000"/></svg>`;
}

function biomeValue(card: CardRenderData, key: 'forest' | 'mountain' | 'ocean'): number {
  const disp = card.displayPowers?.[key];
  if (disp !== undefined && disp !== null && disp !== '') {
    const n = Number(stripRareDiffMarker(disp));
    if (Number.isFinite(n)) return Math.max(0, Math.round(n));
  }
  const direct =
    key === 'forest' ? card.forestPower : key === 'mountain' ? card.mountainPower : card.oceanPower;
  return Number.isFinite(direct) ? Math.max(0, Math.round(Number(direct))) : 0;
}

const BIOME_LABELS: Record<CardLocale, Record<'forest' | 'mountain' | 'ocean', string>> = {
  en: { forest: 'Forest', mountain: 'Mountain', ocean: 'Ocean' },
  fr: { forest: 'Forêt', mountain: 'Montagne', ocean: 'Océan' },
  es: { forest: 'Bosque', mountain: 'Montaña', ocean: 'Océano' },
  de: { forest: 'Wald', mountain: 'Gebirge', ocean: 'Ozean' },
  it: { forest: 'Foresta', mountain: 'Montagna', ocean: 'Oceano' },
};

const COST_LABELS: Record<CardLocale, { main: string; recall: string }> = {
  en: { main: 'Hand cost', recall: 'Reserve cost' },
  fr: { main: 'Coût de main', recall: 'Coût de réserve' },
  es: { main: 'Coste de mano', recall: 'Coste de reserva' },
  de: { main: 'Handkosten', recall: 'Reservekosten' },
  it: { main: 'Costo di mano', recall: 'Costo di riserva' },
};

function hasAnyBiomeStat(card: CardRenderData): boolean {
  const type = (card.cardType?.reference ?? '').trim().toUpperCase();
  if (type === 'TOKEN_MANA') return false;
  const hasExplicitPower =
    card.forestPower != null ||
    card.mountainPower != null ||
    card.oceanPower != null ||
    card.displayPowers?.forest != null ||
    card.displayPowers?.mountain != null ||
    card.displayPowers?.ocean != null;
  if (hasExplicitPower) return true;
  if (type === 'TOKEN') return false;
  // Unhydrated deck lines with no cost and no power stats hide biomes cleanly
  return card.mainCost != null || card.recallCost != null;
}

function titleFontPx(text: string, isHero = false): number {
  const len = text.length;
  if (isHero) {
    if (len >= 32) return 32;
    if (len >= 24) return 38;
    return 44;
  }
  if (len >= 34) return 26;
  if (len >= 26) return 30;
  return 34;
}

function typeFontPx(text: string, isHero = false): number {
  const len = text.length;
  if (isHero && len < 22) return 31;
  if (len >= 42) return 21;
  if (len >= 36) return 23;
  if (len >= 31) return 25;
  return 28;
}

const QR_CLEAR_TOP_PCT = 78.2;
const AVG_CHAR_WIDTH_EM = 0.48;

function estimateLinesHeightPct(
  lines: ReturnType<typeof effectLines>,
  px: number,
  startPct: number,
  wideWidthPct: number,
  flavorStr = '',
): number {
  const wideChars = Math.max(12, Math.floor(((wideWidthPct / 100) * CARD_WIDTH) / (px * AVG_CHAR_WIDTH_EM)));
  const narrowChars = Math.max(10, Math.floor((0.64 * CARD_WIDTH) / (px * AVG_CHAR_WIDTH_EM)));
  const lineHeightPct = ((px * 1.2) / CARD_HEIGHT) * 100;
  const paraGapPct = ((px * 0.22) / CARD_HEIGHT) * 100;

  let y = startPct;
  lines.forEach((line, idx) => {
    const len = line.reduce((m, p) => m + (p.kind === 'text' ? p.text.length : 2), 0);
    let remaining = Math.max(1, len);
    while (remaining > 0) {
      const cap = y + lineHeightPct <= QR_CLEAR_TOP_PCT ? wideChars : narrowChars;
      remaining -= cap;
      y += lineHeightPct;
    }
    if (idx < lines.length - 1) y += paraGapPct;
  });

  if (flavorStr) {
    const fPx = px * 0.92;
    const fLinePct = ((fPx * 1.18) / CARD_HEIGHT) * 100;
    const fWide = Math.max(12, Math.floor(((wideWidthPct / 100) * CARD_WIDTH) / (fPx * AVG_CHAR_WIDTH_EM)));
    const fNarrow = Math.max(10, Math.floor((0.64 * CARD_WIDTH) / (fPx * AVG_CHAR_WIDTH_EM)));
    if (lines.length > 0) {
      y += ((px * 0.85) / CARD_HEIGHT) * 100;
    }
    let remaining = flavorStr.length;
    while (remaining > 0) {
      const cap = y + fLinePct <= QR_CLEAR_TOP_PCT ? fWide : fNarrow;
      remaining -= cap;
      y += fLinePct;
    }
  }
  return y - startPct;
}

function estimateFloatVpadCqw(
  lines: ReturnType<typeof effectLines>,
  px: number,
  boxTop: number,
  boxBottom: number,
  wideWidthPct: number,
  flavorStr = '',
): number {
  const boxH = Math.max(0, boxBottom - boxTop);
  const h0 = estimateLinesHeightPct(lines, px, boxTop, wideWidthPct, flavorStr);
  if (h0 >= boxH) return 0;
  const start1 = boxTop + (boxH - h0) / 2;
  const h1 = estimateLinesHeightPct(lines, px, start1, wideWidthPct, flavorStr);
  const padPct = Math.max(0, Math.min(boxH - h1, (boxH - h1) / 2));
  return padPct * (CARD_HEIGHT / CARD_WIDTH);
}

function permanentReminderFontPx(text: string): number {
  const len = text.length;
  if (len >= 105) return 21;
  if (len >= 75) return 23;
  return 25;
}

const EXPEDITION_BADGE_COLORS: Record<string, { bg: string; icon: string }> = {
  AX: { bg: '#f9efe5', icon: '#9b7969' },
  BR: { bg: '#fdeded', icon: '#a8736b' },
  LY: { bg: '#f2e9ec', icon: '#ba7c88' },
  MU: { bg: '#ebf4eb', icon: '#7f937c' },
  OR: { bg: '#d4dfeb', icon: '#698196' },
  YZ: { bg: '#f2eaf5', icon: '#877a9d' },
};

function expeditionBadgeSvg(iconColor: string, bgColor: string): string {
  return (
    `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">` +
    `<circle cx="32" cy="32" r="27" fill="${iconColor}"/>` +
    `<g transform="rotate(-45 32 32)">` +
    `<path d="M27.5 12.5 A11.5 11.5 0 0 0 26.5 31.5 L26.5 47.5 A5.5 5.5 0 0 0 37.5 47.5 L37.5 31.5 A11.5 11.5 0 0 0 36.5 12.5 L36.5 21.5 A4.5 4.5 0 0 1 27.5 21.5 Z" fill="${bgColor}"/>` +
    `<circle cx="32" cy="47.5" r="2.2" fill="${iconColor}"/>` +
    `</g>` +
    `</svg>`
  );
}

function footerFontPx(text: string): number {
  const len = text.length;
  if (len >= 60) return 16;
  if (len >= 50) return 18;
  return 20;
}

function resolveSetLogoChain(card: CardRenderData, options: CardRenderOptions, baseAssets: string): {
  sources: string[];
  isCustom: boolean;
  revokeUrl?: string;
} {
  const custom = resolveBlobOrUrl(options.setLogoSource);
  if (custom) {
    return {
      sources: [custom.url],
      isCustom: true,
      revokeUrl: custom.revoke ? custom.url : undefined,
    };
  }
  const communityLogo = communitySetLogoUrl(card.set, {
    cdnUrl: options.cdnUrl,
    communityCdnUrl: options.communityCdnUrl,
  });
  const setRef = (card.set?.reference ?? setOfReference(card.reference ?? '')).toUpperCase();
  const sources: string[] = [];
  if (communityLogo) sources.push(communityLogo);
  if (setRef && OFFICIAL_SET_LOGOS.has(setRef)) {
    sources.push(`${baseAssets}/logos/${setRef}.svg`);
  }
  sources.push(`${baseAssets}/logos/Altered-Swirl.svg`);
  return { sources, isCustom: Boolean(communityLogo) };
}

export interface RenderedCardHandle {
  element: HTMLElement;
  cleanup: () => void;
  ready: Promise<void>;
  updateBgTransform: (bg?: Partial<BgTransform> | null) => void;
  relayout: () => void;
}

/**
 * Render an Altered card face into a standalone DOM element (zero Angular dependency).
 * Supports all rarities (`COMMON`, `RARE`, `EXALTED`, `UNIQUE`) and all card types.
 */
export function renderCardElement(
  card: CardRenderData,
  options: CardRenderOptions = {},
  targetDocument?: Document,
): RenderedCardHandle {
  const doc = targetDocument ?? document;
  const assetsBase = cleanBase(options.assetsBaseUrl);
  injectCardRendererStyles(doc, assetsBase);

  const locale: CardLocale = normalizeLocale(options.locale ?? card.forge?.lang);
  const faction = resolveFactionCode(card);
  const rarity = resolveRarityRef(card);
  const rareDiffs = resolveRareStatDiffs(card, options.commonCard);
  const frameType = selectFrameType(card, locale);
  const layout = FRAME_LAYOUTS[frameType];
  const frameVariant = frameVariantOf(frameType);
  const bg = normalizeBgTransform(options.bgTransform ?? card.artConfig ?? card.forge?.bgTransform);
  const setRef = (card.set?.reference ?? setOfReference(card.reference ?? '')).toUpperCase();

  const face = doc.createElement('span');
  face.className = 'ac-card-face';
  if (layout.blackBleed) face.classList.add('is-black-bleed');
  if (rarity === 'UNIQUE') face.classList.add('is-unique');
  if (faction === 'BR') face.classList.add('is-bravos');
  if (layout.category === 'hero') face.classList.add('is-hero');
  if (
    layout.category === 'landpermanent' ||
    layout.category === 'exppermanent' ||
    layout.category === 'feat' ||
    frameType === 'tok_perm' ||
    frameType === 'tok_ne_perm'
  ) {
    face.classList.add('is-permanent');
  }
  face.dataset['reference'] = card.reference ?? '';
  face.dataset['frameType'] = frameType;
  face.dataset['locale'] = locale;

  const revokeUrls: string[] = [];
  const imgCleanups: Array<() => void> = [];
  const pendingLoads: Promise<void>[] = [];
  let disposed = false;
  const trackImg = (
    img: HTMLImageElement,
    sources: string[],
    onResolved?: (loadedSrc: string | null) => void,
  ) => {
    pendingLoads.push(
      new Promise<void>((resolve) => {
        const stop = attachImgFallback(img, sources, (loadedSrc) => {
          if (!disposed) onResolved?.(loadedSrc);
          resolve();
        });
        imgCleanups.push(() => {
          stop();
          resolve();
        });
      }),
    );
  };

  // 1. Artwork layer
  const artStage = doc.createElement('span');
  artStage.className = 'ac-card-art-stage';
  const artPan = doc.createElement('span');
  artPan.className = 'ac-card-art-pan';

  const artImg = doc.createElement('img');
  artImg.className = 'ac-card-art-img is-loading';
  artImg.alt = resolveLocalizedText(card.name, locale);
  artImg.crossOrigin = 'anonymous';
  artImg.decoding = 'async';
  if (options.eager) artImg.setAttribute('fetchpriority', 'high');

  let currentBg = bg;
  let artFallbackActive = false;
  const writeBgTransform = (norm: BgTransform) => {
    artPan.style.transformOrigin = `${norm.x}% ${norm.y}%`;
    artPan.style.transform = `scale(${norm.zoom / 100})`;
    artImg.style.objectPosition = `${norm.flipX ? 100 - norm.x : norm.x}% ${norm.y}%`;
    artImg.style.transform = norm.flipX ? 'scaleX(-1)' : 'none';
  };
  const applyBgTransform = (next?: Partial<BgTransform> | null) => {
    currentBg = normalizeBgTransform(next);
    writeBgTransform(artFallbackActive ? DEFAULT_BG_TRANSFORM : currentBg);
  };
  applyBgTransform(bg);

  const placeholderArtUrl = `${assetsBase}/img/ALT_OFFICIAL_CARDBACK.png`;
  const overrideArt = resolveBlobOrUrl(options.illustrationSource);
  let artSources: string[];
  if (overrideArt) {
    if (overrideArt.revoke) revokeUrls.push(overrideArt.url);
    artSources = overrideArt.url === placeholderArtUrl ? [overrideArt.url] : [overrideArt.url, placeholderArtUrl];
  } else {
    artSources = cardIllustrationSources(card, frameVariant, {
      cdnUrl: options.cdnUrl,
      communityCdnUrl: options.communityCdnUrl,
      locale,
    });
    if (!artSources.includes(placeholderArtUrl)) {
      artSources.push(placeholderArtUrl);
    }
  }
  const setArtColorCorrection = (enabled: boolean) => {
    if (enabled) {
      const filterId = ensureAdobeRgbFilter(doc);
      artImg.style.filter = `url(#${filterId})`;
      face.dataset['artColorFix'] = 'adobe-rgb';
    } else {
      artImg.style.filter = '';
      delete face.dataset['artColorFix'];
    }
  };

  trackImg(artImg, artSources, (loadedSrc) => {
    if (disposed) return;
    const isFallback = loadedSrc === null || loadedSrc === placeholderArtUrl;
    artFallbackActive = isFallback;
    face.dataset['artStatus'] = isFallback ? 'fallback' : 'loaded';
    face.classList.toggle('is-art-fallback', isFallback);
    setArtColorCorrection(!isFallback && needsAdobeRgbToSrgbCorrection(loadedSrc));
    writeBgTransform(isFallback ? DEFAULT_BG_TRANSFORM : currentBg);
    options.onArtStatus?.(isFallback ? 'fallback' : 'loaded');
  });
  artPan.appendChild(artImg);
  artStage.appendChild(artPan);
  face.appendChild(artStage);

  // 2. Biome background badges (UNDER the frame overlay PNG, matching Altered-Card-Renderer)
  const renderBiomes = layout.showBiomes && hasAnyBiomeStat(card);
  const powers = renderBiomes ? BIOME_SPECS.map((spec) => biomeValue(card, spec.key)) : [];
  if (renderBiomes) {
    const variants = biomeVariants(powers);
    const badgeLayer = doc.createElement('span');
    badgeLayer.className = 'ac-card-biome-badges';
    BIOME_SPECS.forEach((spec, idx) => {
      const variant = variants[idx];
      const svgImg = doc.createElement('img');
      svgImg.className = `ac-card-biome-badge ac-card-biome-badge--${spec.row}`;
      svgImg.alt = '';
      svgImg.crossOrigin = 'anonymous';
      trackImg(svgImg, [`${assetsBase}/biomes/ALT_COMPONENT_${spec.file}_${BADGE_VARIANT_FILE[variant]}.svg`]);
      badgeLayer.appendChild(svgImg);
    });
    face.appendChild(badgeLayer);
  }

  // 3. Frame overlay PNG
  const frameImg = doc.createElement('img');
  frameImg.className = 'ac-card-frame-img';
  frameImg.alt = '';
  frameImg.crossOrigin = 'anonymous';
  frameImg.decoding = 'sync';
  const frameSrc = `${assetsBase}/${frameAssetPath(faction, frameType)}`;
  trackImg(frameImg, [frameSrc]);
  face.appendChild(frameImg);

  // 4. Costs (split main / recall so FUGUE Signature Tokens render recallCost only)
  const costLabels = COST_LABELS[locale] ?? COST_LABELS.en;
  const resolvedMainCost =
    card.mainCost !== undefined && card.mainCost !== null
      ? String(card.mainCost)
      : stripRareDiffMarker(card.displayCosts?.main);
  if (layout.showMainCost && resolvedMainCost !== '') {
    const mainCost = doc.createElement('span');
    const classes = ['ac-card-cost', 'ac-card-cost--main'];
    if (resolvedMainCost.length >= 2) classes.push('is-double-digit');
    if (rareDiffs.mainCost) classes.push('is-rare-diff');
    mainCost.className = classes.join(' ');
    mainCost.setAttribute('aria-label', `${costLabels.main} ${resolvedMainCost}`);
    mainCost.textContent = resolvedMainCost;
    face.appendChild(mainCost);
  }
  const resolvedRecallCost =
    card.recallCost !== undefined && card.recallCost !== null
      ? String(card.recallCost)
      : stripRareDiffMarker(card.displayCosts?.recall);
  if (layout.showRecallCost && resolvedRecallCost !== '') {
    const recallCost = doc.createElement('span');
    const classes = ['ac-card-cost', 'ac-card-cost--recall'];
    if (resolvedRecallCost.length >= 2) classes.push('is-double-digit');
    if (rareDiffs.recallCost) classes.push('is-rare-diff');
    recallCost.className = classes.join(' ');
    recallCost.setAttribute('aria-label', `${costLabels.recall} ${resolvedRecallCost}`);
    recallCost.textContent = resolvedRecallCost;
    face.appendChild(recallCost);
  }

  // 5. Title & Type line
  const titleText = resolveLocalizedText(card.name, locale);
  const titleEl = doc.createElement('span');
  titleEl.className = 'ac-card-title';
  titleEl.style.top = `${layout.cardNameY}%`;
  titleEl.style.fontSize = cardCqw(titleFontPx(titleText, layout.category === 'hero'));
  titleEl.textContent = titleText;
  face.appendChild(titleEl);

  const typeText = typeLineOf(card, locale);
  if (typeText) {
    const typeEl = doc.createElement('span');
    typeEl.className = 'ac-card-type';
    typeEl.style.top = `${layout.cardTypeY}%`;
    typeEl.style.fontSize = cardCqw(typeFontPx(typeText, layout.category === 'hero'));
    typeEl.textContent = typeText;
    face.appendChild(typeEl);
  }

  // 6. Biome values (ABOVE frame overlay PNG)
  if (renderBiomes) {
    const bLabels = BIOME_LABELS[locale] ?? BIOME_LABELS.en;
    const biomesWrap = doc.createElement('span');
    biomesWrap.className = 'ac-card-biomes';
    biomesWrap.setAttribute('role', 'list');
    BIOME_SPECS.forEach((spec, idx) => {
      const val = doc.createElement('span');
      const powerText = String(powers[idx]);
      const classes = ['ac-card-biome-row', `ac-card-biome-row--${spec.row}`];
      if (powerText.length >= 2) classes.push('is-double-digit');
      if (rareDiffs[spec.key]) classes.push('is-rare-diff');
      val.className = classes.join(' ');
      val.setAttribute('role', 'listitem');
      val.setAttribute('aria-label', `${bLabels[spec.key]} ${powerText}`);
      val.textContent = powerText;
      biomesWrap.appendChild(val);
    });
    face.appendChild(biomesWrap);
  }

  // 7. Hero reserve / landmarks rectangles
  if (layout.showHeroStats) {
    const stats = doc.createElement('span');
    stats.className = 'ac-card-hero-stats';

    const reserveRaw = card.reserve;
    const reserveCount =
      typeof reserveRaw === 'number' && Number.isFinite(reserveRaw) && reserveRaw > 0
        ? Math.min(8, Math.round(reserveRaw))
        : 2;
    const permRaw = card.permanent;
    const defaultPerm = THREE_LANDMARK_HERO_RE.test(card.reference ?? '') ? 3 : 2;
    const permanentCount =
      typeof permRaw === 'number' && Number.isFinite(permRaw) && permRaw > 0
        ? Math.min(8, Math.round(permRaw))
        : defaultPerm;

    const labels = heroStatLabels(locale);

    const reserveGroup = doc.createElement('span');
    reserveGroup.className = 'ac-card-hero-slot-group ac-card-hero-slot-group--reserve';
    reserveGroup.innerHTML = `<span class="ac-card-hero-slot-label">${esc(labels.reserve)}</span><span class="ac-card-hero-slots">${'<i class="ac-card-hero-rect"></i>'.repeat(reserveCount)}</span>`;

    const landmarkGroup = doc.createElement('span');
    landmarkGroup.className = 'ac-card-hero-slot-group ac-card-hero-slot-group--landmarks';
    landmarkGroup.innerHTML = `<span class="ac-card-hero-slot-label">${esc(labels.landmarks)}</span><span class="ac-card-hero-slots">${'<i class="ac-card-hero-rect"></i>'.repeat(permanentCount)}</span>`;

    stats.appendChild(reserveGroup);
    stats.appendChild(landmarkGroup);
    face.appendChild(stats);
  }

  // 8. Upper Permanent / Feat / Token-Permanent reminder banner (+ Expedition Gear/Wrench medallion)
  if (layout.permanentTextY != null && layout.permanentReminderKind) {
    if (layout.permanentReminderKind === 'expedition') {
      const palette = EXPEDITION_BADGE_COLORS[faction] ?? EXPEDITION_BADGE_COLORS['AX'];
      const badgeEl = doc.createElement('span');
      badgeEl.className = 'ac-card-perm-badge';
      badgeEl.setAttribute('aria-hidden', 'true');
      badgeEl.style.top = `${layout.permanentTextY}%`;
      badgeEl.style.backgroundColor = palette.bg;
      badgeEl.innerHTML = expeditionBadgeSvg(palette.icon, palette.bg);
      face.appendChild(badgeEl);
    }
    const remText = permanentReminderText(layout.permanentReminderKind, locale);
    const remEl = doc.createElement('span');
    remEl.className = 'ac-card-perm-reminder';
    remEl.style.top = `${layout.permanentTextY}%`;
    remEl.style.color = layout.permanentTextColor ?? '#000000';
    remEl.style.fontSize = cardCqw(permanentReminderFontPx(remText));
    remEl.textContent = remText;
    face.appendChild(remEl);
  }

  // 9. Main effects + optional automatic flavor text + Echo / Feat Completed box
  let rawMainText = resolveLocalizedText(card.mainEffect, locale);
  let rawEchoText = echoText(card.echoEffect, locale);
  let commonMainText = options.commonCard ? resolveLocalizedText(options.commonCard.mainEffect, locale) : '';
  let commonEchoText = options.commonCard ? echoText(options.commonCard.echoEffect, locale) : '';

  if (layout.category === 'feat') {
    if (!rawEchoText.trim()) {
      const split = splitFeatCompletedEffect(rawMainText);
      if (split.completed) {
        rawMainText = split.main;
        rawEchoText = split.completed;
      }
    }
    if (options.commonCard && !commonEchoText.trim()) {
      const cSplit = splitFeatCompletedEffect(commonMainText);
      if (cSplit.completed) {
        commonMainText = cSplit.main;
        commonEchoText = cSplit.completed;
      }
    }
  }

  if (rarity === 'RARE' && options.commonCard) {
    rawMainText = highlightRareEffectDiff(commonMainText, rawMainText);
    rawEchoText = highlightRareEffectDiff(commonEchoText, rawEchoText);
  }

  const main = effectLines(rawMainText);
  const echo = effectLines(rawEchoText);

  const rawFlavor = resolveLocalizedText(card.flavorText, locale).trim();
  const allowFlavor =
    rawFlavor.length > 0 &&
    layout.category !== 'hero' &&
    layout.category !== 'token';

  let effectsEl: HTMLSpanElement | null = null;
  let flavorEl: HTMLSpanElement | null = null;
  let baseEffectPx = 0;
  let isFlexEffects = false;
  if (main.length > 0 || allowFlavor) {
    const mainLen = printedLength(main);
    baseEffectPx =
      main.length > 0
        ? effectFontPx(mainLen, main.length, layout.maxEffectPx ?? 31, Boolean(layout.compactNarrow))
        : Math.min(layout.maxEffectPx ?? 31, 28);
    const wideWidthPct = layout.effectsX === 7 ? 86 : 85;
    const narrowWidthPct = layout.effectsX === 7 ? 65.5 : 64.5;
    const effectiveWidthPct = layout.compactNarrow && !layout.hasEchoBox ? narrowWidthPct : wideWidthPct;
    isFlexEffects = layout.hasEchoBox || Boolean(layout.compactNarrow);

    effectsEl = doc.createElement('span');
    const isDarkBox = layout.effectsColor.trim().toUpperCase() === '#FFFFFF';
    effectsEl.className = [
      'ac-card-effects',
      isFlexEffects && 'is-flex',
      isDarkBox && 'is-dark-box',
    ].filter(Boolean).join(' ');
    effectsEl.style.left = `${layout.effectsX}%`;
    effectsEl.style.width = `${effectiveWidthPct}%`;
    effectsEl.style.top = `${layout.boxTop}%`;
    effectsEl.style.bottom = `${(100 - layout.boxBottom).toFixed(2)}%`;
    effectsEl.style.color = layout.effectsColor;
    effectsEl.style.fontSize = cardCqw(baseEffectPx);

    const boxHeightPct = Math.max(0, layout.boxBottom - layout.boxTop);
    const flavorFitsInitial =
      allowFlavor &&
      (main.length === 0 ||
        estimateLinesHeightPct(main, baseEffectPx, layout.boxTop, effectiveWidthPct, rawFlavor) <= boxHeightPct - 1.5);
    const flavorHtml = allowFlavor
      ? `<span class="ac-card-flavor${flavorFitsInitial ? '' : ' is-hidden'}">${main.length > 0 ? '<span class="ac-card-flavor-rule" aria-hidden="true"></span>' : ''}<span class="ac-card-flavor-text">${esc(rawFlavor)}</span></span>`
      : '';

    if (isFlexEffects) {
      effectsEl.innerHTML = linesHtml(main) + flavorHtml;
    } else {
      // Clear the bottom-right QR frame (rounded border starts around 78.2% of card height)
      const topGapCqw = Math.max(0, QR_CLEAR_TOP_PCT - layout.boxTop) * (CARD_HEIGHT / CARD_WIDTH);
      const heightCss = topGapCqw > 0 ? `${topGapCqw.toFixed(2)}cqw` : '0';
      const initialVpadCqw = estimateFloatVpadCqw(
        main,
        baseEffectPx,
        layout.boxTop,
        layout.boxBottom,
        wideWidthPct,
        flavorFitsInitial ? rawFlavor : '',
      );
      const spacerHtml =
        `<span class="ac-card-qr-spacer-top" style="height:${heightCss}"></span>` +
        `<span class="ac-card-qr-spacer"></span>` +
        `<span class="ac-card-vpad" style="height:${initialVpadCqw.toFixed(3)}cqw"></span>`;
      effectsEl.innerHTML = spacerHtml + linesHtml(main) + flavorHtml;
    }
    flavorEl = effectsEl.querySelector<HTMLSpanElement>('.ac-card-flavor');
    face.appendChild(effectsEl);
  }

  let echoEl: HTMLSpanElement | null = null;
  let baseEchoPx = 0;
  if (layout.hasEchoBox && echo.length > 0) {
    baseEchoPx = supportFontPx(printedLength(echo), echo.length);
    echoEl = doc.createElement('span');
    echoEl.className = 'ac-card-echo';
    echoEl.style.fontSize = cardCqw(baseEchoPx);
    echoEl.innerHTML = `<span class="ac-card-echo-inner">${linesHtml(echo)}</span>`;
    face.appendChild(echoEl);
  }

  // 10. QR code + centered Altered Swirl logo
  const qrPayload = buildQrPayload(card.reference ?? '', rarity, options.qrNonce ?? false);
  const qrEl = doc.createElement('span');
  qrEl.className = 'ac-card-qr';
  qrEl.innerHTML = buildQrSvgMarkup(qrPayload);
  face.appendChild(qrEl);

  const qrLogoWrap = doc.createElement('span');
  qrLogoWrap.className = 'ac-card-qr-logo';
  qrLogoWrap.setAttribute('aria-hidden', 'true');
  const swirlImg = doc.createElement('img');
  swirlImg.alt = '';
  swirlImg.crossOrigin = 'anonymous';
  trackImg(swirlImg, [`${assetsBase}/logos/Altered-Swirl.svg`]);
  qrLogoWrap.appendChild(swirlImg);
  face.appendChild(qrLogoWrap);

  // 11. Set logo (absolute left: 7%, top: 96% / 95.25% for Bravos)
  const skipBakedFugueLogo = layout.bakedFugueLogo && setRef === 'FUGUE' && !options.setLogoSource && !card.set?.hasLogo;
  if (!skipBakedFugueLogo) {
    const logoResolved = resolveSetLogoChain(card, options, assetsBase);
    if (logoResolved.revokeUrl) revokeUrls.push(logoResolved.revokeUrl);
    const logoImg = doc.createElement('img');
    logoImg.className = 'ac-card-set-logo' + (logoResolved.isCustom ? ' is-custom' : '');
    logoImg.alt = card.set?.reference ?? setOfReference(card.reference ?? '');
    logoImg.crossOrigin = 'anonymous';
    trackImg(logoImg, logoResolved.sources);
    face.appendChild(logoImg);
  }

  // 12. Single centered footer line (`collector -  pen artist - credit`, matching official printed cards)
  const collector = collectorNumberOf(card, locale);
  const artist = artistNameOf(card);
  const credit = options.footerCredit ?? 'Altered Fan Content';
  const plainFooter = artist ? `${collector} -  X ${artist} - ${credit}` : `${collector} - ${credit}`;

  const foot = doc.createElement('span');
  foot.className = 'ac-card-foot';
  foot.style.fontSize = cardCqw(footerFontPx(plainFooter));

  const collSpan = doc.createElement('span');
  collSpan.className = 'ac-card-collector';
  collSpan.textContent = collector;
  foot.appendChild(collSpan);

  if (artist) {
    foot.appendChild(doc.createTextNode(' -  '));
    const artistSpan = doc.createElement('span');
    artistSpan.className = 'ac-card-artist';
    artistSpan.innerHTML = `<span class="ac-card-pen" aria-hidden="true">${PEN_GLYPH}</span> ${esc(artist)}`;
    foot.appendChild(artistSpan);
  }

  if (credit) {
    foot.appendChild(doc.createTextNode(' - '));
    const creditSpan = doc.createElement('span');
    creditSpan.className = 'ac-card-credit';
    creditSpan.textContent = credit;
    foot.appendChild(creditSpan);
  }

  face.appendChild(foot);

  let layingOut = false;
  let rafId = 0;

  const relayout = () => {
    if (disposed || layingOut) return;
    const faceWidth = face.clientWidth;
    if (!faceWidth) return;
    layingOut = true;
    try {
      if (effectsEl && baseEffectPx > 0) {
        const boxH = effectsEl.clientHeight;
        if (boxH > 0) {
          let curPx = baseEffectPx;
          effectsEl.style.fontSize = cardCqw(curPx);
          const minMarginPx = Math.max(1, (0.6 / 100) * faceWidth);
          const flavorMarginPx = Math.max(2, (1.1 / 100) * faceWidth);

          if (isFlexEffects) {
            if (flavorEl) flavorEl.classList.add('is-hidden');
            while (curPx > 13 && effectsEl.scrollHeight > boxH + 1) {
              curPx -= 1;
              effectsEl.style.fontSize = cardCqw(curPx);
            }
            if (flavorEl && (main.length === 0 || curPx === baseEffectPx)) {
              flavorEl.classList.remove('is-hidden');
              const flexLines = Array.from(effectsEl.querySelectorAll<HTMLElement>('.ac-card-line'));
              const firstBlock = flexLines[0] ?? flavorEl;
              const contentSpan = Math.max(0, flavorEl.offsetTop + flavorEl.offsetHeight - firstBlock.offsetTop);
              const overflows = effectsEl.scrollHeight > boxH + 1 || (contentSpan > 0 && contentSpan > boxH - flavorMarginPx);
              if (overflows) {
                if (main.length === 0) {
                  while (curPx > 14 && (effectsEl.scrollHeight > boxH + 1 || flavorEl.offsetHeight > boxH - minMarginPx)) {
                    curPx -= 1;
                    effectsEl.style.fontSize = cardCqw(curPx);
                  }
                } else {
                  flavorEl.classList.add('is-hidden');
                }
              }
            }
          } else {
            const vpad = effectsEl.querySelector<HTMLElement>('.ac-card-vpad');
            const lines = Array.from(effectsEl.querySelectorAll<HTMLElement>('.ac-card-line'));
            if (vpad && (lines.length > 0 || flavorEl)) {
              const measureBlocks = (includeFlavor: boolean): number => {
                const first = lines[0] ?? (includeFlavor ? flavorEl : null);
                const last = includeFlavor && flavorEl ? flavorEl : lines[lines.length - 1];
                if (!first || !last) return 0;
                return Math.max(0, last.offsetTop + last.offsetHeight - first.offsetTop);
              };

              // 1. Fit main ability lines first (never sacrifice gameplay readability for flavor text)
              if (flavorEl) flavorEl.classList.add('is-hidden');
              vpad.style.height = '0px';
              if (lines.length > 0) {
                while (curPx > 13 && measureBlocks(false) > boxH - minMarginPx) {
                  curPx -= 1;
                  effectsEl.style.fontSize = cardCqw(curPx);
                }
              }

              // 2. Show flavor text automatically only when it fits comfortably alongside main lines
              let showFlavor = false;
              if (flavorEl && (lines.length === 0 || curPx === baseEffectPx)) {
                flavorEl.classList.remove('is-hidden');
                if (lines.length === 0) {
                  while (curPx > 14 && measureBlocks(true) > boxH - minMarginPx) {
                    curPx -= 1;
                    effectsEl.style.fontSize = cardCqw(curPx);
                  }
                  showFlavor = true;
                } else if (measureBlocks(true) <= boxH - flavorMarginPx) {
                  showFlavor = true;
                } else {
                  flavorEl.classList.add('is-hidden');
                }
              }

              // 3. Convergent vertical centering around the fixed QR right-float cutout
              const centerVisible = (withFlavor: boolean): boolean => {
                const opticalBiasPx = (0.15 / 100) * faceWidth;
                vpad.style.height = '0px';
                let prevSpan = measureBlocks(withFlavor);
                let pad = Math.max(0, Math.min(boxH - prevSpan, (boxH - prevSpan) / 2 + opticalBiasPx));
                for (let iter = 0; iter < 5; iter++) {
                  vpad.style.height = `${pad.toFixed(1)}px`;
                  const nextSpan = measureBlocks(withFlavor);
                  const target = Math.max(0, Math.min(boxH - nextSpan, (boxH - nextSpan) / 2 + opticalBiasPx));
                  if (Math.abs(target - pad) < 0.8) {
                    pad = target;
                    break;
                  }
                  if (nextSpan > boxH) {
                    pad = Math.max(0, pad / 2);
                  } else if (Math.abs(nextSpan - prevSpan) < 1) {
                    pad = target;
                  } else {
                    pad = (pad + target) / 2;
                  }
                  prevSpan = nextSpan;
                }
                vpad.style.height = `${pad.toFixed(1)}px`;
                const finalSpan = measureBlocks(withFlavor);
                if (withFlavor && lines.length > 0 && finalSpan > boxH - minMarginPx) {
                  return false;
                }
                if (pad + finalSpan > boxH) {
                  pad = Math.max(0, boxH - finalSpan);
                }
                vpad.style.height = `${((pad / faceWidth) * 100).toFixed(3)}cqw`;
                return true;
              };

              if (!centerVisible(showFlavor) && flavorEl) {
                flavorEl.classList.add('is-hidden');
                centerVisible(false);
              }
            }
          }
        }
      }

      if (echoEl && baseEchoPx > 0) {
        const echoH = echoEl.clientHeight;
        if (echoH > 0) {
          let curEchoPx = baseEchoPx;
          echoEl.style.fontSize = cardCqw(curEchoPx);
          while (curEchoPx > 10 && echoEl.scrollHeight > echoH + 1) {
            curEchoPx -= 1;
            echoEl.style.fontSize = cardCqw(curEchoPx);
          }
        }
      }
    } finally {
      layingOut = false;
    }
  };

  const scheduleRelayout = () => {
    if (disposed) return;
    if (typeof requestAnimationFrame === 'function') {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        relayout();
      });
    } else {
      relayout();
    }
  };

  let resizeObserver: ResizeObserver | undefined;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => scheduleRelayout());
    resizeObserver.observe(face);
  }
  if ('fonts' in doc && doc.fonts?.ready) {
    void doc.fonts.ready.then(() => scheduleRelayout());
  }
  scheduleRelayout();

  const ready = Promise.allSettled(pendingLoads).then(() => {
    if (disposed) return;
    relayout();
    face.dataset['ready'] = 'true';
    options.onReady?.();
  });

  return {
    element: face,
    ready,
    updateBgTransform: applyBgTransform,
    relayout,
    cleanup: () => {
      disposed = true;
      for (const stop of imgCleanups) stop();
      imgCleanups.length = 0;
      if (rafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      resizeObserver?.disconnect();
      resizeObserver = undefined;
      for (const u of revokeUrls) {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // ignore
        }
      }
    },
  };
}
