import { DEFAULT_BG_TRANSFORM, type BgTransform, type CardRenderData } from './types';

export const DEFAULT_ART_CONFIG: Readonly<BgTransform> = DEFAULT_BG_TRANSFORM;

export interface ApiRefEntry {
  reference: string;
  name?: Record<string, string>;
}

export interface ApiSetEntry {
  reference: string;
  name?: Record<string, string>;
  hasLogo?: boolean;
  logoVersion?: number;
  logoExtension?: string | null;
}

export interface ApiPrintSummary {
  reference: string;
  cardFamilyId?: number;
  setReference: string;
  factionReference: string;
  rarityReference: string;
  productReference?: string;
  reprintOf?: string | null;
  collectorNumberFormatted?: string | null;
  mainCost?: number | null;
  recallCost?: number | null;
  forestPower?: number | null;
  mountainPower?: number | null;
  oceanPower?: number | null;
  reserve?: number | null;
  permanent?: number | null;
  hasCommunityImages?: boolean;
  imageVersion?: number;
  artConfig?: Partial<BgTransform> | null;
}

export interface ApiCardDetail {
  family?: {
    id?: number;
    cardTypeReference?: string;
    name?: Record<string, string>;
    flavorText?: Record<string, string>;
    subTypes?: string[];
  };
  print?: ApiPrintSummary;
  artist?: { nickName?: string | null } | null;
  mainEffect?: Record<string, string>;
  echoEffect?: Record<string, string>;
  /** Ability lines; `gold`: the line per locale with its hand-set gold zones marked `#…#`. */
  effects?: { gold?: Record<string, string> | null }[];
}

export interface ApiReferentials {
  cardTypes?: ApiRefEntry[];
  cardSubTypes?: ApiRefEntry[];
}

/**
 * Selects the canonical common print baseline for rare-card stat/effect divergence highlighting.
 * Prefers the same-set booster non-reprint common, then any same-set common, then any booster common.
 */
export function pickCanonicalCommon<T extends ApiPrintSummary>(
  prints: readonly T[] | undefined | null,
  targetPrint: Pick<ApiPrintSummary, 'setReference'> | undefined | null,
): T | null {
  const commons = (prints ?? []).filter((p) => {
    const r = p?.rarityReference?.trim().toUpperCase();
    return r === 'C' || r === 'COMMON';
  });
  if (commons.length === 0) return null;
  const targetSet = targetPrint?.setReference ?? '';
  if (targetSet) {
    const sameSet =
      commons.find((c) => c.setReference === targetSet && c.productReference === 'B' && !c.reprintOf) ??
      commons.find((c) => c.setReference === targetSet);
    if (sameSet) return sameSet;
  }
  return commons.find((c) => c.productReference === 'B' && !c.reprintOf) ?? commons[0] ?? null;
}

/** Gathers the hand-set gold zones of a card's ability lines into `CardRenderData.goldText`; null when there are none. */
export function goldTextOf(
  lines: readonly { gold?: Record<string, string> | null }[] | undefined | null,
): Record<string, string> | null {
  const byLocale: Record<string, string[]> = {};
  for (const line of lines ?? []) {
    for (const [locale, text] of Object.entries(line.gold ?? {})) {
      if (text.trim()) (byLocale[locale] ??= []).push(text);
    }
  }
  const entries = Object.entries(byLocale).map(([locale, texts]) => [locale, texts.join('\n')]);
  return entries.length > 0 ? Object.fromEntries(entries) : null;
}

/**
 * Converts a CardApi `/api/cards/{ref}` detail response into `CardRenderData` for the shared renderer.
 */
export function toCardRenderDataFromApi(
  card: ApiCardDetail | undefined | null,
  refs: ApiReferentials | undefined | null,
  setObj: ApiSetEntry | undefined | null,
  artConfig?: Partial<BgTransform> | null,
): CardRenderData {
  const family = card?.family ?? {};
  const print = card?.print;
  const cardTypeEntry = (refs?.cardTypes ?? []).find((t) => t.reference === family.cardTypeReference);
  const subTypeMap = new Map((refs?.cardSubTypes ?? []).map((s) => [s.reference, s]));
  const artistName = card?.artist?.nickName ?? '';

  return {
    reference: print?.reference ?? '',
    name: family.name ?? {},
    faction: { code: print?.factionReference ?? '' },
    cardType: {
      reference: family.cardTypeReference ?? '',
      ...(cardTypeEntry?.name ? { name: cardTypeEntry.name } : {}),
    },
    cardSubTypes: (family.subTypes ?? []).map((s) => {
      const sub = subTypeMap.get(s);
      return sub?.name ? { reference: s, name: sub.name } : { reference: s };
    }),
    cardRarity: { reference: print?.rarityReference ?? 'C' },
    mainCost: print?.mainCost ?? null,
    recallCost: print?.recallCost ?? null,
    forestPower: print?.forestPower ?? null,
    mountainPower: print?.mountainPower ?? null,
    oceanPower: print?.oceanPower ?? null,
    reserve: print?.reserve ?? null,
    permanent: print?.permanent ?? null,
    mainEffect: card?.mainEffect ?? {},
    echoEffect: card?.echoEffect ?? {},
    goldText: goldTextOf(card?.effects),
    flavorText: family.flavorText ?? {},
    collectorNumberFormatted: print?.collectorNumberFormatted ?? null,
    artists: artistName ? [{ name: artistName }] : [],
    hasCommunityImages: print?.hasCommunityImages,
    imageVersion: print?.imageVersion,
    artConfig: artConfig ?? print?.artConfig ?? null,
    set: setObj
      ? {
          reference: setObj.reference,
          name: setObj.name,
          hasLogo: setObj.hasLogo,
          logoVersion: setObj.logoVersion,
          logoExtension: setObj.logoExtension ?? undefined,
        }
      : { reference: print?.setReference ?? '' },
  };
}
