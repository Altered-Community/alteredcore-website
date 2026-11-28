import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(import.meta.url);

// Minimal DOM & browser stub to instantiate CardSearch directly in Node.
function makeEl(id, tag = 'div') {
  const classes = new Set();
  const listeners = {};
  const el = {
    id,
    tagName: tag.toUpperCase(),
    value: '',
    checked: false,
    disabled: false,
    style: { setProperty() {}, removeProperty() {} },
    dataset: {},
    selectedOptions: [],
    options: [],
    children: [],
    classList: {
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c); else classes.add(c);
        } else if (force) classes.add(c);
        else classes.delete(c);
      },
    },
    attributes: {},
    getAttribute(k) { return this.attributes[k] ?? null; },
    setAttribute(k, v) { this.attributes[k] = String(v); },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    dispatch(type, eventObj = {}) {
      for (const fn of listeners[type] || []) fn.call(el, Object.assign({ target: eventObj.target || el, preventDefault() {} }, eventObj));
    },
    closest() { return null; },
    contains() { return true; },
    querySelectorAll() { return []; },
    querySelector() { return null; },
  };
  return el;
}

function setupEnv({ search = '' } = {}) {
  const byId = new Map();
  const toggleButtons = [];
  const tabButtons = [];
  const fetches = [];

  const root = makeEl('cs-panel');
  root.querySelectorAll = (sel) => {
    if (sel.startsWith('.cs-tab[data-tab=')) {
      const m = sel.match(/data-tab="([^"]+)"/);
      return tabButtons.filter((b) => b.dataset.tab === m[1]);
    }
    if (sel === '.cs-tab[data-tab]') return tabButtons;
    if (sel.startsWith('.filter-toggle[data-filter="')) {
      const m = sel.match(/data-filter="([^"]+)"/);
      return toggleButtons.filter((b) => b.dataset.filter === m[1]);
    }
    if (sel === '.filter-toggle[data-bool-filter]') return [];
    if (sel === '.cs-switch[data-bool-filter] input[type="checkbox"]') return [];
    if (sel === '[data-tabs]') return [];
    return [];
  };
  byId.set('cs-panel', root);

  for (const id of ['cs-filter-maincost', 'cs-filter-recallcost', 'cs-filter-forestpower', 'cs-filter-mountainpower', 'cs-filter-oceanpower']) {
    byId.set(id, makeEl(id, 'input'));
  }
  byId.set('cs-filter-cost-relation', makeEl('cs-filter-cost-relation', 'select'));
  byId.set('cs-filter-hasnoeffect', makeEl('cs-filter-hasnoeffect', 'input'));

  for (const tab of ['all', 'collection', 'ownership', 'favoris']) {
    const b = makeEl(`tab-${tab}`, 'button');
    b.dataset.tab = tab;
    tabButtons.push(b);
  }
  for (const [f, vals] of [
    ['faction', ['AX', 'BR', 'LY', 'MU', 'OR', 'YZ']],
    ['sets', ['CORE', 'ALIZE', 'COREKS']],
    ['rarity', ['COMMON', 'RARE', 'EXALTED', 'UNIQUE']],
    ['type', ['CHARACTER', 'SPELL']],
    ['format', ['', 'frontier']],
  ]) {
    for (const v of vals) {
      const b = makeEl(`toggle-${f}-${v}`, 'button');
      b.dataset.filter = f;
      b.dataset.value = v;
      if (f === 'format' && v === '') b.classList.add('active');
      toggleButtons.push(b);
    }
  }

  globalThis.location = { pathname: '/pages/cards', search };
  globalThis.history = { pushState() {} };
  globalThis.window = globalThis;
  globalThis.document = {
    getElementById(id) { return byId.get(id) || null; },
    addEventListener() {},
  };
  globalThis.fetch = (url) => {
    fetches.push(url);
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ member: [], totalItems: 0, iter: { total: 0 }, cards: [] }),
    });
  };

  return { root, byId, toggleButtons, tabButtons, fetches };
}

const CardSearch = require(path.join(process.cwd(), 'features/cards/assets/card-search.js'));

let pass = 0;
function ok(cond, msg) { if (cond) { pass++; console.log('  ok   - ' + msg); } else { console.log('  FAIL - ' + msg); process.exitCode = 1; } }
function eq(a, b, msg) {
  const sa = JSON.stringify(a), sb = JSON.stringify(b);
  ok(sa === sb, `${msg} (got ${sa}, want ${sb})`);
}

// 1. Open range cap raised to 15 (matching uniques-search-api 0..=15)
{
  setupEnv();
  const cs = CardSearch({
    prefix: 'cs', mode: 'cards', uniquesApiBase: 'http://localhost:8005',
    defaults: { factions: [], types: ['CHARACTER'], rarities: ['COMMON'], sets: ['CORE', 'ALIZE'] },
  });
  eq(cs.numUniquesParts('mainCost', '13+, 1'), ['mainCost[]=1', 'mainCost[]=13', 'mainCost[]=14', 'mainCost[]=15'], 'open range extends to 15');
  eq(cs.numUniquesParts('mainCost', '1-3'), ['mainCost[]=1', 'mainCost[]=2', 'mainCost[]=3'], 'contiguous range expands for uniques API');
}

// 2. Tab switch resets user filters and restores defaults on return to unified all tab
{
  const env = setupEnv();
  const cs = CardSearch({
    prefix: 'cs', mode: 'cards', uniquesApiBase: 'http://localhost:8005',
    collApiUrl: '/api/cards/collection-search',
    uniqueRarity: ['UNIQUE'], uniqueExtraSets: ['COREKS'],
    defaults: { factions: [], types: ['CHARACTER', 'SPELL'], rarities: ['COMMON', 'RARE'], sets: ['CORE', 'ALIZE'] },
  });
  env.byId.get('cs-filter-maincost').value = '3';
  cs.filters.q = 'kelon';

  const collBtn = env.tabButtons.find((b) => b.dataset.tab === 'collection');
  env.root.dispatch('click', { target: { closest: (s) => s === '.cs-tab[data-tab]' ? collBtn : null } });

  ok(cs.getTab() === 'collection', 'switched to collection tab');
  ok(cs.filters.mainCost === null, 'mainCost reset across tab switch');
  ok(cs.filters.q === '', 'search query reset across tab switch');

  const allBtn = env.tabButtons.find((b) => b.dataset.tab === 'all');
  env.root.dispatch('click', { target: { closest: (s) => s === '.cs-tab[data-tab]' ? allBtn : null } });

  ok(cs.getTab() === 'all', 'switched back to all tab');
  eq(cs.filters.rarity, ['COMMON', 'RARE'], 'default rarities restored cleanly on return');
  ok(!cs.filters.sets.includes('COREKS'), 'COREKS not added on standard all tab');
}

// 3. Invalid numeric expression marks is-invalid and does NOT fire an unfiltered request
{
  const env = setupEnv();
  const cs = CardSearch({
    prefix: 'cs', mode: 'cards', uniquesApiBase: 'http://localhost:8005',
    defaults: { factions: [], types: [], rarities: [], sets: ['CORE'] },
  });
  const inp = env.byId.get('cs-filter-maincost');
  inp.value = 'invalid-expr';
  cs.search(1);
  ok(inp.classList.contains('is-invalid'), 'invalid expression gets is-invalid class');
  ok(env.fetches.length === 0, 'invalid numeric input blocks firing an unfiltered fetch');

  inp.value = '2';
  cs.search(1);
  ok(!inp.classList.contains('is-invalid'), 'valid expression clears is-invalid');
  ok(env.fetches.length === 1 && env.fetches[0].includes('mainCost=2'), 'valid expression triggers filtered fetch');
}

// 4. Collection scope allows multi-select & includes default sets
{
  const env = setupEnv();
  const cs = CardSearch({
    prefix: 'cs', mode: 'cards', collApiUrl: '/api/cards/collection-search',
    defaults: { factions: [], types: [], rarities: [], sets: ['CORE', 'ALIZE'] },
  });
  const collBtn = env.tabButtons.find((b) => b.dataset.tab === 'collection');
  env.root.dispatch('click', { target: { closest: (s) => s === '.cs-tab[data-tab]' ? collBtn : null } });

  const ax = env.toggleButtons.find((b) => b.dataset.filter === 'faction' && b.dataset.value === 'AX');
  const ly = env.toggleButtons.find((b) => b.dataset.filter === 'faction' && b.dataset.value === 'LY');
  env.root.dispatch('click', { target: { closest: (s) => s === '.filter-toggle[data-filter]' ? ax : null } });
  env.root.dispatch('click', { target: { closest: (s) => s === '.filter-toggle[data-filter]' ? ly : null } });

  eq(cs.filters.faction, ['AX', 'LY'], 'collection scope supports multi-select factions');
  const url = cs.buildCollApiUrl(1);
  ok(url.includes('cardSet[]=CORE') && url.includes('cardSet[]=ALIZE'), 'collection API URL sends default sets when untouched');
}

// 5. buildPageUrl & restoreFromUrl preserve format, costRelation, bannedOrSuspended, and default rarities
{
  const env = setupEnv();
  const cs = CardSearch({
    prefix: 'cs', mode: 'cards', uniquesApiBase: 'http://localhost:8005',
    defaults: { factions: [], types: ['CHARACTER'], rarities: ['COMMON', 'RARE'], sets: ['CORE'] },
  });
  cs.setFormat('frontier');
  cs.filters.costRelation = 'main_gt';
  cs.filters.bannedOrSuspended = true;
  const pageUrl = cs.buildPageUrl(1);
  ok(pageUrl.includes('format=frontier'), 'buildPageUrl includes format');
  ok(pageUrl.includes('costRelation=main_gt'), 'buildPageUrl includes costRelation');
  ok(pageUrl.includes('bannedOrSuspended=true'), 'buildPageUrl includes bannedOrSuspended');

  cs.resetFilters();
  cs.restoreFromUrl('?tab=unique&format=frontier&mainCost=2');
  ok(cs.getTab() === 'all', 'restoreFromUrl maps legacy tab=unique onto unified all tab');
  eq(cs.filters.rarity, ['UNIQUE'], 'restoreFromUrl(?tab=unique) pre-selects UNIQUE rarity');
  ok(cs.filters.format === 'frontier', 'restoreFromUrl restores format=frontier');
  ok(cs.filters.mainCost === '2', 'restoreFromUrl restores mainCost');
  const fBtn = env.toggleButtons.find((b) => b.dataset.filter === 'format' && b.dataset.value === 'frontier');
  ok(fBtn.classList.contains('active'), 'restoreFromUrl activates Frontier format button');

  cs.restoreFromUrl('?q=kelon');
  eq(cs.filters.rarity, ['COMMON', 'RARE'], 'restoreFromUrl keeps default rarities when rarity[] omitted');
}

// 6. buildUnifiedApiUrl maps sort keys cleanly, omits random, and dead buildUniquesApiUrl is removed
{
  const env = setupEnv();
  const cs = CardSearch({
    prefix: 'cs', mode: 'cards', uniquesApiBase: 'http://localhost:8005', lang: 'fr',
    defaults: { factions: [], types: ['CHARACTER'], rarities: ['UNIQUE'], sets: ['CORE'], sort1: 'set_date_desc' },
  });
  ok(cs.buildUniquesApiUrl === undefined, 'dead buildUniquesApiUrl is removed from CardSearch');
  cs.filters.sort = 'default';
  ok(cs.buildUnifiedApiUrl(1).includes('sort=setDate%3Adesc'), 'default resolves via sort1 to setDate:desc');
  cs.filters.sort = 'name_asc';
  ok(cs.buildUnifiedApiUrl(1).includes('sort=name%3Afr%3Aasc'), 'name_asc uses active lang');
  cs.filters.sort = 'number_desc';
  ok(cs.buildUnifiedApiUrl(2).includes('page=2') && cs.buildUnifiedApiUrl(2).includes('sort=reference%3Adesc'), 'page + reference:desc combined');
  cs.filters.sort = 'random';
  ok(!cs.buildUnifiedApiUrl(1).includes('sort='), 'random sort omitted from unified API URL');

  // Whitespace grammar parity across JS/PHP/TS: "1 3" is a list, "1 - 3" is a range, ">= 4" is a bound
  eq(cs.parseNumExpr('1 3'), { kind: 'list', vals: [1, 3] }, '"1 3" parses as list [1, 3] (not exact 13)');
  eq(cs.parseNumExpr('1 - 3'), { kind: 'range', min: 1, max: 3 }, '"1 - 3" parses as range 1..3');
  eq(cs.parseNumExpr('>= 4'), { kind: 'bound', op: 'gte', val: 4 }, '">= 4" parses as gte 4');
  eq(cs.parseNumExpr('4 +'), { kind: 'bound', op: 'gte', val: 4 }, '"4 +" parses as gte 4');
  ok(cs.parseNumExpr('1,,3') === null, '"1,,3" is rejected as invalid');

  // Shared card-v2.js adapter (keyword expansion + detail-page shape)
  const cardV2 = require('../assets/card-v2.js');
  const kw = { FLEETING: { fr: 'Fugace', en: 'Fleeting' }, TOUGH_1: { fr: 'Coriace 1', en: 'Tough 1' }, DEFENDER: { fr: 'Défenseur', en: 'Defender' } };
  ok(cardV2.expandKeywordCodes('[FLEETING] [TOUGH_7] [DEFENDER_TKN_P]', 'fr', kw) === '[Fugace] [Coriace 7] [Défenseur]', 'expandKeywordCodes expands exact, numbered, and prefix-fallback codes with brackets');
  ok(cardV2.expandKeywordCodes('[FLEETING]', 'fr', kw, { brackets: false }) === 'Fugace', 'expandKeywordCodes supports brackets:false');
  const adapted = cardV2.adaptV2CardToDetail({
    name: { fr_FR: 'Test' },
    mainEffect: { fr_FR: '[FLEETING]' },
    permanent: 2,
    reserve: 1,
    legalFormats: ['frontier'],
  }, kw);
  ok(adapted.group.mainEffect.fr === '[Fugace]', 'adaptV2CardToDetail expands keywords into short locale map');
  ok(adapted.card.permanent === 2 && adapted.card.reserve === 1, 'adaptV2CardToDetail preserves permanent and reserve');
  eq(adapted.card.legalFormats, ['frontier'], 'adaptV2CardToDetail preserves legalFormats');
}

// 7. numUniquesParts clamps values > 15 cleanly and uniques URL includes subTypes, costRelation, hasNoEffect, matchCount
{
  const env = setupEnv();
  const fcEl = { textContent: '', style: { display: '' } };
  env.byId.set('cs-filter-count', fcEl);
  const effectRows = [
    { _tsInsts: [{ getValue: () => ['24'] }, { getValue: () => [] }, { getValue: () => ['3'] }] },
    { _tsInsts: [{ getValue: () => ['24'] }, { getValue: () => [] }, { getValue: () => [] }] },
  ];
  const cs = CardSearch({
    prefix: 'cs', mode: 'cards', uniquesApiBase: 'http://localhost:8005', lang: 'en',
    defaults: { factions: [], types: ['CHARACTER'], rarities: ['COMMON', 'RARE'], sets: ['CORE'] },
  });
  env.byId.set('cs-effect-rows', {
    querySelectorAll: (sel) => (sel === '.effect-row' ? effectRows : []),
  });
  eq(cs.numUniquesParts('mainCost', '20'), ['mainCost[gt]=15'], 'exact > 15 maps to mainCost[gt]=15 (0 results, not 400)');
  eq(cs.numUniquesParts('mainCost', '13-20'), ['mainCost[]=13', 'mainCost[]=14', 'mainCost[]=15'], 'range clamps upper bound to 15');
  eq(cs.numUniquesParts('mainCost', '2,20'), ['mainCost[]=2'], 'list drops values > 15');
  eq(cs.numUniquesParts('mainCost', '<20'), ['mainCost[lte]=15'], 'upper bound > 15 clamps to <= 15 on /api/v2/search');

  cs.setFormat('frontier');
  cs.filters.subtypes = ['ELEMENTAL', 'ROBOT'];
  cs.filters.costRelation = 'main_gt';
  cs.filters.hasNoEffect = true;
  const uUrl = cs.buildUnifiedApiUrl(1);
  ok(uUrl.includes('subTypes[]=ELEMENTAL') && uUrl.includes('subTypes[]=ROBOT'), 'unified URL includes subTypes[]');
  ok(uUrl.includes('costRelation=mainHigher'), 'unified URL translates costRelation=main_gt -> mainHigher');
  ok(uUrl.includes('hasNoEffect=true'), 'unified URL includes hasNoEffect=true');
  ok(uUrl.includes('format=frontier'), 'unified URL includes format=frontier');
  ok(!uUrl.includes('effect[0][matchCount]='), 'narrower block does not require matchCount=2');
  ok(uUrl.includes('effect[1][matchCount]=2'), 'covering block gets matchCount=2');

  const efFiltUrl = cs.buildEffectsFilteredUrl('output', 0);
  ok(efFiltUrl.includes('/api/v2/effects/filtered?') && efFiltUrl.includes('rarity[]=COMMON') && efFiltUrl.includes('format=frontier') && efFiltUrl.includes('editing=output%3A0'),
    'buildEffectsFilteredUrl forwards unified filters (rarity[], format, effects) to /api/v2/effects/filtered');

  cs.filters.costRelation = 'eq';
  ok(cs.buildUnifiedApiUrl(1).includes('costRelation=equal'), 'costRelation=eq -> equal');
  cs.filters.costRelation = 'recall_gt';
  ok(cs.buildUnifiedApiUrl(1).includes('costRelation=recallHigher'), 'costRelation=recall_gt -> recallHigher');

  // Unified badge counts every active filter cleanly across both uniques and non-uniques
  env.byId.delete('cs-effect-rows');
  cs.resetFilters();
  cs.filters.keywords = ['FLEETING'];
  cs.filters.isBanned = true;
  cs.filters.subtypes = ['ELEMENTAL'];
  cs.setFormat('frontier');
  cs.updateFilterCount();
  ok(fcEl.textContent === 4, 'unified badge counts keyword + banned + subtype + format (got ' + fcEl.textContent + ')');
}

// 8. mana/setDate sorting (order[setDate]), collection typesMerged expansion, and unique URL extra sets
{
  setupEnv();
  const cs = CardSearch({
    prefix: 'cs', mode: 'cards', apiBase: 'https://cards.alteredcore.org', collApiUrl: '/api/coll',
    uniqueExtraSets: ['COREKS'],
    typesMerged: { LANDMARK_PERMANENT: ['PERMANENT', 'LANDMARK_PERMANENT'], TOKEN: ['TOKEN', 'TOKEN_LANDMARK_PERMANENT'] },
    defaults: { factions: ['AX'], types: ['CHARACTER'], rarities: ['COMMON', 'RARE'], sets: ['CORE', 'ALIZE'], sort1: 'set_date_desc', sort2: 'num_asc' },
  });

  cs.filters.sort = 'mana_desc';
  const manaUrl = cs.buildApiUrl(1);
  ok(manaUrl.includes('order[mainCost]=desc'), 'mana_desc sorts primarily by mainCost desc');
  ok(manaUrl.includes('order[setDate]=desc') && !manaUrl.includes('order[set.date]'), 'mana_desc tie-breaker uses order[setDate]=desc (not order[set.date])');

  cs.filters.sort = 'reserve_desc';
  const recallUrl = cs.buildApiUrl(1);
  ok(recallUrl.includes('order[recallCost]=desc') && recallUrl.includes('order[setDate]=desc') && !recallUrl.includes('order[set.date]'), 'reserve_desc uses order[setDate]=desc tie-breaker');

  setupEnv();
  const csColl = CardSearch({
    prefix: 'cs', mode: 'cards', apiBase: 'https://cards.alteredcore.org', collApiUrl: '/api/coll',
    typesMerged: { LANDMARK_PERMANENT: ['PERMANENT', 'LANDMARK_PERMANENT'], TOKEN: ['TOKEN', 'TOKEN_LANDMARK_PERMANENT'] },
    defaults: { factions: ['AX'], types: ['CHARACTER'], rarities: ['COMMON'], sets: ['CORE'] },
  });
  csColl.restoreFromUrl('?tab=collection&type[]=LANDMARK_PERMANENT');
  const collUrl = csColl.buildCollApiUrl(1);
  ok(collUrl.includes('cardType[]=PERMANENT') && collUrl.includes('cardType[]=LANDMARK_PERMANENT'), 'collection URL expands typesMerged for LANDMARK_PERMANENT');

  cs.resetFilters();
  cs.restoreFromUrl('?tab=unique');
  ok(cs.filters.sets.includes('COREKS'), 'restoreFromUrl(?tab=unique) adds uniqueExtraSets (COREKS) when set[] omitted');
}

// 9. Unified /api/v2/search routing on all tab when uniquesApiBase is configured
{
  const env = setupEnv();
  const countEl = { textContent: '' };
  env.byId.set('cs-count', countEl);
  const cs = CardSearch({
    prefix: 'cs', mode: 'cards', apiBase: 'https://cards.alteredcore.org', uniquesApiBase: 'http://localhost:8005', lang: 'fr',
    typesMerged: { LANDMARK_PERMANENT: ['PERMANENT', 'LANDMARK_PERMANENT'], TOKEN: ['TOKEN', 'TOKEN_LANDMARK_PERMANENT'] },
    defaults: { factions: ['AX'], types: ['CHARACTER'], rarities: ['COMMON', 'RARE', 'EXALTED'], sets: ['CORE', 'ALIZE'], sort1: 'set_date_desc' },
  });

  cs.filters.sort = 'mana_asc';
  const uManaUrl = cs.buildApiUrl(2);
  ok(uManaUrl.startsWith('http://localhost:8005/api/v2/search?'), 'all tab routes to /api/v2/search when uniquesApiBase is set');
  ok(uManaUrl.includes('page=2') && uManaUrl.includes('limit=30') && uManaUrl.includes('sort=mainCost%3Aasc'), 'unified URL sends page, limit and mainCost:asc sort');
  ok(uManaUrl.includes('rarity[]=COMMON') && uManaUrl.includes('rarity[]=RARE') && uManaUrl.includes('rarity[]=EXALTED'), 'unified URL preserves default C/R/E rarities');

  cs.filters.sort = 'name_asc';
  cs.filters.keywords = ['FUGACE', 'RAVITAILLEZ_EPUISE'];
  cs.filters.variations = ['standard', 'alt-art', 'kickstarter'];
  cs.filters.costRelation = 'main_gt';
  cs.filters.q = 'sabotage';
  const uKwUrl = cs.buildApiUrl(1);
  ok(uKwUrl.includes('sort=name%3Afr%3Aasc'), 'unified URL maps name_asc with active lang');
  ok(uKwUrl.includes('keywords[]=FLEETING') && uKwUrl.includes('keywords[]=RESUPPLY') && uKwUrl.includes('keywordMode=and'), 'unified URL maps French keyword codes and keywordMode=and');
  ok(uKwUrl.includes('variation[]=standard') && uKwUrl.includes('variation[]=alt-art') && !uKwUrl.includes('kickstarter'), 'unified URL forwards variations without kickstarter');
  ok(uKwUrl.includes('costRelation=mainHigher'), 'unified URL maps costRelation=main_gt -> mainHigher');
  ok(uKwUrl.includes('q=sabotage'), 'unified URL forwards free-text query as q= (name + effect text across uniques & non-uniques)');

  cs.filters.q = 'alt_core_b_ax_01_c';
  const refUrl = cs.buildApiUrl(1);
  ok(refUrl.startsWith('http://localhost:8005/api/v2/search?ref[]=ALT_CORE_B_AX_01_C'), 'ALT_ ref lookup routes to /api/v2/search?ref[]=');
  cs.filters.format = 'frontier_s05';
  const refFmtUrl = cs.buildApiUrl(1);
  ok(refFmtUrl.includes('ref[]=ALT_CORE_B_AX_01_C') && refFmtUrl.includes('format=frontier_s05'), 'ALT_ ref lookup preserves Frontier format when active');
  cs.filters.format = '';

  cs.filters.q = '';
  {
    const env2 = setupEnv();
    const cs2 = CardSearch({
      prefix: 'cs', mode: 'cards', apiBase: 'https://cards.alteredcore.org', uniquesApiBase: 'http://localhost:8005', lang: 'fr',
      defaults: { factions: ['AX'], types: ['CHARACTER'], rarities: ['COMMON', 'RARE', 'EXALTED'], sets: ['CORE', 'ALIZE'], sort1: 'set_date_desc' },
    });
    cs2.filters.isBanned = true;
    const bannedUniUrl = cs2.buildApiUrl(1);
    ok(bannedUniUrl.includes('rarity[]=COMMON') && bannedUniUrl.includes('isBanned=true'), 'status flag preserves default C/R/E rarities on /api/v2/search');
  }

  globalThis.fetch = (url) => {
    env.fetches.push(url);
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ iter: { total: 42 }, cards: [{ reference: 'ALT_CORE_B_AX_01_C', name: { fr_FR: 'Sierra & Oddball' } }] }),
    });
  };
  cs.search(1);
  await new Promise((r) => setTimeout(r, 10));
  ok(String(countEl.textContent).includes('42'), 'search() parses iter.total from /api/v2/search response');
}

// 10. Direct unit tests on standalone CardSearchQuery (pure codec, no DOM required)
{
  const Q = require(path.join(process.cwd(), 'features/cards/assets/card-search-query.js'));
  eq(Q.parseNumExpr('2-4'), { kind: 'range', min: 2, max: 4 }, 'CardSearchQuery.parseNumExpr parses range');
  eq(Q.numProxyParts('mainCost', '1, 3, 5'), ['mainCost[]=1', 'mainCost[]=3', 'mainCost[]=5'], 'CardSearchQuery.numProxyParts keeps disjoint list');
  eq(Q.numProxyParts('mainCost', '1, 2, 3'), ['mainCost[gte]=1', 'mainCost[lte]=3'], 'CardSearchQuery.numProxyParts collapses contiguous list');
  const parsed = Q.parseUrlState('?tab=ownership&q=kelon&faction[]=AX&page=3', { ownershipApiUrl: '/api/own' }, {
    factions: [], types: [], rarities: ['COMMON'], sets: ['CORE'], variations: ['standard'],
  });
  ok(parsed.resolvedTab === 'ownership' && parsed.page === 3, 'CardSearchQuery.parseUrlState extracts tab and page');
  eq(parsed.values.faction, ['AX'], 'CardSearchQuery.parseUrlState extracts faction[]');
  eq(parsed.values.rarity, [], 'CardSearchQuery.parseUrlState leaves rarity empty on ownership tab when omitted');
  // Effect ordering: Character first, then Spell, then other types (Permanents, Heroes…), alphabetical within tier
  const CardSearchEffects = require(path.join(process.cwd(), 'features/cards/assets/card-search-effects.js'));
  eq(CardSearchEffects.effectTypeRank({ cardTypes: ['CHARACTER'] }), 0, 'CHARACTER ranks 0');
  eq(CardSearchEffects.effectTypeRank({ cardTypes: ['CHARACTER', 'SPELL'] }), 0, 'CHARACTER+SPELL ranks 0');
  eq(CardSearchEffects.effectTypeRank({ cardTypes: ['SPELL'], spellOnly: true }), 1, 'SPELL ranks 1');
  eq(CardSearchEffects.effectTypeRank({ cardTypes: ['LANDMARK_PERMANENT'] }), 2, 'LANDMARK_PERMANENT ranks 2');
  eq(CardSearchEffects.effectTypeRank({ cardTypes: ['HERO'] }), 2, 'HERO ranks 2');
  eq(CardSearchEffects.effectTypeRank({ spellOnly: true }), 1, 'legacy spellOnly fallback ranks 1');

  const fxCtrl = CardSearchEffects({
    prefix: 'cs',
    apiBase: '',
    lang: 'fr',
    pickLocale: (t) => t.fr_FR || '',
  });
  const fxItems = [
    { alteredId: 1, translations: { fr_FR: 'Alpha repère' }, cardTypes: ['LANDMARK_PERMANENT'] },
    { alteredId: 2, translations: { fr_FR: 'Zebra sort' }, cardTypes: ['SPELL'], spellOnly: true },
    { alteredId: 3, translations: { fr_FR: 'Alpha sort' }, cardTypes: ['SPELL'], spellOnly: true },
    { alteredId: 4, translations: { fr_FR: 'Zebra perso' }, cardTypes: ['CHARACTER'] },
    { alteredId: 5, translations: { fr_FR: 'Alpha perso' }, cardTypes: ['CHARACTER', 'SPELL'] },
    { alteredId: 6, translations: { fr_FR: 'Beta héros' }, cardTypes: ['HERO'] },
  ];
  eq(
    fxItems.slice().sort(fxCtrl.compareItems).map((i) => i.translations.fr_FR),
    ['Alpha perso', 'Zebra perso', 'Alpha sort', 'Zebra sort', 'Alpha repère', 'Beta héros'],
    'standard CardSearchEffects sorts Character → Spell → rest alphabetically',
  );
}

console.log(`\n${pass} passed`);
