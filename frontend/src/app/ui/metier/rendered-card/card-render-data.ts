import type { CardRenderData } from '@ac/card-renderer';
import { isUniqueReference } from '../card-art-urls';
import { localizedText, type Card, type Localized } from '../card-models';
import { echoText } from '../card-text';

export interface ToCardRenderDataOptions {
  fallbackLocale?: string;
  flavorText?: string | null;
  /** Forces Unique rarity/layout and hides unhydrated deck-line stats/effects. */
  forceUnique?: boolean;
}

/** Whether a non-unique card has enough structured data to render live via `@ac/card-renderer`. */
export function canLiveRenderCard(card: Card | null | undefined): boolean {
  if (!card || isUniqueReference(card.reference)) return false;
  const rawName = typeof card.name === 'string' ? card.name.trim() : '';
  const hasRealName = rawName !== '' && rawName.toUpperCase() !== card.reference.trim().toUpperCase();
  const hasLocalizedName = Boolean(
    card.name && typeof card.name === 'object' && Object.values(card.name).some((v) => typeof v === 'string' && v.trim() !== ''),
  );
  return Boolean(
    card.cardType?.reference ||
      hasRealName ||
      hasLocalizedName ||
      card.mainEffect != null ||
      card.mainCost != null,
  );
}

/** Projects an app `Card` (unique or non-unique) into `@ac/card-renderer`'s `CardRenderData` shape, localized to `locale`. */
export function toCardRenderData(
  card: Card,
  locale: string,
  opts?: ToCardRenderDataOptions,
): CardRenderData {
  const isUnique = Boolean(opts?.forceUnique);
  const pick = (value: Localized | string | null | undefined): string =>
    localizedText(value ?? undefined, locale, opts?.fallbackLocale);

  const hasStats = !isUnique || (
    card.mainCost != null ||
    card.recallCost != null ||
    card.forestPower != null ||
    card.mountainPower != null ||
    card.oceanPower != null ||
    card.displayPowers != null
  );

  const name = pick(card.name) || card.reference;
  const mainEffect = hasStats ? (pick(card.mainEffect) || null) : null;
  const rawEcho = hasStats ? echoText(card.echoEffect, locale) : '';
  const rarity = isUnique ? { reference: 'UNIQUE' } : (card.rarity ?? null);

  return {
    reference: card.reference,
    name,
    faction: card.faction ?? null,
    cardType: card.cardType
      ? { ...card.cardType, name: pick(card.cardType.name) || card.cardType.reference }
      : isUnique
        ? { reference: 'CHARACTER' }
        : null,
    cardSubTypes: (card.cardSubTypes ?? []).map((st) => ({
      ...st,
      name: pick(st.name) || st.reference || '',
    })),
    rarity,
    cardRarity: rarity,
    mainCost: hasStats ? (card.mainCost ?? null) : null,
    recallCost: hasStats ? (card.recallCost ?? null) : null,
    displayCosts: hasStats ? (card.displayCosts ?? null) : null,
    forestPower: hasStats ? (card.forestPower ?? null) : null,
    mountainPower: hasStats ? (card.mountainPower ?? null) : null,
    oceanPower: hasStats ? (card.oceanPower ?? null) : null,
    displayPowers: hasStats ? (card.displayPowers ?? null) : null,
    reserve: card.reserve ?? null,
    permanent: card.permanent ?? null,
    mainEffect,
    echoEffect: rawEcho || null,
    flavorText: hasStats ? (opts?.flavorText ?? null) : null,
    collectorNumberFormatedId: card.collectorNumberFormatedId ?? null,
    artists: card.artists ?? null,
    set: card.set ?? null,
    imagePath: card.imagePath ?? null,
    hasCommunityImages: card.hasCommunityImages,
    imageVersion: card.imageVersion,
  };
}
