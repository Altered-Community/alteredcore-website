import { factionOfReference, rarityFromReference, resolveLocalizedText } from './cdn';
import { echoText, rawEffectLength } from './text';
import type {
  BiomeVariant,
  CardRenderData,
  FactionCode,
  FrameCategory,
  FrameTypeId,
  FrameVariant,
} from './types';

export const CARD_WIDTH = 744;
export const CARD_HEIGHT = 1039;

export const VALID_FACTIONS: readonly FactionCode[] = ['AX', 'BR', 'LY', 'MU', 'OR', 'YZ', 'NE'];

const FACTION_NAME_TO_CODE: Record<string, FactionCode> = {
  axiom: 'AX',
  ax: 'AX',
  bravos: 'BR',
  br: 'BR',
  lyra: 'LY',
  ly: 'LY',
  muna: 'MU',
  mu: 'MU',
  ordis: 'OR',
  or: 'OR',
  yzmir: 'YZ',
  yz: 'YZ',
  'no faction': 'NE',
  neutral: 'NE',
  neutre: 'NE',
  ne: 'NE',
};

export const OFFICIAL_SET_LOGOS = new Set([
  'ALIZE',
  'BISE',
  'CORE',
  'COREKS',
  'CYCLONE',
  'DUSTER',
  'EOLE',
  'FUGUE',
]);

export function resolveFactionCode(card: CardRenderData): FactionCode {
  const code = card.faction?.code?.trim().toUpperCase();
  if (code && (VALID_FACTIONS as readonly string[]).includes(code)) {
    return code as FactionCode;
  }
  const name = card.faction?.name?.trim().toLowerCase();
  if (name && FACTION_NAME_TO_CODE[name]) {
    return FACTION_NAME_TO_CODE[name];
  }
  const fromRef = factionOfReference(card.reference ?? '').toUpperCase();
  if ((VALID_FACTIONS as readonly string[]).includes(fromRef)) {
    return fromRef as FactionCode;
  }
  return 'AX';
}

export function resolveRarityRef(card: CardRenderData): 'COMMON' | 'RARE' | 'EXALTED' | 'UNIQUE' {
  const raw = (
    card.cardRarity?.reference ??
    card.rarity?.reference ??
    rarityFromReference(card.reference ?? '')
  )
    .trim()
    .toUpperCase();
  if (raw === 'RARE' || raw === 'R' || raw === 'R1' || raw === 'R2') return 'RARE';
  if (raw === 'EXALTED' || raw === 'E') return 'EXALTED';
  if (raw === 'UNIQUE' || raw === 'U') return 'UNIQUE';
  return 'COMMON';
}

function cardTypeRef(card: CardRenderData): string {
  return (card.cardType?.reference ?? '').trim().toUpperCase();
}

function hasSubtype(card: CardRenderData, ref: string): boolean {
  const target = ref.toUpperCase();
  return (card.cardSubTypes ?? []).some((s) => (s.reference ?? '').trim().toUpperCase() === target);
}

export function isExpeditionPermanent(card: CardRenderData): boolean {
  const type = cardTypeRef(card);
  return type === 'EXPEDITION_PERMANENT' || ((type === 'PERMANENT' || type === 'LANDMARK_PERMANENT') && hasSubtype(card, 'EXPEDITION'));
}

export function isLandmarkPermanent(card: CardRenderData): boolean {
  const type = cardTypeRef(card);
  return !isExpeditionPermanent(card) && (type === 'PERMANENT' || type === 'LANDMARK_PERMANENT');
}

/** Auto-selects the frameType from rarity, card type, echo presence, and main effect length. */
export function selectFrameType(card: CardRenderData, locale = 'en'): FrameTypeId {
  const explicit = card.forge?.frameType;
  if (explicit && explicit in FRAME_LAYOUTS) {
    return explicit as FrameTypeId;
  }

  const type = cardTypeRef(card);
  const faction = resolveFactionCode(card);
  const rarity = resolveRarityRef(card);
  const eff1 = rawEffectLength(resolveLocalizedText(card.mainEffect, locale));
  const hasEcho = echoText(card.echoEffect, locale).trim().length > 0;
  const tier: 1 | 2 | 3 | 4 = hasEcho ? (eff1 >= 200 ? 2 : 1) : eff1 >= 200 ? 4 : 3;

  if (type === 'HERO') return 'hero_c_1';

  if (type === 'TOKEN_LANDMARK_PERMANENT') {
    return faction === 'NE' ? 'tok_ne_perm' : 'tok_perm';
  }
  if (type === 'TOKEN' || type === 'TOKEN_MANA') {
    const longTok = eff1 >= 100 || type === 'TOKEN_MANA';
    if (faction === 'NE') return longTok ? 'tok_ne_2' : 'tok_ne_1';
    return longTok ? 'tok_c_2' : 'tok_c_1';
  }

  if (rarity === 'UNIQUE') {
    return `char_u_${tier}` as FrameTypeId;
  }

  if (rarity === 'EXALTED') {
    if (isLandmarkPermanent(card)) {
      if (faction === 'AX' || faction === 'OR') return `perm_e_${tier}` as FrameTypeId;
      return `perm_r_${tier}` as FrameTypeId;
    }
    if (isExpeditionPermanent(card)) return `expperm_r_${tier}` as FrameTypeId;
    if (type === 'SPELL') return `spell_r_${tier}` as FrameTypeId;
    return `char_e_${tier}` as FrameTypeId;
  }

  const rCode = rarity === 'RARE' ? 'r' : 'c';
  if (isExpeditionPermanent(card)) return `expperm_${rCode}_${tier}` as FrameTypeId;
  if (isLandmarkPermanent(card)) return `perm_${rCode}_${tier}` as FrameTypeId;
  if (type === 'SPELL') return `spell_${rCode}_${tier}` as FrameTypeId;
  return `char_${rCode}_${tier}` as FrameTypeId;
}

/** Extract `T1`–`T4` suffix used for frameless illustration paths. */
export function frameVariantOf(frameType: FrameTypeId): FrameVariant {
  if (frameType.endsWith('_2')) return 'T2';
  if (frameType.endsWith('_3')) return 'T3';
  if (frameType.endsWith('_4')) return 'T4';
  return 'T1';
}

export interface FrameLayoutSpec {
  category: FrameCategory;
  blackBleed: boolean;
  cardNameY: number;
  cardTypeY: number;
  showCosts: boolean;
  showBiomes: boolean;
  showHeroStats: boolean;
  effectsX: number;
  effectsY: number;
  effectsColor: string;
  hasEchoBox: boolean;
}

export const FRAME_LAYOUTS: Record<FrameTypeId, FrameLayoutSpec> = {
  // Character Common
  char_c_1: { category: 'character', blackBleed: true, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: true, showHeroStats: false, effectsX: 8, effectsY: 65, effectsColor: '#000000', hasEchoBox: true },
  char_c_2: { category: 'character', blackBleed: true, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: true, showHeroStats: false, effectsX: 8, effectsY: 57, effectsColor: '#000000', hasEchoBox: true },
  char_c_3: { category: 'character', blackBleed: true, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: true, showHeroStats: false, effectsX: 8, effectsY: 72.5, effectsColor: '#000000', hasEchoBox: false },
  char_c_4: { category: 'character', blackBleed: true, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: true, showHeroStats: false, effectsX: 8, effectsY: 64.5, effectsColor: '#000000', hasEchoBox: false },

  // Character Rare
  char_r_1: { category: 'character', blackBleed: false, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: true, showHeroStats: false, effectsX: 8, effectsY: 65, effectsColor: '#000000', hasEchoBox: true },
  char_r_2: { category: 'character', blackBleed: false, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: true, showHeroStats: false, effectsX: 8, effectsY: 57, effectsColor: '#000000', hasEchoBox: true },
  char_r_3: { category: 'character', blackBleed: false, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: true, showHeroStats: false, effectsX: 8, effectsY: 72.5, effectsColor: '#000000', hasEchoBox: false },
  char_r_4: { category: 'character', blackBleed: false, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: true, showHeroStats: false, effectsX: 8, effectsY: 64.5, effectsColor: '#000000', hasEchoBox: false },

  // Character Unique
  char_u_1: { category: 'character', blackBleed: false, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: true, showHeroStats: false, effectsX: 8, effectsY: 65.5, effectsColor: '#FFFFFF', hasEchoBox: true },
  char_u_2: { category: 'character', blackBleed: false, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: true, showHeroStats: false, effectsX: 8, effectsY: 58, effectsColor: '#FFFFFF', hasEchoBox: true },
  char_u_3: { category: 'character', blackBleed: false, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: true, showHeroStats: false, effectsX: 8, effectsY: 73, effectsColor: '#FFFFFF', hasEchoBox: false },
  char_u_4: { category: 'character', blackBleed: false, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: true, showHeroStats: false, effectsX: 8, effectsY: 65, effectsColor: '#FFFFFF', hasEchoBox: false },

  // Character Exalted
  char_e_1: { category: 'character', blackBleed: false, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: true, showHeroStats: false, effectsX: 7, effectsY: 64.5, effectsColor: '#FFFFFF', hasEchoBox: true },
  char_e_2: { category: 'character', blackBleed: false, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: true, showHeroStats: false, effectsX: 7, effectsY: 57, effectsColor: '#FFFFFF', hasEchoBox: true },
  char_e_3: { category: 'character', blackBleed: false, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: true, showHeroStats: false, effectsX: 7, effectsY: 72.5, effectsColor: '#FFFFFF', hasEchoBox: false },
  char_e_4: { category: 'character', blackBleed: false, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: true, showHeroStats: false, effectsX: 7, effectsY: 64.5, effectsColor: '#FFFFFF', hasEchoBox: false },

  // Permanent Common
  perm_c_1: { category: 'landpermanent', blackBleed: true, cardNameY: 51.75, cardTypeY: 55.5, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 71.75, effectsColor: '#000000', hasEchoBox: true },
  perm_c_2: { category: 'landpermanent', blackBleed: true, cardNameY: 44.5, cardTypeY: 48.25, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 65, effectsColor: '#000000', hasEchoBox: true },
  perm_c_3: { category: 'landpermanent', blackBleed: true, cardNameY: 58.75, cardTypeY: 62.75, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 80.25, effectsColor: '#000000', hasEchoBox: false },
  perm_c_4: { category: 'landpermanent', blackBleed: true, cardNameY: 52, cardTypeY: 56, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 71.75, effectsColor: '#000000', hasEchoBox: false },

  // Permanent Rare
  perm_r_1: { category: 'landpermanent', blackBleed: false, cardNameY: 51.75, cardTypeY: 56, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 71.75, effectsColor: '#000000', hasEchoBox: true },
  perm_r_2: { category: 'landpermanent', blackBleed: false, cardNameY: 44.5, cardTypeY: 48.5, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 65, effectsColor: '#000000', hasEchoBox: true },
  perm_r_3: { category: 'landpermanent', blackBleed: false, cardNameY: 58.75, cardTypeY: 62.75, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 80.25, effectsColor: '#000000', hasEchoBox: false },
  perm_r_4: { category: 'landpermanent', blackBleed: false, cardNameY: 52, cardTypeY: 56, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 71.75, effectsColor: '#000000', hasEchoBox: false },

  // Permanent Exalted (AX/OR)
  perm_e_1: { category: 'landpermanent', blackBleed: false, cardNameY: 51.75, cardTypeY: 56, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 71.75, effectsColor: '#FFFFFF', hasEchoBox: false },
  perm_e_2: { category: 'landpermanent', blackBleed: false, cardNameY: 51.75, cardTypeY: 56, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 71.75, effectsColor: '#FFFFFF', hasEchoBox: false },
  perm_e_3: { category: 'landpermanent', blackBleed: false, cardNameY: 51.75, cardTypeY: 56, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 71.75, effectsColor: '#FFFFFF', hasEchoBox: false },
  perm_e_4: { category: 'landpermanent', blackBleed: false, cardNameY: 51.75, cardTypeY: 56, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 71.75, effectsColor: '#FFFFFF', hasEchoBox: false },

  // Expedition Permanent Common
  expperm_c_1: { category: 'exppermanent', blackBleed: true, cardNameY: 52, cardTypeY: 56, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 71.75, effectsColor: '#000000', hasEchoBox: true },
  expperm_c_2: { category: 'exppermanent', blackBleed: true, cardNameY: 45, cardTypeY: 48.5, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 65, effectsColor: '#000000', hasEchoBox: true },
  expperm_c_3: { category: 'exppermanent', blackBleed: true, cardNameY: 59, cardTypeY: 63, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 80.5, effectsColor: '#000000', hasEchoBox: false },
  expperm_c_4: { category: 'exppermanent', blackBleed: true, cardNameY: 52.5, cardTypeY: 56.25, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 72, effectsColor: '#000000', hasEchoBox: false },

  // Expedition Permanent Rare
  expperm_r_1: { category: 'exppermanent', blackBleed: false, cardNameY: 52, cardTypeY: 56, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 71.75, effectsColor: '#000000', hasEchoBox: true },
  expperm_r_2: { category: 'exppermanent', blackBleed: false, cardNameY: 44.75, cardTypeY: 48.75, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 65, effectsColor: '#000000', hasEchoBox: true },
  expperm_r_3: { category: 'exppermanent', blackBleed: false, cardNameY: 59, cardTypeY: 63, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 80.5, effectsColor: '#000000', hasEchoBox: false },
  expperm_r_4: { category: 'exppermanent', blackBleed: false, cardNameY: 52.25, cardTypeY: 56.25, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 72, effectsColor: '#000000', hasEchoBox: false },

  // Spell Common
  spell_c_1: { category: 'spell', blackBleed: true, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 65, effectsColor: '#000000', hasEchoBox: true },
  spell_c_2: { category: 'spell', blackBleed: true, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 56.5, effectsColor: '#000000', hasEchoBox: true },
  spell_c_3: { category: 'spell', blackBleed: true, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 72.25, effectsColor: '#000000', hasEchoBox: false },
  spell_c_4: { category: 'spell', blackBleed: true, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 64, effectsColor: '#000000', hasEchoBox: false },

  // Spell Rare
  spell_r_1: { category: 'spell', blackBleed: false, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 65, effectsColor: '#000000', hasEchoBox: true },
  spell_r_2: { category: 'spell', blackBleed: false, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 56.5, effectsColor: '#000000', hasEchoBox: true },
  spell_r_3: { category: 'spell', blackBleed: false, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 72.25, effectsColor: '#000000', hasEchoBox: false },
  spell_r_4: { category: 'spell', blackBleed: false, cardNameY: 8.25, cardTypeY: 12.25, showCosts: true, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 64, effectsColor: '#000000', hasEchoBox: false },

  // Hero
  hero_c_1: { category: 'hero', blackBleed: false, cardNameY: 9, cardTypeY: 13.75, showCosts: false, showBiomes: false, showHeroStats: true, effectsX: 8, effectsY: 71.5, effectsColor: '#000000', hasEchoBox: false },

  // Tokens
  tok_c_1: { category: 'token', blackBleed: true, cardNameY: 8.25, cardTypeY: 12.25, showCosts: false, showBiomes: true, showHeroStats: false, effectsX: 8, effectsY: 83, effectsColor: '#000000', hasEchoBox: false },
  tok_c_2: { category: 'token', blackBleed: true, cardNameY: 8.25, cardTypeY: 12.25, showCosts: false, showBiomes: true, showHeroStats: false, effectsX: 8, effectsY: 73, effectsColor: '#000000', hasEchoBox: false },
  tok_recall_1: { category: 'token', blackBleed: true, cardNameY: 8.25, cardTypeY: 12.25, showCosts: false, showBiomes: true, showHeroStats: false, effectsX: 8, effectsY: 83, effectsColor: '#000000', hasEchoBox: false },
  tok_recall_2: { category: 'token', blackBleed: true, cardNameY: 8.25, cardTypeY: 12.25, showCosts: false, showBiomes: true, showHeroStats: false, effectsX: 8, effectsY: 73, effectsColor: '#000000', hasEchoBox: false },
  tok_perm: { category: 'token', blackBleed: true, cardNameY: 51.75, cardTypeY: 55.5, showCosts: false, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 83, effectsColor: '#000000', hasEchoBox: false },
  tok_ne_1: { category: 'token', blackBleed: true, cardNameY: 8.25, cardTypeY: 12.25, showCosts: false, showBiomes: true, showHeroStats: false, effectsX: 8, effectsY: 83, effectsColor: '#000000', hasEchoBox: false },
  tok_ne_2: { category: 'token', blackBleed: true, cardNameY: 8.25, cardTypeY: 12.25, showCosts: false, showBiomes: true, showHeroStats: false, effectsX: 8, effectsY: 73, effectsColor: '#000000', hasEchoBox: false },
  tok_ne_perm: { category: 'token', blackBleed: true, cardNameY: 51.75, cardTypeY: 55.5, showCosts: false, showBiomes: false, showHeroStats: false, effectsX: 8, effectsY: 83, effectsColor: '#000000', hasEchoBox: false },
};

/** Resolve relative frame PNG path under `assetsBaseUrl`. */
export function frameAssetPath(faction: FactionCode, frameType: FrameTypeId): string {
  if (faction === 'NE') {
    if (frameType === 'tok_ne_perm' || frameType === 'tok_perm') {
      return 'frames/OFFICIAL/NE/ALT_NE_FRAME_TOKEN-PERMANENT.png';
    }
    if (frameType === 'tok_ne_2' || frameType === 'tok_c_2') {
      return 'frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_T3.png';
    }
    if (frameType.startsWith('tok_')) {
      return 'frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_T0.png';
    }
    // Neutral non-tokens fall back to Axiom frame if ever needed
    faction = 'AX';
  }

  const f = faction;
  const t = frameType.slice(-1); // '1' | '2' | '3' | '4'

  if (frameType.startsWith('char_c_')) return `frames/OFFICIAL/${f}/ALT_${f}_C_FRAME_CHARACTER_T${t}.png`;
  if (frameType.startsWith('char_r_')) return `frames/OFFICIAL/${f}/ALT_${f}_R_FRAME_CHARACTER_T${t}.png`;
  if (frameType.startsWith('char_u_')) return `frames/OFFICIAL/${f}/ALT_${f}_U_FRAME_CHARACTER_T${t}.png`;
  if (frameType.startsWith('char_e_')) return `frames/OFFICIAL/${f}/ALT_${f}_E_FRAME_EXALTED_CHARACTER_T${t}.png`;

  if (frameType.startsWith('perm_c_')) return `frames/OFFICIAL/${f}/ALT_${f}_C_FRAME_PERMANENT_T${t}.png`;
  if (frameType.startsWith('perm_r_')) return `frames/OFFICIAL/${f}/ALT_${f}_R_FRAME_PERMANENT_T${t}.png`;
  if (frameType.startsWith('perm_e_')) {
    if (f === 'AX' || f === 'OR') return `frames/OFFICIAL/${f}/ALT_${f}_E_FRAME_EXALTED_PERMANENT_T${t}.png`;
    return `frames/OFFICIAL/${f}/ALT_${f}_R_FRAME_PERMANENT_T${t}.png`;
  }

  if (frameType === 'expperm_c_1') return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_C_T1.png`;
  if (frameType === 'expperm_c_2') return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_C_T2.png`;
  if (frameType === 'expperm_c_3') return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_R_T1.png`;
  if (frameType === 'expperm_c_4') return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_R_T2.png`;
  if (frameType === 'expperm_r_1') return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_R_F${f}_T1.png`;
  if (frameType === 'expperm_r_2') return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_R_F${f}_T2.png`;
  if (frameType === 'expperm_r_3') return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_E_T1.png`;
  if (frameType === 'expperm_r_4') return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_E_T2.png`;

  if (frameType.startsWith('spell_c_')) return `frames/OFFICIAL/${f}/ALT_${f}_C_FRAME_SPELL_T${t}.png`;
  if (frameType.startsWith('spell_r_')) return `frames/OFFICIAL/${f}/ALT_${f}_R_FRAME_SPELL_T${t}.png`;

  if (frameType === 'hero_c_1') return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_HERO.png`;
  if (frameType === 'tok_c_1' || frameType === 'tok_ne_1') return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_TOKEN_T0.png`;
  if (frameType === 'tok_c_2' || frameType === 'tok_ne_2') return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_TOKEN_T3.png`;
  if (frameType === 'tok_recall_1') return `frames/OFFICIAL/${f}/ALT_${f}_C_FRAME_TOKEN_RECALL_T0.png`;
  if (frameType === 'tok_recall_2') return `frames/OFFICIAL/${f}/ALT_${f}_C_FRAME_TOKEN_RECALL_T3.png`;
  if (frameType === 'tok_perm' || frameType === 'tok_ne_perm') return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_TOKEN-PERMANENT.png`;

  return `frames/OFFICIAL/${f}/ALT_${f}_C_FRAME_CHARACTER_T1.png`;
}

export function biomeVariants(values: number[]): BiomeVariant[] {
  const nonZero = values.filter((v) => v > 0);
  const max = Math.max(...values);
  const min = nonZero.length ? Math.min(...nonZero) : null;
  const allNonZero = values.every((v) => v > 0);
  return values.map((v) => {
    if (v === 0) return 'zero';
    if (v === max && values.filter((x) => x === max).length === 1 && nonZero.length >= 2) return 'best';
    if (v === min && nonZero.filter((x) => x === min).length === 1 && allNonZero) return 'small';
    return 'normal';
  });
}

export const BADGE_VARIANT_FILE: Record<BiomeVariant, 'ZERO' | 'SMALL' | 'MID' | 'BIG'> = {
  zero: 'ZERO',
  small: 'SMALL',
  normal: 'MID',
  best: 'BIG',
};

export const BIOME_SPECS = [
  { key: 'forest', file: 'FOREST', row: 'f', label: 'Forest' },
  { key: 'mountain', file: 'MOUNTAIN', row: 'm', label: 'Mountain' },
  { key: 'ocean', file: 'OCEAN', row: 'o', label: 'Ocean' },
] as const;

export function collectorNumberOf(card: CardRenderData): string {
  const explicit = card.collectorNumberFormatedId ?? card.collectorNumberFormatted;
  if (explicit) return explicit;
  const ref = card.reference ?? '';
  const parts = ref.split('_');
  const collector = parts.length >= 6 ? parts.slice(3).join('-') : ref;
  const code = card.set?.code ?? '';
  return code ? `${code}-${collector}` : collector;
}

export function typeLineOf(card: CardRenderData, locale = 'en'): string {
  const type = resolveLocalizedText(card.cardType?.name, locale);
  const subs = (card.cardSubTypes ?? [])
    .map((s) => resolveLocalizedText(s.name, locale))
    .filter(Boolean)
    .join(', ');
  return subs ? `${type} - ${subs}` : type;
}

export function artistNameOf(card: CardRenderData): string {
  if (card.artists?.[0]?.name) return card.artists[0].name;
  if (card.artists?.[0]?.nickName) return card.artists[0].nickName;
  if (typeof card.artist === 'string') return card.artist;
  if (card.artist && typeof card.artist === 'object') return card.artist.name ?? card.artist.nickName ?? '';
  return '';
}
