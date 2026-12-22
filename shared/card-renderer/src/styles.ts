import {
  ADOBE_RGB_TO_SRGB_MATRIX,
  CARD_FONT_MANIFEST,
  cleanBase,
  DEFAULT_ASSETS_BASE,
  sanitizeCssUrl,
  SVG_NS,
} from './internal-utils';

const STYLE_ELEMENT_ID = 'ac-card-renderer-styles';
const FONT_STYLE_PREFIX = 'ac-card-renderer-fonts:';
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

export function buildFontFaceCss(assetsBaseUrl?: string): string {
  const base = sanitizeCssUrl(assetsBaseUrl, DEFAULT_ASSETS_BASE);
  return CARD_FONT_MANIFEST.map((font) => {
    const srcs = [`url('${base}/fonts/${font.woff2}') format('${font.format}')`];
    if (font.ttf) {
      srcs.push(`url('${base}/fonts/${font.ttf}') format('truetype')`);
    }
    return `@font-face {
  font-family: '${font.family}';
  src: ${srcs.join(',\n       ')};
  font-weight: ${font.weight};
  font-style: ${font.style};
  font-display: swap;
}`;
  }).join('\n');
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

.ac-card-effects .ac-card-line,
.ac-card-echo .ac-card-line {
  display: block;
  margin: 0 0 0.22em;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}

.ac-card-echo .ac-card-line {
  margin-bottom: 0.18em;
}

.ac-card-effects .ac-card-line.is-bullet,
.ac-card-echo .ac-card-line.is-bullet {
  padding-left: 0.72em;
  text-indent: -0.72em;
}

.ac-card-effects .ac-card-line:last-child,
.ac-card-echo .ac-card-line:last-child {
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

.ac-card-effects .b,
.ac-card-echo .b {
  font-weight: 800;
}

.ac-card-effects .i,
.ac-card-echo .i {
  font-style: italic;
}

.ac-card-effects .u,
.ac-card-echo .u {
  text-decoration: underline;
  text-underline-offset: 0.1em;
}

.ac-card-effects .rem,
.ac-card-echo .rem {
  font-size: 0.87em;
  color: #544d46;
}

.ac-card-effects.is-dark-box .rem,
.ac-card-echo .rem {
  color: rgba(255, 255, 255, 0.72);
}

.ac-card-effects .gold,
.ac-card-echo .gold {
  color: #8c6314;
}

.ac-card-effects.is-dark-box .gold,
.ac-card-echo .gold {
  color: #f9cf5e;
}

.ac-card-effects .glyph,
.ac-card-echo .glyph {
  display: inline-block;
  vertical-align: -0.09em;
  margin: 0 0.04em 0 0.01em;
  font-family: 'alteredicons', sans-serif;
  font-style: normal;
  font-weight: 400;
  line-height: 1;
}

.ac-card-effects .num,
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

.ac-card-effects .num.rem,
.ac-card-echo .num.rem {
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

  const base = sanitizeCssUrl(cleanBase(assetsBaseUrl, DEFAULT_ASSETS_BASE), DEFAULT_ASSETS_BASE);
  const existingFontStyle = doc.head.querySelector(`style[data-ac-fonts-base="${base}"]`);
  if (!existingFontStyle) {
    const fontCss = buildFontFaceCss(assetsBaseUrl);
    const fontStyle = doc.createElement('style');
    fontStyle.id = `${FONT_STYLE_PREFIX}${base}`;
    fontStyle.setAttribute('data-ac-fonts-base', base);
    fontStyle.textContent = fontCss;
    doc.head.appendChild(fontStyle);
  }
}

export async function ensureCardFontsLoaded(assetsBaseUrl?: string, targetDocument?: Document): Promise<void> {
  const doc = targetDocument ?? (typeof document !== 'undefined' ? document : undefined);
  injectCardRendererStyles(doc, assetsBaseUrl);
  if (!doc || !('fonts' in doc) || typeof doc.fonts?.load !== 'function') {
    return;
  }
  await Promise.allSettled(CARD_FONT_MANIFEST.map((f) => doc.fonts.load(f.loadSpec)));
}
