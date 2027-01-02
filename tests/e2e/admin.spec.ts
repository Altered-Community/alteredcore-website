import type { Cookie } from '@playwright/test';
import { expect, test, type Page } from './fixtures';

const DESTRUCTIVE_OR_SPECIAL_LINK = /(delete|logout|remove|reset|download|export|suggest=)/i;

const ALLOWED_DANGER_BANNER_URLS: RegExp[] = [
  /^\/admin\/feature\?section=cardref-index&build=2(?:&|$)/,
];

/** Exact slugs from includes/features-manifest.json and features/card-referential/app/src/app/core/admin-nav.service.ts. */
const CARDREF_SECTIONS = [
  'cardref-cards',
  'cardref-effects',
  'cardref-catalog',
  'cardref-lore',
  'cardref-rulings',
  'cardref-history',
  'cardref-releases',
  'cardref-index',
  'cardref-formats',
  'cardref-banlists',
] as const;

type CardrefSection = (typeof CARDREF_SECTIONS)[number];

const CARDREF_SECTION_SET = new Set<string>(CARDREF_SECTIONS);

const STRUCTURAL_QUERY_KEYS = new Set([
  'section',
  'tab',
  'new',
  'unresolved',
  'format',
  'view',
  'action',
  'type',
]);

const VARIABLE_QUERY_KEYS = new Set([
  'family',
  'id',
  'print',
  'build',
  'page',
  'p',
  'offset',
  'q',
  'search',
  'ref',
  'slug',
  'lang',
  'list',
  'change',
  'batch',
  'release',
  'entityKey',
]);

const NON_HTML_PUBLIC_EXT = /\.(png|jpe?g|gif|webp|svg|ico|pdf|zip|json|xml|csv|txt|css|js|woff2?)$/i;

interface CardrefHeaderExpectation {
  section: CardrefSection;
  expectHistory: boolean;
  expectReleases: boolean;
}

const CARDREF_HEADER_MATRIX: readonly CardrefHeaderExpectation[] = [
  { section: 'cardref-cards', expectHistory: true, expectReleases: true },
  { section: 'cardref-effects', expectHistory: true, expectReleases: true },
  { section: 'cardref-catalog', expectHistory: true, expectReleases: true },
  { section: 'cardref-lore', expectHistory: true, expectReleases: true },
  { section: 'cardref-rulings', expectHistory: true, expectReleases: true },
  { section: 'cardref-history', expectHistory: false, expectReleases: true },
  { section: 'cardref-releases', expectHistory: true, expectReleases: false },
  { section: 'cardref-index', expectHistory: false, expectReleases: true },
  { section: 'cardref-formats', expectHistory: true, expectReleases: true },
  { section: 'cardref-banlists', expectHistory: true, expectReleases: true },
];

function stripScriptsAndStyles(html: string): string {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '');
}

function extractAdminMainHtml(html: string): string {
  const startMatch = /<div\b[^>]*\bclass\s*=\s*["'][^"']*\badmin-main\b[^"']*["'][^>]*>/i.exec(html);
  const startIdx = startMatch ? startMatch.index : Math.max(0, html.indexOf('admin-main'));
  const endMarker = '</div><!-- /.admin-main -->';
  const endIdx = html.indexOf(endMarker, startIdx);
  const slice = endIdx > startIdx ? html.slice(startIdx, endIdx) : html.slice(startIdx);
  return stripScriptsAndStyles(slice);
}

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'");
}

function extractMainHrefs(html: string): string[] {
  const mainHtml = extractAdminMainHtml(html);
  const hrefs: string[] = [];
  const re = /<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(mainHtml)) !== null) {
    const raw = (m[1] ?? m[2] ?? '').trim();
    if (raw) hrefs.push(decodeHtmlEntities(raw));
  }
  return hrefs;
}

function assertCleanAdminHtml(url: string, status: number, finalUrl: string, html: string): void {
  expect(status, `HTTP status for ${url}`).toBe(200);
  expect(finalUrl, `Redirected to login for ${url}`).not.toMatch(/\/admin\/login|\/auth\//);
  expect(html, `Missing .admin-main on ${url}`).toContain('admin-main');
  expect(html, `Access denied on ${url}`).not.toContain('Access denied — you do not have permission');
  expect(html, `PHP error tag on ${url}`).not.toMatch(/<b>(?:Fatal error|Parse error|Warning|Notice|Deprecated)<\/b>:/i);
  expect(html, `PHP uncaught/fatal on ${url}`).not.toMatch(/\b(Fatal error|Parse error|Uncaught [A-Za-z]+Error|Call to undefined)\b/i);
}

function assertNoUnexpectedDangerBanner(url: string, html: string): void {
  if (ALLOWED_DANGER_BANNER_URLS.some((re) => re.test(url))) {
    return;
  }
  const mainHtml = extractAdminMainHtml(html);
  const match = /<[^>]*\bclass\s*=\s*["'][^"']*\b(?:ac-notice--danger|alert-danger)\b[^"']*["'][^>]*>([\s\S]{0,240})/i.exec(
    mainHtml,
  );
  if (match) {
    const snippet = match[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    expect(match, `Unexpected danger banner on ${url}: "${snippet}"`).toBeNull();
  }
}

function assertCleanPublicResponse(
  url: string,
  status: number,
  finalUrl: string,
  contentType: string,
  body: string,
): void {
  expect(status, `HTTP status for public link ${url}`).toBe(200);
  expect(finalUrl, `Unexpected auth/login error redirect for ${url}`).not.toMatch(/\/admin\/login|\/auth\/.*error/i);
  if (contentType.toLowerCase().includes('text/html')) {
    expect(body, `PHP error tag on ${url}`).not.toMatch(/<b>(?:Fatal error|Parse error|Warning|Notice|Deprecated)<\/b>:/i);
    expect(body, `PHP uncaught/fatal on ${url}`).not.toMatch(/\b(Fatal error|Parse error|Uncaught [A-Za-z]+Error|Call to undefined)\b/i);
    expect(body, `404 title on ${url}`).not.toMatch(/<title>[^<]*\b404\b[^<]*<\/title>/i);
    expect(body, `Page introuvable on ${url}`).not.toContain('Page introuvable');
  }
}

function normalizeSameOriginPath(rawHref: string, baseOrigin: string, currentPath = '/admin/'): string | null {
  const trimmed = rawHref.trim();
  if (
    !trimmed ||
    trimmed.startsWith('#') ||
    /^javascript:/i.test(trimmed) ||
    /^mailto:/i.test(trimmed) ||
    /^tel:/i.test(trimmed)
  ) {
    return null;
  }
  try {
    const contextUrl = new URL(currentPath, baseOrigin);
    const u = new URL(trimmed, contextUrl);
    if (u.origin !== baseOrigin) return null;
    u.hash = '';
    return `${u.pathname}${u.search}`;
  } catch {
    return null;
  }
}

function normalizeAdminPath(rawHref: string, baseOrigin: string, currentPath = '/admin/'): string | null {
  const norm = normalizeSameOriginPath(rawHref, baseOrigin, currentPath);
  if (!norm || !norm.startsWith('/admin')) return null;
  return norm;
}

function isCardrefUrl(pathWithQuery: string, baseOrigin = 'http://localhost'): boolean {
  try {
    const u = new URL(pathWithQuery, baseOrigin);
    if (!u.pathname.endsWith('/admin/feature')) return false;
    return CARDREF_SECTION_SET.has(u.searchParams.get('section') ?? '');
  } catch {
    return false;
  }
}

function routeSignature(pathWithQuery: string): string {
  const u = new URL(pathWithQuery, 'http://localhost');
  const keys = [...new Set(u.searchParams.keys())].sort();
  const parts = keys.map((k) => {
    if (STRUCTURAL_QUERY_KEYS.has(k)) return `${k}=${u.searchParams.get(k) ?? ''}`;
    if (VARIABLE_QUERY_KEYS.has(k)) return `${k}=*`;
    const vals = u.searchParams.getAll(k);
    return vals.every((v) => /^\d+$/.test(v)) ? `${k}=*` : `${k}=${vals[0] ?? ''}`;
  });
  return `${u.pathname}${parts.length ? `?${parts.join('&')}` : ''}`;
}

async function collectSidebarAdminLinks(page: Page): Promise<string[]> {
  const baseOrigin = new URL(page.url()).origin;
  const hrefs = await page.locator('.admin-sidebar nav a[href]').evaluateAll((els) =>
    els.map((el) => el.getAttribute('href') ?? '').filter(Boolean),
  );
  const seen = new Set<string>();
  for (const h of hrefs) {
    const norm = normalizeAdminPath(h, baseOrigin);
    if (norm && !DESTRUCTIVE_OR_SPECIAL_LINK.test(norm)) seen.add(norm);
  }
  return [...seen];
}

/**
 * Waits for the card-referential Angular SPA mounted inside the open Shadow DOM
 * (`spa-host.js` attaches `el.attachShadow({ mode: 'open' })` on `[data-ac-plugin="card-referential"]`).
 * Playwright CSS locators pierce open Shadow DOM automatically.
 */
async function waitForCardrefSpa(page: Page, expectConfigured: boolean): Promise<void> {
  await expect(page.locator('[data-ac-plugin="card-referential"]')).toBeVisible();
  await expect(page.locator('ac-cardref-admin')).toBeAttached();
  await expect(page.locator('ac-cardref-admin .cr-admin-root')).toBeVisible();
  // Shell-level context loading skeleton finishes first.
  await expect(page.locator('ac-cardref-admin > .cr-admin-root > .ac-stack[aria-busy="true"]')).toHaveCount(0);
  if (expectConfigured) {
    await expect(page.locator('ac-cardref-admin .ac-page-header')).toBeVisible();
  }
  // Wait for section-level initial skeletons to settle.
  await expect(page.locator('ac-cardref-admin [aria-busy="true"]')).toHaveCount(0);
}

/** Collects links rendered inside the open Shadow DOM of the card-referential SPA. */
async function collectShadowHrefs(page: Page): Promise<string[]> {
  return page.locator('[data-ac-plugin="card-referential"] a[href]').evaluateAll((els) =>
    els.map((el) => el.getAttribute('href') ?? '').filter(Boolean),
  );
}

async function assertUnifiedHeader(page: Page, expected: CardrefHeaderExpectation): Promise<void> {
  const title = page.locator('ac-cardref-admin .ac-page-header .ac-page-header__title');
  await expect(title, `Missing header title on ${expected.section}`).toBeVisible();
  expect((await title.innerText()).trim().length, `Empty header title on ${expected.section}`).toBeGreaterThan(0);

  const headerActions = page.locator('ac-cardref-admin .ac-page-header ac-referential-header-actions');
  await expect(headerActions, `Missing ac-referential-header-actions on ${expected.section}`).toHaveCount(1);

  const actionClasses = await headerActions.locator('a, button').evaluateAll((els) =>
    els.map((el) => ({
      tag: el.tagName,
      text: (el.textContent ?? '').trim(),
      hasSm: el.classList.contains('ac-button--sm'),
    })),
  );
  for (const act of actionClasses) {
    expect(act.hasSm, `Header action "${act.text}" (${act.tag}) on ${expected.section} missing .ac-button--sm`).toBe(
      true,
    );
  }

  const historyLink = headerActions.locator('a[href*="section=cardref-history"]');
  const releasesLink = headerActions.locator('a[href*="section=cardref-releases"]');
  await expect(historyLink, `Unexpected History link count on ${expected.section}`).toHaveCount(
    expected.expectHistory ? 1 : 0,
  );
  await expect(releasesLink, `Unexpected Releases link count on ${expected.section}`).toHaveCount(
    expected.expectReleases ? 1 : 0,
  );
}

function attachRuntimeErrorTracker(page: Page, baseOrigin: string) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const httpErrors: string[] = [];

  const isExternalImageAsset = (rawUrl: string): boolean => {
    try {
      const u = new URL(rawUrl);
      return u.origin !== baseOrigin && /\.(png|jpe?g|webp|gif|svg)$/i.test(u.pathname);
    } catch {
      return false;
    }
  };

  // Prints without uploaded raw artwork return an expected 404 probe handled by the card-preview placeholder.
  const isSourceArtPath = (rawUrl: string): boolean => {
    try {
      const u = new URL(rawUrl);
      return /\/p?api\/card-referential\/source-art$/i.test(u.pathname);
    } catch {
      return false;
    }
  };

  page.on('pageerror', (err) => {
    pageErrors.push(`${page.url()}: ${err.message}`);
  });
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const locUrl = msg.location().url ?? '';
    const text = msg.text();
    // Card forge probes external CDN image variants and optional source-art that may not exist yet.
    if (locUrl && isExternalImageAsset(locUrl)) return;
    if (locUrl && isSourceArtPath(locUrl) && /\b404\b/.test(text)) return;
    consoleErrors.push(`${page.url()}: ${text}${locUrl ? ` (${locUrl})` : ''}`);
  });
  page.on('response', (res) => {
    const status = res.status();
    if (status < 400) return;
    const reqUrl = res.url();
    if (isExternalImageAsset(reqUrl)) return;
    if (status === 404 && isSourceArtPath(reqUrl)) return;
    try {
      const u = new URL(reqUrl);
      if (u.origin === baseOrigin || u.pathname.includes('/api/card-referential/') || u.pathname.includes('/papi/card-referential/')) {
        httpErrors.push(`${status} ${reqUrl} (on ${page.url()})`);
      }
    } catch {
      // Ignore unparseable URLs.
    }
  });

  return {
    assertClean(label: string) {
      expect(pageErrors, `Uncaught pageerrors (${label}): ${pageErrors.join(' | ')}`).toEqual([]);
      expect(consoleErrors, `Console errors (${label}): ${consoleErrors.join(' | ')}`).toEqual([]);
      expect(httpErrors, `HTTP >= 400 errors (${label}): ${httpErrors.join(' | ')}`).toEqual([]);
    },
  };
}

test.describe('Admin · tabs, internal links & Referential', () => {
  test.describe.configure({ mode: 'serial' });
  test.setTimeout(300_000);

  let authCookies: Cookie[] = [];
  let cardApiConfigured = false;
  let representativeAdminSubpages: string[] = [];
  let representativePublicLinks: string[] = [];

  test.beforeAll(async ({ browser, baseURL }) => {
    const storageStatePath = process.env['E2E_STORAGE_STATE'];
    const ctx = await browser.newContext(
      storageStatePath ? { baseURL, storageState: storageStatePath } : { baseURL },
    );
    try {
      await ctx.addCookies([{ name: 'alteredcore_consent', value: '1', url: baseURL! }]);
      if (!storageStatePath) {
        // Start the session and fetch CSRF via JSON API directly so no background SPA request races session_regenerate_id(true) under session.use_strict_mode=1.
        const bootRes = await ctx.request.get('/api/v1/site/bootstrap', {
          headers: { Accept: 'application/json' },
        });
        expect(bootRes.status(), 'Bootstrap CSRF fetch failed').toBe(200);
        const { csrf } = (await bootRes.json()) as { csrf?: string };
        expect(csrf, 'Bootstrap response missing CSRF token').toBeTruthy();
        const res = await ctx.request.post('/auth/local-login', {
          headers: { Accept: 'application/json', 'X-CSRF-Token': csrf! },
          data: { identifier: 'admin', password: 'admin' },
        });
        expect(res.status(), 'Seeded local super-admin login failed').toBe(200);
      }
      const p = await ctx.newPage();
      await p.goto('/admin/');
      await expect(p.locator('.admin-sidebar nav')).toBeVisible();

      // Query the SPA context endpoint instead of scanning SSR HTML (SPA no longer embeds CARDAPI_URL text in SSR).
      const cardrefCtxRes = await p.request.get('/api/card-referential/context', {
        headers: { Accept: 'application/json' },
      });
      expect(cardrefCtxRes.status(), '/api/card-referential/context should return 200').toBe(200);
      const cardrefCtx = (await cardrefCtxRes.json()) as { configured?: boolean };
      cardApiConfigured = Boolean(cardrefCtx.configured);

      authCookies = await ctx.cookies();
    } finally {
      await ctx.close();
    }
  });

  test.beforeEach(async ({ page }) => {
    await page.context().addCookies(authCookies);
  });

  test('visits every sidebar navigation tab cleanly without PHP or JS errors', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(`${page.url()}: ${err.message}`));

    await page.goto('/admin/');
    await expect(page.locator('.admin-sidebar nav')).toBeVisible();

    const sidebarLinks = await collectSidebarAdminLinks(page);
    expect(sidebarLinks.length).toBeGreaterThanOrEqual(15);
    for (const expected of ['/admin/features', ...CARDREF_SECTIONS.map((s) => `/admin/feature?section=${s}`)]) {
      expect(sidebarLinks, `Sidebar missing ${expected}`).toContain(expected);
    }

    for (const url of sidebarLinks) {
      const res = await page.goto(url, { waitUntil: 'domcontentloaded' });
      expect(res, `No response for ${url}`).toBeTruthy();
      await expect(page.locator('.admin-main')).toBeVisible();
      const html = await page.content();
      assertCleanAdminHtml(url, res!.status(), page.url(), html);
      assertNoUnexpectedDangerBanner(url, html);
      const legacyLinks = await page
        .locator(
          '.admin-main a[href*="/admin/plugin-page"], .admin-main a[href$="/admin/plugins"], .admin-main a[href*="/admin/plugins?"]',
        )
        .count();
      expect(legacyLinks, `Legacy /admin/plugin* link on ${url}`).toBe(0);
    }

    expect(pageErrors, `Uncaught JS errors: ${pageErrors.join(' | ')}`).toEqual([]);
  });

  test('BFS-crawls multi-depth internal /admin links (including Shadow DOM SPA) and verifies public links', async ({
    page,
  }) => {
    await page.goto('/admin/');
    const baseOrigin = new URL(page.url()).origin;
    const sidebarLinks = await collectSidebarAdminLinks(page);

    const MAX_DEPTH = 4;
    const MAX_DEEP_PER_SIG = 2;
    const MAX_TOTAL_ADMIN = 120;
    const MAX_BROWSER_SPA_VISITS = 15;

    const visitedAdmin = new Map<string, number>();
    const deepSigCounts = new Map<string, number>();
    const spaDepth2SigCounts = new Map<string, number>();
    const probedCardrefSsrSigs = new Set<string>();
    const discoveredPublic = new Set<string>();
    const queue: Array<{ url: string; depth: number }> = [];
    let browserSpaVisits = 0;

    for (const url of sidebarLinks) {
      visitedAdmin.set(url, 1);
      queue.push({ url, depth: 1 });
    }

    while (queue.length > 0) {
      const { url, depth } = queue.shift()!;
      const sig = routeSignature(url);
      let hrefs: string[] = [];

      const isCardref = isCardrefUrl(url, baseOrigin);
      const shouldHydrateSpa =
        cardApiConfigured &&
        isCardref &&
        browserSpaVisits < MAX_BROWSER_SPA_VISITS &&
        (depth === 1 || (depth === 2 && (spaDepth2SigCounts.get(sig) ?? 0) < 1));

      if (shouldHydrateSpa) {
        browserSpaVisits += 1;
        if (depth === 2) {
          spaDepth2SigCounts.set(sig, (spaDepth2SigCounts.get(sig) ?? 0) + 1);
        }
        const navRes = await page.goto(url, { waitUntil: 'domcontentloaded' });
        expect(navRes, `No response for ${url}`).toBeTruthy();
        await waitForCardrefSpa(page, true);
        const html = await page.content();
        assertCleanAdminHtml(url, navRes!.status(), page.url(), html);
        assertNoUnexpectedDangerBanner(url, html);
        hrefs = [...extractMainHrefs(html), ...(await collectShadowHrefs(page))];
      } else if (isCardref && probedCardrefSsrSigs.has(sig)) {
        // SSR HTML for a cardref-* section is identical across query variants already probed by sig.
        continue;
      } else {
        if (isCardref) probedCardrefSsrSigs.add(sig);
        const res = await page.request.get(url, { timeout: 15_000 });
        const html = await res.text();
        assertCleanAdminHtml(url, res.status(), res.url(), html);
        assertNoUnexpectedDangerBanner(url, html);
        hrefs = extractMainHrefs(html);
      }

      for (const h of hrefs) {
        expect(h, `Legacy /admin/plugin-page link inside ${url}`).not.toContain('/admin/plugin-page');
        expect(h, `Legacy /admin/plugins link inside ${url}`).not.toMatch(/\/admin\/plugins(?:\b|$)/);

        const norm = normalizeSameOriginPath(h, baseOrigin, url);
        if (!norm || DESTRUCTIVE_OR_SPECIAL_LINK.test(norm)) continue;

        if (!norm.startsWith('/admin')) {
          discoveredPublic.add(norm);
          continue;
        }

        if (visitedAdmin.has(norm)) continue;
        const nextDepth = depth + 1;
        if (nextDepth > MAX_DEPTH) continue;

        if (nextDepth >= 2) {
          if (nextDepth >= 3 && visitedAdmin.size >= MAX_TOTAL_ADMIN) continue;
          const depthSig = `${nextDepth}:${routeSignature(norm)}`;
          const count = deepSigCounts.get(depthSig) ?? 0;
          if (count >= MAX_DEEP_PER_SIG) continue;
          deepSigCounts.set(depthSig, count + 1);
        }

        visitedAdmin.set(norm, nextDepth);
        queue.push({ url: norm, depth: nextDepth });
      }
    }

    const depthCounts = new Map<number, number>();
    for (const d of visitedAdmin.values()) {
      depthCounts.set(d, (depthCounts.get(d) ?? 0) + 1);
    }
    const depth1 = depthCounts.get(1) ?? 0;
    const depth2 = depthCounts.get(2) ?? 0;
    const depth3Plus = [...depthCounts.entries()]
      .filter(([d]) => d >= 3)
      .reduce((acc, [, n]) => acc + n, 0);

    expect(depth2, 'Expected depth-2 /admin links').toBeGreaterThan(0);
    if (cardApiConfigured) {
      expect(depth3Plus, 'Expected depth-3+ /admin links').toBeGreaterThan(0);
    }

    const publicLinks = [...discoveredPublic];
    for (const pubUrl of publicLinks) {
      const res = await page.request.get(pubUrl);
      const contentType = res.headers()['content-type'] ?? '';
      const body =
        contentType.toLowerCase().includes('text/') || contentType.toLowerCase().includes('html')
          ? await res.text()
          : '';
      assertCleanPublicResponse(pubUrl, res.status(), res.url(), contentType, body);
    }

    // Collect one representative sub-page per distinct routeSignature for browser JS/UI verification in Test 3
    const bySig = new Map<string, string>();
    for (const [url, d] of visitedAdmin.entries()) {
      if (d < 2) continue;
      const sig = routeSignature(url);
      if (!bySig.has(sig)) bySig.set(sig, url);
    }
    representativeAdminSubpages = [...bySig.values()];

    const publicBySig = new Map<string, string>();
    for (const pubUrl of publicLinks) {
      const pathname = new URL(pubUrl, baseOrigin).pathname;
      if (NON_HTML_PUBLIC_EXT.test(pathname) || pathname.startsWith('/api/')) continue;
      const sig = routeSignature(pubUrl);
      if (!publicBySig.has(sig)) publicBySig.set(sig, pubUrl);
      if (publicBySig.size >= 15) break;
    }
    representativePublicLinks = [...publicBySig.values()];

    console.log(
      `[admin e2e] BFS verified: depth1=${depth1}, depth2=${depth2}, depth3+=${depth3Plus}, spaHydrated=${browserSpaVisits}, public=${publicLinks.length}`,
    );
  });

  test('renders representative admin sub-pages, sub-tabs, and public links in browser with zero JS errors', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(`${page.url()}: ${err.message}`));

    let adminTargets = representativeAdminSubpages;
    if (adminTargets.length === 0) {
      // Fallback if this test is run in isolation with -g
      await page.goto('/admin/');
      const baseOrigin = new URL(page.url()).origin;
      const sidebarLinks = await collectSidebarAdminLinks(page);
      const bySig = new Map<string, string>();
      for (const tabUrl of sidebarLinks.slice(0, 10)) {
        const res = await page.request.get(tabUrl);
        for (const h of extractMainHrefs(await res.text())) {
          const norm = normalizeAdminPath(h, baseOrigin, tabUrl);
          if (!norm || DESTRUCTIVE_OR_SPECIAL_LINK.test(norm)) continue;
          const sig = routeSignature(norm);
          if (!bySig.has(sig)) bySig.set(sig, norm);
        }
      }
      adminTargets = [...bySig.values()];
    }

    expect(adminTargets.length, 'Expected representative admin sub-pages to render').toBeGreaterThan(0);

    await page.goto('/admin/');
    const baseOrigin = new URL(page.url()).origin;

    for (const url of adminTargets) {
      const res = await page.goto(url, { waitUntil: 'domcontentloaded' });
      expect(res, `No response for ${url}`).toBeTruthy();
      await expect(page.locator('.admin-main')).toBeVisible();
      if (isCardrefUrl(url, baseOrigin)) {
        await waitForCardrefSpa(page, cardApiConfigured);
      }
      const html = await page.content();
      assertCleanAdminHtml(url, res!.status(), page.url(), html);
      assertNoUnexpectedDangerBanner(url, html);
    }

    const publicTargets = representativePublicLinks.length > 0 ? representativePublicLinks : ['/'];
    for (const pubUrl of publicTargets) {
      const res = await page.goto(pubUrl, { waitUntil: 'domcontentloaded' });
      expect(res, `No response for public route ${pubUrl}`).toBeTruthy();
      await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
      const html = await page.content();
      assertCleanPublicResponse(pubUrl, res!.status(), page.url(), res!.headers()['content-type'] ?? 'text/html', html);
    }

    expect(pageErrors, `Uncaught JS errors: ${pageErrors.join(' | ')}`).toEqual([]);
    console.log(
      `[admin e2e] Browser-rendered ${adminTargets.length} admin sub-pages and ${publicTargets.length} public pages with 0 JS pageerrors`,
    );
  });

  test('mounts card-referential Shadow DOM SPA cleanly when CardApi is unconfigured', async ({ page }) => {
    test.skip(cardApiConfigured, 'CardApi is configured in this stack; covered by full 10-section SPA test');
    await page.goto('/admin/');
    const baseOrigin = new URL(page.url()).origin;
    const tracker = attachRuntimeErrorTracker(page, baseOrigin);

    await page.goto('/admin/feature?section=cardref-cards', { waitUntil: 'domcontentloaded' });
    await waitForCardrefSpa(page, false);
    await expect(page.locator('ac-cardref-admin .ac-notice--warning')).toContainText('CARDAPI_URL');
    await expect(page.locator('ac-cardref-admin > .cr-admin-root > .ac-notice--danger')).toHaveCount(0);

    tracker.assertClean('unconfigured cardref SPA');
  });

  test('walks all 10 Referential sections inside Shadow DOM SPA with unified headers and read-only flows', async ({
    page,
  }) => {
    test.skip(!cardApiConfigured, 'CARDAPI_URL is not configured in this stack');
    await page.goto('/admin/');
    const baseOrigin = new URL(page.url()).origin;
    const tracker = attachRuntimeErrorTracker(page, baseOrigin);

    // Verify all 10 sections render cleanly with zero shell/section errors and unified header actions.
    for (const headerSpec of CARDREF_HEADER_MATRIX) {
      const url = `/admin/feature?section=${headerSpec.section}`;
      const res = await page.goto(url, { waitUntil: 'domcontentloaded' });
      expect(res, `No response for ${url}`).toBeTruthy();
      expect(res!.status(), `HTTP status for ${url}`).toBe(200);
      await waitForCardrefSpa(page, true);
      await expect(
        page.locator('ac-cardref-admin > .cr-admin-root > .ac-notice--danger'),
        `Shell error on ${headerSpec.section}`,
      ).toHaveCount(0);
      await assertUnifiedHeader(page, headerSpec);
    }

    // 1. cardref-cards: list/search, open first family into CardForge, deep-link &new=1 CreateFamily with first set selected
    await page.goto('/admin/feature?section=cardref-cards', { waitUntil: 'domcontentloaded' });
    await waitForCardrefSpa(page, true);
    await expect(page.locator('#cr-cards-q')).toBeVisible();
    await expect(page.locator('#cr-cards-type')).toBeVisible();
    const firstCardBtn = page.locator('ac-cards-section table.ac-table tbody tr button.cr-link-btn').first();
    if ((await firstCardBtn.count()) > 0) {
      await firstCardBtn.click();
      await expect(page.locator('ac-card-forge')).toBeVisible();
      await expect(page.locator('ac-cardref-admin [aria-busy="true"]')).toHaveCount(0);
      await expect(page.locator('ac-card-forge .ac-notice--danger')).toHaveCount(0);
      await expect(page.locator('ac-card-forge ac-card-preview')).toBeVisible();
      const variantChips = page.locator('ac-card-forge .cr-variant-bar .ac-chip');
      if ((await variantChips.count()) > 1) {
        await variantChips.nth(1).click();
        await expect(page.locator('ac-card-forge .ac-notice--danger')).toHaveCount(0);
      }
      const localeTabs = page.locator('ac-card-forge [role="tablist"] [role="tab"]');
      if ((await localeTabs.count()) > 1) {
        await localeTabs.nth(1).click();
        await expect(localeTabs.nth(1)).toHaveAttribute('aria-selected', 'true');
      }
    }

    await page.goto('/admin/feature?section=cardref-cards&new=1', { waitUntil: 'domcontentloaded' });
    await waitForCardrefSpa(page, true);
    await expect(page.locator('ac-create-family')).toBeVisible();
    const setSelect = page.locator('#cr-new-set');
    await expect(setSelect).toBeVisible();
    await expect.poll(async () => setSelect.locator('option').count()).toBeGreaterThan(0);
    const firstSetValue = await setSelect.locator('option').first().getAttribute('value');
    expect(firstSetValue, 'Expected first set option in CreateFamily to have a non-empty value').toBeTruthy();
    await expect(setSelect, 'CreateFamily should preselect the first set option').toHaveValue(firstSetValue!);
    await expect(page.locator('ac-create-family ac-card-preview')).toBeVisible();

    // 2. cardref-effects: filters + open first fragment read-only
    await page.goto('/admin/feature?section=cardref-effects', { waitUntil: 'domcontentloaded' });
    await waitForCardrefSpa(page, true);
    await expect(page.locator('#cr-eff-q')).toBeVisible();
    await expect(page.locator('#cr-eff-type')).toBeVisible();
    await expect(page.locator('#cr-eff-slot')).toBeVisible();
    await page.locator('#cr-eff-type').selectOption('Trigger');
    await expect(page.locator('ac-cardref-admin [aria-busy="true"]')).toHaveCount(0);
    await expect(page.locator('ac-effects-section .ac-notice--danger')).toHaveCount(0);
    await page.locator('#cr-eff-type').selectOption('');
    await expect(page.locator('ac-cardref-admin [aria-busy="true"]')).toHaveCount(0);
    const firstFragRow = page.locator('ac-effects-section ul.ac-list button.cr-frag-row').first();
    if ((await firstFragRow.count()) > 0) {
      await firstFragRow.click();
      await expect(page.locator('ac-cardref-admin [aria-busy="true"]')).toHaveCount(0);
      await expect(page.locator('ac-effects-section aside h2').first()).toBeVisible();
      await expect(page.locator('ac-effects-section aside textarea').first()).toBeVisible();
    }

    // 3. cardref-catalog: switch all 3 tabs (sets, organizations, artists) and inspect first row read-only
    await page.goto('/admin/feature?section=cardref-catalog', { waitUntil: 'domcontentloaded' });
    await waitForCardrefSpa(page, true);
    const catalogTabs = page.locator('ac-catalog-section .ac-tabs button');
    await expect(catalogTabs).toHaveCount(3);
    for (let i = 0; i < 3; i++) {
      await catalogTabs.nth(i).click();
      await expect(catalogTabs.nth(i)).toHaveAttribute('aria-current', 'page');
      await expect(page.locator('ac-catalog-section .ac-notice--danger')).toHaveCount(0);
      const firstRowBtn = page.locator('ac-catalog-section table.ac-table tbody tr button.cr-link-btn').first();
      if ((await firstRowBtn.count()) > 0) {
        await firstRowBtn.click();
        await expect(page.locator('ac-catalog-section aside section.ac-card').first()).toBeVisible();
      }
    }

    // 4. cardref-lore: list, unresolved filter, direct &id= deep-link, and &new=1 create form
    await page.goto('/admin/feature?section=cardref-lore', { waitUntil: 'domcontentloaded' });
    await waitForCardrefSpa(page, true);
    await expect(page.locator('#cr-lore-q')).toBeVisible();
    const firstLoreLink = page.locator('ac-lore-section table.ac-table tbody a[href*="section=cardref-lore&id="]').first();
    const loreDetailHref = (await firstLoreLink.count()) > 0 ? await firstLoreLink.getAttribute('href') : null;
    await page.goto('/admin/feature?section=cardref-lore&unresolved=1', { waitUntil: 'domcontentloaded' });
    await waitForCardrefSpa(page, true);
    await expect(page.locator('ac-lore-section .ac-notice--danger')).toHaveCount(0);
    if (loreDetailHref) {
      const target = normalizeAdminPath(loreDetailHref, baseOrigin);
      expect(target).toBeTruthy();
      await page.goto(target!, { waitUntil: 'domcontentloaded' });
      await waitForCardrefSpa(page, true);
      await expect(page.locator('ac-lore-section form')).toBeVisible();
      await expect(page.locator('#cr-lore-family')).toBeVisible();
      await expect(page.locator('ac-lore-section ac-entity-history')).toBeAttached();
      await expect(page.locator('ac-lore-section .ac-notice--danger')).toHaveCount(0);
    }
    await page.goto('/admin/feature?section=cardref-lore&new=1', { waitUntil: 'domcontentloaded' });
    await waitForCardrefSpa(page, true);
    await expect(page.locator('ac-lore-section form')).toBeVisible();
    await expect(page.locator('#cr-lore-family')).toBeVisible();

    // 5. cardref-rulings: list, direct &id= deep-link, and &new=1 create form
    await page.goto('/admin/feature?section=cardref-rulings', { waitUntil: 'domcontentloaded' });
    await waitForCardrefSpa(page, true);
    await expect(page.locator('#cr-rulings-q')).toBeVisible();
    const firstRulingLink = page
      .locator('ac-rulings-section table.ac-table tbody a[href*="section=cardref-rulings&id="]')
      .first();
    const rulingDetailHref = (await firstRulingLink.count()) > 0 ? await firstRulingLink.getAttribute('href') : null;
    if (rulingDetailHref) {
      const target = normalizeAdminPath(rulingDetailHref, baseOrigin);
      expect(target).toBeTruthy();
      await page.goto(target!, { waitUntil: 'domcontentloaded' });
      await waitForCardrefSpa(page, true);
      await expect(page.locator('ac-rulings-section form')).toBeVisible();
      await expect(page.locator('#cr-ruling-family')).toBeVisible();
      await expect(page.locator('ac-rulings-section details.cr-locale').first()).toBeVisible();
      await expect(page.locator('ac-rulings-section fieldset.cr-scope-fieldset')).toBeAttached();
      await expect(page.locator('ac-rulings-section ac-entity-history')).toBeAttached();
      await expect(page.locator('ac-rulings-section .ac-notice--danger')).toHaveCount(0);
    }
    await page.goto('/admin/feature?section=cardref-rulings&new=1', { waitUntil: 'domcontentloaded' });
    await waitForCardrefSpa(page, true);
    await expect(page.locator('ac-rulings-section form')).toBeVisible();
    await expect(page.locator('#cr-ruling-family')).toBeVisible();

    // 6. cardref-history: domain tabs + inline expand (read-only)
    await page.goto('/admin/feature?section=cardref-history', { waitUntil: 'domcontentloaded' });
    await waitForCardrefSpa(page, true);
    const historyDomainTabs = page.locator('ac-history-section .ac-tabs button');
    expect(await historyDomainTabs.count()).toBeGreaterThanOrEqual(5);
    await historyDomainTabs.nth(1).click(); // cards domain
    await expect(page.locator('ac-cardref-admin [aria-busy="true"]')).toHaveCount(0);
    await expect(page.locator('ac-history-section .cr-level-bar')).toBeVisible();
    await historyDomainTabs.nth(0).click(); // back to all
    await expect(page.locator('ac-cardref-admin [aria-busy="true"]')).toHaveCount(0);
    await expect(page.locator('ac-history-section .ac-notice--danger')).toHaveCount(0);
    const firstHistoryCard = page.locator('ac-history-section article.cr-action-card button.cr-action-card__main').first();
    if ((await firstHistoryCard.count()) > 0) {
      await firstHistoryCard.click();
      await expect(page.locator('ac-history-section ac-change-detail')).toBeVisible();
    }

    // 7. cardref-releases: pending tab & releases tab (read-only)
    await page.goto('/admin/feature?section=cardref-releases', { waitUntil: 'domcontentloaded' });
    await waitForCardrefSpa(page, true);
    await expect(page.locator('ac-releases-section .ac-notice--danger')).toHaveCount(0);
    await page.goto('/admin/feature?section=cardref-releases&tab=releases', { waitUntil: 'domcontentloaded' });
    await waitForCardrefSpa(page, true);
    await expect(page.locator('ac-releases-section .ac-notice--danger')).toHaveCount(0);

    // 8. cardref-index: builds list + dynamic &build=<id> deep-link (read-only)
    await page.goto('/admin/feature?section=cardref-index', { waitUntil: 'domcontentloaded' });
    await waitForCardrefSpa(page, true);
    const firstBuildLink = page.locator('ac-search-index-section a[href*="build="]').first();
    if ((await firstBuildLink.count()) > 0) {
      const buildHref = await firstBuildLink.getAttribute('href');
      const target = buildHref ? normalizeAdminPath(buildHref, baseOrigin) : null;
      expect(target).toBeTruthy();
      await page.goto(target!, { waitUntil: 'domcontentloaded' });
      await waitForCardrefSpa(page, true);
      // Note: a failed build renders an expected data error notice inside the facts card; verify the card & log load.
      await expect(page.locator('ac-cardref-admin > .cr-admin-root > .ac-notice--danger')).toHaveCount(0);
      await expect(page.locator('ac-search-index-section dl.cr-facts')).toBeVisible();
    }

    // 9. cardref-formats: formats table + link to banlists (read-only)
    await page.goto('/admin/feature?section=cardref-formats', { waitUntil: 'domcontentloaded' });
    await waitForCardrefSpa(page, true);
    await expect(page.locator('ac-formats-section .ac-notice--danger')).toHaveCount(0);
    const banlistLink = page.locator('ac-formats-section a[href*="section=cardref-banlists"]').first();
    if ((await banlistLink.count()) > 0) {
      await banlistLink.click();
      await expect(page.locator('ac-banlists-section')).toBeVisible();
      await expect(page.locator('ac-cardref-admin [aria-busy="true"]')).toHaveCount(0);
    } else {
      await page.goto('/admin/feature?section=cardref-banlists', { waitUntil: 'domcontentloaded' });
      await waitForCardrefSpa(page, true);
    }

    // 10. cardref-banlists: iterate top-level tabs read-only
    const banTabs = page.locator('ac-banlists-section .ac-tabs.ac-tabs--underline a');
    const banTabCount = await banTabs.count();
    for (let i = 0; i < banTabCount; i++) {
      await banTabs.nth(i).click();
      await expect(page.locator('ac-cardref-admin [aria-busy="true"]')).toHaveCount(0);
      await expect(page.locator('ac-banlists-section .ac-notice--danger')).toHaveCount(0);
      await expect(page.locator('ac-banlists-section ac-entity-history')).toBeAttached();
    }

    tracker.assertClean('all 10 Referential sections');
  });
});
