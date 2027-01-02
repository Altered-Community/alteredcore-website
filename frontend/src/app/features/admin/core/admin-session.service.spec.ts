import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests, SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import type { AdminSession } from './admin.models';
import { AdminSessionService } from './admin-session.service';

describe('AdminSessionService', () => {
  afterEach(() => resetRuntimeConfigForTests());

  function setup(): { svc: AdminSessionService; http: HttpTestingController } {
    setRuntimeConfigForTests({});
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    return {
      svc: TestBed.inject(AdminSessionService),
      http: TestBed.inject(HttpTestingController),
    };
  }

  it('distinguishes readonly-all viewing from explicit section writes', async () => {
    const { svc, http } = setup();
    const pending = svc.ensureLoaded();
    const sess: AdminSession = {
      user: { id: 3, username: 'reviewer', email: null, isSuperAdmin: false },
      isTrueSuperAdmin: false,
      realGroup: { id: 2, name: 'Auditeur', color: '#6b7280', icon: 'eye' },
      effective: {
        canAccessAdmin: true,
        canReadonlyAll: true,
        canCreate: true,
        canEdit: true,
        canPublish: false,
        canDelete: false,
        canPreview: false,
        sections: ['news'],
      },
      preview: { enabled: false, activeGroupId: null, activeGroupName: null, groups: [] },
      activeFeatures: ['cards'],
      featureAdminSections: [],
      flags: {
        maintenanceEnabled: false,
        translateEnabled: false,
        listmonkEnabled: false,
        listmonkUrl: '',
        cardApiDrivesFrontier: false,
        storeKcUserData: false,
      },
    };
    http.expectOne('/api/v1/admin/session').flush(sess);
    await pending;

    expect(svc.hasSection('users')).toBe(true);
    expect(svc.hasExplicitSection('users')).toBe(false);
    expect(svc.canEdit('users')).toBe(false);
    expect(svc.canEdit('news')).toBe(true);
    expect(svc.canPublish('news')).toBe(false);
    expect(svc.isFeatureActive('cards')).toBe(true);
    expect(svc.isFeatureActive('events')).toBe(false);
    http.verify();
  });

  it('opens the card sections only when the server lists them (Keycloak roles)', async () => {
    const { svc, http } = setup();
    const sess = (sections: string[], isTrueSuperAdmin: boolean): AdminSession => ({
      user: { id: 1, username: 'alice', email: null, isSuperAdmin: isTrueSuperAdmin },
      isTrueSuperAdmin,
      realGroup: null,
      effective: {
        canAccessAdmin: true,
        canReadonlyAll: true,
        canCreate: false,
        canEdit: false,
        canPublish: false,
        canDelete: false,
        canPreview: false,
        sections,
      },
      preview: { enabled: false, activeGroupId: null, activeGroupName: null, groups: [] },
      activeFeatures: [],
      featureAdminSections: [],
      flags: {
        maintenanceEnabled: false,
        translateEnabled: false,
        listmonkEnabled: false,
        listmonkUrl: '',
        cardApiDrivesFrontier: false,
        storeKcUserData: false,
      },
    });
    for (const superAdmin of [false, true]) {
      svc.reset();
      const pending = svc.ensureLoaded();
      http.expectOne('/api/v1/admin/session').flush(sess(['cardref-lore'], superAdmin));
      await pending;
      expect(svc.hasSection('cardref-lore')).toBe(true);
      expect(svc.hasSection('cardref-cards')).toBe(false);
      expect(svc.hasExplicitSection('cardref-cards')).toBe(false);
      expect(svc.hasSection('users')).toBe(true);
    }
    http.verify();
  });

  it('switches group preview and updates effective permissions', async () => {
    const { svc, http } = setup();
    const p1 = svc.ensureLoaded();
    const base: AdminSession = {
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
        sections: ['news', 'users'],
      },
      preview: {
        enabled: true,
        activeGroupId: null,
        activeGroupName: null,
        groups: [{ id: 2, name: 'Éditeur', color: '#3b82f6', icon: 'pencil' }],
      },
      activeFeatures: ['cards'],
      featureAdminSections: [],
      flags: {
        maintenanceEnabled: false,
        translateEnabled: false,
        listmonkEnabled: false,
        listmonkUrl: '',
        cardApiDrivesFrontier: false,
        storeKcUserData: false,
      },
    };
    http.expectOne('/api/v1/admin/session').flush(base);
    await p1;

    const p2 = svc.setPreviewGroup(2);
    const req = http.expectOne('/api/v1/admin/session/preview');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ groupId: 2 });
    req.flush({
      ...base,
      isTrueSuperAdmin: false,
      effective: { ...base.effective, canReadonlyAll: false, canDelete: false, sections: ['news'] },
      preview: { ...base.preview, activeGroupId: 2, activeGroupName: 'Éditeur' },
    });
    expect(await p2).toBe(true);
    expect(svc.preview()?.activeGroupId).toBe(2);
    expect(svc.hasSection('users')).toBe(false);
    expect(svc.canEdit('news')).toBe(true);
    http.verify();
  });

  it('resets cached session when AuthService user logs out or changes, but not on same-user refresh', async () => {
    setRuntimeConfigForTests({
      user: { id: 1, username: 'alice', email: null, sub: 'sub-1', isAdmin: true },
    });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const svc = TestBed.inject(AdminSessionService);
    const http = TestBed.inject(HttpTestingController);
    const bootstrap = TestBed.inject(SiteBootstrapService);

    const p1 = svc.ensureLoaded();
    http.expectOne('/api/v1/admin/session').flush({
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
        sections: ['news'],
      },
      preview: { enabled: false, activeGroupId: null, activeGroupName: null, groups: [] },
      activeFeatures: [],
      featureAdminSections: [],
      flags: {
        maintenanceEnabled: false,
        translateEnabled: false,
        listmonkEnabled: false,
        listmonkUrl: '',
        cardApiDrivesFrontier: false,
        storeKcUserData: false,
      },
    });
    await p1;
    expect(svc.session()).not.toBeNull();

    // Same user identity (new object reference from bootstrap refresh) keeps session intact
    bootstrap.setAuthState({ id: 1, username: 'alice', email: null, sub: 'sub-1', isAdmin: true });
    TestBed.tick();
    expect(svc.session()).not.toBeNull();

    // Logout resets cached admin session
    bootstrap.setAuthState(null);
    TestBed.tick();
    expect(svc.session()).toBeNull();
    http.verify();
  });

  it('forwards optional durationMs on notify()', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const svc = TestBed.inject(AdminSessionService);
    svc.notify('Persistent info', 'info', 0);
    expect(svc.toast()).toMatchObject({ text: 'Persistent info', tone: 'info', durationMs: 0 });
    svc.notify('Quick', 'success', 2500);
    expect(svc.toast()).toMatchObject({ text: 'Quick', tone: 'success', durationMs: 2500 });
    svc.notify('Default', 'danger');
    expect(svc.toast()?.durationMs).toBeUndefined();
  });
});
