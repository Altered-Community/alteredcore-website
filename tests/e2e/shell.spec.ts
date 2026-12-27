import { csrfOf, expect, login, test } from './fixtures';

/**
 * The shell's side of the unified Angular 22 Full-SPA: routing, `#ac-bootstrap` contract,
 * `/api/v1/site/*`, service relay, CSRF enforcement, and session remember restore.
 */
test.describe('Shell · Full-SPA pages', () => {
  test('routes public /pages/* slugs and legacy aliases cleanly without PHP fatal or false 404s', async ({ request }) => {
    for (const path of ['/pages/decks', '/pages/deckbuilder', '/pages/equinox-import', '/pages/vote', '/pages/history', '/pages/alt-arts']) {
      const res = await request.get(path);
      expect(res.status(), path).toBe(200);
      const html = await res.text();
      expect(html, path).toContain('<ac-root></ac-root>');
      expect(html, path).toContain('id="ac-bootstrap"');
      expect(html, path).not.toContain('noindex, nofollow');
    }

    // Legacy .php URL redirects cleanly to extensionless SPA path.
    const legacyPhp = await request.get('/pages/faq.php', { maxRedirects: 0 });
    expect(legacyPhp.status()).toBe(301);
    expect(new URL(legacyPhp.headers()['location']!, 'http://x').pathname).toBe('/pages/faq');

    // Admin raw download endpoint rejects unauthenticated GET requests cleanly (405 Method Not Allowed, never 200 or 5xx).
    const bga = await request.get('/pages/re-bga-json-download', { maxRedirects: 0 });
    expect([401, 403, 404, 405]).toContain(bga.status());
  });

  test('publishes #ac-bootstrap v2 at document level with design system tokens and no shadow DOM isolation', async ({ page }) => {
    await page.goto('/pages/decks?lang=fr');
    await expect(page.locator('ac-root')).toBeAttached();
    await expect(page.locator('app-decks-page')).toBeVisible();

    const probe = await page.evaluate(() => {
      const raw = document.getElementById('ac-bootstrap')?.textContent ?? '{}';
      const boot = JSON.parse(raw) as Record<string, unknown> & { services?: Record<string, string> };
      return {
        version: boot['version'],
        lang: boot['lang'],
        user: boot['user'],
        uniquesFrontierFormat: boot['uniquesFrontierFormat'],
        decksService: boot.services?.['decks'],
        hasGetAccessToken: 'getAccessToken' in boot,
        sitePrimary: getComputedStyle(document.documentElement).getPropertyValue('--ac-color-primary').trim().toLowerCase(),
        baseCssLoaded: [...document.querySelectorAll('link[rel="stylesheet"]')].some((l) =>
          (l as HTMLLinkElement).href.includes('/design-system/css/base.css'),
        ),
        componentsLoaded: [...document.querySelectorAll('link[rel="stylesheet"]')].some((l) =>
          (l as HTMLLinkElement).href.includes('/design-system/css/components/'),
        ),
      };
    });

    expect(probe).toMatchObject({
      version: 2,
      lang: 'fr',
      user: null,
      // Either empty (unconfigured / CardApi absent) or a season-scoped Frontier code — never bare "frontier".
      uniquesFrontierFormat: expect.stringMatching(/^(?:|frontier[_.-][A-Za-z0-9_-]+)$/),
      decksService: '/api/v1/services/decks',
      hasGetAccessToken: false,
      baseCssLoaded: true,
      componentsLoaded: true,
    });
    expect(probe.sitePrimary).not.toBe('');
  });

  test('service relay: listed services, api/ paths, CSRF on writes', async ({ page, request }) => {
    expect((await request.get('/api/v1/services/nope/api/decks')).status()).toBe(404);
    expect((await request.get('/api/v1/services/decks/admin/login')).status()).toBe(400);
    expect((await request.get('/api/v1/services/decks/api/../admin')).status()).toBe(400);
    // Encoded traversal never reaches the service: refused by the relay (400) or reverse proxy (404).
    for (const encoded of ['api/%2e%2e/admin', 'api/%252e%252e/admin', 'api/', 'api/decks%2F..%2Fadmin'] as const) {
      expect([400, 404], encoded).toContain((await request.get(`/api/v1/services/decks/${encoded}`)).status());
    }
    // Guests are relayed without a token: public reads answer, private ones are refused upstream.
    expect((await request.get('/api/v1/services/decks/api/decks/public?itemsPerPage=1')).status()).toBe(200);
    expect((await request.get('/api/v1/services/decks/api/decks?itemsPerPage=1')).status()).toBe(401);
    expect((await request.post('/api/v1/services/decks/api/decks', { data: {} })).status()).toBe(403);
    expect((await request.get('/api/v1/session/token')).status()).toBe(404);

    await page.goto('/pages/decks');
    const csrf = await csrfOf(page);
    const guestWrite = await page.request.post('/api/v1/services/decks/api/decks', { headers: { 'X-CSRF-Token': csrf }, data: {} });
    expect(guestWrite.status()).toBe(401);
  });

  test('feature API endpoints: the router requires the CSRF token on writes', async ({ page, request }) => {
    const toggle = '/api/cards/favorites-toggle';
    expect((await request.post(toggle, { form: { card_ref: 'x' } })).status()).toBe(403);
    expect((await request.get('/api/rebuilder/nope')).status()).toBe(404);

    await login(page, 'alice', '/pages/decks');
    const csrf = await csrfOf(page);
    const post = (headers: Record<string, string>, form: Record<string, string>) =>
      page.evaluate(async ([u, h, f]) => {
        const r = await fetch(u, { method: 'POST', headers: h, body: new URLSearchParams(f) });
        return { status: r.status, body: (await r.json()) as Record<string, unknown> };
      }, [toggle, headers, form] as const);
    expect(await post({}, {})).toMatchObject({ status: 403, body: { error: 'csrf' } });
    // Past the router, the endpoint answers itself (no card reference: its own 400).
    expect(await post({}, { csrf_token: csrf })).toMatchObject({ status: 400, body: { code: 'FT03' } });
    expect((await post({ 'X-CSRF-Token': csrf }, {})).body).not.toMatchObject({ error: 'csrf' });
  });

  test('legacy deck oEmbed alias stays reachable without CSRF on GET', async ({ request }) => {
    const oembed = await request.get('/papi/core-altered-cards/deck-oembed');
    // Reaches the deck-oembed endpoint (404 "Deck not found"), not CSRF 403 or router 404.
    expect(oembed.status()).toBe(404);
    await expect(oembed.json()).resolves.toMatchObject({ error: 'Deck not found' });
  });

  test('a signed-in session reaches the decks API through the relay, without a token in the browser', async ({ page }) => {
    await login(page, 'alice', '/pages/decks');
    const res = await page.evaluate(async () => {
      const r = await fetch('/api/v1/services/decks/api/decks?itemsPerPage=1', { headers: { Accept: 'application/json' } });
      return { status: r.status, body: await r.text() };
    });
    expect(res.status).toBe(200);
    const html = await page.content();
    expect(html).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./); // no JWT in the page or its config
    expect(res.body).not.toContain('access_token');
  });
});

test.describe('Shell · session', () => {
  test('an expired session comes back from the remember cookie before the page is sent', async ({ page, context }) => {
    await login(page);
    // The server session is gone (expired/cleared); kc_remember is still there.
    const kept = (await context.cookies()).filter((c) => c.name === 'kc_remember' || c.name === 'alteredcore_consent');
    expect(kept.map((c) => c.name)).toContain('kc_remember');
    await context.clearCookies();
    await context.addCookies(kept);

    const res = await page.goto('/pages/index');
    expect(await res!.text()).not.toContain('headers already sent');
    await expect(page.locator('.az-account-btn .az-account-initial')).toHaveText('A');
    // The restored session (session_name AC_…) reached the browser: the next page needs no restore.
    expect((await context.cookies()).some((c) => c.name.startsWith('AC_'))).toBe(true);
  });
});
