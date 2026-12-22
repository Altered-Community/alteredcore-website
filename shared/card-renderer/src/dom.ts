import {
  cardIllustrationSources,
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
  permanentReminderText,
  resolveFactionCode,
  resolveRarityRef,
  selectFrameType,
  THREE_LANDMARK_HERO_RE,
  typeLineOf,
} from './frames';
import { attachImgFallback, resolveBlobOrUrl, resolveSetLogoChain } from './img-loader';
import { cleanBase, DEFAULT_ASSETS_BASE, escapeHtml } from './internal-utils';
import {
  cardCqw,
  estimateFloatVpadCqw,
  estimateLinesHeightPct,
  footerFontPx,
  permanentReminderFontPx,
  QR_CLEAR_TOP_PCT,
  relayoutCardFace,
  titleFontPx,
  typeFontPx,
} from './layout-fit';
import { buildQrPayload, qrModules } from './qr';
import { highlightRareEffectDiff, resolveRareStatDiffs, stripRareDiffMarker } from './rare-diff';
import {
  ADOBE_RGB_FILTER_ID,
  buildFontFaceCss,
  CARD_RENDERER_STYLES,
  createAdobeRgbFilterSvg,
  ensureAdobeRgbFilter,
  ensureCardFontsLoaded,
  injectCardRendererStyles,
} from './styles';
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

export {
  ADOBE_RGB_FILTER_ID,
  buildFontFaceCss,
  CARD_RENDERER_STYLES,
  createAdobeRgbFilterSvg,
  ensureAdobeRgbFilter,
  ensureCardFontsLoaded,
  injectCardRendererStyles,
};

export function normalizeBgTransform(
  input?: Partial<BgTransform> | null,
): BgTransform {
  const zoom = Number.isFinite(input?.zoom) ? Math.min(300, Math.max(100, Number(input!.zoom))) : DEFAULT_BG_TRANSFORM.zoom;
  const x = Number.isFinite(input?.x) ? Math.min(100, Math.max(0, Number(input!.x))) : DEFAULT_BG_TRANSFORM.x;
  const y = Number.isFinite(input?.y) ? Math.min(100, Math.max(0, Number(input!.y))) : DEFAULT_BG_TRANSFORM.y;
  const flipX = Boolean(input?.flipX);
  return { zoom, x, y, flipX };
}

export function buildQrSvg(payload: string, opts?: { label?: string }): string {
  const { size, path } = qrModules(payload);
  const label = opts?.label ?? payload;
  return `<svg viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" aria-label="${escapeHtml(label)}"><rect width="${size}" height="${size}" fill="#ffffff"/><path d="${path}" fill="#000000"/></svg>`;
}

function resolveDisplayStat(
  displayValue: number | string | null | undefined,
  directValue: number | null | undefined,
): string {
  const stripped = stripRareDiffMarker(displayValue);
  if (stripped !== '') return stripped;
  if (directValue !== undefined && directValue !== null) return String(directValue);
  return '';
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
  const assetsBase = cleanBase(options.assetsBaseUrl, DEFAULT_ASSETS_BASE);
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

  // 2. Biome background badges (UNDER the frame overlay PNG)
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
  trackImg(frameImg, [`${assetsBase}/${frameAssetPath(faction, frameType)}`]);
  face.appendChild(frameImg);

  // 4. Costs (prefer displayCosts over numeric fields to match biomeValue and rare-diff.ts)
  const costLabels = COST_LABELS[locale] ?? COST_LABELS.en;
  const resolvedMainCost = resolveDisplayStat(card.displayCosts?.main, card.mainCost);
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
  const resolvedRecallCost = resolveDisplayStat(card.displayCosts?.recall, card.recallCost);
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
    reserveGroup.innerHTML = `<span class="ac-card-hero-slot-label">${escapeHtml(labels.reserve)}</span><span class="ac-card-hero-slots">${'<i class="ac-card-hero-rect"></i>'.repeat(reserveCount)}</span>`;

    const landmarkGroup = doc.createElement('span');
    landmarkGroup.className = 'ac-card-hero-slot-group ac-card-hero-slot-group--landmarks';
    landmarkGroup.innerHTML = `<span class="ac-card-hero-slot-label">${escapeHtml(labels.landmarks)}</span><span class="ac-card-hero-slots">${'<i class="ac-card-hero-rect"></i>'.repeat(permanentCount)}</span>`;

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

  const parsedMain = effectLines(rawMainText);
  const echo = effectLines(rawEchoText);
  // Defensive fallback: never silently discard echo text if an explicit frameType lacks an echo box.
  const main = !layout.hasEchoBox && echo.length > 0 ? [...parsedMain, ...echo] : parsedMain;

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
      ? `<span class="ac-card-flavor${flavorFitsInitial ? '' : ' is-hidden'}">${main.length > 0 ? '<span class="ac-card-flavor-rule" aria-hidden="true"></span>' : ''}<span class="ac-card-flavor-text">${escapeHtml(rawFlavor)}</span></span>`
      : '';

    if (isFlexEffects) {
      effectsEl.innerHTML = linesHtml(main) + flavorHtml;
    } else {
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
  qrEl.innerHTML = buildQrSvg(qrPayload);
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

  // 11. Set logo (toggle .is-custom strictly when the custom logo URL actually loaded)
  const skipBakedFugueLogo = layout.bakedFugueLogo && setRef === 'FUGUE' && !options.setLogoSource && !card.set?.hasLogo;
  if (!skipBakedFugueLogo) {
    const logoResolved = resolveSetLogoChain(card, options, assetsBase);
    if (logoResolved.revokeUrl) revokeUrls.push(logoResolved.revokeUrl);
    const logoImg = doc.createElement('img');
    logoImg.className = 'ac-card-set-logo';
    logoImg.alt = card.set?.reference ?? setOfReference(card.reference ?? '');
    logoImg.crossOrigin = 'anonymous';
    trackImg(logoImg, logoResolved.sources, (loadedSrc) => {
      logoImg.classList.toggle('is-custom', Boolean(logoResolved.customUrl && loadedSrc === logoResolved.customUrl));
    });
    face.appendChild(logoImg);
  }

  // 12. Single centered footer line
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
    artistSpan.innerHTML = `<span class="ac-card-pen" aria-hidden="true">${PEN_GLYPH}</span> ${escapeHtml(artist)}`;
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
  let lastFaceWidth = 0;

  const relayout = () => {
    if (disposed || layingOut) return;
    layingOut = true;
    try {
      relayoutCardFace({
        face,
        effectsEl,
        flavorEl,
        baseEffectPx,
        mainLineCount: main.length,
        isFlexEffects,
        echoEl,
        baseEchoPx,
      });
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
    resizeObserver = new ResizeObserver((entries) => {
      const nextWidth = entries[0]?.contentRect?.width ?? face.clientWidth;
      if (nextWidth === lastFaceWidth) return;
      lastFaceWidth = nextWidth;
      scheduleRelayout();
    });
    resizeObserver.observe(face);
  }

  const onFontsDone = () => scheduleRelayout();
  const fontSet = 'fonts' in doc ? doc.fonts : undefined;
  if (fontSet?.ready) {
    void fontSet.ready.then(() => scheduleRelayout());
  }
  if (typeof fontSet?.addEventListener === 'function') {
    fontSet.addEventListener('loadingdone', onFontsDone);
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
      if (typeof fontSet?.removeEventListener === 'function') {
        fontSet.removeEventListener('loadingdone', onFontsDone);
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
