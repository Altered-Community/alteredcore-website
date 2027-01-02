import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService, resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import type { AdminSession } from '../core/admin.models';
import { AdminSessionService } from '../core/admin-session.service';
import { AdminShellComponent } from './admin-shell';

@Component({ template: '' })
class DummyAdminRoute {}

function mockSession(overrides: Partial<AdminSession> = {}): AdminSession {
  return {
    user: { id: 1, username: 'alice', email: null, isSuperAdmin: true },
    isTrueSuperAdmin: true,
    realGroup: { id: 1, name: 'Super Admin', color: '#7c3aed', icon: 'shield' },
    effective: {
      canAccessAdmin: true,
      canReadonlyAll: true,
      canCreate: true,
      canEdit: true,
      canPublish: true,
      canDelete: true,
      canPreview: true,
      sections: ['news', 'users', 'maintenance', 'cardref-cards'],
    },
    preview: {
      enabled: true,
      activeGroupId: null,
      activeGroupName: null,
      groups: [{ id: 2, name: 'Rédacteur', color: '#3b82f6', icon: 'pencil' }],
    },
    activeFeatures: ['card-referential', 'cards'],
    featureAdminSections: [],
    flags: {
      maintenanceEnabled: true,
      translateEnabled: false,
      listmonkEnabled: false,
      listmonkUrl: '',
      cardApiDrivesFrontier: false,
      storeKcUserData: false,
    },
    ...overrides,
  };
}

async function setupShell(sessionOverride: Partial<AdminSession> = {}, extraProviders: object[] = []) {
  setRuntimeConfigForTests({ siteName: 'AlteredCore' });
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([
        { path: '', component: DummyAdminRoute },
        { path: 'admin', component: DummyAdminRoute },
        { path: 'admin/news', component: DummyAdminRoute },
      ]),
      ...extraProviders,
    ],
  });
  const http = TestBed.inject(HttpTestingController);
  const session = TestBed.inject(AdminSessionService);
  const router = TestBed.inject(Router);
  const bootstrap = TestBed.inject(SiteBootstrapService);

  const load = session.ensureLoaded();
  http.expectOne('/api/v1/admin/session').flush(mockSession(sessionOverride));
  await load;

  const fixture = TestBed.createComponent(AdminShellComponent);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, http, session, router, bootstrap };
}

describe('AdminShellComponent', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    resetRuntimeConfigForTests();
    TestBed.resetTestingModule();
  });

  it('filters navigation items by RBAC sections and active features and shows maintenance indicator', async () => {
    const { el, http } = await setupShell({
      isTrueSuperAdmin: false,
      effective: {
        canAccessAdmin: true,
        canReadonlyAll: false,
        canCreate: true,
        canEdit: true,
        canPublish: false,
        canDelete: false,
        canPreview: false,
        sections: ['news', 'maintenance', 'cardref-cards', 'events-settings'],
      },
      preview: { enabled: false, activeGroupId: null, activeGroupName: null, groups: [] },
      activeFeatures: ['card-referential'],
    });

    const links = Array.from(el.querySelectorAll<HTMLAnchorElement>('.admin-nav-link')).map((a) => a.getAttribute('href'));
    expect(links).toContain('/admin');
    expect(links).toContain('/admin/news');
    expect(links).toContain('/admin/maintenance');
    expect(links).toContain('/admin/cardref/cards');
    expect(links).not.toContain('/admin/users');
    // events feature is not in activeFeatures, so even with section permission it stays hidden in nav
    expect(links).not.toContain('/admin/features/events');
    expect(el.querySelector('#admin-preview-select')).toBeNull();
    expect(el.querySelector('.ac-badge--orange')).not.toBeNull();
    http.verify();
  });

  it('renders group preview selector and active preview banner for Super Admin', async () => {
    const { el, http } = await setupShell({
      preview: {
        enabled: true,
        activeGroupId: 2,
        activeGroupName: 'Rédacteur',
        groups: [{ id: 2, name: 'Rédacteur', color: '#3b82f6', icon: 'pencil' }],
      },
    });

    const previewSelect = el.querySelector<HTMLSelectElement>('#admin-preview-select');
    expect(previewSelect).not.toBeNull();
    expect(previewSelect?.value).toBe('2');
    expect(el.querySelector('.admin-preview-banner')?.textContent).toContain('Rédacteur');
    http.verify();
  });

  it('onPreviewChange calls preview endpoint, refreshes site bootstrap, notifies info, and navigates to /admin', async () => {
    const { fixture, el, http, session, router, bootstrap } = await setupShell();
    await router.navigateByUrl('/admin/news');
    const refreshSpy = vi.spyOn(bootstrap, 'refresh');

    const previewSelect = el.querySelector<HTMLSelectElement>('#admin-preview-select')!;
    previewSelect.value = '2';
    previewSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    // Busy lock prevents overlapping switches while first request is in flight
    expect(previewSelect.disabled).toBe(true);
    previewSelect.value = '';
    previewSelect.dispatchEvent(new Event('change'));

    const previewReq = http.expectOne('/api/v1/admin/session/preview');
    expect(previewReq.request.method).toBe('POST');
    expect(previewReq.request.body).toEqual({ groupId: 2 });
    previewReq.flush(
      mockSession({
        preview: {
          enabled: true,
          activeGroupId: 2,
          activeGroupName: 'Rédacteur',
          groups: [{ id: 2, name: 'Rédacteur', color: '#3b82f6', icon: 'pencil' }],
        },
      }),
    );

    await fixture.whenStable();
    http.expectOne('/api/v1/site/bootstrap').flush({});
    await fixture.whenStable();
    fixture.detectChanges();

    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(session.toast()?.tone).toBe('info');
    expect(session.toast()?.text).toContain('Aperçu de groupe activé');
    expect(router.url).toBe('/admin');
    expect(previewSelect.disabled).toBe(false);
    http.verify();
  });

  it('keeps current route and shows danger toast when preview change fails', async () => {
    const { fixture, el, http, session, router, bootstrap } = await setupShell();
    await router.navigateByUrl('/admin/news');
    const refreshSpy = vi.spyOn(bootstrap, 'refresh');

    const previewSelect = el.querySelector<HTMLSelectElement>('#admin-preview-select')!;
    previewSelect.value = '2';
    previewSelect.dispatchEvent(new Event('change'));
    const previewReq = http.expectOne('/api/v1/admin/session/preview');
    previewReq.flush({ error: 'Refusé' }, { status: 403, statusText: 'Forbidden' });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(refreshSpy).not.toHaveBeenCalled();
    expect(router.url).toBe('/admin/news');
    expect(session.toast()?.tone).toBe('danger');
    expect(session.toast()?.text).toBe('Refusé');
    expect(el.querySelector('ac-toast')?.getAttribute('role')).toBe('alert');
    http.verify();
  });

  it('exitPreview sends null groupId, refreshes bootstrap, clears banner, and redirects to /admin', async () => {
    const { fixture, el, http, session, router, bootstrap } = await setupShell({
      preview: {
        enabled: true,
        activeGroupId: 2,
        activeGroupName: 'Rédacteur',
        groups: [{ id: 2, name: 'Rédacteur', color: '#3b82f6', icon: 'pencil' }],
      },
    });
    await router.navigateByUrl('/admin/news');
    const refreshSpy = vi.spyOn(bootstrap, 'refresh');

    const exitBtn = el.querySelector<HTMLButtonElement>('.admin-preview-banner button')!;
    exitBtn.click();
    fixture.detectChanges();

    const previewReq = http.expectOne('/api/v1/admin/session/preview');
    expect(previewReq.request.body).toEqual({ groupId: null });
    previewReq.flush(mockSession());
    await vi.waitFor(() => expect(refreshSpy).toHaveBeenCalledTimes(1));
    http.expectOne('/api/v1/site/bootstrap').flush({});
    await vi.waitFor(() => expect(router.url).toBe('/admin'));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(el.querySelector('.admin-preview-banner')).toBeNull();
    expect(session.toast()?.tone).toBe('info');
    expect(session.toast()?.text).toContain('Mode aperçu désactivé');
    expect(router.url).toBe('/admin');
    http.verify();
  });

  it('logout resets admin session, invokes AuthService.logout, navigates home, and guards double clicks', async () => {
    let resolveLogout!: () => void;
    const logoutPromise = new Promise<void>((resolve) => {
      resolveLogout = resolve;
    });
    const authMock = {
      user: () => null,
      logout: vi.fn(() => logoutPromise),
    };
    const { fixture, el, http, session, router } = await setupShell({}, [{ provide: AuthService, useValue: authMock }]);
    await router.navigateByUrl('/admin/news');
    const resetSpy = vi.spyOn(session, 'reset');

    const logoutBtn = el.querySelector<HTMLButtonElement>('.admin-sidebar__foot button[variant="danger"]')!;
    logoutBtn.click();
    fixture.detectChanges();

    // Second click while loggingOut is true should be ignored
    expect(logoutBtn.disabled).toBe(true);
    logoutBtn.click();

    expect(resetSpy).toHaveBeenCalledTimes(1);
    expect(authMock.logout).toHaveBeenCalledTimes(1);
    expect(session.session()).toBeNull();

    resolveLogout();
    await vi.waitFor(() => expect(router.url).toBe('/'));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(router.url).toBe('/');
    expect(logoutBtn.disabled).toBe(false);
    http.verify();
  });

  it('toggles mobile drawer and closes it on Escape, scrim click, and NavigationEnd', async () => {
    const { fixture, el, http, router } = await setupShell();

    const menuBtn = el.querySelector<HTMLButtonElement>('.admin-topbar button[aria-expanded]')!;
    const sidebar = el.querySelector<HTMLElement>('.admin-sidebar')!;

    expect(menuBtn.getAttribute('aria-expanded')).toBe('false');
    expect(sidebar.classList.contains('is-open')).toBe(false);
    expect(el.querySelector('.admin-scrim')).toBeNull();

    // Open and close via Escape
    menuBtn.click();
    fixture.detectChanges();
    expect(menuBtn.getAttribute('aria-expanded')).toBe('true');
    expect(sidebar.classList.contains('is-open')).toBe(true);
    expect(el.querySelector('.admin-scrim')).not.toBeNull();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(menuBtn.getAttribute('aria-expanded')).toBe('false');
    expect(sidebar.classList.contains('is-open')).toBe(false);
    expect(el.querySelector('.admin-scrim')).toBeNull();

    // Open and close via scrim click
    menuBtn.click();
    fixture.detectChanges();
    el.querySelector<HTMLElement>('.admin-scrim')!.click();
    fixture.detectChanges();
    expect(sidebar.classList.contains('is-open')).toBe(false);

    // Open and close via NavigationEnd
    menuBtn.click();
    fixture.detectChanges();
    expect(sidebar.classList.contains('is-open')).toBe(true);
    await router.navigateByUrl('/admin/news');
    fixture.detectChanges();
    expect(sidebar.classList.contains('is-open')).toBe(false);

    http.verify();
  });

  it('resets auto-dismiss timer when toastId changes and keeps danger/zero-duration toasts persistent with close button', async () => {
    vi.useFakeTimers();
    const { fixture, el, http, session } = await setupShell();

    // First auto-dismissing success toast (4500ms default)
    session.notify('Première notification', 'success');
    fixture.detectChanges();
    expect(el.querySelector('ac-toast')?.getAttribute('role')).toBe('status');
    expect(el.querySelector('.ac-toast__close')).toBeNull();
    const firstId = session.toast()!.id;

    // Advance 3000ms, then replace with a second toast -> toastId increments and resets the 4500ms timer
    vi.advanceTimersByTime(3000);
    session.notify('Deuxième notification', 'info');
    fixture.detectChanges();
    const secondId = session.toast()!.id;
    expect(secondId).toBeGreaterThan(firstId);

    // 2000ms later (5000ms since first toast, 2000ms since second): must still be visible
    vi.advanceTimersByTime(2000);
    fixture.detectChanges();
    expect(session.toast()?.id).toBe(secondId);

    // Stale dismiss for the first toast id must NOT clear the active second toast
    session.dismissToast(firstId);
    expect(session.toast()?.id).toBe(secondId);

    // Remaining 2500ms elapses -> second toast auto-dismisses
    vi.advanceTimersByTime(2500);
    fixture.detectChanges();
    expect(session.toast()).toBeNull();
    expect(el.querySelector('ac-toast')).toBeNull();

    // Danger toast stays persistent past 4500ms and exposes close button
    session.notify('Accès refusé', 'danger');
    fixture.detectChanges();
    const dangerToast = el.querySelector('ac-toast');
    expect(dangerToast?.getAttribute('role')).toBe('alert');
    vi.advanceTimersByTime(10_000);
    fixture.detectChanges();
    expect(session.toast()?.text).toBe('Accès refusé');

    const closeBtn = dangerToast?.querySelector<HTMLButtonElement>('.ac-toast__close');
    expect(closeBtn).not.toBeNull();
    closeBtn?.click();
    fixture.detectChanges();
    expect(session.toast()).toBeNull();

    // Explicit durationMs: 0 keeps an info toast persistent with close button
    session.notify('Message persistant', 'info', 0);
    fixture.detectChanges();
    vi.advanceTimersByTime(10_000);
    fixture.detectChanges();
    expect(session.toast()?.text).toBe('Message persistant');
    expect(el.querySelector('.ac-toast__close')).not.toBeNull();
    el.querySelector<HTMLButtonElement>('.ac-toast__close')!.click();
    fixture.detectChanges();
    expect(session.toast()).toBeNull();

    http.verify();
  });
});
