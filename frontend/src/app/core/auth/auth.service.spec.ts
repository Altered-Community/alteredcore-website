import { DOCUMENT } from '@angular/common';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, type ActivatedRouteSnapshot, type RouterStateSnapshot } from '@angular/router';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../bootstrap/site-bootstrap.service';
import { siteCsrfInterceptor } from '../http/site-csrf.interceptor';
import { authGuard } from './auth.guard';
import { AuthSession } from '../host/auth-session';
import { AuthService, safeInternalReturnPath } from './auth.service';

describe('AuthService & authGuard', () => {
  afterEach(() => resetRuntimeConfigForTests());

  it('defaults AuthSession to a guest session outside the site provider', () => {
    TestBed.configureTestingModule({});
    const guest = TestBed.inject(AuthSession);
    expect(guest.isLoggedIn()).toBe(false);
    expect(guest.username()).toBeNull();
    expect(() => guest.login('/pages/decks')).not.toThrow();
  });

  it('builds keycloak vs local login redirect URLs via DOCUMENT.defaultView.location.assign', () => {
    const assigned: string[] = [];
    const fakeDoc = {
      getElementById: () => null,
      defaultView: {
        location: {
          pathname: '/pages/cards',
          search: '?q=kelon',
          hash: '',
          assign: (url: string) => assigned.push(url),
        },
      },
    };

    setRuntimeConfigForTests({
      auth: { provider: 'keycloak', loginUrl: '/auth/keycloak-login', logoutUrl: '/auth/keycloak-logout', allowRegister: false },
    });
    TestBed.configureTestingModule({ providers: [{ provide: DOCUMENT, useValue: fakeDoc }] });
    const kcAuth = TestBed.inject(AuthService);
    kcAuth.login('/pages/decks', 'register');
    expect(assigned[0]).toBe('/auth/keycloak-login?return=%2Fpages%2Fdecks&action=register');

    TestBed.resetTestingModule();
    setRuntimeConfigForTests({
      auth: { provider: 'local', loginUrl: '/pages/login', logoutUrl: '/auth/local-logout', allowRegister: true },
    });
    TestBed.configureTestingModule({ providers: [{ provide: DOCUMENT, useValue: fakeDoc }] });
    const localAuth = TestBed.inject(AuthService);
    localAuth.login();
    expect(assigned[1]).toBe('/pages/login?redirect=%2Fpages%2Fcards%3Fq%3Dkelon');
  });

  it('refreshes bootstrap & CSRF after deleteAccount() and flips to guest on markUnauthenticated()', async () => {
    setRuntimeConfigForTests({
      user: { id: 1, username: 'Alice', email: null, sub: null, isAdmin: false },
      csrf: 'old-csrf',
    });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const auth = TestBed.inject(AuthService);
    const http = TestBed.inject(HttpTestingController);
    expect(auth.isLoggedIn()).toBe(true);

    const p = auth.deleteAccount();
    const delReq = http.expectOne('/api/v1/site/account');
    expect(delReq.request.body).toEqual({ action: 'delete_account' });
    delReq.flush({ ok: true });

    await Promise.resolve();
    const bootReq = http.expectOne('/api/v1/site/bootstrap');
    bootReq.flush({ user: null, csrf: 'fresh-guest-csrf' });

    expect(await p).toEqual({ ok: true });
    expect(auth.isLoggedIn()).toBe(false);

    auth.markUnauthenticated();
    http.verify();
  });

  it('authGuard allows signed-in users and redirects guests to /pages/login or keycloak', () => {
    setRuntimeConfigForTests({ user: null, auth: { provider: 'local', loginUrl: '/pages/login', logoutUrl: '/auth/local-logout', allowRegister: true } });
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const router = TestBed.inject(Router);
    const result = TestBed.runInInjectionContext(() =>
      authGuard({} as ActivatedRouteSnapshot, { url: '/pages/account' } as RouterStateSnapshot),
    );
    expect(router.serializeUrl(result as ReturnType<Router['createUrlTree']>)).toBe('/pages/login?redirect=%2Fpages%2Faccount');

    TestBed.resetTestingModule();
    setRuntimeConfigForTests({ user: { id: 2, username: 'Bob', email: null, sub: null, isAdmin: false } });
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const allowed = TestBed.runInInjectionContext(() =>
      authGuard({} as ActivatedRouteSnapshot, { url: '/pages/account' } as RouterStateSnapshot),
    );
    expect(allowed).toBe(true);
  });

  it('safeInternalReturnPath strips baseUrl and rejects open-redirect bypass vectors', () => {
    expect(safeInternalReturnPath('/pages/account')).toBe('/pages/account');
    expect(safeInternalReturnPath('/pages/cards?q=kelon#top')).toBe('/pages/cards?q=kelon#top');
    expect(safeInternalReturnPath('/sub/pages/decks?p=2', '/sub')).toBe('/pages/decks?p=2');
    expect(safeInternalReturnPath('/sub/pages/decks', '/sub/')).toBe('/pages/decks');
    expect(safeInternalReturnPath('/sub/pages/decks', 'https://ac.test/sub/')).toBe('/pages/decks');
    expect(safeInternalReturnPath('/sub', '/sub')).toBe('/');
    expect(safeInternalReturnPath('/pages/decks', '/sub')).toBe('/pages/decks');

    expect(safeInternalReturnPath('/\\evil.com/admin/')).toBeNull();
    expect(safeInternalReturnPath('/%09/evil.com/x.php')).toBeNull();
    expect(safeInternalReturnPath('/%5cevil.com')).toBeNull();
    expect(safeInternalReturnPath('/\t/evil.com')).toBeNull();
    expect(safeInternalReturnPath('//evil.com')).toBeNull();
    expect(safeInternalReturnPath('/sub//evil.com', '/sub')).toBeNull();
    expect(safeInternalReturnPath('https://evil.com/pages/decks')).toBeNull();
    expect(safeInternalReturnPath('pages/decks')).toBeNull();
    expect(safeInternalReturnPath('')).toBeNull();
    expect(safeInternalReturnPath(null)).toBeNull();
  });

  it('prefixes baseUrl onto Keycloak returnTo without double-prefixing on subdirectory installs', () => {
    const assigned: string[] = [];
    const fakeDoc = {
      getElementById: () => null,
      defaultView: {
        location: {
          pathname: '/sub/pages/cards',
          search: '?q=kelon',
          hash: '',
          assign: (url: string) => assigned.push(url),
        },
      },
    };
    setRuntimeConfigForTests({
      baseUrl: '/sub',
      auth: { provider: 'keycloak', loginUrl: '/sub/auth/keycloak-login', logoutUrl: '/sub/auth/keycloak-logout', allowRegister: false },
    });
    TestBed.configureTestingModule({ providers: [{ provide: DOCUMENT, useValue: fakeDoc }] });
    const kcAuth = TestBed.inject(AuthService);

    kcAuth.login('/pages/decks');
    kcAuth.login('/sub/pages/decks');
    kcAuth.login();
    kcAuth.login('//evil.com');

    expect(assigned).toEqual([
      '/sub/auth/keycloak-login?return=%2Fsub%2Fpages%2Fdecks',
      '/sub/auth/keycloak-login?return=%2Fsub%2Fpages%2Fdecks',
      '/sub/auth/keycloak-login?return=%2Fsub%2Fpages%2Fcards%3Fq%3Dkelon',
      '/sub/auth/keycloak-login?return=%2Fsub%2F',
    ]);
  });

  it('logs out of Keycloak via POST with JSON redirectUrl rather than GET navigation', async () => {
    const assigned: string[] = [];
    const fakeDoc = {
      getElementById: () => null,
      defaultView: {
        location: { pathname: '/', search: '', hash: '', assign: (url: string) => assigned.push(url) },
      },
    };
    setRuntimeConfigForTests({
      auth: {
        provider: 'keycloak',
        loginUrl: '/auth/keycloak-login',
        logoutUrl: '/auth/keycloak-logout',
        allowRegister: false,
        keycloakOrigin: 'https://kc.test',
      },
      user: { id: 1, username: 'alice', email: 'a@example.test', sub: 's1', isAdmin: false },
    });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([siteCsrfInterceptor])), provideHttpClientTesting(), { provide: DOCUMENT, useValue: fakeDoc }],
    });
    const service = TestBed.inject(AuthService);
    const httpMock = TestBed.inject(HttpTestingController);

    const pending = service.logout();
    const req = httpMock.expectOne('/auth/keycloak-logout');
    expect(req.request.method).toBe('POST');
    req.flush({ ok: true, redirectUrl: 'https://kc.test/logout' });
    await pending;
    httpMock.verify();

    expect(service.isLoggedIn()).toBe(false);
    expect(assigned).toEqual(['https://kc.test/logout']);
  });

  it('rejects unsafe redirectUrl on keycloak logout, retries on 403, and uses POST form when HTTP is absent', async () => {
    const assigned: string[] = [];
    const fakeDoc = {
      getElementById: () => null,
      defaultView: {
        location: { origin: 'https://ac.test', pathname: '/', search: '', hash: '', assign: (url: string) => assigned.push(url) },
      },
    };
    setRuntimeConfigForTests({
      baseUrl: '/sub/',
      csrf: 'stale',
      auth: { provider: 'keycloak', loginUrl: '/sub/auth/keycloak-login', logoutUrl: '/sub/auth/keycloak-logout', allowRegister: false },
      user: { id: 1, username: 'alice', email: null, sub: 's1', isAdmin: false },
    });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([siteCsrfInterceptor])), provideHttpClientTesting(), { provide: DOCUMENT, useValue: fakeDoc }],
    });
    const service = TestBed.inject(AuthService);
    const httpMock = TestBed.inject(HttpTestingController);

    const pending = service.logout();
    httpMock.expectOne('/sub/auth/keycloak-logout').flush({ error: 'csrf' }, { status: 403, statusText: 'Forbidden' });
    await new Promise((r) => setTimeout(r, 0));
    httpMock.expectOne('/sub/api/v1/site/bootstrap').flush({ csrf: 'fresh' });
    await new Promise((r) => setTimeout(r, 0));
    httpMock.expectOne('/sub/auth/keycloak-logout').flush({ ok: true, redirectUrl: 'javascript:alert(1)' });
    await pending;
    httpMock.verify();
    expect(assigned).toEqual(['/sub/']);

    // Protocol-relative //evil.com and arbitrary cross-origin URLs are rejected (NCS-004)
    for (const badUrl of ['//evil.com', '/\\evil.com', 'https://evil.com/phish', 'http://kc.test/realms/a/protocol/openid-connect/logout']) {
      assigned.length = 0;
      const p = service.logout();
      httpMock.expectOne('/sub/auth/keycloak-logout').flush({ ok: true, redirectUrl: badUrl });
      await p;
      expect(assigned).toEqual(['/sub/']);
    }

    // Legitimate HTTPS Keycloak OIDC end-session redirect works even when keycloakOrigin is absent
    assigned.length = 0;
    const oidcUrl = 'https://kc.test/realms/altered/protocol/openid-connect/logout?client_id=web';
    const okLogout = service.logout();
    httpMock.expectOne('/sub/auth/keycloak-logout').flush({ ok: true, redirectUrl: oidcUrl });
    await okLogout;
    httpMock.verify();
    expect(assigned).toEqual([oidcUrl]);

    TestBed.resetTestingModule();
    let submitted: { method: string; action: string; csrf: string } | null = null;
    const formDoc = {
      getElementById: () => null,
      defaultView: { location: { origin: 'https://ac.test', pathname: '/', search: '', hash: '', assign: () => undefined } },
      body: { appendChild: () => undefined },
      createElement: (tag: string) => {
        if (tag === 'input') return { type: '', name: '', value: '' };
        const children: { name: string; value: string }[] = [];
        const f = {
          method: '',
          action: '',
          appendChild: (c: { name: string; value: string }) => children.push(c),
          submit: () => {
            submitted = { method: f.method, action: f.action, csrf: children[0]?.value ?? '' };
          },
        };
        return f;
      },
    };
    setRuntimeConfigForTests({
      csrf: 'tok-local',
      auth: { provider: 'local', loginUrl: '/pages/login', logoutUrl: '/auth/local-logout', allowRegister: false },
    });
    TestBed.configureTestingModule({ providers: [{ provide: DOCUMENT, useValue: formDoc }, { provide: HttpClient, useValue: null }] });
    await TestBed.inject(AuthService).logout();
    expect(submitted).toEqual({ method: 'POST', action: '/auth/local-logout', csrf: 'tok-local' });
  });
});
