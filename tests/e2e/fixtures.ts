import { test as base, expect, type Page, type TestInfo } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export { expect };
export type { Page };

/** Keycloak users of docker/stack/players-realm.json. */
export const USERS = {
  alice: { username: 'alice', password: 'TestPassword1234', pseudo: 'Alice' },
  bob: { username: 'bob', password: 'TestPassword1234', pseudo: 'Bob' },
} as const;


export const test = base.extend<{ compact: boolean }>({
  // The cookie banner (Bootstrap modal) would cover the page on the first visit.
  context: async ({ context, baseURL }, use) => {
    await context.addCookies([{ name: 'alteredcore_consent', value: '1', url: baseURL! }]);
    await use(context);
  },
  compact: async ({ viewport }, use) => {
    await use((viewport?.width ?? 1440) < 768);
  },
});

/** Signs in through the site's Keycloak login (auth-code flow, server-side token exchange). */
export async function login(page: Page, user: keyof typeof USERS = 'alice', returnTo = '/pages/index'): Promise<void> {
  const { username, password } = USERS[user];
  await page.goto(`/auth/keycloak-login?return=${encodeURIComponent(returnTo)}`);
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  await page.locator('#kc-login').click();
  await page.waitForURL((url) => !url.pathname.includes('/realms/') && !url.pathname.includes('/auth/'));
}

/**
 * Cookie of « Beta Deckbuilder » (AC_BETA_COOKIE, includes/plugins.php): on by default (the decks pages are
 * Re:Builder's), '0' when turned off.
 */
export const BETA_COOKIE = 'ac_beta';

/** Turns « Beta Deckbuilder » on (the default: no cookie) or off (cookie '0') in this browser, as the account menu does. */
export async function setBeta(page: Page, on: boolean): Promise<void> {
  if (on) await page.context().clearCookies({ name: BETA_COOKIE });
  else await page.context().addCookies([{ name: BETA_COOKIE, value: '0', url: test.info().project.use.baseURL! }]);
}

/** CSRF token of the current page (window.AlteredCore on SPA pages). */
export async function csrfOf(page: Page): Promise<string> {
  return page.evaluate(() => (window as unknown as { AlteredCore: { csrf: string } }).AlteredCore.csrf);
}

/**
 * Named screenshot, attached to the report and, with E2E_EVIDENCE_DIR, written as
 * `<dir>/<project>-<name>.png` so reviewers get stable file names.
 */
export async function evidence(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  // Card art loads lazily and fades in: capture the settled page. Bounded: a page that keeps fetching (infinite scroll,
  // polling) never goes idle, and the test's own timeout would end it here.
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
  await page.waitForTimeout(400);
  const body = await page.screenshot({ fullPage: false });
  await testInfo.attach(name, { body, contentType: 'image/png' });
  const dir = process.env['E2E_EVIDENCE_DIR'];
  if (dir) {
    mkdirSync(dir, { recursive: true });
    await page.screenshot({ path: join(dir, `${testInfo.project.name}-${name}.png`), fullPage: false });
  }
}
