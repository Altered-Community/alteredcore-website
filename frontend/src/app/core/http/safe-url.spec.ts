import {
  extractBasePath,
  isSafeRelativePath,
  isSameSiteUrl,
  normalizeSameOriginPath,
  resolveSafeLogoutRedirect,
  safeHttpUrl,
  sanitizeSafeBaseUrl,
} from './safe-url';

describe('safe-url helpers (NCS-003, NCS-004, NCS-006, NUB-002)', () => {
  it('isSafeRelativePath accepts single-slash paths and rejects //, backslashes, controls, and schemes', () => {
    expect(isSafeRelativePath('/')).toBe(true);
    expect(isSafeRelativePath('/pages/cards?q=kelon#top')).toBe(true);
    expect(isSafeRelativePath('//evil.com')).toBe(false);
    expect(isSafeRelativePath('/\\evil.com')).toBe(false);
    expect(isSafeRelativePath('/pages\\evil')).toBe(false);
    expect(isSafeRelativePath('/\t/evil.com')).toBe(false);
    expect(isSafeRelativePath('https://evil.com')).toBe(false);
    expect(isSafeRelativePath('javascript:alert(1)')).toBe(false);
    expect(isSafeRelativePath('')).toBe(false);
  });

  it('normalizeSameOriginPath collapses leading slashes and blocks backslash redirects', () => {
    expect(normalizeSameOriginPath('/pages/news', '?cat=2', '#top')).toBe('/pages/news?cat=2#top');
    expect(normalizeSameOriginPath('//evil.com', '?a=1')).toBe('/evil.com?a=1');
    expect(normalizeSameOriginPath('///evil.com/x')).toBe('/evil.com/x');
    expect(normalizeSameOriginPath('/\\evil.com')).toBe('/');
    expect(normalizeSameOriginPath('')).toBe('/');
  });

  it('isSameSiteUrl enforces origin, baseUrl boundary, absolute baseUrl support, and rejects /\\ and //', () => {
    expect(isSameSiteUrl('/sub/api/test', '/sub', 'https://ac.test')).toBe(true);
    expect(isSameSiteUrl('https://ac.test/sub/api/test', '/sub', 'https://ac.test')).toBe(true);
    expect(isSameSiteUrl('https://ac.test/sub/api/test', 'https://ac.test/sub', 'https://ac.test')).toBe(true);
    expect(isSameSiteUrl('/sub/api/test', 'https://ac.test/sub/', 'https://ac.test')).toBe(true);
    expect(isSameSiteUrl('/sub', '/sub', 'https://ac.test')).toBe(true);

    expect(isSameSiteUrl('/\\evil.com/api', '', 'https://ac.test')).toBe(false);
    expect(isSameSiteUrl('/\\evil.com/sub/api', '/sub', 'https://ac.test')).toBe(false);
    expect(isSameSiteUrl('//evil.com/api', '', 'https://ac.test')).toBe(false);
    expect(isSameSiteUrl('/sub-other/api', '/sub', 'https://ac.test')).toBe(false);
    expect(isSameSiteUrl('/sub/../other/api', '/sub', 'https://ac.test')).toBe(false);
    expect(isSameSiteUrl('https://evil.com/sub/api', 'https://ac.test/sub', 'https://ac.test')).toBe(false);
    expect(isSameSiteUrl('https://other.test/sub/api', 'https://other.test/sub', 'https://ac.test')).toBe(false);
    expect(isSameSiteUrl('javascript:alert(1)', '', 'https://ac.test')).toBe(false);
  });

  it('sanitizeSafeBaseUrl rejects /\\, //, credentials, and non-HTTP schemes', () => {
    expect(sanitizeSafeBaseUrl('/sub/')).toBe('/sub');
    expect(sanitizeSafeBaseUrl('https://cdn.ac.test/app/')).toBe('https://cdn.ac.test/app');
    expect(sanitizeSafeBaseUrl('/\\evil.com')).toBe('');
    expect(sanitizeSafeBaseUrl('//evil.com')).toBe('');
    expect(sanitizeSafeBaseUrl('https://user:pass@evil.com')).toBe('');
    expect(sanitizeSafeBaseUrl('javascript:alert(1)')).toBe('');
  });

  it('extractBasePath handles relative and absolute baseUrl values', () => {
    expect(extractBasePath('/sub/')).toBe('/sub');
    expect(extractBasePath('https://ac.test/sub/')).toBe('/sub');
    expect(extractBasePath('https://ac.test/')).toBe('');
    expect(extractBasePath('/\\evil.com')).toBe('');
  });

  it('resolveSafeLogoutRedirect rejects //evil.com and arbitrary cross-origin URLs while allowing valid Keycloak logout', () => {
    const fb = '/sub/';
    expect(resolveSafeLogoutRedirect('/sub/bye', fb, { origin: 'https://ac.test' })).toBe('/sub/bye');
    expect(resolveSafeLogoutRedirect('https://ac.test/sub/bye', fb, { origin: 'https://ac.test' })).toBe('https://ac.test/sub/bye');
    expect(resolveSafeLogoutRedirect('https://kc.test/logout', fb, { origin: 'https://ac.test', allowedOrigins: ['https://kc.test'] })).toBe(
      'https://kc.test/logout',
    );
    expect(
      resolveSafeLogoutRedirect('https://kc.test/realms/altered/protocol/openid-connect/logout?client_id=web', fb, {
        origin: 'https://ac.test',
      }),
    ).toBe('https://kc.test/realms/altered/protocol/openid-connect/logout?client_id=web');
    expect(
      resolveSafeLogoutRedirect('http://auth.altered.local.gd:18080/realms/altered/protocol/openid-connect/logout', fb, {
        origin: 'http://altered.local.gd',
      }),
    ).toBe('http://auth.altered.local.gd:18080/realms/altered/protocol/openid-connect/logout');

    expect(resolveSafeLogoutRedirect('//evil.com', fb, { origin: 'https://ac.test' })).toBe(fb);
    expect(resolveSafeLogoutRedirect('//evil.com/realms/x/protocol/openid-connect/logout', fb, { origin: 'https://ac.test' })).toBe(fb);
    expect(resolveSafeLogoutRedirect('/\\evil.com', fb, { origin: 'https://ac.test' })).toBe(fb);
    expect(resolveSafeLogoutRedirect('https://evil.com/phish', fb, { origin: 'https://ac.test' })).toBe(fb);
    expect(resolveSafeLogoutRedirect('http://kc.test/realms/x/protocol/openid-connect/logout', fb, { origin: 'https://ac.test' })).toBe(fb);
    expect(
      resolveSafeLogoutRedirect('https://evil.com/realms/x/protocol/openid-connect/logout', fb, {
        origin: 'https://ac.test',
        allowedOrigins: ['https://kc.test'],
      }),
    ).toBe(fb);
    expect(
      resolveSafeLogoutRedirect('https://user:pass@kc.test/logout', fb, {
        origin: 'https://ac.test',
        allowedOrigins: ['https://kc.test'],
      }),
    ).toBe(fb);
    expect(resolveSafeLogoutRedirect('javascript:alert(1)', fb, { origin: 'https://ac.test' })).toBe(fb);
  });

  it('safeHttpUrl accepts http(s) URLs and rejects javascript:, data:, //, backslashes, quotes, and credentials', () => {
    expect(safeHttpUrl('https://cdn.altered.re/formats.json')).toBe('https://cdn.altered.re/formats.json');
    expect(safeHttpUrl('  http://localhost:8080/admin  ')).toBe('http://localhost:8080/admin');
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(safeHttpUrl('//evil.com/path')).toBeNull();
    expect(safeHttpUrl('https://evil.com\\path')).toBeNull();
    expect(safeHttpUrl('https://user:pass@example.com')).toBeNull();
    expect(safeHttpUrl('https://')).toBeNull();
    expect(safeHttpUrl('https://a.test/bad\nline')).toBeNull();
    expect(safeHttpUrl('https://a.test/"quote')).toBeNull();
    expect(safeHttpUrl('')).toBeNull();
    expect(safeHttpUrl(null)).toBeNull();
  });
});
