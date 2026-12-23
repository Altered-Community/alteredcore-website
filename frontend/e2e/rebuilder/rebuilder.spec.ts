import { crc32, deflateRawSync } from 'node:zlib';
import type { Locator } from '@playwright/test';
import { E2E_TEST_PASSWORD, evidence, expect, login, test, type Page } from '../../../tests/e2e/fixtures';
import { emptyCache } from '../../../tests/e2e/loading';
import { createServerDeck, patchServerDeck } from './decks';

/**
 * Re:Builder's decks section (feature `rebuilder`): the shell serves it directly as the Angular Full-SPA
 * on the site's decks pages, at their URLs (/pages/decks, /pages/deck?id=…, /pages/deckbuilder?id=…): decks list
 * (mine / community), deck page and editor, against the local stack: Keycloak session of the site, decks API,
 * production cards API. The unified Angular 22 SPA runs directly in the document (no shadow DOM).
 */

/** Labels in both site languages (the interface follows `#ac-bootstrap` lang). */
const LABELS = {
  fr: {
    newDeck: 'Nouveau deck', deckName: 'Nom du deck', create: 'Créer le deck', search: 'Recherche', viewDeck: 'Aperçu', cancel: 'Annuler',
    deckNav: 'Éditeur de deck', decksNav: 'Decks', myDecks: 'Mes decks', community: 'Communauté', communityDecks: 'Decks de la communauté',
    sortBy: 'Trier par', guest: 'Mode invité', rarity: 'Rareté', subtype: 'Sous-type', advanced: 'Recherche avancée', clearAll: 'Tout effacer',
  },
  en: {
    newDeck: 'New deck', deckName: 'Deck name', create: 'Create deck', search: 'Search', viewDeck: 'Preview', cancel: 'Cancel',
    deckNav: 'Deck editor', decksNav: 'Decks', myDecks: 'My decks', community: 'Community', communityDecks: 'Community decks',
    sortBy: 'Sort by', guest: 'Guest mode', rarity: 'Rarity', subtype: 'Subtype', advanced: 'Advanced search', clearAll: 'Clear all',
  },
};
type Lang = keyof typeof LABELS;
const FR = LABELS.fr;
/** The deck page's « Modifier » (deck bar, from 768 px) or « Modifier le deck » (app bar, phones). */
const EDIT_DECK = /^Modifier( le deck)?$/;

/** Opens the new-deck window, picks the first hero, names the deck and creates it. */
async function createDeck(page: Page, name: string, lang: Lang = 'fr'): Promise<void> {
  const l = LABELS[lang];
  const dialog = page.getByRole('dialog', { name: l.newDeck });
  await expect(dialog).toBeVisible();
  await dialog.locator('ac-hero-tile button').first().click();
  // The hero pre-fills the name (« Deck <hero> »): wait for it, or it lands after the typed name.
  const field = dialog.getByRole('textbox', { name: l.deckName });
  await expect(field).not.toHaveValue('');
  await field.fill(name);
  await dialog.getByRole('button', { name: l.create }).click();
  await expect(dialog).toBeHidden();
}

/** « Recherche / Aperçu » switch (desktop) or bottom navigation (mobile), in `lang`. */
async function expectEditorLabels(page: Page, compact: boolean, lang: Lang): Promise<void> {
  const l = LABELS[lang];
  if (compact) await expect(page.getByRole('navigation', { name: l.deckNav }).getByRole('link', { name: l.search })).toBeVisible();
  else await expect(page.locator('ac-segmented').getByText(l.viewDeck, { exact: true })).toBeVisible();
}

/** Decks list tab: tabs on desktop, bottom navigation on mobile. */
function decksTab(page: Page, compact: boolean, name: string, lang: Lang = 'fr') {
  return compact
    ? page.getByRole('navigation', { name: LABELS[lang].decksNav }).getByRole('link', { name })
    : page.getByRole('tab', { name });
}

/**
 * Adds one copy of two cards of the search results, the first ones not in the deck yet; returns their names.
 * On a slow runner the results may load again under the click (the list of a new deck) and the click is lost: the
 * cards in the deck are counted, and a card is added again only while the count has not grown. Not by name: two
 * versions of a card (common, rare) have the same one.
 */
async function addTwoCards(page: Page): Promise<string[]> {
  const tiles = page.locator('app-search-results ac-card-tile');
  const addButton = (scope: Page | Locator) => scope.getByRole('button', { name: /^Ajouter .* au deck$/ });
  const inDeck = tiles.filter({ has: page.getByRole('group', { name: /Exemplaires de/ }) });
  await expect(tiles.first()).toBeVisible();
  const before = await inDeck.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  for (const target of [before.length + 1, before.length + 2]) {
    await expect(async () => {
      if ((await inDeck.count()) < target) await addButton(tiles.filter({ has: addButton(page) }).first()).click({ timeout: 2_000 });
      await expect(inDeck).toHaveCount(target, { timeout: 3_000 });
    }).toPass({ timeout: 20_000 });
  }
  const after = await inDeck.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  for (const name of before) after.splice(after.indexOf(name), 1);
  return after;
}

/** The PATCH that saves deck `id` holding `copies` cards in all (the hero counts as one). */
function savedWithCards(page: Page, id: string, copies: number) {
  return page.waitForResponse((r) => {
    if (r.request().method() !== 'PATCH' || !r.url().includes(`/api/decks/${id}`) || !r.ok()) return false;
    const lines = (r.request().postDataJSON() as { deckCards?: { quantity: number }[] } | null)?.deckCards ?? [];
    return lines.reduce((n, l) => n + l.quantity, 0) === copies;
  });
}

async function expectDeckCount(page: Page, compact: boolean, count: number): Promise<void> {
  if (compact) {
    await expect(page.getByRole('navigation', { name: FR.deckNav }).getByRole('link', { name: /Deck/ })).toContainText(String(count));
  } else {
    await expect(page.locator('app-deck-bar .meta strong')).toHaveText(new RegExp(`^${count} cartes?$`));
  }
}

const DECKS = '/pages/decks';
const NEW_DECK = '/pages/deckbuilder';
const DECK = (id: string) => `/pages/deck?id=${id}`;
const EDITOR = (id: string) => `/pages/deckbuilder?id=${id}`;
/** The page URL is `path`, optionally followed by more query parameters (`&lang=…`) when `more`. */
/**
 * The id of the account deck the editor opened. Read from the URL rather than from the POST's body: Chrome may have
 * dropped that body (the editor's images fill its buffer) by the time the test asks for it.
 */
async function editorDeckId(page: Page): Promise<string> {
  await expect(page).toHaveURL(/\/pages\/deckbuilder\?id=(?!guest-)[^&]+$/);
  return new URL(page.url()).searchParams.get('id')!;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const at = (path: string, more = false) => new RegExp(`${escape(path)}${more ? '(&|$)' : '$'}`);

test.describe('ReBuilder in the shell · signed in', () => {
  test('creates a deck from the decks list, edits it, finds it in the list and opens its page', { tag: '@mobile' }, async ({ page, compact }, testInfo) => {
    const name = `E2E ${testInfo.project.name} ${Date.now()}`;
    // The browser talks to the site only (relay) for decks, and never sends a bearer token.
    const leaks: string[] = [];
    page.on('request', (req) => {
      if (req.headers()['authorization']) leaks.push(`Authorization on ${req.url()}`);
      if (/\/api\/decks/.test(req.url()) && !req.url().includes('/api/v1/services/decks/')) leaks.push(`direct call ${req.url()}`);
    });
    await login(page, 'alice', `${DECKS}?lang=fr`);
    await expect(page).toHaveURL(/\/pages\/decks(\?|$)/);
    await expect(page.getByRole('list', { name: 'Mes decks' })).toBeVisible();
    await evidence(page, testInfo, '01-my-decks');

    await page.getByRole('button', { name: FR.newDeck }).first().click();
    const created = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/v1/services/decks/api/decks');
    await createDeck(page, name);
    expect((await created).status()).toBe(201);
    const deck = { id: await editorDeckId(page) };

    // The save of the final state (hero + 2 cards): with the 400 ms autosave delay, a slow runner may save each card apart.
    const saved = savedWithCards(page, deck.id, 3);
    const cards = await addTwoCards(page);
    await expectDeckCount(page, compact, 2);
    await saved;
    await evidence(page, testInfo, '02-cards-added');

    // Reload: the deck comes back from the decks API (not from the browser).
    await page.reload();
    await expect(page).toHaveURL(at(EDITOR(deck.id)));
    await expectDeckCount(page, compact, 2);
    if (!compact) {
      await expect(page.locator('app-deck-bar h1')).toHaveText(name);
      for (const card of cards) await expect(page.locator('app-deck-panel')).toContainText(card.replace(/ ×.*$/, ''));
    }

    // Re:Builder's list shows it (account decks through the relay); its card opens the editor on « Aperçu »: the deck
    // board from 768 px, the deck preview on phones.
    await page.goto(DECKS);
    const item = page.getByRole('list', { name: 'Mes decks' }).locator('ac-deck-card').filter({ hasText: name });
    await expect(item).toBeVisible();
    await evidence(page, testInfo, '03-listed');
    await item.getByRole('link').first().click();
    await expect(page).toHaveURL(at(`${EDITOR(deck.id)}&view=apercu`));
    // Phones: the deck page's actions (image, copy, duplicate, delete) are in the app bar's « ⋯ ».
    if (compact) {
      await expect(page.locator('app-deck-preview')).toBeVisible();
      await page.getByRole('button', { name: 'Plus d’actions' }).click();
      await expect(page.getByRole('menuitem', { name: 'Supprimer' })).toBeVisible();
      await page.keyboard.press('Escape');
    }
    else await expect(page.locator('app-deck-board ac-card-pile')).toHaveCount(2);
    await evidence(page, testInfo, '04-editor-board');
    await page.goto(DECK(deck.id));
    await expect(page).toHaveURL(at(DECK(deck.id)));
    await expect(page.locator('app-deck-page')).toContainText(name);
    await evidence(page, testInfo, '04-deck-page');
    // Alice's own deck: she can edit it.
    const deckPage = page.locator('app-deck-page');
    await expect(deckPage.getByRole('button', { name: EDIT_DECK })).toBeVisible();

    // Same decks API: the deck list sees the deck and links to it.
    await page.goto('/pages/decks');
    const siteItem = page.locator('app-decks-page ac-deck-card').filter({ hasText: name });
    await expect(siteItem).toBeVisible();
    await expect(siteItem.locator(`a[href*="${deck.id}"]`).first()).toBeVisible();
    // A former link of the SPA's own route lands on the site's URL.
    await page.goto(`/pages/rebuilder?id=${deck.id}`);
    await expect(page).toHaveURL(at(EDITOR(deck.id)));
    expect(leaks).toEqual([]);
  });

  test('shows the page skeleton while the scripts load, then the deck skeleton while the deck loads, never an empty deck', { tag: '@mobile' }, async ({ page, compact }) => {
    await login(page, 'alice', `${NEW_DECK}?lang=fr`);
    const name = `E2E skeleton ${Date.now()}`;
    await createDeck(page, name);
    const id = await editorDeckId(page);

    // The app's scripts and the deck are held: while booted, the deck view keeps `.ac-skeleton` until deck data arrives.
    let releaseScripts!: () => void;
    const scripts = new Promise<void>((resolve) => (releaseScripts = resolve));
    await page.route(/\/frontend\/dist\/browser\/main-[^/]+\.js/, async (route) => {
      await scripts;
      await route.continue();
    });
    let releaseDeck!: () => void;
    const deckAnswer = new Promise<void>((resolve) => (releaseDeck = resolve));
    await page.route(new RegExp(`/api/v1/services/decks/api/decks/${id}(\\?|$)`), async (route) => {
      if (route.request().method() === 'GET') await deckAnswer;
      await route.continue();
    });
    await emptyCache(page);
    await page.goto(`${EDITOR(id)}&view=apercu&lang=fr`, { waitUntil: 'commit' });
    await expect(page.locator('ac-root')).toBeAttached();

    // The app draws the editor: the deck skeleton stands until the deck API resolves, never empty deck text.
    releaseScripts();
    const deckView = page.locator('app-deck-board, app-deck-preview');
    await expect(deckView.locator('.ac-skeleton').first()).toBeVisible();
    await expect(page.getByText('Deck vide')).toHaveCount(0);
    await expect(page.getByText(/^0 cartes?/)).toHaveCount(0);
    // Phones: the app bar in skeleton in its final layout (hero, name over the Commons and the rarities), not « Chargement du deck… ».
    const bar = page.locator('ac-app-bar');
    if (compact) {
      await expect(bar.locator('.bar-deck--pending .ac-skeleton')).toHaveCount(5);
      await expect(bar).not.toContainText('Chargement');
    }

    releaseDeck();
    await expect(deckView.locator('.ac-skeleton')).toHaveCount(0);
    await expect(page.getByText('Deck vide')).toBeVisible();
    if (compact) {
      await expect(bar.locator('.bar-deck-name')).toHaveText(name);
      await expect(bar.locator('.ac-skeleton')).toHaveCount(0);
    }
  });

  for (const { tab, short, endpoint, shot } of [
    { tab: 'Collection physique', short: 'Collection', endpoint: 'collection-search', shot: '15-collection-search' },
    { tab: 'Propriété numérique', short: 'Numérique', endpoint: 'ownership-search', shot: '15-owned-search' },
  ]) {
    test(`lists « ${tab} » with every rarity (Uniques included), type and set of the default filters`, async ({ page, compact }, testInfo) => {
      await login(page, 'alice', `${NEW_DECK}?lang=fr`);
      await createDeck(page, `E2E ${endpoint} ${Date.now()}`);
      const request = page.waitForRequest((r) => r.url().includes(`/api/cards/${endpoint}`));
      if (compact && !short) {
        // Compact screens: the last sources are in the « Plus » menu of the tabs.
        await page.getByRole('tab', { name: 'Plus' }).click();
        await page.getByRole('menuitemradio', { name: tab }).click();
      } else {
        await page.getByRole('tab', { name: compact && short ? short : tab, exact: true }).click();
      }
      // The Axiom cards of the stack's mock (docker/stack/ownership-mock): commons, rares, a Unique, two sets.
      const tiles = page.locator('app-search-results ac-card-tile');
      await expect(tiles).toHaveCount(5);
      // The rare and the Unique (named « La machine dans la glace » by the cards API).
      await expect(tiles.and(page.locator('[aria-label*="La Machine dans la Glace" i]'))).toHaveCount(2);
      // Every rarity chosen, Unique included: no rarity filter, so the Uniques come too. Lists in their array form (`cardType[]=…`).
      const query = new URL((await request).url()).searchParams;
      expect(query.getAll('rarity[]')).toEqual([]);
      expect(query.getAll('cardType[]').length).toBeGreaterThan(1);
      if (!compact) await expect(page.getByRole('group', { name: 'Rareté' }).getByRole('button', { name: 'Unique', exact: true })).toHaveAttribute('aria-pressed', 'true');
      // The APIs give the Unique's costs only: its stats and effects come from the cards API (ALT_ALIZE_B_AX_32_U_2).
      // `<ac-unique-card>` inside `<ac-card-tile>` is `[decorative]="true"` (`aria-hidden="true"`), so query its DOM listitems directly.
      const unique = tiles.locator('ac-unique-card');
      await expect(unique.locator('.ac-card-effects')).toContainText('Au Crépuscule');
      await expect(unique.locator('.ac-card-biomes [role="listitem"]')).toHaveText(['3', '2', '2']);
      await unique.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await evidence(page, testInfo, shot);
    });
  }

  test('shows each token large with its illustrations, one of them chosen for every deck', async ({ page, compact }, testInfo) => {
    await login(page, 'alice', `${NEW_DECK}?lang=fr`);
    await createDeck(page, `E2E token arts ${Date.now()}`);
    if (compact) await page.getByRole('navigation', { name: FR.deckNav }).getByRole('link', { name: /Deck/ }).click();
    await page.getByRole('button', { name: compact ? 'Illustrations des jetons' : 'Arts des jetons' }).click();
    const dialog = page.getByRole('dialog', { name: 'Illustrations des jetons' });
    const tokens = dialog.getByRole('radiogroup');
    await expect(tokens.first()).toBeVisible();
    // One illustration chosen a token.
    for (const token of await tokens.all()) await expect(token.getByRole('radio', { checked: true })).toHaveCount(1);
    await evidence(page, testInfo, '16-token-arts');
  });

  test('deletes a deck after a confirmation in a design-system dialog, not the browser’s', { tag: '@mobile' }, async ({ page, compact }, testInfo) => {
    const name = `E2E delete ${testInfo.project.name} ${Date.now()}`;
    const browserDialogs: string[] = [];
    page.on('dialog', (d) => {
      browserDialogs.push(d.message());
      void d.dismiss();
    });
    await login(page, 'alice', `${NEW_DECK}?lang=fr`);
    await createDeck(page, name);
    await expect(page).toHaveURL(/\/pages\/deckbuilder\?id=[0-9a-f-]{36}$/);
    const id = new URL(page.url()).searchParams.get('id')!;
    await page.goto(DECK(id));
    const deckPage = page.locator('app-deck-page');
    await expect(deckPage).toContainText(name);

    // Desktop: « Supprimer » in the deck bar; mobile: in the « Plus d’actions » sheet.
    const askDelete = async () => {
      if (compact) {
        await deckPage.getByRole('button', { name: /^Plus d’actions/ }).click();
        await page.getByRole('menuitem', { name: 'Supprimer' }).click();
      } else {
        await deckPage.getByRole('button', { name: 'Supprimer' }).click();
      }
    };
    const confirm = page.getByRole('dialog', { name: 'Supprimer le deck ?' });

    await askDelete();
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText(`« ${name} » sera supprimé.`);
    await evidence(page, testInfo, '04c-delete-confirm');
    await confirm.getByRole('button', { name: 'Annuler' }).click();
    await expect(confirm).toBeHidden();
    await expect(page).toHaveURL(at(DECK(id)));

    await askDelete();
    const deleted = page.waitForResponse((r) => r.request().method() === 'DELETE' && r.url().includes(`/api/decks/${id}`));
    await confirm.getByRole('button', { name: 'Supprimer' }).click();
    expect((await deleted).ok()).toBe(true);
    await expect(page).toHaveURL(/\/pages\/decks(\?|$)/);
    await expect(page.getByRole('list', { name: 'Mes decks' }).locator('ac-deck-card').filter({ hasText: name })).toHaveCount(0);
    expect(browserDialogs).toEqual([]);
  });

  test('touch: every control of the windows is at least --ac-hit-min (44 px) on each side', { tag: '@mobile' }, async ({ page, compact }, testInfo) => {
    test.skip(!compact, 'touch density: mobile project');
    await login(page, 'alice', `${NEW_DECK}?lang=fr`);
    const name = `E2E touch ${testInfo.project.name} ${Date.now()}`;
    await createDeck(page, name);
    await expect(page).toHaveURL(/\/pages\/deckbuilder\?id=[0-9a-f-]{36}$/);
    const id = new URL(page.url()).searchParams.get('id')!;
    const hitMin = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ac-hit-min')));
    expect(hitMin).toBe(44);

    /**
     * Visible controls of the open window whose tap area is smaller than hitMin, as « label: width×height ». The
     * tap area is what `elementFromPoint` finds at the edges of a hitMin box centred on the control, so a control
     * drawn smaller with a wider hit area (chips) passes.
     */
    const tooSmall = (dialog: ReturnType<Page['getByRole']>) =>
      dialog.locator('button, a[href], [role="tab"], [role="menuitem"], [role="option"], input:not([type="hidden"]), select').evaluateAll(
        (els, min) =>
          els
            .filter((el) => el.getBoundingClientRect().width > 0 && getComputedStyle(el).visibility !== 'hidden')
            // Links inside a sentence are exempt (WCAG 2.5.8 « inline »).
            .filter((el) => !(el.tagName === 'A' && getComputedStyle(el).display === 'inline'))
            .filter((el) => {
              el.scrollIntoView({ block: 'center', inline: 'center' });
              const r = el.getBoundingClientRect();
              const root = el.getRootNode() as Document | ShadowRoot;
              const [cx, cy, half] = [r.left + r.width / 2, r.top + r.height / 2, min / 2 - 1];
              const halfX = Math.max(half, r.width / 2 - 1);
              const halfY = Math.max(half, r.height / 2 - 1);
              const points = [[cx - halfX, cy], [cx + halfX, cy], [cx, cy - halfY], [cx, cy + halfY]];
              return points.some(([x, y]) => {
                const hit = root.elementFromPoint(x, y);
                return !hit || (hit !== el && !el.contains(hit));
              });
            })
            .map((el) => {
              const r = el.getBoundingClientRect();
              return `${(el.getAttribute('aria-label') ?? el.textContent ?? el.tagName).trim().slice(0, 40)}: ${Math.round(r.width)}×${Math.round(r.height)}`;
            }),
        hitMin,
      );
    const check = async (name: string, open: () => Promise<void>) => {
      await open();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      expect(await tooSmall(dialog), name).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    };

    await page.goto(DECK(id));
    await expect(page.locator('app-deck-page')).toContainText(name);
    const more = page.locator('app-deck-page').getByRole('button', { name: /^Plus d’actions/ });
    await check('deck actions', () => more.click());
    await check('delete confirmation', async () => {
      await more.click();
      await page.getByRole('menuitem', { name: 'Supprimer' }).click();
      await expect(page.getByRole('dialog', { name: 'Supprimer le deck ?' })).toBeVisible();
    });
    await check('duplicate', async () => {
      await more.click();
      await page.getByRole('menuitem', { name: /Dupliquer/ }).click();
      await expect(page.getByRole('dialog', { name: 'Dupliquer le deck' })).toBeVisible();
    });
    await page.goto(`${DECKS}?lang=fr`);
    await check('deck filters', () => page.getByRole('button', { name: /^Filtres/ }).first().click());
    await check('import', () => page.getByRole('button', { name: 'Importer un deck' }).click());
  });

  test('lists community decks from the public API, through the relay', async ({ page, compact }, testInfo) => {
    await login(page, 'alice', `${DECKS}?lang=fr`);
    // The list goes through the relay. The app may cancel a request and send a new one (query
    // change), so its response body is not read here: the expected page is fetched separately.
    const listed = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/v1/services/decks/api/decks/public' && r.ok());
    await decksTab(page, compact, 'Communauté').click();
    await listed;
    await expect(page).toHaveURL(/\/pages\/decks\?(.*&)?tab=community/);
    // The stack seeds public decks (`seed-decks`); the list shows the legal ones of page 1, the decks
    // imported from tournaments included (`source=all`: the API lists the deckbuilders' decks only by default).
    const res = await page.request.get('/api/v1/services/decks/api/decks/public', {
      params: { page: 1, itemsPerPage: 24, 'order[updatedAt]': 'desc', source: 'all' },
      headers: { Accept: 'application/json' },
    });
    expect(res.status()).toBe(200);
    const legal = ((await res.json()) as { member: { legal: boolean }[] }).member.filter((d) => d.legal).length;
    expect(legal).toBeGreaterThan(0);
    const list = page.getByRole('list', { name: 'Decks de la communauté' });
    await expect(list.locator('ac-deck-card')).toHaveCount(legal);
    await evidence(page, testInfo, '05-community');

    // Someone else's deck (seeded as bob): no « Modifier » nor « Supprimer », « Dupliquer » stays.
    await list.locator('ac-deck-card').first().getByRole('link').first().click();
    await expect(page).toHaveURL(/\/pages\/deck\?id=[0-9a-f-]{36}$/);
    const deckPage = page.locator('app-deck-page');
    await expect(deckPage.locator('ac-card-art').first()).toBeVisible();
    await expect(deckPage.getByRole('button', { name: /Plus d’actions|Dupliquer/ }).first()).toBeVisible();
    await expect(deckPage.getByRole('button', { name: EDIT_DECK })).toHaveCount(0);
    await expect(deckPage.getByRole('button', { name: 'Supprimer' })).toHaveCount(0);
    await evidence(page, testInfo, '05b-community-deck');
  });

  test('hides illegal community decks by default, and shows them with « Non légal » once « Légaux uniquement » is off', async ({ page, compact }, testInfo) => {
    // The seeded decks are legal: the first deck of each page comes back illegal (Frontier Uniques of an old pool).
    let illegalName = '';
    await page.route(/\/api\/v1\/services\/decks\/api\/decks\/public(\?|$)/, async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as { member: { name: string; legal: boolean; legalityDetail?: Record<string, boolean> }[] };
      const first = body.member[0];
      if (first) {
        illegalName = first.name;
        first.legal = false;
        first.legalityDetail = { ...first.legalityDetail, global: false, frontierUniques: false };
      }
      await route.fulfill({ response: res, json: body });
    });
    await login(page, 'alice', `${DECKS}?lang=fr&tab=community`);
    const list = page.getByRole('list', { name: 'Decks de la communauté' });
    await expect(list.locator('ac-deck-card').first()).toBeVisible();
    expect(illegalName).not.toBe('');
    await expect(list.locator('ac-deck-card', { hasText: illegalName })).toHaveCount(0);
    await expect(list.getByRole('button', { name: /^Non légal/ })).toHaveCount(0);

    if (compact) {
      await page.getByRole('button', { name: /^Filtres/ }).first().click();
      const sheet = page.getByRole('dialog', { name: 'Filtres' });
      await evidence(page, testInfo, '05c-community-legal-only');
      await sheet.getByRole('checkbox', { name: 'Légaux uniquement' }).click();
      await sheet.getByRole('button', { name: 'Appliquer' }).click();
      await expect(page.getByRole('button', { name: 'Filtres, 1 actifs' })).toBeVisible();
    } else {
      await evidence(page, testInfo, '05c-community-legal-only');
      await page.getByRole('switch', { name: 'Légaux uniquement' }).click();
    }
    await expect(page).toHaveURL(/[?&]legal=all(&|$)/);
    const illegal = list.locator('ac-deck-card', { hasText: illegalName });
    await expect(illegal).toHaveCount(1);
    await expect(illegal.getByRole('button', { name: /^Non légal/ })).toBeVisible();
    await evidence(page, testInfo, '05d-community-with-illegal');
  });

  test('follows the site theme live and the site language', async ({ page, compact }, testInfo) => {
    await login(page, 'alice', `${NEW_DECK}?lang=en&theme=light`);
    await createDeck(page, `E2E theme ${testInfo.project.name} ${Date.now()}`, 'en');
    await expect(page).toHaveURL(/\/pages\/deckbuilder\?id=[0-9a-f-]{36}$/);
    await expect(page.locator('ac-card-tile').first()).toBeVisible();
    await expectEditorLabels(page, compact, 'en');
    await evidence(page, testInfo, '06-light-en');

    const html = page.locator('html');
    await expect(html).not.toHaveAttribute('data-theme', 'dark');
    const lightBg = await page.locator('body').evaluate((el) => getComputedStyle(el).backgroundColor);
    const editor = page.url();
    // Live switch from the site's account menu.
    await page.locator('.az-account-btn').click();
    await page.locator('.az-account-menu').getByText('Dark', { exact: true }).click();
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await expect.poll(() => page.locator('body').evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(lightBg);
    await expect(page.locator('ac-card-tile').first()).toBeVisible();
    await evidence(page, testInfo, '07-dark-en');

    await page.goto(`${editor}&lang=fr`);
    await expect(page.locator('ac-card-tile').first()).toBeVisible();
    await expectEditorLabels(page, compact, 'fr');
    await page.goto(`${editor}&theme=light`);
    await expect(html).not.toHaveAttribute('data-theme', 'dark');
  });

  test('has one Decks entry in the site menu (Unified Full-SPA)', async ({ page, compact }, testInfo) => {
    test.skip(compact, 'the menu is checked on the desktop header');
    await login(page, 'alice', `${DECKS}?lang=en`);
    await expect(page.getByRole('list', { name: LABELS.en.myDecks })).toBeVisible();
    const dropdown = page.locator('header button.az-dropdown-toggle[title="Decks"]');
    if ((await dropdown.count()) > 0) await dropdown.first().click();
    const entry = page.locator(`header a[href$="${DECKS}"]`).first();
    // One entry for the decks pages, the site's own URL: no « Re:Builder (beta) » entry anymore.
    await expect(page.locator(`header a[href$="${DECKS}"]`)).toHaveCount(1);
    await expect(page.locator('header a[href*="/pages/rebuilder"]')).toHaveCount(0);
    await expect(entry).toHaveClass(/\bactive\b/);
    await expect(entry).toBeVisible();
    await evidence(page, testInfo, '08-menu');
    await entry.click();
    await expect(page.locator('app-decks-page')).toBeVisible();

    // Still reachable into the editor, after a client navigation and after a reload.
    await page.getByRole('button', { name: LABELS.en.newDeck }).first().click();
    await createDeck(page, `E2E menu ${testInfo.project.name} ${Date.now()}`, 'en');
    await expect(page).toHaveURL(/\/pages\/deckbuilder\?id=[0-9a-f-]{36}$/);
    await page.reload();
    await expect(page.locator('app-editor-page')).toBeVisible();
  });
});

test.describe('ReBuilder in the shell · languages', () => {
  // Decks list, community tab, editor search and deck summary, in each site language; the switch
  // goes through the site's ?lang= (a change reloads the page, translations load before the app).
  for (const lang of ['en', 'fr'] as const) {
    test(`shows its interface in the site language (${lang})`, { tag: '@mobile' }, async ({ page, compact }, testInfo) => {
      const l = LABELS[lang];
      const other = LABELS[lang === 'en' ? 'fr' : 'en'];
      await page.goto(`${DECKS}?tab=mine&lang=${lang}`);
      await expect(page.locator('app-decks-page')).toBeVisible();
      // A guest without decks lands on « Communauté »; on « Mes decks » the list is empty (hidden on mobile), the guest notice is shown.
      await expect(page.getByRole('list', { name: l.myDecks })).toBeAttached();
      await expect(page.getByText(l.guest)).toBeVisible();
      if (!compact) await expect(page.getByText(l.sortBy, { exact: true })).toBeVisible();
      await expect(page.getByText(other.guest)).toHaveCount(0);

      await decksTab(page, compact, l.community, lang).click();
      await expect(page.getByRole('list', { name: l.communityDecks }).locator('ac-deck-card').first()).toBeVisible();
      await evidence(page, testInfo, `09-community-${lang}`);

      await page.goto(NEW_DECK);
      await createDeck(page, `E2E ${lang} ${testInfo.project.name} ${Date.now()}`, lang);
      await expect(page.locator('ac-card-tile').first()).toBeVisible();
      await expectEditorLabels(page, compact, lang);
      if (!compact) {
        // The rarity filter has no title row: its group is named in the language.
        await expect(page.getByRole('group', { name: l.rarity, exact: true })).toBeVisible();
        // The side panel shows every filter, no « Recherche avancée » fold (the sheet keeps it).
        await expect(page.getByRole('button', { name: l.advanced })).toHaveCount(0);
        await expect(page.getByText(l.subtype, { exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: l.clearAll })).toBeVisible();
      }
      await expect(page.getByText(other.advanced)).toHaveCount(0);
      await evidence(page, testInfo, `10-editor-${lang}`);
    });
  }
});

test.describe('ReBuilder in the shell · Unified search & effects', () => {
  test('shows large 7-per-row cards when Uniques are included on a very wide window', async ({ page, compact }) => {
    test.skip(compact, 'a desktop width');
    await page.setViewportSize({ width: 2560, height: 1440 });
    await page.goto(`${NEW_DECK}?lang=fr`);
    await createDeck(page, `E2E uniques grid ${Date.now()}`);
    const columns = () => page.locator('ac-virtual-grid.grid').evaluate((g) => getComputedStyle(g).gridTemplateColumns.split(' ').length);
    await expect(page.locator('ac-card-tile').first()).toBeVisible();
    const all = await columns();
    await page.getByRole('group', { name: 'Rareté' }).getByRole('button', { name: 'Unique', exact: true }).click();
    await expect(page.locator('ac-card-tile').first()).toBeVisible();
    expect(all).toBeGreaterThan(7);
    await expect.poll(columns).toBe(7);
  });

  test('ORs the values of a criterion and ANDs the effects, on the unified search API', async ({ page, compact }, testInfo) => {
    test.skip(compact, 'the effect filter is checked on the desktop panel');
    await page.goto(`${NEW_DECK}?lang=fr`);
    await createDeck(page, `E2E uniques ${Date.now()}`);
    await expect(page.locator('ac-card-tile').first()).toBeVisible();
    const searches: URL[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/v2/search')) searches.push(new URL(r.url()));
    });
    await page.getByRole('group', { name: 'Rareté' }).getByRole('button', { name: 'Unique', exact: true }).click();
    await expect(page.locator('ac-card-tile').first()).toBeVisible();

    /** Checks `text` (exact) in the criterion `index` of the open effect window: its list stays open. */
    const pick = async (index: number, text: string) => {
      const dialog = page.getByRole('dialog');
      // Anywhere on the criterion's card opens it, its values too (« Tous les déclencheurs »…), not only its title.
      const card = dialog.locator('.card').nth(index);
      const box = (await card.boundingBox())!;
      await card.click({ position: { x: 24, y: box.height - 12 } });
      await expect(card.locator('.card-head')).toHaveAttribute('aria-pressed', 'true');
      await dialog.locator('ac-check-list input[type=search]').fill(text);
      await dialog.getByRole('checkbox', { name: text, exact: true }).check();
      await expect(dialog.locator('.card').nth(index).locator('ac-or-values .value').filter({ hasText: text })).toBeVisible();
    };
    const editEffect = async (open: () => Promise<void>, picks: [number, string][]) => {
      await open();
      for (const [i, text] of picks) await pick(i, text);
      await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
      await expect(page.getByRole('dialog')).toBeHidden();
    };
    const addEffect = () => page.getByRole('button', { name: 'Ajouter un effet', exact: true }).click();

    await editEffect(addEffect, [[0, 'Joué depuis la Main'], [1, 'Sans condition'], [2, 'Piochez une carte.']]);
    await editEffect(addEffect, [[2, 'Piochez une carte.']]);
    await editEffect(() => page.locator('ac-effect-summary').first().getByRole('button').first().click(), [[0, 'Quand j’entre en jeu']]);

    // One request: both triggers OR-ed in the first effect, the two effects AND-ed, and the second
    // (« Piochez », which covers the first) on two abilities, so one drawing ability does not answer both.
    await expect.poll(() => searches.at(-1)?.searchParams.get('effect[0][t]')).toBe('22,24');
    const last = searches.at(-1)!;
    expect(last.searchParams.get('effect[0][c]')).toBe('191');
    expect(last.searchParams.get('effect[1][o]')).toBe(last.searchParams.get('effect[0][o]'));
    expect(last.searchParams.get('effect[1][matchCount]')).toBe('2');
    expect(last.searchParams.get('effectMode')).toBe('and');
    const total = async (url: URL) => ((await (await page.request.get(url.toString())).json()) as { iter: { total: number } }).iter.total;
    const both = await total(last);
    const handOnly = new URL(last);
    handOnly.searchParams.set('effect[0][t]', '22');
    const sameAbility = new URL(last);
    sameAbility.searchParams.delete('effect[1][matchCount]');
    expect(both).toBeGreaterThan(await total(handOnly));
    expect(both).toBeLessThan(await total(sameAbility));
    // The count shown is the API's for that request.
    await expect(page.locator('.results .total, .results').getByText(new RegExp(`^${both.toLocaleString('fr-FR').replace(/\s/g, '\\s')} cartes?$`))).toBeVisible();
    await evidence(page, testInfo, '11-uniques-effects');

    // « Dupliquer » puts a copy of the effect right after it.
    const summaries = page.locator('ac-effect-summary');
    const firstText = await summaries.nth(0).locator('p').allTextContents();
    await summaries.nth(0).getByRole('button', { name: 'Dupliquer Effet 1' }).click();
    await expect(summaries).toHaveCount(3);
    expect(await summaries.nth(1).locator('p').allTextContents()).toEqual(firstText);
  });

  test('narrows each effect list to the values that still give a card, for the effect being edited', { tag: '@mobile' }, async ({ page, compact }, testInfo) => {
    await page.goto(`${NEW_DECK}?lang=fr`);
    await createDeck(page, `E2E uniques narrowing ${Date.now()}`);
    await expect(page.locator('ac-card-tile').first()).toBeVisible();
    if (compact) await page.getByRole('button', { name: /^Filtres/ }).first().click();
    await page.getByRole('group', { name: 'Rareté' }).getByRole('button', { name: 'Unique', exact: true }).click();
    await expect(page.locator('ac-card-tile').first()).toBeVisible();

    const narrowing = (editing: string) =>
      page.waitForResponse((r) => r.url().includes('/api/v2/effects/filtered') && new URL(r.url()).searchParams.get('editing') === editing);
    const idGds = async (res: Promise<{ json(): Promise<unknown> }>) => ((await (await res).json()) as { idGds: number[] }).idGds;
    const dialog = () => page.getByRole('dialog');
    /** Shows the checkbox list of the criterion `index`: the right column, or a step in compact. */
    const openCriterion = async (index: number) => {
      await dialog().locator(compact ? '.crit .add' : '.card-head').nth(index).click();
      await expect(dialog().locator('ac-check-list')).toBeVisible();
    };
    /** Compact: back from the step to the criteria. */
    const closeCriterion = async () => {
      if (compact) await dialog().getByRole('button', { name: 'Valider' }).click();
    };
    /** Options of the criterion `index` of the open effect window. */
    const listed = async (index: number) => {
      await openCriterion(index);
      const options = dialog().locator('ac-check-list .option');
      await options.first().waitFor();
      const texts = await options.allTextContents();
      await closeCriterion();
      return texts;
    };
    const apply = async () => {
      await page.getByRole('dialog').getByRole('button', { name: 'Appliquer' }).click();
      if (!compact) await expect(page.getByRole('dialog')).toBeHidden();
    };
    const addEffect = () => page.getByRole('button', { name: 'Ajouter un effet', exact: true }).click();

    // Effect 1, nothing else picked: its triggers are those of the hero's faction.
    const first = narrowing('trigger:0');
    await addEffect();
    const factionIds = await idGds(first);
    expect(factionIds.length).toBeGreaterThan(0);
    // The whole list shows until the answer comes, then only the ids it holds.
    await expect.poll(async () => (await listed(0)).length).toBeLessThanOrEqual(factionIds.length);
    const allTriggers = await listed(0);
    await openCriterion(2);
    await dialog().locator('ac-check-list input[type=search]').fill('Piochez deux cartes.');
    await dialog().getByRole('checkbox', { name: 'Piochez deux cartes.', exact: true }).check();
    await closeCriterion();
    await apply();

    // Effect 2: slot 1, effect 1 sent as a constraint, the new block empty.
    const second = narrowing('trigger:1');
    await addEffect();
    const req = new URL((await second).url());
    expect(req.searchParams.get('effect[0][o]')).toBeTruthy();
    expect([...req.searchParams.keys()].filter((k) => k.startsWith('effect[1]'))).toEqual([]);
    const ids = await idGds(second);
    await expect.poll(async () => (await listed(0)).length).toBeLessThanOrEqual(ids.length);
    const narrowed = await listed(0);
    expect(narrowed.length).toBeGreaterThan(0);
    expect(narrowed.length).toBeLessThan(allTriggers.length);
    await openCriterion(0);
    await evidence(page, testInfo, '14-uniques-effect-narrowed');
    await dialog().locator('ac-check-list input[type=checkbox]').first().check();
    await closeCriterion();
    await apply();

    // Effect 1 removed: the one left is slot 0 again, and its own trigger does not narrow its trigger list
    // (the checked trigger stays in the list, checked).
    await page.locator('ac-effect-summary').first().getByRole('button', { name: /^Supprimer/ }).click();
    await expect(page.locator('ac-effect-summary')).toHaveCount(1);
    const again = narrowing('trigger:0');
    await page.locator('ac-effect-summary').first().getByRole('button').first().click();
    const reqAgain = new URL((await again).url());
    expect(reqAgain.searchParams.get('effect[0][t]')).toBeTruthy();
    expect([...reqAgain.searchParams.keys()].filter((k) => k.startsWith('effect[1]'))).toEqual([]);
    await again;
    await expect.poll(async () => (await listed(0)).length).toBe(allTriggers.length);
  });
});

test.describe('ReBuilder in the shell · card filters', () => {
  test('checks several subtypes in a row: the list stays open', { tag: '@mobile' }, async ({ page, compact }, testInfo) => {
    await page.goto(`${NEW_DECK}?lang=fr`);
    await createDeck(page, `E2E sous-types ${Date.now()}`);
    await expect(page.locator('ac-card-tile').first()).toBeVisible();
    if (compact) await page.getByRole('button', { name: /^Filtres/ }).first().click();
    const filters = compact ? page.getByRole('dialog', { name: 'Filtres' }) : page.getByRole('complementary', { name: 'Filtres' });
    if (compact) await filters.getByRole('button', { name: 'Recherche avancée' }).click();
    // The field is named by its placeholder, « Sous-type » (no title row).
    const subtypes = filters.locator('ac-combobox').filter({ has: page.getByRole('combobox', { name: 'Sous-type' }) });
    await subtypes.getByRole('combobox', { name: 'Sous-type' }).click();
    const options = page.getByRole('listbox', { name: 'Sous-type' }).getByRole('option');
    await options.nth(0).click();
    await options.nth(1).click();
    await expect(page.getByRole('listbox', { name: 'Sous-type' }).getByRole('option', { selected: true })).toHaveCount(2);
    await expect(subtypes.locator('.picked')).toHaveCount(2);
    await evidence(page, testInfo, '12-subtypes');
    // The button closes the list; the two subtypes make one filter.
    await subtypes.getByRole('combobox', { name: 'Sous-type' }).click();
    await expect(page.getByRole('listbox', { name: 'Sous-type' })).toBeHidden();
    if (compact) await filters.getByRole('button', { name: 'Rechercher' }).click();
    await expect(page.getByText('2 sous-types').first()).toBeVisible();
  });
});

test.describe('ReBuilder in the shell · card browser', () => {
  test('replaces the site’s card search: the card text under the name, the alt arts alone, set art and faction marks', { tag: '@mobile' }, async ({ page, compact }, testInfo) => {
    const search = (check: (q: URLSearchParams) => boolean) =>
      page.waitForRequest((r) => new URL(r.url()).pathname === '/api/v2/search' && check(new URL(r.url()).searchParams));
    await page.goto('/pages/cards?lang=fr');
    await expect(page).toHaveTitle(/^Cartes/);
    await expect(page.locator('ac-card-tile').first()).toBeVisible();
    if (compact) await page.getByRole('button', { name: /^Filtres/ }).first().click();
    const filters = compact ? page.getByRole('dialog', { name: 'Filtres' }) : page.getByRole('complementary', { name: 'Filtres' });
    // Set art behind the extension tiles, the faction marks in the faction chips.
    await expect(filters.locator('ac-extension-tile button').first()).toHaveCSS('background-image', /assets\/set-bg\/[A-Z]+\.webp/);
    await expect(filters.getByRole('button', { name: 'Axiom' }).locator('img.ac-chip__img')).toHaveAttribute('src', /assets\/faction\/64\/AX\.webp/);

    const byText = search((q) => q.get('effectText') === 'piochez');
    await filters.getByRole('textbox', { name: 'Rechercher dans le texte des cartes' }).fill('piochez');
    if (compact) await filters.getByRole('button', { name: 'Recherche avancée' }).click();
    const onlyAltArts = search((q) => q.get('effectText') === 'piochez' && q.getAll('variation[]').join() === 'alt-art,promo');
    await filters.getByRole('group', { name: 'Illustrations' }).getByRole('button', { name: 'Alt arts' }).click();
    await evidence(page, testInfo, '40-card-browser-filters');
    if (compact) await filters.getByRole('button', { name: 'Rechercher' }).click();
    else await byText;
    await onlyAltArts;
    await expect(page.getByText('Texte : « piochez »').first()).toBeVisible();
    await expect(page.getByText('Alt arts uniquement').first()).toBeVisible();
    await expect(page.locator('ac-card-tile').first()).toBeVisible();
    await evidence(page, testInfo, '41-card-browser-results');
  });

  test('lists only the out-of-faction cards, or every card but them', { tag: '@mobile' }, async ({ page, compact }, testInfo) => {
    await page.goto('/pages/cards?lang=fr&q=kelon');
    const tiles = page.locator('ac-card-tile');
    const r2 = page.locator('ac-card-tile img[src*="_R2"]');
    await expect(tiles.first()).toBeVisible();
    await expect(r2.first()).toBeVisible();
    const pick = async (name: 'Oui' | 'Non') => {
      if (compact) await page.getByRole('button', { name: /^Filtres/ }).first().click();
      const filters = compact ? page.getByRole('dialog', { name: 'Filtres' }) : page.getByRole('complementary', { name: 'Filtres' });
      const group = filters.getByRole('group', { name: 'Out of faction' });
      await group.getByRole('button', { name, exact: true }).click();
      await group.scrollIntoViewIfNeeded();
      await evidence(page, testInfo, `42-out-of-faction-${name.toLowerCase()}-filters`);
      if (compact) await filters.getByRole('button', { name: 'Rechercher' }).click();
    };

    await pick('Oui');
    await expect(page).toHaveURL(/outOfFaction=yes/);
    await expect(page.locator('ac-card-tile img:not([src*="_R2"])[src*="/cards/"]')).toHaveCount(0);
    await expect(r2.first()).toBeVisible();
    await evidence(page, testInfo, '43-out-of-faction-yes');

    await pick('Non');
    await expect(page).toHaveURL(/outOfFaction=no/);
    await expect(r2).toHaveCount(0);
    await expect(tiles.first()).toBeVisible();
    await expect(page.getByText('Sans out of faction').first()).toBeVisible();
    await evidence(page, testInfo, '44-out-of-faction-no');
  });

  test('lists the Uniques of another faction than their reference', { tag: '@mobile' }, async ({ page }, testInfo) => {
    const answer = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === '/api/v2/search' &&
        new URL(r.url()).searchParams.getAll('rarity[]').includes('UNIQUE') &&
        new URL(r.url()).searchParams.get('outOfFaction') === 'true',
    );
    await page.goto('/pages/cards?lang=fr&source=uniques&outOfFaction=yes');
    const { cards } = (await (await answer).json()) as { cards: { reference: string; faction: { code: string } }[] };
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.filter((c) => c.reference.split('_')[3] === c.faction.code)).toEqual([]);
    await expect(page.locator('ac-card-tile').first()).toBeVisible();
    await expect(page.getByText('Out of faction').first()).toBeVisible();
    await evidence(page, testInfo, '45-out-of-faction-uniques');
  });
});

test.describe('ReBuilder in the shell · Starter Deck Contest', () => {
  test('lists the contest winners, then every entry, with the site filters', async ({ page }, testInfo) => {
    await page.goto(`${DECKS}?tab=contest&lang=fr`);
    const list = page.getByRole('list', { name: 'Decks du concours deck de démarrage' });
    await expect(list.locator('ac-deck-card')).toHaveCount(27);
    await expect(list.locator('ac-deck-card').first()).toContainText('Gagnant');
    await evidence(page, testInfo, '12-contest');
    await page.getByText('Toutes les decklists', { exact: true }).click();
    await expect(list.locator('ac-deck-card')).toHaveCount(186);
    await page.getByRole('textbox', { name: 'Rechercher un deck' }).first().fill('Akesha');
    await expect(list.locator('ac-deck-card').first()).toContainText('Akesha');
    await expect(list.locator('ac-deck-card').filter({ hasNotText: 'Akesha' })).toHaveCount(0);
    // The filters stay in the URL, and a shared URL opens the same list.
    await expect(page).toHaveURL(/tab=contest/);
    await expect(page).toHaveURL(/set=all/);
    await expect(page).toHaveURL(/q=Akesha/);
    await page.goto(`${DECKS}?tab=contest&set=all&faction=YZ&lang=fr`);
    await expect(list.locator('ac-deck-card')).toHaveCount(26);
    // A contest deck is a public deck of the decks API, opened like any other.
    await expect(list.locator('ac-deck-card').first().getByRole('link').first()).toHaveAttribute("href", /\/pages\/deck\?id=[0-9a-f-]{36}$/);
  });
});

/** A ZIP with the given entries, deflated: an altered.gg personal-data export in miniature. */
function zipOf(entries: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const nameBuf = Buffer.from(name);
    const raw = Buffer.from(text);
    const data = deflateRawSync(raw);
    const crc = crc32(raw) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

test.describe('ReBuilder in the shell · altered.gg export', () => {
  test('imports the decks of the export into the account, and skips them the second time', async ({ page, compact }, testInfo) => {
    const name = `Equinox ${testInfo.project.name} ${Date.now()}`;
    const rows = ['ALT_CORE_B_AX_04_C', 'ALT_CORE_B_AX_05_C', 'ALT_CORE_B_AX_06_C'].map((ref) => `d1;${name};standard;ALT_CORE_B_AX_01_C;x;${ref};C;3`);
    const zip = zipOf({ 'export/profile.json': '{}', 'export/decks.csv': `﻿id;name;format;hero;card;reference;rarity;quantity\n${rows.join('\n')}\n` });
    await login(page, 'alice', `${DECKS}?lang=fr`);
    for (const expected of ['1 deck importé', '1 déjà existant']) {
      await page.getByRole('button', { name: compact ? 'Importer un deck' : 'Importer', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Importer des decks' });
      await dialog.getByText('Export altered.gg', { exact: true }).click();
      await dialog.locator('input[type=file]').setInputFiles({ name: 'altered-export.zip', mimeType: 'application/zip', buffer: zip });
      await dialog.getByRole('button', { name: 'Importer', exact: true }).click();
      await expect(dialog.getByText(expected, { exact: true })).toBeVisible({ timeout: 30_000 });
      await dialog.getByRole('button', { name: 'Terminer' }).click();
    }
    // One deck in the account, with the hero and the 9 cards of the export.
    const deck = page.getByRole('list', { name: 'Mes decks' }).locator('ac-deck-card').filter({ hasText: name });
    await expect(deck).toHaveCount(1);
    await expect(deck).toContainText('9 cartes');
    await expect(deck).toContainText('Sierra & Oddball');
    await evidence(page, testInfo, '13-equinox-import');
  });
});

test.describe('ReBuilder in the shell · hero portrait', () => {
  test('the hero portrait opens « Choisir un héros » alone; the chosen hero replaces the deck\'s', { tag: '@mobile' }, async ({ page, compact }, testInfo) => {
    await login(page, 'alice', `${DECKS}?lang=fr`);
    await page.getByRole('button', { name: FR.newDeck }).first().click();
    await createDeck(page, `E2E hero ${testInfo.project.name} ${Date.now()}`);
    // From 768 px: the ⇄ chip on the deck bar's portrait (the portrait itself shows the hero's card large).
    // Phones: the portrait in the « Deck » view's summary.
    if (compact) await page.getByRole('navigation', { name: FR.deckNav }).getByRole('link', { name: /Deck/ }).click();
    const change = page.getByRole('button', { name: 'Changer de héros' });
    await expect((compact ? change : page.locator('app-deck-bar .portrait')).locator('img').first()).toBeVisible();
    await change.click();

    const picker = page.getByRole('dialog', { name: 'Choisir un héros' });
    await expect(picker).toBeVisible();
    // The other settings stay behind the settings button: the picker comes alone, without « Réglages du deck ».
    await expect(page.getByRole('dialog', { name: 'Réglages du deck' })).toHaveCount(0);
    const other = picker.locator('ac-hero-tile button[aria-pressed="false"]').first();
    const name = ((await other.locator('.name').textContent()) ?? '').trim();
    await other.click();
    await evidence(page, testInfo, '01-hero-picker-from-portrait');
    await picker.getByRole('button', { name: 'Choisir ce héros' }).click();
    await expect(picker).toBeHidden();
    if (compact) await expect(page.locator('ac-deck-summary')).toContainText(name);
    else {
      // The reduced bar stays across « Recherche » and « Aperçu »: verify the hero portrait updated in both.
      await expect(page.locator('app-deck-bar .portrait')).toHaveAttribute('aria-label', new RegExp(escape(name)));
      await page.locator('ac-segmented').getByText(FR.viewDeck, { exact: true }).click();
      await expect(page.locator('app-deck-bar .portrait')).toHaveAttribute('aria-label', new RegExp(escape(name)));
    }
  });
});

test.describe('ReBuilder in the shell · app bar of the search and « Aperçu » views (phones)', () => {
  test('the hero opens « Choisir un héros », the title « Résumé du deck » with the rarities against the caps', { tag: '@mobile' }, async ({ page, compact }, testInfo) => {
    test.skip(!compact, 'from 768 px the deck bar shows the hero and the rarities');
    await login(page, 'alice', `${DECKS}?lang=fr`);
    await page.getByRole('button', { name: FR.newDeck }).first().click();
    await createDeck(page, `E2E barre ${testInfo.project.name} ${Date.now()}`);
    await addTwoCards(page);

    // The app bar: the hero, then the deck name over the rarities the format caps.
    const bar = page.locator('ac-app-bar');
    await expect(bar.getByRole('group', { name: 'Raretés limitées par le format' })).toContainText('/15');
    await evidence(page, testInfo, '60-app-bar-search');

    // Down the results the bar stays, and the condensed search head sticks below it.
    await page.mouse.wheel(0, 1500);
    await expect(page.locator('.search-head.condensed')).toBeVisible();
    await expect(bar.getByRole('group', { name: 'Raretés limitées par le format' })).toBeInViewport();
    const barBox = await bar.boundingBox();
    const headBox = await page.locator('.search-head').boundingBox();
    expect(headBox!.y).toBeGreaterThanOrEqual(barBox!.y + barBox!.height - 1);
    await evidence(page, testInfo, '62-app-bar-scrolled');
    await page.evaluate(() => window.scrollTo(0, 0));

    await bar.getByRole('button', { name: /^Changer de héros/ }).click();
    const picker = page.getByRole('dialog', { name: 'Choisir un héros' });
    await expect(picker).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();

    // « Résumé du deck »: hero, legality, a bar per capped rarity, counts per type.
    await bar.getByRole('button', { name: /^Résumé du deck/ }).click();
    const overview = page.getByRole('dialog', { name: 'Résumé du deck' });
    await expect(overview).toContainText('Raretés · Standard All Uniques');
    await expect(overview.getByRole('progressbar', { name: /^Rare : \d+ sur 15 maximum$/ })).toBeVisible();
    await expect(overview).toContainText('2 cartes');
    await evidence(page, testInfo, '61-deck-overview');

    // « Changer de héros » closes the summary for the picker (no window over another); the new hero shows in the bar.
    await overview.getByRole('button', { name: 'Changer de héros' }).click();
    await expect(overview).toBeHidden();
    await expect(picker).toBeVisible();
    const other = picker.locator('ac-hero-tile button[aria-pressed="false"]').first();
    const name = ((await other.locator('.name').textContent()) ?? '').trim();
    await other.click();
    await picker.getByRole('button', { name: 'Choisir ce héros' }).click();
    await expect(picker).toBeHidden();
    await expect(bar.getByRole('button', { name: `Changer de héros (${name})` })).toBeVisible();

    // « Ouvrir l’onglet Deck » leads to the deck view.
    await bar.getByRole('button', { name: /^Résumé du deck/ }).click();
    await overview.getByRole('button', { name: 'Ouvrir l’onglet Deck' }).click();
    await expect(page.locator('ac-deck-summary')).toContainText(name);

    // « Aperçu » has the same bar, kept on screen down the deck.
    await page.getByRole('navigation', { name: FR.deckNav }).getByRole('link', { name: /Aperçu/ }).click();
    await expect(bar.getByRole('group', { name: 'Raretés limitées par le format' })).toContainText('/15');
    await expect(bar.getByRole('button', { name: `Changer de héros (${name})` })).toBeVisible();
    await page.mouse.wheel(0, 800);
    await expect(bar.getByRole('group', { name: 'Raretés limitées par le format' })).toBeInViewport();
    await evidence(page, testInfo, '63-app-bar-apercu');

    // Back to « Recherche »: the page renders again, the hero's art comes from the cache at once (no placeholder, no fade).
    await page.getByRole('navigation', { name: FR.deckNav }).getByRole('link', { name: /Recherche/ }).click();
    await expect(bar.locator('.bar-hero ac-card-art')).toHaveClass(/\binstant\b/);
  });
});

test.describe('ReBuilder in the shell · deck page', () => {
  /**
   * The illustrations of every card family, as the ownership service relay gives them, made predictable: the plain print
   * and one alt art owned `owned` times, the defaults `slots` (0: the plain print, 1: the alt art). Returns the two
   * references of Élémentaire de Kélon (ALT_CORE_B_AX_04_C) once known.
   */
  async function routeAltArts(page: Page, owned: number, slots: (0 | 1)[]): Promise<{ base: string; alt: () => string }> {
    let alt = '';
    let kelonKey = '';
    type Resolved = { reference: string; familyId: number; faction: string; rarity: string };
    type OptionsGroup = {
      familyId: number;
      faction: string;
      rarity: string;
      options: { reference: string; ownedQuantity: number | null }[];
      slots: { slotIndex: number; reference: string }[];
    };
    await page.route('**/api/v1/services/ownership/api/alt-arts/resolve-references', async (route) => {
      const body = (await (await route.fetch()).json()) as Resolved[];
      if (Array.isArray(body)) {
        const kelon = body.find((g) => g.reference === 'ALT_CORE_B_AX_04_C');
        if (kelon) kelonKey = `${kelon.familyId}:${kelon.faction}:${kelon.rarity}`;
      }
      await route.fulfill({ json: body });
    });
    await page.route('**/api/v1/services/ownership/api/alt-arts/options', async (route) => {
      const body = (await (await route.fetch()).json()) as OptionsGroup[];
      if (Array.isArray(body)) {
        for (const family of body) {
          family.options = family.options.slice(0, 2).map((o, i) => ({ ...o, ownedQuantity: i === 0 ? null : owned }));
          family.slots = slots.map((n, i) => ({ slotIndex: i + 1, reference: family.options[Math.min(n, family.options.length - 1)].reference }));
          if (kelonKey && `${family.familyId}:${family.faction}:${family.rarity}` === kelonKey) {
            alt = family.options[1]?.reference ?? '';
          }
        }
      }
      await route.fulfill({ json: body });
    });
    return { base: 'ALT_CORE_B_AX_04_C', alt: () => alt };
  }

  /** The next PATCH of deck `id` whose cards satisfy `test` (reference → copies). */
  function savedCards(page: Page, id: string, test: (cards: Map<string, number>) => boolean) {
    return page.waitForRequest((r) => {
      if (r.method() !== 'PATCH' || !r.url().includes(`/api/decks/${id}`)) return false;
      const body = r.postDataJSON() as { deckCards?: Line[]; altArtOverrides?: { cards?: Record<string, Line[]> } | null };
      return !!body.deckCards && test(pinnedPrints(body.deckCards, body.altArtOverrides?.cards ?? {}));
    });
  }

  type Line = { cardReference?: string; reference?: string; quantity: number };

  /**
   * The copies a PATCH saves by print: the canonical cards (`deckCards`) with the prints the deck pins
   * (`altArtOverrides`); the copies it does not pin follow the player's preferences (not saved in the deck).
   */
  function pinnedPrints(cards: Line[], overrides: Record<string, Line[]>): Map<string, number> {
    const out = new Map<string, number>();
    for (const c of cards) {
      const ref = c.cardReference ?? '';
      let left = c.quantity;
      for (const o of overrides[ref] ?? []) {
        const n = Math.min(o.quantity, left);
        if (n > 0) out.set(o.reference ?? '', (out.get(o.reference ?? '') ?? 0) + n);
        left -= n;
      }
      if (left > 0) out.set(ref, (out.get(ref) ?? 0) + left);
    }
    return out;
  }

  /** Deck page tab (desktop tabs) or bottom navigation entry (mobile). */
  async function openView(page: Page, compact: boolean, tab: string, nav: string): Promise<void> {
    if (compact) await page.getByRole('navigation', { name: 'Consultation du deck' }).getByRole('link', { name: nav }).click();
    else await page.getByRole('tab', { name: tab }).click();
  }

  test('opens a deck at the top of its page from far down the list, and back puts the list where it was', { tag: '@mobile' }, async ({ page, compact }, testInfo) => {
    const name = `E2E scroll ${testInfo.project.name} ${Date.now()}`;
    await login(page, 'alice', `${DECKS}?lang=fr`);
    const id = await createServerDeck(page, name);
    await page.goto(DECKS);
    const item = page.getByRole('list', { name: 'Mes decks' }).locator('ac-deck-card').filter({ hasText: name });
    await expect(item).toBeVisible();
    // Room below the page, as with a long list: the window keeps its scroll from one page of the app to the next.
    await page.evaluate(() => (document.body.style.paddingBottom = '200vh'));
    await item.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
    const scrollY = () => page.evaluate(() => window.scrollY);
    await expect.poll(scrollY).toBeGreaterThan(0);
    await item.getByRole('link').first().click();
    await expect(page).toHaveURL(new RegExp(`id=${id}`));
    await expect.poll(scrollY).toBe(0);
    await evidence(page, testInfo, '21-deck-opened-at-top');
    // Phones: the list comes back at its top after « back » (already the case before scrolling to the top of each page).
    if (compact) return;
    await page.goBack();
    await expect(page).toHaveURL(/\/pages\/decks(\?|$)/);
    await expect.poll(scrollY).toBeGreaterThan(0);
    await expect(item).toBeInViewport();
  });

  test('shows the API legality, description and a test hand; shares and duplicates on the account', { tag: '@mobile' }, async ({ page, compact, baseURL }, testInfo) => {
    // navigator.share is recorded: sharing must never use the system share sheet.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async (data: ShareData) => void ((window as unknown as { __shared: ShareData }).__shared = data),
      });
    });
    const name = `E2E page ${testInfo.project.name} ${Date.now()}`;
    await login(page, 'alice', `${DECKS}?lang=fr`);
    const id = await createServerDeck(page, name);
    await page.goto(DECK(id));
    const deckPage = page.locator('app-deck-page');
    await expect(deckPage).toContainText(name);

    // Legality from the decks API, with its details.
    await deckPage.getByRole('button', { name: 'Non légal : voir le détail' }).first().click();
    const legality = page.getByRole('dialog', { name: 'Légalité du deck' });
    await expect(legality).toContainText('Standard');
    // Every rule of the format with its verdict (legalityDetail), then the API's messages, in the UI language.
    await expect(legality.locator('li.failed')).toContainText(['Nombre de cartes']);
    await expect(legality).toContainText('Le deck doit contenir');
    await evidence(page, testInfo, '20-deck-legality');
    await page.keyboard.press('Escape');
    await expect(legality).toBeHidden();

    await openView(page, compact, 'Description', 'Infos');
    await expect(page).toHaveURL(at(`${DECK(id)}&tab=description`));
    await expect(deckPage).toContainText('Première ligne');
    await expect(deckPage).toContainText('Deuxième ligne');
    await evidence(page, testInfo, '21-deck-description');

    await openView(page, compact, 'Main de départ', 'Main');
    await expect(page).toHaveURL(at(`${DECK(id)}&tab=main`));
    const hand = deckPage.getByRole('list', { name: 'Main de départ' });
    await expect(hand.locator('ac-card-tile')).toHaveCount(6);
    await expect(deckPage).toContainText('3 cartes dans le deck');
    await deckPage.getByRole('button', { name: 'Piocher une carte' }).click();
    await expect(hand.locator('ac-card-tile')).toHaveCount(7);
    // Opening-hand stats and calculators, under the hand (as on the site).
    await expect(deckPage.locator('app-hand-stats')).toContainText('Composition moyenne');
    await expect(deckPage.locator('app-hand-stats')).toContainText('Démarrage optimal');
    const calc = deckPage.locator('app-hand-calculators');
    await calc.getByRole('combobox', { name: 'Choisir…', exact: true }).click();
    // The list stays open: several cards are checked in a row.
    await page.getByRole('option').first().click();
    await page.getByRole('option').nth(1).click();
    await expect(page.getByRole('option', { selected: true })).toHaveCount(2);
    await expect(calc.locator('ac-probability-bars').first()).toContainText('%');
    await evidence(page, testInfo, '23-deck-test-hand');
    await page.keyboard.press('Escape');
    // Game mode (the site's playground, desktop only): 3 cards to mana, then a card played from its menu.
    if (!compact) {
      await deckPage.getByRole('button', { name: 'Mode jeu' }).click();
      for (const i of [0, 1, 2]) await deckPage.getByRole('button', { name: /: mettre en mana$/ }).nth(i).click();
      await deckPage.getByRole('button', { name: /Mettre en mana/ }).click();
      await expect(deckPage.getByRole('button', { name: 'Cartes en mana' })).toContainText('3');
      await deckPage.getByRole('button', { name: /: actions$/ }).first().click();
      await page.getByRole('menuitem', { name: 'Jouer sur le plateau' }).click();
      await expect(deckPage.getByRole('region', { name: 'En jeu' }).locator('ac-card-tile')).toHaveCount(1);
      await deckPage.getByRole('button', { name: 'Mode jeu' }).click();
    }

    // Share: the site's deck page link (/pages/deck?id=…), which opens Re:Builder or the site's page depending on the beta.
    // The deck is private: « Rendre public & partager » first, then the link and its QR code (as on the site).
    await deckPage.getByRole('button', { name: 'Partager', exact: true }).first().click();
    const share = page.getByRole('dialog', { name: 'Partager ce deck' });
    await expect(share).toContainText('Ce deck est privé');
    await share.getByRole('button', { name: 'Rendre public & partager' }).click();
    await expect(share.getByRole('textbox', { name: 'Lien' })).toHaveValue(`${baseURL}${DECK(id)}`);
    await expect(share.getByRole('img', { name: 'QR code du lien' })).toBeVisible();
    await evidence(page, testInfo, '24-deck-share');
    await page.keyboard.press('Escape');
    // Now public: the same window straight away (link and QR code), even where the browser has a system share sheet.
    await deckPage.getByRole('button', { name: 'Partager', exact: true }).first().click();
    await expect(share.getByRole('textbox', { name: 'Lien' })).toHaveValue(`${baseURL}${DECK(id)}`);
    await expect(share.getByRole('img', { name: 'QR code du lien' })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __shared?: ShareData }).__shared)).toBeUndefined();
    await page.keyboard.press('Escape');

    // Duplicate: named copy, private deck of the account.
    if (compact) {
      await page.getByRole('button', { name: /Plus d’actions/ }).click();
      await page.getByRole('menuitem', { name: 'Dupliquer' }).click();
    } else {
      await deckPage.getByRole('button', { name: 'Dupliquer', exact: true }).click();
    }
    const dialog = page.getByRole('dialog', { name: 'Dupliquer le deck' });
    const field = dialog.getByRole('textbox', { name: 'Nom du nouveau deck' });
    await expect(field).toHaveValue(`${name} (copie)`);
    await field.fill(`${name} bis`);
    await evidence(page, testInfo, '24-deck-duplicate');
    const created = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/v1/services/decks/api/decks');
    await dialog.getByRole('button', { name: 'Dupliquer', exact: true }).click();
    const res = await created;
    expect(res.status()).toBe(201);
    // The app navigates to the copy right away: its response body may already be gone, so the request is checked
    // (a private copy) and the copy's id is read from the editor's URL.
    expect((res.request().postDataJSON() as { isPublic?: boolean }).isPublic).toBe(false);
    // The copy is the user's: it opens in the editor, on « Aperçu ».
    await expect(page).toHaveURL(/[?&]view=apercu/);
    const copyId = new URL(page.url()).searchParams.get('id');
    expect(copyId).toMatch(/^[0-9a-f-]{36}$/);
    await expect(page).toHaveURL(at(`${EDITOR(copyId!)}&view=apercu`));
    await expect(page.locator('app-editor-page')).toContainText(`${name} bis`);
    await page.goto(DECKS);
    await expect(page.getByRole('list', { name: 'Mes decks' }).locator('ac-deck-card').filter({ hasText: `${name} bis` })).toBeVisible();
  });

  test('keeps a unique\'s illustration once its printed effect arrives after it', async ({ page }, testInfo) => {
    // No support ability and a short effect: the same frame, so the same illustration URL, before and after the effect.
    const unique = 'ALT_ALIZE_B_AX_32_U_2';
    await login(page, 'alice', `${DECKS}?lang=fr`);
    const id = await createServerDeck(page, `E2E unique art ${Date.now()}`, [unique]);
    // A pile of the deck board from 768 px, a tile on phones.
    const tile = page.locator('ac-card-tile, ac-card-pile').filter({ has: page.locator('ac-unique-card') });
    // The cards API answers once the illustration is shown: the deck then replaces the unique's card object.
    await page.route('**/api/cards/batch**', async (route) => {
      await expect(tile.locator('.ac-card-face')).toHaveAttribute('data-art-status', 'loaded');
      await route.continue();
    });
    await page.goto(DECK(id));
    await expect(tile.locator('.ac-card-effects')).not.toBeEmpty();
    await expect(tile.locator('.ac-card-face')).toHaveAttribute('data-art-status', 'loaded');
    await expect(tile.locator('.ac-card-art-img')).not.toHaveClass(/\bis-loading\b/);
    await expect(tile.locator('.ac-card-art-img')).toHaveCSS('opacity', '1');
    await evidence(page, testInfo, '26-unique-art');
  });

  /** The default alt arts saved by the brush (`PUT /api/alt-arts/preferences`), answered without the service. */
  async function routePreferences(page: Page): Promise<string[][]> {
    const saved: string[][] = [];
    await page.route('**/api/alt-arts/preferences', async (route) => {
      saved.push((route.request().postDataJSON() as { slotReferences: string[] }).slotReferences);
      await route.fulfill({ status: 204 });
    });
    return saved;
  }

  test('chooses the illustration of each card of the deck with the brush, « pour ce deck » or « partout »', { tag: '@mobile' }, async ({ page, compact }, testInfo) => {
    const kelon = await routeAltArts(page, 2, [0, 0, 0]);
    const preferences = await routePreferences(page);
    await login(page, 'alice', `${DECKS}?lang=fr`);
    const id = await createServerDeck(page, `E2E brush ${Date.now()}`, ['ALT_CORE_B_AX_04_C'], 2);
    await page.goto(`${EDITOR(id)}&view=apercu`);
    const brush = page.getByRole('button', { name: 'Choisir les illustrations de Élémentaire de Kélon' });
    await brush.click();
    const dialog = page.getByRole('dialog', { name: 'Élémentaire de Kélon' });
    /** Key `card` of illustration `n`: pressed when that card takes the illustration. */
    const key = (n: number, card: string) => dialog.getByRole('group', { name: `Cartes de Illustration ${n}` }).getByRole('button', { name: card });
    // The plain print is chosen for the three cards (the defaults); the deck uses two.
    for (const card of ['1ère carte', '2ème carte', '3ème carte']) {
      await expect(key(1, card)).toHaveAttribute('aria-pressed', 'true');
      await expect(key(2, card)).toHaveAttribute('aria-pressed', 'false');
    }
    await expect(dialog.getByText('Avec 2 exemplaires, le deck prend les illustrations des 1ère et 2ème cartes.')).toBeVisible();
    // « Pour ce deck » (the default): the alt art for the 1st card, saved in the deck's overrides.
    await expect(dialog.getByRole('button', { name: 'Pour ce deck' })).toHaveAttribute('aria-pressed', 'true');
    const saved = savedCards(page, id, (c) => c.get(kelon.alt()) === 1 && c.get(kelon.base) === 1);
    await key(2, '1ère carte').click();
    await saved;
    await expect(key(2, '1ère carte')).toHaveAttribute('aria-pressed', 'true');
    await expect(key(1, '1ère carte')).toHaveAttribute('aria-pressed', 'false');
    // The illustrations keep their order: the plain print stays first.
    await expect(dialog.getByRole('list', { name: 'Illustrations disponibles' }).getByRole('listitem').first()).toContainText('Illustration 1');
    await expect(dialog.locator('.fan img').first()).toHaveAttribute('src', new RegExp(kelon.alt()));
    await evidence(page, testInfo, '30-alt-art-brush');
    // The default alt arts are not touched.
    expect(preferences).toEqual([]);
    // Kept after a reload (the deck's own print).
    await page.reload();
    await brush.first().click();
    await expect(key(2, '1ère carte')).toHaveAttribute('aria-pressed', 'true');
    // « Utiliser mes arts par défaut »: the deck pins nothing for the card anymore.
    const unpinned = savedCards(page, id, (c) => c.get(kelon.base) === 2 && !c.has(kelon.alt()));
    await dialog.getByRole('button', { name: 'Utiliser mes arts par défaut' }).click();
    await unpinned;
    // « Partout »: the player's default alt arts change (ownership service), the deck keeps no choice of its own.
    await dialog.getByRole('button', { name: 'Partout' }).click();
    await key(2, '1ère carte').click();
    await expect.poll(() => preferences.length).toBe(1);
    expect(preferences[0][0]).toBe(kelon.alt());
    await evidence(page, testInfo, '30-alt-art-brush-global');
  });

  test('takes a card brought to 0 off the deck board', async ({ page, compact }) => {
    test.skip(compact, 'the deck board is from 768 px');
    await login(page, 'alice', `${DECKS}?lang=fr`);
    const id = await createServerDeck(page, `E2E board ${Date.now()}`, ['ALT_CORE_B_AX_04_C']);
    await page.goto(`${EDITOR(id)}&view=apercu`);
    const piles = page.locator('app-deck-board ac-card-pile');
    const kelon = piles.filter({ has: page.getByRole('group', { name: 'Exemplaires de Élémentaire de Kélon dans le deck' }) });
    await expect(piles).toHaveCount(4);
    await kelon.hover();
    await kelon.getByRole('button', { name: 'Retirer un exemplaire de Élémentaire de Kélon' }).click();
    await expect(piles).toHaveCount(3);
    await expect(kelon).toHaveCount(0);
  });

  test('puts a card’s illustrations on one pile of the deck board, copy 1 in front, or on a pile each', async ({ page, compact }, testInfo) => {
    test.skip(compact, 'the deck board is from 768 px');
    const kelon = await routeAltArts(page, 1, [0, 0, 0]);
    await routePreferences(page);
    await login(page, 'alice', `${DECKS}?lang=fr`);
    const id = await createServerDeck(page, `E2E stack ${Date.now()}`, ['ALT_CORE_B_AX_04_C'], 3);
    await page.goto(`${EDITOR(id)}&view=apercu`);
    const piles = page.locator('app-deck-board ac-card-pile').filter({ has: page.getByRole('group', { name: 'Exemplaires de Élémentaire de Kélon dans le deck' }) });
    // The alt art for the 1st card (the brush): the deck has two prints of the card.
    await page.getByRole('button', { name: 'Choisir les illustrations de Élémentaire de Kélon' }).click();
    const saved = savedCards(page, id, (c) => c.get(kelon.alt()) === 1 && c.get(kelon.base) === 2);
    await page.getByRole('dialog').getByRole('group', { name: 'Cartes de Illustration 2' }).getByRole('button', { name: '1ère carte' }).click();
    await saved;
    await page.keyboard.press('Escape');
    // One pile of 3, copy 1 in front.
    const stack = page.getByRole('switch', { name: 'Regrouper les illustrations' });
    await expect(stack).toBeChecked();
    await expect(piles).toHaveCount(1);
    await expect(piles.locator('.qty')).toHaveText('×3');
    await expect(piles.locator('.front img')).toHaveAttribute('src', new RegExp(kelon.alt()));
    await evidence(page, testInfo, '32-alt-arts-one-pile');
    // Its stepper adds a copy of the card: back to the deck limit, the pile stays.
    await piles.hover();
    await piles.getByRole('button', { name: 'Retirer un exemplaire de Élémentaire de Kélon' }).click();
    await expect(piles.locator('.qty')).toHaveText('×2');
    await expect(piles.locator('.front img')).toHaveAttribute('src', new RegExp(kelon.alt()));
    // Off: a pile each print.
    await stack.uncheck();
    await expect(piles).toHaveCount(2);
    await stack.check();
    await expect(piles).toHaveCount(1);
  });

  test('adds a card from the search: its copies show the default alt arts, the deck saves the canonical card', { tag: '@mobile' }, async ({ page }, testInfo) => {
    const kelon = await routeAltArts(page, 1, [1, 1, 0]);
    await login(page, 'alice', `${DECKS}?lang=fr`);
    const id = await createServerDeck(page, `E2E alt arts search ${Date.now()}`);
    await page.goto(EDITOR(id));
    const tiles = page.locator('app-search-results ac-card-tile');
    // A reference looks up that card only (typed again if the search was not ready for it).
    await expect(async () => {
      await page.getByRole('textbox', { name: 'Rechercher par nom' }).first().fill(kelon.base);
      await expect(tiles).toHaveCount(1, { timeout: 5000 });
    }).toPass();
    // The card's tile stands for all its prints: the copies are the canonical card (no print pinned), shown with the
    // player's default alt arts.
    let saved = savedCards(page, id, (c) => c.get(kelon.base) === 1 && !c.has(kelon.alt()));
    await tiles.first().getByRole('button', { name: 'Ajouter Élémentaire de Kélon au deck' }).click();
    await saved;
    await expect(tiles.first().locator('ac-stepper .value')).toHaveText('1');
    saved = savedCards(page, id, (c) => c.get(kelon.base) === 2 && !c.has(kelon.alt()));
    await tiles.first().locator('ac-stepper .inc').click();
    await saved;
    await expect(tiles.first().locator('ac-stepper .value')).toHaveText('2');
    await expect(page.getByRole('switch', { name: 'Arts alternatifs' })).toHaveCount(0);
    await evidence(page, testInfo, '31-alt-arts-search');
  });

  test('applies the default alt arts to the whole deck after a confirmation', { tag: '@mobile' }, async ({ page, compact }, testInfo) => {
    const kelon = await routeAltArts(page, 3, [1, 1, 1]);
    await login(page, 'alice', `${DECKS}?lang=fr`);
    const id = await createServerDeck(page, `E2E default alt arts ${Date.now()}`, ['ALT_CORE_B_AX_04_C'], 3);
    await page.goto(`${EDITOR(id)}&view=apercu`);
    await expect(page.getByRole('button', { name: 'Choisir les illustrations de Élémentaire de Kélon' })).toBeVisible();
    if (compact) await page.getByRole('navigation', { name: FR.deckNav }).getByRole('link', { name: /Deck/ }).click();
    await page.getByRole('button', { name: compact ? 'Appliquer les arts par défaut' : 'Arts par défaut' }).click();
    const dialog = page.getByRole('dialog', { name: 'Appliquer vos arts par défaut ?' });
    await evidence(page, testInfo, '32-default-alt-arts-confirm');
    // The deck pins no print yet: nothing to drop.
    await dialog.getByRole('button', { name: 'Appliquer' }).click();
    await expect(page.getByText('Le deck a déjà vos arts par défaut.')).toBeVisible();
    expect(kelon.base).toBe('ALT_CORE_B_AX_04_C');
  });

  test('shows the whole card window on a short phone screen (browser bars): the card shrinks, the buttons stay visible', { tag: '@mobile' }, async ({ page, compact }, testInfo) => {
    // 390 × 640: a phone whose browser shows its address bar and its navigation bar.
    await page.setViewportSize(compact ? { width: 390, height: 640 } : { width: 1440, height: 640 });
    await login(page, 'alice', `${DECKS}?lang=fr`);
    const id = await createServerDeck(page, `E2E zoom fits ${Date.now()}`, ['ALT_CORE_B_AX_04_C']);
    const fits = async (shot: string) => {
      await page.getByRole('button', { name: /^Agrandir Élémentaire de Kélon/ }).first().click();
      const dialog = page.getByRole('dialog', { name: 'Élémentaire de Kélon' });
      const detail = dialog.getByRole('link', { name: 'Accéder au détail' });
      await expect(detail).toBeVisible();
      await evidence(page, testInfo, shot);
      await expect(detail).toBeInViewport({ ratio: 1 });
      // The card's 3D stage may round its edge by a fraction of a pixel.
      await expect(dialog.locator('ac-card-tile')).toBeInViewport({ ratio: 0.99 });
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    };
    // Editor: copies and « Choisir les illustrations ».
    await page.goto(`${EDITOR(id)}&view=apercu`);
    await fits('29-card-zoom-short-screen');
  });

  test('a phone in landscape shows a compact interface, with decks and cards on the first screen; turned upright, it stays', { tag: '@mobile' }, async ({ page, compact }, testInfo) => {
    test.skip(!compact, 'touch density: mobile project');
    await page.setViewportSize({ width: 844, height: 390 });
    await login(page, 'alice', `${DECKS}?lang=fr`);
    const id = await createServerDeck(page, `E2E landscape ${Date.now()}`, ['ALT_CORE_B_AX_04_C']);
    const noSideScroll = async () =>
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

    await page.goto(`${DECKS}?lang=fr`);
    // The decks list has one bar there: its tabs, the search, the filters and the buttons.
    await expect(decksTab(page, false, FR.community)).toBeVisible();
    await expect(page.getByRole('list', { name: FR.myDecks }).locator('ac-deck-card').first()).toBeInViewport({ ratio: 0.5 });
    await noSideScroll();
    await evidence(page, testInfo, '30-landscape-decks');

    await page.goto(EDITOR(id));
    await expectEditorLabels(page, true, 'fr');
    await expect(page.locator('app-search-results ac-card-tile').first()).toBeInViewport({ ratio: 0.5 });
    await noSideScroll();
    await evidence(page, testInfo, '31-landscape-editor');

    await page.setViewportSize({ width: 390, height: 844 });
    await expectEditorLabels(page, true, 'fr');
    await expect(page.locator('app-search-results ac-card-tile').first()).toBeInViewport({ ratio: 0.5 });
    await noSideScroll();
  });

  test('names a public deck in the page title and link preview, also from a site-style link', async ({ page }) => {
    const res = await page.request.get('/api/v1/services/decks/api/decks/public', { params: { itemsPerPage: 1 }, headers: { Accept: 'application/json' } });
    const deck = ((await res.json()) as { member: { id: string; name: string }[] }).member[0];
    // Server-rendered for link previews (manifest `meta`), then kept by the app.
    const html = await (await page.request.get(`${DECK(deck.id)}&lang=fr`)).text();
    expect(html).toContain(`<meta property="og:title"       content="${deck.name.replace(/&/g, '&amp;')}">`);
    expect(html).toMatch(new RegExp(`<meta property="og:image"\\s+content="[^"]*/api/cards/deck-image\\?id=${deck.id}&amp;lang=fr&amp;v=`));
    // A former link of the SPA's own route: same title, on the site's URL.
    await page.goto(`/pages/rebuilder/deck?id=${deck.id}&lang=fr`);
    await expect(page).toHaveURL(at(DECK(deck.id), true));
    await expect(page).toHaveTitle(new RegExp(`^${escape(deck.name)} —`));
  });

  test('tells an unknown deck apart', async ({ page }, testInfo) => {
    await page.goto(`${DECK('00000000-0000-0000-0000-000000000000')}&lang=fr`);
    await expect(page.locator('app-deck-page').getByRole('alert')).toContainText('Deck introuvable.');
    await evidence(page, testInfo, '25-deck-not-found');
  });

  test('back from a deck opened far down the list puts the list where it was', { tag: '@mobile' }, async ({ page }, testInfo) => {
    const name = `E2E back ${testInfo.project.name} ${Date.now()}`;
    await login(page, 'alice', `${DECKS}?lang=fr`);
    const id = await createServerDeck(page, name);
    await page.goto(DECKS);
    const item = page.getByRole('list', { name: 'Mes decks' }).locator('ac-deck-card').filter({ hasText: name });
    await expect(item).toBeVisible();
    // Room below the page, as with a long list. The scroll stops below the sticky site header and app bar (phones):
    // <html>'s scroll-padding-top.
    const before = await item.evaluate((el) => {
      document.body.style.paddingBottom = '200vh';
      el.scrollIntoView({ block: 'start', behavior: 'instant' });
      return window.scrollY;
    });
    expect(before).toBeGreaterThan(0);
    await item.getByRole('link').first().click();
    await expect(page).toHaveURL(at(`${EDITOR(id)}&view=apercu`));
    await page.goBack();
    await expect(page).toHaveURL(at(DECKS));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before);
    await expect(item).toBeInViewport();
  });
});

test.describe('ReBuilder in the shell · guest', () => {
  test('lands on the community tab without guest decks, and keeps the filters of a site link', async ({ page, compact }) => {
    await page.goto(`${DECKS}?lang=fr`);
    await expect(decksTab(page, compact, FR.community)).toHaveAttribute(compact ? 'aria-current' : 'aria-selected', compact ? 'page' : 'true');
    await page.goto(`${DECKS}?tab=public&faction=MU&sort=name:asc&lang=fr`);
    await expect(page.getByRole('list', { name: FR.communityDecks }).locator('ac-deck-card').first()).toBeVisible();
    await expect(page).toHaveURL(/\/decks\?faction=MU&sort=name(&|$)/);
  });

  test('filters the community decks on a card suggested by the search API', async ({ page, compact }) => {
    // A card a listed deck has: the hero of a legal public deck (« Légaux uniquement » is on).
    const res = await page.request.get('/api/v1/services/decks/api/decks/public', {
      params: { page: 1, itemsPerPage: 24, source: 'all' },
      headers: { Accept: 'application/json' },
    });
    const decks = ((await res.json()) as { member: { legal: boolean; stats: { hero: { reference: string; name: string } } }[] }).member;
    const hero = decks.find((d) => d.legal)!.stats.hero;
    await page.goto(`${DECKS}?tab=community&lang=fr`);
    await expect(page.getByRole('list', { name: FR.communityDecks }).locator('ac-deck-card').first()).toBeVisible();
    if (compact) await page.getByRole('button', { name: /^Filtres/ }).click();
    const field = page.getByRole('combobox', { name: 'Contient la carte' });
    // A full reference is looked up exactly on the search API.
    await field.fill(hero.reference);
    const option = page.getByRole('option', { name: hero.name });
    await expect(option).toBeVisible();
    const filtered = page.waitForResponse((r) => {
      const url = new URL(r.url());
      return url.pathname === '/api/v1/services/decks/api/decks/public' && url.searchParams.get('cardReference') === hero.reference && r.ok();
    });
    await option.click();
    await expect(field).toHaveValue(hero.name);
    if (compact) await page.getByRole('button', { name: 'Appliquer' }).click();
    await filtered;
    await expect(page).toHaveURL(new RegExp(`[?&]card=${hero.reference}(&|$)`));
    await expect(page.getByRole('list', { name: FR.communityDecks }).locator('ac-deck-card').first()).toBeVisible();
  });

  test('keeps a guest deck in this browser across reloads', async ({ page, compact }) => {
    await page.goto(`${NEW_DECK}?lang=fr`);
    await createDeck(page, 'Deck invité');
    await expect(page).toHaveURL(/\/pages\/deckbuilder\?id=guest-[^&]+$/);
    await addTwoCards(page);
    await expectDeckCount(page, compact, 2);
    // Saved in localStorage once the autosave delay is over: hero + 2 cards.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const decks = JSON.parse(localStorage.getItem('arb.guest-decks') ?? '[]') as { name: string; deckCards?: { quantity: number }[] }[];
          return (decks.find((d) => d.name === 'Deck invité')?.deckCards ?? []).reduce((n, l) => n + l.quantity, 0);
        }),
      )
      .toBe(3);
    await page.reload();
    await expectDeckCount(page, compact, 2);
    await page.goto(DECKS);
    await expect(page.getByRole('list', { name: 'Mes decks' }).locator('ac-deck-card').filter({ hasText: 'Deck invité' })).toBeVisible();
  });

  test('keeps the search of the deck across views and reloads', { tag: '@mobile' }, async ({ page, compact }, testInfo) => {
    await page.goto(`${NEW_DECK}?lang=fr`);
    await createDeck(page, `E2E search memory ${Date.now()}`);
    await expect(page.locator('ac-card-tile').first()).toBeVisible();
    const name = page.getByRole('textbox', { name: 'Rechercher par nom' });

    // A query every faction has cards for; applied once the typing pauses (its chip).
    await name.fill('e');
    await expect(page.getByRole('button', { name: /« e »/ }).first()).toBeVisible();
    await expect(page.locator('ac-card-tile').first()).toBeVisible();
    const total = page.locator('.results').getByText(/^\d[\d\s]* cartes?$/).first();
    const found = await total.textContent();

    // « Aperçu », then « Recherche »: the search query is kept.
    if (compact) await page.getByRole('navigation', { name: FR.deckNav }).getByRole('link', { name: /Aperçu/ }).click();
    else await page.locator('ac-segmented').getByText(FR.viewDeck, { exact: true }).click();
    await expect(name).toBeHidden();
    if (compact) await page.getByRole('navigation', { name: FR.deckNav }).getByRole('link', { name: FR.search }).click();
    else await page.locator('ac-segmented').getByText(FR.search, { exact: true }).click();
    await expect(name).toHaveValue('e');
    await expect(page.locator('ac-card-tile').first()).toBeVisible();
    await expect(total).toHaveText(found!);

    // Reload: sessionStorage restores the search.
    await page.reload();
    await expect(name).toHaveValue('e');
    await expect(total).toHaveText(found!);
    await evidence(page, testInfo, 'search-memory-kept');
  });
});

test.describe('ReBuilder in the shell · « Partager » in the editor', () => {
  /** « Partager »: a button on desktop; on phones, in the app bar's « ⋯ » menu (the search view's title takes the room). */
  const share = async (page: Page, compact: boolean) => {
    const editor = page.locator('app-editor-page');
    if (!compact) return editor.getByRole('button', { name: 'Partager', exact: true }).click();
    await page.locator('ac-app-bar').getByRole('button', { name: 'Plus d’actions' }).click();
    await page.getByRole('menuitem', { name: 'Partager' }).click();
  };

  test('saves the deck first, then shares it', { tag: '@mobile' }, async ({ page, compact }, testInfo) => {
    const name = `E2E share ${testInfo.project.name} ${Date.now()}`;
    await login(page, 'bob', `${DECKS}?lang=fr`);
    await page.getByRole('button', { name: FR.newDeck }).first().click();
    const created = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/v1/services/decks/api/decks');
    await createDeck(page, name);
    expect((await created).status()).toBe(201);
    const deck = { id: await editorDeckId(page) };

    // « Partager » right after a change: no wait for the autosave delay, the change is sent first. The save of the
    // final state (hero + 2 cards): a slow runner may also save the deck before, or each card apart.
    const saved = savedWithCards(page, deck.id, 3);
    await addTwoCards(page);
    // The deck bar counts the rarities the format caps (from 768 px).
    if (!compact) await expect(page.locator('app-deck-bar').getByRole('group', { name: 'Raretés limitées par le format' })).toContainText('/15');
    await share(page, compact);
    const patch = await saved;
    expect(((patch.request().postDataJSON() as { deckCards?: unknown[] }).deckCards ?? []).length).toBeGreaterThanOrEqual(2);
    const dialog = page.getByRole('dialog', { name: 'Partager ce deck' });
    await expect(dialog).toContainText('Deck enregistré : le lien affiche la dernière version.');
    // A new deck is private: « Rendre public & partager » first, then the link.
    await expect(dialog).toContainText('Ce deck est privé');
    await evidence(page, testInfo, '40-editor-share-saved');
    await dialog.getByRole('button', { name: 'Rendre public & partager' }).click();
    await expect(dialog.getByRole('textbox', { name: 'Lien' })).toHaveValue(new RegExp(`${escape(DECK(deck.id))}$`));
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // « Mes decks » above the deck bar leaves the editor (from 768 px; the app bar's back button on phones).
    if (!compact) {
      await page.locator('main').getByRole('link', { name: 'Mes decks', exact: true }).click();
      await expect(page).toHaveURL(/\/pages\/decks(\?|$)/);
      await expect(page.getByRole('list', { name: 'Mes decks' }).locator('ac-deck-card').filter({ hasText: name })).toBeVisible();
    }
  });

  test('a guest signs in to share: the deck moves to the account and the share window opens', async ({ page, compact }, testInfo) => {
    const name = `E2E invité ${testInfo.project.name} ${Date.now()}`;
    await page.goto(`${NEW_DECK}?lang=fr`);
    await createDeck(page, name);
    await expect(page).toHaveURL(/\/pages\/deckbuilder\?id=guest-[^&]+$/);
    await addTwoCards(page);

    await share(page, compact);
    const prompt = page.getByRole('dialog', { name: 'Connectez-vous pour partager' });
    await expect(prompt).toContainText('Pour partager ce deck et l’enregistrer sur le serveur, connectez-vous.');
    await evidence(page, testInfo, '41-editor-share-sign-in');
    await prompt.getByRole('button', { name: 'Se connecter' }).click();

    // The site's Keycloak login, then back to the editor.
    await page.locator('#username').fill('bob');
    await page.locator('#password').fill(E2E_TEST_PASSWORD);
    await page.locator('#kc-login, form button[type="submit"]').first().click();
    const dialog = page.getByRole('dialog', { name: 'Partager ce deck' });
    await expect(dialog).toContainText('Deck enregistré sur votre compte : vous pouvez le partager.');
    await expect(page).toHaveURL(/\/pages\/deckbuilder\?id=(?!guest-)[^&]+$/);
    await evidence(page, testInfo, '42-editor-share-after-sign-in');
    // Removed from this device: one copy of the deck, on the account.
    const guests = await page.evaluate(() => (JSON.parse(localStorage.getItem('arb.guest-decks') ?? '[]') as { name: string }[]).map((d) => d.name));
    expect(guests).not.toContain(name);
    await page.keyboard.press('Escape');
    await expect(page.locator('app-editor-page')).toContainText('2');
  });
});

test.describe('ReBuilder in the shell · side panels of the editor', () => {
  test('hides the filters and the deck panel behind tabs on the page edges, remembered after a reload', async ({ page, compact }, testInfo) => {
    test.skip(compact, 'compact screens have no side panels: filters in a sheet, deck in the bottom navigation');
    await page.goto(`${NEW_DECK}?lang=fr`);
    await createDeck(page, `E2E panneaux ${Date.now()}`);
    await addTwoCards(page);
    const editor = page.locator('app-editor-page');
    const filters = editor.getByRole('complementary', { name: 'Filtres' });
    const deckPanel = editor.locator('app-deck-panel');
    await expect(filters).toBeVisible();
    await expect(deckPanel).toBeVisible();
    await evidence(page, testInfo, '50-panels-open');

    await editor.getByRole('button', { name: 'Masquer les filtres' }).click();
    await editor.getByRole('button', { name: 'Masquer le deck' }).click();
    await expect(filters).toBeHidden();
    await expect(deckPanel).toBeHidden();
    const filtersTab = editor.getByRole('button', { name: /^Afficher les filtres/ });
    const deckTab = editor.getByRole('button', { name: /^Afficher le deck : 2 cartes/ });
    await expect(filtersTab).toBeVisible();
    await expect(deckTab).toBeVisible();
    // The focus goes to the control that brings the panel back.
    await expect(deckTab).toBeFocused();
    await evidence(page, testInfo, '51-panels-closed');

    await page.reload();
    await expect(deckTab).toBeVisible();
    await expect(filters).toBeHidden();

    await filtersTab.click();
    await deckTab.click();
    await expect(filters).toBeVisible();
    await expect(deckPanel).toBeVisible();
    await expect(editor.getByRole('button', { name: 'Masquer le deck' })).toBeFocused();
  });
});

test.describe('ReBuilder in the shell · loading', () => {
  test('requests its modules from <head>, the deck once while they load, and the ownership from the deck ids', async ({ page, compact }) => {
    await login(page, 'alice', `${NEW_DECK}?lang=fr`);
    await createDeck(page, `E2E chargement ${Date.now()}`);
    const id = await editorDeckId(page);

    const requests: { url: string; method: string }[] = [];
    page.on('request', (r) => requests.push({ url: r.url(), method: r.method() }));
    const failed: string[] = [];
    page.on('response', (r) => {
      if (r.url().includes('/frontend/dist/') && r.status() >= 400) failed.push(`${r.status()} ${r.url()}`);
    });
    const deckAnswer = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/v1/services/decks/api/decks/${id}` && r.request().method() === 'GET');
    // A fresh load of the editor: the deck was created in this tab before, now only the account says it is alice's.
    requests.length = 0;
    await page.goto(`${EDITOR(id)}&lang=fr`);
    expect(await (await deckAnswer).headerValue('content-encoding')).toBe('gzip');
    // Once the account's deck ids are in, the owner's actions replace their skeletons: « Partager » on desktop, on phones
    // the hero of the app bar (« Partager » moves to its « ⋯ » menu).
    const editor = page.locator('app-editor-page');
    await expect(compact ? editor.locator('ac-app-bar').getByRole('button', { name: /^Changer de héros/ }) : editor.getByRole('button', { name: 'Partager', exact: true })).toBeVisible();
    const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes(`/api/decks/${id}`) && r.ok());
    await addTwoCards(page);
    await expectDeckCount(page, compact, 2);

    // The page's modules, preloaded once its stylesheets are in: entry, shared chunks and runtime bundles.
    expect(await page.locator('head link[rel="modulepreload"]').count()).toBeGreaterThanOrEqual(5);
    expect(failed).toEqual([]);
    const paths = requests.map((r) => ({ ...r, path: new URL(r.url).pathname, query: new URL(r.url).searchParams }));
    expect(paths.filter((r) => r.method === 'GET' && r.path === `/api/v1/services/decks/api/decks/${id}`)).toHaveLength(1);
    expect(paths.filter((r) => r.path === '/api/rebuilder/my-deck-ids')).toHaveLength(1);
    expect(paths.filter((r) => r.path === '/api/v1/services/decks/api/decks' && r.method === 'GET')).toHaveLength(0);

    // The test hand comes with its own chunk, when its view opens (once the two cards are saved).
    await saved;
    await page.goto(`${EDITOR(id)}&view=main&lang=fr`);
    await expect(page.locator('app-editor-page').getByRole('list', { name: 'Main de départ' })).toBeVisible();
  });

  test('draws its first screen without layout shift (CLS < 0.1)', { tag: '@mobile' }, async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __cls: number };
      w.__cls = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!e.hadRecentInput) w.__cls += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    let releaseScripts!: () => void;
    const scripts = new Promise<void>((resolve) => (releaseScripts = resolve));
    await page.route(/\/frontend\/dist\/browser\/main-[^/]+\.js/, async (route) => {
      await scripts;
      await route.continue();
    });
    await emptyCache(page);
    await page.goto(`${DECKS}?lang=fr`, { waitUntil: 'commit' });
    await expect(page.locator('ac-root')).toBeAttached();
    releaseScripts();
    await expect(page.locator('ac-deck-card').first()).toBeVisible();
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as unknown as { __cls: number }).__cls)).toBeLessThan(0.1);
  });

  test('preloads app-manifest chunks and renders the deck page cleanly', { tag: '@mobile' }, async ({ page }) => {
    const [decks, manifestRes] = await Promise.all([
      page.request.get('/api/v1/services/decks/api/decks/public', { params: { itemsPerPage: 1 }, headers: { Accept: 'application/json' } }),
      page.request.get('/frontend/dist/app-manifest.json'),
    ]);
    const deck = ((await decks.json()) as { member: { id: string; name: string }[] }).member[0];
    const manifest = (await manifestRes.json()) as { preload: Record<string, string[]> };
    expect((manifest.preload['*'] ?? []).length).toBeGreaterThan(0);

    await emptyCache(page);
    await page.goto(`${DECK(deck.id)}&lang=fr`);
    await expect(page.locator('ac-root')).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain('Figtree');
    await expect(page.locator('app-deck-page').getByText(deck.name).first()).toBeVisible();
  });

  test('« Mon deck » on a phone: nothing moves or changes look while the owner, the alt-art mode and the rarity icons arrive', { tag: '@mobile' }, async ({ page, compact }) => {
    test.skip(!compact, 'the « Deck » view is a phone view');
    await login(page, 'alice', `${NEW_DECK}?lang=fr`);
    await createDeck(page, `E2E mon deck ${Date.now()}`);
    const id = await editorDeckId(page);
    const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes(`/api/decks/${id}`) && r.ok());
    await addTwoCards(page);
    await saved;

    // Held: the account's deck ids (the owner, which shows « Illustrations des jetons »), the alt-art mode and the
    // rarity icons of the summary (sized by their height only).
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/api\/rebuilder\/my-deck-ids|\/alt-arts\/preference-mode|\/assets\/icons\/rarete-/, async (route) => {
      await held;
      await route.continue();
    });
    await emptyCache(page);
    // Not until « load »: the held rarity icons are images of the first screen, the load event waits for them.
    await page.goto(`${EDITOR(id)}&view=deck&lang=fr`, { waitUntil: 'commit' });
    const section = page.locator('app-deck-list-view ac-deck-section').first();
    await expect(section).toBeVisible();
    const before = await section.boundingBox();
    // The rows have their steppers already, not a read-only « ×1 » replaced once the owner is known.
    await expect(section.locator('ac-deck-row ac-stepper')).toHaveCount(2);
    await expect(section.locator('ac-deck-row .qty')).toHaveCount(0);

    release();
    await expect(page.getByRole('button', { name: 'Illustrations des jetons' })).toBeVisible();
    await expect(page.locator('ac-rarity-summary img').first()).toHaveJSProperty('complete', true);
    expect((await section.boundingBox())?.y).toBe(before?.y);
  });

  test('applies app.css design tokens and renders the deck page styled', { tag: '@mobile' }, async ({ page }) => {
    const decks = await page.request.get('/api/v1/services/decks/api/decks/public', { params: { itemsPerPage: 1 }, headers: { Accept: 'application/json' } });
    const deck = ((await decks.json()) as { member: { id: string; name: string }[] }).member[0];
    let appCssRequested = false;
    await page.route(/\/frontend\/dist\/browser\/app\.css/, async (route) => {
      appCssRequested = true;
      await route.continue();
    });
    await emptyCache(page);
    await page.goto(`${DECK(deck.id)}&lang=fr`);
    expect(appCssRequested).toBe(true);
    await expect(page.locator('app-deck-page ac-app-bar, app-deck-page app-deck-bar').first()).toBeVisible();
    await expect(page.locator('app-deck-page').getByText(deck.name).first()).toBeVisible();
  });
});

test.describe('ReBuilder in the shell · card browser filters', () => {
  test('heroes and tokens with mana, no cost relation selector, filters kept in the URL through a reload', { tag: '@mobile' }, async ({ page, compact }, testInfo) => {
    const search = (check: (q: URLSearchParams) => boolean) =>
      page.waitForRequest((r) => new URL(r.url()).pathname === '/api/v2/search' && check(new URL(r.url()).searchParams));
    await page.goto('/pages/cards?lang=fr');
    await expect(page.locator('ac-card-tile').first()).toBeVisible();
    // The source tabs carry an icon on wide screens; no page title above them.
    if (!compact) {
      await expect(page.getByRole('tab', { name: 'Toutes les cartes' }).locator('svg.ac-icon')).toBeVisible();
      await expect(page.getByText('Toutes les cartes d’Altered et les Uniques')).toHaveCount(0);
    }
    if (compact) await page.getByRole('button', { name: /^Filtres/ }).first().click();
    const filters = compact ? page.getByRole('dialog', { name: 'Filtres' }) : page.getByRole('complementary', { name: 'Filtres' });
    if (compact) await filters.getByRole('button', { name: 'Recherche avancée' }).click();
    const types = filters.getByRole('group', { name: 'Type de carte' });
    await expect(types).toBeVisible();
    await expect(filters.getByRole('combobox', { name: 'Gestion des coûts' })).toHaveCount(0);
    await expect(filters.getByText('#Bureaucrate#')).toHaveCount(0);
    await expect(types.getByRole('button', { name: 'Mana', exact: true })).toHaveCount(0);

    const heroes = search((q) => q.getAll('cardType[]').includes('HERO') && q.getAll('cardType[]').includes('TOKEN_MANA'));
    await types.getByRole('button', { name: 'Héros' }).click();
    await types.getByRole('button', { name: 'Jeton et mana' }).click();
    await evidence(page, testInfo, '42-card-browser-types');
    if (compact) await filters.getByRole('button', { name: 'Rechercher' }).click();
    await heroes;
    await expect(page).toHaveURL(/type%5B%5D=HERO/);

    // A reload finds the same search.
    const again = search((q) => q.getAll('cardType[]').includes('HERO') && q.getAll('cardType[]').includes('TOKEN'));
    await page.reload();
    await again;
    await expect(page.locator('ac-card-tile').first()).toBeVisible();

    // A link of the site's former card search.
    const legacy = search((q) => q.getAll('faction[]').join() === 'AX' && q.getAll('cardType[]').includes('TOKEN_MANA'));
    await page.goto('/pages/cards?lang=fr&faction[]=AX&type[]=TOKEN_MANA');
    await legacy;
  });
});

test.describe('ReBuilder in the shell · card browser collection', () => {
  test('adds a card to the physical collection from the card browser, kept through a reload', { tag: '@mobile' }, async ({ page, compact }, testInfo) => {
    await login(page, 'bob', '/pages/cards?lang=fr&faction[]=YZ');
    const tile = page.locator('ac-card-tile').first();
    await expect(tile).toBeVisible();
    const add = tile.getByRole('button', { name: /^Ajouter .+ à la collection physique$/ });
    const isCollectionWrite = (r: { url: () => string; request: () => { method: () => string } }) =>
      r.url().includes('/api/v1/services/collection/api/collection') && ['POST', 'PATCH', 'DELETE'].includes(r.request().method());
    // An earlier run may have left a copy: back to none first.
    const minus = tile.getByRole('button', { name: /^Retirer un exemplaire/ });
    while (!(await add.isVisible()) && (await minus.isVisible())) {
      const saved = page.waitForResponse(isCollectionWrite);
      await minus.click();
      await saved;
    }
    const saved = page.waitForResponse(isCollectionWrite);
    await add.click();
    expect((await saved).ok()).toBe(true);
    const stepper = tile.getByRole('group', { name: /dans la collection physique$/ });
    await expect(stepper).toContainText('1');
    // Phones: the stepper on the card's right edge, under the star, not over the text at the bottom, and 44 px hit targets never collide (FV-5).
    if (compact) {
      const card = await tile.boundingBox();
      const box = await stepper.boundingBox();
      expect(box!.x + box!.width).toBeGreaterThan(card!.x + card!.width * 0.75);
      expect(box!.y + box!.height).toBeLessThan(card!.y + card!.height * 0.75);
      const star = tile.locator('button.favorite');
      if (await star.isVisible()) {
        const starBox = await star.boundingBox();
        const incBox = await stepper.locator('button.inc').boundingBox();
        const starCenterY = starBox!.y + starBox!.height / 2;
        const incCenterY = incBox!.y + incBox!.height / 2;
        expect(incCenterY - starCenterY).toBeGreaterThanOrEqual(44);
      }
    }
    await evidence(page, testInfo, '43-card-browser-collection');

    await page.reload();
    await expect(page.locator('ac-card-tile').first().getByRole('group', { name: /dans la collection physique$/ })).toContainText('1');
    const removed = page.waitForResponse(isCollectionWrite);
    await page.locator('ac-card-tile').first().getByRole('button', { name: /^Retirer un exemplaire/ }).click();
    await removed;
    await expect(page.locator('ac-card-tile').first().getByRole('button', { name: /à la collection physique$/ })).toBeVisible();
  });
});

test.describe('ReBuilder in the shell · unique card image', () => {
  test('lays the whole printed unique as one image over its face, for the browser\'s « Copy image »', async ({ page, compact }, testInfo) => {
    test.skip(compact, 'Hover: pointer screens');
    await page.goto('/pages/cards?lang=fr&rarity[]=UNIQUE&faction[]=LY');
    const unique = page.locator('ac-unique-card').first();
    await expect(unique.locator('.ac-card-face')).toHaveAttribute('data-art-status', 'loaded');
    await unique.hover();
    const snapshot = unique.locator('img.snapshot');
    await expect(snapshot).toHaveJSProperty('naturalWidth', 744);
    await expect(snapshot).toHaveJSProperty('naturalHeight', 1039);
    // What a right-click lands on: the image, not the illustration under the frame.
    const hit = await unique.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return (el.getRootNode() as Document | ShadowRoot).elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.className;
    });
    expect(hit).toBe('snapshot');
    await evidence(page, testInfo, '47-unique-snapshot');
  });
});

test.describe('ReBuilder in the shell · recent UX feedback', () => {
  test('shows card preview on the left when hovering a row in the editor deck panel', async ({ page, compact }, testInfo) => {
    test.skip(compact, 'Hover preview is desktop-only');
    await login(page, 'alice', `${DECKS}?lang=fr`);
    const id = await createServerDeck(page, `E2E hover preview ${Date.now()}`, ['ALT_ALIZE_B_AX_32_U_2']);
    await page.goto(EDITOR(id));
    const panel = page.locator('app-deck-panel');
    const uniqueRow = panel.locator('ac-deck-row').filter({ hasText: /U/ }).first();
    const firstRow = panel.locator('ac-deck-row').first();
    await expect(firstRow).toBeVisible();
    await firstRow.hover();
    const preview = page.locator('.hover-preview');
    await expect(preview).toBeVisible();
    const previewBox = await preview.boundingBox();
    const panelBox = await panel.boundingBox();
    expect(previewBox).not.toBeNull();
    expect(panelBox).not.toBeNull();
    expect(previewBox!.x + previewBox!.width).toBeLessThanOrEqual(panelBox!.x + 1);
    await evidence(page, testInfo, '70-deck-panel-hover-preview');

    // Escape dismisses the preview.
    await page.keyboard.press('Escape');
    await expect(preview).toBeHidden();

    // Hovering a Unique row shows <ac-unique-card> inside the preview.
    if ((await uniqueRow.count()) > 0) {
      await uniqueRow.hover();
      await expect(preview.locator('ac-unique-card')).toBeVisible();
      await page.mouse.move(10, 10);
      await expect(preview).toBeHidden();
    } else {
      await page.mouse.move(10, 10);
    }
  });

  test('shows Unarchive banner at the top of DeckPage and EditorPage and persists unarchiving', { tag: '@mobile' }, async ({ page, compact }, testInfo) => {
    await login(page, 'alice', `${DECKS}?lang=fr`);
    const id = await createServerDeck(page, `E2E unarchive ${testInfo.project.name} ${Date.now()}`);
    // Archive the owned deck via the site's decks API relay (matching preprod/main behavior).
    await patchServerDeck(page, id, { isDraft: true });

    // EditorPage shows the archived banner + Désarchiver button, and clicking it unarchives persistently.
    await page.goto(EDITOR(id));
    const editorBanner = page.locator('app-editor-page .main app-archived-deck-banner').filter({ hasText: 'Deck archivé' });
    await expect(editorBanner).toBeVisible();
    await expect(editorBanner.getByRole('button', { name: 'Désarchiver' })).toBeVisible();
    await evidence(page, testInfo, '71-editor-archived-banner');
    await editorBanner.getByRole('button', { name: 'Désarchiver' }).click();
    await expect(editorBanner).toBeHidden();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Désarchiver' })).toHaveCount(0);

    // Re-archive so DeckPage unarchive path is verified too.
    await patchServerDeck(page, id, { isDraft: true });

    // DeckPage shows the archived banner + Désarchiver button prominently on mobile (and Désarchiver button on desktop).
    await page.goto(DECK(id));
    if (compact) {
      const mobileBanner = page.locator('app-deck-page .m-summary app-archived-deck-banner');
      await expect(mobileBanner).toBeVisible();
      await evidence(page, testInfo, '72-deck-mobile-archived-banner');
      await mobileBanner.getByRole('button', { name: 'Désarchiver' }).click();
      await expect(mobileBanner).toBeHidden();
    } else {
      const unarchiveBtn = page.locator('app-deck-bar').getByRole('button', { name: 'Désarchiver' });
      await expect(unarchiveBtn).toBeVisible();
      await unarchiveBtn.click();
      await expect(unarchiveBtn).toBeHidden();
    }
    await page.reload();
    await expect(page.getByRole('button', { name: 'Désarchiver' })).toHaveCount(0);
  });

  test('shows all 4 rarity counts below stats on DeckPage (including uncapped Sandbox) and mobile DeckListView', { tag: '@mobile' }, async ({ page, compact }, testInfo) => {
    await login(page, 'alice', `${DECKS}?lang=fr`);
    const sandboxId = await createServerDeck(page, `E2E rarities sandbox ${testInfo.project.name} ${Date.now()}`, [], 1, 'sandbox');
    const standardId = await createServerDeck(page, `E2E rarities standard ${testInfo.project.name} ${Date.now()}`, [], 1, 'standard');

    // Sandbox (no rarity limits): all 4 rarities still appear below stats!
    await page.goto(DECK(sandboxId));
    if (!compact) {
      const terrain = page.locator('app-deck-bar .terrain');
      await expect(terrain).toContainText('Puissance totale');
      await expect(terrain).toContainText('Raretés');
      await expect(terrain.locator('ac-rarity-limits ac-badge')).toHaveCount(4);
      await evidence(page, testInfo, '73-deck-page-rarities-sandbox');
    } else {
      const stats = page.locator('app-deck-page ac-deck-stats');
      await expect(stats).toBeVisible();
      await expect(stats.locator('ac-rarity-limits ac-badge')).toHaveCount(4);
      await evidence(page, testInfo, '73-deck-page-mobile-stats-rarities');
    }

    // Standard (capped rarities): capped badges + Commons appear below stats on both DeckPage and mobile DeckListView.
    await page.goto(DECK(standardId));
    if (!compact) {
      const terrain = page.locator('app-deck-bar .terrain');
      await expect(terrain.locator('ac-rarity-limits ac-badge')).toHaveCount(4);
      await expect(terrain.locator('ac-rarity-limits')).toContainText('/15');
      await evidence(page, testInfo, '74-deck-page-rarities-standard');
    } else {
      await page.goto(`${EDITOR(standardId)}&view=deck`);
      const stats = page.locator('app-deck-list-view ac-deck-stats');
      await expect(stats).toBeVisible();
      await expect(stats.locator('ac-rarity-limits ac-badge')).toHaveCount(4);
      await expect(stats.locator('ac-rarity-limits')).toContainText('/15');
      await evidence(page, testInfo, '74-editor-mobile-deck-stats-rarities');
    }
  });
});
