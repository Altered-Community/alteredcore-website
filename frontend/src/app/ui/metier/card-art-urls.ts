import { assetUrl } from '../../core/asset-url';
import { runtimeConfig } from '../../core/bootstrap/site-bootstrap.service';
import { cardLocale } from '../../core/i18n/locale.service';
import { printParts, type Locale } from './card-models';

function cdnBase(): string {
  return runtimeConfig().services.cdn.replace(/\/$/, '');
}

function communityCdnBase(): string {
  const raw = runtimeConfig().services.communityCdn || runtimeConfig().services.cdn;
  return raw.replace(/\/$/, '');
}

export interface CardImageOptions {
  hasCommunityImages?: boolean;
  imageVersion?: number;
}

export function isFanReference(ref: string): boolean {
  return ref.trim().toUpperCase().startsWith('FAN_');
}

/** Local fallback from `features/cards/assets/img`. */
export function cardBackUrl(): string {
  return assetUrl('assets/img/cardback.webp');
}

export function setOfReference(ref: string): string {
  return printParts(ref)?.set ?? ref.split('_')[1] ?? '';
}

export function factionOfReference(ref: string): string {
  return printParts(ref)?.faction ?? ref.split('_')[3] ?? '';
}

export function rarityOfReference(ref: string): string {
  return printParts(ref)?.rarity ?? ref.split('_')[5] ?? '';
}

export function isOutOfFactionReference(ref: string): boolean {
  return rarityOfReference(ref).toUpperCase() === 'R2';
}

const UNIQUE_REF = /^((?:ALT|FAN)_([A-Z0-9]+)_[A-Z]+_[A-Z]{2}_\d+)_U(?:_\d+)?$/;

export function isUniqueReference(ref: string): boolean {
  return UNIQUE_REF.test(ref);
}

/** Printed card a unique belongs to: ALT_EOLE_B_OR_109_U_374 → ALT_EOLE_B_OR_109. */
export function uniqueCardId(ref: string): string | null {
  return UNIQUE_REF.exec(ref)?.[1] ?? null;
}

function safeSegment(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..') return null;
  return encodeURIComponent(trimmed);
}

/** CDN card image, preferring `{COMMUNITY_CDN}/community/cards/{lang}/{SET}/{REFERENCE}.webp` (with `?v={N}` when `imageVersion > 0`) when community renders exist or for `FAN_` cards. */
export function cardImageUrl(ref: string, locale: Locale = cardLocale(), opts?: CardImageOptions): string {
  const segLocale = safeSegment(locale);
  const segSet = safeSegment(setOfReference(ref));
  const segRef = safeSegment(ref);
  if (!segLocale || !segSet || !segRef) return cardBackUrl();
  if (opts?.hasCommunityImages || isFanReference(ref)) {
    const ver = opts?.imageVersion && opts.imageVersion > 0 ? `?v=${Math.floor(opts.imageVersion)}` : '';
    return `${communityCdnBase()}/community/cards/${segLocale}/${segSet}/${segRef}.webp${ver}`;
  }
  return `${cdnBase()}/cards/${segLocale}/${segSet}/${segRef}.webp`;
}

/**
 * Unique illustration, shared by every unique of a printed card (not the common art).
 * Each unique only differs by its stats and effects, so there is no per-unique image: the CDN has
 * no `cards/{lang}/…/…_U_374.webp` and the API `imagePath` (Equinox S3) answers 403.
 * Same order as Altered-Card-Renderer: community illustration (when present / FAN_), the frameless art
 * cut for the frame (`T1`…`T4`), the CORE copy for Kickstarter cards (some are missing), then `cards/assets/`.
 */
export function uniqueArtSources(ref: string, frame = 'T1', opts?: CardImageOptions): string[] {
  const id = uniqueCardId(ref);
  const back = cardBackUrl();
  if (!id) return [back];
  const set = setOfReference(ref);
  const segSet = safeSegment(set);
  const segId = safeSegment(id);
  const segFrame = safeSegment(frame);
  if (!segSet || !segId || !segFrame) return [back];
  const cdn = cdnBase();
  const out: string[] = [];
  if (opts?.hasCommunityImages || isFanReference(ref)) {
    const ver = opts?.imageVersion && opts.imageVersion > 0 ? `?v=${Math.floor(opts.imageVersion)}` : '';
    out.push(`${communityCdnBase()}/community/cards/assets/${segSet}/${segId}_U.webp${ver}`);
  }
  if (!isFanReference(ref)) {
    out.push(`${cdn}/illustrations/${segSet}/${segId}_U_FRAMELESS_${segFrame}.webp`);
    if (set === 'COREKS') {
      const coreId = safeSegment(id.replace('_COREKS_', '_CORE_'));
      if (coreId) out.push(`${cdn}/illustrations/CORE/${coreId}_U_FRAMELESS_${segFrame}.webp`);
    }
    out.push(`${cdn}/cards/assets/${segSet}/${segId}_U.webp`);
  }
  out.push(back);
  return out;
}

/**
 * Hero illustration without the card frame, for small portraits: the frameless cut
 * (`illustrations/`, every hero), then `cards/assets/` (the art with the Altered logo), then the card.
 */
export function heroArtSources(ref: string, locale: Locale = cardLocale()): string[] {
  const back = cardBackUrl();
  const segSet = safeSegment(setOfReference(ref));
  const segRef = safeSegment(ref);
  if (!segSet || !segRef) return [back];
  const cdn = cdnBase();
  return [
    `${cdn}/illustrations/${segSet}/${segRef}_FRAMELESS_T1.webp`,
    `${cdn}/cards/assets/${segSet}/${segRef}.webp`,
    cardImageUrl(ref, locale),
    back,
  ];
}

/**
 * Canonical cropped Hero Portrait Reference URL (`cards/hero/{CANONICAL}_1.webp`).
 * Matches PHP `CardRef::heroPortraitRef()` (serialized 7-part `DUSTERCB` maps onto the regular
 * `DUSTER` alt-art `_A_` print per `GLOSSARY.md` / commit `dbe8732`; other promo/suffix prints
 * strip `TOP|CB|OP` before mapping `BISE -> CORE` and `A|P -> B`).
 */
export function heroPortraitUrl(heroRef: string): string {
  const trimmed = heroRef.trim().toUpperCase();
  if (!trimmed || trimmed === '.' || trimmed === '..') return '';
  const raw = trimmed.split('_');
  if (raw.length < 6 || (raw[0] !== 'ALT' && raw[0] !== 'FAN') || raw.slice(0, 6).some((part) => !part)) return '';
  if (raw.length > 6 && raw[1] === 'DUSTERCB') {
    const seg = safeSegment(`ALT_DUSTER_A_${raw[3]}_${raw[4]}_${raw[5]}`);
    return seg ? `${cdnBase()}/cards/hero/${seg}_1.webp` : '';
  }
  const p = raw.slice(0, 6);
  p[1] = p[1].replace(/(?:TOP|CB|OP)$/, '');
  if (p[1] === 'BISE') p[1] = 'CORE';
  if (p[2] === 'A' || p[2] === 'P') p[2] = 'B';
  const seg = safeSegment(p.join('_'));
  return seg ? `${cdnBase()}/cards/hero/${seg}_1.webp` : '';
}

/** Ordered sources for an <img>: the card image (community first when flagged, unique illustration for uniques), then official fallback and card back. */
export function cardImageSources(ref: string, locale: Locale = cardLocale(), opts?: CardImageOptions): string[] {
  if (isUniqueReference(ref)) return uniqueArtSources(ref, 'T1', opts);
  const primary = cardImageUrl(ref, locale, opts);
  const out = [primary];
  if (opts?.hasCommunityImages && !isFanReference(ref)) {
    const official = cardImageUrl(ref, locale);
    if (official !== primary) out.push(official);
  }
  out.push(cardBackUrl());
  return out;
}

/** Full artwork sources (`cards/assets/` first, falling back to standard card image sources). */
export function cardArtworkSources(ref: string, locale: Locale = cardLocale(), opts?: CardImageOptions): string[] {
  const segSet = safeSegment(setOfReference(ref));
  const segAsset = safeSegment(isUniqueReference(ref) ? ref.replace(/_\d+$/, '') : ref);
  if (!segSet || !segAsset) return cardImageSources(ref, locale, opts);
  const out: string[] = [];
  if (opts?.hasCommunityImages || isFanReference(ref)) {
    const ver = opts?.imageVersion && opts.imageVersion > 0 ? `?v=${Math.floor(opts.imageVersion)}` : '';
    out.push(`${communityCdnBase()}/community/cards/assets/${segSet}/${segAsset}.webp${ver}`);
  }
  if (!isFanReference(ref)) {
    out.push(`${cdnBase()}/cards/assets/${segSet}/${segAsset}.webp`);
  }
  return [...out, ...cardImageSources(ref, locale, opts)];
}

/** Set art behind an extension tile (`features/cards/assets/set/small_bg`, 192 × 108 WebP), as on the site's search. */
export function setBackgroundUrl(setRef: string): string {
  const seg = safeSegment(setRef);
  return seg ? assetUrl(`assets/set-bg/${seg}.webp`) : '';
}

export function setImageUrl(setRef: string): string {
  const seg = safeSegment(setRef);
  return seg ? assetUrl(`assets/set-logos/${seg}.svg`) : '';
}
