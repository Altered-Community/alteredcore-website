import { environment } from '../../environments/environment';
import { buildUniquesParams, buildUnifiedSearchParams } from './uniques-api.service';
import {
  cardTypeCodes,
  searchedPromoSets,
  typeOptionOf,
  typeOptionsFor,
  ALL_CARDS_SETS,
  ORDER_OPTIONS,
  UNIQUES_SETS,
  activeFilterCount,
  defaultFilters,
  effectAt,
  emptySupport,
  filterChips,
  hasInvalidNumericFilters,
  newEffectBlock,
  parseCostExpression,
  rarityOptionsFor,
  removeChip,
  setsFor,
  toSearchParams,
  toUniquesQuery,
  withEditedEffect,
} from './card-filters';

describe('parseCostExpression', () => {
  it('expands single values, ranges and open ranges', () => {
    expect(parseCostExpression('')).toEqual([]);
    expect(parseCostExpression('3')).toEqual([3]);
    expect(parseCostExpression('1-3')).toEqual([1, 2, 3]);
    expect(parseCostExpression('1 - 3')).toEqual([1, 2, 3]);
    expect(parseCostExpression('1–3')).toEqual([1, 2, 3]);
    expect(parseCostExpression('3-1')).toEqual([1, 2, 3]);
    expect(parseCostExpression('10+')).toEqual([10, 11, 12, 13, 14, 15]);
    expect(parseCostExpression('13-15')).toEqual([13, 14, 15]);
    expect(parseCostExpression('1, 4-5, 3')).toEqual([1, 3, 4, 5]);
    expect(parseCostExpression('1-3, 5')).toEqual([1, 2, 3, 5]);
  });

  it('reads the site\'s bounds: <, >, <=, >= and « n- »', () => {
    expect(parseCostExpression('<3')).toEqual([0, 1, 2]);
    expect(parseCostExpression('<=2')).toEqual([0, 1, 2]);
    expect(parseCostExpression('>10')).toEqual([11, 12, 13, 14, 15]);
    expect(parseCostExpression('>=11')).toEqual([11, 12, 13, 14, 15]);
    expect(parseCostExpression('2-')).toEqual([0, 1, 2]);
  });

  it('rejects invalid expressions', () => {
    expect(parseCostExpression('abc')).toBeNull();
    expect(parseCostExpression('<')).toBeNull();
  });
});

describe('advanced filters (cards API)', () => {
  it('sends powers, subtypes, alt arts with promo editions, another faction', () => {
    const f = {
      ...defaultFilters('all'),
      forestPower: '>=4',
      subtypes: ['ANIMAL'],
      altArts: 'with' as const,
      promoSets: ['DUSTEROP'],
      otherFactions: ['LY'],
    };
    const p = toSearchParams(f, 'AX', 1, 36);
    expect(p).toMatchObject({ forestPowers: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], subtypes: ['ANIMAL'], factions: ['LY'] });
    expect(p.variations).toEqual(['standard', 'alt-art', 'promo', 'kickstarter', 'serialized']);
    expect(p.sets).toContain('DUSTEROP');
    expect(toSearchParams(defaultFilters('all'), 'AX', 1, 36)).toMatchObject({ factions: ['AX'], variations: ['standard'] });
    expect(filterChips(f, 'all').map((c) => c.id)).toEqual(expect.arrayContaining(['forestPower', 'subtypes', 'altArts', 'otherFactions']));
  });

  it('lists the alt arts alone (variations alt-art and promo) with the promo editions of the sets', () => {
    const f = { ...defaultFilters('all'), altArts: 'only' as const, promoSets: ['EOLECB'] };
    const p = toSearchParams(f, null, 1, 36);
    expect(p.variations).toEqual(['alt-art', 'promo']);
    expect(p.sets).toContain('EOLECB');
    expect(filterChips(f, 'all').find((c) => c.id === 'altArts')?.label).toBe('Alt arts uniquement');
    expect(removeChip(f, 'altArts')).toMatchObject({ altArts: 'off', promoSets: [] });
  });

  it('searches the support effect of the Uniques, with its own chip, and edits it in place', () => {
    const block = { ...emptySupport(), triggers: [{ id: 432, text: 'Lorsque vous jouez un Sort' }] };
    const f = { ...defaultFilters('uniques'), support: block };
    expect(toUniquesQuery(f, null).support).toEqual({ triggers: [432], conditions: [], effects: [] });
    expect(filterChips(f, 'uniques').map((c) => c.id)).toContain('support');
    expect(filterChips(defaultFilters('uniques'), 'uniques').map((c) => c.id)).not.toContain('support');
    expect(removeChip(f, 'support').support).toEqual(emptySupport());
    expect(effectAt(f, 'support')).toBe(block);
    expect(withEditedEffect(defaultFilters('uniques'), 'support', block).support).toBe(block);
    // « Annuler » leaves it as it was; a main effect just added and left empty goes.
    expect(withEditedEffect(f, 'support', undefined)).toBe(f);
    const added = { ...defaultFilters('uniques'), effects: [newEffectBlock()] };
    expect(withEditedEffect(added, 0, undefined).effects).toEqual([]);
  });

  it('searches the card text on « Toutes les cartes » only', () => {
    const f = { ...defaultFilters('all'), text: '  piochez une carte ' };
    expect(toSearchParams(f, null, 1, 36).effectText).toBe('piochez une carte');
    expect(toSearchParams(defaultFilters('all'), null, 1, 36).effectText).toBeUndefined();
    expect(filterChips(f, 'all').map((c) => c.id)).toContain('text');
    expect(filterChips(f, 'uniques').map((c) => c.id)).not.toContain('text');
    expect(removeChip(f, 'text').text).toBe('');
  });
});

const block = (t: number[], c: number[], e: number[]) => ({
  ...newEffectBlock(),
  triggers: t.map((id) => ({ id, text: `t${id}` })),
  conditions: c.map((id) => ({ id, text: `c${id}` })),
  effects: e.map((id) => ({ id, text: `e${id}` })),
});

describe('toUniquesQuery (Uniques search API)', () => {
  it('ORs the values of a criterion and ANDs the effect blocks, empty ones left out', () => {
    // « (Joué depuis la Main ou Joué de partout) · Sans condition · Piochez » and « Piochez »: the case
    // the cards API could not express (it kept the first value of each block).
    const f = { ...defaultFilters('uniques'), effects: [block([22, 24], [191], [90]), block([], [], []), block([], [], [90])] };
    const hp = buildUniquesParams(toUniquesQuery(f, 'AX'), null, 36);
    expect(hp.get('effect[0][t]')).toBe('22,24');
    expect(hp.get('effect[0][c]')).toBe('191');
    expect(hp.get('effect[0][o]')).toBe('90');
    expect(hp.get('effect[1][o]')).toBe('90');
    expect(hp.has('effect[1][t]')).toBe(false);
    // « Piochez » covers the first block: the card needs a second drawing ability, not the same one.
    expect(hp.get('effect[1][matchCount]')).toBe('2');
    expect(hp.has('effect[0][matchCount]')).toBe(false);
    expect(hp.keys().filter((k) => k.startsWith('effect['))).toHaveLength(5);
    expect(hp.get('effectMode')).toBe('and');
  });

  it('sends no effectMode for a single block', () => {
    const hp = buildUniquesParams(toUniquesQuery({ ...defaultFilters('uniques'), effects: [block([17], [], [])] }, null), null, 36);
    expect(hp.get('effect[0][t]')).toBe('17');
    expect(hp.has('effectMode')).toBe(false);
  });

  it('maps name, hero faction, sets, costs and Frontier; the cursor only after the first page', () => {
    const f = { ...defaultFilters('uniques'), q: ' kelon ', mainCost: '1-2', recallCost: '4', environment: 'frontier' as const };
    const q = toUniquesQuery(f, 'AX');
    expect(q).toMatchObject({ name: 'kelon', reference: undefined, factions: ['AX'], sets: UNIQUES_SETS, mainCosts: [1, 2], recallCosts: [4], format: 'frontier' });
    const first = buildUniquesParams(q, null, 36);
    expect(first.get('limit')).toBe('36');
    expect(first.has('cursor')).toBe(false);
    expect(first.getAll('faction[]')).toEqual(['AX']);
    expect(first.getAll('set[]')).toEqual(UNIQUES_SETS);
    expect(first.getAll('mainCost[]')).toEqual(['1', '2']);
    expect(first.get('format')).toBe('frontier');
    expect(buildUniquesParams(q, 3591698, 36).get('cursor')).toBe('3591698');
    expect(toUniquesQuery(defaultFilters('uniques'), null).format).toBeUndefined();
  });

  it('sends the site\'s current Frontier season id (AlteredCore.uniquesFrontierFormat)', () => {
    const env = environment as { uniquesFrontierFormat: string };
    const saved = env.uniquesFrontierFormat;
    env.uniquesFrontierFormat = 'frontier_s04';
    try {
      const q = toUniquesQuery({ ...defaultFilters('uniques'), environment: 'frontier' as const }, null);
      expect(buildUniquesParams(q, null, 36).get('format')).toBe('frontier_s04');
    } finally {
      env.uniquesFrontierFormat = saved;
    }
  });

  it('sends biome powers for uniques and renders their chips', () => {
    const f = { ...defaultFilters('uniques'), forestPower: '3', mountainPower: '2-3', environment: 'frontier' as const };
    const q = toUniquesQuery(f, 'AX');
    expect(q.forestPowers).toEqual([3]);
    expect(q.mountainPowers).toEqual([2, 3]);
    const hp = buildUniquesParams(q, null, 36);
    expect(hp.getAll('forestPower[]')).toEqual(['3']);
    expect(hp.getAll('mountainPower[]')).toEqual(['2', '3']);
    expect(filterChips(f, 'uniques').map((c) => c.id)).toEqual(expect.arrayContaining(['forestPower', 'mountainPower']));
  });

  it('turns an exact reference into a card lookup', () => {
    const q = toUniquesQuery({ ...defaultFilters('uniques'), q: 'alt_coreks_b_ax_04_u_1' }, null);
    expect(q.reference).toBe('ALT_COREKS_B_AX_04_U_1');
    expect(q.name).toBeUndefined();
  });
});

describe('toSearchParams (cards API)', () => {
  it('maps the "all cards" filters and hero faction', () => {
    const f = { ...defaultFilters('all'), q: 'rok', mainCost: '1-2', recallCost: '4' };
    const p = toSearchParams(f, 'YZ', 2, 36);
    expect(p.page).toBe(2);
    expect(p.itemsPerPage).toBe(36);
    expect(p.factions).toEqual(['YZ']);
    expect(p.rarities).toEqual(['COMMON', 'RARE', 'EXALTED']);
    expect(p.variations).toEqual(['standard']);
    expect(p.mainCosts).toEqual([1, 2]);
    expect(p.recallCosts).toEqual([4]);
    expect(p.q).toBe('rok');
    expect(p.locale).toBe('fr');
    expect(toSearchParams({ ...f, rarities: [] }, 'YZ', 1, 36).rarities).toEqual([]);
    expect(toSearchParams({ ...f, rarities: ['UNIQUE'] }, 'YZ', 1, 36).rarities).toEqual(['UNIQUE']);
    expect(toSearchParams({ ...f, rarities: ['COMMON', 'UNIQUE'] }, 'YZ', 1, 36).rarities).toEqual(['COMMON', 'UNIQUE']);
  });

  it('exposes UNIQUE rarity on "all" while keeping C/R/E as defaults and supports number-desc', () => {
    expect(rarityOptionsFor('all').map((r) => r.value)).toEqual(['COMMON', 'RARE', 'EXALTED', 'UNIQUE']);
    expect(rarityOptionsFor('uniques').map((r) => r.value)).toEqual(['COMMON', 'RARE', 'EXALTED']);
    expect(defaultFilters('all').rarities).toEqual(['COMMON', 'RARE', 'EXALTED']);
    expect(ORDER_OPTIONS.map((o) => o.value)).toContain('number-desc');

    const uOnly = filterChips({ ...defaultFilters('all'), rarities: ['UNIQUE'] }, 'all');
    expect(uOnly.find((c) => c.id === 'rarities')?.label).toBe('U');

    const mixed = filterChips({ ...defaultFilters('all'), rarities: ['COMMON', 'UNIQUE'] }, 'all');
    expect(mixed.find((c) => c.id === 'rarities')?.label).toBe('C · U');
  });
});

describe('filter chips', () => {
  it('lists default chips as in the mockups (6 extensions · C · R · E · 4 types)', () => {
    const chips = filterChips(defaultFilters('all'), 'all');
    expect(chips.map((c) => c.label)).toEqual(['6 extensions', 'C · R · E', '4 types']);
    expect(activeFilterCount(defaultFilters('all'), 'all')).toBe(3);
  });

  it('shows the uniques environment chip without counting "Toutes" as active', () => {
    const f = defaultFilters('uniques');
    expect(filterChips(f, 'uniques').map((c) => c.label)).toEqual(['7 extensions', 'Toutes']);
    expect(activeFilterCount(f, 'uniques')).toBe(1);
    expect(activeFilterCount({ ...f, environment: 'frontier' }, 'uniques')).toBe(2);
  });

  it('removes one criterion per chip', () => {
    const f = { ...defaultFilters('all'), mainCost: '3', noEffect: true };
    expect(removeChip(f, 'sets').sets).toEqual([]);
    expect(removeChip(f, 'mainCost').mainCost).toBe('');
    expect(removeChip(f, 'noEffect').noEffect).toBe(false);
    expect(filterChips(f, 'all').some((c) => c.label === 'Coût main : 3')).toBe(true);
  });

  it('exposes the right extension lists per source', () => {
    expect(setsFor('all').map((s) => s.reference)).toEqual(ALL_CARDS_SETS);
    expect(setsFor('uniques').map((s) => s.reference).sort()).toEqual([...UNIQUES_SETS].sort());
    expect(defaultFilters('all').sets).not.toContain('FUGUE');
  });
});

describe('faction filter (card browser)', () => {
  it('sends the selected factions when no faction is locked', () => {
    const f = { ...defaultFilters('all'), factions: ['AX', 'LY'] };
    expect(toSearchParams(f, null, 1, 36).factions).toEqual(['AX', 'LY']);
  });

  it('keeps the locked faction (deck hero) over the selection', () => {
    const f = { ...defaultFilters('all'), factions: ['AX'] };
    expect(toSearchParams(f, 'YZ', 1, 36).factions).toEqual(['YZ']);
  });

  it('shows one chip named after the faction, or the count, and removes it', () => {
    expect(filterChips({ ...defaultFilters('all'), factions: ['MU'] }, 'all')[0]).toEqual({ id: 'factions', label: 'Muna' });
    const two = { ...defaultFilters('all'), factions: ['MU', 'OR'] };
    expect(filterChips(two, 'all')[0].label).toBe('2 factions');
    expect(activeFilterCount(two, 'all')).toBe(4);
    expect(removeChip(two, 'factions').factions).toEqual([]);
  });

  it('starts with no faction selected', () => {
    expect(defaultFilters('all').factions).toEqual([]);
    expect(defaultFilters('uniques').factions).toEqual([]);
  });
});

describe('Favoris filters', () => {
  it('gives chips only for the faction, set and rarity filters the favorites search applies', () => {
    const f = { ...defaultFilters('favorites'), q: 'kelon', mainCost: '5', types: ['SPELL'], rarities: ['RARE'], sets: ['CORE'], otherFactions: ['BR'] };
    expect(filterChips(f, 'favorites').map((c) => c.id).sort()).toEqual(['otherFactions', 'rarities', 'sets']);
    expect(activeFilterCount(f, 'favorites')).toBe(3);
  });
});

describe('numeric validation', () => {
  it('detects invalid numeric expressions except on favorites where they are disabled', () => {
    const bad = { ...defaultFilters('uniques'), mainCost: 'abc' };
    expect(hasInvalidNumericFilters(bad, 'uniques')).toBe(true);
    expect(hasInvalidNumericFilters(bad, 'favorites')).toBe(false);
    expect(hasInvalidNumericFilters({ ...bad, mainCost: '1-3' }, 'uniques')).toBe(false);
  });

  it('drops discrete numbers > 15 and maps >15 uniques stats to sentinel MAX_COST+1', () => {
    expect(parseCostExpression('20')).toEqual([]);
    expect(parseCostExpression('2, 20')).toEqual([2]);
    const uq = toUniquesQuery({ ...defaultFilters('uniques'), mainCost: '20', recallCost: '>15' }, null);
    expect(uq.mainCosts).toEqual([16]);
    expect(uq.recallCosts).toEqual([16]);
    const p = buildUniquesParams(uq, null, 20);
    expect(p.get('mainCost[gt]')).toBe('15');
    expect(p.get('recallCost[gt]')).toBe('15');
  });

  it('forwards subtypes, noEffect and otherFactions on uniques queries and shows their chips', () => {
    const f = {
      ...defaultFilters('uniques'),
      subtypes: ['ANIMAL', 'ROBOT'],
      noEffect: true,
      otherFactions: ['OR'],
    };
    const uq = toUniquesQuery(f, 'AX');
    expect(uq.factions).toEqual(['OR']);
    expect(uq.subtypes).toEqual(['ANIMAL', 'ROBOT']);
    expect(uq.noEffect).toBe(true);

    const hp = buildUniquesParams(uq, null, 20);
    expect(hp.getAll('subTypes[]')).toEqual(['ANIMAL', 'ROBOT']);
    expect(hp.get('costRelation')).toBeNull();
    expect(hp.get('hasNoEffect')).toBe('true');

    const chipIds = filterChips(f, 'uniques').map((c) => c.id);
    expect(chipIds).toEqual(expect.arrayContaining(['subtypes', 'noEffect', 'otherFactions']));
  });

  it('omits unsupported noEffect, zero power, artists and collection altArts chips on account tabs', () => {
    const base = { ...defaultFilters('owned'), sets: [], rarities: [], types: [], noEffect: true, zeroPower: true, artists: ['Zero Wen'], altArts: 'with' as const };
    expect(filterChips(base, 'owned').map((c) => c.id)).toEqual(['altArts']);
    expect(filterChips({ ...base }, 'collection').map((c) => c.id)).toEqual([]);
  });
});

describe('search feedback (types, promo editions, zero power, artists)', () => {
  it('offers heroes and tokens with mana in the card browser only, and sends their cardType codes', () => {
    expect(typeOptionsFor(false).map((t) => t.value)).toEqual(['CHARACTER', 'SPELL', 'LANDMARK_PERMANENT', 'EXPEDITION_PERMANENT']);
    expect(typeOptionsFor(true).map((t) => t.value)).toEqual(['CHARACTER', 'SPELL', 'LANDMARK_PERMANENT', 'EXPEDITION_PERMANENT', 'HERO', 'TOKEN']);
    expect(defaultFilters('all').types).toEqual(['CHARACTER', 'SPELL', 'LANDMARK_PERMANENT', 'EXPEDITION_PERMANENT']);
    const p = toSearchParams({ ...defaultFilters('all'), types: ['HERO', 'TOKEN'] }, null, 1, 36);
    expect(p.types).toEqual(['HERO', 'TOKEN', 'TOKEN_LANDMARK_PERMANENT', 'TOKEN_MANA']);
    expect(cardTypeCodes(['TOKEN', 'TOKEN'])).toEqual(['TOKEN', 'TOKEN_LANDMARK_PERMANENT', 'TOKEN_MANA']);
    expect(typeOptionOf('TOKEN_MANA')).toBe('TOKEN');
    expect(typeOptionOf('PERMANENT')).toBe('LANDMARK_PERMANENT');
  });

  it('searches every promo edition of the chosen sets until some are picked', () => {
    const f = { ...defaultFilters('all'), sets: ['DUSTER'], altArts: 'with' as const, promoSets: [] };
    expect(searchedPromoSets(f)).toEqual(['DUSTEROP', 'DUSTERTOP', 'DUSTERCB', 'WCS26']);
    expect(searchedPromoSets({ ...f, promoSets: ['DUSTERCB'] })).toEqual(['DUSTERCB']);
    // An edition picked for a set taken off the search: back to all the editions of the chosen sets.
    expect(searchedPromoSets({ ...f, promoSets: ['EOLECB'] })).toEqual(['DUSTEROP', 'DUSTERTOP', 'DUSTERCB', 'WCS26']);
    expect(toSearchParams({ ...f, altArts: 'off' }, null, 1, 36).sets).toEqual(['DUSTER']);
  });

  it('filters the out-of-faction cards: every card by default, only them, or without them, Uniques included', () => {
    const f = defaultFilters('all');
    const sent = (outOfFaction: 'all' | 'yes' | 'no') => buildUnifiedSearchParams(toSearchParams({ ...f, outOfFaction }, null, 1, 36)).get('outOfFaction');
    const uniques = (outOfFaction: 'all' | 'yes' | 'no') => buildUniquesParams(toUniquesQuery({ ...defaultFilters('uniques'), outOfFaction }, 'LY'), null, 36).get('outOfFaction');
    expect(f.outOfFaction).toBe('all');
    expect([sent('all'), sent('yes'), sent('no')]).toEqual([null, 'true', 'false']);
    expect([uniques('all'), uniques('yes'), uniques('no')]).toEqual([null, 'true', 'false']);
    expect(filterChips({ ...f, outOfFaction: 'no' }, 'all').find((c) => c.id === 'outOfFaction')?.label).toBe('Sans out of faction');
    expect(removeChip({ ...f, outOfFaction: 'no' }, 'outOfFaction').outOfFaction).toBe('all');
    expect(filterChips({ ...f, outOfFaction: 'yes' }, 'uniques').map((c) => c.id)).toContain('outOfFaction');
    expect(filterChips({ ...f, outOfFaction: 'yes' }, 'favorites').map((c) => c.id)).not.toContain('outOfFaction');
  });

  it('sends hasZeroPower and artist[] on « Toutes les cartes » with their chips', () => {
    const f = { ...defaultFilters('all'), zeroPower: true, artists: ['Zero Wen', 'HuoMiao Studio'] };
    const p = toSearchParams(f, null, 1, 36);
    expect(p).toMatchObject({ hasZeroPower: true, artists: ['Zero Wen', 'HuoMiao Studio'] });
    const hp = buildUnifiedSearchParams(p);
    expect(hp.get('hasZeroPower')).toBe('true');
    expect(hp.getAll('artist[]')).toEqual(['Zero Wen', 'HuoMiao Studio']);
    expect(buildUnifiedSearchParams(toSearchParams(defaultFilters('all'), null, 1, 36)).has('hasZeroPower')).toBe(false);
    const chips = filterChips(f, 'all');
    expect(chips.find((c) => c.id === 'zeroPower')?.label).toBe('Au moins un 0');
    expect(chips.find((c) => c.id === 'artists')?.label).toBe('2 artistes');
    expect(removeChip(f, 'zeroPower').zeroPower).toBe(false);
    expect(removeChip(f, 'artists').artists).toEqual([]);
    expect(filterChips(f, 'collection').map((c) => c.id)).not.toContain('zeroPower');
  });
});

describe('« Au moins un 0 » on the Uniques', () => {
  it('sends hasZeroPower to the Uniques search and shows its chip', () => {
    const f = { ...defaultFilters('uniques'), zeroPower: true };
    const uq = toUniquesQuery(f, null);
    expect(uq.hasZeroPower).toBe(true);
    expect(buildUniquesParams(uq, null, 20).get('hasZeroPower')).toBe('true');
    expect(buildUniquesParams(toUniquesQuery(defaultFilters('uniques'), null), null, 20).has('hasZeroPower')).toBe(false);
    expect(filterChips(f, 'uniques').map((c) => c.id)).toContain('zeroPower');
  });
});
