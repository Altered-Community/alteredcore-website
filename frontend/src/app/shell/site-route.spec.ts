import { describe, expect, it } from 'vitest';
import { resolveSiteRoute, resolveSiteRouteTarget } from './site-route';

describe('site-route', () => {
  it('excludes external HTTP(S), protocol-relative, mailto, tel, javascript, and data URIs', () => {
    expect(resolveSiteRoute('https://example.org/pages/cards', '')).toBeNull();
    expect(resolveSiteRoute('http://example.org', '')).toBeNull();
    expect(resolveSiteRoute('//example.org/foo', '')).toBeNull();
    expect(resolveSiteRoute('mailto:contact@example.com', '')).toBeNull();
    expect(resolveSiteRoute('tel:+33123456789', '')).toBeNull();
    expect(resolveSiteRoute('javascript:alert(1)', '')).toBeNull();
    expect(resolveSiteRoute('data:text/html,hi', '')).toBeNull();
    expect(resolveSiteRoute('#', '')).toBeNull();
    expect(resolveSiteRoute('', '')).toBeNull();
  });

  it('respects baseUrl path boundaries, restricts to SPA routes, and strips .php on /pages/', () => {
    expect(resolveSiteRoute('/app/pages/cards', '/app', [])).toBe('/pages/cards');
    expect(resolveSiteRoute('/app/pages/cards.php?set=CORE', '/app', [])).toBe('/pages/cards?set=CORE');
    expect(resolveSiteRoute('/index.php', '', [])).toBe('/index.php');
    expect(resolveSiteRoute('/apple/pages/cards', '/app', [])).toBeNull();
    expect(resolveSiteRoute('/admin', '', [])).toBe('/admin');
    expect(resolveSiteRoute('/admin/users', '', [])).toBe('/admin/users');
    expect(resolveSiteRoute('/app/admin/cardref/cards', '/app', [])).toBe('/admin/cardref/cards');
    expect(resolveSiteRoute('/admin/legacy.php', '', [])).toBeNull();
    expect(resolveSiteRoute('/administrator-guide', '', [])).toBeNull();
    expect(resolveSiteRoute('/auth/keycloak-login', '', [])).toBeNull();
  });

  it('splits #fragment separately without corrupting paths or query params, and preserves duplicate keys', () => {
    expect(resolveSiteRouteTarget('/pages/discover#combat', '', [])).toEqual({
      path: '/pages/discover',
      fragment: 'combat',
    });
    expect(resolveSiteRouteTarget('/pages/discover?tab=rules#combat', '', [])).toEqual({
      path: '/pages/discover',
      queryParams: { tab: 'rules' },
      fragment: 'combat',
    });
    expect(resolveSiteRouteTarget('/pages/cards?set=CORE&set=ALIZE', '', [])).toEqual({
      path: '/pages/cards',
      queryParams: { set: ['CORE', 'ALIZE'] },
    });
  });
});
