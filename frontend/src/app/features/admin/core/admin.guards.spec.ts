import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, type ActivatedRouteSnapshot, type RouterStateSnapshot, type UrlTree } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../../core/auth/auth.service';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { adminAuthGuard, adminSectionGuard } from './admin.guards';
import type { AdminSession } from './admin.models';
import { AdminSessionService } from './admin-session.service';

function makeSession(overrides: Partial<AdminSession> = {}): AdminSession {
  return {
    user: { id: 1, username: 'alice', email: 'alice@example.com', isSuperAdmin: false },
    isTrueSuperAdmin: false,
    realGroup: { id: 2, name: 'Rédacteur', color: '#3b82f6', icon: 'pencil' },
    effective: {
      canAccessAdmin: true,
      canReadonlyAll: false,
      canCreate: true,
      canEdit: true,
      canPublish: true,
      canDelete: false,
      canPreview: false,
      sections: ['news', 'media'],
    },
    preview: { enabled: false, activeGroupId: null, activeGroupName: null, groups: [] },
    activeFeatures: ['cards', 'card-referential'],
    featureAdminSections: [],
    flags: {
      maintenanceEnabled: false,
      translateEnabled: false,
      listmonkEnabled: false,
      listmonkUrl: '',
      cardApiDrivesFrontier: false,
      storeKcUserData: false,
    },
    ...overrides,
  };
}

describe('adminAuthGuard & adminSectionGuard', () => {
  afterEach(() => resetRuntimeConfigForTests());

  it('redirects unauthenticated local users to /pages/login with redirect param', async () => {
    setRuntimeConfigForTests({ user: null, auth: { provider: 'local', loginUrl: '/pages/login', logoutUrl: '/auth/logout' } });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const router = TestBed.inject(Router);
    const result = await TestBed.runInInjectionContext(() =>
      adminAuthGuard({} as ActivatedRouteSnapshot, { url: '/admin/news' } as RouterStateSnapshot),
    );
    expect(router.serializeUrl(result as UrlTree)).toBe('/pages/login?redirect=%2Fadmin%2Fnews');
  });

  it('invokes AuthService.login for unauthenticated Keycloak visitors', async () => {
    setRuntimeConfigForTests({ user: null, auth: { provider: 'keycloak', loginUrl: '/auth/login', logoutUrl: '/auth/logout' } });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const auth = TestBed.inject(AuthService);
    const loginSpy = vi.spyOn(auth, 'login').mockImplementation(() => undefined);

    const result = await TestBed.runInInjectionContext(() =>
      adminAuthGuard({} as ActivatedRouteSnapshot, { url: '/admin/pages' } as RouterStateSnapshot),
    );
    expect(result).toBe(false);
    expect(loginSpy).toHaveBeenCalledWith('/admin/pages');
  });

  it('redirects logged-in non-admin users back to / when /api/v1/admin/session returns 403', async () => {
    setRuntimeConfigForTests({
      user: { id: 2, username: 'bob', email: 'bob@example.com', sub: 'sub-2', isAdmin: false },
    });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const httpMock = TestBed.inject(HttpTestingController);
    const router = TestBed.inject(Router);
    const promise = TestBed.runInInjectionContext(() =>
      adminAuthGuard({} as ActivatedRouteSnapshot, { url: '/admin' } as RouterStateSnapshot),
    );
    httpMock.expectOne('/api/v1/admin/session').flush(
      { error: 'Admin access required.', code: 'admin_access_required' },
      { status: 403, statusText: 'Forbidden' },
    );
    expect(router.serializeUrl((await promise) as UrlTree)).toBe('/');
    httpMock.verify();
  });

  it('allows an admin previewing a non-admin group to re-enter /admin and exit preview', async () => {
    setRuntimeConfigForTests({
      user: { id: 1, username: 'alice', email: 'alice@example.com', sub: 'sub-1', isAdmin: false },
      flags: { isAdmin: false },
    });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const httpMock = TestBed.inject(HttpTestingController);
    const promise = TestBed.runInInjectionContext(() =>
      adminAuthGuard({} as ActivatedRouteSnapshot, { url: '/admin' } as RouterStateSnapshot),
    );
    httpMock.expectOne('/api/v1/admin/session').flush(
      makeSession({
        effective: {
          canAccessAdmin: false,
          canReadonlyAll: false,
          canCreate: false,
          canEdit: false,
          canPublish: false,
          canDelete: false,
          canPreview: false,
          sections: [],
        },
        preview: {
          enabled: true,
          activeGroupId: 3,
          activeGroupName: 'Users',
          groups: [{ id: 3, name: 'Users', color: '#6b7280', icon: 'user' }],
        },
      }),
    );
    expect(await promise).toBe(true);
    httpMock.verify();
  });

  it('allows admin users once session loads with canAccessAdmin', async () => {
    setRuntimeConfigForTests({
      user: { id: 1, username: 'alice', email: 'alice@example.com', sub: 'sub-1', isAdmin: true },
    });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const httpMock = TestBed.inject(HttpTestingController);
    const promise = TestBed.runInInjectionContext(() =>
      adminAuthGuard({} as ActivatedRouteSnapshot, { url: '/admin' } as RouterStateSnapshot),
    );

    const req = httpMock.expectOne('/api/v1/admin/session');
    req.flush(makeSession());
    expect(await promise).toBe(true);
    httpMock.verify();
  });

  it('allows granted sections and redirects denied sections to /admin with danger toast', async () => {
    setRuntimeConfigForTests({
      user: { id: 1, username: 'alice', email: 'alice@example.com', sub: 'sub-1', isAdmin: true },
    });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const httpMock = TestBed.inject(HttpTestingController);
    const router = TestBed.inject(Router);
    const session = TestBed.inject(AdminSessionService);

    const allowedPromise = TestBed.runInInjectionContext(() =>
      adminSectionGuard('news')({} as ActivatedRouteSnapshot, { url: '/admin/news' } as RouterStateSnapshot),
    );
    httpMock.expectOne('/api/v1/admin/session').flush(makeSession());
    expect(await allowedPromise).toBe(true);

    const denied = await TestBed.runInInjectionContext(() =>
      adminSectionGuard('users')({} as ActivatedRouteSnapshot, { url: '/admin/users' } as RouterStateSnapshot),
    );
    expect(router.serializeUrl(denied as UrlTree)).toBe('/admin');
    expect(session.toast()?.tone).toBe('danger');
    httpMock.verify();
  });
});
