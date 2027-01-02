import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { Observable } from 'rxjs';
import { vi } from 'vitest';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import {
  CardCatalogService,
  NO_CONDITION,
  buildEffectsFilteredParams,
  buildLegacyCardsSearchParams,
  buildUnifiedSearchParams,
  effectMatchCounts,
  toAbilityRefs,
  toCard,
} from './card-catalog.service';
import type { Card, CardCollection, EffectFilterBlock } from './models';

const fx = (triggers: number[], conditions: number[], effects: number[]): EffectFilterBlock => ({ triggers, conditions, effects });

describe('buildUnifiedSearchParams & effectMatchCounts', () => {
  it('encodes pagination, sort, filters, stats, effects, and support into /api/v2/search params', () => {
    const hp = buildUnifiedSearchParams({
      page: 2,
      itemsPerPage: 36,
      q: 'kelon',
      effectText: 'piochez',
      factions: ['AX'],
      types: ['CHARACTER'],
      rarities: ['COMMON', 'UNIQUE'],
      sets: ['CORE'],
      variations: ['standard', 'kickstarter'],
      subtypes: ['ELEMENTAL'],
      mainCosts: { kind: 'values', values: [1, 2] },
      recallCosts: { kind: 'impossible' },
      format: 'frontier',
      order: 'name-asc',
      locale: 'fr',
      effects: [fx([22], [], [90]), fx([], [], [90])],
      support: fx([], [], [41]),
    });
    expect(hp.get('page')).toBe('2');
    expect(hp.get('limit')).toBe('36');
    expect(hp.get('sort')).toBe('name:fr_FR:asc');
    expect(hp.get('q')).toBe('kelon');
    expect(hp.get('effectText')).toBe('piochez');
    expect(hp.getAll('variation[]')).toEqual(['standard']);
    expect(hp.getAll('mainCost[]')).toEqual(['1', '2']);
    expect(hp.get('recallCost[gt]')).toBe('15');
    expect(hp.get('effect[0][t]')).toBe('22');
    expect(hp.get('effect[1][matchCount]')).toBe('2');
    expect(hp.get('effectMode')).toBe('and');
    expect(hp.get('support[o]')).toBe('41');
  });

  it('omits random sort and computes nested matchCounts capped at 4', () => {
    expect(buildUnifiedSearchParams({ order: 'random' }).has('sort')).toBe(false);
    expect(effectMatchCounts([fx([24], [], [90]), fx([], [], [90])])).toEqual([1, 2]);
    expect(effectMatchCounts([fx([], [], [90]), fx([], [], [90]), fx([], [], [90]), fx([], [], [90])])).toEqual([4, 4, 4, 4]);
    expect(effectMatchCounts([fx([], [], [90]), fx([], [], [90]), fx([], [], [90]), fx([], [], [90]), fx([], [], [90])])).toEqual([4, 4, 4, 4, 4]);
  });

  it('builds /api/v2/effects/filtered params cleanly for both main and support slots', () => {
    const params = {
      factions: ['AX'],
      rarities: ['COMMON'],
      effects: [fx([22], [], [90]), fx([], [], [3])],
      support: fx([5], [], []),
    };
    const mainHp = buildEffectsFilteredParams(params, 0, fx([24], [], []), 'effects');
    expect(mainHp.get('editing')).toBe('output:1');
    expect(mainHp.get('effect[0][o]')).toBe('3');
    expect(mainHp.get('effect[1][t]')).toBe('24');
    expect(mainHp.get('support[t]')).toBe('5');

    const supHp = buildEffectsFilteredParams(params, 'support', fx([], [], [41]), 'triggers');
    expect(supHp.get('editing')).toBe('trigger:support');
    expect(supHp.get('support[o]')).toBe('41');
  });

  it('builds legacy /api/cards params cleanly for fallback mode', () => {
    const hp = buildLegacyCardsSearchParams({ factions: ['AX'], order: 'random', mainCosts: { kind: 'values', values: [2] } });
    expect(hp.get('faction.code')).toBe('AX');
    expect(hp.get('random')).toBe('true');
    expect(hp.getAll('mainCost[]')).toEqual(['2']);

    const byName = buildLegacyCardsSearchParams({ order: 'name-desc' });
    expect(byName.get('order[name]')).toBe('desc');
  });
});

describe('toAbilityRefs & toCard', () => {
  it('sorts Character first, then Spell, then other card types (Permanents, Heroes), merges duplicates via extraIds, and keeps legacy spellOnly fallback', () => {
    const refs = toAbilityRefs(
      [
        { alteredId: 10, text: { fr: 'Alpha repère' }, cardTypes: ['LANDMARK_PERMANENT'] },
        { alteredId: 11, text: { fr: 'Zebra sort' }, cardTypes: ['SPELL'], spellOnly: true },
        { alteredId: 12, text: { fr: 'Alpha sort' }, cardTypes: ['SPELL'], spellOnly: true },
        { alteredId: 13, text: { fr: 'Zebra perso' }, cardTypes: ['CHARACTER'] },
        { alteredId: 14, text: { fr: 'Alpha sort' }, cardTypes: ['CHARACTER'], spellOnly: false },
        { alteredId: 15, text: { fr: 'Beta legacy sort' }, spellOnly: true },
        { alteredId: 16, text: { fr: 'Beta héros' }, cardTypes: ['HERO'] },
        { alteredId: 99, text: { fr: '[]' } },
        { alteredId: 100, text: { fr: '[]' } },
        { alteredId: 101, text: { fr: '{D}:' } },
      ],
      NO_CONDITION,
    );
    expect(refs.map((r) => [r.text, r.typeRank ?? 0])).toEqual([
      [NO_CONDITION, 0],
      ['Alpha sort', 0],
      ['Défaussez-moi de la Réserve', 0],
      ['Zebra perso', 0],
      ['Beta legacy sort', 1],
      ['Zebra sort', 1],
      ['Alpha repère', 2],
      ['Beta héros', 2],
    ]);
    expect(refs[0].extraIds).toEqual([100]);
    expect(refs[1].extraIds).toEqual([14]);
    expect(refs[1].spellOnly).toBeUndefined();
    expect(refs[2].glyph).toBe('\ue029');
  });

  it('maps CardV2 locales, expanded keywords, and legalFormats onto Card', () => {
    const card = toCard({
      reference: 'ALT_CORE_B_AX_04_U_1',
      name: { fr_FR: 'Élémentaire', en_US: 'Elemental' },
      mainEffect: { fr_FR: '[FLEETING] [DEFENDER_TKN_P]' },
      artist: 'Tarakanovich',
      set: { reference: 'CORE', name: 'Beyond the Gates', code: 'BTG' },
      legalFormats: ['standard', 'frontier'],
    });
    expect(card.name).toEqual({ fr: 'Élémentaire', en: 'Elemental' });
    expect(card.mainEffect).toEqual({ fr: '[Fugace] [Défenseurs]' });
    expect(card.artists).toEqual([{ name: 'Tarakanovich' }]);
    expect(card.set).toEqual({ reference: 'CORE', name: 'Beyond the Gates', code: 'BTG', englishOnly: true });
    expect(card.gameplayFormat).toEqual(['STANDARD', 'FRONTIER']);
  });
});

describe('CardCatalogService', () => {
  let catalog: CardCatalogService;
  let http: HttpTestingController;

  beforeEach(() => {
    resetRuntimeConfigForTests();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    catalog = TestBed.inject(CardCatalogService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    resetRuntimeConfigForTests();
  });

  it('searches /api/v2/search, replays cached pages, and resolves exact ALT_ references via /api/v2/card/', () => {
    let first: CardCollection | undefined;
    let second: CardCollection | undefined;
    catalog.search({ factions: ['AX'], page: 1, itemsPerPage: 36 }).subscribe((r) => (first = r));
    const req = http.expectOne((r) => r.url === `${catalog.baseUrl}/api/v2/search`);
    req.flush({ iter: { total: 40 }, cards: [{ reference: 'ALT_CORE_B_AX_04_C', name: { fr_FR: 'Kelon' } }] });
    catalog.search({ factions: ['AX'], page: 1, itemsPerPage: 36 }).subscribe((r) => (second = r));
    expect(first?.totalItems).toBe(40);
    expect(first?.lastPage).toBe(2);
    expect(second).toEqual(first);

    let byRef: CardCollection | undefined;
    catalog.search({ q: 'ALT_CORE_B_AX_04_U_1', page: 1, itemsPerPage: 36 }).subscribe((r) => (byRef = r));
    http.expectOne(`${catalog.baseUrl}/api/v2/card/ALT_CORE_B_AX_04_U_1`).flush({ reference: 'ALT_CORE_B_AX_04_U_1' });
    expect(byRef?.member.map((c) => c.reference)).toEqual(['ALT_CORE_B_AX_04_U_1']);

    // Partial ALT_ prefix must go to /api/v2/search, not /api/v2/card/ALT_CORE.
    catalog.search({ q: 'ALT_CORE', page: 1, itemsPerPage: 36 }).subscribe();
    const partialReq = http.expectOne((r) => r.url === `${catalog.baseUrl}/api/v2/search` && r.params.get('q') === 'ALT_CORE');
    partialReq.flush({ iter: { total: 0 }, cards: [] });
  });

  it('does not cache failed heroes() or artists() responses', () => {
    let artistRes: string[] | undefined;
    catalog.artists().subscribe((a) => (artistRes = a));
    http.expectOne(`${catalog.baseUrl}/api/v2/artists`).flush('down', { status: 500, statusText: 'Server Error' });
    expect(artistRes).toEqual([]);

    catalog.artists().subscribe((a) => (artistRes = a));
    http.expectOne(`${catalog.baseUrl}/api/v2/artists`).flush({ artists: ['Tarakanovich'] });
    expect(artistRes).toEqual(['Tarakanovich']);

    let heroErr = false;
    catalog.heroes().subscribe({ error: () => (heroErr = true) });
    http.expectOne((r) => r.url === `${catalog.baseUrl}/api/v2/search`).flush('down', { status: 500, statusText: 'Server Error' });
    http.expectOne((r) => r.url === `${catalog.legacyBaseUrl}/api/card_groups`).flush('down', { status: 500, statusText: 'Server Error' });
    expect(heroErr).toBe(true);

    let heroCount = 0;
    catalog.heroes().subscribe((h) => (heroCount = h.length));
    http.expectOne((r) => r.url === `${catalog.baseUrl}/api/v2/search`).flush({
      cards: [{ reference: 'ALT_CORE_B_AX_01_C', name: { en_US: 'Sierra' }, faction: { code: 'AX', name: 'Axiom' } }],
    });
    expect(heroCount).toBe(1);
  });

  it('looks an exact reference up in the format (Frontier) list via /api/v2/search: a Unique off the list is no result', () => {
    let off: CardCollection | undefined;
    catalog.search({ q: 'ALT_EOLE_B_AX_122_U_5274', format: 'frontier_s05', page: 1, itemsPerPage: 36 }).subscribe((r) => (off = r));
    const offReq = http.expectOne((r) => r.url === `${catalog.baseUrl}/api/v2/search`);
    expect(offReq.request.params.getAll('ref[]')).toEqual(['ALT_EOLE_B_AX_122_U_5274']);
    expect(offReq.request.params.get('format')).toBe('frontier_s05');
    expect(offReq.request.params.get('limit')).toBe('1');
    offReq.flush({ iter: { total: 0 }, cards: [] });
    expect(off).toEqual({ member: [], totalItems: 0, currentPage: 1, itemsPerPage: 36, lastPage: 1 });

    let on: CardCollection | undefined;
    catalog.search({ q: 'ALT_CORE_B_AX_04_U_1', format: 'frontier_s05', page: 1, itemsPerPage: 36 }).subscribe((r) => (on = r));
    http.expectOne((r) => r.url === `${catalog.baseUrl}/api/v2/search`).flush({
      iter: { total: 1 },
      cards: [{ reference: 'ALT_CORE_B_AX_04_U_1' }],
    });
    expect(on?.member.map((c) => c.reference)).toEqual(['ALT_CORE_B_AX_04_U_1']);
  });

  it('hydrates batch via POST /api/v2/search and falls back to legacy /api/cards/batch only for missing refs', () => {
    let result: Card[] = [];
    catalog.batch(['ALT_CORE_B_AX_04_C', 'ALT_MISSING_01_C'], 'fr').subscribe((c) => (result = c));
    const v2 = http.expectOne((r) => r.method === 'POST' && r.url === `${catalog.baseUrl}/api/v2/search`);
    v2.flush({ cards: [{ reference: 'ALT_CORE_B_AX_04_C', name: { fr_FR: 'Kelon' } }] });
    const legacy = http.expectOne((r) => r.method === 'POST' && r.url === `${catalog.legacyBaseUrl}/api/cards/batch`);
    expect(legacy.request.body).toEqual({ references: ['ALT_MISSING_01_C'] });
    legacy.flush([{ reference: 'ALT_MISSING_01_C', name: 'Missing' }]);
    expect(result.map((c) => c.reference)).toEqual(['ALT_CORE_B_AX_04_C', 'ALT_MISSING_01_C']);
  });

  it('caches uniqueFaces per session', () => {
    const bareUnique: Card = { reference: 'ALT_EOLE_B_YZ_111_U_1', rarity: { reference: 'UNIQUE' } };
    let first: Map<string, Card> | undefined;
    catalog.uniqueFaces([bareUnique]).subscribe((m) => (first = m));
    http.expectOne((r) => r.method === 'POST' && r.url === `${catalog.baseUrl}/api/v2/search`).flush({
      cards: [{ reference: 'ALT_EOLE_B_YZ_111_U_1', mainEffect: { fr_FR: '{H} Piochez.' } }],
    });
    expect(first?.get('ALT_EOLE_B_YZ_111_U_1')?.mainEffect).toEqual({ fr: '{H} Piochez.' });

    let second: Map<string, Card> | undefined;
    catalog.uniqueFaces([bareUnique]).subscribe((m) => (second = m));
    expect(second?.get('ALT_EOLE_B_YZ_111_U_1')?.mainEffect).toEqual({ fr: '{H} Piochez.' });
  });

  it('falls back to legacy /api/cards when uniquesApiUrl is unconfigured', () => {
    setRuntimeConfigForTests({ services: { uniques: '' } });
    try {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
      const legacyCatalog = TestBed.inject(CardCatalogService);
      const legacyHttp = TestBed.inject(HttpTestingController);
      expect(legacyCatalog.supportsUnified).toBe(false);

      let col: CardCollection | undefined;
      legacyCatalog.search({ factions: ['AX'] }).subscribe((r) => (col = r));
      legacyHttp.expectOne((r) => r.url === `${legacyCatalog.legacyBaseUrl}/api/cards`).flush({ member: [{ reference: 'ALT_1' }], totalItems: 1 });
      expect(col?.member[0].reference).toBe('ALT_1');

      let emptyAbilities: unknown;
      legacyCatalog.abilities('triggers').subscribe((r) => (emptyAbilities = r));
      expect(emptyAbilities).toEqual([]);
      let emptyNarrow: Set<number> | undefined;
      legacyCatalog.narrowAbilities({}, 0, fx([], [], []), 'effects').subscribe((r) => (emptyNarrow = r));
      expect(emptyNarrow?.size).toBe(0);
      legacyHttp.verify();
    } finally {
      resetRuntimeConfigForTests();
    }
  });

  it('falls back to legacy /api/cards when SearchApi fails with 5xx or network error in search()', () => {
    let col: CardCollection | undefined;
    catalog.search({ factions: ['AX'], page: 1, itemsPerPage: 36 }).subscribe((r) => (col = r));
    http
      .expectOne((r) => r.url === `${catalog.baseUrl}/api/v2/search`)
      .flush('unavailable', { status: 503, statusText: 'Service Unavailable' });
    const legacyReq = http.expectOne((r) => r.url === `${catalog.legacyBaseUrl}/api/cards`);
    legacyReq.flush({ member: [{ reference: 'ALT_CORE_B_AX_04_C' }], totalItems: 1 });
    expect(col?.member.map((c) => c.reference)).toEqual(['ALT_CORE_B_AX_04_C']);

    // 400 Bad Request from SearchApi is a client error and propagates without legacy fallback.
    let errStatus = 0;
    catalog.search({ factions: ['YZ'], page: 1, itemsPerPage: 36 }).subscribe({
      error: (e: { status?: number }) => (errStatus = e?.status ?? 0),
    });
    http
      .expectOne((r) => r.url === `${catalog.baseUrl}/api/v2/search`)
      .flush('bad filter', { status: 400, statusText: 'Bad Request' });
    expect(errStatus).toBe(400);
  });

  it('unwraps language-keyed rulings & structured lore elements (with en fallback and array compat) in groupDetails()', () => {
    let details: unknown;
    catalog.groupDetails('ALT_CORE_B_AX_04_C', 'fr').subscribe((d) => (details = d));
    const req = http.expectOne(
      (r) => r.url === `${catalog.legacyBaseUrl}/api/card_groups` && r.params.get('cards.reference') === 'ALT_CORE_B_AX_04_C',
    );
    req.flush({
      member: [
        {
          cardRulings: {
            en: [{ question: 'EN Q?', answer: 'EN A.', rulingDate: '2025-01-10T00:00:00Z' }],
            fr: [{ question: 'FR Q ?', answer: 'FR A.', rulingDate: '2025-02-20T00:00:00Z' }],
          },
          loreEntries: {
            en: [
              {
                elements: [
                  { type: 'FLAVOR_TEXT', text: 'EN quote' },
                  { type: 'STORY', text: 'EN story' },
                  { type: 'NARRATOR', text: 'EN narrator' },
                  { type: 'DATE', text: '392 AC' },
                ],
              },
            ],
            fr: [
              {
                elements: [
                  { type: 'FLAVOR_TEXT', text: '#N/A' },
                  { type: 'STORY', text: 'N/A' },
                ],
              },
              {
                elements: [
                  { type: 'FLAVOR_TEXT', text: 'Citation FR' },
                  { type: 'STORY', text: 'Histoire FR' },
                ],
              },
              {
                elements: [
                  { type: 'FLAVOR_TEXT', text: 'Citation FR' },
                  { type: 'STORY', text: 'Histoire FR' },
                  { type: 'NARRATOR', text: 'Sierra' },
                  { type: 'DATE', text: '393 AC' },
                ],
              },
            ],
          },
          cards: [{ reference: 'ALT_CORE_B_AX_04_C' }],
        },
      ],
    });
    expect(details).toEqual({
      rulings: [{ question: 'FR Q ?', answer: 'FR A.', rulingDate: '2025-02-20T00:00:00Z' }],
      lore: [
        {
          flavorText: 'Citation FR',
          story: 'Histoire FR',
          narrator: 'Sierra',
          date: '393 AC',
          elements: [
            { type: 'FLAVOR_TEXT', text: 'Citation FR' },
            { type: 'STORY', text: 'Histoire FR' },
            { type: 'NARRATOR', text: 'Sierra' },
            { type: 'DATE', text: '393 AC' },
          ],
        },
      ],
      prints: [{ reference: 'ALT_CORE_B_AX_04_C' }],
    });

    // Falls back to EN when requested lang is absent, and preserves array shape / legacy title+body
    let fallback: unknown;
    catalog.groupDetails('ALT_CORE_B_AX_05_C', 'de').subscribe((d) => (fallback = d));
    http
      .expectOne((r) => r.url === `${catalog.legacyBaseUrl}/api/card_groups` && r.params.get('cards.reference') === 'ALT_CORE_B_AX_05_C')
      .flush({
        member: [
          {
            cardRulings: { en: [{ question: 'Only EN', answer: 'Yes', rulingDate: '2025-03-01' }] },
            loreEntries: [{ id: 'l1', title: 'Legacy Title', body: 'Legacy Body' }],
            cards: [],
          },
        ],
      });
    expect(fallback).toEqual({
      rulings: [{ question: 'Only EN', answer: 'Yes', rulingDate: '2025-03-01' }],
      lore: [{ id: 'l1', title: 'Legacy Title', body: 'Legacy Body' }],
      prints: [],
    });
  });

  it('fetches siblingPrints() by localized name + faction, excluding UNIQUE groups and 3-digit serialized prints', () => {
    let prints: unknown;
    catalog.siblingPrints('Kelon Elemental', 'AX', 'en').subscribe((p) => (prints = p));
    const req = http.expectOne(
      (r) =>
        r.url === `${catalog.legacyBaseUrl}/api/card_groups` &&
        r.params.get('name[en]') === 'Kelon Elemental' &&
        r.params.getAll('faction.code[]')?.join(',') === 'AX' &&
        r.params.get('itemsPerPage') === '20',
    );
    req.flush({
      member: [
        {
          name: { en: 'Kelon Elemental' },
          rarity: { reference: 'COMMON' },
          cards: [
            { reference: 'ALT_CORE_B_AX_04_C', cardSet: { reference: 'CORE', name: 'Beyond the Gates' }, variation: 'standard' },
            { reference: 'ALT_CORE_A_AX_04_C', set: { reference: 'CORE' } },
            { reference: 'ALT_DUSTERCB_P_AX_04_C_001' },
            { reference: 'ALT_DUSTERCB_P_AX_04_C_1234' },
            { reference: 'ALT_DUSTERCB_P_AX_04_C_XXX' },
          ],
        },
        {
          name: { en: 'Kelon Elemental' },
          rarity: { reference: 'UNIQUE' },
          cards: [{ reference: 'ALT_CORE_B_AX_04_U_1234' }],
        },
        {
          name: { en: 'Other Kelon Elemental' },
          rarity: { reference: 'RARE' },
          cards: [{ reference: 'ALT_CORE_B_AX_99_R1' }],
        },
      ],
    });
    expect(prints).toEqual([
      {
        reference: 'ALT_CORE_B_AX_04_C',
        cardSet: { reference: 'CORE', name: 'Beyond the Gates' },
        set: { reference: 'CORE', name: 'Beyond the Gates' },
        rarity: { reference: 'COMMON' },
        variation: 'standard',
      },
      {
        reference: 'ALT_CORE_A_AX_04_C',
        cardSet: { reference: 'CORE' },
        set: { reference: 'CORE' },
        rarity: { reference: 'COMMON' },
        variation: 'alt-art',
      },
    ]);
  });

  it('encodes isErrated and costRelation into both unified and legacy search params', () => {
    const unified = buildUnifiedSearchParams({
      isErrated: true,
      costRelation: 'main_gt',
    });
    expect(unified.get('isErrated')).toBe('true');
    expect(unified.get('costRelation')).toBe('mainHigher');

    const legacy = buildLegacyCardsSearchParams({
      isErrated: true,
      costRelation: 'recall_gt',
    });
    expect(legacy.get('isErrated')).toBe('true');
    expect(legacy.get('costRelation')).toBe('recallHigher');
  });

  it('routes groupDetails() and siblingPrints() through services.cardApi when configured', () => {
    setRuntimeConfigForTests({ services: { cardApi: 'https://cardapi.test/' } });
    try {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
      const cardApiCatalog = TestBed.inject(CardCatalogService);
      const cardApiHttp = TestBed.inject(HttpTestingController);

      expect(cardApiCatalog.cardApiBaseUrl).toBe('https://cardapi.test');

      cardApiCatalog.groupDetails('ALT_CORE_B_AX_04_C', 'en').subscribe();
      cardApiHttp
        .expectOne((r) => r.url === 'https://cardapi.test/api/card_groups' && r.params.get('cards.reference') === 'ALT_CORE_B_AX_04_C')
        .flush({ member: [] });

      cardApiCatalog.siblingPrints('Kelon Elemental', 'AX', 'en').subscribe();
      cardApiHttp
        .expectOne((r) => r.url === 'https://cardapi.test/api/card_groups' && r.params.get('name[en]') === 'Kelon Elemental')
        .flush({ member: [] });
      cardApiHttp.verify();
    } finally {
      resetRuntimeConfigForTests();
    }
  });

  it('enforces active faction and card-type constraints on exact-ref search, resolved CardApi-first (NSC-005)', () => {
    let offFaction: CardCollection | undefined;
    catalog.search({ q: 'ALT_CORE_B_BR_04_C', factions: ['AX'], types: ['CHARACTER', 'SPELL'] }).subscribe((r) => (offFaction = r));
    http.expectOne((req) => req.url === `${catalog.cardApiBaseUrl}/api/cards/reference/ALT_CORE_B_BR_04_C`).flush({
      reference: 'ALT_CORE_B_BR_04_C',
      faction: { code: 'BR', name: 'Bravos' },
      cardType: { reference: 'CHARACTER' },
    });
    expect(offFaction?.member).toEqual([]);

    let heroBlocked: CardCollection | undefined;
    catalog.search({ q: 'ALT_CORE_B_AX_01_C', factions: ['AX'], types: ['CHARACTER', 'SPELL'] }).subscribe((r) => (heroBlocked = r));
    http.expectOne((req) => req.url === `${catalog.cardApiBaseUrl}/api/cards/reference/ALT_CORE_B_AX_01_C`).flush({
      reference: 'ALT_CORE_B_AX_01_C',
      faction: { code: 'AX', name: 'Axiom' },
      cardType: { reference: 'HERO' },
    });
    expect(heroBlocked?.member).toEqual([]);

    let allowed: CardCollection | undefined;
    catalog.search({ q: 'ALT_CORE_B_AX_04_C', factions: ['AX'], types: ['CHARACTER', 'SPELL'] }).subscribe((r) => (allowed = r));
    http.expectOne((req) => req.url === `${catalog.cardApiBaseUrl}/api/cards/reference/ALT_CORE_B_AX_04_C`).flush({
      reference: 'ALT_CORE_B_AX_04_C',
      faction: { code: 'AX', name: 'Axiom' },
      cardType: { reference: 'CHARACTER' },
    });
    expect(allowed?.member.map((c) => c.reference)).toEqual(['ALT_CORE_B_AX_04_C']);
  });

  it('chunks batchFromLegacy requests into batches of 200 on unified fallback (NSC-006)', () => {
    setRuntimeConfigForTests({ services: { uniques: '' } });
    try {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
      const legacyCatalog = TestBed.inject(CardCatalogService);
      const legacyHttp = TestBed.inject(HttpTestingController);

      const refs = Array.from({ length: 450 }, (_, i) => `ALT_CORE_B_AX_${i}_C`);
      let result: Card[] = [];
      legacyCatalog.batch(refs, 'fr').subscribe((c) => (result = c));

      const reqs = legacyHttp.match((r) => r.method === 'POST' && r.url === `${legacyCatalog.legacyBaseUrl}/api/cards/batch`);
      expect(reqs.map((r) => (r.request.body as { references: string[] }).references.length)).toEqual([200, 200, 50]);
      reqs.forEach((r) => r.flush((r.request.body as { references: string[] }).references.map((ref) => ({ reference: ref }))));
      expect(result).toHaveLength(450);
      legacyHttp.verify();
    } finally {
      resetRuntimeConfigForTests();
    }
  });

  it('routes batch and heroes fallback directly to services.cardApi when configured', () => {
    setRuntimeConfigForTests({
      services: { uniques: '', cardApi: 'https://cardapi.test', cards: 'https://legacy.test' },
    });
    try {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
      const svc = TestBed.inject(CardCatalogService);
      const ctrl = TestBed.inject(HttpTestingController);

      let batchCards: Card[] = [];
      svc.batch(['ALT_CORE_B_AX_04_C'], 'fr').subscribe((c) => (batchCards = c));
      ctrl
        .expectOne((r) => r.method === 'POST' && r.url === 'https://cardapi.test/api/cards/batch')
        .flush([{ reference: 'ALT_CORE_B_AX_04_C', name: 'Kelon' }]);
      expect(batchCards.map((c) => c.reference)).toEqual(['ALT_CORE_B_AX_04_C']);

      let heroList: { slug: string }[] = [];
      svc.heroes().subscribe((h) => (heroList = h));
      ctrl
        .expectOne((r) => r.method === 'GET' && r.url === 'https://cardapi.test/api/card_groups')
        .flush({
          member: [
            { slug: 'AX-001-C', name: { fr: 'Sierra' }, faction: { code: 'AX' }, cards: [{ reference: 'ALT_CORE_B_AX_01_C', variation: 'standard' }] },
          ],
        });
      expect(heroList.map((h) => h.slug)).toEqual(['AX-001-C']);
      ctrl.verify();
    } finally {
      resetRuntimeConfigForTests();
    }
  });

  it('maps collectorNumber, reserve, permanent, and OOF transfuge on CardV2 -> Card', () => {
    let cards: Card[] = [];
    catalog.search({ q: 'sierra' }).subscribe((r) => (cards = r.member));
    http.expectOne((r) => r.url.endsWith('/api/v2/search')).flush({
      iter: { total: 2, page: 1 },
      cards: [
        {
          reference: 'ALT_CORE_B_OR_85_C',
          name: { en_US: 'Waru' },
          faction: { code: 'OR', name: 'Ordis' },
          cardType: { reference: 'HERO' },
          rarity: { reference: 'COMMON' },
          collectorNumber: 'BTG-085-H',
          reserve: 2,
          permanent: 3,
        },
        {
          reference: 'ALT_EOLE_B_AX_107_U_297',
          name: { en_US: 'Kelon' },
          faction: { code: 'OR', name: 'Ordis' },
          cardType: { reference: 'CHARACTER' },
          rarity: { reference: 'UNIQUE' },
          collectorNumber: 'ROC-107-U-297',
        },
      ],
    });
    expect(cards[0]).toMatchObject({ collectorNumberFormatedId: 'BTG-085-H', reserve: 2, permanent: 3 });
    expect(cards[0].transfuge).toBeUndefined();
    expect(cards[1]).toMatchObject({ collectorNumberFormatedId: 'ROC-107-U-297', transfuge: true });
  });

  it('computes matchCount for duplicated/overlapping effect blocks during narrowing and includes {I} support triggers', async () => {
    const { buildEffectsFilteredParams, toAbilityRefs } = await import('./card-catalog.service');
    const hp = buildEffectsFilteredParams(
      {
        effects: [
          { triggers: [], conditions: [], effects: [90] },
          { triggers: [], conditions: [], effects: [90] },
        ],
      },
      1,
      { triggers: [], conditions: [], effects: [90] },
      'triggers',
    );
    expect(hp.get('effect[0][matchCount]')).toBe('2');
    expect(hp.get('editing')).toBe('trigger:1');

    // Empty new slot does not bump sibling matchCount.
    const hpEmpty = buildEffectsFilteredParams(
      {
        effects: [
          { triggers: [], conditions: [], effects: [90] },
          { triggers: [], conditions: [], effects: [] },
        ],
      },
      1,
      { triggers: [], conditions: [], effects: [] },
      'triggers',
    );
    expect(hpEmpty.has('effect[0][matchCount]')).toBe(false);

    // Rules 5.0 {I} support trigger icon is surfaced with its glyph and title.
    const supportTriggers = toAbilityRefs([{ alteredId: 999, text: { fr: '{I}' } }]);
    expect(supportTriggers).toHaveLength(1);
    expect(supportTriggers[0]).toMatchObject({ id: 999, glyph: '\ue02f', text: 'Capacité de soutien' });
  });

  it('supports all 5 locales in V2 name sorting and keyword code expansion', async () => {
    const { setSiteLocale } = await import('../../../core/i18n/locale.service');
    try {
      setSiteLocale('de');
      const hp = buildUnifiedSearchParams({ order: 'name-asc' });
      expect(hp.get('sort')).toBe('name:de_DE:asc');

      let found: Card[] = [];
      catalog.search({ q: 'test', locale: 'de' }).subscribe((r) => (found = r.member));
      http.expectOne((r) => r.url.endsWith('/api/v2/search')).flush({
        iter: { total: 1, page: 1 },
        cards: [
          {
            reference: 'ALT_CORE_B_AX_04_U_1',
            name: { de_DE: 'Kelon' },
            mainEffect: { de_DE: 'Erhalte [FLEETING].', es_ES: 'Gana [FLEETING].' },
          },
        ],
      });
      expect(found[0].mainEffect).toEqual({ de: 'Erhalte [Vergänglich].', es: 'Gana [Fugacidad].' });
    } finally {
      setSiteLocale('fr');
    }
  });

  it('sends collector numbers as collectorNumber[] bypassing default rarity/set/variation/effect filters, and fetches frontierSeasons()', () => {
    const hp = buildUnifiedSearchParams({
      q: ' roc-ax-106-u-5 ',
      rarities: ['COMMON', 'RARE', 'EXALTED'],
      sets: ['CORE', 'EOLE'],
      variations: ['standard'],
      subtypes: ['ENGINEER'],
      mainCosts: { kind: 'values', values: [2] },
      effects: [fx([22], [], [90])],
      support: fx([], [], [41]),
      factions: ['AX'],
      types: ['CHARACTER'],
      format: 'frontier',
    });
    expect(hp.getAll('collectorNumber[]')).toEqual(['ROC-AX-106-U-5']);
    expect(hp.has('q')).toBe(false);
    expect(hp.has('rarity[]')).toBe(false);
    expect(hp.has('set[]')).toBe(false);
    expect(hp.has('variation[]')).toBe(false);
    expect(hp.has('subTypes[]')).toBe(false);
    expect(hp.has('mainCost[]')).toBe(false);
    expect(hp.has('effect[0][t]')).toBe(false);
    expect(hp.has('support[o]')).toBe(false);
    expect(hp.getAll('faction[]')).toEqual(['AX']);
    expect(hp.getAll('cardType[]')).toEqual(['CHARACTER']);
    expect(hp.get('format')).toBe('frontier');

    const familyPrefix = buildUnifiedSearchParams({ q: 'btg-011', rarities: ['COMMON', 'RARE', 'EXALTED'] });
    expect(familyPrefix.getAll('collectorNumber[]')).toEqual(['BTG-011']);
    expect(familyPrefix.has('q')).toBe(false);
    expect(familyPrefix.has('rarity[]')).toBe(false);

    const normalName = buildUnifiedSearchParams({ q: 'Sierra & Oddball' });
    expect(normalName.get('q')).toBe('Sierra & Oddball');
    expect(normalName.has('collectorNumber[]')).toBe(false);

    let suggested: unknown[] = [];
    catalog.suggestCards('roc-ax-106-c', 'fr').subscribe((s) => (suggested = s));
    const sugReq = http.expectOne((r) => r.url === `${catalog.baseUrl}/api/v2/search`);
    expect(sugReq.request.params.getAll('collectorNumber[]')).toEqual(['ROC-AX-106-C']);
    sugReq.flush({ cards: [{ reference: 'ALT_EOLE_B_AX_106_C', name: { fr_FR: 'Carte Test' }, faction: { code: 'AX', name: 'Axiom' } }] });
    expect(suggested).toHaveLength(1);

    let seasons: unknown;
    catalog.frontierSeasons('ALT_CORE_B_AX_04_U_1').subscribe((s) => (seasons = s));
    http
      .expectOne(`${catalog.cardApiBaseUrl}/api/formats/frontier/seasons/unique/ALT_CORE_B_AX_04_U_1`)
      .flush({ seasons: [{ code: 'S04', label: 'F01 · S04', current: true }] });
    expect(seasons).toEqual([{ code: 'S04', label: 'F01 · S04', current: true }]);

    let failedSeasons: unknown = 'unset';
    catalog.frontierSeasons('ALT_CORE_B_AX_04_U_2').subscribe((s) => (failedSeasons = s));
    http
      .expectOne(`${catalog.cardApiBaseUrl}/api/formats/frontier/seasons/unique/ALT_CORE_B_AX_04_U_2`)
      .flush('down', { status: 503, statusText: 'Service Unavailable' });
    expect(failedSeasons).toBeNull();
  });
});

describe('CardCatalogService reference resolution with CardApi (byReference & exact-ref search)', () => {
  const CARD_API = 'https://cardapi.test';
  const SEARCH_API = 'https://search.altered.re';
  const NOT_FOUND = { status: 404, statusText: 'Not Found' };
  const BAD_REQUEST = { status: 400, statusText: 'Bad Request' };
  const UNAVAILABLE = { status: 503, statusText: 'Service Unavailable' };

  let catalog: CardCatalogService;
  let http: HttpTestingController;

  function configure(services: Record<string, string> = { cardApi: `${CARD_API}/` }): void {
    setRuntimeConfigForTests({ services });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    catalog = TestBed.inject(CardCatalogService);
    http = TestBed.inject(HttpTestingController);
  }

  const cardApiUrl = (ref: string): string => `${CARD_API}/api/cards/reference/${ref}`;
  const searchApiUrl = (ref: string): string => `${SEARCH_API}/api/v2/card/${ref}`;

  interface Outcome {
    card?: Card;
    error?: { status?: number };
    completed: boolean;
  }

  function run(source: Observable<Card>): Outcome {
    const out: Outcome = { completed: false };
    source.subscribe({
      next: (c) => (out.card = c),
      error: (e: { status?: number }) => (out.error = e),
      complete: () => (out.completed = true),
    });
    return out;
  }

  beforeEach(() => configure());

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
    resetRuntimeConfigForTests();
  });

  it('resolves a non-Unique through CardApi with the normalized (trimmed, uppercased, encoded) reference', () => {
    const out = run(catalog.byReference('  alt_core_b_ax_04_c \n', 'fr'));
    const req = http.expectOne((r) => r.url === cardApiUrl('ALT_CORE_B_AX_04_C') && r.params.get('locale') === 'fr');
    req.flush({ reference: 'ALT_CORE_B_AX_04_C', name: 'Kelon (CardApi)' });
    expect(out.card?.name).toBe('Kelon (CardApi)');
  });

  it('percent-encodes unusual characters of the normalized reference on the CardApi URL', () => {
    run(catalog.byReference('alt core/04?x', 'en'));
    const req = http.expectOne((r) => r.url === `${CARD_API}/api/cards/reference/${encodeURIComponent('ALT CORE/04?X')}`);
    req.flush('Not found', NOT_FOUND);
  });

  it('propagates a CardApi 404 for a FAN_ non-Unique without asking SearchApi', () => {
    const out = run(catalog.byReference('FAN_VMMIX_B_AX_01_C', 'fr'));
    http.expectOne((r) => r.url === cardApiUrl('FAN_VMMIX_B_AX_01_C')).flush('Not found', NOT_FOUND);
    http.expectNone(searchApiUrl('FAN_VMMIX_B_AX_01_C'));
    expect(out.error?.status).toBe(404);
  });

  it('falls back to SearchApi when CardApi returns 404 for a FAN_ Unique instance', () => {
    const out = run(catalog.byReference('fan_vmmix_b_ax_01_u_77', 'fr'));
    http.expectOne((r) => r.url === cardApiUrl('FAN_VMMIX_B_AX_01_U_77')).flush('Not found', NOT_FOUND);
    http.expectOne(searchApiUrl('FAN_VMMIX_B_AX_01_U_77')).flush({ reference: 'FAN_VMMIX_B_AX_01_U_77', name: { en_US: 'Fan Unique' } });
    expect(out.card?.reference).toBe('FAN_VMMIX_B_AX_01_U_77');
    expect(out.error).toBeUndefined();
  });

  it.each([
    ['_A_ product', 'ALT_FUGUE_A_AX_04_C'],
    ['_P_ product', 'ALT_CORE_P_AX_04_C'],
    ['_NE_FOILER_C', 'ALT_DUSTER_B_NE_FOILER_C'],
    ['serialized common _C_015', 'ALT_CORE_B_AX_04_C_015'],
    ['bare _U without a serial', 'ALT_CORE_B_AX_04_U'],
  ])('treats %s as a non-Unique instance: CardApi 404 is authoritative (no SearchApi retry)', (_label, ref) => {
    const out = run(catalog.byReference(ref, 'en'));
    http.expectOne((r) => r.url === cardApiUrl(ref)).flush('Not found', NOT_FOUND);
    http.expectNone(searchApiUrl(ref));
    expect(out.error?.status).toBe(404);
  });

  it('falls back to SearchApi for a serialized Unique instance on CardApi 404', () => {
    const out = run(catalog.byReference('ALT_CORE_B_AX_04_U_1234', 'en'));
    http.expectOne((r) => r.url === cardApiUrl('ALT_CORE_B_AX_04_U_1234')).flush('Not found', NOT_FOUND);
    http.expectOne(searchApiUrl('ALT_CORE_B_AX_04_U_1234')).flush({ reference: 'ALT_CORE_B_AX_04_U_1234' });
    expect(out.card?.reference).toBe('ALT_CORE_B_AX_04_U_1234');
  });

  it('goes straight to SearchApi when no CardApi base URL is configured', () => {
    configure({ cardApi: '', cards: '' });
    expect(catalog.cardApiBaseUrl).toBe('');
    const out = run(catalog.byReference(' alt_core_b_ax_04_c ', 'fr'));
    http.expectOne(searchApiUrl('ALT_CORE_B_AX_04_C')).flush({ reference: 'ALT_CORE_B_AX_04_C' });
    http.expectNone((r) => r.url.includes('/api/cards/reference/'));
    expect(out.card?.reference).toBe('ALT_CORE_B_AX_04_C');
  });

  it('propagates a CardApi 400 (e.g. invalid locale) for a non-Unique without falling back to SearchApi', () => {
    const out = run(catalog.byReference('ALT_CORE_B_AX_04_C', 'xx'));
    http.expectOne((r) => r.url === cardApiUrl('ALT_CORE_B_AX_04_C')).flush('Bad locale', BAD_REQUEST);
    http.expectNone(searchApiUrl('ALT_CORE_B_AX_04_C'));
    expect(out.error?.status).toBe(400);
  });

  it('falls back to SearchApi on a CardApi 5xx for a non-Unique', () => {
    const out = run(catalog.byReference('ALT_CORE_B_AX_04_C', 'en'));
    http.expectOne((r) => r.url === cardApiUrl('ALT_CORE_B_AX_04_C')).flush('Unavailable', UNAVAILABLE);
    http.expectOne(searchApiUrl('ALT_CORE_B_AX_04_C')).flush({ reference: 'ALT_CORE_B_AX_04_C' });
    expect(out.card?.reference).toBe('ALT_CORE_B_AX_04_C');
  });

  it('falls back to SearchApi on a CardApi network failure (status 0) for a non-Unique', () => {
    const out = run(catalog.byReference('ALT_CORE_B_AX_04_C', 'en'));
    http.expectOne((r) => r.url === cardApiUrl('ALT_CORE_B_AX_04_C')).error(new ProgressEvent('error'));
    http.expectOne(searchApiUrl('ALT_CORE_B_AX_04_C')).flush({ reference: 'ALT_CORE_B_AX_04_C' });
    expect(out.card?.reference).toBe('ALT_CORE_B_AX_04_C');
  });

  it('shares one in-flight request between concurrent identical byReference() calls', () => {
    const first = run(catalog.byReference('ALT_CORE_B_AX_04_C', 'fr'));
    const second = run(catalog.byReference('alt_core_b_ax_04_c', 'fr'));
    http.expectOne((r) => r.url === cardApiUrl('ALT_CORE_B_AX_04_C')).flush({ reference: 'ALT_CORE_B_AX_04_C', name: 'Shared' });
    expect(first.card?.name).toBe('Shared');
    expect(second.card?.name).toBe('Shared');
  });

  it('does not share in-flight requests across different locales or reminder modes', () => {
    run(catalog.byReference('ALT_CORE_B_AX_04_C', 'fr'));
    run(catalog.byReference('ALT_CORE_B_AX_04_C', 'en'));
    run(catalog.byReference('ALT_CORE_B_AX_04_C', 'fr', 'expert'));
    const reqs = http.match((r) => r.url === cardApiUrl('ALT_CORE_B_AX_04_C'));
    expect(reqs).toHaveLength(3);
    reqs.forEach((r) => r.flush({ reference: 'ALT_CORE_B_AX_04_C' }));
  });

  it('cleans up the in-flight entry after completion and after an error so later calls refetch', () => {
    const ref = 'ALT_CORE_B_AX_04_C';
    run(catalog.byReference(ref, 'fr'));
    http.expectOne((r) => r.url === cardApiUrl(ref)).flush({ reference: ref });

    run(catalog.byReference(ref, 'fr'));
    http.expectOne((r) => r.url === cardApiUrl(ref)).flush('Not found', NOT_FOUND);

    const out = run(catalog.byReference(ref, 'fr'));
    http.expectOne((r) => r.url === cardApiUrl(ref)).flush({ reference: ref, name: 'Fresh' });
    expect(out.card?.name).toBe('Fresh');
  });

  describe('exact-reference search (byReferenceV2OrEmpty)', () => {
    it('asks CardApi first for a non-Unique reference and never SearchApi when it answers', () => {
      let result: CardCollection | undefined;
      catalog.search({ q: 'ALT_CORE_B_AX_04_C', page: 1, itemsPerPage: 36 }).subscribe((r) => (result = r));
      http
        .expectOne((r) => r.url === cardApiUrl('ALT_CORE_B_AX_04_C') && r.params.has('locale'))
        .flush({ reference: 'ALT_CORE_B_AX_04_C', name: 'Kelon (CardApi)' });
      http.expectNone(searchApiUrl('ALT_CORE_B_AX_04_C'));
      expect(result?.member.map((c) => c.reference)).toEqual(['ALT_CORE_B_AX_04_C']);
    });

    it('returns no result on a CardApi 404 (a just-unpublished card) without consulting a possibly stale SearchApi', () => {
      let result: CardCollection | undefined;
      catalog.search({ q: 'ALT_CORE_B_AX_04_C', page: 1, itemsPerPage: 36 }).subscribe((r) => (result = r));
      http.expectOne((r) => r.url === cardApiUrl('ALT_CORE_B_AX_04_C')).flush('Not found', NOT_FOUND);
      http.expectNone(searchApiUrl('ALT_CORE_B_AX_04_C'));
      expect(result?.member).toEqual([]);
      expect(result?.totalItems).toBe(0);
    });

    it('falls back to SearchApi only on a non-404 CardApi failure', () => {
      let result: CardCollection | undefined;
      catalog.search({ q: 'ALT_CORE_B_AX_04_C', page: 1, itemsPerPage: 36 }).subscribe((r) => (result = r));
      http.expectOne((r) => r.url === cardApiUrl('ALT_CORE_B_AX_04_C')).flush('Unavailable', UNAVAILABLE);
      http.expectOne(searchApiUrl('ALT_CORE_B_AX_04_C')).flush({ reference: 'ALT_CORE_B_AX_04_C' });
      expect(result?.member.map((c) => c.reference)).toEqual(['ALT_CORE_B_AX_04_C']);
    });

    it('still resolves Unique instances through SearchApi directly', () => {
      let result: CardCollection | undefined;
      catalog.search({ q: 'ALT_CORE_B_AX_04_U_1', page: 1, itemsPerPage: 36 }).subscribe((r) => (result = r));
      http.expectOne(searchApiUrl('ALT_CORE_B_AX_04_U_1')).flush({ reference: 'ALT_CORE_B_AX_04_U_1' });
      http.expectNone((r) => r.url.includes('/api/cards/reference/'));
      expect(result?.member).toHaveLength(1);
    });

    it('keeps querying SearchApi /api/v2/search when a format is set', () => {
      let result: CardCollection | undefined;
      catalog.search({ q: 'ALT_CORE_B_AX_04_C', format: 'frontier', page: 1, itemsPerPage: 36 }).subscribe((r) => (result = r));
      http
        .expectOne((r) => r.url === `${SEARCH_API}/api/v2/search` && r.params.get('format') === 'frontier')
        .flush({ iter: { total: 1 }, cards: [{ reference: 'ALT_CORE_B_AX_04_C' }] });
      http.expectNone((r) => r.url.includes('/api/cards/reference/'));
      expect(result?.member).toHaveLength(1);
    });
  });

  describe('unifiedCache TTL', () => {
    it('replays a cached search page within 60 s and refetches once the entry has expired', () => {
      let now = 1_700_000_000_000;
      vi.spyOn(Date, 'now').mockImplementation(() => now);
      const params = { factions: ['AX'], page: 1, itemsPerPage: 36 };
      const isSearch = (r: { url: string }) => r.url === `${SEARCH_API}/api/v2/search`;

      catalog.search(params).subscribe();
      http.expectOne(isSearch).flush({ iter: { total: 1 }, cards: [{ reference: 'ALT_CORE_B_AX_04_C' }] });

      now += 59_000;
      catalog.search(params).subscribe();
      http.expectNone(isSearch);

      now += 2_000;
      let refreshed: CardCollection | undefined;
      catalog.search(params).subscribe((r) => (refreshed = r));
      http.expectOne(isSearch).flush({ iter: { total: 0 }, cards: [] });
      expect(refreshed?.totalItems).toBe(0);
    });
  });
});
