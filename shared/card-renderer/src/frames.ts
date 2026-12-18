import { factionOfReference, rarityFromReference, resolveLocalizedText } from './cdn';
import { echoText, effectLines, rawEffectLength, splitFeatCompletedEffect } from './text';
import type {
  BiomeVariant,
  CardLocale,
  CardRenderData,
  FactionCode,
  FrameCategory,
  FrameTypeId,
  FrameVariant,
} from './types';

export const CARD_WIDTH = 744;
export const CARD_HEIGHT = 1039;

export const VALID_FACTIONS: readonly FactionCode[] = ['AX', 'BR', 'LY', 'MU', 'OR', 'YZ', 'NE'];

/** Heroes printed with 3 Landmark slots instead of the standard 2. */
export const THREE_LANDMARK_HERO_RE = /_(?:OR_85|BR_105|AX_130)_C(?:_\d+)?$/i;

const MAIN_LONG_LINE_THRESHOLD = 4;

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

const FACTION_CODE_TO_NAME: Record<FactionCode, string> = {
  AX: 'Axiom',
  BR: 'Bravos',
  LY: 'Lyra',
  MU: 'Muna',
  OR: 'Ordis',
  YZ: 'Yzmir',
  NE: '',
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

export type PermanentReminderKind = 'landmark' | 'expedition' | 'feat' | 'token_landmark';

const PERMANENT_REMINDERS: Record<PermanentReminderKind, Record<CardLocale, string>> = {
  landmark: {
    en: "(Play me in your Landmarks. I can't gain Fleeting.)",
    fr: '(Jouez-moi dans vos Repères. Je ne peux pas gagner Fugace.)',
    es: '(Juégame en tus hitos. No puedo ganar Fugacidad.)',
    de: '(Spiele mich in deinen Wahrzeichen-Bereich. Ich kann nicht Vergänglich erhalten.)',
    it: '(Giocami nei tuoi Fulcri. Non posso ottenere Fugace.)',
  },
  expedition: {
    en: '(Play me in one of your Expeditions. If my Expedition moves forward, I go to Reserve at Rest.)',
    fr: "(Jouez-moi dans l'une de vos Expéditions. Si mon Expédition avance, je vais en Réserve au Repos.)",
    es: '(Juégame en una de tus expediciones. Si mi expedición avanza, voy a la reserva agotado.)',
    de: '(Spiele mich in eine deiner Expeditionen. Wenn meine Expedition vorrückt, gehe ich erschöpft in die Reserve.)',
    it: '(Giocami in una delle tue spedizioni. Se la mia spedizione avanza, vado nella Riserva esaurito.)',
  },
  feat: {
    en: "(Play me in your Landmarks. I can't gain Fleeting. Complete me to unlock my last effect.)",
    fr: '(Jouez-moi dans vos Repères. Je ne peux pas gagner Fugace. Accomplissez-moi pour débloquer mon dernier effet.)',
    es: '(Juégame en tus hitos. No puedo ganar Fugacidad. Complétame para desbloquear mi último efecto.)',
    de: '(Spiele mich in deinen Wahrzeichen-Bereich. Ich kann nicht Vergänglich erhalten. Vollbringe mich, um meinen letzten Effekt freizuschalten.)',
    it: '(Giocami nei tuoi Fulcri. Non posso ottenere Fugace. Eseguimi per sbloccare il mio ultimo effetto.)',
  },
  token_landmark: {
    en: "(I'm created in Landmarks by other cards. If I would go anywhere else, remove me from the game.)",
    fr: "(Je suis créé dans les Repères par d'autres cartes. Si je vais dans une autre zone, retirez-moi du jeu.)",
    es: '(Soy creado en los hitos por otras cartas. Si fuera a ir a cualquier otra zona, retírame del juego.)',
    de: '(Ich werde von anderen Karten im Wahrzeichen-Bereich erschaffen. Falls ich woanders hingehen würde, entferne mich aus dem Spiel.)',
    it: '(Vengo creato nei Fulcri da altre carte. Se dovessi andare altrove, rimuovimi dal gioco.)',
  },
};

export function permanentReminderText(kind: PermanentReminderKind, locale: CardLocale): string {
  return PERMANENT_REMINDERS[kind][locale] ?? PERMANENT_REMINDERS[kind].en;
}

const HERO_STAT_LABELS: Record<CardLocale, { reserve: string; landmarks: string }> = {
  en: { reserve: 'RESERVE', landmarks: 'LANDMARKS' },
  fr: { reserve: 'RÉSERVE', landmarks: 'REPÈRES' },
  es: { reserve: 'RESERVA', landmarks: 'HITOS' },
  de: { reserve: 'RESERVE', landmarks: 'WAHRZEICHEN' },
  it: { reserve: 'RISERVA', landmarks: 'FULCRI' },
};

export function heroStatLabels(locale: CardLocale): { reserve: string; landmarks: string } {
  return HERO_STAT_LABELS[locale] ?? HERO_STAT_LABELS.en;
}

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

export function isOutOfFactionRef(ref: string): boolean {
  return /_R2(?:_|$)/i.test(ref.trim());
}

export function isFeatPermanent(card: CardRenderData): boolean {
  const type = cardTypeRef(card);
  return (type === 'PERMANENT' || type === 'LANDMARK_PERMANENT') && hasSubtype(card, 'FEAT');
}

export function isExpeditionPermanent(card: CardRenderData): boolean {
  const type = cardTypeRef(card);
  return type === 'EXPEDITION_PERMANENT' || ((type === 'PERMANENT' || type === 'LANDMARK_PERMANENT') && hasSubtype(card, 'EXPEDITION'));
}

export function isLandmarkPermanent(card: CardRenderData): boolean {
  const type = cardTypeRef(card);
  return !isExpeditionPermanent(card) && !isFeatPermanent(card) && (type === 'PERMANENT' || type === 'LANDMARK_PERMANENT');
}

export function hasTokenRecallCost(card: CardRenderData): boolean {
  return (
    cardTypeRef(card) === 'TOKEN' &&
    typeof card.recallCost === 'number' &&
    Number.isFinite(card.recallCost) &&
    card.recallCost > 0
  );
}

/** Auto-selects the frameType from rarity, card type, echo presence, and main effect length/lines. */
export function selectFrameType(card: CardRenderData, locale = 'en'): FrameTypeId {
  const explicit = card.forge?.frameType;
  if (explicit && explicit in FRAME_LAYOUTS) {
    return explicit as FrameTypeId;
  }

  const type = cardTypeRef(card);
  const faction = resolveFactionCode(card);
  const rarity = resolveRarityRef(card);
  const mainRaw = resolveLocalizedText(card.mainEffect, locale);
  const eff1 = rawEffectLength(mainRaw);
  const mainLineCount = effectLines(mainRaw).length;
  const hasEcho = echoText(card.echoEffect, locale).trim().length > 0;
  const longMain = eff1 >= 200 || mainLineCount >= MAIN_LONG_LINE_THRESHOLD;
  const tier: 1 | 2 | 3 | 4 = hasEcho ? (longMain ? 2 : 1) : longMain ? 4 : 3;
  const longPerm = eff1 >= 155 || mainLineCount >= 3;
  const permTier: 1 | 2 | 3 | 4 = hasEcho ? (longPerm ? 2 : 1) : longPerm ? 4 : 3;

  if (type === 'HERO') return 'hero_c_1';

  if (type === 'TOKEN_LANDMARK_PERMANENT') {
    return faction === 'NE' ? 'tok_ne_perm' : 'tok_perm';
  }
  if (type === 'TOKEN_MANA') {
    return 'tok_mana';
  }
  if (type === 'TOKEN') {
    if (hasTokenRecallCost(card)) {
      const longRecall = eff1 >= 70 || mainLineCount >= 2;
      return longRecall ? 'tok_recall_2' : 'tok_recall_1';
    }
    const longTok = eff1 >= 100 || mainLineCount >= 3;
    if (faction === 'NE') return longTok ? 'tok_ne_2' : 'tok_ne_1';
    return longTok ? 'tok_c_2' : 'tok_c_1';
  }

  if (rarity === 'UNIQUE') {
    return `char_u_${tier}` as FrameTypeId;
  }

  if (isFeatPermanent(card)) {
    const featParts = splitFeatCompletedEffect(mainRaw);
    const featLen = rawEffectLength(featParts.main);
    const featLines = effectLines(featParts.main).length;
    const featTier: 1 | 2 = featLen >= 135 || featLines >= 3 ? 2 : 1;
    if (rarity === 'EXALTED') return `feat_e_${featTier}` as FrameTypeId;
    if (rarity === 'RARE') {
      return (isOutOfFactionRef(card.reference ?? '') ? `feat_r_oof_${featTier}` : `feat_r_${featTier}`) as FrameTypeId;
    }
    return `feat_c_${featTier}` as FrameTypeId;
  }

  if (rarity === 'EXALTED') {
    if (isLandmarkPermanent(card)) {
      if (faction === 'AX' || faction === 'OR') return `perm_e_${permTier}` as FrameTypeId;
      return `perm_r_${permTier}` as FrameTypeId;
    }
    if (isExpeditionPermanent(card)) return `expperm_r_${permTier}` as FrameTypeId;
    if (type === 'SPELL') return `spell_e_${tier}` as FrameTypeId;
    return `char_e_${tier}` as FrameTypeId;
  }

  const rCode = rarity === 'RARE' ? 'r' : 'c';
  if (isExpeditionPermanent(card)) return `expperm_${rCode}_${permTier}` as FrameTypeId;
  if (isLandmarkPermanent(card)) return `perm_${rCode}_${permTier}` as FrameTypeId;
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
  showMainCost: boolean;
  showRecallCost: boolean;
  showBiomes: boolean;
  showHeroStats: boolean;
  effectsX: number;
  /** Exact top bound (% of card height) of the main effect box in the official PNG frame. */
  boxTop: number;
  /** Exact bottom bound (% of card height) of the main effect box in the official PNG frame. */
  boxBottom: number;
  effectsColor: string;
  hasEchoBox: boolean;
  permanentTextY?: number;
  permanentTextColor?: string;
  permanentReminderKind?: PermanentReminderKind;
  exaltedSpellPanel?: boolean;
  bakedFugueLogo?: boolean;
  maxEffectPx?: number;
  compactNarrow?: boolean;
}

export const FRAME_LAYOUTS: Record<FrameTypeId, FrameLayoutSpec> = {
  // Character Common
  char_c_1: { category: 'character', blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 61.2, boxBottom: 81.9, effectsColor: '#000000', hasEchoBox: true },
  char_c_2: { category: 'character', blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 53.6, boxBottom: 81.9, effectsColor: '#000000', hasEchoBox: true },
  char_c_3: { category: 'character', blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 69.2, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false },
  char_c_4: { category: 'character', blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 61.3, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false },

  // Character Rare
  char_r_1: { category: 'character', blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 61.2, boxBottom: 81.9, effectsColor: '#000000', hasEchoBox: true },
  char_r_2: { category: 'character', blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 53.6, boxBottom: 81.9, effectsColor: '#000000', hasEchoBox: true },
  char_r_3: { category: 'character', blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 69.2, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false },
  char_r_4: { category: 'character', blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 61.3, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false },

  // Character Unique
  char_u_1: { category: 'character', blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 61.1, boxBottom: 81.9, effectsColor: '#FFFFFF', hasEchoBox: true },
  char_u_2: { category: 'character', blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 53.0, boxBottom: 81.9, effectsColor: '#FFFFFF', hasEchoBox: true },
  char_u_3: { category: 'character', blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 69.5, boxBottom: 93.7, effectsColor: '#FFFFFF', hasEchoBox: false },
  char_u_4: { category: 'character', blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 62.7, boxBottom: 93.7, effectsColor: '#FFFFFF', hasEchoBox: false },

  // Character Exalted
  char_e_1: { category: 'character', blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 7, boxTop: 61.4, boxBottom: 81.9, effectsColor: '#FFFFFF', hasEchoBox: true },
  char_e_2: { category: 'character', blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 7, boxTop: 53.8, boxBottom: 81.9, effectsColor: '#FFFFFF', hasEchoBox: true },
  char_e_3: { category: 'character', blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 7, boxTop: 69.1, boxBottom: 93.7, effectsColor: '#FFFFFF', hasEchoBox: false },
  char_e_4: { category: 'character', blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 7, boxTop: 61.6, boxBottom: 93.7, effectsColor: '#FFFFFF', hasEchoBox: false },

  // Permanent Common
  perm_c_1: { category: 'landpermanent', blackBleed: true, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: '#000000', permanentReminderKind: 'landmark', effectsX: 8, boxTop: 68.9, boxBottom: 81.5, effectsColor: '#000000', hasEchoBox: true, maxEffectPx: 27 },
  perm_c_2: { category: 'landpermanent', blackBleed: true, cardNameY: 44.2, cardTypeY: 48.2, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 57.3, permanentTextColor: '#000000', permanentReminderKind: 'landmark', effectsX: 8, boxTop: 61.9, boxBottom: 81.5, effectsColor: '#000000', hasEchoBox: true, maxEffectPx: 27 },
  perm_c_3: { category: 'landpermanent', blackBleed: true, cardNameY: 58.4, cardTypeY: 62.4, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 72.85, permanentTextColor: '#000000', permanentReminderKind: 'landmark', effectsX: 8, boxTop: 77.4, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false, maxEffectPx: 27, compactNarrow: true },
  perm_c_4: { category: 'landpermanent', blackBleed: true, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: '#000000', permanentReminderKind: 'landmark', effectsX: 8, boxTop: 69.0, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false, maxEffectPx: 27 },

  // Permanent Rare
  perm_r_1: { category: 'landpermanent', blackBleed: false, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: '#000000', permanentReminderKind: 'landmark', effectsX: 8, boxTop: 68.9, boxBottom: 81.5, effectsColor: '#000000', hasEchoBox: true, maxEffectPx: 27 },
  perm_r_2: { category: 'landpermanent', blackBleed: false, cardNameY: 44.2, cardTypeY: 48.2, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 57.3, permanentTextColor: '#000000', permanentReminderKind: 'landmark', effectsX: 8, boxTop: 61.9, boxBottom: 81.5, effectsColor: '#000000', hasEchoBox: true, maxEffectPx: 27 },
  perm_r_3: { category: 'landpermanent', blackBleed: false, cardNameY: 58.4, cardTypeY: 62.4, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 72.85, permanentTextColor: '#000000', permanentReminderKind: 'landmark', effectsX: 8, boxTop: 77.4, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false, maxEffectPx: 27, compactNarrow: true },
  perm_r_4: { category: 'landpermanent', blackBleed: false, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: '#000000', permanentReminderKind: 'landmark', effectsX: 8, boxTop: 69.0, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false, maxEffectPx: 27 },

  // Permanent Exalted (AX/OR non-Feat Constructions, e.g. Sanctuaire d'Hélios)
  perm_e_1: { category: 'landpermanent', blackBleed: false, cardNameY: 58.4, cardTypeY: 62.4, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 72.7, permanentTextColor: '#FFFFFF', permanentReminderKind: 'landmark', effectsX: 8, boxTop: 77.4, boxBottom: 93.7, effectsColor: '#FFFFFF', hasEchoBox: false, bakedFugueLogo: true, maxEffectPx: 27, compactNarrow: true },
  perm_e_2: { category: 'landpermanent', blackBleed: false, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: '#FFFFFF', permanentReminderKind: 'landmark', effectsX: 8, boxTop: 69.0, boxBottom: 93.7, effectsColor: '#FFFFFF', hasEchoBox: false, bakedFugueLogo: true, maxEffectPx: 27 },
  perm_e_3: { category: 'landpermanent', blackBleed: false, cardNameY: 58.4, cardTypeY: 62.4, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 72.7, permanentTextColor: '#FFFFFF', permanentReminderKind: 'landmark', effectsX: 8, boxTop: 77.4, boxBottom: 93.7, effectsColor: '#FFFFFF', hasEchoBox: false, bakedFugueLogo: true, maxEffectPx: 27, compactNarrow: true },
  perm_e_4: { category: 'landpermanent', blackBleed: false, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: '#FFFFFF', permanentReminderKind: 'landmark', effectsX: 8, boxTop: 69.0, boxBottom: 93.7, effectsColor: '#FFFFFF', hasEchoBox: false, bakedFugueLogo: true, maxEffectPx: 27 },

  // Expedition Permanent Common (uses OFFICIAL PERMANENT C T1-T4 frames)
  expperm_c_1: { category: 'exppermanent', blackBleed: true, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: '#000000', permanentReminderKind: 'expedition', effectsX: 8, boxTop: 68.9, boxBottom: 81.5, effectsColor: '#000000', hasEchoBox: true, maxEffectPx: 27 },
  expperm_c_2: { category: 'exppermanent', blackBleed: true, cardNameY: 44.2, cardTypeY: 48.2, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 57.3, permanentTextColor: '#000000', permanentReminderKind: 'expedition', effectsX: 8, boxTop: 61.9, boxBottom: 81.5, effectsColor: '#000000', hasEchoBox: true, maxEffectPx: 27 },
  expperm_c_3: { category: 'exppermanent', blackBleed: true, cardNameY: 58.4, cardTypeY: 62.4, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 72.85, permanentTextColor: '#000000', permanentReminderKind: 'expedition', effectsX: 8, boxTop: 77.4, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false, maxEffectPx: 27, compactNarrow: true },
  expperm_c_4: { category: 'exppermanent', blackBleed: true, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: '#000000', permanentReminderKind: 'expedition', effectsX: 8, boxTop: 69.0, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false, maxEffectPx: 27 },

  // Expedition Permanent Rare (uses OFFICIAL PERMANENT R T1-T4 frames)
  expperm_r_1: { category: 'exppermanent', blackBleed: false, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: '#000000', permanentReminderKind: 'expedition', effectsX: 8, boxTop: 68.9, boxBottom: 81.5, effectsColor: '#000000', hasEchoBox: true, maxEffectPx: 27 },
  expperm_r_2: { category: 'exppermanent', blackBleed: false, cardNameY: 44.2, cardTypeY: 48.2, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 57.3, permanentTextColor: '#000000', permanentReminderKind: 'expedition', effectsX: 8, boxTop: 61.9, boxBottom: 81.5, effectsColor: '#000000', hasEchoBox: true, maxEffectPx: 27 },
  expperm_r_3: { category: 'exppermanent', blackBleed: false, cardNameY: 58.4, cardTypeY: 62.4, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 72.85, permanentTextColor: '#000000', permanentReminderKind: 'expedition', effectsX: 8, boxTop: 77.4, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false, maxEffectPx: 27, compactNarrow: true },
  expperm_r_4: { category: 'exppermanent', blackBleed: false, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: '#000000', permanentReminderKind: 'expedition', effectsX: 8, boxTop: 69.0, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false, maxEffectPx: 27 },

  // Feats / Prouesses (uses OFFICIAL PROWESS C / R / R_F{F} / E T1-T2 frames)
  feat_c_1: { category: 'feat', blackBleed: true, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: '#000000', permanentReminderKind: 'feat', effectsX: 8, boxTop: 68.9, boxBottom: 81.7, effectsColor: '#000000', hasEchoBox: true, maxEffectPx: 27 },
  feat_c_2: { category: 'feat', blackBleed: true, cardNameY: 44.2, cardTypeY: 48.2, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 57.3, permanentTextColor: '#000000', permanentReminderKind: 'feat', effectsX: 8, boxTop: 61.9, boxBottom: 81.7, effectsColor: '#000000', hasEchoBox: true, maxEffectPx: 27 },
  feat_r_1: { category: 'feat', blackBleed: false, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: '#000000', permanentReminderKind: 'feat', effectsX: 8, boxTop: 68.9, boxBottom: 81.7, effectsColor: '#000000', hasEchoBox: true, maxEffectPx: 27 },
  feat_r_2: { category: 'feat', blackBleed: false, cardNameY: 44.2, cardTypeY: 48.2, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 57.3, permanentTextColor: '#000000', permanentReminderKind: 'feat', effectsX: 8, boxTop: 61.9, boxBottom: 81.7, effectsColor: '#000000', hasEchoBox: true, maxEffectPx: 27 },
  feat_r_oof_1: { category: 'feat', blackBleed: false, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: '#000000', permanentReminderKind: 'feat', effectsX: 8, boxTop: 68.9, boxBottom: 81.7, effectsColor: '#000000', hasEchoBox: true, maxEffectPx: 27 },
  feat_r_oof_2: { category: 'feat', blackBleed: false, cardNameY: 44.2, cardTypeY: 48.2, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 57.3, permanentTextColor: '#000000', permanentReminderKind: 'feat', effectsX: 8, boxTop: 61.9, boxBottom: 81.7, effectsColor: '#000000', hasEchoBox: true, maxEffectPx: 27 },
  feat_e_1: { category: 'feat', blackBleed: false, cardNameY: 51.5, cardTypeY: 55.55, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 64.4, permanentTextColor: '#FFFFFF', permanentReminderKind: 'feat', effectsX: 8, boxTop: 68.9, boxBottom: 81.7, effectsColor: '#FFFFFF', hasEchoBox: true, maxEffectPx: 27 },
  feat_e_2: { category: 'feat', blackBleed: false, cardNameY: 44.2, cardTypeY: 48.2, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentTextY: 57.3, permanentTextColor: '#FFFFFF', permanentReminderKind: 'feat', effectsX: 8, boxTop: 61.9, boxBottom: 81.7, effectsColor: '#FFFFFF', hasEchoBox: true, maxEffectPx: 27 },

  // Spell Common
  spell_c_1: { category: 'spell', blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 61.2, boxBottom: 81.9, effectsColor: '#000000', hasEchoBox: true },
  spell_c_2: { category: 'spell', blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 53.6, boxBottom: 81.9, effectsColor: '#000000', hasEchoBox: true },
  spell_c_3: { category: 'spell', blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 69.2, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false },
  spell_c_4: { category: 'spell', blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 61.2, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false },

  // Spell Rare
  spell_r_1: { category: 'spell', blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 61.2, boxBottom: 81.9, effectsColor: '#000000', hasEchoBox: true },
  spell_r_2: { category: 'spell', blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 53.6, boxBottom: 81.9, effectsColor: '#000000', hasEchoBox: true },
  spell_r_3: { category: 'spell', blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 69.2, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false },
  spell_r_4: { category: 'spell', blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 61.2, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false },

  // Spell Exalted (uses E_FRAME_SPELL_FULL + translucent dark Exalted panel)
  spell_e_1: { category: 'spell', blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 61.2, boxBottom: 81.9, effectsColor: '#FFFFFF', hasEchoBox: true, exaltedSpellPanel: true },
  spell_e_2: { category: 'spell', blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 53.6, boxBottom: 81.9, effectsColor: '#FFFFFF', hasEchoBox: true, exaltedSpellPanel: true },
  spell_e_3: { category: 'spell', blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 69.2, boxBottom: 93.7, effectsColor: '#FFFFFF', hasEchoBox: false, exaltedSpellPanel: true },
  spell_e_4: { category: 'spell', blackBleed: false, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 61.3, boxBottom: 93.7, effectsColor: '#FFFFFF', hasEchoBox: false, exaltedSpellPanel: true },

  // Hero
  hero_c_1: { category: 'hero', blackBleed: false, cardNameY: 9.15, cardTypeY: 13.45, showMainCost: false, showRecallCost: false, showBiomes: false, showHeroStats: true, effectsX: 8, boxTop: 68.4, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false },

  // Tokens
  tok_c_1: { category: 'token', blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: false, showRecallCost: false, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 80.2, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false, maxEffectPx: 27, compactNarrow: true },
  tok_c_2: { category: 'token', blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: false, showRecallCost: false, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 69.2, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false },
  tok_recall_1: { category: 'token', blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: false, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 80.2, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false, maxEffectPx: 27, compactNarrow: true },
  tok_recall_2: { category: 'token', blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: false, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 69.2, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false },
  tok_perm: { category: 'token', blackBleed: true, cardNameY: 58.4, cardTypeY: 62.4, showMainCost: false, showRecallCost: false, showBiomes: false, showHeroStats: false, permanentTextY: 72.85, permanentTextColor: '#000000', permanentReminderKind: 'token_landmark', effectsX: 8, boxTop: 77.4, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false, maxEffectPx: 27, compactNarrow: true },
  tok_ne_1: { category: 'token', blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: false, showRecallCost: false, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 80.2, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false, maxEffectPx: 27, compactNarrow: true },
  tok_ne_2: { category: 'token', blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: false, showRecallCost: false, showBiomes: true, showHeroStats: false, effectsX: 8, boxTop: 69.2, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false },
  tok_mana: { category: 'token', blackBleed: true, cardNameY: 8.35, cardTypeY: 12.35, showMainCost: false, showRecallCost: false, showBiomes: false, showHeroStats: false, effectsX: 8, boxTop: 80.2, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false, maxEffectPx: 27, compactNarrow: true },
  tok_ne_perm: { category: 'token', blackBleed: true, cardNameY: 58.4, cardTypeY: 62.4, showMainCost: false, showRecallCost: false, showBiomes: false, showHeroStats: false, permanentTextY: 72.85, permanentTextColor: '#000000', permanentReminderKind: 'token_landmark', effectsX: 8, boxTop: 77.4, boxBottom: 93.7, effectsColor: '#000000', hasEchoBox: false, maxEffectPx: 27, compactNarrow: true },
};

/** Resolve relative frame PNG path under `assetsBaseUrl`. */
export function frameAssetPath(faction: FactionCode, frameType: FrameTypeId): string {
  if (frameType === 'tok_mana') {
    return 'frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_MANA.png';
  }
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

  // Expedition Permanents (Gear/Matos) share Common/Rare Permanent frames so rarity gems and echo boxes stay authentic
  if (frameType.startsWith('expperm_c_')) return `frames/OFFICIAL/${f}/ALT_${f}_C_FRAME_PERMANENT_T${t}.png`;
  if (frameType.startsWith('expperm_r_')) return `frames/OFFICIAL/${f}/ALT_${f}_R_FRAME_PERMANENT_T${t}.png`;

  // Feats (Prouesses) use the dedicated PROWESS frames with the Star icon and silver Completed bar
  if (frameType === 'feat_c_1') return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_C_T1.png`;
  if (frameType === 'feat_c_2') return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_C_T2.png`;
  if (frameType === 'feat_r_1') return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_R_T1.png`;
  if (frameType === 'feat_r_2') return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_R_T2.png`;
  if (frameType === 'feat_r_oof_1') return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_R_F${f}_T1.png`;
  if (frameType === 'feat_r_oof_2') return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_R_F${f}_T2.png`;
  if (frameType === 'feat_e_1') return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_E_T1.png`;
  if (frameType === 'feat_e_2') return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_E_T2.png`;

  if (frameType.startsWith('spell_c_')) return `frames/OFFICIAL/${f}/ALT_${f}_C_FRAME_SPELL_T${t}.png`;
  if (frameType.startsWith('spell_r_')) return `frames/OFFICIAL/${f}/ALT_${f}_R_FRAME_SPELL_T${t}.png`;
  if (frameType.startsWith('spell_e_')) return `frames/OFFICIAL/${f}/ALT_${f}_E_FRAME_SPELL_FULL.png`;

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

export function collectorNumberOf(card: CardRenderData, locale?: string): string {
  const explicit = card.collectorNumberFormatedId ?? card.collectorNumberFormatted;
  if (explicit) {
    const loc = locale?.trim().toUpperCase().slice(0, 2);
    if (loc && /^(EN|FR|ES|DE|IT)$/.test(loc) && /-(?:EN|FR|ES|DE|IT)$/i.test(explicit)) {
      return explicit.replace(/-(?:EN|FR|ES|DE|IT)$/i, `-${loc}`);
    }
    return explicit;
  }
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
  if (subs) return `${type} - ${subs}`;

  if (cardTypeRef(card) === 'HERO' && type) {
    const fName = card.faction?.name?.trim() || FACTION_CODE_TO_NAME[resolveFactionCode(card)];
    if (fName && !type.toLowerCase().includes(fName.toLowerCase())) {
      const short = locale.trim().toLowerCase().slice(0, 2);
      if (short === 'en') return `${fName} ${type}`;
      if (short === 'de') return `${fName}-${type}`;
      return `${type} ${fName}`;
    }
  }
  return type;
}

export function artistNameOf(card: CardRenderData): string {
  if (card.artists?.length) {
    const names = card.artists
      .map((a) => a.name || a.nickName || '')
      .filter(Boolean);
    if (names.length) return names.join(' - ');
  }
  if (typeof card.artist === 'string') return card.artist;
  if (card.artist && typeof card.artist === 'object') return card.artist.name ?? card.artist.nickName ?? '';
  return '';
}
