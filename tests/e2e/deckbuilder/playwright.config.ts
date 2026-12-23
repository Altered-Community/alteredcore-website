import { defineConfig, devices } from '@playwright/test';

/**
 * The deck builder's package (`frontend/src/deckbuilder`) in a page that is not the site, without the stack: the
 * services answer from `services.ts`. After `npm run deck-builder:package` in `frontend/`:
 * `npm run deck-builder` in `tests/e2e/`.
 */
const CI = !!process.env['CI'];

export default defineConfig({
  testDir: __dirname,
  outputDir: '../test-results/deckbuilder',
  timeout: 30_000,
  expect: { timeout: CI ? 15_000 : 5_000 },
  fullyParallel: true,
  workers: CI ? 2 : 3,
  retries: CI ? 1 : 0,
  forbidOnly: CI,
  reporter: CI ? [['list'], ['github']] : [['list']],
  webServer: { command: 'node serve.mjs', cwd: __dirname, port: 4390, reuseExistingServer: false },
  use: { baseURL: 'http://localhost:4390', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'], browserName: 'chromium', viewport: { width: 390, height: 844 } } },
  ],
});
