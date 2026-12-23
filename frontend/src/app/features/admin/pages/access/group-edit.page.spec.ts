import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AcOverlayService } from '../../../../ui/overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminGroupDetail, AdminGroupSchemaResponse } from '../../core/admin.models';
import { AdminGroupEditPage } from './group-edit.page';

const MOCK_SCHEMA: AdminGroupSchemaResponse = {
  coreSections: [
    { key: 'news', label: 'Actualités', grantable: true },
    { key: 'pages', label: 'Pages', grantable: true },
    { key: 'users', label: 'Utilisateurs', grantable: false },
  ],
  featureGroups: [
    {
      featureId: 'cards',
      name: 'Altered Cards',
      icon: 'layers',
      active: true,
      sections: [
        { key: 'altered-json', labelEn: 'Altered JSON', labelFr: 'Altered JSON', grantable: true },
        { key: 'uniques-format', labelEn: 'Uniques format', labelFr: 'Format des Uniques', grantable: false },
      ],
    },
    {
      featureId: 'events',
      name: 'Events',
      icon: 'calendar',
      active: false,
      sections: [
        { key: 'events-settings', labelEn: 'Events Settings', labelFr: 'Paramètres Événements', grantable: true },
      ],
    },
  ],
  grantableCapabilities: {
    canAccessAdmin: true,
    canCreate: true,
    canEdit: true,
    canPublish: false,
    canDelete: false,
    canReadonlyAll: false,
    canPreview: true,
  },
};

const MOCK_GROUP: AdminGroupDetail = {
  id: 4,
  name: 'Rédacteurs',
  slug: 'redacteurs',
  color: '#1868d0',
  icon: 'pencil',
  canAccessAdmin: true,
  canCreate: true,
  canEdit: true,
  canPublish: false,
  canDelete: false,
  canReadonlyAll: false,
  canPreview: false,
  sections: ['news', 'users', 'altered-json', 'uniques-format'],
};

function createSessionStub() {
  return {
    canCreate: vi.fn().mockReturnValue(true),
    canEdit: vi.fn().mockReturnValue(true),
    notify: vi.fn(),
  };
}

async function flush(fixture: ReturnType<typeof TestBed.createComponent<AdminGroupEditPage>>): Promise<void> {
  fixture.detectChanges();
  await Promise.resolve();
  await Promise.resolve();
  await fixture.whenStable();
  fixture.detectChanges();
}

describe('AdminGroupEditPage', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('renders permission matrix, slug badge, own-group notice, and respects grantable bounds on shortcuts', async () => {
    const api = {
      getGroupSchema: vi.fn().mockResolvedValue(MOCK_SCHEMA),
      getGroup: vi.fn().mockResolvedValue({ item: MOCK_GROUP, isOwnGroup: true }),
      updateGroup: vi.fn().mockResolvedValue({ item: MOCK_GROUP }),
      createGroup: vi.fn(),
    };
    const session = createSessionStub();

    TestBed.configureTestingModule({
      imports: [AdminGroupEditPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: session },
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(convertToParamMap({ id: '4' })) },
        },
      ],
    });

    const fixture = TestBed.createComponent(AdminGroupEditPage);
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    expect(api.getGroupSchema).toHaveBeenCalledTimes(1);
    expect(api.getGroup).toHaveBeenCalledWith(4);

    // Slug badge, own-group notice, inactive feature badge
    expect(el.textContent).toContain('redacteurs');
    expect(el.textContent).toContain('Altered Cards');
    expect(el.textContent).toContain('Events');
    expect(el.querySelector('[data-feature-group="events"] .ac-badge')).not.toBeNull();
    expect(el.querySelectorAll('.ac-notice').length).toBeGreaterThanOrEqual(1);

    // Grantable vs non-grantable capabilities
    const capCreate = el.querySelector<HTMLInputElement>('#cap-create');
    const capPublish = el.querySelector<HTMLInputElement>('#cap-publish');
    const capDelete = el.querySelector<HTMLInputElement>('#cap-delete');
    expect(capCreate?.disabled).toBe(false);
    expect(capPublish?.disabled).toBe(true);
    expect(capDelete?.disabled).toBe(true);

    // Grantable vs non-grantable sections
    const secNews = el.querySelector<HTMLInputElement>('#sec-news');
    const secPages = el.querySelector<HTMLInputElement>('#sec-pages');
    const secUsers = el.querySelector<HTMLInputElement>('#sec-users');
    const secJson = el.querySelector<HTMLInputElement>('#sec-altered-json');
    const secUniques = el.querySelector<HTMLInputElement>('#sec-uniques-format');
    expect(secNews?.checked).toBe(true);
    expect(secPages?.checked).toBe(false);
    expect(secUsers?.checked).toBe(true);
    expect(secUsers?.disabled).toBe(true);
    expect(secUniques?.checked).toBe(true);
    expect(secUniques?.disabled).toBe(true);

    // Clear all core: unchecks grantable 'news', keeps non-grantable 'users' untouched
    el.querySelector<HTMLButtonElement>('[data-action="clear-all-core"]')?.click();
    fixture.detectChanges();
    expect(secNews?.checked).toBe(false);
    expect(secPages?.checked).toBe(false);
    expect(secUsers?.checked).toBe(true);

    // Select all core: checks grantable 'news' and 'pages', leaves non-grantable 'users' untouched
    el.querySelector<HTMLButtonElement>('[data-action="select-all-core"]')?.click();
    fixture.detectChanges();
    expect(secNews?.checked).toBe(true);
    expect(secPages?.checked).toBe(true);
    expect(secUsers?.checked).toBe(true);

    // Clear feature group 'cards': unchecks grantable 'altered-json', keeps non-grantable 'uniques-format'
    el.querySelector<HTMLButtonElement>('[data-action="clear-all-cards"]')?.click();
    fixture.detectChanges();
    expect(secJson?.checked).toBe(false);
    expect(secUniques?.checked).toBe(true);

    // Select all feature group 'cards': re-checks grantable 'altered-json', keeps non-grantable 'uniques-format'
    el.querySelector<HTMLButtonElement>('[data-action="select-all-cards"]')?.click();
    fixture.detectChanges();
    expect(secJson?.checked).toBe(true);
    expect(secUniques?.checked).toBe(true);
  });

  it('hides sub-capabilities and section blocks when canAccessAdmin is off and zeroes payload on save', async () => {
    const api = {
      getGroupSchema: vi.fn().mockResolvedValue(MOCK_SCHEMA),
      getGroup: vi.fn().mockResolvedValue({ item: MOCK_GROUP, isOwnGroup: false }),
      updateGroup: vi.fn().mockResolvedValue({ item: MOCK_GROUP }),
      createGroup: vi.fn(),
    };
    const session = createSessionStub();

    TestBed.configureTestingModule({
      imports: [AdminGroupEditPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: session },
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(convertToParamMap({ id: '4' })) },
        },
      ],
    });

    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    const fixture = TestBed.createComponent(AdminGroupEditPage);
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('#cap-create')).not.toBeNull();
    expect(el.querySelector('[data-section-block="core"]')).not.toBeNull();
    expect(el.querySelector('[data-section-block="features"]')).not.toBeNull();

    // Uncheck canAccessAdmin
    const accessCheck = el.querySelector<HTMLInputElement>('#cap-access-admin');
    expect(accessCheck?.checked).toBe(true);
    if (accessCheck) {
      accessCheck.checked = false;
      accessCheck.dispatchEvent(new Event('change'));
    }
    fixture.detectChanges();

    // Sub-capabilities and section blocks are hidden
    expect(el.querySelector('#cap-create')).toBeNull();
    expect(el.querySelector('#cap-edit')).toBeNull();
    expect(el.querySelector('#cap-publish')).toBeNull();
    expect(el.querySelector('#cap-delete')).toBeNull();
    expect(el.querySelector('#cap-readonly-all')).toBeNull();
    expect(el.querySelector('#cap-preview')).toBeNull();
    expect(el.querySelector('[data-section-block="core"]')).toBeNull();
    expect(el.querySelector('[data-section-block="features"]')).toBeNull();

    // Submit form and assert zeroed capabilities and empty sections
    const form = el.querySelector<HTMLFormElement>('form');
    form?.dispatchEvent(new Event('submit'));
    await flush(fixture);

    expect(api.updateGroup).toHaveBeenCalledWith(4, {
      name: 'Rédacteurs',
      color: '#1868d0',
      icon: 'pencil',
      canAccessAdmin: false,
      canCreate: false,
      canEdit: false,
      canPublish: false,
      canDelete: false,
      canReadonlyAll: false,
      canPreview: false,
      sections: [],
    });
    expect(session.notify).toHaveBeenCalled();
    expect(navSpy).toHaveBeenCalledWith('/admin/groups');
  });

  it('does not add non-grantable unchecked sections on Select All when creating a group', async () => {
    const api = {
      getGroupSchema: vi.fn().mockResolvedValue(MOCK_SCHEMA),
      getGroup: vi.fn(),
      createGroup: vi.fn().mockResolvedValue({ item: MOCK_GROUP }),
      updateGroup: vi.fn(),
    };
    const session = createSessionStub();

    TestBed.configureTestingModule({
      imports: [AdminGroupEditPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: session },
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(convertToParamMap({})) },
        },
      ],
    });

    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    const fixture = TestBed.createComponent(AdminGroupEditPage);
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const nameInput = el.querySelector<HTMLInputElement>('#group-name');
    if (nameInput) {
      nameInput.value = 'Contributeurs';
      nameInput.dispatchEvent(new Event('input'));
    }

    const accessCheck = el.querySelector<HTMLInputElement>('#cap-access-admin');
    if (accessCheck) {
      accessCheck.checked = true;
      accessCheck.dispatchEvent(new Event('change'));
    }
    fixture.detectChanges();

    el.querySelector<HTMLButtonElement>('[data-action="select-all-core"]')?.click();
    el.querySelector<HTMLButtonElement>('[data-action="select-all-cards"]')?.click();
    fixture.detectChanges();

    expect(el.querySelector<HTMLInputElement>('#sec-users')?.checked).toBe(false);
    expect(el.querySelector<HTMLInputElement>('#sec-uniques-format')?.checked).toBe(false);

    el.querySelector<HTMLFormElement>('form')?.dispatchEvent(new Event('submit'));
    await flush(fixture);

    expect(api.createGroup).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Contributeurs',
        canAccessAdmin: true,
        sections: ['news', 'pages', 'altered-json'],
      }),
    );
  });

  it('guards unsaved changes via canDeactivate and reloads cleanly on paramMap changes', async () => {
    let resolveStale!: (value: { item: AdminGroupDetail; isOwnGroup: boolean }) => void;
    const stalePromise = new Promise<{ item: AdminGroupDetail; isOwnGroup: boolean }>((resolve) => {
      resolveStale = resolve;
    });
    const paramMap$ = new BehaviorSubject(convertToParamMap({ id: '4' }));
    const api = {
      getGroupSchema: vi.fn().mockResolvedValue(MOCK_SCHEMA),
      getGroup: vi.fn().mockReturnValueOnce(stalePromise),
      updateGroup: vi.fn(),
      createGroup: vi.fn(),
    };
    const session = createSessionStub();
    const overlay = {
      open: vi
        .fn()
        .mockReturnValueOnce({ afterClosed: of(false) })
        .mockReturnValueOnce({ afterClosed: of(true) }),
    };

    TestBed.configureTestingModule({
      imports: [AdminGroupEditPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: session },
        { provide: AcOverlayService, useValue: overlay },
        { provide: ActivatedRoute, useValue: { paramMap: paramMap$.asObservable() } },
      ],
    });

    const fixture = TestBed.createComponent(AdminGroupEditPage);
    fixture.detectChanges();

    // Switch to create mode before stale getGroup(4) resolves
    paramMap$.next(convertToParamMap({}));
    await flush(fixture);

    resolveStale({ item: MOCK_GROUP, isOwnGroup: false });
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const nameInput = el.querySelector<HTMLInputElement>('#group-name');
    expect(nameInput?.value).toBe('');

    const cmp = fixture.componentInstance;
    expect(await cmp.canDeactivate()).toBe(true);
    expect(overlay.open).not.toHaveBeenCalled();

    if (nameInput) {
      nameInput.value = 'Modifié';
      nameInput.dispatchEvent(new Event('input'));
    }
    fixture.detectChanges();

    expect(await cmp.canDeactivate()).toBe(false);
    expect(await cmp.canDeactivate()).toBe(true);
    expect(overlay.open).toHaveBeenCalledTimes(2);
  });
});
