import {
  cardAssetUrl as cdnCardAssetUrl,
  cardImageUrl as cdnCardImageUrl,
  factionOfReference as cdnFactionOfReference,
  heroArtUrls as cdnHeroArtUrls,
  heroPortraitUrl as cdnHeroPortraitUrl,
  isFanReference,
  isUniqueReference,
  setOfReference as cdnSetOfReference,
  uniqueArtUrls as cdnUniqueArtUrls,
  uniqueCardId,
  type CdnResolveOptions,
} from '@ac/card-renderer/cdn';
import { assetUrl } from '../../core/asset-url';
import { runtimeConfig } from '../../core/bootstrap/site-bootstrap.service';
import { cardLocale } from '../../core/i18n/locale.service';
import { printParts, type Locale } from './card-models';

export { isFanReference, isUniqueReference, uniqueCardId };

export interface CardImageOptions {
  hasCommunityImages?: boolean;
  imageVersion?: number;
}

function cdnOpts(locale?: Locale, opts?: CardImageOptions): CdnResolveOptions {
  const { cdn, communityCdn } = runtimeConfig().services;
  return {
    cdnUrl: cdn,
    communityCdnUrl: communityCdn || cdn,
    ...(locale ? { locale } : {}),
    ...(opts?.hasCommunityImages !== undefined ? { hasCommunityImages: opts.hasCommunityImages } : {}),
    ...(opts?.imageVersion !== undefined ? { imageVersion: opts.imageVersion } : {}),
  };
}

/** Local fallback from `features/cards/assets/img`. */
export function cardBackUrl(): string {
  return assetUrl('assets/img/cardback.webp');
}

export function setOfReference(ref: string): string {
  return printParts(ref)?.set ?? cdnSetOfReference(ref);
}

export function factionOfReference(ref: string): string {
  return printParts(ref)?.faction ?? cdnFactionOfReference(ref);
}

export function rarityOfReference(ref: string): string {
  return printParts(ref)?.rarity ?? ref.split('_')[5] ?? '';
}

export function isOutOfFactionReference(ref: string): boolean {
  return rarityOfReference(ref).toUpperCase() === 'R2';
}

function safeSegment(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..') return null;
  return encodeURIComponent(trimmed);
}

/** CDN card image, delegating to `@ac/card-renderer` (`community/` for `FAN_` or `hasCommunityImages`, else official CDN). */
export function cardImageUrl(ref: string, locale: Locale = cardLocale(), opts?: CardImageOptions): string {
  return cdnCardImageUrl(ref, cdnOpts(locale, opts)) || cardBackUrl();
}

/**
 * Unique illustration sources, delegating to `@ac/card-renderer`:
 * community asset first for `FAN_` / `hasCommunityImages`, official frameless + COREKS fallback + assets for non-`FAN_`, then card back.
 */
export function uniqueArtSources(ref: string, frame = 'T1', opts?: CardImageOptions): string[] {
  const urls = cdnUniqueArtUrls(ref, frame, cdnOpts(undefined, opts));
  return [...urls, cardBackUrl()];
}

/**
 * Hero illustration without the card frame, for small portraits (delegating to `@ac/card-renderer`):
 * community asset first for `FAN_` / `hasCommunityImages`, official frameless + assets for non-`FAN_`, then card image and card back.
 */
export function heroArtSources(ref: string, locale: Locale = cardLocale(), opts?: CardImageOptions): string[] {
  const urls = cdnHeroArtUrls(ref, cdnOpts(locale, opts));
  return [...urls, cardBackUrl()];
}

/**
 * Canonical cropped Hero Portrait Reference URL, delegating to `@ac/card-renderer/cdn`:
 * - `FAN_` or `hasCommunityImages`: keeps the exact uppercased ref (including `_A_`/`_P_` and 7-segment `DUSTERCB`) under `{communityCdn}/community/cards/hero/...`
 * - Official Equinox: normalizes 7-segment `DUSTERCB -> DUSTER_A` and `TOP|CB|OP`, `BISE -> CORE`, `A|P -> B` (matching PHP `CardRef::heroPortraitRef()`).
 */
export function heroPortraitUrl(heroRef: string, opts?: CardImageOptions): string {
  return cdnHeroPortraitUrl(heroRef, cdnOpts(undefined, opts));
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
  const primaryAsset = cdnCardAssetUrl(ref, cdnOpts(locale, opts));
  if (!primaryAsset) return cardImageSources(ref, locale, opts);
  const out = [primaryAsset];
  if (opts?.hasCommunityImages && !isFanReference(ref)) {
    const officialAsset = cdnCardAssetUrl(ref, cdnOpts(locale));
    if (officialAsset && officialAsset !== primaryAsset) out.push(officialAsset);
  }
  return [...new Set([...out, ...cardImageSources(ref, locale, opts)])];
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
