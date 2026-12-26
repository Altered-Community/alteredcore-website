import type { CardLocale, CardRenderData, CdnResolveOptions, FrameVariant } from './types';

export type { CardLocale, CardRenderData, CdnResolveOptions, FrameVariant };

export const DEFAULT_CDN_URL = 'https://cdn.alteredcore.org';

const SUPPORTED_LOCALES: readonly CardLocale[] = ['en', 'fr', 'es', 'de', 'it'];

const ADOBE_RGB_CDN_SETS = new Set(['CORE', 'COREKS', 'ALIZE', 'BISE', 'CYCLONE', 'EOLE']);
const PRE_EXALTED_CDN_SETS = new Set(['CORE', 'COREKS', 'ALIZE', 'BISE', 'CYCLONE']);
const ADOBE_RGB_CDN_ART_RE = /(?:^|\/)(?:illustrations|cards\/assets)\/([A-Z0-9]+)\/[^/?#]+\.webp(?:[?#]|$)/i;

export function isAdobeRgbCdnSet(set: string | null | undefined): boolean {
  return Boolean(set && ADOBE_RGB_CDN_SETS.has(set.trim().toUpperCase()));
}

/**
 * Early Equinox CDN `.webp` illustrations (`CORE` through `EOLE`) had their `Adobe RGB (1998)` ICC
 * profile stripped without converting pixel values to `sRGB`, washing out reds and greens.
 * `DUSTER`, `FUGUE`, `community/` uploads, custom blobs, and JPEGs are already `sRGB`.
 */
export function needsAdobeRgbToSrgbCorrection(url: string | null | undefined): boolean {
  if (!url) return false;
  if (/^data:|^blob:/i.test(url)) return false;
  if (/\/community\//i.test(url)) return false;
  const match = ADOBE_RGB_CDN_ART_RE.exec(url);
  if (!match) return false;
  return ADOBE_RGB_CDN_SETS.has(match[1].toUpperCase());
}

const FULL_LOCALE_KEY: Record<CardLocale, string> = {
  en: 'en_US',
  fr: 'fr_FR',
  es: 'es_ES',
  de: 'de_DE',
  it: 'it_IT',
};

export function normalizeLocale(locale?: string | null): CardLocale {
  const short = (locale ?? 'en').trim().toLowerCase().slice(0, 2);
  return (SUPPORTED_LOCALES as readonly string[]).includes(short) ? (short as CardLocale) : 'en';
}

export function resolveLocalizedText(
  value: Record<string, string | undefined> | string | null | undefined,
  locale: string = 'en',
): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  const short = normalizeLocale(locale);
  const full = FULL_LOCALE_KEY[short];
  return (
    value[short] ||
    value[full] ||
    value['en'] ||
    value['en_US'] ||
    Object.values(value).find((v) => typeof v === 'string' && v.length > 0) ||
    ''
  );
}

export interface ParsedCardReference {
  prefix: 'ALT' | 'FAN' | string;
  set: string;
  product: string;
  faction: string;
  number: string;
  rarity: string;
  serial: string | null;
}

const CARD_REF_RE = /^([A-Z]+)_([A-Z0-9]+)_([A-Z]+)_([A-Z]{2})_(\d+)_([A-Z]\d*)(?:_(\d+))?$/i;
const UNIQUE_REF_RE = /^((?:ALT|FAN)_([A-Z0-9]+)_[A-Z]+_[A-Z]{2}_\d+)_U(?:_\d+)?$/i;
const UNIQUE_INSTANCE_REF_RE = /^(?:ALT|FAN)_[A-Z0-9]+_[A-Z]+_[A-Z]{2}_\d+_U_\d+$/i;

export function isCardReference(ref: string): boolean {
  return /^(?:ALT|FAN)_[A-Z0-9]+_[A-Z]+_[A-Z]{2}_\d+_[A-Z]\d*(?:_\d+)?$/i.test(ref.trim());
}

export function parseCardReference(ref: string): ParsedCardReference | null {
  const m = CARD_REF_RE.exec(ref.trim().toUpperCase());
  if (!m) return null;
  return {
    prefix: m[1],
    set: m[2],
    product: m[3],
    faction: m[4],
    number: m[5].padStart(2, '0'),
    rarity: m[6],
    serial: m[7] ?? null,
  };
}

export function setOfReference(ref: string): string {
  return ref.trim().split('_')[1] ?? '';
}

export function factionOfReference(ref: string): string {
  return ref.trim().split('_')[3] ?? '';
}

export function isFanReference(ref: string): boolean {
  return ref.trim().toUpperCase().startsWith('FAN_');
}

/**
 * Loose Unique check used by art helpers: a `_U` rarity segment with an optional serial
 * (`ALT_CORE_B_AX_04_U` and `ALT_CORE_B_AX_04_U_1234` both match).
 */
export function isUniqueReference(ref: string): boolean {
  return UNIQUE_REF_RE.test(ref.trim());
}

/**
 * Strict Unique *instance* check: requires the serial (`_U_\d+$`). A bare `_U` (asset/printed id
 * without serial) is not a Unique instance and is never resolvable as one by CardApi / SearchApi.
 */
export function isUniqueInstanceReference(ref: string): boolean {
  return UNIQUE_INSTANCE_REF_RE.test(ref.trim());
}

/** Printed card id a Unique belongs to: `ALT_EOLE_B_OR_109_U_374` -> `ALT_EOLE_B_OR_109`. */
export function uniqueCardId(ref: string): string | null {
  return UNIQUE_REF_RE.exec(ref.trim())?.[1] ?? null;
}

/** Strip trailing serial from a Unique reference (`_U_1234` -> `_U`). */
export function assetRefOf(ref: string): string {
  return ref.trim().replace(/_U_\d+$/i, '_U');
}

/**
 * Canonical hero portrait reference (matching PHP `CardRef::heroPortraitRef()`).
 * - When `preserveVariant` is true (`FAN_` or `hasCommunityImages`), keeps the exact uppercased ref
 *   (including `_A_`/`_P_` and 7-segment `DUSTERCB` serials) to match CardApi's `CommunityMediaPaths.HeroPath(ref)`.
 * - Otherwise (official Equinox CDN), maps 7-segment serialized `DUSTERCB` to `{p0}_DUSTER_A_{p3}_{p4}_{p5}`,
 *   and for standard 6-segment refs strips `TOP|CB|OP`, maps `BISE -> CORE`, and maps `A|P -> B`.
 */
export function heroPortraitRef(ref: string, preserveVariant = false): string {
  const trimmed = ref.trim().toUpperCase();
  if (!trimmed || trimmed.length > 80 || !/^[A-Z0-9_]+$/.test(trimmed)) return '';
  const raw = trimmed.split('_');
  if (raw.length < 6 || (raw[0] !== 'ALT' && raw[0] !== 'FAN') || raw.slice(0, 6).some((part) => !part)) {
    return '';
  }
  if (preserveVariant) {
    return trimmed;
  }
  if (raw.length > 6 && raw[1] === 'DUSTERCB') {
    return `${raw[0]}_DUSTER_A_${raw[3]}_${raw[4]}_${raw[5]}`;
  }
  const p = raw.slice(0, 6);
  p[1] = p[1].replace(/(?:TOP|CB|OP)$/, '');
  if (!p[1]) return '';
  if (p[1] === 'BISE') p[1] = 'CORE';
  if (p[2] === 'A' || p[2] === 'P') p[2] = 'B';
  return p.join('_');
}

export function rarityFromReference(ref: string): 'COMMON' | 'RARE' | 'UNIQUE' | 'EXALTED' {
  const m = /_([CRUE])\d*(?:_\d+)?$/i.exec(ref.trim());
  switch (m?.[1]?.toUpperCase()) {
    case 'R':
      return 'RARE';
    case 'U':
      return 'UNIQUE';
    case 'E':
      return 'EXALTED';
    default:
      return 'COMMON';
  }
}

function appendVersion(url: string, version?: number): string {
  const v = typeof version === 'number' && Number.isFinite(version) && version > 0 ? Math.floor(version) : 0;
  return v > 0 ? `${url}?v=${v}` : url;
}

function cleanBase(url?: string): string {
  return (url?.trim() || DEFAULT_CDN_URL).replace(/\/+$/, '');
}

function cleanCommunityBase(opts: CdnResolveOptions = {}): string {
  return (opts.communityCdnUrl?.trim() || opts.cdnUrl?.trim() || DEFAULT_CDN_URL).replace(/\/+$/, '');
}

export function safeSegment(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..' || trimmed.includes('..') || /[\\/]/.test(trimmed)) {
    return null;
  }
  return encodeURIComponent(trimmed);
}

/**
 * Full rendered card image URL (`cards/{lang}/{SET}/{REF}.webp`), routing `FAN_` references and
 * prints with `hasCommunityImages` to `{communityBase}/community/` (with `?v={N}` when `imageVersion > 0`).
 */
export function cardImageUrl(ref: string, opts: CdnResolveOptions = {}): string {
  const cleanRef = ref.trim().toUpperCase();
  const segLocale = safeSegment(normalizeLocale(opts.locale));
  const segSet = safeSegment(setOfReference(cleanRef));
  const segRef = safeSegment(cleanRef);
  if (!segLocale || !segSet || !segRef) return '';
  if (isFanReference(cleanRef) || opts.hasCommunityImages) {
    const base = cleanCommunityBase(opts);
    return appendVersion(`${base}/community/cards/${segLocale}/${segSet}/${segRef}.webp`, opts.imageVersion);
  }
  const base = cleanBase(opts.cdnUrl);
  return `${base}/cards/${segLocale}/${segSet}/${segRef}.webp`;
}

/** Cropped card artwork URL (`cards/assets/{SET}/{ASSET_REF}.webp`), routing `FAN_` and `hasCommunityImages` to `community/`. */
export function cardAssetUrl(ref: string, opts: CdnResolveOptions = {}): string {
  const cleanRef = ref.trim().toUpperCase();
  const segSet = safeSegment(setOfReference(cleanRef));
  const segAsset = safeSegment(assetRefOf(cleanRef));
  if (!segSet || !segAsset) return '';
  if (isFanReference(cleanRef) || opts.hasCommunityImages) {
    const base = cleanCommunityBase(opts);
    return appendVersion(`${base}/community/cards/assets/${segSet}/${segAsset}.webp`, opts.imageVersion);
  }
  const base = cleanBase(opts.cdnUrl);
  return `${base}/cards/assets/${segSet}/${segAsset}.webp`;
}

/**
 * Hero portrait crop URL (`cards/hero/{REF}_1.webp`).
 * - `FAN_` or `hasCommunityImages`: keeps the exact uppercased ref (including `_A_`/`_P_` and 7-segment `DUSTERCB`)
 *   under `{communityBase}/community/cards/hero/{REF}_1.webp[?v={N}]`.
 * - Official Equinox (`!isFan && !hasCommunityImages`): normalizes 7-segment `DUSTERCB -> DUSTER_A` and `TOP|CB|OP` +
 *   `BISE -> CORE` + `A|P -> B` under `{cdnBase}/cards/hero/{NORMALIZED}_1.webp` (matching PHP `CardRef::heroPortraitRef()`).
 */
export function heroPortraitUrl(ref: string, opts: CdnResolveOptions = {}): string {
  const isCommunity = isFanReference(ref) || Boolean(opts.hasCommunityImages);
  const heroRef = heroPortraitRef(ref, isCommunity);
  if (!heroRef) return '';
  if (isCommunity) {
    const base = cleanCommunityBase(opts);
    return appendVersion(`${base}/community/cards/hero/${heroRef}_1.webp`, opts.imageVersion);
  }
  const base = cleanBase(opts.cdnUrl);
  return `${base}/cards/hero/${heroRef}_1.webp`;
}

/**
 * Ordered unique artwork URLs matching PHP `deckUniqueArtUrls()`:
 * - `FAN_` or `hasCommunityImages`: checks `{communityBase}/community/cards/assets/{SET}/{ID}_U.webp[?v={N}]` first.
 * - `FAN_` refs return ZERO official Equinox CDN fallback URLs.
 * - Official `ALT_` refs follow with frameless `{frame}` (preferring `CORE` before `COREKS` since KS frameless art
 *   lives under `illustrations/CORE/`), and `cards/assets/`.
 */
export function uniqueArtUrls(
  ref: string,
  frame: FrameVariant | string = 'T1',
  opts: CdnResolveOptions = {},
): string[] {
  const cleanRef = ref.trim();
  const rawId = uniqueCardId(cleanRef);
  if (!rawId) return [];
  const id = rawId.toUpperCase();
  const set = setOfReference(id).toUpperCase();
  const segSet = safeSegment(set);
  const segId = safeSegment(id);
  const segFrame = safeSegment(frame.trim().toUpperCase());
  if (!segSet || !segId || !segFrame) return [];
  const isFan = isFanReference(id);
  const out: string[] = [];
  if (isFan || opts.hasCommunityImages) {
    const communityBase = cleanCommunityBase(opts);
    out.push(appendVersion(`${communityBase}/community/cards/assets/${segSet}/${segId}_U.webp`, opts.imageVersion));
  }
  if (!isFan) {
    const cdnBase = cleanBase(opts.cdnUrl);
    if (set === 'COREKS') {
      const coreId = safeSegment(id.replace('_COREKS_', '_CORE_'));
      if (coreId) out.push(`${cdnBase}/illustrations/CORE/${coreId}_U_FRAMELESS_${segFrame}.webp`);
    }
    out.push(`${cdnBase}/illustrations/${segSet}/${segId}_U_FRAMELESS_${segFrame}.webp`);
    out.push(`${cdnBase}/cards/assets/${segSet}/${segId}_U.webp`);
  }
  return out;
}

/**
 * Ordered hero illustration URLs without card frame (for small portraits):
 * community asset first when `FAN_` or `hasCommunityImages`, official frameless + assets for non-`FAN_`,
 * then full rendered card image. Never emits official Equinox CDN URLs for `FAN_` heroes.
 */
export function heroArtUrls(ref: string, opts: CdnResolveOptions = {}): string[] {
  const cleanRef = ref.trim().toUpperCase();
  const segSet = safeSegment(setOfReference(cleanRef));
  const segRef = safeSegment(cleanRef);
  if (!segSet || !segRef) return [];
  const isFan = isFanReference(cleanRef);
  const out: string[] = [];
  if (isFan || opts.hasCommunityImages) {
    const asset = cardAssetUrl(cleanRef, opts);
    if (asset) out.push(asset);
  }
  if (!isFan) {
    const cdnBase = cleanBase(opts.cdnUrl);
    out.push(
      `${cdnBase}/illustrations/${segSet}/${segRef}_FRAMELESS_T1.webp`,
      `${cdnBase}/cards/assets/${segSet}/${segRef}.webp`,
    );
  }
  const cardImg = cardImageUrl(cleanRef, opts);
  if (cardImg) out.push(cardImg);
  return [...new Set(out)];
}

/**
 * Illustration sources (ordered fallback chain) for rendering a card face.
 * Handles `community/` priority, `FAN_` references (zero Equinox CDN fallbacks), `UNIQUE` frameless art,
 * and standard non-unique `cards/assets/{SET}/{REF}.webp` / frameless art / `imagePath`.
 */
export function cardIllustrationSources(
  card: CardRenderData,
  frameVariant: FrameVariant = 'T1',
  opts: CdnResolveOptions = {},
): string[] {
  const ref = (card.reference ?? '').trim();
  const set = (card.set?.reference || setOfReference(ref)).trim();
  const isFan = isFanReference(ref);
  const hasCommunity = isFan || (opts.hasCommunityImages ?? card.hasCommunityImages ?? false);
  const imageVersion = opts.imageVersion ?? card.imageVersion ?? 0;
  const communityBase = cleanCommunityBase(opts);
  const cdnBase = cleanBase(opts.cdnUrl);
  const out: string[] = [];

  if (hasCommunity && ref && set) {
    const commRef = assetRefOf(ref).toUpperCase();
    const segSet = safeSegment(set.toUpperCase());
    const segCommRef = safeSegment(commRef);
    if (segSet && segCommRef) {
      out.push(appendVersion(`${communityBase}/community/cards/assets/${segSet}/${segCommRef}.webp`, imageVersion));
    }
  }

  if (!isFan) {
    if (isUniqueReference(ref)) {
      const variants: FrameVariant[] = frameVariant === 'T1' ? ['T1'] : [frameVariant, 'T1'];
      for (const v of variants) {
        const urls = uniqueArtUrls(ref, v, {
          cdnUrl: opts.cdnUrl,
          communityCdnUrl: opts.communityCdnUrl,
          hasCommunityImages: false,
        });
        // Skip trailing cards/assets duplicate until after T1 frameless fallback
        for (const u of urls) {
          if (v !== variants[variants.length - 1] && u.includes('/cards/assets/')) continue;
          if (!out.includes(u)) out.push(u);
        }
      }
    } else if (ref && set) {
      // Non-unique frameless illustration (matches Altered-Card-Renderer backgroundUrl) + T1/T3 & cards/assets backup.
      // Pre-Exalted official sets (`CORE`..`CYCLONE`) never published `_E` artwork on the Equinox CDN; map `_E`
      // directly to `_C` so missing/phantom Exalted refs avoid guaranteed-404 CORS failures.
      const refUpper = ref.toUpperCase();
      const setUpper = set.toUpperCase();
      const parts = refUpper.split('_');
      const isPreExaltedE =
        parts.length >= 6 && parts[5].startsWith('E') && PRE_EXALTED_CDN_SETS.has(setUpper);
      const artRarity = isPreExaltedE ? 'C' : parts[5]?.charAt(0);
      const bgref = parts.length >= 6 && artRarity ? `${parts.slice(0, 5).join('_')}_${artRarity}` : refUpper;
      const assetRef = isPreExaltedE ? bgref : refUpper;
      const segSet = safeSegment(setUpper);
      const segRef = safeSegment(assetRef);
      const segBg = safeSegment(bgref);
      if (segSet && segRef && segBg) {
        if (setUpper === 'COREKS') {
          const coreBg = safeSegment(bgref.replace('_COREKS_', '_CORE_'));
          if (coreBg) out.push(`${cdnBase}/illustrations/CORE/${coreBg}_FRAMELESS_${frameVariant}.webp`);
        }
        out.push(`${cdnBase}/illustrations/${segSet}/${segBg}_FRAMELESS_${frameVariant}.webp`);
        // Heroes, tokens, and prints whose reminder mode expands their frame tier often only publish T1 frameless art
        if (frameVariant !== 'T1') {
          if (setUpper === 'COREKS') {
            const coreBg = safeSegment(bgref.replace('_COREKS_', '_CORE_'));
            if (coreBg) out.push(`${cdnBase}/illustrations/CORE/${coreBg}_FRAMELESS_T1.webp`);
          }
          out.push(`${cdnBase}/illustrations/${segSet}/${segBg}_FRAMELESS_T1.webp`);
        }
        out.push(`${cdnBase}/cards/assets/${segSet}/${segRef}.webp`);
      }
    }
  }

  // Fallback to API-supplied assets[] / imagePath if present
  if (Array.isArray(card.assets)) {
    for (const a of card.assets) {
      if (typeof a === 'string' && a.length > 0 && !out.includes(a)) out.push(a);
    }
  }
  const ip = resolveLocalizedText(card.imagePath, opts.locale);
  if (ip && !out.includes(ip)) out.push(ip);

  return [...new Set(out)];
}

/** Resolve community set logo URL if the set has a custom uploaded logo (`hasLogo: true`). */
export function communitySetLogoUrl(
  set: CardRenderData['set'] | undefined | null,
  opts: CdnResolveOptions = {},
): string | null {
  const ref = set?.reference?.trim().toUpperCase();
  const hasLogo = opts.setHasLogo ?? set?.hasLogo ?? false;
  if (!ref || !hasLogo) return null;
  const segRef = safeSegment(ref);
  if (!segRef) return null;
  const rawExt = (opts.setLogoExtension?.trim() || set?.logoExtension?.trim() || 'svg').replace(/^\./, '').toLowerCase();
  const ext = /^[a-z0-9]{1,8}$/.test(rawExt) ? rawExt : 'svg';
  const ver = opts.setLogoVersion ?? set?.logoVersion ?? 0;
  const base = cleanCommunityBase(opts);
  return appendVersion(`${base}/community/assets/logos/${segRef}.${ext}`, ver);
}
