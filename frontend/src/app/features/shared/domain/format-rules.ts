import type { RarityLimit } from '../../../ui/metier/card-models';
import { setOfReference } from './card-art';

export type { RarityLimit };
import { familyOf, printKey, printParts } from './deck-prints';
import { rarityOf } from './deck-rules';
import { NON_DECKABLE_TYPES, isFoilerReference, type Card, type HydratedLine } from './models';

/**
 * A format's rules as the decks API describes them (`GET /api/formats`). The decks API validates every saved deck and is
 * the only judge of legality (`deck-legality.ts`); the editor only reads these to mark the cards behind a problem
 * (`deck-problems.ts`), to leave out of the search the cards the format refuses and to show the rarity caps.
 */
export interface FormatRules {
  code: string;
  label: string;
  hidden?: boolean;
  minCards: number | null;
  maxCards: number | null;
  allowBanned: boolean;
  allowSuspended: boolean;
  limits: {
    /** Uniques in the deck (0: none), `null` = no limit or by hero (`uniqueLimitsByHero`). */
    unique: number | null;
    rare: number | null;
    exalted: number | null;
    /** Copies of one card family (`AX_04`), across rarities, sets and prints. */
    maxCopiesPerName: number | null;
    /** Copies of one family at one rarity (Singleton: 1). */
    maxCopiesPerRarity: number | null;
  };
  /** Uniques by hero: limit → hero first names (lower case). */
  uniqueLimitsByHero?: Record<string, string[]> | null;
  maxFactions?: number | null;
  sets?: { allowed: string[]; forbidden: string[] } | null;
  /** Entries: full references, families (`BR_06`) or family + rarity (`OR_27_R1`); empty when the format allows them. */
  bannedCards?: string[] | null;
  suspendedCards?: string[] | null;
  /** Frontier: the only Uniques allowed (references); `null` = any. */
  uniqueAllowlist?: string[] | null;
  /** Active season code on seasonal formats (e.g. `"S5"` for Frontier). */
  season?: string | null;
}

/**
 * Derives the SearchApi season-scoped Frontier format id (e.g. `"S5"` → `"frontier_s05"`)
 * from a DeckApi format season code. Returns `undefined` when absent or unrecognized.
 */
export function frontierFormatFromSeason(season: string | null | undefined): string | undefined {
  const raw = season?.trim() ?? '';
  if (!raw) return undefined;
  if (/^frontier_[a-z0-9._-]+$/i.test(raw)) return raw.toLowerCase();
  const match = /^s(\d+)$/i.exec(raw);
  if (!match) return undefined;
  return `frontier_s${match[1].padStart(2, '0')}`;
}

/** Copies of one card when the format sets no limit (or its rules are not known yet). */
export const NO_COPY_LIMIT = 99;

/** Uniques allowed with this hero (Singleton: 3 to 5 by hero, the lowest when the hero is not listed); `null` = no limit. */
export function uniqueLimit(rules: FormatRules | null | undefined, heroName?: string | null): number | null {
  if (!rules) return null;
  const byHero = rules.uniqueLimitsByHero;
  if (!byHero || !Object.keys(byHero).length) return rules.limits.unique;
  const first = (heroName ?? '').trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  const found = Object.entries(byHero).find(([, names]) => names.some((n) => n.toLowerCase() === first));
  if (found) {
    const parsed = Number(found[0]);
    if (Number.isFinite(parsed)) return parsed;
  }
  const numeric = Object.keys(byHero)
    .map(Number)
    .filter((n) => Number.isFinite(n));
  return numeric.length ? Math.min(...numeric) : rules.limits.unique;
}

/** The format refuses every Unique. */
export function uniquesForbidden(rules: FormatRules | null | undefined): boolean {
  return (
    !!rules &&
    rules.limits.unique === 0 &&
    (!rules.uniqueLimitsByHero || Object.keys(rules.uniqueLimitsByHero).length === 0)
  );
}

/** True when `card` is a Hero, Token, Mana, or Foiler that cannot be added to a deck's main card list. */
export function isNonDeckableCard(card: Pick<Card, 'reference' | 'cardType'>): boolean {
  const t = (card.cardType?.reference || '').toUpperCase();
  return NON_DECKABLE_TYPES.has(t) || isFoilerReference(card.reference ?? '');
}

/**
 * Copies of one card (family + rarity) the format allows, the other cards of its family aside: 0 for
 * non-deckables (Hero, Token, Mana, Foiler) or a Unique where the format has none, 1 for a Unique, else the family
 * and rarity caps. No rules (not loaded): no cap for deckable cards.
 */
export function maxCopiesFor(card: Card, rules: FormatRules | null | undefined): number {
  if (isNonDeckableCard(card)) return 0;
  if (!rules) return NO_COPY_LIMIT;
  const perName = rules.limits.maxCopiesPerName;
  if (rarityOf(card) === 'UNIQUE') {
    if (uniquesForbidden(rules)) return 0;
    return perName === null ? NO_COPY_LIMIT : 1;
  }
  return Math.min(perName ?? NO_COPY_LIMIT, rules.limits.maxCopiesPerRarity ?? NO_COPY_LIMIT);
}

/**
 * Copies of one card the editor lets the player add. The copy limits do not stop the player, who may gather more cards
 * than the format allows before choosing which ones to remove (`deck-problems.ts` marks them). Still refused: a card the
 * format has no place for (`maxCopiesFor` 0) and a second copy of a Unique.
 */
export function maxAddable(card: Card, rules: FormatRules | null | undefined): number {
  const allowed = maxCopiesFor(card, rules);
  return allowed === 0 || rarityOf(card) === 'UNIQUE' ? allowed : NO_COPY_LIMIT;
}

/** A copy limit the deck exceeds: of a card family, or of one of its rarities (`rarity`, else `null`). */
export interface CopyOverrun {
  /** The first card of the family, or of the rarity, in the deck. */
  card: Card;
  count: number;
  max: number;
  rarity: string | null;
  /** The cards that share the limit (`printKey`). */
  keys: string[];
}

/** The copy limits (`maxCopiesPerName`, `maxCopiesPerRarity`) the deck exceeds, as the decks API counts them. */
export function copyOverruns(lines: readonly HydratedLine[], rules: FormatRules | null | undefined): CopyOverrun[] {
  if (!rules) return [];
  const out: CopyOverrun[] = [];
  const check = (max: number | null, perRarity: boolean) => {
    if (max === null) return;
    const groups = new Map<string, CopyOverrun>();
    for (const { card, quantity } of lines) {
      const family = familyOf(card.reference);
      if (!family || quantity <= 0 || isNonDeckableCard(card)) continue;
      const rarity = perRarity ? (printParts(card.reference)?.rarity ?? '') : null;
      const id = rarity === null ? family : `${family}_${rarity}`;
      const group = groups.get(id) ?? { card, count: 0, max, rarity, keys: [] };
      group.count += quantity;
      const key = printKey(card.reference);
      if (!group.keys.includes(key)) group.keys.push(key);
      groups.set(id, group);
    }
    out.push(...[...groups.values()].filter((g) => g.count > max));
  };
  check(rules.limits.maxCopiesPerName, false);
  check(rules.limits.maxCopiesPerRarity, true);
  return out;
}

function boosterReference(fullUpperRef: string): string | null {
  const p = fullUpperRef.split('_');
  if (p.length < 6 || (p[0] !== 'ALT' && p[0] !== 'FAN') || !/^\d+$/.test(p[4])) return null;
  p[2] = 'B';
  return p.join('_');
}

/** A ban-list entry (`ALT_…`/`FAN_…` reference, canonical booster reference, family `BR_06`, family + rarity `OR_27_R1`) covers this print. */
export function listed(entries: readonly string[] | null | undefined, reference: string): boolean {
  if (!entries?.length) return false;
  const full = reference.trim().toUpperCase();
  const booster = boosterReference(full);
  const parts = printParts(full);
  const family = parts ? `${parts.faction}_${parts.number}` : familyOf(full);
  const normRarity = parts ? (parts.rarity === 'R' ? 'R1' : parts.rarity) : null;
  return entries.some((raw) => {
    if (typeof raw !== 'string') return false;
    const e = raw.trim().toUpperCase();
    if (e.startsWith('ALT_') || e.startsWith('FAN_')) {
      return e === full || (booster !== null && e === booster);
    }
    if (!family) return false;
    const ep = e.split('_');
    if (ep.length < 2 || ep.length > 3 || !/^\d+$/.test(ep[1])) return false;
    const eFamily = `${ep[0]}_${String(Number(ep[1])).padStart(2, '0')}`;
    if (eFamily !== family) return false;
    if (ep.length === 2) return true;
    const eRarity = ep[2] === 'R' ? 'R1' : ep[2];
    return normRarity !== null && eRarity === normRarity;
  });
}

/** The format accepts this Unique: no list (`uniqueAllowlist`), or the Unique, or its booster print, is on it. */
export function uniqueListed(rules: FormatRules, reference: string): boolean {
  const list = rules.uniqueAllowlist;
  if (!list) return true;
  const full = reference.trim().toUpperCase();
  const booster = boosterReference(full);
  return list.includes(full) || (booster !== null && list.includes(booster));
}

/**
 * 3-state card legality verdict matching PHP `cacCardFormatVerdict()` (`features/cards/includes/functions.php`):
 * - `false`: explicitly banned/suspended (including via canonical booster reference for alt arts), Unique in a
 *   No-Unique format, or Unique missing from `uniqueAllowlist`.
 * - `null`: unknown from this print alone (invalid reference, format without `sets.allowed` such as Sealed, or
 *   card's set is in `sets.forbidden` / omitted from `sets.allowed`, where a reprint in an allowed set may be legal).
 * - `true`: legal in the format.
 */
export function cardFormatVerdict(
  card: Pick<Card, 'reference' | 'rarity'>,
  rules: FormatRules | null | undefined,
): boolean | null {
  if (!rules) return null;
  const full = (card.reference ?? '').trim().toUpperCase();
  const p = full.split('_');
  if (p.length < 6 || (p[0] !== 'ALT' && p[0] !== 'FAN') || !/^\d+$/.test(p[4])) return null;
  const set = p[1];
  const isUnique = (p[5]?.[0] ?? '') === 'U' || card.rarity?.reference?.toUpperCase() === 'UNIQUE';

  // Only the format's lists count: a card's own banned / suspended flags say "in at least one group's list", not this one.
  if (!rules.allowBanned && listed(rules.bannedCards, full)) return false;
  if (!rules.allowSuspended && listed(rules.suspendedCards, full)) return false;
  if (isUnique) {
    if (uniquesForbidden(rules)) return false;
    if (Array.isArray(rules.uniqueAllowlist)) {
      const allowed = rules.uniqueAllowlist.some((ref) => typeof ref === 'string' && ref.trim().toUpperCase() === full);
      if (!allowed) return false;
    }
  }
  const allowed = rules.sets?.allowed ?? [];
  const forbidden = rules.sets?.forbidden ?? [];
  if (!allowed.length || forbidden.includes(set) || !allowed.includes(set)) return null;
  return true;
}

/**
 * Whether the format lets `card` in at all, whatever the deck: its set (allowed, not forbidden), no Unique in a No
 * Unique format, in Frontier only the Uniques of its list, no banned or suspended card where they are refused. A hint
 * for the search: the decks API decides (a reprint of a card may be legal where this print's set is not).
 */
export function allowedInFormat(card: Card, rules: FormatRules | null | undefined): boolean {
  if (!rules) return true;
  const set = setOfReference(card.reference).trim().toUpperCase();
  if (rules.sets?.forbidden?.includes(set)) return false;
  if (rules.sets?.allowed?.length && !rules.sets.allowed.includes(set)) return false;
  if (maxCopiesFor(card, rules) === 0) return false;
  if (rules.uniqueAllowlist && rarityOf(card) === 'UNIQUE') {
    const full = card.reference.trim().toUpperCase();
    if (!rules.uniqueAllowlist.some((ref) => typeof ref === 'string' && ref.trim().toUpperCase() === full)) return false;
  }
  // Only the format's lists count: a card's own banned / suspended flags say "in at least one group's list", not this one.
  if (!rules.allowBanned && listed(rules.bannedCards, card.reference)) return false;
  return !(!rules.allowSuspended && listed(rules.suspendedCards, card.reference));
}

/** Why a card cannot be added at all in this format (non-deckable card, or a Unique where the format has none), else `null`. */
export function addBlockedReason(card: Card, rules: FormatRules | null | undefined, formatLabel: string): string | null {
  if (isNonDeckableCard(card)) return $localize`:@@core.rules.nonDeckable:Carte non jouable dans un deck`;
  if (maxCopiesFor(card, rules) > 0) return null;
  return $localize`:@@core.rules.noUniques:Cartes uniques interdites en ${formatLabel}:format:`;
}

/** Rares, Exalteds and Uniques against the format's caps (the hero's for Uniques); a rarity without a cap is left out. */
export function rarityLimits(
  counts: { R: number; E: number; U: number },
  rules: FormatRules | null | undefined,
  heroName?: string | null,
): RarityLimit[] {
  if (!rules) return [];
  const all: { key: RarityLimit['key']; count: number; limit: number | null }[] = [
    { key: 'R', count: counts.R, limit: rules.limits.rare },
    { key: 'E', count: counts.E, limit: rules.limits.exalted },
    { key: 'U', count: counts.U, limit: uniqueLimit(rules, heroName) },
  ];
  return all.filter((r): r is RarityLimit => r.limit !== null);
}

/**
 * The deck's card count against the format's bounds: `bound` is the minimum, or the maximum once the deck is over it
 * (`null` when the format sets neither, or its rules are not known yet); `outside` below the minimum or above the maximum.
 */
export interface CardCount {
  total: number;
  bound: number | null;
  outside: boolean;
}

export function cardCount(total: number, rules: FormatRules | null | undefined): CardCount {
  const min = rules?.minCards ?? null;
  const max = rules?.maxCards ?? null;
  if (max !== null && total > max) return { total, bound: max, outside: true };
  if (min !== null) return { total, bound: min, outside: total < min };
  return { total, bound: null, outside: false };
}
