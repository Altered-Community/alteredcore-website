import {
  cardIllustrationSources,
  communitySetLogoUrl,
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
  OFFICIAL_SET_LOGOS,
  resolveFactionCode,
  resolveRarityRef,
  selectFrameType,
  typeLineOf,
} from './frames';
import { buildQrPayload, qrModules } from './qr';
import {
  cardEffects,
  effectFontPx,
  linesHtml,
  PEN_GLYPH,
  printedLength,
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
  line-height: 1.24;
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

.ac-card-art-stage {
  position: absolute;
  inset: 0;
  overflow: hidden;
  z-index: 1;
  background: #1c1917;
}

.ac-card-face.is-black-bleed .ac-card-art-stage {
  inset: 1.4%;
  border-radius: 3.4% / 2.45%;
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

.ac-card-frame-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: fill;
  z-index: 2;
  pointer-events: none;
}

.ac-card-cost {
  position: absolute;
  z-index: 3;
  transform: translate(-50%, -50%);
  font-weight: 800;
  color: #ffffff;
  text-shadow: 0 0.672cqw 1.344cqw rgba(0, 0, 0, 0.72);
  line-height: 1;
  white-space: nowrap;
  pointer-events: none;
}

.ac-card-cost--main {
  left: 10.3%;
  top: 8.25%;
  font-size: 7.796cqw;
}

.ac-card-cost--recall {
  left: 17.3%;
  top: 12%;
  font-size: 6.452cqw;
}

.ac-card-title {
  position: absolute;
  z-index: 3;
  left: 20%;
  right: 16%;
  transform: translateY(-50%);
  text-align: center;
  font-weight: 800;
  font-size: 3.6cqw;
  letter-spacing: 0.015em;
  text-transform: uppercase;
  color: #ffffff;
  text-shadow: 0 0.12cqw 0.28cqw rgba(0, 0, 0, 0.55);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}

.ac-card-face.is-hero .ac-card-title,
.ac-card-face.is-permanent .ac-card-title {
  left: 14%;
  right: 14%;
}

.ac-card-face.is-unique .ac-card-title {
  text-shadow: 0 0.14cqw 0.42cqw rgba(0, 0, 0, 0.78);
}

.ac-card-type {
  position: absolute;
  z-index: 3;
  left: 20%;
  right: 16%;
  transform: translateY(-50%);
  text-align: center;
  font-weight: 800;
  font-size: 2.35cqw;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  color: #141414;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}

.ac-card-face.is-hero .ac-card-type,
.ac-card-face.is-permanent .ac-card-type {
  left: 14%;
  right: 14%;
}

.ac-card-biomes {
  position: absolute;
  z-index: 3;
  left: 0;
  top: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.ac-card-biome-row {
  position: absolute;
  left: 4.5%;
  width: 15.8cqw;
  height: 6.43cqw;
  transform: translateY(-50%);
}

.ac-card-biome-row--f { top: 24.4%; }
.ac-card-biome-row--m { top: 30.3%; }
.ac-card-biome-row--o { top: 36.2%; }

.ac-card-biome-svg {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.ac-card-biome-val {
  position: absolute;
  top: 50%;
  left: 53%;
  transform: translate(-50%, -50%);
  font-weight: 800;
  font-size: 4.1cqw;
  line-height: 1;
  color: #ffffff;
  text-shadow: 0 0.14cqw 0.3cqw rgba(0, 0, 0, 0.55);
}

.ac-card-biome-row--zero .ac-card-biome-val {
  left: 41%;
  font-size: 3.4cqw;
  color: rgba(255, 255, 255, 0.85);
}

.ac-card-hero-stats {
  position: absolute;
  z-index: 3;
  left: 0;
  right: 0;
  top: 64.9%;
  transform: translateY(-50%);
  pointer-events: none;
}

.ac-card-hero-slot-group {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  align-items: center;
  gap: 0.55cqw;
}

.ac-card-hero-slot-group--reserve {
  left: 21%;
  width: 22.5%;
  justify-content: center;
}

.ac-card-hero-slot-group--landmarks {
  left: 56.5%;
  width: 22.5%;
  justify-content: center;
}

.ac-card-hero-slot-label {
  font-size: 1.55cqw;
  font-weight: 800;
  letter-spacing: 0.04em;
  color: rgba(255, 255, 255, 0.92);
  text-transform: uppercase;
  margin-right: 0.25cqw;
}

.ac-card-hero-slots {
  display: flex;
  align-items: center;
  gap: 0.4cqw;
}

.ac-card-hero-rect {
  display: block;
  width: 1.65cqw;
  height: 2.55cqw;
  border-radius: 0.26cqw;
  background: #ffffff;
  box-shadow: 0 0.08cqw 0.2cqw rgba(0, 0, 0, 0.4);
}

.ac-card-effects {
  position: absolute;
  z-index: 3;
  right: 8%;
  height: auto;
  overflow: hidden;
  font-weight: 400;
  line-height: 1.24;
  pointer-events: none;
}

.ac-card-effects p {
  margin: 0 0 0.34em;
}

.ac-card-effects p:last-child {
  margin-bottom: 0;
}

.ac-card-effects .b {
  font-weight: 800;
}

.ac-card-effects .i {
  font-style: italic;
}

.ac-card-effects .u {
  text-decoration: underline;
  text-underline-offset: 0.14em;
}

.ac-card-effects .gold {
  color: #c37424;
  font-weight: 800;
}

.ac-card-effects .glyph {
  font-family: 'alteredicons', sans-serif;
  display: inline-block;
  line-height: 1;
  vertical-align: -0.06em;
}

.ac-card-effects .num {
  font-family: 'NotoSansSymbols-circled', 'HapticPro', sans-serif;
  display: inline-block;
  line-height: 1;
}

.ac-card-qr-spacer-top {
  float: right;
  width: 0;
}

.ac-card-qr-spacer {
  float: right;
  clear: right;
  width: 21cqw;
  height: 24cqw;
}

.ac-card-echo {
  position: absolute;
  z-index: 3;
  left: 7%;
  right: 26.5%;
  top: 79.8%;
  bottom: 6.2%;
  display: flex;
  align-items: center;
  color: #ffffff;
  font-weight: 400;
  line-height: 1.22;
  overflow: hidden;
  pointer-events: none;
}

.ac-card-echo-inner {
  width: 100%;
}

.ac-card-echo p {
  margin: 0 0 0.25em;
}

.ac-card-echo p:last-child {
  margin-bottom: 0;
}

.ac-card-echo .b { font-weight: 800; }
.ac-card-echo .i { font-style: italic; }
.ac-card-echo .u { text-decoration: underline; text-underline-offset: 0.14em; }
.ac-card-echo .glyph {
  font-family: 'alteredicons', sans-serif;
  display: inline-block;
  line-height: 1;
  vertical-align: -0.06em;
}
.ac-card-echo .num {
  font-family: 'NotoSansSymbols-circled', 'HapticPro', sans-serif;
  display: inline-block;
  line-height: 1;
}

.ac-card-qr {
  position: absolute;
  z-index: 3;
  left: 84.5%;
  top: 86.4%;
  width: 17.6cqw;
  aspect-ratio: 1;
  transform: translate(-50%, -50%);
  display: grid;
  place-items: center;
  padding: 0.7cqw;
  background: #ffffff;
  border-radius: 1.1cqw;
  pointer-events: none;
}

.ac-card-qr svg {
  display: block;
  width: 100%;
  height: 100%;
  shape-rendering: crispEdges;
}

.ac-card-foot {
  position: absolute;
  z-index: 3;
  left: 7%;
  right: 7%;
  bottom: 2.3%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1.4cqw;
  font-size: 1.55cqw;
  font-weight: 800;
  color: rgba(255, 255, 255, 0.92);
  text-shadow: 0 0.08cqw 0.2cqw rgba(0, 0, 0, 0.7);
  pointer-events: none;
}

.ac-card-foot-left {
  display: flex;
  align-items: center;
  gap: 0.9cqw;
  min-width: 0;
}

.ac-card-set-logo {
  display: block;
  height: 2.3cqw;
  width: auto;
  max-width: 5cqw;
  object-fit: contain;
  filter: brightness(0) invert(1);
}

.ac-card-set-logo.is-custom {
  filter: none;
}

.ac-card-collector {
  white-space: nowrap;
}

.ac-card-foot-right {
  display: flex;
  align-items: center;
  gap: 1.4cqw;
  white-space: nowrap;
}

.ac-card-pen {
  font-family: 'alteredicons', sans-serif;
  margin-right: 0.35em;
  font-weight: normal;
}
`;

export function injectCardRendererStyles(targetDocument?: Document, assetsBaseUrl?: string): void {
  const doc = targetDocument ?? (typeof document !== 'undefined' ? document : undefined);
  if (!doc?.head) return;

  if (!doc.getElementById(STYLE_ELEMENT_ID)) {
    const style = doc.createElement('style');
    style.id = STYLE_ELEMENT_ID;
    style.textContent = CARD_RENDERER_STYLES;
    doc.head.appendChild(style);
  }

  if (!doc.getElementById(FONT_STYLE_ID)) {
    const fontStyle = doc.createElement('style');
    fontStyle.id = FONT_STYLE_ID;
    fontStyle.textContent = buildFontFaceCss(assetsBaseUrl);
    doc.head.appendChild(fontStyle);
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

function attachImgFallback(img: HTMLImageElement, sources: string[], onDone?: () => void): void {
  let idx = 0;
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    img.classList.remove('is-loading');
    onDone?.();
  };
  const tryNext = () => {
    if (idx >= sources.length) {
      finish();
      return;
    }
    const next = sources[idx++];
    if (!next) {
      tryNext();
      return;
    }
    img.src = next;
    if (img.complete && img.naturalWidth > 0) {
      finish();
    }
  };
  img.addEventListener('load', finish, { once: true });
  img.addEventListener('error', () => {
    if (idx < sources.length) {
      tryNext();
    } else {
      finish();
    }
  });
  tryNext();
}

function buildQrSvgMarkup(payload: string): string {
  const { size, path } = qrModules(payload);
  return `<svg viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg" aria-label="${esc(payload)}"><path d="${path}" fill="#000000"/></svg>`;
}

function biomeValue(card: CardRenderData, key: 'forest' | 'mountain' | 'ocean'): number {
  const disp = card.displayPowers?.[key];
  if (disp !== undefined && disp !== null && disp !== '') {
    const n = Number(disp);
    if (Number.isFinite(n)) return Math.max(0, Math.round(n));
  }
  const direct =
    key === 'forest' ? card.forestPower : key === 'mountain' ? card.mountainPower : card.oceanPower;
  return Number.isFinite(direct) ? Math.max(0, Math.round(Number(direct))) : 0;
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
  const frameType = selectFrameType(card, locale);
  const layout = FRAME_LAYOUTS[frameType];
  const frameVariant = frameVariantOf(frameType);
  const bg = normalizeBgTransform(options.bgTransform ?? card.artConfig ?? card.forge?.bgTransform);

  const face = doc.createElement('div');
  face.className = 'ac-card-face';
  if (layout.blackBleed) face.classList.add('is-black-bleed');
  if (rarity === 'UNIQUE') face.classList.add('is-unique');
  if (layout.category === 'hero') face.classList.add('is-hero');
  if (layout.category === 'landpermanent' || layout.category === 'exppermanent') {
    face.classList.add('is-permanent');
  }
  face.dataset['reference'] = card.reference ?? '';
  face.dataset['frameType'] = frameType;
  face.dataset['locale'] = locale;

  const revokeUrls: string[] = [];
  const pendingLoads: Promise<void>[] = [];
  const trackImg = (img: HTMLImageElement, sources: string[]) => {
    pendingLoads.push(
      new Promise<void>((resolve) => {
        attachImgFallback(img, sources, resolve);
      }),
    );
  };

  // 1. Artwork layer
  const artStage = doc.createElement('div');
  artStage.className = 'ac-card-art-stage';
  const artPan = doc.createElement('div');
  artPan.className = 'ac-card-art-pan';

  const artImg = doc.createElement('img');
  artImg.className = 'ac-card-art-img is-loading';
  artImg.alt = resolveLocalizedText(card.name, locale);
  artImg.crossOrigin = 'anonymous';
  artImg.decoding = 'async';
  if (options.eager) artImg.setAttribute('fetchpriority', 'high');

  const applyBgTransform = (next?: Partial<BgTransform> | null) => {
    const norm = normalizeBgTransform(next);
    artPan.style.transformOrigin = `${norm.x}% ${norm.y}%`;
    artPan.style.transform = `scale(${norm.zoom / 100})`;
    artImg.style.objectPosition = `${norm.flipX ? 100 - norm.x : norm.x}% ${norm.y}%`;
    artImg.style.transform = norm.flipX ? 'scaleX(-1)' : 'none';
  };
  applyBgTransform(bg);

  const overrideArt = resolveBlobOrUrl(options.illustrationSource);
  let artSources: string[];
  if (overrideArt) {
    if (overrideArt.revoke) revokeUrls.push(overrideArt.url);
    artSources = [overrideArt.url];
  } else {
    artSources = cardIllustrationSources(card, frameVariant, {
      cdnUrl: options.cdnUrl,
      communityCdnUrl: options.communityCdnUrl,
      locale,
    });
    artSources.push(`${assetsBase}/img/ALT_OFFICIAL_CARDBACK.png`);
  }
  trackImg(artImg, artSources);
  artPan.appendChild(artImg);
  artStage.appendChild(artPan);
  face.appendChild(artStage);

  // 2. Frame overlay PNG
  const frameImg = doc.createElement('img');
  frameImg.className = 'ac-card-frame-img';
  frameImg.alt = '';
  frameImg.crossOrigin = 'anonymous';
  frameImg.decoding = 'async';
  const frameSrc = `${assetsBase}/${frameAssetPath(faction, frameType)}`;
  trackImg(frameImg, [frameSrc]);
  face.appendChild(frameImg);

  // 3. Costs
  if (layout.showCosts) {
    if (card.mainCost !== undefined && card.mainCost !== null) {
      const mainCost = doc.createElement('div');
      mainCost.className = 'ac-card-cost ac-card-cost--main';
      mainCost.textContent = String(card.mainCost);
      face.appendChild(mainCost);
    }
    if (card.recallCost !== undefined && card.recallCost !== null) {
      const recallCost = doc.createElement('div');
      recallCost.className = 'ac-card-cost ac-card-cost--recall';
      recallCost.textContent = String(card.recallCost);
      face.appendChild(recallCost);
    }
  }

  // 4. Title & Type line
  const titleEl = doc.createElement('div');
  titleEl.className = 'ac-card-title';
  titleEl.style.top = `${layout.cardNameY}%`;
  titleEl.textContent = resolveLocalizedText(card.name, locale);
  face.appendChild(titleEl);

  const typeText = typeLineOf(card, locale);
  if (typeText) {
    const typeEl = doc.createElement('div');
    typeEl.className = 'ac-card-type';
    typeEl.style.top = `${layout.cardTypeY}%`;
    typeEl.textContent = typeText;
    face.appendChild(typeEl);
  }

  // 5. Biome badges (Character & Token)
  if (layout.showBiomes) {
    const powers = BIOME_SPECS.map((spec) => biomeValue(card, spec.key));
    const variants = biomeVariants(powers);
    const biomesWrap = doc.createElement('div');
    biomesWrap.className = 'ac-card-biomes';

    BIOME_SPECS.forEach((spec, idx) => {
      const variant = variants[idx];
      const row = doc.createElement('div');
      row.className = `ac-card-biome-row ac-card-biome-row--${spec.row}`;
      if (variant === 'zero') row.classList.add('ac-card-biome-row--zero');

      const svgImg = doc.createElement('img');
      svgImg.className = 'ac-card-biome-svg';
      svgImg.alt = spec.label;
      svgImg.crossOrigin = 'anonymous';
      trackImg(svgImg, [`${assetsBase}/biomes/ALT_COMPONENT_${spec.file}_${BADGE_VARIANT_FILE[variant]}.svg`]);

      const val = doc.createElement('span');
      val.className = 'ac-card-biome-val';
      val.textContent = String(powers[idx]);

      row.appendChild(svgImg);
      row.appendChild(val);
      biomesWrap.appendChild(row);
    });
    face.appendChild(biomesWrap);
  }

  // 6. Hero reserve / landmarks rectangles
  if (layout.showHeroStats) {
    const stats = doc.createElement('div');
    stats.className = 'ac-card-hero-stats';

    const reserveCount = Math.max(0, Math.min(8, Number(card.reserve ?? 2)));
    const permanentCount = Math.max(0, Math.min(8, Number(card.permanent ?? 2)));

    const reserveGroup = doc.createElement('div');
    reserveGroup.className = 'ac-card-hero-slot-group ac-card-hero-slot-group--reserve';
    reserveGroup.innerHTML = `<span class="ac-card-hero-slot-label">RES</span><span class="ac-card-hero-slots">${'<i class="ac-card-hero-rect"></i>'.repeat(reserveCount)}</span>`;

    const landmarkGroup = doc.createElement('div');
    landmarkGroup.className = 'ac-card-hero-slot-group ac-card-hero-slot-group--landmarks';
    landmarkGroup.innerHTML = `<span class="ac-card-hero-slot-label">PERM</span><span class="ac-card-hero-slots">${'<i class="ac-card-hero-rect"></i>'.repeat(permanentCount)}</span>`;

    stats.appendChild(reserveGroup);
    stats.appendChild(landmarkGroup);
    face.appendChild(stats);
  }

  // 7. Main effects + Echo box
  const { main, echo } = cardEffects(card, locale);
  if (main.length > 0) {
    const mainLen = printedLength(main);
    const px = effectFontPx(mainLen);
    const effectsEl = doc.createElement('div');
    effectsEl.className = 'ac-card-effects';
    effectsEl.style.left = `${layout.effectsX}%`;
    effectsEl.style.top = `${layout.effectsY}%`;
    effectsEl.style.bottom = layout.hasEchoBox ? '21.5%' : '5.5%';
    effectsEl.style.color = layout.effectsColor;
    effectsEl.style.fontSize = `${((px / CARD_WIDTH) * 100).toFixed(3)}cqw`;

    let spacerHtml = '';
    if (!layout.hasEchoBox) {
      // Clear the bottom-right QR box (around 79% card height) when there is no echo box
      const qrTopPct = 79.0;
      const topGapCqw = Math.max(0, qrTopPct - layout.effectsY) * (CARD_HEIGHT / CARD_WIDTH);
      spacerHtml = `<span class="ac-card-qr-spacer-top" style="height:${topGapCqw.toFixed(2)}cqw"></span><span class="ac-card-qr-spacer"></span>`;
    }
    effectsEl.innerHTML = spacerHtml + linesHtml(main);
    face.appendChild(effectsEl);
  }

  if (layout.hasEchoBox && echo.length > 0) {
    const echoPx = supportFontPx(printedLength(echo));
    const echoEl = doc.createElement('div');
    echoEl.className = 'ac-card-echo';
    echoEl.style.fontSize = `${((echoPx / CARD_WIDTH) * 100).toFixed(3)}cqw`;
    echoEl.innerHTML = `<div class="ac-card-echo-inner">${linesHtml(echo)}</div>`;
    face.appendChild(echoEl);
  }

  // 8. QR code
  const qrPayload = buildQrPayload(card.reference ?? '', rarity, options.qrNonce ?? false);
  const qrEl = doc.createElement('div');
  qrEl.className = 'ac-card-qr';
  qrEl.innerHTML = buildQrSvgMarkup(qrPayload);
  face.appendChild(qrEl);

  // 9. Footer (set logo, collector number, artist, credit)
  const foot = doc.createElement('div');
  foot.className = 'ac-card-foot';

  const footLeft = doc.createElement('div');
  footLeft.className = 'ac-card-foot-left';
  const logoResolved = resolveSetLogoChain(card, options, assetsBase);
  if (logoResolved.revokeUrl) revokeUrls.push(logoResolved.revokeUrl);
  const logoImg = doc.createElement('img');
  logoImg.className = 'ac-card-set-logo' + (logoResolved.isCustom ? ' is-custom' : '');
  logoImg.alt = card.set?.reference ?? setOfReference(card.reference ?? '');
  logoImg.crossOrigin = 'anonymous';
  trackImg(logoImg, logoResolved.sources);
  footLeft.appendChild(logoImg);

  const collector = doc.createElement('span');
  collector.className = 'ac-card-collector';
  collector.textContent = collectorNumberOf(card);
  footLeft.appendChild(collector);

  const footRight = doc.createElement('div');
  footRight.className = 'ac-card-foot-right';
  const artist = artistNameOf(card);
  if (artist) {
    const artistSpan = doc.createElement('span');
    artistSpan.className = 'ac-card-artist';
    artistSpan.innerHTML = `<span class="ac-card-pen" aria-hidden="true">${PEN_GLYPH}</span>${esc(artist)}`;
    footRight.appendChild(artistSpan);
  }
  const credit = doc.createElement('span');
  credit.className = 'ac-card-credit';
  credit.textContent = options.footerCredit ?? 'Altered Fan Content';
  footRight.appendChild(credit);

  foot.appendChild(footLeft);
  foot.appendChild(footRight);
  face.appendChild(foot);

  const ready = Promise.allSettled(pendingLoads).then(() => {
    face.dataset['ready'] = 'true';
    options.onReady?.();
  });

  return {
    element: face,
    ready,
    updateBgTransform: applyBgTransform,
    cleanup: () => {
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
