import { localizedText, type DeckLegality } from '../../../ui/metier/card-models';
import { cardLocale } from '../../../core/i18n/locale-state';
import { printKey } from './deck-prints';
import { rarityOf, typeOf } from './deck-rules';
import { cardCount, copyOverruns, isNonDeckableCard, listed, uniqueLimit, uniqueListed, uniquesForbidden, type FormatRules } from './format-rules';
import type { Card, DeckHero, HydratedLine } from './models';

/**
 * What the editor can tell of a deck's legality by itself, from the format's rules (`GET /api/formats`), with the decks
 * API's codes and messages (DeckApi `Validation/`). It gives:
 *
 * - the cards behind each problem, whatever the rule: the API names no card for a deck-level problem (too many Uniques,
 *   several factions) and only one for a card family;
 * - the problems of a guest deck, which the API never validates.
 *
 * Not told here, the API only: unknown cards, sets (a reprint in an allowed set makes the card legal), Sealed pools.
 */
export interface DeckProblem {
  /** The decks API's code. */
  code: string;
  /** The rule it breaks (`legalityDetail` key). */
  rule: string;
  message: string;
  /** The cards behind it (`printKey`), none for the deck's size or a missing hero. */
  keys: string[];
}

/**
 * The rules about several cards together: the API's answer, of the last save, names at most one of them. Told here in
 * full, its own are left out on the cards.
 */
const GROUP_CODES = new Set([
  'card.unique.copies',
  'card.family.copies',
  'card.family.rarityCopies',
  'deck.factions.multiple',
  'deck.factions.tooMany',
  'deck.uniques.notAllowed',
  'deck.uniques.tooMany',
  'deck.uniques.heroLimit',
  'deck.rares.tooMany',
  'deck.exalted.tooMany',
]);

const nameOf = (card: Card) => localizedText(card.name, cardLocale()) || card.reference;
const keysOf = (lines: readonly HydratedLine[]) => [...new Set(lines.map((l) => printKey(l.card.reference)))];
const copiesOf = (lines: readonly HydratedLine[]) => lines.reduce((n, l) => n + l.quantity, 0);

/** The problems of a deck (`lines`: hero left out) in the API's order; none until the rules are known. */
export function deckProblems(lines: readonly HydratedLine[], hero: DeckHero | null, rules: FormatRules | null | undefined): DeckProblem[] {
  if (!rules) return [];
  const cards = lines.filter((l) => l.quantity > 0 && typeOf(l.card) !== 'HERO');
  const playable = cards.filter((l) => !isNonDeckableCard(l.card));
  return [
    ...sizeProblems(cards, hero, rules),
    ...factionProblems(cards, hero, rules),
    ...bannedProblems(cards, hero, rules),
    ...copyProblems(playable, rules),
    ...rarityProblems(playable, hero, rules),
    ...allowlistProblems(playable, rules),
  ];
}

function sizeProblems(cards: readonly HydratedLine[], hero: DeckHero | null, rules: FormatRules): DeckProblem[] {
  const out: DeckProblem[] = [];
  if (!hero) {
    out.push({ code: 'deck.hero.count', rule: 'hero', message: $localize`:@@core.problem.hero:Le deck doit contenir exactement 1 héros (0 trouvé).`, keys: [] });
  }
  const count = copiesOf(cards);
  const min = rules.minCards ?? 0;
  const max = rules.maxCards;
  if (cardCount(count, rules).outside) {
    out.push(
      max === null
        ? { code: 'deck.size.min', rule: 'deckSize', message: $localize`:@@core.problem.sizeMin:Le deck doit contenir au moins ${min}:min: cartes (hors héros), il en contient ${count}:count:.`, keys: [] }
        : { code: 'deck.size', rule: 'deckSize', message: $localize`:@@core.problem.size:Le deck doit contenir entre ${min}:min: et ${max}:max: cartes (hors héros), il en contient ${count}:count:.`, keys: [] },
    );
  }
  return out;
}

/** With one faction allowed, the cards out of the hero's; with several (Sealed) or no hero, no card is more at fault than another. */
function factionProblems(cards: readonly HydratedLine[], hero: DeckHero | null, rules: FormatRules): DeckProblem[] {
  const max = rules.maxFactions ?? null;
  if (max === null) return [];
  const factionOf = (code: string | null | undefined) => (code && code !== 'NE' ? code : null);
  const own = factionOf(hero?.faction);
  const factions = [...new Set([...cards.map((l) => factionOf(l.card.faction?.code)), own])].filter((f) => f !== null);
  if (factions.length <= max) return [];
  const list = factions.join(', ');
  if (max > 1) {
    return [{ code: 'deck.factions.tooMany', rule: 'faction', message: $localize`:@@core.problem.factionsTooMany:Le deck contient des cartes de ${factions.length}:count: factions (max ${max}:max:) : ${list}:factions:.`, keys: [] }];
  }
  const outside = own ? cards.filter((l) => (factionOf(l.card.faction?.code) ?? own) !== own) : [];
  return [{ code: 'deck.factions.multiple', rule: 'faction', message: $localize`:@@core.problem.factions:Le deck contient des cartes de plusieurs factions : ${list}:factions:.`, keys: keysOf(outside) }];
}

function bannedProblems(cards: readonly HydratedLine[], hero: DeckHero | null, rules: FormatRules): DeckProblem[] {
  const all = [...cards.map((l) => ({ reference: l.card.reference, name: nameOf(l.card) })), ...(hero ? [{ reference: hero.reference, name: hero.name }] : [])];
  const out = new Map<string, DeckProblem>();
  for (const { reference, name } of all) {
    const key = printKey(reference);
    if (!rules.allowBanned && listed(rules.bannedCards, reference)) {
      out.set(`banned ${key}`, { code: 'card.banned', rule: 'bannedCards', message: $localize`:@@core.problem.banned:La carte « ${name}:card: » est bannie.`, keys: [key] });
    }
    if (!rules.allowSuspended && listed(rules.suspendedCards, reference)) {
      out.set(`suspended ${key}`, { code: 'card.suspended', rule: 'suspendedCards', message: $localize`:@@core.problem.suspended:La carte « ${name}:card: » est suspendue.`, keys: [key] });
    }
  }
  return [...out.values()];
}

function copyProblems(cards: readonly HydratedLine[], rules: FormatRules): DeckProblem[] {
  const out: DeckProblem[] = [];
  // Where rarities have their own limit (Singleton), it covers the Uniques; where Uniques are refused, that says enough.
  if (rules.limits.maxCopiesPerName !== null && rules.limits.maxCopiesPerRarity === null && !uniquesForbidden(rules)) {
    for (const l of cards.filter((c) => rarityOf(c.card) === 'UNIQUE' && c.quantity > 1)) {
      out.push({ code: 'card.unique.copies', rule: 'copies', message: $localize`:@@core.problem.uniqueCopies:La carte unique « ${nameOf(l.card)}:card: » ne peut être présente qu’en 1 exemplaire (${l.quantity}:count: trouvés).`, keys: keysOf([l]) });
    }
  }
  for (const { card, count, max, rarity, keys } of copyOverruns(cards, rules)) {
    const name = nameOf(card);
    out.push(
      rarity === null
        ? { code: 'card.family.copies', rule: 'copies', message: $localize`:@@core.problem.copies:La carte « ${name}:card: » dépasse ${max}:max: exemplaires (${count}:count: toutes raretés et impressions confondues).`, keys }
        : { code: 'card.family.rarityCopies', rule: 'copies', message: $localize`:@@core.problem.rarityCopies:La carte « ${name}:card: » a ${count}:count: exemplaires en rareté ${rarity}:rarity: (max ${max}:max: par rareté).`, keys },
    );
  }
  return out;
}

/** Too many Uniques, Rares or Exalteds: every card of the rarity, any of them can go. */
function rarityProblems(cards: readonly HydratedLine[], hero: DeckHero | null, rules: FormatRules): DeckProblem[] {
  const out: DeckProblem[] = [];
  const check = (rarity: 'UNIQUE' | 'RARE' | 'EXALTED', max: number | null, problem: (max: number, count: number) => Omit<DeckProblem, 'keys'>) => {
    const some = cards.filter((l) => rarityOf(l.card) === rarity);
    const count = copiesOf(some);
    if (max !== null && count > max) out.push({ ...problem(max, count), keys: keysOf(some) });
  };
  check('UNIQUE', uniqueLimit(rules, hero?.name), (max, count) => {
    const rule = 'uniqueQuantity';
    if (uniquesForbidden(rules)) return { code: 'deck.uniques.notAllowed', rule, message: $localize`:@@core.problem.uniquesNotAllowed:Ce format n’autorise pas les cartes uniques (${count}:count: trouvée(s)).` };
    if (hero && Object.keys(rules.uniqueLimitsByHero ?? {}).length) {
      return { code: 'deck.uniques.heroLimit', rule, message: $localize`:@@core.problem.uniquesHero:Le héros « ${hero.name}:card: » autorise au maximum ${max}:max: cartes uniques (${count}:count: trouvées).` };
    }
    return { code: 'deck.uniques.tooMany', rule, message: $localize`:@@core.problem.uniques:Ce format autorise au maximum ${max}:max: cartes uniques (${count}:count: trouvées).` };
  });
  check('RARE', rules.limits.rare, (max, count) => ({
    code: 'deck.rares.tooMany',
    rule: 'rareQuantity',
    message: $localize`:@@core.problem.rares:Ce format autorise au maximum ${max}:max: cartes rares (${count}:count: trouvées).`,
  }));
  check('EXALTED', rules.limits.exalted, (max, count) => ({
    code: 'deck.exalted.tooMany',
    rule: 'exaltedQuantity',
    message: $localize`:@@core.problem.exalted:Ce format autorise au maximum ${max}:max: cartes exaltées (${count}:count: trouvées).`,
  }));
  return out;
}

function uniqueDisplayName(card: Card): string {
  const name = nameOf(card);
  return name === card.reference ? name : `${name} (${card.reference})`;
}

function allowlistProblems(cards: readonly HydratedLine[], rules: FormatRules): DeckProblem[] {
  return cards
    .filter((l) => rarityOf(l.card) === 'UNIQUE' && !uniqueListed(rules, l.card.reference))
    .map((l) => ({
      code: 'card.unique.notInAllowlist',
      rule: 'frontierUniques',
      message: $localize`:@@core.problem.allowlist:La carte unique « ${uniqueDisplayName(l.card)}:card: » ne fait pas partie de la liste autorisée du format ${rules.label}:format:.`,
      keys: keysOf([l]),
    }));
}

/** The rules `deckProblems` checks in this format, in the order of the API's `legalityDetail`. */
function checkedRules({ limits, uniqueLimitsByHero, uniqueAllowlist, maxFactions, allowBanned, allowSuspended }: FormatRules): string[] {
  const copies = limits.maxCopiesPerName !== null || limits.maxCopiesPerRarity !== null;
  return [
    'hero',
    'deckSize',
    ...((maxFactions ?? null) !== null ? ['faction'] : []),
    ...(!allowBanned ? ['bannedCards'] : []),
    ...(!allowSuspended ? ['suspendedCards'] : []),
    ...(copies ? ['copies'] : []),
    ...(limits.unique !== null || uniqueLimitsByHero ? ['uniqueQuantity'] : []),
    ...(limits.rare !== null ? ['rareQuantity'] : []),
    ...(limits.exalted !== null ? ['exaltedQuantity'] : []),
    ...(uniqueAllowlist ? ['frontierUniques'] : []),
  ];
}

/** The legality of a guest deck: illegal with a problem, else `unknown`, as the API alone checks the other rules. */
export function guestLegality(problems: readonly DeckProblem[], rules: FormatRules | null | undefined): DeckLegality {
  const failed = new Set(problems.map((p) => p.rule));
  return {
    state: problems.length ? 'illegal' : 'unknown',
    rules: [...failed],
    errors: problems.map((p) => p.message),
    issues: [],
    checks: rules ? checkedRules(rules).map((rule) => ({ rule, ok: !failed.has(rule) })) : [],
  };
}

/**
 * The problems to show on each card (`printKey`): the editor's own, up to date before the save, and those only the API
 * tells. `known`: the format's rules are, else the API's are all there is.
 */
export function cardIssues(problems: readonly DeckProblem[], legality: DeckLegality, known: boolean): ReadonlyMap<string, readonly string[]> {
  const byKey = new Map<string, Map<string, string>>();
  const add = (key: string, code: string, message: string) => {
    const messages = byKey.get(key) ?? new Map<string, string>();
    if (!messages.has(code)) messages.set(code, message);
    byKey.set(key, messages);
  };
  for (const p of problems) for (const key of p.keys) add(key, p.code, p.message);
  for (const { code, reference, message } of legality.issues) {
    if (reference && !(known && GROUP_CODES.has(code))) add(printKey(reference), code, message);
  }
  return new Map([...byKey].map(([key, messages]) => [key, [...messages.values()]]));
}
