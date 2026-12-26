import { filterLegalityForFormat, illegalLabel, legalityFromApi, legalityRuleLabel, problemCount } from './deck-legality';
import type { FormatRules } from './format-rules';

describe('deck legality', () => {
  it('reads the decks API verdict, its rules and its translated problems', () => {
    expect(legalityFromApi({ legal: true, legalityDetail: { hero: true, global: true } })).toEqual({
      state: 'legal',
      rules: [],
      errors: [],
      issues: [],
      checks: [{ rule: 'hero', ok: true }],
    });
    const legality = legalityFromApi({
      legal: false,
      formatErrors: ['old message'],
      errors: [{ code: 'card.banned', reference: 'ALT_CORE_B_BR_06_C', message: 'La carte « X » est bannie.' }],
      legalityDetail: { global: false, hero: true, deckSize: false, bannedCards: false },
    });
    expect(legality).toMatchObject({ state: 'illegal', rules: ['deckSize', 'bannedCards'], errors: ['La carte « X » est bannie.'] });
    expect(legality?.checks).toEqual([
      { rule: 'hero', ok: true },
      { rule: 'deckSize', ok: false },
      { rule: 'bannedCards', ok: false },
    ]);
    expect(problemCount(legality!)).toBe(1);
  });

  it('falls back on `formatErrors` with the former decks API (no `errors`)', () => {
    expect(legalityFromApi({ legal: false, formatErrors: ['ALT_X is banned'], legalityDetail: { bannedCards: false } })).toMatchObject({
      state: 'illegal',
      errors: ['ALT_X is banned'],
      issues: [],
    });
  });

  it('shows no verdict for a draft the API has not checked, nor without `legal`', () => {
    expect(legalityFromApi({ legal: false, errors: [], formatErrors: null, legalityDetail: null })?.state).toBe('unknown');
    expect(legalityFromApi({})).toBeNull();
  });

  it('labels the rules and the « Non légal » badge', () => {
    expect(legalityRuleLabel('deckSize')).toBe('Nombre de cartes invalide');
    expect(legalityRuleLabel('mystery')).toBe('mystery');
    expect(illegalLabel(0)).toBe('Non légal');
    expect(illegalLabel(2)).toBe('Non légal · 2 problèmes');
  });

  it('omits unconstrained format checks (Sandbox/Test: faction, bannedCards, suspendedCards) while keeping failures', () => {
    const sandboxRules: FormatRules = {
      code: 'sandbox',
      label: 'Sandbox',
      minCards: 4,
      maxCards: 100,
      allowBanned: true,
      allowSuspended: true,
      maxFactions: null,
      limits: { unique: null, rare: null, exalted: null, maxCopiesPerName: null, maxCopiesPerRarity: null },
    };
    const raw = legalityFromApi({
      legal: true,
      legalityDetail: {
        global: true,
        hero: true,
        deckSize: true,
        faction: true,
        sets: true,
        bannedCards: true,
        suspendedCards: true,
        cards: true,
      },
    })!;
    const filtered = filterLegalityForFormat(raw, sandboxRules);
    expect(filtered.checks.map((c) => c.rule)).toEqual(['hero', 'deckSize', 'sets', 'cards']);
  });

  it('appends Unique reference to card.unique.notInAllowlist only when absent from message', () => {
    const legacy = legalityFromApi({
      legal: false,
      legalityDetail: { global: false, frontierUniques: false },
      errors: [
        {
          code: 'card.unique.notInAllowlist',
          reference: 'ALT_COREKS_B_AX_04_U_1',
          message: 'La carte unique « Élémentaire de Kélon » ne fait pas partie de la liste autorisée du format Frontier.',
        },
        {
          code: 'card.unique.notInAllowlist',
          reference: 'ALT_COREKS_B_AX_04_U_2',
          message: 'La carte unique « Élémentaire de Kélon » (ALT_COREKS_B_AX_04_U_2) ne fait pas partie de la liste autorisée du format Frontier.',
        },
      ],
    })!;
    expect(legacy.errors).toEqual([
      'La carte unique « Élémentaire de Kélon » ne fait pas partie de la liste autorisée du format Frontier. (ALT_COREKS_B_AX_04_U_1)',
      'La carte unique « Élémentaire de Kélon » (ALT_COREKS_B_AX_04_U_2) ne fait pas partie de la liste autorisée du format Frontier.',
    ]);
  });
});
