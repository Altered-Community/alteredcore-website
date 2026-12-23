import type { Page } from '../../../tests/e2e/fixtures';

/**
 * Valid 1x1 transparent PNG returned for CDN artwork requests so `<ac-card-art>` and
 * `<ac-unique-card>` (including `html-to-image` canvas PNG export) stay deterministic and
 * CORS-clean without touching external servers.
 */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

export const CORS_HEADERS = { 'Access-Control-Allow-Origin': '*' };

export interface MockLocalized {
  fr_FR: string;
  en_US: string;
  fr?: string;
  en?: string;
}

export interface MockCardRecord {
  kind: 'unique' | 'nonunique';
  reference: string;
  name: MockLocalized;
  faction: { code: string; name: string };
  rarity: { reference: string; name: string };
  cardType: { reference: string; name: MockLocalized };
  cardSubTypes?: { reference: string; name: MockLocalized }[];
  set: { reference: string; name: string; code?: string };
  mainCost: number | null;
  recallCost: number | null;
  forestPower?: number | null;
  mountainPower?: number | null;
  oceanPower?: number | null;
  permanent?: number | null;
  reserve?: number | null;
  mainEffect?: MockLocalized | null;
  echoEffect?: MockLocalized | null;
  collectorNumber?: string;
  collectorNumberFormatedId?: string;
  transfuge?: boolean;
  isErrated?: boolean;
  artist?: string;
  artists?: { name: string }[];
  legalFormats?: string[];
}

export const MOCK_CARDS = {
  commonChar: {
    kind: 'nonunique',
    reference: 'ALT_CORE_B_AX_04_C',
    name: { fr_FR: 'Élémentaire de Kélon', en_US: 'Kelon Elemental', fr: 'Élémentaire de Kélon', en: 'Kelon Elemental' },
    faction: { code: 'AX', name: 'Axiom' },
    rarity: { reference: 'COMMON', name: 'Common' },
    cardType: { reference: 'CHARACTER', name: { fr_FR: 'Personnage', en_US: 'Character', fr: 'Personnage', en: 'Character' } },
    set: { reference: 'CORE', name: 'Beyond the Gates' },
    mainCost: 2,
    recallCost: 2,
    forestPower: 2,
    mountainPower: 2,
    oceanPower: 2,
    mainEffect: { fr_FR: '{J} Piochez une carte.', en_US: '{J} Draw a card.', fr: '{J} Piochez une carte.', en: '{J} Draw a card.' },
    echoEffect: { fr_FR: '{D} Gagnez 1 boost.', en_US: '{D} Gain 1 boost.', fr: '{D} Gagnez 1 boost.', en: '{D} Gain 1 boost.' },
    collectorNumber: 'BTG-004-C',
    collectorNumberFormatedId: 'BTG-004-C',
    artist: 'Tarah',
    artists: [{ name: 'Tarah' }],
    legalFormats: ['standard', 'frontier'],
  },
  rareOofChar: {
    kind: 'nonunique',
    reference: 'ALT_CORE_B_AX_04_R2',
    name: { fr_FR: 'Élémentaire de Kélon', en_US: 'Kelon Elemental', fr: 'Élémentaire de Kélon', en: 'Kelon Elemental' },
    faction: { code: 'BR', name: 'Bravos' },
    rarity: { reference: 'RARE', name: 'Rare' },
    cardType: { reference: 'CHARACTER', name: { fr_FR: 'Personnage', en_US: 'Character', fr: 'Personnage', en: 'Character' } },
    set: { reference: 'CORE', name: 'Beyond the Gates' },
    mainCost: 3,
    recallCost: 2,
    forestPower: 3,
    mountainPower: 2,
    oceanPower: 2,
    transfuge: true,
    isErrated: true,
    mainEffect: { fr_FR: '{J} Piochez une carte.', en_US: '{J} Draw a card.', fr: '{J} Piochez une carte.', en: '{J} Draw a card.' },
    collectorNumber: 'BTG-004-F',
    collectorNumberFormatedId: 'BTG-004-F',
    legalFormats: ['standard', 'frontier'],
  },
  exaltedChar: {
    kind: 'nonunique',
    reference: 'ALT_DUSTER_B_LY_98_E',
    name: { fr_FR: 'Étoile Exaltée', en_US: 'Exalted Star', fr: 'Étoile Exaltée', en: 'Exalted Star' },
    faction: { code: 'LY', name: 'Lyra' },
    rarity: { reference: 'EXALTED', name: 'Exalted' },
    cardType: { reference: 'CHARACTER', name: { fr_FR: 'Personnage', en_US: 'Character', fr: 'Personnage', en: 'Character' } },
    set: { reference: 'DUSTER', name: 'Seeds of Unity' },
    mainCost: 4,
    recallCost: 3,
    forestPower: 4,
    mountainPower: 4,
    oceanPower: 4,
    mainEffect: { fr_FR: '{J} Effet exalté.', en_US: '{J} Exalted effect.', fr: '{J} Effet exalté.', en: '{J} Exalted effect.' },
    collectorNumber: 'SOU-098-E',
    collectorNumberFormatedId: 'SOU-098-E',
    legalFormats: ['standard', 'frontier'],
  },
  uniqueChar: {
    kind: 'unique',
    reference: 'ALT_CORE_B_AX_04_U_42',
    name: { fr_FR: 'Élémentaire de Kélon', en_US: 'Kelon Elemental', fr: 'Élémentaire de Kélon', en: 'Kelon Elemental' },
    faction: { code: 'AX', name: 'Axiom' },
    rarity: { reference: 'UNIQUE', name: 'Unique' },
    cardType: { reference: 'CHARACTER', name: { fr_FR: 'Personnage', en_US: 'Character', fr: 'Personnage', en: 'Character' } },
    set: { reference: 'CORE', name: 'Beyond the Gates' },
    mainCost: 3,
    recallCost: 2,
    forestPower: 3,
    mountainPower: 4,
    oceanPower: 2,
    mainEffect: {
      fr_FR: '{J} Piochez deux cartes uniques.',
      en_US: '{J} Draw two unique cards.',
      fr: '{J} Piochez deux cartes uniques.',
      en: '{J} Draw two unique cards.',
    },
    echoEffect: {
      fr_FR: '{D} Gagnez 1 boost en réserve.',
      en_US: '{D} Gain 1 boost from reserve.',
      fr: '{D} Gagnez 1 boost en réserve.',
      en: '{D} Gain 1 boost from reserve.',
    },
    collectorNumber: 'BTG-004-U-42',
    collectorNumberFormatedId: 'BTG-004-U-42',
    artist: 'Tarah',
    artists: [{ name: 'Tarah' }],
    legalFormats: ['standard', 'frontier'],
  },
  uniqueOofChar: {
    kind: 'unique',
    reference: 'ALT_CORE_B_AX_04_U_77',
    name: { fr_FR: 'Élémentaire Transfuge', en_US: 'Out-of-Faction Elemental', fr: 'Élémentaire Transfuge', en: 'Out-of-Faction Elemental' },
    faction: { code: 'BR', name: 'Bravos' },
    rarity: { reference: 'UNIQUE', name: 'Unique' },
    cardType: { reference: 'CHARACTER', name: { fr_FR: 'Personnage', en_US: 'Character', fr: 'Personnage', en: 'Character' } },
    set: { reference: 'COREKS', name: 'Beyond the Gates (KS)' },
    mainCost: 2,
    recallCost: 4,
    forestPower: 2,
    mountainPower: 3,
    oceanPower: 1,
    transfuge: true,
    mainEffect: { fr_FR: '{H} Effet hors-faction.', en_US: '{H} Out-of-faction effect.', fr: '{H} Effet hors-faction.', en: '{H} Out-of-faction effect.' },
    collectorNumber: 'BTG-004-U-77',
    collectorNumberFormatedId: 'BTG-004-U-77',
    legalFormats: ['standard', 'frontier'],
  },
  spellCard: {
    kind: 'nonunique',
    reference: 'ALT_CORE_B_AX_20_C',
    name: { fr_FR: 'Boule de feu', en_US: 'Fireball', fr: 'Boule de feu', en: 'Fireball' },
    faction: { code: 'AX', name: 'Axiom' },
    rarity: { reference: 'COMMON', name: 'Common' },
    cardType: { reference: 'SPELL', name: { fr_FR: 'Sort', en_US: 'Spell', fr: 'Sort', en: 'Spell' } },
    set: { reference: 'CORE', name: 'Beyond the Gates' },
    mainCost: 2,
    recallCost: 3,
    mainEffect: { fr_FR: 'Coût {2} : Piochez.', en_US: 'Cost {2}: Draw.', fr: 'Coût {2} : Piochez.', en: 'Cost {2}: Draw.' },
    collectorNumber: 'BTG-020-C',
    collectorNumberFormatedId: 'BTG-020-C',
    legalFormats: ['standard', 'frontier'],
  },
  heroGretel: {
    kind: 'nonunique',
    reference: 'ALT_EOLE_B_BR_105_C',
    name: { fr_FR: 'Gretel & Rust', en_US: 'Gretel & Rust', fr: 'Gretel & Rust', en: 'Gretel & Rust' },
    faction: { code: 'BR', name: 'Bravos' },
    rarity: { reference: 'COMMON', name: 'Common' },
    cardType: { reference: 'HERO', name: { fr_FR: 'Héros', en_US: 'Hero', fr: 'Héros', en: 'Hero' } },
    set: { reference: 'EOLE', name: 'Les Racines de la Corruption' },
    mainCost: null,
    recallCost: null,
    reserve: 2,
    permanent: 3,
    mainEffect: { fr_FR: '{H} Pouvoir de Gretel.', en_US: '{H} Gretel power.', fr: '{H} Pouvoir de Gretel.', en: '{H} Gretel power.' },
    collectorNumber: 'EOLE-105-H',
    collectorNumberFormatedId: 'EOLE-105-H',
    legalFormats: ['standard', 'frontier'],
  },
  heroAxiomFallback: {
    kind: 'nonunique',
    reference: 'ALT_EOLE_B_AX_130_C',
    name: { fr_FR: 'Héros Repères Axiom', en_US: 'Axiom Landmarks Hero', fr: 'Héros Repères Axiom', en: 'Axiom Landmarks Hero' },
    faction: { code: 'AX', name: 'Axiom' },
    rarity: { reference: 'COMMON', name: 'Common' },
    cardType: { reference: 'HERO', name: { fr_FR: 'Héros', en_US: 'Hero', fr: 'Héros', en: 'Hero' } },
    set: { reference: 'EOLE', name: 'Les Racines de la Corruption' },
    mainCost: null,
    recallCost: null,
    collectorNumber: 'EOLE-130-H',
    collectorNumberFormatedId: 'EOLE-130-H',
    legalFormats: ['standard', 'frontier'],
  },
  vanillaToken: {
    kind: 'nonunique',
    reference: 'ALT_CORE_B_OR_31_C',
    name: { fr_FR: 'Recrue Ordis', en_US: 'Ordis Recruit', fr: 'Recrue Ordis', en: 'Ordis Recruit' },
    faction: { code: 'OR', name: 'Ordis' },
    rarity: { reference: 'COMMON', name: 'Common' },
    cardType: { reference: 'TOKEN', name: { fr_FR: 'Jeton', en_US: 'Token', fr: 'Jeton', en: 'Token' } },
    set: { reference: 'CORE', name: 'Beyond the Gates' },
    mainCost: null,
    recallCost: null,
    forestPower: 1,
    mountainPower: 1,
    oceanPower: 1,
    collectorNumber: 'BTG-031-T',
    collectorNumberFormatedId: 'BTG-031-T',
    legalFormats: [],
  },
  signatureToken: {
    kind: 'nonunique',
    reference: 'ALT_FUGUE_B_AX_148_C',
    name: { fr_FR: 'Jeton Signature Axiom', en_US: 'Axiom Signature Token', fr: 'Jeton Signature Axiom', en: 'Axiom Signature Token' },
    faction: { code: 'AX', name: 'Axiom' },
    rarity: { reference: 'COMMON', name: 'Common' },
    cardType: { reference: 'TOKEN', name: { fr_FR: 'Jeton', en_US: 'Token', fr: 'Jeton', en: 'Token' } },
    set: { reference: 'FUGUE', name: 'Fugue' },
    mainCost: null,
    recallCost: 2,
    forestPower: 2,
    mountainPower: 2,
    oceanPower: 2,
    mainEffect: {
      fr_FR: '{J} Effet de jeton Signature.',
      en_US: '{J} Signature token effect.',
      fr: '{J} Effet de jeton Signature.',
      en: '{J} Signature token effect.',
    },
    collectorNumber: 'FUGUE-148-T',
    collectorNumberFormatedId: 'FUGUE-148-T',
    legalFormats: [],
  },
  foilerCard: {
    kind: 'nonunique',
    reference: 'ALT_CORE_B_AX_FOILER_C',
    name: { fr_FR: 'Foiler', en_US: 'Foiler', fr: 'Foiler', en: 'Foiler' },
    faction: { code: 'AX', name: 'Axiom' },
    rarity: { reference: 'COMMON', name: 'Common' },
    cardType: { reference: 'FOILER', name: { fr_FR: 'Foiler', en_US: 'Foiler', fr: 'Foiler', en: 'Foiler' } },
    set: { reference: 'CORE', name: 'Beyond the Gates' },
    mainCost: 0,
    recallCost: 0,
    legalFormats: [],
  },
} satisfies Record<string, MockCardRecord>;

export const ALL_MOCK_CARDS: readonly MockCardRecord[] = Object.values(MOCK_CARDS);

/** Default cards returned on the unified browse catalog (mixed C, R/OOF, E, U, SPELL, HERO, TOKEN). */
const BROWSE_CATALOG: readonly MockCardRecord[] = [
  MOCK_CARDS.commonChar,
  MOCK_CARDS.rareOofChar,
  MOCK_CARDS.exaltedChar,
  MOCK_CARDS.spellCard,
  MOCK_CARDS.uniqueChar,
  MOCK_CARDS.uniqueOofChar,
  MOCK_CARDS.heroGretel,
  MOCK_CARDS.vanillaToken,
  MOCK_CARDS.signatureToken,
];

const MOCK_FORMATS = [
  {
    code: 'standard',
    label: 'Standard',
    minCards: 39,
    maxCards: 59,
    allowBanned: false,
    allowSuspended: false,
    limits: { unique: 3, rare: 15, exalted: 3, maxCopiesPerName: 3, maxCopiesPerRarity: null },
    sets: { allowed: ['CORE', 'COREKS', 'EOLE', 'DUSTER', 'FUGUE'], forbidden: [] },
    bannedCards: [],
    suspendedCards: [],
  },
  {
    code: 'frontier',
    label: 'Frontier',
    minCards: 39,
    maxCards: 59,
    allowBanned: false,
    allowSuspended: false,
    limits: { unique: 3, rare: 15, exalted: 3, maxCopiesPerName: 3, maxCopiesPerRarity: null },
    sets: { allowed: ['CORE', 'COREKS', 'EOLE', 'DUSTER'], forbidden: ['FUGUE'] },
    bannedCards: [],
    suspendedCards: [],
  },
];

export interface CardsMockRecorder {
  v2Searches: URLSearchParams[];
  v2CardLookups: string[];
  cardApiLookups: string[];
  accountSearches: { endpoint: string; params: URLSearchParams }[];
}

export interface CardsMockOptions {
  /** Patches `#ac-bootstrap` so account tabs (`collection`, `owned`, `favorites`) are enabled without live Keycloak. */
  signedIn?: boolean;
}

function listParams(sp: URLSearchParams, key: string): string[] {
  return [...sp.getAll(`${key}[]`), ...sp.getAll(key)]
    .flatMap((v) => v.split(','))
    .map((v) => v.trim().toUpperCase())
    .filter(Boolean);
}

function matchesCostRelation(card: MockCardRecord, relation: string | null): boolean {
  if (!relation) return true;
  if (card.mainCost == null || card.recallCost == null) return false;
  switch (relation) {
    case 'equal':
    case 'eq':
      return card.mainCost === card.recallCost;
    case 'mainHigher':
    case 'main_gt':
      return card.mainCost > card.recallCost;
    case 'recallHigher':
    case 'recall_gt':
      return card.recallCost > card.mainCost;
    default:
      return true;
  }
}

function filterV2Catalog(sp: URLSearchParams): MockCardRecord[] {
  const rarities = listParams(sp, 'rarity');
  const types = listParams(sp, 'cardType');
  const sets = listParams(sp, 'set');
  const factions = listParams(sp, 'faction');
  const q = (sp.get('q') ?? '').trim().toLowerCase();
  const costRel = sp.get('costRelation');
  const isErrated = sp.get('isErrated') === 'true';

  return BROWSE_CATALOG.filter((card) => {
    if (rarities.length && !rarities.includes(card.rarity.reference.toUpperCase())) return false;
    if (types.length && !types.includes(card.cardType.reference.toUpperCase())) return false;
    if (sets.length && !sets.includes(card.set.reference.toUpperCase())) return false;
    if (factions.length && !factions.includes(card.faction.code.toUpperCase())) return false;
    if (q) {
      const hay = `${card.name.fr_FR} ${card.name.en_US} ${card.reference}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (!matchesCostRelation(card, costRel)) return false;
    if (isErrated && !card.isErrated) return false;
    return true;
  });
}

function byRef(ref: string): MockCardRecord | undefined {
  const norm = ref.trim().toUpperCase();
  return ALL_MOCK_CARDS.find((c) => c.reference.toUpperCase() === norm);
}

function patchBootstrapHtml(html: string, signedIn: boolean): string {
  const re = /(<script[^>]*id=["']ac-bootstrap["'][^>]*>)([\s\S]*?)(<\/script>)/i;
  const match = re.exec(html);
  if (!match) return html;
  try {
    const boot = JSON.parse(match[2]) as Record<string, unknown>;
    const services = { ...((boot['services'] as Record<string, unknown> | undefined) ?? {}) };
    services['cards'] = 'https://cards.alteredcore.org';
    services['cardApi'] = 'https://cards.alteredcore.org';
    services['uniques'] = 'https://search.altered.re';
    services['cdn'] = 'https://cdn.alteredcore.org';
    services['decks'] = '/api/v1/services/decks';
    if (signedIn) {
      services['collection'] = '/api/v1/services/collection';
      services['ownership'] = '/api/v1/services/ownership';
    }
    const flags = { ...((boot['flags'] as Record<string, unknown> | undefined) ?? {}) };
    if (signedIn) {
      flags['collectionMode'] = true;
      flags['ownershipActive'] = true;
    }
    boot['services'] = services;
    boot['flags'] = flags;
    if (signedIn) {
      boot['user'] = { id: 1, username: 'alice', pseudo: 'Alice', isAdmin: false };
    }
    return html.replace(re, `$1${JSON.stringify(boot)}$3`);
  } catch {
    return html;
  }
}

/**
 * Installs deterministic route mocks for `/pages/cards` and `/pages/card` so tests never touch
 * external card/search/CDN services and record exact outgoing API query parameters.
 */
export async function setupCardsMocks(page: Page, options: CardsMockOptions = {}): Promise<CardsMockRecorder> {
  const recorder: CardsMockRecorder = {
    v2Searches: [],
    v2CardLookups: [],
    cardApiLookups: [],
    accountSearches: [],
  };

  // Prevent the PWA service worker (/sw.js or legacy /sw.php) from registering and intercepting subsequent
  // `page.goto()` document fetches outside Playwright's `page.route()` (which would bypass `#ac-bootstrap` patching).
  // Service worker script fetches happen at BrowserContext scope, so this must be installed on `page.context()`.
  await page.context().route(/\/sw\.(?:js|php)(?:$|\?)/, (route) => route.abort());

  // Patch #ac-bootstrap on initial shell documents so services/formats (and optional signed-in tabs) are deterministic.
  await page.route(/\/pages\/(cards|card)(\?|$)/, async (route) => {
    if (route.request().resourceType() !== 'document') {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const html = await response.text();
    await route.fulfill({
      response,
      body: patchBootstrapHtml(html, !!options.signedIn),
    });
  });

  // Deterministic 1x1 PNG for external CDN art + CORS header so html-to-image canvas export succeeds.
  await page.route('https://cdn.alteredcore.org/**', (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', headers: CORS_HEADERS, body: TINY_PNG }),
  );

  // Unified search API (`/api/v2/search`, `/api/v2/card/{ref}`, facets, effects, artists).
  await page.route('**/api/v2/search/facets**', (route) =>
    route.fulfill({ status: 200, headers: CORS_HEADERS, json: { facets: {} } }),
  );
  await page.route('**/api/v2/effects**', (route) =>
    route.fulfill({ status: 200, headers: CORS_HEADERS, json: { triggers: [], conditions: [], output: [] } }),
  );
  await page.route('**/api/v2/artists**', (route) =>
    route.fulfill({ status: 200, headers: CORS_HEADERS, json: { artists: ['Tarah'] } }),
  );
  await page.route(/\/api\/v2\/search(\?|$)/, (route) => {
    const req = route.request();
    if (req.method() === 'POST') {
      const body = (req.postDataJSON() as { refs?: string[] } | null) ?? {};
      const cards = (body.refs ?? []).map(byRef).filter((c): c is MockCardRecord => !!c);
      return route.fulfill({ status: 200, headers: CORS_HEADERS, json: { cards } });
    }
    const sp = new URL(req.url()).searchParams;
    recorder.v2Searches.push(sp);
    const cards = filterV2Catalog(sp);
    const pageNum = Math.max(1, Number(sp.get('page') ?? 1));
    const pageCards = pageNum === 1 ? cards : [];
    return route.fulfill({
      status: 200,
      headers: CORS_HEADERS,
      json: { iter: { total: cards.length, page: pageNum, cursor: null }, cards: pageCards },
    });
  });
  await page.route('**/api/v2/card/**', (route) => {
    const pathname = new URL(route.request().url()).pathname;
    const ref = decodeURIComponent(pathname.split('/').pop() ?? '').toUpperCase();
    recorder.v2CardLookups.push(ref);
    const card = byRef(ref);
    if (!card) return route.fulfill({ status: 404, headers: CORS_HEADERS, json: { error: 'Not found' } });
    return route.fulfill({ status: 200, headers: CORS_HEADERS, json: card });
  });

  // CardApi reference & card groups endpoints used by CardDetailPage.
  await page.route('**/api/cards/reference/**', (route) => {
    const pathname = new URL(route.request().url()).pathname;
    const ref = decodeURIComponent(pathname.split('/').pop() ?? '').toUpperCase();
    recorder.cardApiLookups.push(ref);
    const card = byRef(ref);
    if (!card) return route.fulfill({ status: 404, headers: CORS_HEADERS, json: { error: 'Not found' } });
    return route.fulfill({ status: 200, headers: CORS_HEADERS, json: card });
  });
  await page.route('**/api/card_groups**', (route) =>
    route.fulfill({
      status: 200,
      headers: CORS_HEADERS,
      json: {
        member: [
          {
            cardRulings: [
              {
                id: 'rule-1',
                question: { fr: 'Question de test ?', en: 'Sample question?' },
                answer: { fr: 'Réponse officielle.', en: 'Official answer.' },
                rulingDate: '2026-01-15',
              },
            ],
            loreEntries: [],
            cards: [
              {
                reference: MOCK_CARDS.commonChar.reference,
                cardSet: { reference: 'CORE', name: 'Beyond the Gates' },
                rarity: { reference: 'COMMON' },
                variation: 'standard',
              },
              {
                reference: MOCK_CARDS.rareOofChar.reference,
                cardSet: { reference: 'CORE', name: 'Beyond the Gates' },
                rarity: { reference: 'RARE' },
                variation: 'standard',
              },
            ],
          },
        ],
      },
    }),
  );

  // Decks formats rules (for legality verdicts on CardDetailPage).
  await page.route('**/api/formats**', (route) =>
    route.fulfill({ status: 200, headers: CORS_HEADERS, json: MOCK_FORMATS }),
  );

  // Account card search endpoints (Decision 3A verification).
  for (const endpoint of ['collection-search', 'ownership-search', 'favorites-search'] as const) {
    await page.route(`**/api/cards/${endpoint}**`, (route) => {
      const sp = new URL(route.request().url()).searchParams;
      recorder.accountSearches.push({ endpoint, params: sp });
      const member =
        endpoint === 'favorites-search'
          ? []
          : [
              { cardReference: MOCK_CARDS.commonChar.reference, name: MOCK_CARDS.commonChar.name.fr_FR, quantity: 2 },
              { cardReference: MOCK_CARDS.uniqueChar.reference, name: MOCK_CARDS.uniqueChar.name.fr_FR, quantity: 1 },
            ];
      return route.fulfill({
        status: 200,
        json: { member, totalItems: member.length, lastPage: 1 },
      });
    });
  }

  // Signed-in collection/ownership/decks background fetches.
  await page.route('**/api/v1/services/collection/**', (route) =>
    route.fulfill({ status: 200, json: { member: [] } }),
  );
  await page.route('**/api/v1/services/ownership/**', (route) =>
    route.fulfill({ status: 200, json: [] }),
  );
  await page.route('**/api/v1/services/decks/api/decks**', (route) =>
    route.fulfill({ status: 200, json: { member: [] } }),
  );

  return recorder;
}
