// Hidden creatures: a creature on its page, a click that counts (server side when signed in), a spot that only counts
// once its page was shown, the event and link triggers. Runs against the test spots of fixtures.php (the real ones live
// in the admin), created by the stack when AC_STACK_SEED=1; skipped otherwise.
import { createServerDeck } from '../../../frontend/e2e/rebuilder/decks';
import { csrfOf, evidence, expect, login, setBeta, test, type Page } from '../../../tests/e2e/fixtures';

/** Test spots (fixtures.php): their pages and triggers. */
const LOAD_PAGE = '/pages/news?lang=fr'; // e2e-load, code E2E-CODE
const EVENT_PAGE = '/pages/privacy?lang=fr'; // e2e-event: event « e2e »; e2e-link: link to https://example.test
const FIND = '/api/hidden-creatures/find';
const STATE = '/api/hidden-creatures/state';
const NAME = 'Créature E2E';

/** Skips the test when test spots are missing on this stack. */
async function skipWithoutFixtures(page: Page): Promise<void> {
  const hasLoadFixture = await page.evaluate(async (stateUrl) => {
    const r = await fetch(`${stateUrl}?page=news`, { credentials: 'same-origin' });
    if (!r.ok) return false;
    const data = (await r.json()) as { spots?: { id: string }[] };
    return (data.spots ?? []).some((s) => s.id === 'e2e-load');
  }, STATE);
  test.skip(!hasLoadFixture, 'hidden-creatures or its e2e fixtures are not on this stack');
}

/** The creature of the page: an <img> in <cotton-fall>'s shadow DOM. Clicked by event, it never stops moving. */
const creature = (page: Page) => page.locator('cotton-fall img.ball');

type Reply = { code: string | null; new?: boolean; found?: string[] };

async function clickCreature(page: Page, afterClick?: () => Promise<void>): Promise<Reply> {
  let resolveReply!: (reply: { status: number; body: string }) => void;
  const replyPromise = new Promise<{ status: number; body: string }>((resolve) => {
    resolveReply = resolve;
  });
  const pattern = `**${FIND}`;
  await page.route(pattern, async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue();
      return;
    }
    const res = await route.fetch();
    const status = res.status();
    const body = await res.text();
    await route.fulfill({ response: res, body });
    resolveReply({ status, body });
  });
  try {
    await creature(page).first().dispatchEvent('click');
    if (afterClick) await afterClick();
    const { status, body } = await replyPromise;
    expect(status).toBe(200);
    return JSON.parse(body) as Reply;
  } finally {
    await page.unroute(pattern);
  }
}

test('a visitor finds a creature, counted in their browser, with the spot\'s code', async ({ page }, testInfo) => {
  await page.goto(LOAD_PAGE);
  await skipWithoutFixtures(page);
  await expect(creature(page)).toHaveCount(1);
  const normal = await creature(page).getAttribute('src');

  // Check the temporary click-image swap right after click (cotton-fall reverts after 800 ms).
  const reply = await clickCreature(page, async () => {
    await expect(creature(page)).not.toHaveAttribute('src', normal!);
  });
  expect(reply).toEqual({ code: 'E2E-CODE' });
  const toast = page.locator('.ac-toast');
  await expect(toast).toContainText(new RegExp(`^Trouvé : ${NAME} ! 1/\\d+ · Code : E2E-CODE Connecte-toi`));
  await expect(toast.getByRole('button', { name: 'Copier' })).toBeVisible();
  await evidence(page, testInfo, 'hidden-creatures-found');

  // Again on the next visit: already found, same count.
  await page.reload();
  await expect(creature(page)).toHaveCount(1);
  await clickCreature(page);
  await expect(toast).toContainText(new RegExp(`^${NAME}, déjà trouvé \\(1/\\d+\\)`));
});

test('a spot only counts once its page was shown', async ({ page }) => {
  await page.goto(LOAD_PAGE);
  await skipWithoutFixtures(page);
  const csrf = await csrfOf(page);
  const status = await page.evaluate(async ([url, token]) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token },
      body: JSON.stringify({ spot: 'e2e-test-hand' }),
    });
    return res.status;
  }, [FIND, csrf] as const);
  expect(status).toBe(409);
});

test('an event spot: the creature crosses the screen when the page sends the event', async ({ page }) => {
  const privacyState = page.waitForResponse((r) => r.url().includes(`${STATE}?page=privacy`) && r.ok());
  await page.goto(EVENT_PAGE);
  await skipWithoutFixtures(page);
  await privacyState;
  await expect(creature(page)).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('ac-hidden-spot', { detail: 'e2e' })));
  await expect(creature(page)).toHaveCount(1);
});

test('a link spot: the creature is there when the visitor comes back from the site', async ({ page, context }) => {
  await context.route('https://example.test/**', (route) => route.fulfill({ contentType: 'text/html', body: '<p>Elsewhere</p>' }));
  const privacyState = page.waitForResponse((r) => r.url().includes(`${STATE}?page=privacy`) && r.ok());
  await page.goto(EVENT_PAGE);
  await skipWithoutFixtures(page);
  await privacyState;
  const addLink = (target: string) => page.evaluate((t) => {
    const a = Object.assign(document.createElement('a'), { href: 'https://example.test/', textContent: 'Elsewhere', target: t });
    a.id = 'e2e-link';
    document.body.append(a);
  }, target);

  // Same tab: on the site again, back from the other one.
  await addLink('');
  await page.locator('#e2e-link').dispatchEvent('click');
  await page.waitForURL('https://example.test/');
  await page.goBack();
  await expect(creature(page)).toHaveCount(1);
  // Released once: not on the next page.
  const revisitState = page.waitForResponse((r) => r.url().includes(`${STATE}?page=privacy`) && r.ok());
  await page.goto(EVENT_PAGE);
  await revisitState;
  await expect(creature(page)).toHaveCount(0);

  // A new tab: right away on the page the visitor left.
  await addLink('_blank');
  const popup = page.waitForEvent('popup');
  await page.locator('#e2e-link').dispatchEvent('click');
  await (await popup).close();
  await expect(creature(page)).toHaveCount(1);
});

test('a signed-in player finds the Test hand creature, then another: recorded on the account', async ({ page, compact }) => {
  await setBeta(page, true);
  await login(page, 'alice', LOAD_PAGE);
  await skipWithoutFixtures(page);
  const id = await page.goto('/pages/decks?lang=fr').then(() => createServerDeck(page, `E2E creatures ${Date.now()}`));

  // Not there before the tab opens.
  await page.goto(`/pages/deck?id=${id}`);
  await expect(page.locator('app-deck-page')).toBeVisible();
  await expect(creature(page)).toHaveCount(0);
  if (compact) await page.getByRole('navigation', { name: 'Consultation du deck' }).getByRole('link', { name: 'Main' }).click();
  else await page.getByRole('tab', { name: 'Main de départ' }).click();
  await expect(creature(page)).toHaveCount(1);
  const fromTestHand = await clickCreature(page);
  expect(fromTestHand.found).toContain('e2e-test-hand');

  await page.goto(LOAD_PAGE);
  await expect(creature(page)).toHaveCount(1);
  const fromNews = await clickCreature(page);
  expect(fromNews.found).toEqual(expect.arrayContaining(['e2e-load', 'e2e-test-hand']));
  const total = await page.evaluate(async (stateUrl) => {
    const r = await fetch(`${stateUrl}?page=news`, { credentials: 'same-origin' });
    const data = (await r.json()) as { totalSpots?: number };
    return data.totalSpots ?? 0;
  }, STATE);
  await expect(page.locator('.ac-toast__message')).toHaveText(new RegExp(`${fromNews.found!.length}/${total}\\)? · Code : E2E-CODE$`));
});
