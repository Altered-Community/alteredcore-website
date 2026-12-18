import type { CardLocale, CardRenderData, CdnResolveOptions, FrameVariant } from './types';

export const DEFAULT_CDN_URL = 'https://cdn.alteredcore.org';

const SUPPORTED_LOCALES: readonly CardLocale[] = ['en', 'fr', 'es', 'de', 'it'];

const ADOBE_RGB_CDN_SETS = new Set(['CORE', 'COREKS', 'ALIZE', 'BISE', 'CYCLONE', 'EOLE']);
const ADOBE_RGB_CDN_ART_RE = /(?:^|\/)(?:illustrations|cards\/assets)\/([A-Z0-9]+)\/[^/?#]+\.webp(?:[?#]|$)/i;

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

export function isUniqueReference(ref: string): boolean {
  return UNIQUE_REF_RE.test(ref.trim());
}

/** Printed card id a Unique belongs to: `ALT_EOLE_B_OR_109_U_374` -> `ALT_EOLE_B_OR_109`. */
export function uniqueCardId(ref: string): string | null {
  return UNIQUE_REF_RE.exec(ref.trim())?.[1] ?? null;
}

/** Strip trailing serial from a Unique reference (`_U_1234` -> `_U`). */
export function assetRefOf(ref: string): string {
  return ref.trim().replace(/_U_\d+$/i, '_U');
}

/** Collector Booster DUSTERCB hero serials share DUSTER_A portrait crops. */
export function heroPortraitRef(ref: string): string {
  const p = ref.trim().split('_');
  if ((p[1] ?? '') === 'DUSTERCB' && p.length > 6) {
    return `${p[0]}_DUSTER_A_${p[3] ?? ''}_${p[4] ?? ''}_${p[5] ?? ''}`;
  }
  return ref.trim();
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

function versionedAssetPath(stem: string, ext: string, version?: number): string {
  const v = typeof version === 'number' && Number.isFinite(version) && version > 0 ? Math.floor(version) : 0;
  return v > 0 ? `${stem}_v${v}.${ext}` : `${stem}.${ext}`;
}

function appendVersion(url: string, version?: number): string {
  return version && version > 0 ? `${url}?v=${version}` : url;
}

function cleanBase(url?: string): string {
  return (url && url.trim() ? url : DEFAULT_CDN_URL).replace(/\/+$/, '');
}

/**
 * Full rendered card image URL (`cards/{lang}/{SET}/{REF}_v{N}.webp`), prioritizing `community/` when
 * `hasCommunityImages` is true.
 */
export function cardImageUrl(ref: string, opts: CdnResolveOptions = {}): string {
  const lang = normalizeLocale(opts.locale);
  const set = setOfReference(ref);
  if (opts.hasCommunityImages) {
    const base = cleanBase(opts.communityCdnUrl ?? opts.cdnUrl);
    return `${base}/${versionedAssetPath(`community/cards/${lang}/${set}/${ref}`, 'webp', opts.imageVersion)}`;
  }
  const base = cleanBase(opts.cdnUrl);
  return `${base}/cards/${lang}/${set}/${ref}.webp`;
}

/** Cropped card artwork URL (`cards/assets/{SET}/{ASSET_REF}_v{N}.webp`), with `community/` priority. */
export function cardAssetUrl(ref: string, opts: CdnResolveOptions = {}): string {
  const set = setOfReference(ref);
  const assetRef = assetRefOf(ref);
  if (opts.hasCommunityImages) {
    const base = cleanBase(opts.communityCdnUrl ?? opts.cdnUrl);
    return `${base}/${versionedAssetPath(`community/cards/assets/${set}/${assetRef}`, 'webp', opts.imageVersion)}`;
  }
  const base = cleanBase(opts.cdnUrl);
  return `${base}/cards/assets/${set}/${assetRef}.webp`;
}

/** Hero portrait crop URL (`cards/hero/{REF}_1_v{N}.webp`), with `community/` priority. */
export function heroPortraitUrl(ref: string, opts: CdnResolveOptions = {}): string {
  const heroRef = heroPortraitRef(ref);
  if (opts.hasCommunityImages) {
    const base = cleanBase(opts.communityCdnUrl ?? opts.cdnUrl);
    return `${base}/${versionedAssetPath(`community/cards/hero/${heroRef}_1`, 'webp', opts.imageVersion)}`;
  }
  const base = cleanBase(opts.cdnUrl);
  return `${base}/cards/hero/${heroRef}_1.webp`;
}

/**
 * Illustration sources (ordered fallback chain) for rendering a card face.
 * Handles `community/` priority, `FAN_` references, `UNIQUE` frameless art, and standard non-unique
 * `cards/assets/{SET}/{REF}.webp` / frameless art / `imagePath`.
 */
export function cardIllustrationSources(
  card: CardRenderData,
  frameVariant: FrameVariant = 'T1',
  opts: CdnResolveOptions = {},
): string[] {
  const ref = (card.reference ?? '').trim();
  const set = card.set?.reference || setOfReference(ref);
  const hasCommunity = opts.hasCommunityImages ?? card.hasCommunityImages ?? false;
  const imageVersion = opts.imageVersion ?? card.imageVersion ?? 0;
  const communityBase = cleanBase(opts.communityCdnUrl ?? opts.cdnUrl);
  const cdnBase = cleanBase(opts.cdnUrl);
  const out: string[] = [];

  if (hasCommunity && ref && set) {
    const commRef = assetRefOf(ref);
    out.push(
      `${communityBase}/${versionedAssetPath(`community/cards/assets/${set}/${commRef}`, 'webp', imageVersion)}`,
      `${communityBase}/${versionedAssetPath(`community/illustrations/${set}/${commRef}_FRAMELESS_${frameVariant}`, 'webp', imageVersion)}`,
    );
  }

  if (isUniqueReference(ref)) {
    const id = uniqueCardId(ref);
    if (id && set) {
      out.push(`${cdnBase}/illustrations/${set}/${id}_U_FRAMELESS_${frameVariant}.webp`);
      if (set === 'COREKS') {
        out.push(`${cdnBase}/illustrations/CORE/${id.replace('_COREKS_', '_CORE_')}_U_FRAMELESS_${frameVariant}.webp`);
      }
      if (frameVariant !== 'T1') {
        out.push(`${cdnBase}/illustrations/${set}/${id}_U_FRAMELESS_T1.webp`);
      }
      out.push(`${cdnBase}/cards/assets/${set}/${id}_U.webp`);
    }
  } else if (ref && set) {
    // Non-unique frameless illustration (matches Altered-Card-Renderer backgroundUrl) + T1/T3 & cards/assets backup
    const parts = ref.split('_');
    const bgref = parts.length >= 6 ? `${parts.slice(0, 5).join('_')}_${parts[5].charAt(0)}` : ref;
    if (!isFanReference(ref)) {
      out.push(`${cdnBase}/illustrations/${set}/${bgref}_FRAMELESS_${frameVariant}.webp`);
      if (set === 'COREKS') {
        const coreBgref = bgref.replace('_COREKS_', '_CORE_');
        out.push(`${cdnBase}/illustrations/CORE/${coreBgref}_FRAMELESS_${frameVariant}.webp`);
      }
      // Heroes, tokens, and prints whose reminder mode expands their frame tier often only publish T1 frameless art
      if (frameVariant !== 'T1') {
        out.push(`${cdnBase}/illustrations/${set}/${bgref}_FRAMELESS_T1.webp`);
        if (set === 'COREKS') {
          const coreBgref = bgref.replace('_COREKS_', '_CORE_');
          out.push(`${cdnBase}/illustrations/CORE/${coreBgref}_FRAMELESS_T1.webp`);
        }
      }
      out.push(`${cdnBase}/cards/assets/${set}/${ref}.webp`);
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
  const ref = set?.reference;
  const hasLogo = opts.setHasLogo ?? set?.hasLogo ?? false;
  if (!ref || !hasLogo) return null;
  const ext = (opts.setLogoExtension ?? set?.logoExtension ?? 'svg').replace(/^\./, '').toLowerCase();
  const ver = opts.setLogoVersion ?? set?.logoVersion ?? 0;
  const base = cleanBase(opts.communityCdnUrl ?? opts.cdnUrl);
  return appendVersion(`${base}/community/assets/logos/${ref}.${ext}`, ver);
}
