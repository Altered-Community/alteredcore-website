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

  it('respects baseUrl path boundaries and exact /admin prefix', () => {
    expect(resolveSiteRoute('/app/pages/cards', '/app', [])).toBe('/pages/cards');
    expect(resolveSiteRoute('/apple/pages/cards', '/app', [])).toBe('/apple/pages/cards');
    expect(resolveSiteRoute('/admin', '', [])).toBeNull();
    expect(resolveSiteRoute('/admin/users', '', [])).toBeNull();
    expect(resolveSiteRoute('/administrator-guide', '', [])).toBe('/administrator-guide');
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
