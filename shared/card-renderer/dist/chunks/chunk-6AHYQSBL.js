import {
  ADOBE_RGB_TO_SRGB_MATRIX,
  CARD_FONT_MANIFEST,
  DEFAULT_ASSETS_BASE,
  LruMap,
  PEN_GLYPH,
  SVG_NS,
  cleanBase,
  echoText,
  effectFontPx,
  effectLines,
  escapeHtml,
  findReminderRanges,
  linesHtml,
  printedLength,
  rawEffectLength,
  sanitizeCssUrl,
  splitEffectRawLines,
  splitFeatCompletedEffect,
  supportFontPx
} from "./chunk-4PASVFYT.js";
import {
  cardIllustrationSources,
  communitySetLogoUrl,
  factionOfReference,
  needsAdobeRgbToSrgbCorrection,
  normalizeLocale,
  rarityFromReference,
  resolveLocalizedText,
  setOfReference
} from "./chunk-DTYSRCOG.js";

// src/frames.ts
var CARD_WIDTH = 744;
var CARD_HEIGHT = 1039;
var VALID_FACTIONS = ["AX", "BR", "LY", "MU", "OR", "YZ", "NE"];
var THREE_LANDMARK_HERO_RE = /_(?:OR_85|BR_105|AX_130)_C(?:_\d+)?$/i;
var MAIN_LONG_LINE_THRESHOLD = 4;
var FACTION_NAME_TO_CODE = {
  axiom: "AX",
  ax: "AX",
  bravos: "BR",
  br: "BR",
  lyra: "LY",
  ly: "LY",
  muna: "MU",
  mu: "MU",
  ordis: "OR",
  or: "OR",
  yzmir: "YZ",
  yz: "YZ",
  "no faction": "NE",
  neutral: "NE",
  neutre: "NE",
  ne: "NE"
};
var FACTION_CODE_TO_NAME = {
  AX: "Axiom",
  BR: "Bravos",
  LY: "Lyra",
  MU: "Muna",
  OR: "Ordis",
  YZ: "Yzmir",
  NE: ""
};
var OFFICIAL_SET_LOGOS = /* @__PURE__ */ new Set([
  "ALIZE",
  "BISE",
  "CORE",
  "COREKS",
  "CYCLONE",
  "DUSTER",
  "EOLE",
  "FUGUE"
]);
var PERMANENT_REMINDERS = {
  landmark: {
    en: "(Play me in your Landmarks. I can't gain Fleeting.)",
    fr: "(Jouez-moi dans vos Rep\xE8res. Je ne peux pas gagner Fugace.)",
    es: "(Ju\xE9game en tus hitos. No puedo ganar Fugacidad.)",
    de: "(Spiele mich in deinen Wahrzeichen-Bereich. Ich kann nicht Verg\xE4nglich erhalten.)",
    it: "(Giocami nei tuoi Fulcri. Non posso ottenere Fugace.)"
  },
  expedition: {
    en: "(Play me in one of your Expeditions. If my Expedition moves forward, I go to Reserve at Rest.)",
    fr: "(Jouez-moi dans l'une de vos Exp\xE9ditions. Si mon Exp\xE9dition avance, je vais en R\xE9serve au Repos.)",
    es: "(Ju\xE9game en una de tus expediciones. Si mi expedici\xF3n avanza, voy a la reserva agotado.)",
    de: "(Spiele mich in eine deiner Expeditionen. Wenn meine Expedition vorr\xFCckt, gehe ich ersch\xF6pft in die Reserve.)",
    it: "(Giocami in una delle tue spedizioni. Se la mia spedizione avanza, vado nella Riserva esaurito.)"
  },
  feat: {
    en: "(Play me in your Landmarks. I can't gain Fleeting. Complete me to unlock my last effect.)",
    fr: "(Jouez-moi dans vos Rep\xE8res. Je ne peux pas gagner Fugace. Accomplissez-moi pour d\xE9bloquer mon dernier effet.)",
    es: "(Ju\xE9game en tus hitos. No puedo ganar Fugacidad. Compl\xE9tame para desbloquear mi \xFAltimo efecto.)",
    de: "(Spiele mich in deinen Wahrzeichen-Bereich. Ich kann nicht Verg\xE4nglich erhalten. Vollbringe mich, um meinen letzten Effekt freizuschalten.)",
    it: "(Giocami nei tuoi Fulcri. Non posso ottenere Fugace. Eseguimi per sbloccare il mio ultimo effetto.)"
  },
  token_landmark: {
    en: "(I'm created in Landmarks by other cards. If I would go anywhere else, remove me from the game.)",
    fr: "(Je suis cr\xE9\xE9 dans les Rep\xE8res par d'autres cartes. Si je vais dans une autre zone, retirez-moi du jeu.)",
    es: "(Soy creado en los hitos por otras cartas. Si fuera a ir a cualquier otra zona, ret\xEDrame del juego.)",
    de: "(Ich werde von anderen Karten im Wahrzeichen-Bereich erschaffen. Falls ich woanders hingehen w\xFCrde, entferne mich aus dem Spiel.)",
    it: "(Vengo creato nei Fulcri da altre carte. Se dovessi andare altrove, rimuovimi dal gioco.)"
  }
};
function permanentReminderText(kind, locale) {
  return PERMANENT_REMINDERS[kind][locale] ?? PERMANENT_REMINDERS[kind].en;
}
var HERO_STAT_LABELS = {
  en: { reserve: "RESERVE", landmarks: "LANDMARKS" },
  fr: { reserve: "R\xC9SERVE", landmarks: "REP\xC8RES" },
  es: { reserve: "RESERVA", landmarks: "HITOS" },
  de: { reserve: "RESERVE", landmarks: "WAHRZEICHEN" },
  it: { reserve: "RISERVA", landmarks: "FULCRI" }
};
function heroStatLabels(locale) {
  return HERO_STAT_LABELS[locale] ?? HERO_STAT_LABELS.en;
}
function resolveFactionCode(card) {
  const code = card.faction?.code?.trim().toUpperCase();
  if (code && VALID_FACTIONS.includes(code)) {
    return code;
  }
  const name = card.faction?.name?.trim().toLowerCase();
  if (name && FACTION_NAME_TO_CODE[name]) {
    return FACTION_NAME_TO_CODE[name];
  }
  const fromRef = factionOfReference(card.reference ?? "").toUpperCase();
  if (VALID_FACTIONS.includes(fromRef)) {
    return fromRef;
  }
  return "AX";
}
function resolveRarityRef(card) {
  const raw = (card.cardRarity?.reference ?? card.rarity?.reference ?? rarityFromReference(card.reference ?? "")).trim().toUpperCase();
  if (raw === "RARE" || raw === "R" || raw === "R1" || raw === "R2") return "RARE";
  if (raw === "EXALTED" || raw === "E") return "EXALTED";
  if (raw === "UNIQUE" || raw === "U") return "UNIQUE";
  return "COMMON";
}
function cardTypeRef(card) {
  return (card.cardType?.reference ?? "").trim().toUpperCase();
}
function hasSubtype(card, ref) {
  const target = ref.toUpperCase();
  return (card.cardSubTypes ?? []).some((s) => (s.reference ?? "").trim().toUpperCase() === target);
}
function isOutOfFactionRef(ref) {
  return /_R2(?:_|$)/i.test(ref.trim());
}
function isFeatPermanent(card) {
  const type = cardTypeRef(card);
  return (type === "PERMANENT" || type === "LANDMARK_PERMANENT") && hasSubtype(card, "FEAT");
}
function isExpeditionPermanent(card) {
  const type = cardTypeRef(card);
  return type === "EXPEDITION_PERMANENT" || (type === "PERMANENT" || type === "LANDMARK_PERMANENT") && hasSubtype(card, "EXPEDITION");
}
function isLandmarkPermanent(card) {
  const type = cardTypeRef(card);
  return !isExpeditionPermanent(card) && !isFeatPermanent(card) && (type === "PERMANENT" || type === "LANDMARK_PERMANENT");
}
function hasTokenRecallCost(card) {
  return cardTypeRef(card) === "TOKEN" && typeof card.recallCost === "number" && Number.isFinite(card.recallCost) && card.recallCost > 0;
}
function selectFrameType(card, locale = "en") {
  const explicit = card.forge?.frameType;
  if (explicit && Object.hasOwn(FRAME_LAYOUTS, explicit)) {
    return explicit;
  }
  const type = cardTypeRef(card);
  const faction = resolveFactionCode(card);
  const rarity = resolveRarityRef(card);
  const mainRaw = resolveLocalizedText(card.mainEffect, locale);
  const eff1 = rawEffectLength(mainRaw);
  const mainLineCount = effectLines(mainRaw).length;
  const hasEcho = echoText(card.echoEffect, locale).trim().length > 0;
  const longMain = eff1 >= 200 || mainLineCount >= MAIN_LONG_LINE_THRESHOLD;
  const tier = hasEcho ? longMain ? 2 : 1 : longMain ? 4 : 3;
  const longPerm = eff1 >= 155 || mainLineCount >= 3;
  const permTier = hasEcho ? longPerm ? 2 : 1 : longPerm ? 4 : 3;
  if (type === "HERO") return "hero_c_1";
  if (type === "TOKEN_LANDMARK_PERMANENT") {
    return faction === "NE" ? "tok_ne_perm" : "tok_perm";
  }
  if (type === "TOKEN_MANA") {
    return "tok_mana";
  }
  if (type === "TOKEN") {
    if (hasTokenRecallCost(card)) {
      const longRecall = eff1 >= 70 || mainLineCount >= 2;
      return longRecall ? "tok_recall_2" : "tok_recall_1";
    }
    const longTok = eff1 >= 100 || mainLineCount >= 3;
    if (faction === "NE") return longTok ? "tok_ne_2" : "tok_ne_1";
    return longTok ? "tok_c_2" : "tok_c_1";
  }
  if (rarity === "UNIQUE") {
    return `char_u_${tier}`;
  }
  if (isFeatPermanent(card)) {
    const featParts = splitFeatCompletedEffect(mainRaw);
    const featLen = rawEffectLength(featParts.main);
    const featLines = effectLines(featParts.main).length;
    const featTier = featLen >= 135 || featLines >= 3 ? 2 : 1;
    if (rarity === "EXALTED") return `feat_e_${featTier}`;
    if (rarity === "RARE") {
      return isOutOfFactionRef(card.reference ?? "") ? `feat_r_oof_${featTier}` : `feat_r_${featTier}`;
    }
    return `feat_c_${featTier}`;
  }
  if (rarity === "EXALTED") {
    if (isLandmarkPermanent(card)) {
      if (!hasEcho && (faction === "AX" || faction === "OR")) return `perm_e_${permTier}`;
      return `perm_r_${permTier}`;
    }
    if (isExpeditionPermanent(card)) return `expperm_r_${permTier}`;
    if (type === "SPELL") return `spell_e_${tier}`;
    return `char_e_${tier}`;
  }
  const rCode = rarity === "RARE" ? "r" : "c";
  if (isExpeditionPermanent(card)) return `expperm_${rCode}_${permTier}`;
  if (isLandmarkPermanent(card)) return `perm_${rCode}_${permTier}`;
  if (type === "SPELL") return `spell_${rCode}_${tier}`;
  return `char_${rCode}_${tier}`;
}
function frameVariantOf(frameType) {
  if (frameType.startsWith("tok_")) return "T1";
  if (frameType.endsWith("_2")) return "T2";
  if (frameType.endsWith("_3")) return "T3";
  if (frameType.endsWith("_4")) return "T4";
  return "T1";
}
var CHAR_BASE = { category: "character", cardNameY: 7.95, cardTypeY: 12.1, showMainCost: true, showRecallCost: true, showBiomes: true, showHeroStats: false, effectsX: 8 };
var SPELL_BASE = { category: "spell", cardNameY: 7.95, cardTypeY: 12.1, showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, effectsX: 8 };
var PERM_BASE = { category: "landpermanent", showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentReminderKind: "landmark", effectsX: 8, maxEffectPx: 27 };
var EXPPERM_BASE = { category: "exppermanent", showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentReminderKind: "expedition", effectsX: 8, maxEffectPx: 27 };
var FEAT_BASE = { category: "feat", showMainCost: true, showRecallCost: true, showBiomes: false, showHeroStats: false, permanentReminderKind: "feat", effectsX: 8, boxBottom: 81.7, hasEchoBox: true, maxEffectPx: 27 };
var TOK_BASE = { category: "token", blackBleed: true, cardNameY: 7.95, cardTypeY: 12.1, showMainCost: false, showHeroStats: false, effectsX: 8, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false };
var TOK_PERM_BASE = { category: "token", blackBleed: true, cardNameY: 58.1, cardTypeY: 62.3, showMainCost: false, showRecallCost: false, showBiomes: false, showHeroStats: false, permanentTextY: 72.85, permanentTextColor: "#000000", permanentReminderKind: "token_landmark", effectsX: 8, boxTop: 77.4, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false, maxEffectPx: 27, compactNarrow: true };
var FRAME_LAYOUTS = {
  // Character Common
  char_c_1: { ...CHAR_BASE, blackBleed: true, boxTop: 61.2, boxBottom: 81.9, effectsColor: "#000000", hasEchoBox: true },
  char_c_2: { ...CHAR_BASE, blackBleed: true, boxTop: 53.6, boxBottom: 81.9, effectsColor: "#000000", hasEchoBox: true },
  char_c_3: { ...CHAR_BASE, blackBleed: true, boxTop: 69.2, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  char_c_4: { ...CHAR_BASE, blackBleed: true, boxTop: 61.3, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  // Character Rare
  char_r_1: { ...CHAR_BASE, blackBleed: false, boxTop: 61.2, boxBottom: 81.9, effectsColor: "#000000", hasEchoBox: true },
  char_r_2: { ...CHAR_BASE, blackBleed: false, boxTop: 53.6, boxBottom: 81.9, effectsColor: "#000000", hasEchoBox: true },
  char_r_3: { ...CHAR_BASE, blackBleed: false, boxTop: 69.2, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  char_r_4: { ...CHAR_BASE, blackBleed: false, boxTop: 61.3, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  // Character Unique
  char_u_1: { ...CHAR_BASE, blackBleed: false, boxTop: 61.1, boxBottom: 81.9, effectsColor: "#FFFFFF", hasEchoBox: true },
  char_u_2: { ...CHAR_BASE, blackBleed: false, boxTop: 53, boxBottom: 81.9, effectsColor: "#FFFFFF", hasEchoBox: true },
  char_u_3: { ...CHAR_BASE, blackBleed: false, boxTop: 69.5, boxBottom: 93.7, effectsColor: "#FFFFFF", hasEchoBox: false },
  char_u_4: { ...CHAR_BASE, blackBleed: false, boxTop: 62.7, boxBottom: 93.7, effectsColor: "#FFFFFF", hasEchoBox: false },
  // Character Exalted
  char_e_1: { ...CHAR_BASE, blackBleed: false, boxTop: 61.4, boxBottom: 81.9, effectsColor: "#FFFFFF", hasEchoBox: true },
  char_e_2: { ...CHAR_BASE, blackBleed: false, boxTop: 53.8, boxBottom: 81.9, effectsColor: "#FFFFFF", hasEchoBox: true },
  char_e_3: { ...CHAR_BASE, blackBleed: false, boxTop: 69.1, boxBottom: 93.7, effectsColor: "#FFFFFF", hasEchoBox: false },
  char_e_4: { ...CHAR_BASE, blackBleed: false, boxTop: 61.6, boxBottom: 93.7, effectsColor: "#FFFFFF", hasEchoBox: false },
  // Permanent Common
  perm_c_1: { ...PERM_BASE, blackBleed: true, cardNameY: 51.2, cardTypeY: 55.45, permanentTextY: 64.4, permanentTextColor: "#000000", boxTop: 68.9, boxBottom: 81.5, effectsColor: "#000000", hasEchoBox: true },
  perm_c_2: { ...PERM_BASE, blackBleed: true, cardNameY: 43.9, cardTypeY: 48.1, permanentTextY: 57.3, permanentTextColor: "#000000", boxTop: 61.9, boxBottom: 81.5, effectsColor: "#000000", hasEchoBox: true },
  perm_c_3: { ...PERM_BASE, blackBleed: true, cardNameY: 58.1, cardTypeY: 62.3, permanentTextY: 72.85, permanentTextColor: "#000000", boxTop: 77.4, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false, compactNarrow: true },
  perm_c_4: { ...PERM_BASE, blackBleed: true, cardNameY: 51.2, cardTypeY: 55.45, permanentTextY: 64.4, permanentTextColor: "#000000", boxTop: 69, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  // Permanent Rare
  perm_r_1: { ...PERM_BASE, blackBleed: false, cardNameY: 51.2, cardTypeY: 55.45, permanentTextY: 64.4, permanentTextColor: "#000000", boxTop: 68.9, boxBottom: 81.5, effectsColor: "#000000", hasEchoBox: true },
  perm_r_2: { ...PERM_BASE, blackBleed: false, cardNameY: 43.9, cardTypeY: 48.1, permanentTextY: 57.3, permanentTextColor: "#000000", boxTop: 61.9, boxBottom: 81.5, effectsColor: "#000000", hasEchoBox: true },
  perm_r_3: { ...PERM_BASE, blackBleed: false, cardNameY: 58.1, cardTypeY: 62.3, permanentTextY: 72.85, permanentTextColor: "#000000", boxTop: 77.4, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false, compactNarrow: true },
  perm_r_4: { ...PERM_BASE, blackBleed: false, cardNameY: 51.2, cardTypeY: 55.45, permanentTextY: 64.4, permanentTextColor: "#000000", boxTop: 69, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  // Permanent Exalted (AX/OR non-Feat Constructions, e.g. Sanctuaire d'Hélios)
  perm_e_1: { ...PERM_BASE, blackBleed: false, cardNameY: 58.1, cardTypeY: 62.3, permanentTextY: 72.7, permanentTextColor: "#FFFFFF", boxTop: 77.4, boxBottom: 93.7, effectsColor: "#FFFFFF", hasEchoBox: false, bakedFugueLogo: true, compactNarrow: true },
  perm_e_2: { ...PERM_BASE, blackBleed: false, cardNameY: 51.2, cardTypeY: 55.45, permanentTextY: 64.4, permanentTextColor: "#FFFFFF", boxTop: 69, boxBottom: 93.7, effectsColor: "#FFFFFF", hasEchoBox: false, bakedFugueLogo: true },
  perm_e_3: { ...PERM_BASE, blackBleed: false, cardNameY: 58.1, cardTypeY: 62.3, permanentTextY: 72.7, permanentTextColor: "#FFFFFF", boxTop: 77.4, boxBottom: 93.7, effectsColor: "#FFFFFF", hasEchoBox: false, bakedFugueLogo: true, compactNarrow: true },
  perm_e_4: { ...PERM_BASE, blackBleed: false, cardNameY: 51.2, cardTypeY: 55.45, permanentTextY: 64.4, permanentTextColor: "#FFFFFF", boxTop: 69, boxBottom: 93.7, effectsColor: "#FFFFFF", hasEchoBox: false, bakedFugueLogo: true },
  // Expedition Permanent Common (uses OFFICIAL PERMANENT C T1-T4 frames + Gear/Wrench badge overlay)
  expperm_c_1: { ...EXPPERM_BASE, blackBleed: true, cardNameY: 51.2, cardTypeY: 55.45, permanentTextY: 64.4, permanentTextColor: "#000000", boxTop: 68.9, boxBottom: 81.5, effectsColor: "#000000", hasEchoBox: true },
  expperm_c_2: { ...EXPPERM_BASE, blackBleed: true, cardNameY: 43.9, cardTypeY: 48.1, permanentTextY: 57.3, permanentTextColor: "#000000", boxTop: 61.9, boxBottom: 81.5, effectsColor: "#000000", hasEchoBox: true },
  expperm_c_3: { ...EXPPERM_BASE, blackBleed: true, cardNameY: 58.1, cardTypeY: 62.3, permanentTextY: 72.85, permanentTextColor: "#000000", boxTop: 77.4, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false, compactNarrow: true },
  expperm_c_4: { ...EXPPERM_BASE, blackBleed: true, cardNameY: 51.2, cardTypeY: 55.45, permanentTextY: 64.4, permanentTextColor: "#000000", boxTop: 69, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  // Expedition Permanent Rare (uses OFFICIAL PERMANENT R T1-T4 frames + Gear/Wrench badge overlay)
  expperm_r_1: { ...EXPPERM_BASE, blackBleed: false, cardNameY: 51.2, cardTypeY: 55.45, permanentTextY: 64.4, permanentTextColor: "#000000", boxTop: 68.9, boxBottom: 81.5, effectsColor: "#000000", hasEchoBox: true },
  expperm_r_2: { ...EXPPERM_BASE, blackBleed: false, cardNameY: 43.9, cardTypeY: 48.1, permanentTextY: 57.3, permanentTextColor: "#000000", boxTop: 61.9, boxBottom: 81.5, effectsColor: "#000000", hasEchoBox: true },
  expperm_r_3: { ...EXPPERM_BASE, blackBleed: false, cardNameY: 58.1, cardTypeY: 62.3, permanentTextY: 72.85, permanentTextColor: "#000000", boxTop: 77.4, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false, compactNarrow: true },
  expperm_r_4: { ...EXPPERM_BASE, blackBleed: false, cardNameY: 51.2, cardTypeY: 55.45, permanentTextY: 64.4, permanentTextColor: "#000000", boxTop: 69, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  // Feats / Prouesses (uses OFFICIAL PROWESS C / R / R_F{F} / E T1-T2 frames)
  feat_c_1: { ...FEAT_BASE, blackBleed: true, cardNameY: 51.2, cardTypeY: 55.45, permanentTextY: 64.4, permanentTextColor: "#000000", boxTop: 68.9, effectsColor: "#000000" },
  feat_c_2: { ...FEAT_BASE, blackBleed: true, cardNameY: 43.9, cardTypeY: 48.1, permanentTextY: 57.3, permanentTextColor: "#000000", boxTop: 61.9, effectsColor: "#000000" },
  feat_r_1: { ...FEAT_BASE, blackBleed: false, cardNameY: 51.2, cardTypeY: 55.45, permanentTextY: 64.4, permanentTextColor: "#000000", boxTop: 68.9, effectsColor: "#000000" },
  feat_r_2: { ...FEAT_BASE, blackBleed: false, cardNameY: 43.9, cardTypeY: 48.1, permanentTextY: 57.3, permanentTextColor: "#000000", boxTop: 61.9, effectsColor: "#000000" },
  feat_r_oof_1: { ...FEAT_BASE, blackBleed: false, cardNameY: 51.2, cardTypeY: 55.45, permanentTextY: 64.4, permanentTextColor: "#000000", boxTop: 68.9, effectsColor: "#000000" },
  feat_r_oof_2: { ...FEAT_BASE, blackBleed: false, cardNameY: 43.9, cardTypeY: 48.1, permanentTextY: 57.3, permanentTextColor: "#000000", boxTop: 61.9, effectsColor: "#000000" },
  feat_e_1: { ...FEAT_BASE, blackBleed: false, cardNameY: 51.2, cardTypeY: 55.45, permanentTextY: 64.4, permanentTextColor: "#FFFFFF", boxTop: 68.9, effectsColor: "#FFFFFF" },
  feat_e_2: { ...FEAT_BASE, blackBleed: false, cardNameY: 43.9, cardTypeY: 48.1, permanentTextY: 57.3, permanentTextColor: "#FFFFFF", boxTop: 61.9, effectsColor: "#FFFFFF" },
  // Spell Common
  spell_c_1: { ...SPELL_BASE, blackBleed: true, boxTop: 61.2, boxBottom: 81.9, effectsColor: "#000000", hasEchoBox: true },
  spell_c_2: { ...SPELL_BASE, blackBleed: true, boxTop: 53.6, boxBottom: 81.9, effectsColor: "#000000", hasEchoBox: true },
  spell_c_3: { ...SPELL_BASE, blackBleed: true, boxTop: 69.2, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  spell_c_4: { ...SPELL_BASE, blackBleed: true, boxTop: 61.2, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  // Spell Rare
  spell_r_1: { ...SPELL_BASE, blackBleed: false, boxTop: 61.2, boxBottom: 81.9, effectsColor: "#000000", hasEchoBox: true },
  spell_r_2: { ...SPELL_BASE, blackBleed: false, boxTop: 53.6, boxBottom: 81.9, effectsColor: "#000000", hasEchoBox: true },
  spell_r_3: { ...SPELL_BASE, blackBleed: false, boxTop: 69.2, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  spell_r_4: { ...SPELL_BASE, blackBleed: false, boxTop: 61.2, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  // Spell Exalted (uses the Equinox ALT_{F}_E_FRAME_EXALTED_SPELL_T{1..4}.png)
  spell_e_1: { ...SPELL_BASE, blackBleed: false, boxTop: 61.4, boxBottom: 81.9, effectsColor: "#FFFFFF", hasEchoBox: true },
  spell_e_2: { ...SPELL_BASE, blackBleed: false, boxTop: 53.8, boxBottom: 81.9, effectsColor: "#FFFFFF", hasEchoBox: true },
  spell_e_3: { ...SPELL_BASE, blackBleed: false, boxTop: 69.1, boxBottom: 93.7, effectsColor: "#FFFFFF", hasEchoBox: false },
  spell_e_4: { ...SPELL_BASE, blackBleed: false, boxTop: 61.6, boxBottom: 93.7, effectsColor: "#FFFFFF", hasEchoBox: false },
  // Hero
  hero_c_1: { category: "hero", blackBleed: false, cardNameY: 8.75, cardTypeY: 13.35, showMainCost: false, showRecallCost: false, showBiomes: false, showHeroStats: true, effectsX: 8, boxTop: 68.4, boxBottom: 93.7, effectsColor: "#000000", hasEchoBox: false },
  // Tokens
  tok_c_1: { ...TOK_BASE, showRecallCost: false, showBiomes: true, boxTop: 80.2, maxEffectPx: 27, compactNarrow: true },
  tok_c_2: { ...TOK_BASE, showRecallCost: false, showBiomes: true, boxTop: 69.2 },
  tok_recall_1: { ...TOK_BASE, showRecallCost: true, showBiomes: true, boxTop: 80.2, maxEffectPx: 27, compactNarrow: true },
  tok_recall_2: { ...TOK_BASE, showRecallCost: true, showBiomes: true, boxTop: 69.2 },
  tok_perm: { ...TOK_PERM_BASE },
  tok_ne_1: { ...TOK_BASE, showRecallCost: false, showBiomes: true, boxTop: 80.2, maxEffectPx: 27, compactNarrow: true },
  tok_ne_2: { ...TOK_BASE, showRecallCost: false, showBiomes: true, boxTop: 69.2 },
  tok_mana: { ...TOK_BASE, showRecallCost: false, showBiomes: false, boxTop: 80.2, maxEffectPx: 27, compactNarrow: true },
  tok_ne_perm: { ...TOK_PERM_BASE }
};
function frameAssetPath(faction, frameType) {
  if (frameType === "tok_mana") {
    return "frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_MANA.png";
  }
  if (faction === "NE") {
    if (frameType === "tok_ne_perm" || frameType === "tok_perm") {
      return "frames/OFFICIAL/NE/ALT_NE_FRAME_TOKEN-PERMANENT.png";
    }
    if (frameType === "tok_ne_2" || frameType === "tok_c_2" || frameType === "tok_recall_2") {
      return "frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_T3.png";
    }
    if (frameType.startsWith("tok_")) {
      return "frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_T0.png";
    }
    faction = "AX";
  }
  const f = faction;
  const t = frameType.slice(-1);
  if (frameType.startsWith("char_c_")) return `frames/OFFICIAL/${f}/ALT_${f}_C_FRAME_CHARACTER_T${t}.png`;
  if (frameType.startsWith("char_r_")) return `frames/OFFICIAL/${f}/ALT_${f}_R_FRAME_CHARACTER_T${t}.png`;
  if (frameType.startsWith("char_u_")) return `frames/OFFICIAL/${f}/ALT_${f}_U_FRAME_CHARACTER_T${t}.png`;
  if (frameType.startsWith("char_e_")) return `frames/OFFICIAL/${f}/ALT_${f}_E_FRAME_EXALTED_CHARACTER_T${t}.png`;
  if (frameType.startsWith("perm_c_")) return `frames/OFFICIAL/${f}/ALT_${f}_C_FRAME_PERMANENT_T${t}.png`;
  if (frameType.startsWith("perm_r_")) return `frames/OFFICIAL/${f}/ALT_${f}_R_FRAME_PERMANENT_T${t}.png`;
  if (frameType.startsWith("perm_e_")) {
    if (f === "AX" || f === "OR") return `frames/OFFICIAL/${f}/ALT_${f}_E_FRAME_EXALTED_PERMANENT_T${t}.png`;
    return `frames/OFFICIAL/${f}/ALT_${f}_R_FRAME_PERMANENT_T${t}.png`;
  }
  if (frameType.startsWith("expperm_c_")) return `frames/OFFICIAL/${f}/ALT_${f}_C_FRAME_PERMANENT_T${t}.png`;
  if (frameType.startsWith("expperm_r_")) return `frames/OFFICIAL/${f}/ALT_${f}_R_FRAME_PERMANENT_T${t}.png`;
  if (frameType === "feat_c_1") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_C_T1.png`;
  if (frameType === "feat_c_2") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_C_T2.png`;
  if (frameType === "feat_r_1") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_R_T1.png`;
  if (frameType === "feat_r_2") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_R_T2.png`;
  if (frameType === "feat_r_oof_1") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_R_F${f}_T1.png`;
  if (frameType === "feat_r_oof_2") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_R_F${f}_T2.png`;
  if (frameType === "feat_e_1") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_E_T1.png`;
  if (frameType === "feat_e_2") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_PROWESS_E_T2.png`;
  if (frameType.startsWith("spell_c_")) return `frames/OFFICIAL/${f}/ALT_${f}_C_FRAME_SPELL_T${t}.png`;
  if (frameType.startsWith("spell_r_")) return `frames/OFFICIAL/${f}/ALT_${f}_R_FRAME_SPELL_T${t}.png`;
  if (frameType.startsWith("spell_e_")) return `frames/OFFICIAL/${f}/ALT_${f}_E_FRAME_EXALTED_SPELL_T${t}.png`;
  if (frameType === "hero_c_1") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_HERO.png`;
  if (frameType === "tok_c_1" || frameType === "tok_ne_1") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_TOKEN_T0.png`;
  if (frameType === "tok_c_2" || frameType === "tok_ne_2") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_TOKEN_T3.png`;
  if (frameType === "tok_recall_1") return `frames/OFFICIAL/${f}/ALT_${f}_C_FRAME_TOKEN_RECALL_T0.png`;
  if (frameType === "tok_recall_2") return `frames/OFFICIAL/${f}/ALT_${f}_C_FRAME_TOKEN_RECALL_T3.png`;
  if (frameType === "tok_perm" || frameType === "tok_ne_perm") return `frames/OFFICIAL/${f}/ALT_${f}_FRAME_TOKEN-PERMANENT.png`;
  return `frames/OFFICIAL/${f}/ALT_${f}_C_FRAME_CHARACTER_T1.png`;
}
function biomeVariants(values) {
  const nonZero = values.filter((v) => v > 0);
  const max = Math.max(...values);
  const min = nonZero.length ? Math.min(...nonZero) : null;
  const allNonZero = values.every((v) => v > 0);
  return values.map((v) => {
    if (v === 0) return "zero";
    if (v === max && values.filter((x) => x === max).length === 1 && nonZero.length >= 2) return "best";
    if (v === min && nonZero.filter((x) => x === min).length === 1 && allNonZero) return "small";
    return "normal";
  });
}
var BADGE_VARIANT_FILE = {
  zero: "ZERO",
  small: "SMALL",
  normal: "MID",
  best: "BIG"
};
var BIOME_SPECS = [
  { key: "forest", file: "FOREST", row: "f" },
  { key: "mountain", file: "MOUNTAIN", row: "m" },
  { key: "ocean", file: "OCEAN", row: "o" }
];
function collectorNumberOf(card, locale) {
  const explicit = card.collectorNumberFormatedId ?? card.collectorNumberFormatted;
  if (explicit) {
    const loc = locale?.trim().toUpperCase().slice(0, 2);
    if (loc && /^(EN|FR|ES|DE|IT)$/.test(loc) && /-(?:EN|FR|ES|DE|IT)$/i.test(explicit)) {
      return explicit.replace(/-(?:EN|FR|ES|DE|IT)$/i, `-${loc}`);
    }
    return explicit;
  }
  const ref = card.reference ?? "";
  const parts = ref.split("_");
  const collector = parts.length >= 6 ? parts.slice(3).join("-") : ref;
  const code = card.set?.code ?? "";
  return code ? `${code}-${collector}` : collector;
}
function typeLineOf(card, locale = "en") {
  const type = resolveLocalizedText(card.cardType?.name, locale);
  const subs = (card.cardSubTypes ?? []).map((s) => resolveLocalizedText(s.name, locale)).filter(Boolean).join(", ");
  if (subs) return type ? `${type} - ${subs}` : subs;
  if (cardTypeRef(card) === "HERO" && type) {
    const fName = card.faction?.name?.trim() || FACTION_CODE_TO_NAME[resolveFactionCode(card)];
    if (fName && !type.toLowerCase().includes(fName.toLowerCase())) {
      const short = locale.trim().toLowerCase().slice(0, 2);
      if (short === "en") return `${fName} ${type}`;
      if (short === "de") return `${fName}-${type}`;
      return `${type} ${fName}`;
    }
  }
  return type;
}
function artistNameOf(card) {
  if (card.artists?.length) {
    const names = card.artists.map((a) => a.name || a.nickName || "").filter(Boolean);
    if (names.length) return names.join(" - ");
  }
  if (typeof card.artist === "string") return card.artist;
  if (card.artist && typeof card.artist === "object") return card.artist.name ?? card.artist.nickName ?? "";
  return "";
}

// src/img-loader.ts
function resolveBlobOrUrl(source) {
  if (!source) return null;
  if (typeof source === "string") return { url: source, revoke: false };
  if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
    return { url: URL.createObjectURL(source), revoke: true };
  }
  return null;
}
function attachImgFallback(img, sources, onDone) {
  let idx = 0;
  let currentSrc = null;
  let done = false;
  let aborted = false;
  const clearHandlers = () => {
    img.onload = null;
    img.onerror = null;
  };
  const commit = (loadedSrc) => {
    if (done || aborted) return;
    done = true;
    clearHandlers();
    img.classList.remove("is-loading");
    if (loadedSrc === null) {
      img.classList.add("is-broken");
    } else {
      img.classList.remove("is-broken");
    }
    onDone?.(loadedSrc);
  };
  const finish = (loadedSrc) => {
    if (done || aborted) return;
    if (loadedSrc !== null && img.naturalWidth > 0 && typeof img.decode === "function") {
      void img.decode().catch(() => void 0).finally(() => commit(loadedSrc));
      return;
    }
    commit(loadedSrc);
  };
  const tryNext = () => {
    if (aborted) return;
    if (idx >= sources.length) {
      finish(null);
      return;
    }
    const next = sources[idx++];
    if (!next) {
      tryNext();
      return;
    }
    currentSrc = next;
    img.src = next;
    if (img.complete && img.naturalWidth > 0) {
      finish(currentSrc);
    }
  };
  img.onload = () => finish(currentSrc);
  img.onerror = () => {
    if (aborted) return;
    if (idx < sources.length) {
      tryNext();
    } else {
      finish(null);
    }
  };
  tryNext();
  return () => {
    aborted = true;
    clearHandlers();
  };
}
function resolveSetLogoChain(card, options, baseAssets) {
  const custom = resolveBlobOrUrl(options.setLogoSource);
  if (custom) {
    return {
      sources: [custom.url],
      customUrl: custom.url,
      revokeUrl: custom.revoke ? custom.url : void 0
    };
  }
  const communityLogo = communitySetLogoUrl(card.set, {
    cdnUrl: options.cdnUrl,
    communityCdnUrl: options.communityCdnUrl
  });
  const setRef = (card.set?.reference ?? setOfReference(card.reference ?? "")).toUpperCase();
  const sources = [];
  if (communityLogo) sources.push(communityLogo);
  if (setRef && OFFICIAL_SET_LOGOS.has(setRef)) {
    sources.push(`${baseAssets}/logos/${setRef}.svg`);
  }
  sources.push(`${baseAssets}/logos/Altered-Swirl.svg`);
  return { sources, customUrl: communityLogo };
}

// src/layout-fit.ts
var QR_CLEAR_TOP_PCT = 78.2;
var AVG_CHAR_WIDTH_EM = 0.48;
function cardCqw(px) {
  return `${(px / CARD_WIDTH * 100).toFixed(3)}cqw`;
}
function titleFontPx(text, isHero = false) {
  const len = text.length;
  if (isHero) {
    if (len >= 32) return 32;
    if (len >= 24) return 38;
    return 44;
  }
  if (len >= 34) return 26;
  if (len >= 26) return 30;
  return 34;
}
function typeFontPx(text, isHero = false) {
  const len = text.length;
  if (isHero && len < 22) return 31;
  if (len >= 42) return 21;
  if (len >= 36) return 23;
  if (len >= 31) return 25;
  return 28;
}
function permanentReminderFontPx(text) {
  const len = text.length;
  if (len >= 105) return 21;
  if (len >= 75) return 23;
  return 25;
}
function footerFontPx(text) {
  const len = text.length;
  if (len >= 60) return 16;
  if (len >= 50) return 18;
  return 20;
}
function estimateLinesHeightPct(lines, px, startPct, wideWidthPct, flavorStr = "") {
  const wideChars = Math.max(12, Math.floor(wideWidthPct / 100 * CARD_WIDTH / (px * AVG_CHAR_WIDTH_EM)));
  const narrowChars = Math.max(10, Math.floor(0.64 * CARD_WIDTH / (px * AVG_CHAR_WIDTH_EM)));
  const lineHeightPct = px * 1.2 / CARD_HEIGHT * 100;
  const paraGapPct = px * 0.22 / CARD_HEIGHT * 100;
  let y = startPct;
  lines.forEach((line, idx) => {
    const len = line.reduce((m, p) => m + (p.kind === "text" ? p.text.length : 2), 0);
    let remaining = Math.max(1, len);
    while (remaining > 0) {
      const cap = y + lineHeightPct <= QR_CLEAR_TOP_PCT ? wideChars : narrowChars;
      remaining -= cap;
      y += lineHeightPct;
    }
    if (idx < lines.length - 1) y += paraGapPct;
  });
  if (flavorStr) {
    const fPx = px * 0.92;
    const fLinePct = fPx * 1.18 / CARD_HEIGHT * 100;
    const fWide = Math.max(12, Math.floor(wideWidthPct / 100 * CARD_WIDTH / (fPx * AVG_CHAR_WIDTH_EM)));
    const fNarrow = Math.max(10, Math.floor(0.64 * CARD_WIDTH / (fPx * AVG_CHAR_WIDTH_EM)));
    if (lines.length > 0) {
      y += px * 0.85 / CARD_HEIGHT * 100;
    }
    let remaining = flavorStr.length;
    while (remaining > 0) {
      const cap = y + fLinePct <= QR_CLEAR_TOP_PCT ? fWide : fNarrow;
      remaining -= cap;
      y += fLinePct;
    }
  }
  return y - startPct;
}
function estimateFloatVpadCqw(lines, px, boxTop, boxBottom, wideWidthPct, flavorStr = "") {
  const boxH = Math.max(0, boxBottom - boxTop);
  const h0 = estimateLinesHeightPct(lines, px, boxTop, wideWidthPct, flavorStr);
  if (h0 >= boxH) return 0;
  const start1 = boxTop + (boxH - h0) / 2;
  const h1 = estimateLinesHeightPct(lines, px, start1, wideWidthPct, flavorStr);
  const padPct = Math.max(0, (boxH - h1) / 2);
  return padPct * (CARD_HEIGHT / CARD_WIDTH);
}
function fitFontPx(minPx, maxPx, fits) {
  if (fits(maxPx)) return maxPx;
  let lo = minPx;
  let hi = maxPx - 1;
  let best = minPx;
  while (lo <= hi) {
    const mid = lo + hi >> 1;
    if (fits(mid)) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}
function relayoutCardFace(params) {
  const { face, effectsEl, flavorEl, baseEffectPx, mainLineCount, isFlexEffects, echoEl, baseEchoPx, measure } = params;
  const faceWidth = measure ? measure.faceWidth() : face.clientWidth;
  if (!faceWidth) return;
  const boxHeight = (el) => measure ? measure.boxHeight(el) : el.clientHeight;
  const scrollH = (el) => measure ? measure.scrollHeight(el) : el.scrollHeight;
  const spanOf = (first, last) => measure ? measure.offsetSpan(first, last) : Math.max(0, last.offsetTop + last.offsetHeight - first.offsetTop);
  if (effectsEl && baseEffectPx > 0) {
    const boxH = boxHeight(effectsEl);
    if (boxH > 0) {
      let curPx = baseEffectPx;
      effectsEl.style.fontSize = cardCqw(curPx);
      const minMarginPx = Math.max(1, 0.6 / 100 * faceWidth);
      const flavorMarginPx = Math.max(2, 1.1 / 100 * faceWidth);
      if (isFlexEffects) {
        if (flavorEl) flavorEl.classList.add("is-hidden");
        curPx = fitFontPx(13, baseEffectPx, (px) => {
          effectsEl.style.fontSize = cardCqw(px);
          return scrollH(effectsEl) <= boxH + 1;
        });
        effectsEl.style.fontSize = cardCqw(curPx);
        if (flavorEl && (mainLineCount === 0 || curPx === baseEffectPx)) {
          flavorEl.classList.remove("is-hidden");
          const flexLines = Array.from(effectsEl.querySelectorAll(".ac-card-line"));
          const firstBlock = flexLines[0] ?? flavorEl;
          const contentSpan = spanOf(firstBlock, flavorEl);
          const overflows = scrollH(effectsEl) > boxH + 1 || contentSpan > 0 && contentSpan > boxH - flavorMarginPx;
          if (overflows) {
            if (mainLineCount === 0) {
              curPx = fitFontPx(14, curPx, (px) => {
                effectsEl.style.fontSize = cardCqw(px);
                return scrollH(effectsEl) <= boxH + 1 && flavorEl.offsetHeight <= boxH - minMarginPx;
              });
              effectsEl.style.fontSize = cardCqw(curPx);
            } else {
              flavorEl.classList.add("is-hidden");
            }
          }
        }
      } else {
        const vpad = effectsEl.querySelector(".ac-card-vpad");
        const lines = Array.from(effectsEl.querySelectorAll(".ac-card-line"));
        if (vpad && (lines.length > 0 || flavorEl)) {
          const measureBlocks = (includeFlavor) => {
            const first = lines[0] ?? (includeFlavor ? flavorEl : null);
            const last = includeFlavor && flavorEl ? flavorEl : lines[lines.length - 1];
            if (!first || !last) return 0;
            return spanOf(first, last);
          };
          if (flavorEl) flavorEl.classList.add("is-hidden");
          vpad.style.height = "0px";
          if (lines.length > 0) {
            curPx = fitFontPx(13, baseEffectPx, (px) => {
              effectsEl.style.fontSize = cardCqw(px);
              return measureBlocks(false) <= boxH - minMarginPx;
            });
            effectsEl.style.fontSize = cardCqw(curPx);
          }
          let showFlavor = false;
          if (flavorEl && (lines.length === 0 || curPx === baseEffectPx)) {
            flavorEl.classList.remove("is-hidden");
            if (lines.length === 0) {
              curPx = fitFontPx(14, curPx, (px) => {
                effectsEl.style.fontSize = cardCqw(px);
                return measureBlocks(true) <= boxH - minMarginPx;
              });
              effectsEl.style.fontSize = cardCqw(curPx);
              showFlavor = true;
            } else if (measureBlocks(true) <= boxH - flavorMarginPx) {
              showFlavor = true;
            } else {
              flavorEl.classList.add("is-hidden");
            }
          }
          const centerVisible = (withFlavor) => {
            const opticalBiasPx = 0.15 / 100 * faceWidth;
            vpad.style.height = "0px";
            let prevSpan = measureBlocks(withFlavor);
            let pad = Math.max(0, Math.min(boxH - prevSpan, (boxH - prevSpan) / 2 + opticalBiasPx));
            for (let iter = 0; iter < 5; iter++) {
              vpad.style.height = `${pad.toFixed(1)}px`;
              const nextSpan = measureBlocks(withFlavor);
              const target = Math.max(0, Math.min(boxH - nextSpan, (boxH - nextSpan) / 2 + opticalBiasPx));
              if (Math.abs(target - pad) < 0.8) {
                pad = target;
                break;
              }
              if (nextSpan > boxH) {
                pad = Math.max(0, pad / 2);
              } else if (Math.abs(nextSpan - prevSpan) < 1) {
                pad = target;
              } else {
                pad = (pad + target) / 2;
              }
              prevSpan = nextSpan;
            }
            vpad.style.height = `${pad.toFixed(1)}px`;
            const finalSpan = measureBlocks(withFlavor);
            if (withFlavor && lines.length > 0 && finalSpan > boxH - minMarginPx) {
              return false;
            }
            if (pad + finalSpan > boxH) {
              pad = Math.max(0, boxH - finalSpan);
            }
            vpad.style.height = `${(pad / faceWidth * 100).toFixed(3)}cqw`;
            return true;
          };
          if (!centerVisible(showFlavor) && flavorEl) {
            flavorEl.classList.add("is-hidden");
            centerVisible(false);
          }
        }
      }
    }
  }
  if (echoEl && baseEchoPx > 0) {
    const echoH = boxHeight(echoEl);
    if (echoH > 0) {
      const curEchoPx = fitFontPx(10, baseEchoPx, (px) => {
        echoEl.style.fontSize = cardCqw(px);
        return scrollH(echoEl) <= echoH + 1;
      });
      echoEl.style.fontSize = cardCqw(curEchoPx);
    }
  }
}

// src/qr.ts
import qrcode from "qrcode-generator";
var QR_M_BYTES = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213];
var QR_CACHE_MAX = 500;
var utf8Encoder = new TextEncoder();
var EMPTY_QR = { size: 0, path: "" };
function qrVersion(text) {
  const bytes = utf8Encoder.encode(text).length;
  const i = QR_M_BYTES.findIndex((max) => bytes + 3 <= max);
  return i === -1 ? 10 : i + 1;
}
var qrCache = new LruMap(QR_CACHE_MAX);
function qrModules(payload) {
  const hit = qrCache.get(payload);
  if (hit) return hit;
  let code;
  try {
    code = qrcode(qrVersion(payload), "M");
    code.addData(payload);
    code.make();
  } catch {
    return EMPTY_QR;
  }
  const n = code.getModuleCount();
  let path = "";
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!code.isDark(r, c)) {
        c++;
        continue;
      }
      const start = c;
      while (c < n && code.isDark(r, c)) c++;
      path += `M${start} ${r}h${c - start}v1H${start}z`;
    }
  }
  const value = { size: n, path };
  qrCache.set(payload, value);
  return value;
}
var NONCE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
function makeQrNonce(len = 10) {
  const n = Math.max(0, len | 0);
  if (n === 0) return "";
  let out = "";
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const buf = new Uint32Array(n);
    crypto.getRandomValues(buf);
    for (let i = 0; i < n; i++) out += NONCE_CHARS[buf[i] % NONCE_CHARS.length];
  } else {
    for (let i = 0; i < n; i++) out += NONCE_CHARS[Math.floor(Math.random() * NONCE_CHARS.length)];
  }
  return out;
}
function buildQrPayload(reference, rarityRef, withNonce = false) {
  if (!withNonce || rarityRef.toUpperCase() === "UNIQUE") return reference;
  return `${reference}-${makeQrNonce(10)}`;
}

// src/official-gold.ts
var OFFICIAL_GOLD = "101657x:1z,26 104xcou:1y,2s 105mfqe:m,1f,1x,2i 108e79m: 10b8oi6:17,1b,1p,1x 10cpe8i:o,t,x,17 10gb2wm:0,w 10gc50w:0,1s 10hzcko: 10j5mwm:s,1g 10khrlz:q,1z 10kv9uc:3,f 10tx45j:w,17 10uijzv:3,1f 10vfh4c:b,1l,1s,2n 10xf5ll:12,1f 10ztoe4: 110umru:14,1y 112k7xt:d,1b 113t66q:1b,1w 117qsxa:3,k,y,1h,1n,1z 1198xgv:l,17 119kthv:3k,4r 11a1wsa:5,e,j,2e 11dwwf1:3,i 11gntxa:x,26 11l00d8:1,j 11mrika:9,11,1l,1z 11p470t:y,1n 11pufrq:3,2x 11q06df:3,28 11qhzwy:p,1j,1k,20 11utpn6:e,u 11xyfaa:3,14 11yqrcc:19,2a 1201k12:a,1i,1w,2b 121z2ug:0,3,x,2f 122uras:3,o 1244zqe:0,3,g,r,w,1c 124b6ua:17,1m 125dydo:9,n 128khe8:10,26 128ubpy:1b,2i 129a1ig:z,1g 129nt8k:0,x,1f,1x 129tuyu:j,z 129vsvy:0,b 12d9yhu:26,4j 12iyufo:25,4s 12jg34e:0,u,19,1l 12juvss:3,q 12meihw:4,1k 12mkbql:0,3,x,29 12n27rh:19,1i 12po5xi:b,u 12r6sey:i,1p 12rrkqe:z,1g 12vf488:z,1n 12vl7ls:3,h 12vq2jz:f,19 12xhqsk:1e,2h 1304qaj:0,1h 131amu5:1m,2c 132ljaj:b,k 134uz2v:i,15,1k,2b 135yw79:f,n 136yab2:1t,37 138za3f:d,r 1391bip:4,p,26,2x 13b6it0:d,r 13c81a8:4,8,s,v,w,1b 13cajlw:8,i,o,12 13dpeso:3,t 13dv7lc:9,11 13l534u:10,2o 13mceof:1,q 13nqzxy:n,10 13preju:3,1d,22,2c 13pz6xj:17,1t 13qdrur:15,1h 13s5llu:r,10 13vnexn:c,p 1403afp:26,2d,2l,2z 141b8ai:1i,1s,1v,2g 1447dfz:7,3e 144h2ph: 145124i:q,20 1459s8u:0,3,b,i 146kijd:1,k 148nhme:7,h,n,1y 14atom7:1k,2h 14b8cds:i,r 14bbyjf:f,12,1d,1n 14m2918:9,q 14n82x9:11,1m 14ndlgr:1b,1h 14nf0xm:h,18,21,2f 14onlnj:1f,2h 14rzwfh:1n,2c 14xwdey:5,g 14xxe9t:i,z 14y3t5f:1,q 1509jrj:d,i 150h8ww:4,6 151lgz5:b,v 152n7ur:x,1j 1548oor:3,k,18,1k 154goy1:17,1h 1560tfm:0,9,12,1d 15743f2:i,11 157dwty:z,1j 158mzb3:g,18 15ccc0e:5,i 15d6zxl:12,1h 15hhjn1:p,x 15k0pfc: 15k9e4c:e,n,27,2i 15ok651:j,1p,2s,3d 15ooxj7:3,m 15qipbt:14,1l,1q,30 15qwgq0:12,1k 15tz2jf:3,c 15w8bhu:d,k 15y08n2:0,c,l,1l 15ycp3d:3,u 15yrcq9:3,k 15zkmap:13,1n 1609lvf:0,3 162xlax:0,j 1631phz:c,l,17,1j 165kow1:o,y 165pluk:0,1j,3l,4j 16abagz:l,1j 16bjijc:c,p 16coiih:9,1b 16eo4kh:0,2e 16hr5l1:1,o 16m12bz: 16mwynr:r,1o 16r7cby:1h,2a 16sb4op:9,d 16tojvr:11,1r 16wqykk:3,10 16xsxzu:t,1r 16z3bs9:1,h 16zdu6m:1i,1l 16ze5f:1d,1w,22,3e 16zixu1:0,s 1705ub5:1d,20 170z3p8:16,1o 178inpe:b,k 178r8z2:1c,1x 179r5zq:11,1n 179upxs:0,1j 17cv30w:3,o 17g9wo8:s,12 17grxej:x,1q 17kqecw:e,h,1c,1f 17l1s9b:v,1n 17msmi9:11,1d 17qi57x: 17rok9e:p,1a 17t9s1r:0,1o,29,2h 17u26hg:1m,2a 17uzx1k:3,t 180blps: 181vvjq:y,1l 182hjeb:c,f,o,1f 182pyji:1d,31 184y0g1:1,j 186m74c:h,1r,2t,3g 186n2y6:k,v 186qq97:0,i 187fuos:2s,2z 189dqrg:25,2o 18a4flp:3,a 18afkee:3,k 18b0a7q:v,23 18dle5c:c,k 18dlggm:7,i 18dsfpm:8,f 18e4nv0:3,1n 18ffayn:9,e,l,15,16,1d 18gmg8w:0,c,14,1b 18iyqof:e,m 18j0qtr:j,u 18kwu9q:3,20 18ldgna:i,1n,39,3s 18mjsc9:1,l 18oodb3:0,18 18qp0uv:x,20 18qr3n7:20,2g 18tg6hg:0,z 18v3x02:3,h 18wo667:g,l 18xir1a:m,10 18xn90h:y,1l 18yzqaf:0,18 18z006f:1d,1w 18zpgu6:6,19 18zto7b:0,f 190xetp:0,l 195tst7:0,1w 199taow:b,r 19bgcgf:21,26,2a,2j 19cbe7a:1v,20,23,2d 19cncsj:o,1f 19cqv77:0,r 19cwl5y:d,1l 19dqgn5:3,k 19dzs3x:3,1p 19i36ff:t,12 19jei64:3,1r,2i,2r 19m3joy:4,1s 19mooca:1b,1n 19p9wsk:n,t,11,18 19piij:f,o 19rpvl5:v,1e 19t3pps:4,e,i,15,1g,1o 19u2qbg:0,l 19z8fby:x,1c 1a62on5: 1a77fms:j,z 1a7j8kg:3b,4a 1a7w313:i,s,1v,28 1a94q5x:3,1a 1a9zps3:3,16 1aa6guv: 1aan2we:b,i,l,1y 1abp7er:e,m,q,1k 1abwyau:5,j 1ael2oa:n,u 1ah5b0e:0,1h 1ajdk9o:1k,20 1aks0sr:b,j 1alicpf:u,1a 1apscor:3,1r 1aq1lxg:b,g 1arish6:18,1e 1arp3jl:3,d 1atunzk:0,p 1auouge:n,1q 1awc7c5:x,2d 1az9tsa:0,3,n,1i 1azj589:1b,21 1b05da7:m,10 1b06lke:0,1r 1b0bkq3:a,r 1b25cbw:1f,22 1b2qvif:0,4,m,16 1b2u5bs:4,7,1m,1u 1b579n8:3,u,1g,2z 1b6l7xq:3,1y 1b76cdn:0,10 1b895k7:3,b 1b8g1e8:1m,1z 1b9tc1l:3,j 1bal7uf:e,o,1j,20 1bam6re:5,e,g,n 1bayovy:t,14 1be7q1y:6,9,g,10 1bf4ru9:1d,1r,2r,3i 1bfdbtc:a,f 1bgoauw:0,7 1bhojr1:3,11 1bj46zj:b,18 1bqdy6k:0,b 1bqlvv4:1,19 1br2tvw:0,f,1c,1y 1bu5kop:3,y 1bwko4n:1c,1p 1bx27qx:k,v 1bz9zp9:19,1k 1c05oax: 1c06gil: 1c0kevl:b,1v 1c10s9f:d,10 1c243le:19,1s 1c4rs8j:6,13 1c4twau:3,21 1c50an8:0,1j 1c65o5n:18,1f 1c7acm7:0,6,j,w,1h,20 1c81usb:t,12,28,2j 1c9lauu:18,1q 1cdcjhy:y,26 1ceqgfv:f,l 1cewfdm:c,j 1cfa9nu:4,q,r,1f 1cg03ia:j,x 1cgouds:i,w,2h,2w 1ch04ld:q,y 1ci3q3z:3,y 1ckuys1:1b,1p 1cmiqw5:28,2w 1cn9t6z:k,24 1co68ru:1,l 1cppd27:e,1a 1cptkjq:18,1h 1cpuzeb:j,12 1cqzgam:q,1b 1cqzi59:0,20 1crsexe: 1ct0uvn:0,j 1ct2smo:c,r 1cvb94q:0,e 1cxh873:3,2i 1d2t5xy:1o,2a 1d2xt5g: 1d4zia6:v,y 1d6crzg:11,1d 1d6dhi6:10,18 1d6dpt4:i,r,1d,1r 1d8d1rl:7,p,u,17 1d9ob1x:9,o 1dala87:1,n 1db0qp9:9,d,m,u 1dbak03:3,12 1dbrmjj:0,w 1ddukum:24,2i 1deow1c:d,r 1dev5xc:0,1m,27,2f 1dh8h8z: 1djyjzf:3,v 1dksmvo:12,18 1dn0ll4:r,23 1dodkbo:b,k 1dowqqv:o,1s 1dryr18:1m,29 1dslli0:d,u 1e1ctbb:d,n 1e1pb7:y,26 1e1tq5j:d,l 1e2zrhq:r,1f 1e3db60: 1e3fcjv:0,15 1e4hzy6: 1e6l1b4: 1e8kdau:4,p,1h,1v 1e8tyjt:6,17 1eauuu1:g,n,1u,21 1eb8asd:0,v 1ee9k88:17,1x 1ehwnk3:1p,2g 1eijwzc:e,1a,1i,1r 1eiokm1:d,l 1ejy44g:g,n,v,19 1ekjmvc:1,o 1eojinj:4,f,22,2d 1ertzj5:l,22 1esj10b:o,1g 1etfe14:0,15 1ev9g2e:0,p 1ew5967:6,d 1ewbjw9:0,22 1expyzi:h,1s 1eyqsa6:0,9,j,1y 1f1a2an:1h,1y 1f3psv8:4,c,1z,2a 1f4zgg1:3,15 1f5iqi8:2i,2y 1f6q8nw:0,19 1f75miu:n,1o 1f7c22r:a,q 1f7cijh:1f,1p,2d,2w 1fc33pg:23,27 1fg56ip:u,19 1fgufb2:3,1a 1fjnsdh:1,r 1flo6tb:2,h 1fo086p:1u,2h 1foacm7:b,o 1fqjkw:3,f 1fs2y4o:1t,2e 1fsqns2:4,b,z,1c 1fuvvmd:1g,1n 1fv2pag:10,1i 1fvnhcp:u,19 1fvu3sj:18,1o 1fwyr5q:0,3,p,1e 1fx4zy:3,c 1fxgs23:16,2f 1fzbvtt:0,1e 1g291hx:1j,1x 1g33pb2:21,2u 1g3fxhe:3,1m,2d,2m 1g3u9o:4,b,w,1a 1g63z65:22,2f 1gabr42:4,z 1gahls4:0,r 1gchh34:0,l 1gea6ej: 1gei9r9:1l,1v 1gfxwuj:0,v,2d,2z 1gi0iza:3,o 1gipr6o:g,1i,2c,2w 1giuzt6:j,s 1gl9kkd:9,w 1gnlr83:3,v 1gs4yxt:g,q 1gwdstb:0,y 1gwk5nl:6,d,l,17,18,1f 1gxqhzg:c,g,1k,1y 1h07qs7:1c,1u 1h0qgsu:0,k 1h0qyjn:1l,24 1h1bxrg:1e,2f 1h391g3:13,1f 1h6c5ze:1j,24,2d,4c 1h6fu1j:1,17 1h7dg2v:j,q,1m,1t 1h7fzvs:y,1y 1hamemb:f,12,1f,1l 1hau79p:0,10 1hf8i75:0,3 1hjsu4x:f,t 1hmozyn:c,g,i,o 1hn63mz:1b,2c 1hq3ce1:2p,49 1hr24ge:0,1b 1htqty: 1hw3ldu:4,1d 1hxuqd9:0,3 1hxx0q0:l,u 1hy5h2n:m,1l 1hzt6ab:10,19 1i0fbj9:f,p,r,1r 1i2fvcb:8,i 1i4pjnd:0,4 1i73eet:e,k,1i,1r 1i79l3i:1w,34 1iex3v4:e,15,19,1e 1if77r9:1d,1l 1ifbf1e:26,2m 1ij8a4o:0,6 1ik0s9q:0,k 1ik3xef: 1iqc2dg:e,18,1d,1r 1iqlvie:l,22 1itgkaz:1,3 1j0t7e7:4,d 1j5487c:7,p,1h,20 1j6hm0q:19,1n,2x,3r 1jbd4g8:1,h 1jfbafe:s,2h 1jfojpj:c,1f 1jhuqc5:19,1y 1jjqvke:0,1o,2b,2p 1jmqruk:p,y,1g,1z 1jo6byv:j,1k 1jrf0uk:o,v 1juw9al:3,t 1jw6br0:3,b 1jwc6n7:2q,34 1jwu950:c,1e,1l,2d 1jy8el7:d,1l 1jytior:b,r 1k5vqe8:e,u 1k938sl:s,1d 1k9c3ri:0,a 1k9goal:1,s 1kbeiow:3,p,1e,1y 1kfqwlr:0,3,v,15 1kg504l:1d,1l 1kgierv:0,4 1kkcrek:3,v 1km8yez:1z,32 1kn480j:7,p,q,12 1kosis8:1n,27 1kpt2gu:i,1d,1l,1s 1kt6w0a: 1kvem2b:3,1f 1kwomxl:c,1d 1ky0tn6:4,1f,2s,2y,3p,49 1kzb2pq:3,14 1l00qi0:3,k,u,13 1l0g921: 1l3bbvx:n,11 1l3mtuf:3,1b 1l4v40k:11,1c,2d,2t 1l4yq8c: 1l5ionu:8,m,1j,2c 1l6ic9g:1q,22,2x,38 1la7dgv:1r,2a 1ldd3po:1m,3u 1ldtesf:16,2g 1lee9br:l,p,1d,1k 1lhryk1:1,o 1li4cr5:3,1c 1lj31q7:l,14 1ljcayx:1,b 1ljjput:m,16,17,1e 1lkdxj7:3,u,1g,2z 1lraqu:w,1e 1ltoi4s:3,1r 1lynewm:3,1q 1lzhct0:e,17 1lzmnte:0,r,18,1k 1m0keap:d,k 1m0vcw:11,1m 1m1m5pb:1g,2h 1m2k72h:g,p 1m2lmq9:13,1j 1m4142s:1n,1x 1m58pxx:0,15 1m7e86l:1n,1v,3u,4k 1m8j03j:1j,20 1mao63q: 1mapw8c:3,i 1mb47lr:e,19,1e,1r 1mcewv7:12,15 1mg4012:3,11 1mldjhf:3,p,1c,1s 1mn4i6d:x,1f 1mo23ib:4,7,29,2o 1moeww7:0,3,9,l 1mp35bw:b,y 1mpt57o:l,q,t,14 1mpuohc:17,2i 1ms9mfb: 1mu05ws:f,p,r,1r 1mvzbxr:3,f 1mxj28e: 1myloir:1j,1q 1mylvbc:1,l 1mz11dk:0,o 1n2rij1:18,1i 1n384ca:0,14 1n4rfmb:d,1p,32,3b,4f,52 1n52r3x:26,2e,2l,2p 1n5de9p:b,12 1n62ky9:x,1i 1n6f8oc:p,17 1n6p2e6:12,1b 1n71sc0:10,2a 1n7dipa:0,e 1n8adk:7,e 1nb6j91:m,18,1l,22 1nbr4dr:0,r 1nhyft8:f,17,1d,1k 1nir3fi: 1njr50d:2a,31 1nmjzon:1f,1y 1nmvonx:h,1m 1nn4sqa:1d,1u,39,3k 1nn4xcq:5,p 1noeyoh:j,13 1npoig4:1x,2b 1nqxi3q:1i,22 1nr5kyx:0,g 1nrbsf4:0,15 1ntg9cv:m,1w 1ntu0m9:11,1d,2e,2v 1nvf6st:4,w,1d,1p 1nw004z:4,u,27,30 1nxte5m:k,p,s,13 1o56wo0:17,1d 1o6ymgs:11,1e 1obn58p:f,13,1l,28 1obqddw:1g,1t 1odk48c:8,f,13,1t 1of30ct:0,r 1of35qw:5,c,e,n 1of48cs:u,2c 1of64an:29,2i 1ogn2a0:1c,26 1ognmn6:15,1d 1oisnyy:h,z 1ojp4ui:1,j 1ookvza:0,16 1ooy4yr:x,1k 1opu5uo:e,p 1oqd97h:1f,28 1os4glm:0,d 1ould8e:5,r,1v,28 1ox5fit:3,p 1oxr4ik:1u,2f 1oxuube:k,16 1oy1h89:3,11,1t,3k 1p0vtlw:1f,1o,1q,2a 1p1rs7s:0,9 1p1ufv4:g,13 1p1uytn:15,19,1b,1h 1p1wifq:k,2c 1p34wko:g,17 1p3btvv: 1p8jfx0:3,1a 1p9mvdf: 1p9nek8:a,1v 1pb01mx:0,3,2s,3b 1pb8sus:j,1z 1ph965y:22,2b 1pjer8u:o,1n 1po4gd1:e,o 1ppkt8v:a,1b 1pu7o2j:10,1j 1pwsosu:1i,2w 1q1j8hw:3,f,1a,1r 1q4jih7:w,26 1q4qhxv:t,14 1qb9lo0:j,t 1qd4s6b:w,1c 1qdm7or:t,w 1qdwgfo:7,l 1qera5m:1,j 1qewyqc:6,v 1qhfe2m:1u,2c 1qlfuhb:k,1n,2m,39 1qnihha:n,t,1x,27 1qnno66:0,n 1qre3ke:e,l,1a,1v 1qst9lx:8,v,21,33 1qtgtt0:27,2g 1qwe3ay:3,l,q,14,1n,1z 1qwidfh:0,l 1r17kio:g,1x 1r502p:y,1h 1r6nw7x:14,1l 1rbahtf:3,f 1rejw7f:4,b,1y,29 1rfnoq6:c,l,1e,23 1rg9yl0:0,4,s,1a 1rphdfh:z,15 1rq9pm8:1k,2b 1rqnfjf:0,e 1rrmzbl:v,18 1rtsq2h:0,3,13,1j 1ru9yjl: 1rvrk2b:6,a,17,2q 1rvup4s:z,15 1rvz8it:1e,21 1rzvaa4:7,q 1s3l9hc:i,q 1s3rnap:o,18 1s518s3:3,p 1s5i0hu:b,y 1s6auye:0,k 1s92324:0,1b 1sckzds:1,n 1sd2mu5:c,l 1sd8k45:0,15 1sexoy6:0,h 1sfe3ju:u,1c 1sfffhu: 1sgm001:6,e,g,q 1shzpup:l,17 1sk8mba:0,1m,27,2f 1slrafl:12,1j 1slsv0r:0,h,15,1d 1slz68p:f,n,1r,1z 1sp8x41:0,6 1spcvll:s,12,21,2i 1srjskb:7,s 1srnk4j:1h,23 1ss83uo:3,1h 1su0tjj:1n,2d 1suhj6i:3,9,1n,1u 1sum0ne:3,h,1n,26 1sy4d12:0,1l 1sze3le:1d,1v 1t1jx39:0,3 1t2e8xg:0,z,2t,3l 1t2ya3w:j,1g 1t6g2ge:13,19 1t6p8ej:3,2h 1t95cbf:1r,1u 1tf4d7c:f,p,r,1r 1tf5lg0:8,f 1tfx7pw:1c,1s 1tjut6t:17,28 1tl83t5:0,3,g,o 1tlc904:g,t 1tljqrc:17,1j 1tmzwz:4,23,3p,4g,4m,5g 1tqqw4:19,1l 1tt1w1i:3,28 1tx54vv:b,27 1tyapz9:3,k 1tzthoz:2c,2o 1u10rkq:f,j 1u1oswa:1x,2l 1u4c5wx:25,2r 1u6ciqk:i,y 1u6rqwf:1j,1m 1u7mp2f: 1u7t1fd:1f,1y 1u956mf:1,g 1ubr3tu:6,h 1ud4m2l:3,h 1uevlpf:p,10 1uhbjcc:0,n 1ui3mry:0,u 1uj28d8:0,z 1upjzew:r,w 1urc1pf:j,16 1urpe3h:a,1v 1uspihx:11,14 1ut8vg8:3,2g 1utha4q:0,q 1utyl0l:4,1d 1ux9g3:0,1n 1uyqwjj:1h,25 1uzcb26:1a,1f 1v0886k:1g,24 1v4fh3d:0,3 1v7gvu5:d,r 1v95c6z:5,c,l,1t 1v9trgx: 1vc5osc:4,7 1vctd4a:1,t 1viaddx:3,1d 1viusch:i,p 1viyefe:b,21 1vjs1wq:k,16 1vkmkfb:3,1w 1vm9oru:0,e 1voj34q: 1vtnwl8:1e,1x 1vy86ss:n,u 1vzcr9r:3,29 1w0tnkx:h,y 1w0zhm4:0,v,24,2y 1w25h40:s,16 1w26rvt:c,12 1w4cdhz:s,12 1w6evf1:0,3,11,2q 1w6su7g:5,b,16,37 1wah5ki:3,x 1wbor1b: 1wc7fiq:n,1u 1wcc5f5:1f,3a 1wg7ek6:t,14 1wh7n1q:3,1n,2j,2n 1whjygg:g,q 1whn24w:0,h 1wjusn5:e,1q 1wl7qlj:1d,1r 1wmkp9d:1a,1y 1wmt398:h,1j,2i,3c 1wnna9h:0,3,20,2g 1wnr94u:3,f 1wod9xl:1,u 1wre86s:0,4 1wswwmt:1e,1u 1wtd6p3:1,t 1wth4wi:0,k,1l,24 1wy6uq8:l,u,28,2k 1x0snee:1l,20 1x1820e:t,1d 1x2cpfr:3,1p 1x38lgw:14,1k 1x4asps:0,l 1x4h6qw:d,l 1x71rqm: 1x72szk:6,a 1x8c0en:4,7,1w,2b 1xc8vx6:1m,29 1xdsp8r:1b,1i 1xha69m:3,n,1w,2m 1xim057:0,1g 1xnnf70:n,14 1xp8jkv:i,19 1xqvh1f:1q,48 1xr967:0,16 1xrtgmn:0,e 1xsbldl:k,19 1xv4srm:6,t,1l,20 1xvovdv:0,3 1xwivfa:11,22 1xx83fm:0,3,t,10 1y0ofr4:z,1j 1y1n3yh:0,d 1y39tce:d,m,1a,1x 1y3ywim:13,17 1y5vm47:22,2u 1y8ifnr:g,1m 1y8lcrt:d,28 1ya4188:0,1m 1ybn36q:1b,1u 1yex3gx:0,3 1yfa0nz:3,d,21,2f 1yfy996:7,1y 1yfzii3:1f,2e 1yhghk2:1f,1q,2h,32 1yirmnx: 1yje6f:4,m 1yjkna0:3v,5j 1yr2bmw:1r,2d 1ytvuhe:8,p 1yv2tmx:2f,2m 1yvhimu: 1yx6c6m:a,q 1yyj49q:q,x,18,1n 1yyz06q:l,1t 1yzg3s6:3,12 1z06z2i:v,17 26fwam:l,10 27s7lo:t,1a 290l4j:e,x 2a9pqm:k,t 2ac8fn:26,2t 2bfejs:a,17 2brdti:1c,1i 2cgd63:1i,1x 2ffa5z:3,m 2k7e9d:3,u 2l3ca4:1g,25 2lmy1g:17,1r 2nu73d:0,l 2ov8nq:x,2i 2tpw6r:3,d 2uhmf3:0,1q 2uph82:1q,1w 2uywst:15,1g 2ve4qp:1f,1s 2xivg9:k,y 2y4pec:0,3,t,14,17,1l 2ylb8i: 30w78a:3,9 31dv1v:e,h 31m9fs:k,y 31qh2t:f,l 32xgoj:f,o,q,1t 33v04h:q,t,1x,21 34mwim:0,v 3aoddz:6,d,p,15,16,1a 3apwxa:6,r 3ave9r:16,1a 3dvibc:1j,1s 3hb4bd:25,2l 3l4rzh:0,17 3le5yc:k,1t 3oxyoo:3,g 3pmfgc:2b,3v 3qh5qh:0,d 3waixf:2s,3b 3zx8j5:3,e 40hnql:m,z 42kkku:n,19,1a,1h 42zytl:1d,1p 43tdso:0,1a 45257j:z,1a 48s5jx:e,m,q,1k 4bwt28:4,18,24,2r 4cgafb:3,p 4dol99:5,j 4ej5y7:j,o,q,10 4hemxf:d,i 4jx1s8:18,23 4k6k43: 4l7iis:n,17 4l8f79:1c,1q 4lbmln:6,s 4m8j9m:3,b 4mohd9:1h,2i 4nbxwt:3,1j 4rnpkb:a,n 4s64av:a,k 4t1fcf:d,16 4tjb50:3,2r 4vbq4t:3,d 4wvpi8:8,n 522400:1c,22 5405ce:1j,2a 562krx:8,1n 59mxng:5,r 59ydby:y,26 5bql8l:0,m 5c53cz:6,o,19,1o 5chvzp:d,v 5f5hku:0,r 5g2dme:0,1l 5grub7:1g,21,39,3n 5gxv0j:1,o 5j2jo3:1z,26 5jfg2t: 5kjjv8:0,r 5klzz7:0,e,18,1w 5ls4y7:1b,1v,20,3f 5oyf6z:l,1n 5pmjjs:h,1b 5s8qsx:4,b,17,2x 5sofoo:d,2k 5t4h8:3,p 5u1yg6:1l,25 5v3pie:0,o 5xdyk9:c,k,o,w 5y9ijc:0,1m,27,2f 624pbi:3,29 625xme:g,p 62tfez:1a,20 667r6f:17,1d 696q5g:c,12 69h0lr:d,1j 6c2ns8:r,1c 6e7j1t:1r,2j 6g3b40:l,s 6iyqvk:l,1z 6kbaju:r,1k,2p,35 6kfnh6:k,q,1y,27 6kimoh:0,n,12,1c 6mahe2:1n,21 6pw5d3:0,3 6qfs61:14,1q 6qhnto:a,s 6qoegi:e,1f,1g,1u 6rde27:u,1z 6t45po:1f,1q 6tcf1a: 6tz2vn:h,m,v,13 6v18pb:16,28 6w88ln:j,o 6we3fe:1g,22,3l,3w 6y6ybp:7,v,16,23 6yjo1t: 6yzqan:o,18 6z7fsz:i,1j 7310di: 75ey6i:1o,3o 77rl92:3,1d 77y85t:4,7 79ekm3:13,1i 79jpiy:h,10 7c1nin:0,4,v,1p 7dxqid:a,r,1d,1r 7ey9qi:3,1c,20,27 7fcr32:j,s 7hm694:18,1m 7i79nr:17,1b 7j3udx:3,17,1p,1w 7jq2tt:0,1c 7leum1:a,j 7m0kuk:q,1c 7nw6lx: 7omu38:1t,25 7pih28:1p,2r 7rddcu:f,o 7tg0j9:2,c 7vjiz4:1,k 7z3g4l:y,1m 80glg3:3,b,2f,2t 81qldv:1,k 81tvsi:0,3 81w8fn:1,12 82t0y:g,12 83notl:5,9 83y09w:0,m 84zdp2:3,27 86iwej:3,1f,1x,24 87x40y:9,r 88tk27:11,1a 891q7p:f,m,p,w 89rmos:0,i,1k,2d 8cxsim:x,1r 8d4ay8:13,1c,1g,1x 8hv3pj:1,o 8ij2qo:0,c 8ks79c: 8msihi:1r,2b 8pfg56:6,e,j,1z 8pmi0u: 8r29wr:21,2e 8y9ua0:n,13 8yx1g1:1,3 904nh8:18,1q 90lwg3:2,7 922s4g: 93mgz:t,10,18,1g 96197y:z,2j 98s5k8:4,f,22,2d 99v5wb:r,12 9a10oq: 9av80d:1r,21 9bwrpc:6,a 9dpcpm:f,10 9fmfui:n,1m 9gubnd:15,2t 9imvyv:1i,28 9iwmhq:u,14 9srucs:1d,1x,21,3f 9t1vy5:0,r 9tgxxr:0,m,1s,2a 9u6345:8,v,1z,2i 9vkxz9:25,2e 9xbuwn:4,1k a24wil: a3ep2n:16,1n a7zfae:0,10 ad6rym:9,1t aigfyz:k,n ajc426:p,w ala2vo:5,b aoseh4:1m,27 aott08:x,1c apkz6q:j,12 av01os:1k,21 axgmiy:h,10,11,18 ay0y2b: azodg:y,1n azp2a7:15,2d b0b8fu:3,16 b3ivxs:1l,1o b3npw3:1g,1x b6gy5q:f,1k b6nj1t:11,1j b7k3e7:f,j,p,t b92sdl:j,v bcqkov: bdk6f1:13,1f,2y,3l bemr07:3,3q bg5jcd:3,13 bg73kh:0,14 bhe7a0:0,c bhhmb6:5,d,s,11 bhig4b:i,p bj6exh:i,1a bjklso:0,l bjl32: bk2ihk:c,14,1k,29 blusy:y,2s bmiu6s:l,u bpwi7o:n,1p bpycaa:0,c bqf568:12,25 bqht6m:6,d brbvo5:d,v bs3zd6:3,12 bsxk81:x,1u bwvxqe: byrvqx:z,1m c09a5:6,y c2hy9z:3,l c2qj6u:1b,1g,1i,1p c4qphn:e,l c7u17e:13,1t cbezpl:17,1b cgmkzc:0,9 cjttmv:d,l ckznco:3,9,1x,26 cl5rfn:s,1j cm8di3:2q,30 cmmttu:5,d,p,11 cncehk:h,s,1o,1s cnpgli:1d,1s cojrz:q,14 cox063:l,y cq09cs:k,y,27,2i crw3aa:3,1p,2d,2k cs0r2g:2z,3d cvul7v:6,j cvvl0o:4,a,f,y,z,16 cwlk21:1b,1r cwr5ei:v,15 cxemux:z,1i cyq0pc:k,v d0adrg:0,d,1b,1n d0fin2:0,4,s,19 d0xro6: d2lgcl:g,12 d3giph:s,2x d84ovy:1s,2a dcnlwq:0,3,8,g dcsrqn:3,t deskte:x,18,2c,2o df5pir:8,i,q,2c dh6ugi:1,o dhqgov:0,e dk71kj:3,2z dkek7z:3,l,t,1c,1o,20 dko5hn:b,19 dlox9:0,j dnm3qk:7,p,10,1d dqa6pa:0,3,s,z dtz2u9:19,1j dv5ews:i,23 dv5qu6:12,1r dwsmi9:2u,33 dyca5f:3,g,1q,2d dydydo:0,5,c,1a dyjvk5:0,m dzm5lj:i,t dzovcv:4,7,25,2f e0b8pe:1f,23 e10h6f:9,2x e16puj:1o,2s e7bcus:3,29 e7o0g9:1i,1l e80o7s:16,1l e8yg6f:18,1j e99dcx:e,p ebn6hn:1,r ecl9sd:2x,38 edt517:h,20 edt5mp:1,6 edu69w:0,e eegsdo:1,14 eh9jkb:o,11 eicftl:3,1u ejoig4:11,1d ekr5o6:f,1g en4o7y:0,1g eniom5:6,c eri18f:1,e evcpu7:3,d ew1eu7:0,1q ex9ax:5,e f4jbq4:1a,2l f5zwtm:1j,2b f7a2xq:0,3,k,u f7iro3:1a,1o,1r,2g f9jfal:e,n f9wa6f:1u,37 fabdnu: fesk1i:3,12 fhb6j1:y,26 fjtssb:15,1v fkf0ua: fn1y3l:1p,1y fn8r5u:0,6,9,18 fo7ys0:10,1e fqa2hz:0,4 frhs8t:0,j fsjwma:3,9 ftv1le:o,z fwbmql:14,1d fyzi8v:6,11,1p,26 g58ew4:3,h g9aylp:17,1o gah19l:k,26 gbevwq:18,1r gdj31v:p,x ge714l:1d,1g ggaca6:a,p,1c,1p ghmong:r,y giyvg0:0,f gkzx8f:s,1b gmr2le:m,t gneje8:0,n gogzg6:n,1k gvm6p2:p,19 gw0j25:f,l gw5yag:3,m gwdyxd:5,i gymvsm:11,1d gzxec8:4,1b h1byxu:12,1x h21b6x:1a,1s h25d1d:g,w,1d,1u h2l2t3:0,3,25,2l h9jyv2:3,7 ha8mp5: ham2qc:f,o,q,1t hdtnhi:9,x,1x,2b hepi3x:l,1a hgo82o:0,3,q,v hh9qne:7,10 hi81jg: hl516b:1d,1k,1l,1s hlvjup:5,d hpf1hv:10,1l hpztoy:g,p hqlj4s:0,3,14,1g,1k,29 hrfncz:3,l,1k,20 hsowq8:2b,3j humlww:t,15 hv0afc:u,1m hv3ifd:0,3,d,k hw13gw:9,k,1d,2a hwxv7h:1z,2o hx5ej5:1a,1g hylni8:3,7,1v,22 hziu2c:1,f i5phkf:6,o i6hs92:1,3 i8tm7x:n,t,11,1b i92fn6:1d,1k,1v,22 i9gj3w:1u,30 ibg5bn:12,1t icsecr:b,i,l,1y iein5x:3,c igxnrl:3,k ij3jcr:i,q,1s,20 ijna7s:20,2d ijqmj5:7,1f iju46k:a,1v,38,3f,4l,56 ikmxgo:z,18 ilql1v:i,14 ineyuy:e,1c inxk4t:q,20 iplkls:0,14,2x,3h iqfup3:5,p ir86ox:j,13 isi9ir:3,2c isybvy: itbj4z:z,1n ium0yh:1j,1m iuu3rl:17,24 iwwsh3:18,1s iy740g:2m,32 j16o8z:3,1k j1t8oy:5,f j2yy3x:3,12 j4xbgj:36,4f j5l9jb:29,3o j69vwp:p,2c j8yvhu:1,o j908jv:m,x,2a,2l j92ryw:p,s,25,28 jdfwb4:i,1o jerbdt: jfonlb:c,1t jjqeo3:o,y jnnshk:0,1a joiy0q:f,k jp082r:1a,21 jvnthv:x,1b,1l,1t jz972u:11,1k k2ulmw:0,n k3ugxd: k52rlo:1b,1l,1o,2f k8fwqn:a,1c kaq1zm:23,2g kb31nw:i,1f ke8pzp:12,1e kevlyh:2g,32 kexrrd:15,1c kfac64:r,17 khrlnz:4,e kjjazk: kjjkj3:0,z kknvya:j,s kl3qsy:0,1x km48lu:0,y kmi7yl:7,q ko906:g,10 korymz: ks2lks:o,25 l46hk6:l,13 l50fsn: l5ditf:3,q l5e55x:1r,1y l5znbn:c,39 l6z3hx:i,1d l9jp21:d,t ld2bhk:c,11 lgtts:m,w lh4taf:t,1n ljikbq:0,1s lmtzn8: lpah1e:h,l,1j,1s lrnzr8:3,d lt4789:w,19 ltilir:1i,21 lui4xd:l,1h lwa94l:3,e lwq5yd:7,b m03kiw:0,9 m08cyj:0,3 m29xku:1t,1y,21,2b m344j9:16,1t m3ms3i:14,1m m4gtv0:1,j m5eace:1u,20 m6kyfh:1h,2n md5aj8:4,l mebrqd: mfbr3z:5,j mfdt4d:3,d mhgtpu:0,v mianq1:1d,2d mifcme:3,7 mj59x2:g,n,q,x mme68w:1f,2c mmhmp8:4,7,1t,21 mnxmhe:c,s mnzdit:y,1o mp2zut:e,y mp5azf:e,13 mp5shn:v,19 mplrrv:3,m mr66e3:3,2i mr75dq:3,k,1c,1o mrgjuf:g,1j muvjpj:0,f mw2ztt:f,p,1b,1s mxffan: mxxzmh:t,17 mzn3yp:z,19 n2ygfd:1b,1f n8bqfa:3,t nb4v5o:s,2d ncoa7:8,o nd7sh9:k,21 neu4zc:1t,20,24,2b nie35h:3,9 nkfkpw:e,1h,30,39,49,4t nl25q5:a,j nptq75:0,3,1h,3h ns7o6c:m,t,21,2j ntfrpr:e,x nv3hws:16,24 nv8ihs:s,1e nxc1d1:d,18 nxru65:b,i,19,20 nxywys:m,18 ny5a7e:0,1r nz0h3w:h,1j,1p,1u o0lpfn:7,p,x,17 o0u81z:n,s,10,15 o11mut:h,l o2wwvr:q,16,17,1b o4jpuc:9,d,1e,2r o62ugd:1,18 oaelya:m,1l oahvjx:8,n od2at6:3,2f of3rk8:1f,1p oftjeg:j,1j,2r,37 og1t9b:r,1s,2x,3h ogv67x:9,2o oh64mp:a,x oi2gvh:9,1g ok79pi:t,16 ok7lc0:3,2l omk7fq:f,1p ooaphi:f,k opasgi:2z,3t orwv74:3,w oub0t6:3,1j,28,2i ox4cf5:a,h oxu88o:d,17 oy3yex:1b,1t,44,4j oy7eps:1f,1q p0n7vv:m,y p6liwz:h,15 p78xd8:0,n p8k68d:0,1n paqdha:3,i,13,1f pb3tyh:3,d pcna3p:3,t pd2n5p:i,n,r,y ph48l9:a,2l ph49af:b,x,y,1c pi3nrv: plcd8l:21,2e pmlmq9:19,1q pn5ghr:a,o,1l,28 pn7rx0:c,r pnvznx: prufja:1s,24 puma4i:1q,2x pxl6vb:0,1h pxvzvl:5,f q2k8hd:0,n,15,1l q34ro8:g,14 q9xv6p:1c,1m,2c,34 qdt0ki:a,h qjcf1x:4,1v qjpbf1:m,1i qke83x:1,j qla89p:t,17 qmdvxx:1,r qo81rq:p,11 qoyhu9:5,h qr52zk:6,l qrfxtd:2v,3f qs3tbg:m,w qt45xj: qtaqt3:d,z quaqix:0,a qvom3c:7,12 qx4ii7:3,17 qzfl44:0,4 r0mpj2:0,z,2t,3o r16zxb:2m,2z r21746:4,a,1b,33 r8n65f:1,o r9t89b:0,3,c,q rasoup:0,r raze0u:n,10 rd0wcw:9,k,18,20 rde4wn:g,j,1g,1j rh7cvd:h,q rhczdu: rlvy25:1h,1z rm06q5:3,u,1g,2z rm59rw:0,3,p,v rp33ci:f,o,q,1t rq78z5:b,k,29,2i s0eh6p:j,u s3jpkr:1j,27 s6ew8e:1i,1v s7cupq:h,o s7fvl4:3,o s82ewg:1j,20 s9erb5:b,13,22,2t sbca4j:0,3,14,1b sbfai5:k,1v sblikq:3m,4c sgn1ni:7,q,1b,1r sjcbpu:0,15 skaxr:14,1x sle177:3,1g,2c,2g slyzg8:o,13 slzpe9: sndngz:0,w sowsx8:g,r spijzq: sqb3yd:2p,3b ss1u0w:0,q suypj1:3,g svk466:j,p,w,11 svtciq:q,14 syc4d3:1i,2s syhgjl:1d,1w,2h,33 szwm0l:f,k,12,19 t0jclf:16,1k t35ww0:1b,1w t5u8l4:w,1t t6ysy5:1v,22,26,2d t98ncb: tb7o8w:t,13 tetzk1:1f,1y,2v,3p tj10bz: tjv1gp:j,q,1k,1r tk0qpo:1q,20 tky7b0:0,13 tlafaj:2a,2t tmtm83:0,1q tmxvb6:a,j tq8cdt:3,1c tqq2kp:i,s tsn7z8:3,e ttnkeb:k,u twf5q2:1o,43 tyjw2v:f,q,y,16 tzbs7u:0,1q tzbvo4:o,18 u2tkwo:3,u,1g,2z u6x9lt:1c,21 u9083u:1a,1o uc48tb:h,l udcyh2:14,1q uj4vcb:17,1h,1w,2j ujn6ml:0,c uquy34:4,1z ute13b:k,z uuj1qr:1k,1p,1r,20 uvqzkq:0,e v32e9h:1,3 v6hvr8:9,10 v7ugc1:23,2x v9hfu5:3,b v9xgvf:1z,2q vad69z:e,m,q,1k velyof:0,3,t,10 vg79pw:l,22 viqm81:4,m,1w,2f vjpv6a:i,p,1e,1o vk0mwq:x,1e vkflv3:1d,1w vkkyyb:0,o vkwvtn:14,1p vmauhw:8,19,1g,29 vnax9w:7,h,j,t voo8d2:1,k vq6btr:3,1f vrv4uw:0,4,x,1l vsvigc:v,19 vtb8ze:w,16 vu0s01:3,g vuqffv:10,29 vww71w:0,f vy60zm:0,1k vzkqdk:0,1u w0bi4t:0,n w2ezp8:6,9 w34q5t:i,1f w4buiy:y,25 w5exfv:1h,1q w61b0q:i,1c w6etvn:g,z w7j1q6:j,w w91cby:0,4,s,u we46qx:16,1n weqliq:0,3,g,n wevz54:g,1a wg318v:i,r wlmfgr:1l,1r,1t,1x wlwgm6:18,1p wplnvb:0,v wpxfis:0,m wsirom:10,23 wtfbqo:0,1n wtri58:p,10 wzn30a:v,19 x0106x:3,p x0fk9z:0,l x23buh:5,c x2n9so:1p,1s x5bn96:8,17,1d,23 x5cdo0:1t,2e x5xo7g:7,8 x6fx89:4,d,12,1i x70kp4:6,13,1k,21 x8sqcx:g,10,19,1p xacm4o:0,8 xd7hb0:1g,1q xig0tr:4,b xj0yjh:15,1f xjh6uw:3,t xnkttb:0,w xo04w1:5,c xoccz5:1,l xocm7j:i,2h xpnsdd:j,10 xqf40q:4,a,r,11 xrayi7:3,2k xryh2b:1f,36 xs8t38:17,1p xssf3c:1x,3f xtffz:3,g xxj6wx:0,a xxpqvj:b,i,l,1y y0b9g8:1y,27 y1g6i7:1d,1i y1ucln: y2j60y:24,33 y36zyi:o,z y3m0uu:l,1t y43qx2: y4avjl: y4jofe:3,m,14,1m y56b00:y,1g y80zmj:0,3,d,o y96kjr:1q,28 yabqdg:0,1f yc7jp9:p,10 ycp76n:3,t ycxdzp:3,l,1q,29 ye1m8a:4,e yegk7j:l,18 ygupd0:1d,22 ygvhok:15,1o yiy44n:1p,21 yj7mys:l,x yl7xj3:21,28,2c,2h ylos1s:9,i,10,1d yptver:0,c yqgtc2: yqmo4b:a,1p,20,2e yut9tw:1,r yx1wf6:l,15 yx6vg6:f,m,1n,23 yx8ubr:17,1o yzp9if:1z,39 z0j84a:14,1v z428ur:1a,2x z7cuxl:c,v,1f,1r z86onc:g,18 z8fs52:1t,20 zc5rls:1m,2n zfq2ln:1s,26 zg3wrb:1p,2q zg9vf1:1e,21 zhpb47:3,2a zhz4vv:3,o zialcz:1f,2m zixus5:1a,2f zknqqu:2b,35 zoxwdb:l,1a zp1zj5:i,n zrdgdd:5,h zsdqjw:c,u zssi9k:z,1k zv1b32:8,12,18,1x zwc0r5:a,f";

// src/rare-diff.ts
var MIN_FUZZY_LINE_RATIO = 0.35;
var HASH_WRAPPED_RE = /^#.+#$/;
var TOKEN_RE = /\[\[.*?\]\]|\[.*?\]|\{[A-Za-z0-9]\}|[^\s\[\]\{\}.,;:!?—•()]+|[.,;:!?—•()]+|\s+/g;
var LEADING_PREFIX_RE = /^\s*(\{[A-Za-z]\}|•|\[{1,2}(?:Completed|Accomplie|Completada|Vollbracht|Eseguita)\]{1,2})/i;
var PUNCT_ONLY_RE = /^[.,;:!?—]+$/;
var CLOSING_PUNCT_RE = /^[.!?,]+$/;
var KEYWORD_RE = /^\[.+\]$/;
var WORD_RE = /^\p{L}{4,}$/u;
var INFINITIVE_RE = /(?:er|ir|re)$/;
var IMPERATIVE_RE = /ez$/;
var MOVE_VERB_RE = /^(?:returns?|sends?|r?envoyez|r?envoyer|r?envoie|devuelve|envía|tornare|manda)$/;
var PLACE_RE = /^(?:reserve|réserve|reserva|riserva|hand|main|mano|deck|mazo|mazzo|mana)$/i;
var PLACE_LINK_RE = /^(?:to|en|dans|votre|a|la|in|die|nella)$/i;
var QUANTITY_RE = /^(?:\{[0-9x]\}|\d+\+?|one|two|three|four|five|six|seven|eight|nine|ten|un|une|deux|trois|quatre|cinq|sept|huit|neuf|dix|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|due|tre|quattro|cinque|sei|sette|otto|nove)$/i;
var QUANTITY_LINK_RE = /^(?:or|ou|o|oder|de|di|en|in)$/i;
var QUANTITY_BOUND_RE = /^(?:less|more|moins|plus|menos|más|weniger|mehr|meno|più)$/i;
function isRareDiffMarked(value) {
  return typeof value === "string" && HASH_WRAPPED_RE.test(value.trim());
}
function stripRareDiffMarker(value) {
  if (value === null || value === void 0) return "";
  return String(value).trim().replace(/^#(.+)#$/, "$1");
}
function numericStat(display, direct) {
  if (display !== void 0 && display !== null && display !== "") {
    const n = Number(stripRareDiffMarker(display));
    if (Number.isFinite(n)) return Math.round(n);
  }
  if (direct !== void 0 && direct !== null && Number.isFinite(Number(direct))) {
    return Math.round(Number(direct));
  }
  return null;
}
function resolveRareStatDiffs(card, commonCard) {
  if (resolveRarityRef(card) !== "RARE") {
    return { mainCost: false, recallCost: false, forest: false, mountain: false, ocean: false };
  }
  const statDiffs = (marked, rareVal, commonVal, nullMeansZero = false) => {
    if (marked) return true;
    if (!commonCard || rareVal === null) return false;
    const baseline = commonVal === null && nullMeansZero ? 0 : commonVal;
    return rareVal !== baseline;
  };
  const isCharacter = (card.cardType?.reference ?? "").trim().toUpperCase() === "CHARACTER";
  return {
    mainCost: statDiffs(
      isRareDiffMarked(card.displayCosts?.main),
      numericStat(card.displayCosts?.main, card.mainCost),
      commonCard ? numericStat(commonCard.displayCosts?.main, commonCard.mainCost) : null
    ),
    recallCost: statDiffs(
      isRareDiffMarked(card.displayCosts?.recall),
      numericStat(card.displayCosts?.recall, card.recallCost),
      commonCard ? numericStat(commonCard.displayCosts?.recall, commonCard.recallCost) : null
    ),
    forest: statDiffs(
      isRareDiffMarked(card.displayPowers?.forest),
      numericStat(card.displayPowers?.forest, card.forestPower),
      commonCard ? numericStat(commonCard.displayPowers?.forest, commonCard.forestPower) : null,
      isCharacter
    ),
    mountain: statDiffs(
      isRareDiffMarked(card.displayPowers?.mountain),
      numericStat(card.displayPowers?.mountain, card.mountainPower),
      commonCard ? numericStat(commonCard.displayPowers?.mountain, commonCard.mountainPower) : null,
      isCharacter
    ),
    ocean: statDiffs(
      isRareDiffMarked(card.displayPowers?.ocean),
      numericStat(card.displayPowers?.ocean, card.oceanPower),
      commonCard ? numericStat(commonCard.displayPowers?.ocean, commonCard.oceanPower) : null,
      isCharacter
    )
  };
}
function splitSlotLines(text) {
  if (!text?.trim()) return [];
  return splitEffectRawLines(text).map((line) => line.trim()).filter((line) => line.length > 0);
}
function stripReminders(text) {
  if (!text.trim()) return "";
  return splitReminderSegments(text).filter((seg) => !seg.isReminder).map((seg) => seg.text).join("").trim();
}
function splitReminderSegments(line) {
  const ranges = findReminderRanges(line);
  if (ranges.size === 0) return line ? [{ isReminder: false, text: line }] : [];
  const out = [];
  let pos = 0;
  for (const [openIdx, closeIdx] of [...ranges.entries()].sort((a, b) => a[0] - b[0])) {
    if (openIdx < pos) continue;
    if (openIdx > pos) out.push({ isReminder: false, text: line.slice(pos, openIdx) });
    out.push({ isReminder: true, text: line.slice(openIdx, closeIdx + 1) });
    pos = closeIdx + 1;
  }
  if (pos < line.length) out.push({ isReminder: false, text: line.slice(pos) });
  return out;
}
function isWhitespaceOnly(text) {
  return /^\s+$/.test(text);
}
function normalizeToken(token) {
  return token.replace(/\u00a0/g, " ").replace(/’/g, "'").toLowerCase();
}
function normalizePrefix(prefix) {
  return prefix.trim().replace(/^\[+|\]+$/g, "").toUpperCase();
}
function isSameWord(a, b) {
  if (a === b) return true;
  if (!WORD_RE.test(a) || !WORD_RE.test(b)) return false;
  if (IMPERATIVE_RE.test(a) && INFINITIVE_RE.test(b) || INFINITIVE_RE.test(a) && IMPERATIVE_RE.test(b)) return false;
  if (MOVE_VERB_RE.test(a) && MOVE_VERB_RE.test(b)) return true;
  let k = 0;
  while (k < a.length && k < b.length && a[k] === b[k]) k++;
  return k >= 4 && a.length - k <= 2 && b.length - k <= 2;
}
function nonSpaceNormTokens(body) {
  if (!body.trim()) return [];
  const out = [];
  for (const m of body.matchAll(TOKEN_RE)) {
    if (!isWhitespaceOnly(m[0])) out.push(normalizeToken(m[0]));
  }
  return out;
}
function lcsLength(a, b) {
  const dp = new Array(b.length + 1).fill(0);
  for (let i = 0; i < a.length; i++) {
    let prev = 0;
    for (let j = 0; j < b.length; j++) {
      const cur = dp[j + 1];
      dp[j + 1] = a[i] === b[j] ? prev + 1 : Math.max(dp[j + 1], dp[j]);
      prev = cur;
    }
  }
  return dp[b.length];
}
function wrapNonSpace(text) {
  let start = 0;
  while (start < text.length && /\s/.test(text[start])) start++;
  let end = text.length;
  while (end > start && /\s/.test(text[end - 1])) end--;
  if (start >= end) return text;
  return `${text.slice(0, start)}#${text.slice(start, end)}#${text.slice(end)}`;
}
function extendQuantities(words, indices, isDiff) {
  for (let pos = 0; pos < words.length; pos++) {
    if (!isDiff[indices[pos]] || !QUANTITY_RE.test(words[pos])) continue;
    if (pos > 0 && KEYWORD_RE.test(words[pos - 1])) isDiff[indices[pos - 1]] = true;
    const next = words[pos + 1];
    if (next === void 0) continue;
    if (QUANTITY_BOUND_RE.test(next)) {
      isDiff[indices[pos + 1]] = true;
    } else if (QUANTITY_LINK_RE.test(next) && QUANTITY_BOUND_RE.test(words[pos + 2] ?? "")) {
      isDiff[indices[pos + 1]] = true;
      isDiff[indices[pos + 2]] = true;
    } else if (WORD_RE.test(next)) {
      isDiff[indices[pos + 1]] = true;
    }
  }
}
function goldBody(line) {
  return stripReminders(line).replace(/\s+/g, "");
}
function goldKey(body, commonSlot) {
  let h = 2166136261;
  for (const ch of normalizeToken(commonSlot === void 0 ? body : `${body}|${goldBody(commonSlot)}`)) {
    h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  }
  return (h >>> 0).toString(36);
}
var officialGold = null;
function officialGoldOffsets(body, commonSlot) {
  officialGold ??= new Map(
    OFFICIAL_GOLD.split(" ").filter(Boolean).map((entry) => {
      const [key, offsets2] = entry.split(":");
      return [key, offsets2 ? offsets2.split(",").map((n) => parseInt(n, 36)) : []];
    })
  );
  const offsets = officialGold.get(goldKey(body, commonSlot)) ?? officialGold.get(goldKey(body));
  return offsets && (offsets.at(-1) ?? 0) <= body.length ? offsets : void 0;
}
function wrapGoldOffsets(line, offsets) {
  let out = "";
  let pos = 0;
  let next = 0;
  for (const seg of splitReminderSegments(line)) {
    if (seg.isReminder) {
      out += next % 2 ? `#${seg.text}#` : seg.text;
      continue;
    }
    for (const ch of seg.text) {
      if (/\s/.test(ch)) {
        out += ch;
        continue;
      }
      if (next % 2 === 0 && pos === offsets[next]) {
        out += "#";
        next++;
      }
      out += ch;
      pos += ch.length;
      if (next % 2 === 1 && pos === offsets[next]) {
        out += "#";
        next++;
      }
    }
  }
  return out;
}
function highlightSingleLine(commonLine, rareLine, commonSlot) {
  if (!rareLine.trim() || rareLine.includes("#")) return rareLine;
  const official = officialGoldOffsets(goldBody(rareLine), commonSlot);
  if (official && (commonLine !== null || official.length > 0)) return wrapGoldOffsets(rareLine, official);
  const segments = splitReminderSegments(rareLine);
  if (commonLine === null) {
    return segments.map((s) => s.isReminder ? s.text : wrapNonSpace(s.text)).join("");
  }
  const commonTokens = nonSpaceNormTokens(stripReminders(commonLine));
  const bodyTokens = [];
  for (let s = 0; s < segments.length; s++) {
    if (segments[s].isReminder) continue;
    for (const m of segments[s].text.matchAll(TOKEN_RE)) {
      bodyTokens.push({ segIndex: s, text: m[0], isSpace: isWhitespaceOnly(m[0]) });
    }
  }
  const wordIndices = [];
  for (let i2 = 0; i2 < bodyTokens.length; i2++) {
    if (!bodyTokens[i2].isSpace) wordIndices.push(i2);
  }
  if (wordIndices.length === 0) return rareLine;
  if (commonTokens.length === 0) {
    return segments.map((s) => s.isReminder ? s.text : wrapNonSpace(s.text)).join("");
  }
  const n = commonTokens.length;
  const mCount = wordIndices.length;
  const rareNorm = wordIndices.map((idx) => normalizeToken(bodyTokens[idx].text));
  const dp = Array.from({ length: n + 1 }, () => new Array(mCount + 1).fill(0));
  for (let i2 = n - 1; i2 >= 0; i2--) {
    for (let j2 = mCount - 1; j2 >= 0; j2--) {
      dp[i2][j2] = isSameWord(commonTokens[i2], rareNorm[j2]) ? dp[i2 + 1][j2 + 1] + 1 : Math.max(dp[i2 + 1][j2], dp[i2][j2 + 1]);
    }
  }
  const matchedRare = new Array(bodyTokens.length).fill(false);
  let i = 0;
  let j = 0;
  while (i < n && j < mCount) {
    if (isSameWord(commonTokens[i], rareNorm[j])) {
      matchedRare[wordIndices[j]] = true;
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i++;
    } else {
      j++;
    }
  }
  const isDiff = new Array(bodyTokens.length).fill(false);
  for (const idx of wordIndices) {
    isDiff[idx] = !matchedRare[idx];
  }
  for (let pos = 1; pos < wordIndices.length - 1; pos++) {
    const idx = wordIndices[pos];
    const prevIdx = wordIndices[pos - 1];
    const nextIdx = wordIndices[pos + 1];
    if (!isDiff[idx] && isDiff[prevIdx] && isDiff[nextIdx] && bodyTokens[idx].segIndex === bodyTokens[prevIdx].segIndex && bodyTokens[idx].segIndex === bodyTokens[nextIdx].segIndex) {
      const tok = bodyTokens[idx].text;
      if (tok.length <= 3 || PUNCT_ONLY_RE.test(tok)) {
        isDiff[idx] = true;
      }
    }
  }
  extendQuantities(wordIndices.map((idx) => bodyTokens[idx].text), wordIndices, isDiff);
  for (let pos = 1; pos < wordIndices.length; pos++) {
    const idx = wordIndices[pos];
    if (!isDiff[idx] || !PLACE_RE.test(bodyTokens[idx].text)) continue;
    for (let k = pos - 1; k >= 0 && PLACE_LINK_RE.test(bodyTokens[wordIndices[k]].text); k--) {
      if (bodyTokens[wordIndices[k]].segIndex !== bodyTokens[idx].segIndex) break;
      isDiff[wordIndices[k]] = true;
    }
  }
  for (let pos = 1; pos < wordIndices.length; pos++) {
    const idx = wordIndices[pos];
    const prevIdx = wordIndices[pos - 1];
    if (!isDiff[idx] && isDiff[prevIdx] && bodyTokens[idx].segIndex === bodyTokens[prevIdx].segIndex && CLOSING_PUNCT_RE.test(bodyTokens[idx].text)) {
      isDiff[idx] = true;
    }
  }
  for (let k = 1; k < bodyTokens.length - 1; k++) {
    if (bodyTokens[k].isSpace && isDiff[k - 1] && isDiff[k + 1] && bodyTokens[k].segIndex === bodyTokens[k - 1].segIndex && bodyTokens[k].segIndex === bodyTokens[k + 1].segIndex) {
      isDiff[k] = true;
    }
  }
  const out = [];
  let tokPos = 0;
  for (let s = 0; s < segments.length; s++) {
    if (segments[s].isReminder) {
      out.push(segments[s].text);
      continue;
    }
    let inHighlight = false;
    while (tokPos < bodyTokens.length && bodyTokens[tokPos].segIndex === s) {
      if (isDiff[tokPos] && !inHighlight) {
        out.push("#");
        inHighlight = true;
      } else if (!isDiff[tokPos] && inHighlight) {
        out.push("#");
        inHighlight = false;
      }
      out.push(bodyTokens[tokPos].text);
      tokPos++;
    }
    if (inHighlight) out.push("#");
  }
  return out.join("");
}
function highlightRareEffectDiff(commonSlot, rareSlot) {
  if (!rareSlot?.trim()) return rareSlot ?? "";
  if (rareSlot.includes("#")) return rareSlot;
  const commonLines = splitSlotLines(commonSlot);
  const rareLines = splitSlotLines(rareSlot);
  if (rareLines.length === 0) return rareSlot;
  const commonBodies = commonLines.map(stripReminders);
  const rareBodies = rareLines.map(stripReminders);
  const commonNorms = commonBodies.map(nonSpaceNormTokens);
  const rareNorms = rareBodies.map(nonSpaceNormTokens);
  const usedCommon = /* @__PURE__ */ new Set();
  const matched = /* @__PURE__ */ new Map();
  for (let ri = 0; ri < rareNorms.length; ri++) {
    for (let ci = 0; ci < commonNorms.length; ci++) {
      if (usedCommon.has(ci)) continue;
      if (rareNorms[ri].length === commonNorms[ci].length && rareNorms[ri].every((t, k) => t === commonNorms[ci][k])) {
        matched.set(ri, ci);
        usedCommon.add(ci);
        break;
      }
    }
  }
  const candidates = [];
  for (let ri = 0; ri < rareNorms.length; ri++) {
    if (matched.has(ri)) continue;
    for (let ci = 0; ci < commonNorms.length; ci++) {
      if (usedCommon.has(ci)) continue;
      const denom = commonNorms[ci].length + rareNorms[ri].length;
      if (denom === 0) continue;
      const ratio = 2 * lcsLength(commonNorms[ci], rareNorms[ri]) / denom;
      if (ratio >= MIN_FUZZY_LINE_RATIO) {
        candidates.push({ ratio, ri, ci });
      }
    }
  }
  candidates.sort((a, b) => b.ratio - a.ratio || a.ri - b.ri || a.ci - b.ci);
  for (const { ri, ci } of candidates) {
    if (!matched.has(ri) && !usedCommon.has(ci)) {
      matched.set(ri, ci);
      usedCommon.add(ci);
    }
  }
  for (let ri = 0; ri < rareBodies.length; ri++) {
    if (matched.has(ri)) continue;
    const rm = LEADING_PREFIX_RE.exec(rareBodies[ri]);
    if (!rm) continue;
    const rPrefix = normalizePrefix(rm[1]);
    for (let ci = 0; ci < commonBodies.length; ci++) {
      if (usedCommon.has(ci)) continue;
      const cm = LEADING_PREFIX_RE.exec(commonBodies[ci]);
      if (cm && normalizePrefix(cm[1]) === rPrefix) {
        matched.set(ri, ci);
        usedCommon.add(ci);
        break;
      }
    }
  }
  return rareLines.map((rl, ri) => {
    const ci = matched.get(ri);
    return highlightSingleLine(ci !== void 0 ? commonLines[ci] : null, rl, commonLines.join("\n"));
  }).join("\n");
}
var GOLD_TOKEN_RE = /\[\[.*?\]\]|\[.*?\]|\{[A-Za-z0-9]\}|[^\s[\]{}.,;:!?—•()'’]+['’]?|\s+|[\s\S]/g;
function readMarks(marked) {
  let plain = "";
  let on = false;
  const gold = [];
  for (let i = 0; i < marked.length; i++) {
    if (marked[i] === "#") {
      on = !on;
      continue;
    }
    plain += marked[i];
    gold.push(on);
  }
  return { plain, gold };
}
function writeMarks(pieces) {
  let out = "";
  let spaces = "";
  let open = false;
  for (const { text, gold } of pieces) {
    if (isWhitespaceOnly(text)) {
      spaces += text;
      continue;
    }
    if (open && !gold) {
      out += "#";
      open = false;
    }
    out += spaces;
    spaces = "";
    if (!open && gold) {
      out += "#";
      open = true;
    }
    out += text;
  }
  return `${out}${open ? "#" : ""}${spaces}`;
}
function goldTokens(marked) {
  const { plain, gold } = readMarks(marked);
  const reminders = findReminderRanges(plain);
  const out = [];
  let reminderEnd = -1;
  for (const m of plain.matchAll(GOLD_TOKEN_RE)) {
    const space = isWhitespaceOnly(m[0]);
    for (let from = 0, to = 1; to <= m[0].length; to++) {
      if (to < m[0].length && (space || gold[m.index + to] === gold[m.index + from])) continue;
      reminderEnd = Math.max(reminderEnd, reminders.get(m.index + from) ?? -1);
      const markable = !space && m.index + from > reminderEnd;
      out.push({ text: m[0].slice(from, to), gold: markable && gold[m.index + from], markable });
      from = to;
    }
  }
  return out;
}
function markGoldTokens(tokens) {
  return writeMarks(tokens);
}
function manualGoldByBody(manual) {
  const out = /* @__PURE__ */ new Map();
  let open = false;
  for (const raw of splitEffectRawLines(manual)) {
    const { plain, gold } = readMarks(open ? `#${raw}` : raw);
    if ((raw.split("#").length - 1) % 2 === 1) open = !open;
    const flags = [];
    let pos = 0;
    for (const seg of splitReminderSegments(plain)) {
      for (let i = 0; i < seg.text.length; i++, pos++) {
        if (!seg.isReminder && !/\s/.test(seg.text[i])) flags.push(gold[pos]);
      }
    }
    const body = goldBody(plain);
    if (body && !out.has(body)) out.set(body, flags);
  }
  return out;
}
function applyManualGold(slot, manual) {
  if (!slot.trim() || !manual?.trim()) return slot;
  const marks = manualGoldByBody(manual);
  return splitSlotLines(slot).map((line) => {
    const plain = line.replaceAll("#", "");
    const flags = marks.get(goldBody(plain));
    if (!flags) return line;
    let pos = 0;
    return writeMarks(
      splitReminderSegments(plain).flatMap(
        (seg) => seg.isReminder ? [{ text: seg.text, gold: false }] : seg.text.split("").map((text) => ({ text, gold: !/\s/.test(text) && flags[pos++] }))
      )
    );
  }).join("\n");
}
function markedEffectTexts(card, locale, commonCard) {
  const isFeat = FRAME_LAYOUTS[selectFrameType(card, locale)].category === "feat";
  const textsOf = (source) => {
    const main = resolveLocalizedText(source.mainEffect, locale);
    const echo = echoText(source.echoEffect, locale);
    if (!isFeat || echo.trim()) return { main, echo };
    const split = splitFeatCompletedEffect(main);
    return split.completed ? { main: split.main, echo: split.completed } : { main, echo };
  };
  const texts = textsOf(card);
  if (resolveRarityRef(card) !== "RARE") return texts;
  if (commonCard) {
    const common = textsOf(commonCard);
    texts.main = highlightRareEffectDiff(common.main, texts.main);
    texts.echo = highlightRareEffectDiff(common.echo, texts.echo);
  }
  const manual = resolveLocalizedText(card.goldText, locale);
  return { main: applyManualGold(texts.main, manual), echo: applyManualGold(texts.echo, manual) };
}

// src/styles.ts
var STYLE_ELEMENT_ID = "ac-card-renderer-styles";
var FONT_STYLE_PREFIX = "ac-card-renderer-fonts:";
var ADOBE_RGB_FILTER_ID = "ac-cr-adobe-rgb";
var ADOBE_RGB_FILTER_SVG_ID = "ac-cr-adobe-rgb-defs";
function createAdobeRgbFilterSvg(doc, filterId = ADOBE_RGB_FILTER_ID) {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "ac-card-color-filter");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.setAttribute("aria-hidden", "true");
  const defs = doc.createElementNS(SVG_NS, "defs");
  const filter = doc.createElementNS(SVG_NS, "filter");
  filter.setAttribute("id", filterId);
  filter.setAttribute("color-interpolation-filters", "linearRGB");
  const matrix = doc.createElementNS(SVG_NS, "feColorMatrix");
  matrix.setAttribute("type", "matrix");
  matrix.setAttribute("values", ADOBE_RGB_TO_SRGB_MATRIX);
  filter.appendChild(matrix);
  defs.appendChild(filter);
  svg.appendChild(defs);
  return svg;
}
function ensureAdobeRgbFilter(doc) {
  if (!doc.getElementById(ADOBE_RGB_FILTER_ID) && doc.body) {
    const svg = createAdobeRgbFilterSvg(doc, ADOBE_RGB_FILTER_ID);
    svg.id = ADOBE_RGB_FILTER_SVG_ID;
    doc.body.appendChild(svg);
  }
  return ADOBE_RGB_FILTER_ID;
}
function buildFontFaceCss(assetsBaseUrl) {
  const base = sanitizeCssUrl(assetsBaseUrl, DEFAULT_ASSETS_BASE);
  return CARD_FONT_MANIFEST.map((font) => {
    const srcs = [`url('${base}/fonts/${font.woff2}') format('${font.format}')`];
    if (font.ttf) {
      srcs.push(`url('${base}/fonts/${font.ttf}') format('truetype')`);
    }
    return `@font-face {
  font-family: '${font.family}';
  src: ${srcs.join(",\n       ")};
  font-weight: ${font.weight};
  font-style: ${font.style};
  font-display: swap;
}`;
  }).join("\n");
}
var CARD_RENDERER_STYLES = `
.ac-card-face {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 744 / 1039;
  container-type: inline-size;
  border-radius: 4.5% / 3.22%;
  overflow: hidden;
  background: #141414;
  color: #ffffff;
  font-family: 'HapticPro', 'Helvetica Neue', Arial, sans-serif;
  line-height: 1;
  text-align: left;
  isolation: isolate;
  user-select: none;
  -webkit-font-smoothing: antialiased;
  box-sizing: border-box;
}

.ac-card-face.is-black-bleed {
  background: #000000;
}

.ac-card-face *,
.ac-card-face *::before,
.ac-card-face *::after {
  box-sizing: border-box;
}

.ac-card-color-filter {
  position: absolute;
  width: 0;
  height: 0;
  overflow: hidden;
  pointer-events: none;
}

.ac-card-art-stage {
  position: absolute;
  inset: 0;
  overflow: hidden;
  z-index: 1;
  background: #1c1917;
}

.ac-card-face.is-black-bleed .ac-card-art-stage {
  inset: 0.27%;
}

.ac-card-art-pan {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.ac-card-art-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.ac-card-art-img.is-loading {
  opacity: 0;
}

.ac-card-art-img.is-broken,
.ac-card-set-logo.is-broken {
  visibility: hidden;
}

/* Biome badges sit UNDER the frame PNG so the frame edge masks their left border cleanly. */
.ac-card-biome-badges {
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
}

.ac-card-biome-badge {
  position: absolute;
  left: 14.75%;
  width: 25.5cqw;
  height: auto;
  transform: translate(-50%, -50%);
  filter: drop-shadow(0 0.42cqw 0.85cqw rgba(0, 0, 0, 0.52));
}

.ac-card-biome-badge--f { top: 23.3%; }
.ac-card-biome-badge--m { top: 30.0%; }
.ac-card-biome-badge--o { top: 36.8%; }

.ac-card-frame-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: fill;
  z-index: 3;
  pointer-events: none;
}

.ac-card-perm-badge {
  position: absolute;
  z-index: 4;
  left: 12.35%;
  width: 9.4cqw;
  height: 9.0cqw;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 0.8cqw;
  pointer-events: none;
}

.ac-card-perm-badge svg {
  display: block;
  width: 82%;
  height: 82%;
}

.ac-card-cost {
  position: absolute;
  z-index: 4;
  transform: translate(-50%, -50%);
  font-weight: 800;
  color: #ffffff;
  text-shadow: 0 0.28cqw 0.58cqw rgba(0, 0, 0, 0.58), 0 0 0.24cqw rgba(0, 0, 0, 0.34);
  line-height: 1;
  white-space: nowrap;
  pointer-events: none;
}

.ac-card-cost--main {
  left: 10.25%;
  top: 8.33%;
  font-size: 7.796cqw;
}

.ac-card-cost--main.is-double-digit {
  font-size: 6.586cqw;
  letter-spacing: -0.05em;
}

.ac-card-cost--recall {
  left: 17.35%;
  top: 12.0%;
  font-size: 6.452cqw;
}

.ac-card-cost--recall.is-double-digit {
  font-size: 5.376cqw;
  letter-spacing: -0.05em;
}

.ac-card-cost.is-rare-diff {
  color: #fad669;
  text-shadow: 0 0.28cqw 0.62cqw rgba(0, 0, 0, 0.70), 0 0 0.28cqw rgba(0, 0, 0, 0.45);
}

.ac-card-title {
  position: absolute;
  z-index: 4;
  left: 50%;
  max-width: 61%;
  transform: translate(-50%, -50%);
  text-align: center;
  font-weight: 800;
  font-size: 4.570cqw;
  color: #ffffff;
  line-height: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}

.ac-card-face.is-hero .ac-card-title,
.ac-card-face.is-permanent .ac-card-title {
  max-width: 68%;
}

.ac-card-type {
  position: absolute;
  z-index: 4;
  left: 50%;
  max-width: 61%;
  transform: translate(-50%, -50%);
  text-align: center;
  font-weight: 400;
  font-size: 3.763cqw;
  color: #000000;
  line-height: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}

.ac-card-face.is-hero .ac-card-type,
.ac-card-face.is-permanent .ac-card-type {
  max-width: 68%;
}

.ac-card-biomes {
  position: absolute;
  z-index: 4;
  inset: 0;
  pointer-events: none;
}

.ac-card-biome-row {
  position: absolute;
  left: 12.1%;
  transform: translate(-50%, -50%);
  font-weight: 400;
  font-size: 6.183cqw;
  line-height: 1;
  color: #ffffff;
  text-shadow: 0 0.22cqw 0.48cqw rgba(0, 0, 0, 0.52), 0 0 0.18cqw rgba(0, 0, 0, 0.28);
}

.ac-card-biome-row--f { top: 24.08%; }
.ac-card-biome-row--m { top: 30.52%; }
.ac-card-biome-row--o { top: 36.86%; }

.ac-card-biome-row.is-double-digit {
  font-size: 5.108cqw;
  letter-spacing: -0.05em;
}

.ac-card-biome-row.is-rare-diff {
  color: #fad669;
  text-shadow: 0 0.22cqw 0.52cqw rgba(0, 0, 0, 0.68), 0 0 0.22cqw rgba(0, 0, 0, 0.42);
}

.ac-card-hero-stats {
  position: absolute;
  z-index: 4;
  left: 0;
  right: 0;
  top: 64.73%;
  transform: translateY(-50%);
  pointer-events: none;
}

.ac-card-hero-slot-group {
  position: absolute;
  top: 50%;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.68cqw;
}

.ac-card-hero-slot-group--reserve {
  left: 31.15%;
}

.ac-card-hero-slot-group--landmarks {
  left: 67.45%;
}

.ac-card-hero-slot-label {
  font-size: 2.487cqw;
  font-weight: 400;
  letter-spacing: 0.025em;
  color: #ffffff;
  text-transform: uppercase;
  white-space: nowrap;
  transform: translateY(0.10em);
}

.ac-card-hero-slots {
  display: flex;
  align-items: center;
  gap: 0.48cqw;
}

.ac-card-hero-rect {
  display: block;
  width: 1.58cqw;
  height: 2.38cqw;
  border-radius: 0.08cqw;
  background: #ffffff;
}

.ac-card-perm-reminder {
  position: absolute;
  z-index: 4;
  left: 17.8%;
  right: 6.8%;
  transform: translateY(-50%);
  font-style: italic;
  font-weight: 400;
  line-height: 1.15;
  pointer-events: none;
}

.ac-card-effects {
  position: absolute;
  z-index: 4;
  overflow: hidden;
  font-weight: 400;
  line-height: 1.2;
  pointer-events: none;
}

.ac-card-effects.is-flex {
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding-top: 0.45cqw;
  padding-bottom: 0.25cqw;
}

.ac-card-vpad {
  display: block;
  height: 0;
}

.ac-card-effects .ac-card-line,
.ac-card-echo .ac-card-line {
  display: block;
  margin: 0 0 0.22em;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}

.ac-card-echo .ac-card-line {
  margin-bottom: 0.18em;
}

.ac-card-effects .ac-card-line.is-bullet,
.ac-card-echo .ac-card-line.is-bullet {
  padding-left: 0.72em;
  text-indent: -0.72em;
}

.ac-card-effects .ac-card-line:last-child,
.ac-card-echo .ac-card-line:last-child {
  margin-bottom: 0;
}

.ac-card-flavor {
  display: block;
}

.ac-card-flavor.is-hidden {
  display: none;
}

.ac-card-flavor-rule {
  display: block;
  width: 72%;
  height: 0.2cqw;
  margin: 0.48em 0 0.36em;
  background: currentColor;
  opacity: 0.35;
}

.ac-card-effects.is-flex .ac-card-flavor-rule {
  width: 92%;
}

.ac-card-flavor-text {
  display: block;
  font-style: italic;
  font-weight: 400;
  font-size: 0.92em;
  line-height: 1.18;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}

.ac-card-effects .b,
.ac-card-echo .b {
  font-weight: 800;
}

.ac-card-effects .i,
.ac-card-echo .i {
  font-style: italic;
}

.ac-card-effects .u,
.ac-card-echo .u {
  text-decoration: underline;
  text-underline-offset: 0.1em;
}

.ac-card-effects .rem,
.ac-card-echo .rem {
  font-size: 0.87em;
}

.ac-card-effects .gold,
.ac-card-echo .gold {
  color: #895c0c;
}

.ac-card-effects.is-dark-box .gold,
.ac-card-echo .gold {
  color: #f9cf5e;
}

.ac-card-effects .glyph,
.ac-card-echo .glyph {
  display: inline-block;
  vertical-align: -0.09em;
  margin: 0 0.04em 0 0.01em;
  font-family: 'alteredicons', sans-serif;
  font-style: normal;
  font-weight: 400;
  line-height: 1;
}

.ac-card-effects .num,
.ac-card-echo .num {
  display: inline-block;
  vertical-align: -0.09em;
  margin: 0 0.03em;
  font-family: 'alteredicons', sans-serif;
  font-size: 1.04em;
  font-style: normal;
  font-weight: 400;
  line-height: 1;
}

.ac-card-effects .num.rem,
.ac-card-echo .num.rem {
  font-size: 0.905em;
}

.ac-card-qr-spacer-top {
  float: right;
  width: 0;
}

.ac-card-qr-spacer {
  float: right;
  clear: right;
  width: 21cqw;
  height: 100cqw;
}

.ac-card-echo {
  position: absolute;
  z-index: 4;
  left: 8%;
  width: 63.8%;
  top: 82.4%;
  bottom: 6.5%;
  padding-top: 0.45cqw;
  padding-bottom: 0.25cqw;
  display: flex;
  align-items: center;
  color: #ffffff;
  font-weight: 400;
  line-height: 1.18;
  overflow: hidden;
  pointer-events: none;
}

.ac-card-echo-inner {
  display: block;
  width: 100%;
}

.ac-card-qr {
  position: absolute;
  z-index: 4;
  left: 84.6%;
  top: 86.5%;
  width: 17.0cqw;
  height: 17.0cqw;
  transform: translate(-50%, -50%);
  background: #ffffff;
  pointer-events: none;
}

.ac-card-qr svg {
  display: block;
  width: 100%;
  height: 100%;
  shape-rendering: crispEdges;
}

.ac-card-qr-logo {
  position: absolute;
  z-index: 5;
  left: 84.6%;
  top: 86.5%;
  width: calc(17.0cqw * 0.22 * 1.24);
  height: calc(17.0cqw * 0.22 * 1.24);
  padding: calc(17.0cqw * 0.22 * 0.12);
  transform: translate(-50%, -50%);
  background: #ffffff;
  pointer-events: none;
}

.ac-card-qr-logo img {
  display: block;
  width: 100%;
  height: 100%;
}

.ac-card-set-logo {
  position: absolute;
  z-index: 4;
  left: 7.3%;
  top: 95.15%;
  width: 5.8cqw;
  height: 3.3%;
  object-fit: contain;
  transform: translate(-50%, -50%);
  filter: brightness(0) invert(1);
  pointer-events: none;
}

.ac-card-set-logo.is-custom {
  filter: none;
}

.ac-card-foot {
  position: absolute;
  z-index: 4;
  left: 52%;
  top: 95.25%;
  transform: translate(-50%, -50%);
  font-size: 2.688cqw;
  font-weight: 400;
  color: rgba(255, 255, 255, 0.92);
  white-space: pre;
  line-height: 1;
  pointer-events: none;
}

.ac-card-pen {
  font-family: 'alteredicons', sans-serif;
  font-style: normal;
  font-weight: 400;
  line-height: 0;
}
`;
function injectCardRendererStyles(targetDocument, assetsBaseUrl) {
  const doc = targetDocument ?? (typeof document !== "undefined" ? document : void 0);
  if (!doc?.head) return;
  const existingStyle = doc.getElementById(STYLE_ELEMENT_ID);
  if (!existingStyle) {
    const style = doc.createElement("style");
    style.id = STYLE_ELEMENT_ID;
    style.textContent = CARD_RENDERER_STYLES;
    doc.head.appendChild(style);
  } else if (existingStyle.textContent !== CARD_RENDERER_STYLES) {
    existingStyle.textContent = CARD_RENDERER_STYLES;
  }
  const base = sanitizeCssUrl(cleanBase(assetsBaseUrl, DEFAULT_ASSETS_BASE), DEFAULT_ASSETS_BASE);
  const existingFontStyle = doc.head.querySelector(`style[data-ac-fonts-base="${base}"]`);
  if (!existingFontStyle) {
    const fontCss = buildFontFaceCss(assetsBaseUrl);
    const fontStyle = doc.createElement("style");
    fontStyle.id = `${FONT_STYLE_PREFIX}${base}`;
    fontStyle.setAttribute("data-ac-fonts-base", base);
    fontStyle.textContent = fontCss;
    doc.head.appendChild(fontStyle);
  }
}
async function ensureCardFontsLoaded(assetsBaseUrl, targetDocument) {
  const doc = targetDocument ?? (typeof document !== "undefined" ? document : void 0);
  injectCardRendererStyles(doc, assetsBaseUrl);
  if (!doc || !("fonts" in doc) || typeof doc.fonts?.load !== "function") {
    return;
  }
  await Promise.allSettled(CARD_FONT_MANIFEST.map((f) => doc.fonts.load(f.loadSpec)));
}

// src/types.ts
var DEFAULT_BG_TRANSFORM = Object.freeze({
  zoom: 100,
  x: 50,
  y: 50,
  flipX: false
});

// src/dom.ts
function normalizeBgTransform(input) {
  const zoom = Number.isFinite(input?.zoom) ? Math.min(300, Math.max(100, Number(input.zoom))) : DEFAULT_BG_TRANSFORM.zoom;
  const x = Number.isFinite(input?.x) ? Math.min(100, Math.max(0, Number(input.x))) : DEFAULT_BG_TRANSFORM.x;
  const y = Number.isFinite(input?.y) ? Math.min(100, Math.max(0, Number(input.y))) : DEFAULT_BG_TRANSFORM.y;
  const flipX = Boolean(input?.flipX);
  return { zoom, x, y, flipX };
}
function buildQrSvg(payload, opts) {
  const { size, path } = qrModules(payload);
  const label = opts?.label ?? payload;
  return `<svg viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" aria-label="${escapeHtml(label)}"><rect width="${size}" height="${size}" fill="#ffffff"/><path d="${path}" fill="#000000"/></svg>`;
}
function resolveDisplayStat(displayValue, directValue) {
  const stripped = stripRareDiffMarker(displayValue);
  if (stripped !== "") return stripped;
  if (directValue !== void 0 && directValue !== null) return String(directValue);
  return "";
}
function biomeValue(card, key) {
  const disp = card.displayPowers?.[key];
  if (disp !== void 0 && disp !== null && disp !== "") {
    const n = Number(stripRareDiffMarker(disp));
    if (Number.isFinite(n)) return Math.max(0, Math.round(n));
  }
  const direct = key === "forest" ? card.forestPower : key === "mountain" ? card.mountainPower : card.oceanPower;
  return Number.isFinite(direct) ? Math.max(0, Math.round(Number(direct))) : 0;
}
var BIOME_LABELS = {
  en: { forest: "Forest", mountain: "Mountain", ocean: "Ocean" },
  fr: { forest: "For\xEAt", mountain: "Montagne", ocean: "Oc\xE9an" },
  es: { forest: "Bosque", mountain: "Monta\xF1a", ocean: "Oc\xE9ano" },
  de: { forest: "Wald", mountain: "Gebirge", ocean: "Ozean" },
  it: { forest: "Foresta", mountain: "Montagna", ocean: "Oceano" }
};
var COST_LABELS = {
  en: { main: "Hand cost", recall: "Reserve cost" },
  fr: { main: "Co\xFBt de main", recall: "Co\xFBt de r\xE9serve" },
  es: { main: "Coste de mano", recall: "Coste de reserva" },
  de: { main: "Handkosten", recall: "Reservekosten" },
  it: { main: "Costo di mano", recall: "Costo di riserva" }
};
function hasAnyBiomeStat(card) {
  const type = (card.cardType?.reference ?? "").trim().toUpperCase();
  if (type === "TOKEN_MANA") return false;
  const hasExplicitPower = card.forestPower != null || card.mountainPower != null || card.oceanPower != null || card.displayPowers?.forest != null || card.displayPowers?.mountain != null || card.displayPowers?.ocean != null;
  if (hasExplicitPower) return true;
  if (type === "TOKEN") return false;
  return card.mainCost != null || card.recallCost != null;
}
var EXPEDITION_BADGE_COLORS = {
  AX: { bg: "#f9efe5", icon: "#9b7969" },
  BR: { bg: "#fdeded", icon: "#a8736b" },
  LY: { bg: "#f2e9ec", icon: "#ba7c88" },
  MU: { bg: "#ebf4eb", icon: "#7f937c" },
  OR: { bg: "#d4dfeb", icon: "#698196" },
  YZ: { bg: "#f2eaf5", icon: "#877a9d" }
};
function expeditionBadgeSvg(iconColor, bgColor) {
  return `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><circle cx="32" cy="32" r="27" fill="${iconColor}"/><g transform="rotate(-45 32 32)"><path d="M27.5 12.5 A11.5 11.5 0 0 0 26.5 31.5 L26.5 47.5 A5.5 5.5 0 0 0 37.5 47.5 L37.5 31.5 A11.5 11.5 0 0 0 36.5 12.5 L36.5 21.5 A4.5 4.5 0 0 1 27.5 21.5 Z" fill="${bgColor}"/><circle cx="32" cy="47.5" r="2.2" fill="${iconColor}"/></g></svg>`;
}
function renderCardElement(card, options = {}, targetDocument) {
  const doc = targetDocument ?? document;
  const assetsBase = cleanBase(options.assetsBaseUrl, DEFAULT_ASSETS_BASE);
  injectCardRendererStyles(doc, assetsBase);
  const locale = normalizeLocale(options.locale ?? card.forge?.lang);
  const faction = resolveFactionCode(card);
  const rarity = resolveRarityRef(card);
  const rareDiffs = resolveRareStatDiffs(card, options.commonCard);
  const frameType = selectFrameType(card, locale);
  const layout = FRAME_LAYOUTS[frameType];
  const frameVariant = frameVariantOf(frameType);
  const bg = normalizeBgTransform(options.bgTransform ?? card.artConfig ?? card.forge?.bgTransform);
  const setRef = (card.set?.reference ?? setOfReference(card.reference ?? "")).toUpperCase();
  const face = doc.createElement("span");
  face.className = "ac-card-face";
  if (layout.blackBleed) face.classList.add("is-black-bleed");
  if (layout.category === "hero") face.classList.add("is-hero");
  if (layout.category === "landpermanent" || layout.category === "exppermanent" || layout.category === "feat" || frameType === "tok_perm" || frameType === "tok_ne_perm") {
    face.classList.add("is-permanent");
  }
  face.dataset["reference"] = card.reference ?? "";
  face.dataset["frameType"] = frameType;
  face.dataset["locale"] = locale;
  const revokeUrls = [];
  const imgCleanups = [];
  const pendingLoads = [];
  let disposed = false;
  const trackImg = (img, sources, onResolved) => {
    pendingLoads.push(
      new Promise((resolve) => {
        const stop = attachImgFallback(img, sources, (loadedSrc) => {
          if (!disposed) onResolved?.(loadedSrc);
          resolve();
        });
        imgCleanups.push(() => {
          stop();
          resolve();
        });
      })
    );
  };
  const artStage = doc.createElement("span");
  artStage.className = "ac-card-art-stage";
  const artPan = doc.createElement("span");
  artPan.className = "ac-card-art-pan";
  const artImg = doc.createElement("img");
  artImg.className = "ac-card-art-img is-loading";
  artImg.alt = resolveLocalizedText(card.name, locale);
  artImg.crossOrigin = "anonymous";
  artImg.decoding = "async";
  if (options.eager) artImg.setAttribute("fetchpriority", "high");
  let currentBg = bg;
  let artFallbackActive = false;
  const writeBgTransform = (norm) => {
    artPan.style.transformOrigin = `${norm.x}% ${norm.y}%`;
    artPan.style.transform = `scale(${norm.zoom / 100})`;
    artImg.style.objectPosition = `${norm.flipX ? 100 - norm.x : norm.x}% ${norm.y}%`;
    artImg.style.transform = norm.flipX ? "scaleX(-1)" : "none";
  };
  const applyBgTransform = (next) => {
    currentBg = normalizeBgTransform(next);
    writeBgTransform(artFallbackActive ? DEFAULT_BG_TRANSFORM : currentBg);
  };
  applyBgTransform(bg);
  const placeholderArtUrl = `${assetsBase}/img/ALT_OFFICIAL_CARDBACK.png`;
  const overrideArt = resolveBlobOrUrl(options.illustrationSource);
  let artSources;
  if (overrideArt) {
    if (overrideArt.revoke) revokeUrls.push(overrideArt.url);
    artSources = overrideArt.url === placeholderArtUrl ? [overrideArt.url] : [overrideArt.url, placeholderArtUrl];
  } else {
    artSources = cardIllustrationSources(card, frameVariant, {
      cdnUrl: options.cdnUrl,
      communityCdnUrl: options.communityCdnUrl,
      locale
    });
    if (!artSources.includes(placeholderArtUrl)) {
      artSources.push(placeholderArtUrl);
    }
  }
  const setArtColorCorrection = (enabled) => {
    if (enabled) {
      const filterId = ensureAdobeRgbFilter(doc);
      artImg.style.filter = `url(#${filterId})`;
      face.dataset["artColorFix"] = "adobe-rgb";
    } else {
      artImg.style.filter = "";
      delete face.dataset["artColorFix"];
    }
  };
  trackImg(artImg, artSources, (loadedSrc) => {
    if (disposed) return;
    const isFallback = loadedSrc === null || loadedSrc === placeholderArtUrl;
    artFallbackActive = isFallback;
    face.dataset["artStatus"] = isFallback ? "fallback" : "loaded";
    face.classList.toggle("is-art-fallback", isFallback);
    setArtColorCorrection(!isFallback && needsAdobeRgbToSrgbCorrection(loadedSrc));
    writeBgTransform(isFallback ? DEFAULT_BG_TRANSFORM : currentBg);
    options.onArtStatus?.(isFallback ? "fallback" : "loaded");
  });
  artPan.appendChild(artImg);
  artStage.appendChild(artPan);
  face.appendChild(artStage);
  const renderBiomes = layout.showBiomes && hasAnyBiomeStat(card);
  const powers = renderBiomes ? BIOME_SPECS.map((spec) => biomeValue(card, spec.key)) : [];
  if (renderBiomes) {
    const variants = biomeVariants(powers);
    const badgeLayer = doc.createElement("span");
    badgeLayer.className = "ac-card-biome-badges";
    BIOME_SPECS.forEach((spec, idx) => {
      const variant = variants[idx];
      const svgImg = doc.createElement("img");
      svgImg.className = `ac-card-biome-badge ac-card-biome-badge--${spec.row}`;
      svgImg.alt = "";
      svgImg.crossOrigin = "anonymous";
      trackImg(svgImg, [`${assetsBase}/biomes/ALT_COMPONENT_${spec.file}_${BADGE_VARIANT_FILE[variant]}.svg`]);
      badgeLayer.appendChild(svgImg);
    });
    face.appendChild(badgeLayer);
  }
  const frameImg = doc.createElement("img");
  frameImg.className = "ac-card-frame-img";
  frameImg.alt = "";
  frameImg.crossOrigin = "anonymous";
  frameImg.decoding = "sync";
  trackImg(frameImg, [`${assetsBase}/${frameAssetPath(faction, frameType)}`]);
  face.appendChild(frameImg);
  const costLabels = COST_LABELS[locale] ?? COST_LABELS.en;
  const resolvedMainCost = resolveDisplayStat(card.displayCosts?.main, card.mainCost);
  if (layout.showMainCost && resolvedMainCost !== "") {
    const mainCost = doc.createElement("span");
    const classes = ["ac-card-cost", "ac-card-cost--main"];
    if (resolvedMainCost.length >= 2) classes.push("is-double-digit");
    if (rareDiffs.mainCost) classes.push("is-rare-diff");
    mainCost.className = classes.join(" ");
    mainCost.setAttribute("aria-label", `${costLabels.main} ${resolvedMainCost}`);
    mainCost.textContent = resolvedMainCost;
    face.appendChild(mainCost);
  }
  const resolvedRecallCost = resolveDisplayStat(card.displayCosts?.recall, card.recallCost);
  if (layout.showRecallCost && resolvedRecallCost !== "") {
    const recallCost = doc.createElement("span");
    const classes = ["ac-card-cost", "ac-card-cost--recall"];
    if (resolvedRecallCost.length >= 2) classes.push("is-double-digit");
    if (rareDiffs.recallCost) classes.push("is-rare-diff");
    recallCost.className = classes.join(" ");
    recallCost.setAttribute("aria-label", `${costLabels.recall} ${resolvedRecallCost}`);
    recallCost.textContent = resolvedRecallCost;
    face.appendChild(recallCost);
  }
  const titleText = resolveLocalizedText(card.name, locale);
  const titleEl = doc.createElement("span");
  titleEl.className = "ac-card-title";
  titleEl.style.top = `${layout.cardNameY}%`;
  titleEl.style.fontSize = cardCqw(titleFontPx(titleText, layout.category === "hero"));
  titleEl.textContent = titleText;
  face.appendChild(titleEl);
  const typeText = typeLineOf(card, locale);
  if (typeText) {
    const typeEl = doc.createElement("span");
    typeEl.className = "ac-card-type";
    typeEl.style.top = `${layout.cardTypeY}%`;
    typeEl.style.fontSize = cardCqw(typeFontPx(typeText, layout.category === "hero"));
    typeEl.textContent = typeText;
    face.appendChild(typeEl);
  }
  if (renderBiomes) {
    const bLabels = BIOME_LABELS[locale] ?? BIOME_LABELS.en;
    const biomesWrap = doc.createElement("span");
    biomesWrap.className = "ac-card-biomes";
    biomesWrap.setAttribute("role", "list");
    BIOME_SPECS.forEach((spec, idx) => {
      const val = doc.createElement("span");
      const powerText = String(powers[idx]);
      const classes = ["ac-card-biome-row", `ac-card-biome-row--${spec.row}`];
      if (powerText.length >= 2) classes.push("is-double-digit");
      if (rareDiffs[spec.key]) classes.push("is-rare-diff");
      val.className = classes.join(" ");
      val.setAttribute("role", "listitem");
      val.setAttribute("aria-label", `${bLabels[spec.key]} ${powerText}`);
      val.textContent = powerText;
      biomesWrap.appendChild(val);
    });
    face.appendChild(biomesWrap);
  }
  if (layout.showHeroStats) {
    const stats = doc.createElement("span");
    stats.className = "ac-card-hero-stats";
    const reserveRaw = card.reserve;
    const reserveCount = typeof reserveRaw === "number" && Number.isFinite(reserveRaw) && reserveRaw > 0 ? Math.min(8, Math.round(reserveRaw)) : 2;
    const permRaw = card.permanent;
    const defaultPerm = THREE_LANDMARK_HERO_RE.test(card.reference ?? "") ? 3 : 2;
    const permanentCount = typeof permRaw === "number" && Number.isFinite(permRaw) && permRaw > 0 ? Math.min(8, Math.round(permRaw)) : defaultPerm;
    const labels = heroStatLabels(locale);
    const reserveGroup = doc.createElement("span");
    reserveGroup.className = "ac-card-hero-slot-group ac-card-hero-slot-group--reserve";
    reserveGroup.innerHTML = `<span class="ac-card-hero-slot-label">${escapeHtml(labels.reserve)}</span><span class="ac-card-hero-slots">${'<i class="ac-card-hero-rect"></i>'.repeat(reserveCount)}</span>`;
    const landmarkGroup = doc.createElement("span");
    landmarkGroup.className = "ac-card-hero-slot-group ac-card-hero-slot-group--landmarks";
    landmarkGroup.innerHTML = `<span class="ac-card-hero-slot-label">${escapeHtml(labels.landmarks)}</span><span class="ac-card-hero-slots">${'<i class="ac-card-hero-rect"></i>'.repeat(permanentCount)}</span>`;
    stats.appendChild(reserveGroup);
    stats.appendChild(landmarkGroup);
    face.appendChild(stats);
  }
  if (layout.permanentTextY != null && layout.permanentReminderKind) {
    if (layout.permanentReminderKind === "expedition") {
      const palette = EXPEDITION_BADGE_COLORS[faction] ?? EXPEDITION_BADGE_COLORS["AX"];
      const badgeEl = doc.createElement("span");
      badgeEl.className = "ac-card-perm-badge";
      badgeEl.setAttribute("aria-hidden", "true");
      badgeEl.style.top = `${layout.permanentTextY}%`;
      badgeEl.style.backgroundColor = palette.bg;
      badgeEl.innerHTML = expeditionBadgeSvg(palette.icon, palette.bg);
      face.appendChild(badgeEl);
    }
    const remText = permanentReminderText(layout.permanentReminderKind, locale);
    const remEl = doc.createElement("span");
    remEl.className = "ac-card-perm-reminder";
    remEl.style.top = `${layout.permanentTextY}%`;
    remEl.style.color = layout.permanentTextColor ?? "#000000";
    remEl.style.fontSize = cardCqw(permanentReminderFontPx(remText));
    remEl.textContent = remText;
    face.appendChild(remEl);
  }
  const { main: rawMainText, echo: rawEchoText } = markedEffectTexts(card, locale, options.commonCard);
  const parsedMain = effectLines(rawMainText);
  const echo = effectLines(rawEchoText);
  const main = !layout.hasEchoBox && echo.length > 0 ? [...parsedMain, ...echo] : parsedMain;
  const rawFlavor = resolveLocalizedText(card.flavorText, locale).trim();
  const allowFlavor = rawFlavor.length > 0 && layout.category !== "hero" && layout.category !== "token";
  let effectsEl = null;
  let flavorEl = null;
  let baseEffectPx = 0;
  let isFlexEffects = false;
  if (main.length > 0 || allowFlavor) {
    const mainLen = printedLength(main);
    baseEffectPx = main.length > 0 ? effectFontPx(mainLen, main.length, layout.maxEffectPx ?? 31, Boolean(layout.compactNarrow)) : Math.min(layout.maxEffectPx ?? 31, 28);
    const wideWidthPct = layout.effectsX === 7 ? 86 : 85;
    const narrowWidthPct = layout.effectsX === 7 ? 65.5 : 64.5;
    const effectiveWidthPct = layout.compactNarrow && !layout.hasEchoBox ? narrowWidthPct : wideWidthPct;
    isFlexEffects = layout.hasEchoBox || Boolean(layout.compactNarrow);
    effectsEl = doc.createElement("span");
    const isDarkBox = layout.effectsColor.trim().toUpperCase() === "#FFFFFF";
    effectsEl.className = [
      "ac-card-effects",
      isFlexEffects && "is-flex",
      isDarkBox && "is-dark-box"
    ].filter(Boolean).join(" ");
    effectsEl.style.left = `${layout.effectsX}%`;
    effectsEl.style.width = `${effectiveWidthPct}%`;
    effectsEl.style.top = `${layout.boxTop}%`;
    effectsEl.style.bottom = `${(100 - layout.boxBottom).toFixed(2)}%`;
    effectsEl.style.color = layout.effectsColor;
    effectsEl.style.fontSize = cardCqw(baseEffectPx);
    const boxHeightPct = Math.max(0, layout.boxBottom - layout.boxTop);
    const flavorFitsInitial = allowFlavor && (main.length === 0 || estimateLinesHeightPct(main, baseEffectPx, layout.boxTop, effectiveWidthPct, rawFlavor) <= boxHeightPct - 1.5);
    const flavorHtml = allowFlavor ? `<span class="ac-card-flavor${flavorFitsInitial ? "" : " is-hidden"}">${main.length > 0 ? '<span class="ac-card-flavor-rule" aria-hidden="true"></span>' : ""}<span class="ac-card-flavor-text">${escapeHtml(rawFlavor)}</span></span>` : "";
    if (isFlexEffects) {
      effectsEl.innerHTML = linesHtml(main) + flavorHtml;
    } else {
      const topGapCqw = Math.max(0, QR_CLEAR_TOP_PCT - layout.boxTop) * (CARD_HEIGHT / CARD_WIDTH);
      const heightCss = topGapCqw > 0 ? `${topGapCqw.toFixed(2)}cqw` : "0";
      const initialVpadCqw = estimateFloatVpadCqw(
        main,
        baseEffectPx,
        layout.boxTop,
        layout.boxBottom,
        wideWidthPct,
        flavorFitsInitial ? rawFlavor : ""
      );
      const spacerHtml = `<span class="ac-card-qr-spacer-top" style="height:${heightCss}"></span><span class="ac-card-qr-spacer"></span><span class="ac-card-vpad" style="height:${initialVpadCqw.toFixed(3)}cqw"></span>`;
      effectsEl.innerHTML = spacerHtml + linesHtml(main) + flavorHtml;
    }
    flavorEl = effectsEl.querySelector(".ac-card-flavor");
    face.appendChild(effectsEl);
  }
  let echoEl = null;
  let baseEchoPx = 0;
  if (layout.hasEchoBox && echo.length > 0) {
    baseEchoPx = supportFontPx(printedLength(echo), echo.length);
    echoEl = doc.createElement("span");
    echoEl.className = "ac-card-echo";
    echoEl.style.fontSize = cardCqw(baseEchoPx);
    echoEl.innerHTML = `<span class="ac-card-echo-inner">${linesHtml(echo)}</span>`;
    face.appendChild(echoEl);
  }
  const qrPayload = buildQrPayload(card.reference ?? "", rarity, options.qrNonce ?? false);
  const qrEl = doc.createElement("span");
  qrEl.className = "ac-card-qr";
  qrEl.innerHTML = buildQrSvg(qrPayload);
  face.appendChild(qrEl);
  const qrLogoWrap = doc.createElement("span");
  qrLogoWrap.className = "ac-card-qr-logo";
  qrLogoWrap.setAttribute("aria-hidden", "true");
  const swirlImg = doc.createElement("img");
  swirlImg.alt = "";
  swirlImg.crossOrigin = "anonymous";
  trackImg(swirlImg, [`${assetsBase}/logos/Altered-Swirl.svg`]);
  qrLogoWrap.appendChild(swirlImg);
  face.appendChild(qrLogoWrap);
  const skipBakedFugueLogo = layout.bakedFugueLogo && setRef === "FUGUE" && !options.setLogoSource && !card.set?.hasLogo;
  if (!skipBakedFugueLogo) {
    const logoResolved = resolveSetLogoChain(card, options, assetsBase);
    if (logoResolved.revokeUrl) revokeUrls.push(logoResolved.revokeUrl);
    const logoImg = doc.createElement("img");
    logoImg.className = "ac-card-set-logo";
    logoImg.alt = card.set?.reference ?? setOfReference(card.reference ?? "");
    logoImg.crossOrigin = "anonymous";
    trackImg(logoImg, logoResolved.sources, (loadedSrc) => {
      logoImg.classList.toggle("is-custom", Boolean(logoResolved.customUrl && loadedSrc === logoResolved.customUrl));
    });
    face.appendChild(logoImg);
  }
  const collector = collectorNumberOf(card, locale);
  const artist = artistNameOf(card);
  const credit = options.footerCredit ?? "Altered Fan Content";
  const plainFooter = artist ? `${collector} -  X ${artist} - ${credit}` : `${collector} - ${credit}`;
  const foot = doc.createElement("span");
  foot.className = "ac-card-foot";
  foot.style.fontSize = cardCqw(footerFontPx(plainFooter));
  const collSpan = doc.createElement("span");
  collSpan.className = "ac-card-collector";
  collSpan.textContent = collector;
  foot.appendChild(collSpan);
  if (artist) {
    foot.appendChild(doc.createTextNode(" -  "));
    const artistSpan = doc.createElement("span");
    artistSpan.className = "ac-card-artist";
    artistSpan.innerHTML = `<span class="ac-card-pen" aria-hidden="true">${PEN_GLYPH}</span> ${escapeHtml(artist)}`;
    foot.appendChild(artistSpan);
  }
  if (credit) {
    foot.appendChild(doc.createTextNode(" - "));
    const creditSpan = doc.createElement("span");
    creditSpan.className = "ac-card-credit";
    creditSpan.textContent = credit;
    foot.appendChild(creditSpan);
  }
  face.appendChild(foot);
  let layingOut = false;
  let rafId = 0;
  let lastFaceWidth = 0;
  const relayout = () => {
    if (disposed || layingOut) return;
    layingOut = true;
    try {
      relayoutCardFace({
        face,
        effectsEl,
        flavorEl,
        baseEffectPx,
        mainLineCount: main.length,
        isFlexEffects,
        echoEl,
        baseEchoPx
      });
    } finally {
      layingOut = false;
    }
  };
  const scheduleRelayout = () => {
    if (disposed) return;
    if (typeof requestAnimationFrame === "function") {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        relayout();
      });
    } else {
      relayout();
    }
  };
  let resizeObserver;
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver((entries) => {
      const nextWidth = entries[0]?.contentRect?.width ?? face.clientWidth;
      if (nextWidth === lastFaceWidth) return;
      lastFaceWidth = nextWidth;
      scheduleRelayout();
    });
    resizeObserver.observe(face);
  }
  const onFontsDone = () => scheduleRelayout();
  const fontSet = "fonts" in doc ? doc.fonts : void 0;
  if (fontSet?.ready) {
    void fontSet.ready.then(() => scheduleRelayout());
  }
  if (typeof fontSet?.addEventListener === "function") {
    fontSet.addEventListener("loadingdone", onFontsDone);
  }
  scheduleRelayout();
  const ready = Promise.allSettled(pendingLoads).then(() => {
    if (disposed) return;
    relayout();
    face.dataset["ready"] = "true";
    options.onReady?.();
  });
  return {
    element: face,
    ready,
    updateBgTransform: applyBgTransform,
    relayout,
    cleanup: () => {
      disposed = true;
      for (const stop of imgCleanups) stop();
      imgCleanups.length = 0;
      if (rafId && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (typeof fontSet?.removeEventListener === "function") {
        fontSet.removeEventListener("loadingdone", onFontsDone);
      }
      resizeObserver?.disconnect();
      resizeObserver = void 0;
      for (const u of revokeUrls) {
        try {
          URL.revokeObjectURL(u);
        } catch {
        }
      }
    }
  };
}

export {
  DEFAULT_BG_TRANSFORM,
  CARD_WIDTH,
  CARD_HEIGHT,
  VALID_FACTIONS,
  THREE_LANDMARK_HERO_RE,
  OFFICIAL_SET_LOGOS,
  permanentReminderText,
  heroStatLabels,
  resolveFactionCode,
  resolveRarityRef,
  isOutOfFactionRef,
  isFeatPermanent,
  isExpeditionPermanent,
  isLandmarkPermanent,
  hasTokenRecallCost,
  selectFrameType,
  frameVariantOf,
  FRAME_LAYOUTS,
  frameAssetPath,
  biomeVariants,
  collectorNumberOf,
  typeLineOf,
  artistNameOf,
  isRareDiffMarked,
  stripRareDiffMarker,
  resolveRareStatDiffs,
  goldBody,
  highlightRareEffectDiff,
  goldTokens,
  markGoldTokens,
  applyManualGold,
  markedEffectTexts,
  qrVersion,
  qrModules,
  makeQrNonce,
  buildQrPayload,
  ADOBE_RGB_FILTER_ID,
  createAdobeRgbFilterSvg,
  ensureAdobeRgbFilter,
  buildFontFaceCss,
  CARD_RENDERER_STYLES,
  injectCardRendererStyles,
  ensureCardFontsLoaded,
  normalizeBgTransform,
  buildQrSvg,
  renderCardElement
};
//# sourceMappingURL=chunk-6AHYQSBL.js.map
