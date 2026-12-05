import { assetUrl } from '../../../core/asset-url';
import { runtimeConfig } from '../../../core/bootstrap/site-bootstrap.service';
import { cardLocale } from '../../../core/i18n/locale.service';
import { printParts } from './deck-prints';
import type { Locale } from './models';

function cdnBase(): string {
  return runtimeConfig().services.cdn.replace(/\/$/, '');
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

const UNIQUE_REF = /^(ALT_([A-Z0-9]+)_[A-Z]+_[A-Z]{2}_\d+)_U(?:_\d+)?$/;

export function isUniqueReference(ref: string): boolean {
  return UNIQUE_REF.test(ref);
}

/** Printed card a unique belongs to: ALT_EOLE_B_OR_109_U_374 → ALT_EOLE_B_OR_109. */
export function uniqueCardId(ref: string): string | null {
  return UNIQUE_REF.exec(ref)?.[1] ?? null;
}

/** CDN card image, `{CDN_URL}/cards/{lang}/{SET}/{REFERENCE}.webp` (docs/backend-api.md). */
export function cardImageUrl(ref: string, locale: Locale = cardLocale()): string {
  return `${cdnBase()}/cards/${locale}/${setOfReference(ref)}/${ref}.webp`;
}

/**
 * Unique illustration, shared by every unique of a printed card (not the common art).
 * Each unique only differs by its stats and effects, so there is no per-unique image: the CDN has
 * no `cards/{lang}/…/…_U_374.webp` and the API `imagePath` (Equinox S3) answers 403.
 * Same order as Altered-Card-Renderer: the frameless art cut for the frame (`T1`…`T4`), the CORE
 * copy for Kickstarter cards (some are missing), then `cards/assets/`, which covers every set.
 */
export function uniqueArtSources(ref: string, frame = 'T1'): string[] {
  const id = uniqueCardId(ref);
  const back = cardBackUrl();
  if (!id) return [back];
  const cdn = cdnBase();
  const set = setOfReference(ref);
  const out = [`${cdn}/illustrations/${set}/${id}_U_FRAMELESS_${frame}.webp`];
  if (set === 'COREKS') out.push(`${cdn}/illustrations/CORE/${id.replace('_COREKS_', '_CORE_')}_U_FRAMELESS_${frame}.webp`);
  out.push(`${cdn}/cards/assets/${set}/${id}_U.webp`, back);
  return out;
}

/**
 * Hero illustration without the card frame, for small portraits: the frameless cut
 * (`illustrations/`, every hero), then `cards/assets/` (the art with the Altered logo), then the card.
 */
export function heroArtSources(ref: string, locale: Locale = cardLocale()): string[] {
  const cdn = cdnBase();
  const set = setOfReference(ref);
  return [`${cdn}/illustrations/${set}/${ref}_FRAMELESS_T1.webp`, `${cdn}/cards/assets/${set}/${ref}.webp`, cardImageUrl(ref, locale), cardBackUrl()];
}

/** Canonical cropped Hero Portrait Reference URL (`cards/hero/{CANONICAL}_1.webp`). */
export function heroPortraitUrl(heroRef: string): string {
  if (!heroRef) return '';
  const p = heroRef.split('_');
  if (p[2] === 'A' || p[2] === 'P') p[2] = 'B';
  if (p[1] === 'BISE') p[1] = 'CORE';
  if (p[1]?.endsWith('TOP')) p[1] = p[1].slice(0, -3);
  return `${cdnBase()}/cards/hero/${encodeURIComponent(p.join('_'))}_1.webp`;
}

/** Ordered sources for an <img>: the card image (the unique illustration for uniques), then the card back. */
export function cardImageSources(ref: string, locale: Locale = cardLocale()): string[] {
  return isUniqueReference(ref) ? uniqueArtSources(ref) : [cardImageUrl(ref, locale), cardBackUrl()];
}

/** Full artwork sources (`cards/assets/` first, falling back to standard card image sources). */
export function cardArtworkSources(ref: string, locale: Locale = cardLocale()): string[] {
  const setCode = setOfReference(ref);
  const assetRef = isUniqueReference(ref) ? ref.replace(/_\d+$/, '') : ref;
  return [`${cdnBase()}/cards/assets/${setCode}/${assetRef}.webp`, ...cardImageSources(ref, locale)];
}

/**
 * Small monochrome set mark from alteredcore-website `assets/font/alteredicons`
 * (the `fa-kit` glyph stored on each set in `data/altered.json`). Not the set art
 * in `features/cards/assets/set/small_bg`.
 */
/** Set art behind an extension tile (`features/cards/assets/set/small_bg`, 192 × 108 WebP), as on the site's search. */
export function setBackgroundUrl(setRef: string): string {
  return assetUrl(`assets/set-bg/${setRef}.webp`);
}

export function setImageUrl(setRef: string): string {
  return assetUrl(`assets/set-logos/${setRef}.svg`);
}
