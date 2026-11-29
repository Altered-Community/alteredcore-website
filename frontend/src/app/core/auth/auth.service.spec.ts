import { DOCUMENT } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, type ActivatedRouteSnapshot, type RouterStateSnapshot } from '@angular/router';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../bootstrap/site-bootstrap.service';
import { authGuard } from './auth.guard';
import { AuthService, AuthSession } from './auth.service';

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
});
