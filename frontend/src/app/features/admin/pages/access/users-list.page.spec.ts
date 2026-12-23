import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, type ParamMap, provideRouter, Router } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AcOverlayService } from '../../../../ui/overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminUserListItem, AdminUsersListResponse } from '../../core/admin.models';
import { AdminUsersListPage } from './users-list.page';

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(reason?: unknown): void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const GROUPS = [
  { id: 1, name: 'Super Admin', color: '#7c3aed' },
  { id: 2, name: 'Editors', color: '#3b82f6' },
  { id: 3, name: 'Moderators', color: '#10b981' },
];

const USER_ALICE: AdminUserListItem = {
  id: 1,
  kcSub: 'sub-alice-0001',
  email: 'alice@example.com',
  username: 'alice',
  isAdmin: true,
  adminUsername: 'alice_admin',
  langPref: 'fr',
  groupId: 1,
  groupName: 'Super Admin',
  groupColor: '#7c3aed',
  createdAt: '2026-01-10T10:00:00Z',
  isSelf: true,
  canEdit: true,
  canSetGroup: false,
  canDelete: false,
};

const USER_BOB: AdminUserListItem = {
  id: 2,
  kcSub: null,
  email: 'bob@example.com',
  username: 'bob',
  isAdmin: false,
  adminUsername: null,
  langPref: null,
  groupId: 2,
  groupName: 'Editors',
  groupColor: '#3b82f6',
  createdAt: '2026-02-15T12:00:00Z',
  isSelf: false,
  canEdit: true,
  canSetGroup: true,
  canDelete: true,
};

function makeResponse(overrides: Partial<AdminUsersListResponse> = {}): AdminUsersListResponse {
  return {
    items: [USER_ALICE, USER_BOB],
    total: 2,
    page: 1,
    pageSize: 25,
    totalPages: 1,
    groups: GROUPS,
    assignableGroups: GROUPS,
    isTrueSuperAdmin: true,
    storeKcUserData: false,
    ...overrides,
  };
}

function createSessionStub(opts: { isTrueSuperAdmin?: boolean; canCreate?: boolean } = {}) {
  return {
    isTrueSuperAdmin: signal(opts.isTrueSuperAdmin ?? true),
    canCreate: vi.fn(() => opts.canCreate ?? true),
    notify: vi.fn(),
  };
}

async function flush(fixture: ReturnType<typeof TestBed.createComponent<AdminUsersListPage>>): Promise<void> {
  fixture.detectChanges();
  await Promise.resolve();
  await Promise.resolve();
  await fixture.whenStable();
  fixture.detectChanges();
}

describe('AdminUsersListPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('binds [selected] options after async load for both filter and inline row group selects', async () => {
    const queryParamMap$ = new BehaviorSubject<ParamMap>(convertToParamMap({ group: '2' }));
    const deferredList = createDeferred<AdminUsersListResponse>();
    const api = {
      listUsers: vi.fn().mockReturnValueOnce(deferredList.promise),
      setUserGroup: vi.fn(),
      deleteUser: vi.fn(),
      forceLogoutAllUsers: vi.fn(),
    };

    TestBed.configureTestingModule({
      imports: [AdminUsersListPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: createSessionStub() },
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParamMap$.asObservable() } },
      ],
    });

    const fixture = TestBed.createComponent(AdminUsersListPage);
    fixture.detectChanges();

    expect(api.listUsers).toHaveBeenCalledWith({
      q: undefined,
      group: '2',
      page: 1,
      pageSize: 25,
    });

    // Resolve asynchronously after initial render so options appear post-mount.
    deferredList.resolve(makeResponse({ items: [USER_BOB], total: 1 }));
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const filterSelect = el.querySelector<HTMLSelectElement>('#users-filter-group')!;
    const selectedFilterOption = filterSelect.querySelector<HTMLOptionElement>('option[value="2"]');
    expect(selectedFilterOption?.selected).toBe(true);
    expect(filterSelect.value).toBe('2');

    const inlineSelect = el.querySelector<HTMLSelectElement>('.users-inline-select')!;
    const selectedInlineOption = inlineSelect.querySelector<HTMLOptionElement>('option[value="2"]');
    expect(selectedInlineOption?.selected).toBe(true);
    expect(inlineSelect.value).toBe('2');
  });

  it('filters by search query, group select, and reset, and reacts to queryParamMap changes', async () => {
    const queryParamMap$ = new BehaviorSubject<ParamMap>(convertToParamMap({}));
    const api = {
      listUsers: vi.fn().mockResolvedValue(makeResponse()),
      setUserGroup: vi.fn(),
      deleteUser: vi.fn(),
      forceLogoutAllUsers: vi.fn(),
    };

    TestBed.configureTestingModule({
      imports: [AdminUsersListPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: createSessionStub() },
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParamMap$.asObservable() } },
      ],
    });

    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const fixture = TestBed.createComponent(AdminUsersListPage);
    await flush(fixture);
    expect(api.listUsers).toHaveBeenCalledTimes(1);

    const el = fixture.nativeElement as HTMLElement;
    const searchInput = el.querySelector<HTMLInputElement>('#users-search-q')!;
    searchInput.value = '  bob  ';
    searchInput.dispatchEvent(new Event('input'));
    el.querySelector<HTMLFormElement>('form.admin-toolbar')!.dispatchEvent(new Event('submit'));
    await flush(fixture);

    expect(api.listUsers).toHaveBeenLastCalledWith({
      q: 'bob',
      group: undefined,
      page: 1,
      pageSize: 25,
    });
    expect(navSpy).toHaveBeenLastCalledWith(
      [],
      expect.objectContaining({
        queryParams: { q: 'bob', group: null, page: null },
        replaceUrl: true,
      }),
    );

    const groupFilter = el.querySelector<HTMLSelectElement>('#users-filter-group')!;
    groupFilter.value = '3';
    groupFilter.dispatchEvent(new Event('change'));
    await flush(fixture);

    expect(api.listUsers).toHaveBeenLastCalledWith({
      q: 'bob',
      group: '3',
      page: 1,
      pageSize: 25,
    });

    // Equivalent queryParamMap emission is deduplicated.
    const callsBeforeDup = api.listUsers.mock.calls.length;
    queryParamMap$.next(convertToParamMap({ q: ' bob ', group: '3', page: '1' }));
    await flush(fixture);
    expect(api.listUsers).toHaveBeenCalledTimes(callsBeforeDup);

    // Distinct reactive queryParamMap update triggers reload with new values.
    queryParamMap$.next(convertToParamMap({ q: 'alice', group: '1', page: '2' }));
    await flush(fixture);
    expect(api.listUsers).toHaveBeenLastCalledWith({
      q: 'alice',
      group: '1',
      page: 2,
      pageSize: 25,
    });
    expect(searchInput.value).toBe('alice');

    // Reset filters clears q, group, and page.
    const resetBtn = Array.from(el.querySelectorAll<HTMLButtonElement>('form.admin-toolbar button')).find((b) =>
      b.textContent?.includes('Réinitialiser'),
    );
    expect(resetBtn).toBeDefined();
    resetBtn!.click();
    await flush(fixture);

    expect(api.listUsers).toHaveBeenLastCalledWith({
      q: undefined,
      group: undefined,
      page: 1,
      pageSize: 25,
    });
  });

  it('rejects stale list responses resolving out of order via loadSeq', async () => {
    const firstReq = createDeferred<AdminUsersListResponse>();
    const secondReq = createDeferred<AdminUsersListResponse>();
    const queryParamMap$ = new BehaviorSubject<ParamMap>(convertToParamMap({ q: 'first' }));
    const api = {
      listUsers: vi.fn().mockReturnValueOnce(firstReq.promise).mockReturnValueOnce(secondReq.promise),
      setUserGroup: vi.fn(),
      deleteUser: vi.fn(),
      forceLogoutAllUsers: vi.fn(),
    };

    TestBed.configureTestingModule({
      imports: [AdminUsersListPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: createSessionStub() },
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParamMap$.asObservable() } },
      ],
    });

    const fixture = TestBed.createComponent(AdminUsersListPage);
    fixture.detectChanges();

    // Trigger second request before first finishes.
    queryParamMap$.next(convertToParamMap({ q: 'second' }));
    fixture.detectChanges();

    // Resolve newer request first.
    secondReq.resolve(makeResponse({ items: [USER_BOB], total: 1 }));
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('bob@example.com');
    expect(el.textContent).not.toContain('alice@example.com');

    // Late resolution of stale first request must be ignored.
    firstReq.resolve(makeResponse({ items: [USER_ALICE], total: 1 }));
    await flush(fixture);

    expect(el.textContent).toContain('bob@example.com');
    expect(el.textContent).not.toContain('alice@example.com');
    expect(el.querySelector('.admin-loading')).toBeNull();
  });

  it('updates inline group membership on success and reverts select value on error', async () => {
    const api = {
      listUsers: vi.fn().mockResolvedValue(makeResponse({ items: [USER_BOB], total: 1 })),
      setUserGroup: vi
        .fn()
        .mockResolvedValueOnce({ id: 2, groupId: 3 })
        .mockRejectedValueOnce(new Error('Forbidden')),
      deleteUser: vi.fn(),
      forceLogoutAllUsers: vi.fn(),
    };
    const session = createSessionStub();

    TestBed.configureTestingModule({
      imports: [AdminUsersListPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: session },
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({})) } },
      ],
    });

    const fixture = TestBed.createComponent(AdminUsersListPage);
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const inlineSelect = el.querySelector<HTMLSelectElement>('.users-inline-select')!;

    // Success path: changes group to 3, notifies, reloads list.
    inlineSelect.value = '3';
    inlineSelect.dispatchEvent(new Event('change'));
    await flush(fixture);

    expect(api.setUserGroup).toHaveBeenCalledWith(2, 3);
    expect(session.notify).toHaveBeenCalledWith('Groupe mis à jour.');
    expect(api.listUsers).toHaveBeenCalledTimes(2);

    // Error path: reverts DOM select value back to original groupId (2) and notifies danger.
    inlineSelect.value = '1';
    inlineSelect.dispatchEvent(new Event('change'));
    await flush(fixture);

    expect(api.setUserGroup).toHaveBeenLastCalledWith(2, 1);
    expect(inlineSelect.value).toBe('2');
    expect(session.notify).toHaveBeenLastCalledWith(expect.any(String), 'danger');
  });

  it('handles forceLogoutAll confirmation, cancellation, error toast, and super-admin visibility', async () => {
    const api = {
      listUsers: vi.fn().mockResolvedValue(makeResponse({ isTrueSuperAdmin: true })),
      setUserGroup: vi.fn(),
      deleteUser: vi.fn(),
      forceLogoutAllUsers: vi
        .fn()
        .mockResolvedValueOnce({ ok: true })
        .mockRejectedValueOnce(new Error('Backend down')),
    };
    const session = createSessionStub({ isTrueSuperAdmin: true });
    const overlay = {
      open: vi
        .fn()
        .mockReturnValueOnce({ afterClosed: of(false) })
        .mockReturnValueOnce({ afterClosed: of(true) })
        .mockReturnValueOnce({ afterClosed: of(true) }),
    };

    TestBed.configureTestingModule({
      imports: [AdminUsersListPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: session },
        { provide: AcOverlayService, useValue: overlay },
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({})) } },
      ],
    });

    const fixture = TestBed.createComponent(AdminUsersListPage);
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const logoutBtn = Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes('Déconnecter tout le monde'),
    );
    expect(logoutBtn).toBeDefined();

    // Cancelled confirmation does not call API.
    logoutBtn!.click();
    await flush(fixture);
    expect(api.forceLogoutAllUsers).not.toHaveBeenCalled();

    // Confirmed call succeeds and notifies.
    logoutBtn!.click();
    await flush(fixture);
    expect(api.forceLogoutAllUsers).toHaveBeenCalledTimes(1);
    expect(session.notify).toHaveBeenLastCalledWith('Toutes les sessions utilisateur ont été invalidées.');

    // Failed call notifies danger.
    logoutBtn!.click();
    await flush(fixture);
    expect(api.forceLogoutAllUsers).toHaveBeenCalledTimes(2);
    expect(session.notify).toHaveBeenLastCalledWith(expect.any(String), 'danger');

    // Non-super-admin does not see the button.
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [AdminUsersListPage],
      providers: [
        provideRouter([]),
        {
          provide: AdminApiService,
          useValue: { listUsers: vi.fn().mockResolvedValue(makeResponse({ isTrueSuperAdmin: false })) },
        },
        { provide: AdminSessionService, useValue: createSessionStub({ isTrueSuperAdmin: false }) },
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({})) } },
      ],
    });
    const nonSuperFixture = TestBed.createComponent(AdminUsersListPage);
    await flush(nonSuperFixture);
    expect((nonSuperFixture.nativeElement as HTMLElement).textContent).not.toContain('Déconnecter tout le monde');
  });
});
