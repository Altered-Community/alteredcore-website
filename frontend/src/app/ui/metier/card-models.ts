import {
  collectorNumberOf,
  parseCardReference,
  rarityFromReference as cdnRarityFromReference,
  resolveLocalizedText,
} from '@ac/card-renderer';
import type { Locale } from '../../core/i18n/locale.service';
import type { RarityCounts } from '../chips/rarity';
import type { RichPart } from '../fields/types';

export type { Locale, RarityCounts };

export type RarityRef = 'COMMON' | 'RARE' | 'UNIQUE' | 'EXALTED' | string;
export type CardTypeRef =
  | 'CHARACTER'
  | 'SPELL'
  | 'LANDMARK_PERMANENT'
  | 'EXPEDITION_PERMANENT'
  | 'PERMANENT'
  | 'HERO'
  | 'TOKEN'
  | string;

export type Localized = Record<string, string | undefined>;

export interface Faction {
  id?: number;
  name: string;
  code: string;
  position?: number;
}

export interface CardType {
  id?: number;
  reference: CardTypeRef;
  name?: Localized | string;
}

export interface CardSet {
  name?: string;
  /** Optional per-locale display names (`en`, `fr`, …) from CardApi (`set.names`). */
  names?: Localized;
  /** True when `name` comes from an English-only source (e.g. SearchApi `/api/v2/card`). */
  englishOnly?: boolean;
  code?: string;
  reference?: string;
}

export interface CardRarity {
  id?: number;
  reference: RarityRef;
  name?: Localized | string;
}

export interface Card {
  reference: string;
  name?: Localized | string;
  rarity?: CardRarity;
  faction?: Faction;
  cardType?: CardType;
  cardSubTypes?: { reference?: string; name?: Localized | string }[];
  mainCost?: number | null;
  recallCost?: number | null;
  /** Formatted costs (`"#5#"` marks a Rare divergence from the family's Common print). */
  displayCosts?: {
    main?: number | string | null;
    recall?: number | string | null;
  };
  displayPowers?: {
    forest?: number | string | null;
    mountain?: number | string | null;
    ocean?: number | string | null;
  };
  forestPower?: number | null;
  mountainPower?: number | null;
  oceanPower?: number | null;
  /** Hero Reserve zone slot capacity (usually 2; emitted by unified search & CardApi). */
  reserve?: number | null;
  /** Hero Landmark zone slot capacity (2 or 3 for 3-landmark heroes; emitted by unified search & CardApi). */
  permanent?: number | null;
  mainEffect?: Localized | string | null;
  echoEffect?: Localized | string | (Localized | string)[] | null;
  /** Printed collector number, e.g. `ROC-002-U-1`: tells two uniques of the same card apart. */
  collectorNumberFormatedId?: string;
  /** Unique whose faction differs from the printed card it belongs to. */
  transfuge?: boolean;
  artists?: { name: string }[];
  /** `/api/cards?locale=` returns a URL string; batch and card groups return a locale map. */
  imagePath?: Localized | string;
  set?: CardSet;
  isBanned?: boolean;
  isErrated?: boolean;
  isSuspended?: boolean;
  /** True when community-rendered images exist on the community CDN (takes priority over official CDN). */
  hasCommunityImages?: boolean;
  /** Monotonically increasing cache-buster for community-rendered card images. */
  imageVersion?: number;
  /** Formats a Unique is played in (`['FRONTIER']` when it is on the Frontier list), from the cards API. */
  gameplayFormat?: string[];
}

export type DeckFormat =
  | 'standard'
  | 'nuc'
  | 'singleton'
  | 'singleton_nuc'
  | 'sandbox'
  | 'test'
  | 'frontier'
  | 'sealed';

export interface DeckHero {
  reference: string;
  name: string;
  faction: string;
  /**
   * Picked without « Alt arts »: the deck pins no print for it, the player's global preference shows (`DeckStore`).
   */
  defaultArt?: boolean;
}

/** One legality problem of a deck, from the decks API (`errors`), translated with `?locale=`. */
export interface DeckIssue {
  /** Stable code (`card.family.copies`, `deck.size`…), see the decks API's `Validation/ValidationError.cs`. */
  code: string;
  /** The card the problem is about (canonical reference), `null` for a deck-level problem. */
  reference: string | null;
  message: string;
}

/**
 * A deck's legality, from the decks API (a guest deck, which it never sees, has the editor's: `deck-problems.ts`): it validates every save (not a deck saved as a draft) and answers with
 * `legal`, `errors` (`{code, reference, message}`, translated with `?locale=`), `formatErrors` (their messages) and
 * `legalityDetail` (rule → passed).
 */
export interface DeckLegality {
  state: 'legal' | 'illegal' | 'unknown';
  /** Failed rules (`legalityDetail` keys). */
  rules: string[];
  /** Messages of the problems (`errors`, else `formatErrors`). */
  errors: string[];
  /** The problems with their code and card (`errors`); empty with the former decks API. */
  issues: DeckIssue[];
  /** Every rule of `legalityDetail`, passed or failed, in the API's order. */
  checks: { rule: string; ok: boolean }[];
}

/** A deck's games in tournament, all tournaments together. */
export interface TournamentRecord {
  wins: number;
  losses: number;
  /** Share of the games won, 0 to 100, rounded; `null` without a won or lost game. */
  winRate: number | null;
  /** Names of the tournaments, most recent first. */
  tournaments: string[];
}

export interface DeckListItem {
  id: string;
  name: string;
  hero: DeckHero | null;
  format: DeckFormat;
  formatLabel: string;
  formatTone: 'blue' | 'violet' | 'neutral';
  legal: boolean;
  /** The decks API's verdict and problems (`unknown` for a guest deck), for the « Non légal » badge's window. */
  legality: DeckLegality;
  /** `isDraft` of the decks API: archived (hidden in BGA). */
  draft: boolean;
  isPublic: boolean;
  /** Owner's pseudo (`owner.pseudo` on public decks), else the username when the API exposes it. */
  author: string | null;
  total: number;
  rarity: RarityCounts;
  guest: boolean;
  /** Last modification: see `lastModified`. */
  updatedAt: string;
  /** `createdAt` of the deck, `''` when absent or not a valid date. */
  createdAt: string;
  /** `upvoteCount` / `hasUpvoted` of the decks API. */
  likes: number;
  liked: boolean;
  /** Starter Deck Contest winner (contest tab only). */
  winner?: boolean;
  /** Record over every tournament the deck was played in; `null` when it has none. */
  tournament: TournamentRecord | null;
}

export interface AbilityRef {
  id: number;
  /** Additional idGds merged into this option when distinct EN wordings share the same localized label. */
  extraIds?: number[];
  text: string;
  /** `alteredicons` glyph printed before the text ({H} main, {R} réserve, {J} partout, {T} épuiser). */
  glyph?: string;
  /** The text as the card prints it (`{D}` symbols, keywords in bold), when it has more than plain words; `text` is its plain reading. */
  rich?: RichPart[];
  /** True when this ability part only appears on Spell cards (legacy fallback when `typeRank` is absent). */
  spellOnly?: boolean;
  /** Ordering tier in effect pickers: 0 = Character (incl. Uniques), 1 = Spell, 2 = rest (Permanents, Heroes…). */
  typeRank?: 0 | 1 | 2;
}

export interface EffectBlock {
  id: string;
  triggers: AbilityRef[];
  conditions: AbilityRef[];
  effects: AbilityRef[];
}

export interface SetInfo {
  reference: string;
  name: string;
}

/** A rarity the format caps: its copies in the deck and the cap. */
export interface RarityLimit {
  key: 'R' | 'E' | 'U';
  count: number;
  limit: number;
}

/**
 * Autosave of the open deck: nothing changed yet (`idle`), a change waits for the save delay
 * (`pending`), a request is running (`saving`), everything is written (`saved`), or the last
 * save failed (`error`, message in `saveError`).
 */
export type DeckSaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

export const FACTION_OPTIONS = [
  { code: 'AX', name: 'Axiom' },
  { code: 'BR', name: 'Bravos' },
  { code: 'LY', name: 'Lyra' },
  { code: 'MU', name: 'Muna' },
  { code: 'OR', name: 'Ordis' },
  { code: 'YZ', name: 'Yzmir' },
] as const;

/** Parts of a card reference `{ALT|FAN}_{SET}_{PRODUCT}_{FACTION}_{NUM}_{RARITY}[_{SERIAL}]`. */
export interface PrintParts {
  set: string;
  product: string;
  faction: string;
  /** Collector number, two digits at least (`04`). */
  number: string;
  /** `C`, `R1`, `R2`, `E`, `U`. */
  rarity: string;
  /** Unique serial, `null` otherwise. */
  serial: string | null;
}

export function printParts(reference: string): PrintParts | null {
  const parsed = parseCardReference(reference);
  if (!parsed) return null;
  return {
    set: parsed.set,
    product: parsed.product,
    faction: parsed.faction,
    number: parsed.number,
    rarity: parsed.rarity,
    serial: parsed.serial,
  };
}

export function localizedText(
  value: Localized | string | null | undefined,
  locale: string,
  fallbackLocale?: string,
): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (fallbackLocale) {
    return value[locale] || value[fallbackLocale] || resolveLocalizedText(value, locale);
  }
  return resolveLocalizedText(value, locale);
}

export type KnownRarity = 'COMMON' | 'RARE' | 'UNIQUE' | 'EXALTED';

export function rarityFromReference(ref: string): KnownRarity {
  return cdnRarityFromReference(ref);
}

/** Normalizes full or short API rarity codes (`C`/`COMMON`, `R`/`R1`/`R2`/`RARE`, `E`/`EXALTED`, `U`/`UNIQUE`). */
export function normalizeRarityRef(raw: string | null | undefined): KnownRarity | null {
  const up = raw?.trim().toUpperCase() ?? '';
  if (!up) return null;
  if (up === 'C' || up === 'COMMON') return 'COMMON';
  if (up === 'R' || up === 'R1' || up === 'R2' || up === 'RARE') return 'RARE';
  if (up === 'E' || up === 'EXALTED') return 'EXALTED';
  if (up === 'U' || up === 'UNIQUE') return 'UNIQUE';
  return null;
}

export function rarityOf(card: Card): KnownRarity {
  return normalizeRarityRef(card.rarity?.reference) ?? rarityFromReference(card.reference);
}

const percentFormatters = new Map<string, Intl.NumberFormat>();
const precisePercentFormatters = new Map<string, Intl.NumberFormat>();

function getPercentFormatter(locale: string): Intl.NumberFormat {
  let fmt = percentFormatters.get(locale);
  if (!fmt) {
    fmt = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 });
    percentFormatters.set(locale, fmt);
  }
  return fmt;
}

function getPrecisePercentFormatter(locale: string): Intl.NumberFormat {
  let fmt = precisePercentFormatters.get(locale);
  if (!fmt) {
    fmt = new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 });
    precisePercentFormatters.set(locale, fmt);
  }
  return fmt;
}

/** Rounded percentage with its extremes: 0 %, « < 1 % », « > 99 % », 100 %. */
export function formatPercent(p: number, locale: string): string {
  const fmt = getPercentFormatter(locale);
  if (!Number.isFinite(p) || p <= 0) return fmt.format(0);
  if (p >= 1) return fmt.format(1);
  if (p < 0.01) return `< ${fmt.format(0.01)}`;
  if (p > 0.99) return `> ${fmt.format(0.99)}`;
  return fmt.format(p);
}

/** Two-decimal percentage (tooltip of the headline numbers). */
export function formatPrecisePercent(p: number, locale: string): string {
  const safe = Number.isFinite(p) ? p : 0;
  return getPrecisePercentFormatter(locale).format(safe);
}

/** Collector number, or one derived from the reference like the renderer does. */
export function collectorNumber(card: Card): string {
  return collectorNumberOf(card);
}
