import { expect, test, type Page } from '@playwright/test';
import { DECK_ID, UNIQUE, mockServices, mount, open, type Services } from './services';

/** The package in a page of its own (`page.html`): what it shows, and what it leaves alone. */

let services: Services;
let errors: string[];

test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('response', (r) => {
    if (r.status() >= 400 && r.url().includes('/deckbuilder/')) errors.push(`${r.status()} ${r.url()}`);
  });
  services = await mockServices(page);
});

test.afterEach(() => {
  expect(errors).toEqual([]);
  expect(services.strays).toEqual([]);
});

const cards = (page: Page) => page.locator('ac-deck-card');
const scrollTop = (page: Page) => page.locator('main').evaluate((e) => e.scrollTop);
/** What the page's own document holds. */
const documentState = (page: Page) =>
  page.evaluate(() => ({
    head: [...document.head.children].map((e) => e.tagName + (e.getAttribute('href') ? ` ${new URL(e.getAttribute('href')!, location.href).pathname}` : '')),
    body: [...document.body.children].map((e) => e.tagName),
    main: [...document.querySelector('main')!.children].map((e) => e.tagName),
    // `--ac-…` variables mean nothing to the page.
    html: [...document.documentElement.getAttributeNames().filter((name) => name !== 'style'), ...document.documentElement.style].filter((name) => !name.startsWith('--ac-')),
  }));

async function newGuestDeck(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Nouveau deck' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Nouveau deck' });
  await dialog.locator('ac-hero-tile button').first().click();
  const field = dialog.getByRole('textbox', { name: 'Nom du deck' });
  await expect(field).not.toHaveValue('');
  await field.fill(name);
  await dialog.getByRole('button', { name: 'Créer le deck' }).click();
  await expect(dialog).toBeHidden();
}

test('stays in its shadow root, away from the styles of the page', async ({ page }) => {
  await page.goto('/decks');
  const before = await documentState(page);
  await page.waitForFunction(() => 'mount' in window);
  await mount(page);
  await expect(cards(page).first()).toBeVisible();
  await expect(page).toHaveTitle('Decks — Host');

  await page.getByRole('button', { name: 'Nouveau deck' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Nouveau deck' });
  await expect(dialog.locator('ac-hero-tile').first()).toBeVisible();
  // The window has its styles: Angular adds them to the shadow root, not to the document (`shadow.ts`).
  const look = await dialog.evaluate((e) => {
    const button = e.querySelector('button')!;
    return { inShadow: e.getRootNode() instanceof ShadowRoot, color: getComputedStyle(button).color, transform: getComputedStyle(button).textTransform };
  });
  expect(look.inShadow).toBe(true);
  expect(look.color).not.toBe('rgb(255, 0, 0)');
  expect(look.transform).not.toBe('uppercase');
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('ac-deckbuilder')!.shadowRoot!.querySelector('.cdk-overlay-container')!).position)).toBe('fixed');

  expect(await documentState(page)).toEqual({
    ...before,
    head: [...before.head, 'LINK /deckbuilder/document.css'],
    main: ['AC-DECKBUILDER'],
  });
});

test('scrolls the element it is in: next pages near the end, same place on Back', async ({ page }) => {
  await open(page, '/decks');
  await expect(cards(page).first()).toBeVisible();
  const settled = async () => {
    let count = -1;
    await expect(async () => {
      const previous = count;
      count = services.publicPages().length;
      expect(count).toBe(previous);
    }).toPass({ intervals: [600] });
    return count;
  };
  // Three screens ahead, not the 40 pages of the list.
  const first = await settled();
  expect(first).toBeLessThan(8);
  await page.locator('main').evaluate((e) => e.scrollTo({ top: e.scrollHeight, behavior: 'instant' }));
  await expect.poll(() => services.publicPages().length).toBeGreaterThan(first);
  const loaded = await settled();
  expect(loaded).toBeLessThan(16);

  const left = await scrollTop(page);
  expect(left).toBeGreaterThan(500);
  await page.locator('ac-deck-card a').nth(30).evaluate((e) => (e as HTMLElement).click());
  await expect(page).toHaveURL(new RegExp('/deck\\?id='));
  await expect(page.locator('app-deck-page')).toBeVisible();
  expect(await scrollTop(page)).toBe(0);
  await page.goBack();
  await expect(page).toHaveURL('/decks');
  await expect.poll(async () => Math.abs((await scrollTop(page)) - left)).toBeLessThan(5);
  expect((await settled()) - loaded).toBeLessThan(3);
});

test('shows a deck, with its Unique drawn from the frames of the package', async ({ page }) => {
  const frames: string[] = [];
  page.on('response', (r) => {
    if (r.ok() && r.url().includes('/deckbuilder/card-renderer/frames/')) frames.push(r.url());
  });
  await open(page, `/deck?id=${DECK_ID}`);
  await expect(page).toHaveTitle('Public 0 — Host');
  await expect(page.getByRole('button', { name: /^Agrandir Légat du Monolithe/ })).toBeVisible();
  await page.getByRole('button', { name: /^Agrandir Robin des Bois/ }).click();
  await expect(page.getByRole('dialog').getByRole('link', { name: 'Accéder au détail' })).toHaveAttribute('href', new RegExp(`^https://site\\.test/pages/card\\?ref=${UNIQUE}`));
  await expect.poll(() => frames.length).toBeGreaterThan(0);
  // The search was asked for the deck's cards, the site for nothing.
  const asked = services.calls.map((c) => c.url.hostname);
  expect(asked).toContain('uniques.test');
  expect(asked).not.toContain('site.test');
  expect(services.calls.every((c) => c.authorization === null)).toBe(true);
});

test('keeps a new deck in this browser for a guest', async ({ page }) => {
  await open(page, '/decks');
  await newGuestDeck(page, 'Deck du paquet');
  await expect(page).toHaveURL(/\/deckbuilder\?id=guest-/);
  await expect(page.locator('app-search-results ac-card-tile').first()).toBeVisible();
  await page.getByRole('button', { name: /^Ajouter .* au deck$/ }).first().click();
  await expect(page.getByRole('group', { name: /Exemplaires de/ }).first()).toBeVisible();
  const stored = () => page.evaluate(() => Object.values(localStorage).join());
  await expect.poll(stored).toContain('Deck du paquet');
  await expect.poll(stored).toMatch(/ALT_EOLE_B_AX_1/);

  await page.reload();
  await page.waitForFunction(() => 'mount' in window);
  await mount(page);
  await expect(page.getByRole('group', { name: /Exemplaires de/ }).first()).toBeVisible();
  expect(services.calls.filter((c) => c.method !== 'GET' && c.url.hostname === 'decks.test')).toEqual([]);
});

test('tells the page of a copy to this browser, and shares the link of the page', async ({ page, isMobile }) => {
  await open(page, `/deck?id=${DECK_ID}`);
  await expect(page).toHaveTitle('Public 0 — Host');
  await page.getByRole('button', { name: 'Partager' }).click();
  const share = page.getByRole('dialog');
  await expect.poll(() => share.evaluate((e) => e.textContent + [...e.querySelectorAll('input')].map((i) => i.value).join())).toContain(`https://share.test/${DECK_ID}`);
  await page.keyboard.press('Escape');
  await expect(share).toBeHidden();
  if (isMobile) await page.getByRole('button', { name: /^Plus d.actions/ }).click();
  await page.getByRole('button', { name: 'Dupliquer' }).or(page.getByRole('menuitem', { name: 'Dupliquer' })).first().click();
  const dialog = page.getByRole('dialog', { name: /Dupliquer/ });
  await dialog.getByRole('button', { name: /^Dupliquer/ }).click();
  await expect.poll(() => page.evaluate(() => window.copies)).toEqual([{ id: expect.stringMatching(/^guest-/), sourceId: DECK_ID }]);
});

test('signs the calls to the decks API only, and renews a refused token once', async ({ page }) => {
  services.accepted.add('good');
  await page.goto('/decks');
  await page.waitForFunction(() => 'mount' in window);
  await page.evaluate(() => Object.assign(window.account, { token: 'old', renewed: 'good' }));
  await mount(page, { user: 'player' });
  await expect(cards(page).filter({ hasText: 'Mine' })).toBeVisible();

  const mine = services.calls.filter((c) => c.url.pathname === '/api/decks').map((c) => c.authorization);
  expect(mine.slice(0, 2)).toEqual(['Bearer old', 'Bearer good']);
  expect(services.calls.filter((c) => c.authorization && c.url.hostname !== 'decks.test')).toEqual([]);

  // The session ends in the page: the deck builder goes back to the guest's decks.
  await page.evaluate(() => {
    window.account.token = null;
    window.deckbuilder.update({ user: null });
  });
  await expect(cards(page).filter({ hasText: 'Mine' })).toHaveCount(0);
});

test('reads a public deck without a token once the session is over', async ({ page }) => {
  await page.goto(`/deck?id=${DECK_ID}`);
  await page.waitForFunction(() => 'mount' in window);
  await page.evaluate(() => Object.assign(window.account, { token: 'old', renewed: null }));
  await mount(page, { user: 'player' });
  await expect(page).toHaveTitle('Public 0 — Host');
  const deck = services.calls.filter((c) => c.url.pathname === `/api/decks/${DECK_ID}`).map((c) => c.authorization);
  expect(deck.slice(0, 2)).toEqual(['Bearer old', null]);
});

test('follows the options: base path, language, theme, density, stylesheet', async ({ page }) => {
  await page.route('**/night.css', (route) => route.fulfill({ contentType: 'text/css', body: ":host([data-theme='dark']) { --ac-bg: rgb(1, 2, 3); }" }));
  await open(page, '/app/decks', { basePath: '/app/', lang: 'en', theme: 'dark', density: 'touch', stylesheets: ['/night.css'] });
  await expect(page.getByRole('button', { name: 'New deck' }).first()).toBeVisible();
  const host = page.locator('ac-deckbuilder');
  await expect(host).toHaveAttribute('data-theme', 'dark');
  await expect(host).toHaveAttribute('data-density', 'touch');
  await expect.poll(() => host.evaluate((e) => getComputedStyle(e).getPropertyValue('--ac-control-md').trim())).toBe('44px');
  await page.evaluate(() => window.deckbuilder.update({ density: 'pointer' }));
  await expect(host).toHaveAttribute('data-density', 'pointer');
  await expect.poll(() => host.evaluate((e) => getComputedStyle(e).getPropertyValue('--ac-control-md').trim())).toBe('40px');
  await page.evaluate(() => window.deckbuilder.update({ density: 'touch' }));
  await expect(host).toHaveAttribute('data-density', 'touch');
  await expect.poll(() => host.evaluate((e) => getComputedStyle(e).getPropertyValue('--ac-control-md').trim())).toBe('44px');
  expect(await host.evaluate((e) => getComputedStyle(e).getPropertyValue('--ac-bg'))).toBe('rgb(1, 2, 3)');
  await page.locator('ac-deck-card a').first().click();
  await expect(page).toHaveURL(new RegExp(`/app/deck\\?id=${DECK_ID}$`));
});

test('shows the card images of the device first, and gives the others to keep', async ({ page }) => {
  await page.goto(`/deck?id=${DECK_ID}`);
  await page.waitForFunction(() => 'mount' in window);
  await page.evaluate(() => (window.art.device['OR_08_C'] = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='));
  const downloaded: string[] = [];
  page.on('request', (r) => {
    if (new URL(r.url()).hostname === 'cdn.test') downloaded.push(r.url());
  });
  await mount(page);
  await expect(page.locator('ac-card-art img[src^="data:"]').first()).toBeAttached();
  await expect.poll(() => page.evaluate(() => window.art.kept.length)).toBeGreaterThan(0);
  const { asked, kept } = await page.evaluate(() => window.art);
  expect(asked.some((url) => url.includes('OR_08_C'))).toBe(true);
  expect(kept.some((url) => url.includes('OR_08_C'))).toBe(false);
  expect(kept.every((url) => url.startsWith('https://cdn.test/'))).toBe(true);
  expect(downloaded.some((url) => url.includes(UNIQUE))).toBe(false);
});

test('leaves nothing after destroy(), and starts again', async ({ page }) => {
  await open(page, '/decks');
  await expect(cards(page).first()).toBeVisible();
  await page.evaluate(() => window.deckbuilder.destroy());
  await expect(page.locator('ac-deckbuilder')).toHaveCount(0);
  const before = services.calls.length;
  await page.evaluate(() => {
    history.pushState(null, '', '/elsewhere');
    dispatchEvent(new PopStateEvent('popstate'));
    document.querySelector('main')!.scrollTo(0, 100);
  });
  await page.evaluate(() => history.pushState(null, '', '/decks'));
  await mount(page);
  await expect(cards(page).first()).toBeVisible();
  await expect(page.locator('ac-deckbuilder')).toHaveCount(1);
  expect(services.calls.length).toBeGreaterThan(before);
  // The document still has one stylesheet of the deck builder.
  await expect(page.locator('link[href*="document.css"]')).toHaveCount(1);
});
