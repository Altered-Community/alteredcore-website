import type { CardRenderData } from '@ac/card-renderer';
import { isUniqueReference } from '../card-art-urls';
import { localizedText, type Card, type Localized } from '../card-models';

export interface ToCardRenderDataOptions {
  fallbackLocale?: string;
  flavorText?: string | null;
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

/** Projects an app `Card` into `@ac/card-renderer`'s `CardRenderData` shape, localized to `locale`. */
export function toCardRenderData(
  card: Card,
  locale: string,
  opts?: ToCardRenderDataOptions,
): CardRenderData {
  const pick = (value: Localized | string | null | undefined): string =>
    localizedText(value ?? undefined, locale, opts?.fallbackLocale);

  const pickEcho = (value: Card['echoEffect']): string | null => {
    if (!value) return null;
    const list = Array.isArray(value) ? value : [value];
    const joined = list.map((item) => pick(item)).filter(Boolean).join('  ');
    return joined || null;
  };

  const name = pick(card.name) || card.reference;
  const mainEffect = pick(card.mainEffect) || null;
  const echoEffect = pickEcho(card.echoEffect);

  return {
    reference: card.reference,
    name,
    faction: card.faction ?? null,
    cardType: card.cardType
      ? { ...card.cardType, name: pick(card.cardType.name) || card.cardType.reference }
      : null,
    cardSubTypes: (card.cardSubTypes ?? []).map((st) => ({
      ...st,
      name: pick(st.name) || st.reference || '',
    })),
    rarity: card.rarity ?? null,
    cardRarity: card.rarity ?? null,
    mainCost: card.mainCost ?? null,
    recallCost: card.recallCost ?? null,
    displayCosts: card.displayCosts ?? null,
    forestPower: card.forestPower ?? null,
    mountainPower: card.mountainPower ?? null,
    oceanPower: card.oceanPower ?? null,
    displayPowers: card.displayPowers ?? null,
    reserve: card.reserve ?? null,
    permanent: card.permanent ?? null,
    mainEffect,
    echoEffect,
    flavorText: opts?.flavorText ?? null,
    collectorNumberFormatedId: card.collectorNumberFormatedId ?? null,
    artists: card.artists ?? null,
    set: card.set ?? null,
    imagePath: card.imagePath ?? null,
    hasCommunityImages: card.hasCommunityImages,
    imageVersion: card.imageVersion,
  };
}
