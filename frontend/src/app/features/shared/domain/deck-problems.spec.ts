import { UNKNOWN_LEGALITY, legalityFromApi } from './deck-legality';
import { cardIssues, deckProblems, guestLegality } from './deck-problems';
import type { FormatRules } from './format-rules';
import type { DeckHero, HydratedLine } from './models';

const hero: DeckHero = { reference: 'ALT_CORE_B_YZ_03_C', name: 'Afanas & Senka', faction: 'YZ' };
const line = (reference: string, quantity = 1, faction = 'YZ'): HydratedLine => ({
  card: { reference, name: `Carte ${reference.split('_')[4]}`, cardType: { reference: 'CHARACTER' }, faction: { code: faction, name: faction } },
  quantity,
});
const rules = (over: Partial<FormatRules> = {}, limits: Partial<FormatRules['limits']> = {}): FormatRules => ({
  code: 'standard',
  label: 'Standard',
  minCards: null,
  maxCards: null,
  allowBanned: false,
  allowSuspended: false,
  maxFactions: 1,
  ...over,
  limits: { unique: 3, rare: 15, exalted: 3, maxCopiesPerName: 3, maxCopiesPerRarity: null, ...limits },
});
/** code → the cards marked. */
const marked = (lines: HydratedLine[], r: FormatRules, h: DeckHero | null = hero) => Object.fromEntries(deckProblems(lines, h, r).map((p) => [p.code, p.keys]));
const uniques = [1, 2, 3, 4].map((n) => line(`ALT_CORE_B_YZ_1${n}_U_${n}`));

describe('deck problems', () => {
  it('finds nothing in a deck within the rules, nor before the rules are known', () => {
    expect(deckProblems([...uniques.slice(0, 3), line('ALT_CORE_B_YZ_20_E', 3)], hero, rules())).toEqual([]);
    expect(deckProblems(uniques, hero, null)).toEqual([]);
  });

  it('marks every Unique, Rare or Exalted when there are too many, like the copies of a card', () => {
    const lines = [...uniques, line('ALT_CORE_B_YZ_20_E', 3), line('ALT_CORE_B_YZ_21_E', 2), line('ALT_CORE_B_YZ_20_C', 1), line('ALT_CORE_B_YZ_22_R1', 2)];
    expect(marked(lines, rules({}, { rare: 1 }))).toEqual({
      'card.family.copies': ['YZ_20_E', 'YZ_20_C'],
      'deck.uniques.tooMany': uniques.map((l) => l.card.reference),
      'deck.rares.tooMany': ['YZ_22_R1'],
      'deck.exalted.tooMany': ['YZ_20_E', 'YZ_21_E'],
    });
    expect(deckProblems(uniques, hero, rules())[0].message).toBe('Ce format autorise au maximum 3 cartes uniques (4 trouvées).');
  });

  it('marks the Uniques against the hero’s limit, or where the format has none', () => {
    const byHero = rules({ uniqueLimitsByHero: { '3': ['teija'], '5': ['afanas'] } }, { unique: null, maxCopiesPerRarity: 1 });
    expect(marked(uniques, byHero)).toEqual({});
    expect(Object.keys(marked(uniques, byHero, { ...hero, name: 'Teija & Nauraa' }))).toEqual(['deck.uniques.heroLimit']);
    // Singleton without a hero falls back to the baseline min hero limit (3), matching DeckApi DeckValidator.
    expect(marked(uniques.slice(0, 1), byHero, null)).toEqual({ 'deck.hero.count': [] });
    expect(guestLegality(deckProblems(uniques.slice(0, 1), null, byHero), byHero).checks.find((c) => c.rule === 'uniqueQuantity')?.ok).toBe(true);
    expect(Object.keys(marked(uniques, byHero, null))).toEqual(['deck.hero.count', 'deck.uniques.tooMany']);
    expect(marked(uniques.slice(0, 1), rules({}, { unique: 0 }))).toEqual({ 'deck.uniques.notAllowed': [uniques[0].card.reference] });
    expect(marked([line('ALT_CORE_B_YZ_11_U_1', 2)], rules())).toEqual({ 'card.unique.copies': ['ALT_CORE_B_YZ_11_U_1'] });
  });

  it('marks the cards out of the hero’s faction, neutral ones aside', () => {
    const lines = [line('ALT_CORE_B_YZ_20_C'), line('ALT_CORE_B_AX_04_C', 1, 'AX'), line('ALT_CORE_B_NE_02_C', 1, 'NE')];
    expect(marked(lines, rules())).toEqual({ 'deck.factions.multiple': ['AX_04_C'] });
    expect(marked(lines, rules({ maxFactions: null }))).toEqual({});
    expect(marked(lines, rules({ maxFactions: 2 }))).toEqual({});
  });

  it('marks the banned and suspended cards on any print, and the Uniques out of the format’s list', () => {
    const lines = [line('ALT_CORE_A_YZ_20_C'), line('ALT_CORE_B_YZ_21_R1'), line('ALT_CORE_B_YZ_11_U_1'), line('ALT_CORE_B_YZ_12_U_2')];
    const r = rules({ bannedCards: ['YZ_20'], suspendedCards: ['YZ_21_R1'], uniqueAllowlist: ['ALT_CORE_B_YZ_11_U_1'] });
    expect(marked(lines, r)).toEqual({ 'card.banned': ['YZ_20_C'], 'card.suspended': ['YZ_21_R1'], 'card.unique.notInAllowlist': ['ALT_CORE_B_YZ_12_U_2'] });
    expect(marked(lines, { ...r, allowBanned: true, allowSuspended: true, uniqueAllowlist: null })).toEqual({});
  });

  it('gives a guest deck the rules passed and failed, the deck’s size and hero included', () => {
    const r = rules({ minCards: 39, maxCards: 59 });
    const legality = guestLegality(deckProblems(uniques, null, r), r);
    expect(legality).toMatchObject({ state: 'illegal', rules: ['hero', 'deckSize', 'uniqueQuantity'] });
    expect(legality.errors[1]).toBe('Le deck doit contenir entre 39 et 59 cartes (hors héros), il en contient 4.');
    expect(legality.checks.filter((c) => c.ok).map((c) => c.rule)).toEqual(['faction', 'bannedCards', 'suspendedCards', 'copies', 'rareQuantity', 'exaltedQuantity']);
    // The API alone checks the sets: never « Légal » here.
    expect(guestLegality([], r).state).toBe('unknown');
  });

  it('shows each problem once on a card, with those only the API tells', () => {
    const legality = legalityFromApi({
      legal: false,
      errors: [
        { code: 'card.family.copies', reference: 'ALT_CORE_B_YZ_20_C', message: 'API: copies' },
        { code: 'card.suspended', reference: 'ALT_CORE_B_YZ_20_C', message: 'API: suspended' },
        { code: 'card.set.forbidden', reference: 'ALT_CORE_B_YZ_20_C', message: 'API: set' },
      ],
    })!;
    const r = rules({ suspendedCards: ['YZ_20_C'] });
    const problems = deckProblems([line('ALT_CORE_A_YZ_20_C', 4)], hero, r);
    expect([...cardIssues(problems, legality, true)]).toEqual([
      ['YZ_20_C', ['La carte « Carte 20 » est suspendue.', 'La carte « Carte 20 » dépasse 3 exemplaires (4 toutes raretés et impressions confondues).', 'API: set']],
    ]);
    // Copies removed since the last save: the API's copy problem is out of date.
    expect([...cardIssues([], legality, true).values()]).toEqual([['API: suspended', 'API: set']]);
    // Rules not loaded: the API's are all there is.
    expect([...cardIssues([], legality, false).values()]).toEqual([['API: copies', 'API: suspended', 'API: set']]);
    expect(cardIssues([], UNKNOWN_LEGALITY, true).size).toBe(0);
  });

  it('distinguishes multiple same-name Uniques failing Frontier allowlist by reference and omits unconstrained Sandbox checks', () => {
    const dupUniques: HydratedLine[] = [
      { card: { reference: 'ALT_COREKS_B_AX_04_U_1', name: 'Élémentaire de Kélon', cardType: { reference: 'CHARACTER' }, faction: { code: 'AX', name: 'Axiom' } }, quantity: 1 },
      { card: { reference: 'ALT_COREKS_B_AX_04_U_2', name: 'Élémentaire de Kélon', cardType: { reference: 'CHARACTER' }, faction: { code: 'AX', name: 'Axiom' } }, quantity: 1 },
    ];
    const frontier = rules({ code: 'frontier', label: 'Frontier', uniqueAllowlist: ['ALT_CORE_B_AX_99_U_1'] });
    const allowlistErrs = deckProblems(dupUniques, hero, frontier).filter((p) => p.code === 'card.unique.notInAllowlist');
    expect(allowlistErrs).toHaveLength(2);
    expect(allowlistErrs[0].message).toContain('ALT_COREKS_B_AX_04_U_1');
    expect(allowlistErrs[1].message).toContain('ALT_COREKS_B_AX_04_U_2');
    expect(allowlistErrs[0].message).not.toBe(allowlistErrs[1].message);

    const sandbox = rules(
      { code: 'sandbox', label: 'Sandbox', maxFactions: null, allowBanned: true, allowSuspended: true },
      { unique: null, rare: null, exalted: null, maxCopiesPerName: null, maxCopiesPerRarity: null },
    );
    const sandboxLegality = guestLegality([], sandbox);
    expect(sandboxLegality.checks.map((c) => c.rule)).toEqual(['hero', 'deckSize']);
  });
});
