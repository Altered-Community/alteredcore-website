import type { DeckLegality } from '../../../ui/metier/card-models';
import type { FormatRules } from './format-rules';
import type { Deck } from './models';

export type { DeckLegality };

export const UNKNOWN_LEGALITY: DeckLegality = { state: 'unknown', rules: [], errors: [], issues: [], checks: [] };

const RULE_LABELS: Record<string, string> = {
  hero: $localize`:@@core.legality.hero:Héros manquant ou invalide`,
  deckSize: $localize`:@@core.legality.deckSize:Nombre de cartes invalide`,
  faction: $localize`:@@core.legality.faction:Cartes de plusieurs factions`,
  sets: $localize`:@@core.legality.sets:Cartes de sets non autorisés`,
  bannedCards: $localize`:@@core.legality.bannedCards:Contient des cartes bannies`,
  suspendedCards: $localize`:@@core.legality.suspendedCards:Contient des cartes suspendues`,
  copies: $localize`:@@core.legality.copies:Trop de copies d’un même nom`,
  uniqueQuantity: $localize`:@@core.legality.uniqueQuantity:Trop de cartes uniques`,
  rareQuantity: $localize`:@@core.legality.rareQuantity:Trop de cartes rares`,
  exaltedQuantity: $localize`:@@core.legality.exaltedQuantity:Trop de cartes exaltées`,
  frontierUniques: $localize`:@@core.legality.frontierUniques:Cartes uniques hors de la liste Frontier`,
  cards: $localize`:@@core.legality.cards:Cartes inconnues`,
  pool: $localize`:@@core.legality.pool:Cartes hors de votre pool scellé`,
};

/** A rule as a requirement, for the list of passed and failed rules. */
const CHECK_LABELS: Record<string, string> = {
  hero: $localize`:@@core.check.hero:Un héros`,
  deckSize: $localize`:@@core.check.deckSize:Nombre de cartes`,
  faction: $localize`:@@core.check.faction:Toutes les cartes de la faction du héros`,
  sets: $localize`:@@core.check.sets:Sets autorisés`,
  bannedCards: $localize`:@@core.check.bannedCards:Aucune carte bannie`,
  suspendedCards: $localize`:@@core.check.suspendedCards:Aucune carte suspendue`,
  copies: $localize`:@@core.check.copies:Exemplaires d’un même nom`,
  uniqueQuantity: $localize`:@@core.check.uniqueQuantity:Cartes uniques`,
  rareQuantity: $localize`:@@core.check.rareQuantity:Cartes rares`,
  exaltedQuantity: $localize`:@@core.check.exaltedQuantity:Cartes exaltées`,
  frontierUniques: $localize`:@@core.check.frontierUniques:Uniques de la liste Frontier`,
  cards: $localize`:@@core.check.cards:Cartes existantes`,
  pool: $localize`:@@core.check.pool:Cartes de votre pool scellé`,
};

/** « Non légal », with the number of problems when there are some to show (« Non légal · 2 problèmes »). */
export function illegalLabel(problems: number): string {
  if (!problems) return $localize`:@@deck.page.illegal:Non légal`;
  return problems === 1
    ? $localize`:@@deck.bar.illegalOne:Non légal · ${problems}:count: problème`
    : $localize`:@@deck.bar.illegalMany:Non légal · ${problems}:count: problèmes`;
}

/** Problems to count on the « Non légal » badge: the API's messages, else its failed rules. */
export function problemCount(legality: DeckLegality): number {
  return legality.errors.length || legality.rules.length;
}

/** Label of a failed rule; an unknown key is shown as is. */
export function legalityRuleLabel(rule: string): string {
  return Object.hasOwn(RULE_LABELS, rule) ? RULE_LABELS[rule] : rule;
}

/** Label of a rule in the passed / failed list; an unknown key is shown as is. */
export function legalityCheckLabel(rule: string): string {
  return Object.hasOwn(CHECK_LABELS, rule) ? CHECK_LABELS[rule] : rule;
}

function isUnconstrainedRule(rule: string, rules: FormatRules): boolean {
  switch (rule) {
    case 'faction':
      return (rules.maxFactions ?? null) === null;
    case 'bannedCards':
      return rules.allowBanned === true;
    case 'suspendedCards':
      return rules.allowSuspended === true;
    case 'sets':
      return !!rules.sets && rules.sets.allowed.length === 0 && rules.sets.forbidden.length === 0;
    default:
      return false;
  }
}

/**
 * Omits passed checklist rows for rules the format does not constrain (e.g. `faction`, `bannedCards`,
 * `suspendedCards` in Sandbox/Test), while always preserving any failing check.
 */
export function filterLegalityForFormat(
  legality: DeckLegality,
  rules: FormatRules | null | undefined,
): DeckLegality {
  if (!rules || !legality.checks.length) return legality;
  const checks = legality.checks.filter((c) => !c.ok || !isUnconstrainedRule(c.rule, rules));
  return checks.length === legality.checks.length ? legality : { ...legality, checks };
}

function formatIssueMessage(issue: { code: string; reference?: string | null; message: string }): string {
  const ref = issue.reference?.trim();
  if (issue.code === 'card.unique.notInAllowlist' && ref && !issue.message.includes(ref)) {
    return `${issue.message} (${ref})`;
  }
  return issue.message;
}

/**
 * `legal`, `errors` (else `formatErrors`) and `legalityDetail` of a decks API deck; `null` when it has no `legal`.
 * `unknown`: `legal: false` without any problem (a draft, or a deck the API has not validated).
 */
export function legalityFromApi(
  deck: Pick<Deck, 'legal' | 'formatErrors' | 'legalityDetail' | 'errors'>,
  formatRules?: FormatRules | null,
): DeckLegality | null {
  if (typeof deck.legal !== 'boolean') return null;
  const detail = deck.legalityDetail;
  const checks = detail && !Array.isArray(detail) ? Object.entries(detail).filter(([k]) => k !== 'global').map(([rule, ok]) => ({ rule, ok: ok !== false })) : [];
  if (deck.legal) {
    return filterLegalityForFormat({ state: 'legal', rules: [], errors: [], issues: [], checks }, formatRules);
  }
  const issues = Array.isArray(deck.errors)
    ? deck.errors
        .filter((e) => !!e && typeof e.message === 'string')
        .map((e) => ({ ...e, message: formatIssueMessage(e) }))
    : [];
  const errors = issues.length ? issues.map((e) => e.message) : Array.isArray(deck.formatErrors) ? deck.formatErrors.map(String) : [];
  const rules = checks.filter((c) => !c.ok).map((c) => c.rule);
  return filterLegalityForFormat(
    { state: rules.length || errors.length ? 'illegal' : 'unknown', rules, errors, issues, checks },
    formatRules,
  );
}

