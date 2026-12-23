import type { Cookie } from '@playwright/test';
import { expect, test, type Page } from './fixtures';

const DESTRUCTIVE_OR_SPECIAL_LINK = /(delete|logout|remove|reset|download|export|suggest=)/i;

const ALLOWED_DANGER_BANNER_URLS: RegExp[] = [
  /^\/admin\/feature\?section=cardref-index&build=2(?:&|$)/,
];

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
]);

const NON_HTML_PUBLIC_EXT = /\.(png|jpe?g|gif|webp|svg|ico|pdf|zip|json|xml|csv|txt|css|js|woff2?)$/i;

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

test.describe('Admin · tabs, internal links & Referential', () => {
  test.describe.configure({ mode: 'serial' });
  test.setTimeout(300_000);

  let authCookies: Cookie[] = [];
  let cardApiConfigured = false;
  let representativeAdminSubpages: string[] = [];
  let representativePublicLinks: string[] = [];

  test.beforeAll(async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ baseURL });
    try {
      await ctx.addCookies([{ name: 'alteredcore_consent', value: '1', url: baseURL! }]);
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
    for (const expected of [
      '/admin/features',
      '/admin/feature?section=cardref-cards',
      '/admin/feature?section=cardref-lore',
      '/admin/feature?section=cardref-rulings',
      '/admin/feature?section=cardref-releases',
      '/admin/feature?section=cardref-index',
      '/admin/feature?section=cardref-formats',
      '/admin/feature?section=cardref-banlists',
    ]) {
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
        .locator('.admin-main a[href*="/admin/plugin-page"], .admin-main a[href$="/admin/plugins"], .admin-main a[href*="/admin/plugins?"]')
        .count();
      expect(legacyLinks, `Legacy /admin/plugin* link on ${url}`).toBe(0);
    }

    expect(pageErrors, `Uncaught JS errors: ${pageErrors.join(' | ')}`).toEqual([]);
  });

  test('BFS-crawls multi-depth internal /admin links and verifies non-/admin same-origin links', async ({ page }) => {
    await page.goto('/admin/');
    const baseOrigin = new URL(page.url()).origin;
    const sidebarLinks = await collectSidebarAdminLinks(page);

    const MAX_DEPTH = 4;
    const MAX_DEEP_PER_SIG = 5;
    const MAX_TOTAL_ADMIN = 600;

    const visitedAdmin = new Map<string, number>();
    const deepSigCounts = new Map<string, number>();
    const discoveredPublic = new Set<string>();
    const queue: Array<{ url: string; depth: number }> = [];

    for (const url of sidebarLinks) {
      visitedAdmin.set(url, 1);
      queue.push({ url, depth: 1 });
    }

    while (queue.length > 0) {
      const { url, depth } = queue.shift()!;
      const res = await page.request.get(url);
      const html = await res.text();
      assertCleanAdminHtml(url, res.status(), res.url(), html);
      assertNoUnexpectedDangerBanner(url, html);

      const hrefs = extractMainHrefs(html);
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

        if (nextDepth >= 3) {
          if (visitedAdmin.size >= MAX_TOTAL_ADMIN) continue;
          const sig = routeSignature(norm);
          const count = deepSigCounts.get(sig) ?? 0;
          if (count >= MAX_DEEP_PER_SIG) continue;
          deepSigCounts.set(sig, count + 1);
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
      const body = contentType.toLowerCase().includes('text/') || contentType.toLowerCase().includes('html')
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
      `[admin e2e] BFS verified: depth1=${depth1}, depth2=${depth2}, depth3+=${depth3Plus}, public=${publicLinks.length}`,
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

    for (const url of adminTargets) {
      const res = await page.goto(url, { waitUntil: 'domcontentloaded' });
      expect(res, `No response for ${url}`).toBeTruthy();
      await expect(page.locator('.admin-main')).toBeVisible();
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

  test('walks through all 7 Referential sections, sub-tabs, and detail links', async ({ page }) => {
    test.skip(!cardApiConfigured, 'CARDAPI_URL is not configured in this stack');
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(`${page.url()}: ${err.message}`));

    await page.goto('/admin/');

    // 1. cardref-cards: family #280 tabs (texts, prints, uniques, lore, rulings, history) + print & detail links
    await page.goto('/admin/feature?section=cardref-cards&family=280');
    await expect(page.locator('.admin-main h2')).toContainText('Robin');
    expect(await page.locator('.admin-main .ac-notice--danger').count()).toBe(0);

    for (const tab of ['prints', 'uniques', 'lore', 'rulings', 'history', 'texts']) {
      const tabLink =
        tab === 'texts'
          ? page.locator('.admin-main .ac-tabs a:not([href*="tab="])').first()
          : page.locator(`.admin-main .ac-tabs a[href*="tab=${tab}"]`).first();
      await tabLink.click();
      await page.waitForLoadState('domcontentloaded');
      assertCleanAdminHtml(page.url(), 200, page.url(), await page.content());
      expect(await page.locator('.admin-main .ac-notice--danger').count(), `Danger notice on tab=${tab}`).toBe(0);

      if (tab === 'prints') {
        const printLink = page.locator('.admin-main a[href*="print="]').first();
        await expect(printLink).toBeVisible();
        await printLink.click();
        await page.waitForLoadState('domcontentloaded');
        assertCleanAdminHtml(page.url(), 200, page.url(), await page.content());
        expect(await page.locator('.admin-main .ac-notice--danger').count(), 'Danger notice on print detail').toBe(0);
        await expect(page.locator('.admin-main form').first()).toBeVisible();
        await page.goBack({ waitUntil: 'domcontentloaded' });
      }
      if (tab === 'lore') {
        const loreHref = await page.locator('.admin-main a[href*="section=cardref-lore&id="]').first().getAttribute('href');
        expect(loreHref).toBeTruthy();
      }
      if (tab === 'rulings') {
        const rulingHref = await page.locator('.admin-main a[href*="section=cardref-rulings&id="]').first().getAttribute('href');
        expect(rulingHref).toBeTruthy();
      }
    }

    // Also test family #106 and follow its cached prod lore link
    await page.goto('/admin/feature?section=cardref-cards&family=106&tab=lore');
    await expect(page.locator('.admin-main .ac-notice--danger')).toHaveCount(0);
    const lore106Link = page.locator('.admin-main a[href*="section=cardref-lore&id="]').first();
    await expect(lore106Link).toBeVisible();
    await lore106Link.click();
    await page.waitForLoadState('domcontentloaded');
    await expect(page.locator('#cr-lore-form')).toBeVisible();

    // 2. cardref-lore: list, unresolved filter, new form
    await page.goto('/admin/feature?section=cardref-lore');
    await expect(page.locator('.admin-main table.ac-table tbody tr').first()).toBeVisible();
    await page.goto('/admin/feature?section=cardref-lore&unresolved=1');
    await expect(page.locator('.admin-main table.ac-table tbody tr').first()).toBeVisible();
    await page.goto('/admin/feature?section=cardref-lore&new=1');
    await expect(page.locator('#cr-lore-form')).toBeVisible();

    // 3. cardref-rulings: list, form action check, new form, existing ruling edit form
    await page.goto('/admin/feature?section=cardref-rulings');
    const searchFormAction = await page.locator('.admin-main form').first().getAttribute('action');
    expect(searchFormAction).toContain('/admin/feature');
    expect(searchFormAction).not.toContain('/admin/plugin-page');
    const firstRulingLink = page.locator('.admin-main table.ac-table tbody a[href*="section=cardref-rulings&id="]').first();
    await expect(firstRulingLink).toBeVisible();
    await firstRulingLink.click();
    await page.waitForLoadState('domcontentloaded');
    await expect(page.locator('#cr-ruling-form')).toBeVisible();
    await expect(page.locator('details.cr-locale').first()).toBeVisible();
    await expect(page.locator('#cr-scope-boxes')).toBeAttached();
    await page.goto('/admin/feature?section=cardref-rulings&new=1');
    await expect(page.locator('#cr-ruling-form')).toBeVisible();

    // 4. cardref-releases: pending tab & releases tab
    await page.goto('/admin/feature?section=cardref-releases');
    await expect(page.locator('.admin-main .ac-notice--danger')).toHaveCount(0);
    await page.goto('/admin/feature?section=cardref-releases&tab=releases');
    await expect(page.locator('.admin-main table.ac-table tbody tr').first()).toBeVisible();

    // 5. cardref-index: builds list + build detail #1 (succeeded) and #2 (seeded failure)
    await page.goto('/admin/feature?section=cardref-index');
    await expect(page.locator('.admin-main table.ac-table tbody tr').first()).toBeVisible();
    await page.goto('/admin/feature?section=cardref-index&build=1');
    assertCleanAdminHtml(page.url(), 200, page.url(), await page.content());
    await expect(page.locator('.admin-main .ac-notice--danger')).toHaveCount(0);
    await expect(page.locator('.cr-log')).toBeVisible();

    await page.goto('/admin/feature?section=cardref-index&build=2');
    assertCleanAdminHtml(page.url(), 200, page.url(), await page.content());
    await expect(page.locator('.cr-log')).toBeVisible();

    // 6. cardref-formats: formats table + link to banlists
    await page.goto('/admin/feature?section=cardref-formats');
    await expect(page.locator('.admin-main table.ac-table tbody tr').first()).toBeVisible();
    const banlistLink = page.locator('.admin-main a[href*="section=cardref-banlists"]').first();
    await expect(banlistLink).toBeVisible();
    await banlistLink.click();
    await page.waitForLoadState('domcontentloaded');

    // 7. cardref-banlists: iterate all tabs
    await expect(page.locator('.admin-main .ac-tabs a').first()).toBeVisible();
    const banTabCount = await page.locator('.admin-main .ac-tabs a').count();
    for (let i = 0; i < banTabCount; i++) {
      await page.locator('.admin-main .ac-tabs a').nth(i).click();
      await page.waitForLoadState('domcontentloaded');
      assertCleanAdminHtml(page.url(), 200, page.url(), await page.content());
      expect(await page.locator('.admin-main .ac-notice--danger').count()).toBe(0);
    }

    expect(pageErrors, `Uncaught JS errors: ${pageErrors.join(' | ')}`).toEqual([]);
  });
});
