import { defineConfig, devices } from '@playwright/test';
import { join, resolve } from 'node:path';

/**
 * Shell and feature end-to-end tests, run against the full stack (docker-compose.stack.yml):
 *   tests/e2e/*.spec.ts                            the shell (routing, host contract, session token)
 *   features/<id>/e2e/*.spec.ts, frontend/e2e/     each module, discovered by convention
 * Module specs import `test` / `expect` from tests/e2e/fixtures.ts (one Playwright install).
 *
 * E2E_BASE_URL (default http://localhost:8080) · E2E_EVIDENCE_DIR: named screenshots for review.
 */
const ROOT = resolve(__dirname, '../..');
const BASE_URL = process.env['E2E_BASE_URL'] ?? 'http://localhost:8080';
const IS_LOCAL_HTTPS = (() => {
  try {
    const u = new URL(BASE_URL);
    const h = u.hostname.toLowerCase();
    return (
      u.protocol === 'https:' &&
      (h === 'localhost' || h === '127.0.0.1' || h === 'altered.local.gd' || h.endsWith('.altered.local.gd'))
    );
  } catch {
    return false;
  }
})();
const escape = (path: string) => path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export default defineConfig({
  testDir: ROOT,
  testMatch: ['tests/e2e/**/*.spec.ts', 'features/*/e2e/**/*.spec.ts', 'frontend/e2e/**/*.spec.ts'],
  // <root>/.claude/worktrees: other checkouts of the repo (agent worktrees), with their own specs. Matched from this
  // checkout's root only, so that a run from inside a worktree still finds its own specs.
  // tests/e2e/deckbuilder: the deck builder's package, with its own configuration.
  testIgnore: ['**/node_modules/**', '**/tests/e2e/deckbuilder/**', new RegExp(`^${escape(join(ROOT, '.claude'))}[\\\\/]`)],
  outputDir: './test-results',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: true,
  workers: process.env['CI'] ? 2 : 3,
  retries: process.env['CI'] ? 1 : 0,
  forbidOnly: !!process.env['CI'],
  reporter: process.env['CI']
    ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }], ['github']]
    : [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: BASE_URL,
    ignoreHTTPSErrors: IS_LOCAL_HTTPS,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    {
      name: 'mobile',
      // On the CI, mobile replays only the tests tagged @mobile: those that drive the compact interface (bottom
      // navigation, sheets, app bar, touch sizes). The others check logic that does not depend on the width.
      // Locally every test runs on both: pr-screenshots.mjs pairs each desktop evidence with its mobile one.
      grep: process.env['CI'] ? /@mobile/ : undefined,
      use: { ...devices['Pixel 7'], browserName: 'chromium', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 },
    },
  ],
});
