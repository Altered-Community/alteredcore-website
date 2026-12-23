import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page, Request } from '@playwright/test';
import type { DeckbuilderOptions } from '../../../frontend/src/deckbuilder/options';

interface CardAnswer {
  reference: string;
  cardType: { reference: string };
  rarity: { reference: string };
}

/** Answers of the Uniques search for a few cards, French and English only. */
const CARDS = JSON.parse(readFileSync(join(__dirname, 'cards.json'), 'utf8')) as CardAnswer[];
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const PAGES = 40;
const PER_PAGE = 24;

export const UNIQUE = 'ALT_CORE_B_OR_21_U_1056';
export const DECK_ID = '00000000-0000-4000-8000-000000000000';

const FORMATS = [
  {
    code: 'standard',
    label: 'Standard',
    minCards: 39,
    maxCards: 59,
    allowBanned: false,
    allowSuspended: false,
    limits: { unique: 3, rare: 15, exalted: 3, maxCopiesPerName: 3, maxCopiesPerRarity: null },
    maxFactions: 1,
    sets: { allowed: ['CORE', 'EOLE'], forbidden: [] },
    bannedCards: [],
    suspendedCards: [],
    uniqueAllowlist: null,
    season: null,
    seasons: [],
  },
];

function deck(id: string, name: string, pseudo: string) {
  const lines = [
    { cardReference: 'ALT_CORE_B_OR_03_C', quantity: 1 },
    { cardReference: UNIQUE, quantity: 1 },
    { cardReference: 'ALT_CORE_B_OR_08_C', quantity: 3 },
    { cardReference: 'ALT_CORE_B_OR_16_C', quantity: 3 },
    { cardReference: 'ALT_CORE_B_OR_28_C', quantity: 3 },
  ];
  return {
    id,
    name,
    description: '',
    format: 'standard',
    isPublic: true,
    isDraft: false,
    user: [],
    createdAt: '2026-05-19T15:11:51+00:00',
    updatedAt: '2026-05-19T15:11:51+00:00',
    stats: { totalCards: 10, hero: { reference: 'ALT_CORE_B_OR_03_C', name: 'Gulrang & Tocsin', imagePath: null }, byRarity: { C: 9, R: 0, U: 1, E: 0 } },
    formatErrors: null,
    legal: true,
    errors: [],
    altArtOverrides: null,
    source: 'user',
    tournaments: [],
    owner: { pseudo },
    canonicalCards: lines,
    cards: lines,
  };
}

export interface Services {
  /** Calls to the services, except the images. */
  calls: { method: string; url: URL; authorization: string | null }[];
  /** Pages of the public list asked so far. */
  publicPages(): number[];
  /** Tokens the decks API accepts. */
  accepted: Set<string>;
  /** Requests that are neither for the page, nor for the services. */
  strays: string[];
}

/** The services of `SERVICES`, answered from here. */
export async function mockServices(page: Page): Promise<Services> {
  const services: Services = {
    calls: [],
    accepted: new Set(),
    strays: [],
    publicPages: () => services.calls.filter((c) => c.url.pathname === '/api/decks/public').map((c) => Number(c.url.searchParams.get('page'))),
  };
  const search = (request: Request, url: URL) => {
    if (url.pathname.endsWith('/artists')) return { artists: [] };
    if (url.pathname.endsWith('/effects')) return { triggers: [], conditions: [], output: [] };
    if (url.pathname.endsWith('/facets')) return { subTypes: {} };
    const references = new URLSearchParams(request.postData() ?? '').getAll('ref[]');
    const heroes = url.searchParams.get('cardType[]') === 'HERO';
    const cards = CARDS.filter((c) =>
      request.method() === 'POST' ? references.includes(c.reference) : heroes ? c.cardType.reference === 'HERO' : c.reference.includes('_AX_1'),
    );
    return { iter: { total: cards.length, page: 1 }, cards };
  };
  const decks = (url: URL, signedIn: boolean) => {
    const path = url.pathname.replace('/api/', '');
    if (path === 'formats') return FORMATS;
    if (path === 'decks/public/heroes') return [{ reference: 'ALT_CORE_B_OR_03_C', name: 'Gulrang & Tocsin', imagePath: null }];
    if (path === 'decks/public') {
      const n = Number(url.searchParams.get('page'));
      return {
        member: Array.from({ length: PER_PAGE }, (_, i) => {
          const rank = (n - 1) * PER_PAGE + i;
          return deck(DECK_ID.slice(0, -4) + String(rank).padStart(4, '0'), `Public ${rank}`, 'owner');
        }),
        totalItems: PAGES * PER_PAGE,
        currentPage: n,
        lastPage: PAGES,
      };
    }
    if (path === 'decks') return signedIn ? [deck('11111111-1111-4111-8111-111111111111', 'Mine', 'player')] : null;
    if (path.startsWith('decks/')) return deck(path.split('/')[1], 'Public 0', 'owner');
    return null;
  };

  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname === 'localhost') return route.continue();
    const headers = { 'Access-Control-Allow-Origin': '*' };
    if (url.hostname === 'cdn.test') return route.fulfill({ headers, contentType: 'image/png', body: PIXEL });
    if (!url.hostname.endsWith('.test')) {
      services.strays.push(url.href);
      return route.abort();
    }
    const authorization = await request.headerValue('authorization');
    services.calls.push({ method: request.method(), url, authorization });
    const token = authorization?.replace('Bearer ', '') ?? null;
    if (url.hostname === 'decks.test' && token && !services.accepted.has(token)) {
      return route.fulfill({ status: 401, headers, json: { detail: 'expired' } });
    }
    const json = url.hostname === 'uniques.test' ? search(request, url) : url.hostname === 'decks.test' ? decks(url, !!token) : null;
    return route.fulfill(json ? { headers, json } : { status: 404, headers, json: {} });
  });
  return services;
}

const SERVICES = { decks: 'https://decks.test', cards: 'https://cards.test', uniques: 'https://uniques.test/', cdn: 'https://cdn.test' };

/** What a test changes in the page's options: data only, the functions are in the page (`window.account`…). */
export type PageOptions = Omit<Partial<DeckbuilderOptions>, 'account' | 'services' | 'deckUrl' | 'localArt' | 'onGuestCopy'> & {
  user?: string;
};

/** Opens `path` and starts the deck builder there. */
export async function open(page: Page, path: string, options: PageOptions = {}): Promise<void> {
  await page.goto(path);
  await page.waitForFunction(() => 'mount' in window);
  await mount(page, options);
}

export async function mount(page: Page, { user, ...options }: PageOptions = {}): Promise<void> {
  await page.evaluate(
    ([given, services, username]) =>
      window.mount({ services, siteUrl: 'https://site.test/', appName: 'Host', ...given }, username ?? null),
    [options, SERVICES, user] as const,
  );
}

declare global {
  interface Window {
    /** `page.html`. */
    mount(options: Omit<DeckbuilderOptions, 'account'>, username: string | null): Promise<void>;
    deckbuilder: import('../../../frontend/src/deckbuilder/options').Deckbuilder;
    /** Answers of the page's account, and what the deck builder asked it. */
    account: { token: string | null; renewed: string | null; log: string[] };
    /** Images « kept on the device », and those the deck builder gave to keep. */
    art: { device: Record<string, string>; asked: string[]; kept: string[] };
    copies: { id: string; sourceId: string }[];
  }
}
