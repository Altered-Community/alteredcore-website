import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, type ParamMap, provideRouter, Router } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AcOverlayService } from '../../../../ui/overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminUserDetailResponse, AdminUsersListResponse } from '../../core/admin.models';
import { AdminUserEditPage } from './user-edit.page';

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
];

const USER_ONE: AdminUserDetailResponse = {
  item: {
    id: 1,
    kcSub: null,
    email: 'alice@example.com',
    username: 'alice',
    isAdmin: true,
    adminUsername: 'alice_admin',
    langPref: 'fr',
    groupId: 1,
  },
  kcDataLocked: false,
  showAdminCreds: true,
  isSelf: false,
  assignableGroups: GROUPS,
};

const USER_TWO: AdminUserDetailResponse = {
  item: {
    id: 2,
    kcSub: '9a8b7c6d-1234-5678-abcd-ef0123456789',
    email: 'bob@example.com',
    username: 'bob',
    isAdmin: false,
    adminUsername: null,
    langPref: 'en',
    groupId: 2,
  },
  kcDataLocked: true,
  showAdminCreds: false,
  isSelf: false,
  assignableGroups: GROUPS,
};

const EMPTY_USERS_LIST: AdminUsersListResponse = {
  items: [],
  total: 0,
  page: 1,
  pageSize: 1,
  totalPages: 1,
  groups: GROUPS,
  assignableGroups: GROUPS,
  isTrueSuperAdmin: true,
  storeKcUserData: false,
};

function createSessionStub(opts: { isTrueSuperAdmin?: boolean; canCreate?: boolean; canEdit?: boolean } = {}) {
  return {
    isTrueSuperAdmin: signal(opts.isTrueSuperAdmin ?? true),
    canCreate: vi.fn(() => opts.canCreate ?? true),
    canEdit: vi.fn(() => opts.canEdit ?? true),
    notify: vi.fn(),
  };
}

function setInputValue(el: HTMLInputElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('input'));
}

async function flush(fixture: ReturnType<typeof TestBed.createComponent<AdminUserEditPage>>): Promise<void> {
  fixture.detectChanges();
  await Promise.resolve();
  await Promise.resolve();
  await fixture.whenStable();
  fixture.detectChanges();
}

describe('AdminUserEditPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('supports create mode for super admin and blocks non-super-admin creation', async () => {
    const api = {
      listUsers: vi.fn().mockResolvedValue(EMPTY_USERS_LIST),
      getUser: vi.fn(),
      createUser: vi.fn().mockResolvedValue({ id: 99 }),
      updateUser: vi.fn(),
    };
    const superSession = createSessionStub({ isTrueSuperAdmin: true, canCreate: true });

    TestBed.configureTestingModule({
      imports: [AdminUserEditPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: superSession },
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: 'new' })) } },
      ],
    });

    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    const fixture = TestBed.createComponent(AdminUserEditPage);
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    expect(api.listUsers).toHaveBeenCalledWith({ page: 1, pageSize: 1 });
    expect(api.getUser).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Créer un compte administrateur');
    expect(el.querySelector('#user-admin-username')).not.toBeNull();
    expect(el.querySelector('#user-password')).not.toBeNull();

    setInputValue(el.querySelector<HTMLInputElement>('#user-username')!, 'newadmin');
    setInputValue(el.querySelector<HTMLInputElement>('#user-email')!, 'newadmin@example.com');
    const groupSelect = el.querySelector<HTMLSelectElement>('#user-group-id')!;
    groupSelect.value = '2';
    groupSelect.dispatchEvent(new Event('change'));
    setInputValue(el.querySelector<HTMLInputElement>('#user-admin-username')!, 'adm_new');
    setInputValue(el.querySelector<HTMLInputElement>('#user-password')!, 'ValidPass1!');
    setInputValue(el.querySelector<HTMLInputElement>('#user-confirm-password')!, 'ValidPass1!');
    fixture.detectChanges();

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await flush(fixture);

    expect(api.createUser).toHaveBeenCalledWith({
      username: 'newadmin',
      email: 'newadmin@example.com',
      langPref: '',
      isAdmin: true,
      groupId: 2,
      adminUsername: 'adm_new',
      password: 'ValidPass1!',
      confirmPassword: 'ValidPass1!',
    });
    expect(superSession.notify).toHaveBeenCalled();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/admin/users');

    // Non-super-admin sees forbidden notice and never loads groups or form.
    TestBed.resetTestingModule();
    const apiForbidden = {
      listUsers: vi.fn(),
      getUser: vi.fn(),
      createUser: vi.fn(),
      updateUser: vi.fn(),
    };
    TestBed.configureTestingModule({
      imports: [AdminUserEditPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: apiForbidden },
        { provide: AdminSessionService, useValue: createSessionStub({ isTrueSuperAdmin: false, canCreate: true }) },
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({})) } },
      ],
    });
    const forbiddenFixture = TestBed.createComponent(AdminUserEditPage);
    await flush(forbiddenFixture);
    const forbiddenEl = forbiddenFixture.nativeElement as HTMLElement;
    expect(apiForbidden.listUsers).not.toHaveBeenCalled();
    expect(forbiddenEl.querySelector('form')).toBeNull();
    expect(forbiddenEl.textContent).toContain('Seul un Super Admin peut créer un compte administrateur local.');
  });

  it('switches reactively across paramMap changes (user 1 -> user 2 -> new) and ignores stale responses', async () => {
    const staleUser1 = createDeferred<AdminUserDetailResponse>();
    const paramMap$ = new BehaviorSubject<ParamMap>(convertToParamMap({ id: '1' }));
    const api = {
      getUser: vi.fn().mockReturnValueOnce(staleUser1.promise).mockResolvedValueOnce(USER_TWO),
      listUsers: vi.fn().mockResolvedValue(EMPTY_USERS_LIST),
      createUser: vi.fn(),
      updateUser: vi.fn(),
    };

    TestBed.configureTestingModule({
      imports: [AdminUserEditPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: createSessionStub() },
        { provide: ActivatedRoute, useValue: { paramMap: paramMap$.asObservable() } },
      ],
    });

    const fixture = TestBed.createComponent(AdminUserEditPage);
    fixture.detectChanges();

    // Switch to user 2 before user 1 finishes loading.
    paramMap$.next(convertToParamMap({ id: '2' }));
    await flush(fixture);

    // Late resolution of user 1 must not overwrite user 2.
    staleUser1.resolve(USER_ONE);
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    expect(api.getUser).toHaveBeenNthCalledWith(1, 1);
    expect(api.getUser).toHaveBeenNthCalledWith(2, 2);
    expect(el.querySelector<HTMLInputElement>('#user-username')?.value).toBe('bob');
    expect(el.querySelector<HTMLInputElement>('#user-email')?.value).toBe('bob@example.com');
    const langSelect = el.querySelector<HTMLSelectElement>('#user-lang-pref')!;
    expect(langSelect.querySelector<HTMLOptionElement>('option[value="en"]')?.selected).toBe(true);
    const groupSelect = el.querySelector<HTMLSelectElement>('#user-group-id')!;
    expect(groupSelect.querySelector<HTMLOptionElement>('option[value="2"]')?.selected).toBe(true);

    // Switch to create mode via 'new'.
    paramMap$.next(convertToParamMap({ id: 'new' }));
    await flush(fixture);

    expect(api.listUsers).toHaveBeenCalledWith({ page: 1, pageSize: 1 });
    expect(el.querySelector<HTMLInputElement>('#user-username')?.value).toBe('');
    expect(el.querySelector<HTMLInputElement>('#user-email')?.value).toBe('');
    expect(el.textContent).toContain('Créer un compte administrateur');
  });

  it('guards against self-demotion for super admins and locks own group for non-super-admins', async () => {
    const selfAdmin: AdminUserDetailResponse = {
      ...USER_ONE,
      isSelf: true,
    };
    const api = {
      getUser: vi.fn().mockResolvedValue(selfAdmin),
      listUsers: vi.fn(),
      createUser: vi.fn(),
      updateUser: vi.fn().mockResolvedValue({ ok: true }),
    };
    const session = createSessionStub({ isTrueSuperAdmin: true, canEdit: true });

    TestBed.configureTestingModule({
      imports: [AdminUserEditPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: session },
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: '1' })) } },
      ],
    });

    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    const fixture = TestBed.createComponent(AdminUserEditPage);
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const isAdminCheckbox = el.querySelector<HTMLInputElement>('#user-is-admin')!;
    expect(isAdminCheckbox.checked).toBe(true);
    expect(isAdminCheckbox.disabled).toBe(true);
    expect(el.textContent).toContain('Vous ne pouvez pas retirer votre propre statut d’administrateur.');

    // Even if a change event is dispatched programmatically, self-demotion is blocked.
    isAdminCheckbox.checked = false;
    isAdminCheckbox.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await flush(fixture);

    expect(api.updateUser).toHaveBeenCalledWith(
      1,
      expect.objectContaining({
        isAdmin: true,
      }),
    );

    // Non-super-admin editing self cannot change own group.
    TestBed.resetTestingModule();
    const apiNonSuper = {
      getUser: vi.fn().mockResolvedValue({ ...USER_TWO, kcDataLocked: false, isSelf: true }),
      listUsers: vi.fn(),
      createUser: vi.fn(),
      updateUser: vi.fn(),
    };
    TestBed.configureTestingModule({
      imports: [AdminUserEditPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: apiNonSuper },
        { provide: AdminSessionService, useValue: createSessionStub({ isTrueSuperAdmin: false, canEdit: true }) },
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: '2' })) } },
      ],
    });
    const nonSuperFixture = TestBed.createComponent(AdminUserEditPage);
    await flush(nonSuperFixture);
    const nonSuperEl = nonSuperFixture.nativeElement as HTMLElement;
    expect(nonSuperEl.querySelector('#user-is-admin')).toBeNull();
    expect(nonSuperEl.querySelector<HTMLSelectElement>('#user-group-id')?.disabled).toBe(true);
    expect(nonSuperEl.textContent).toContain('Vous ne pouvez pas modifier votre propre groupe.');
  });

  it('enforces UTF-8 byte length caps (not character count) on passwords', async () => {
    const api = {
      listUsers: vi.fn().mockResolvedValue(EMPTY_USERS_LIST),
      getUser: vi.fn(),
      createUser: vi.fn().mockResolvedValue({ id: 42 }),
      updateUser: vi.fn(),
    };

    TestBed.configureTestingModule({
      imports: [AdminUserEditPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: createSessionStub() },
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: 'new' })) } },
      ],
    });

    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    const fixture = TestBed.createComponent(AdminUserEditPage);
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    setInputValue(el.querySelector<HTMLInputElement>('#user-username')!, 'utf8user');
    setInputValue(el.querySelector<HTMLInputElement>('#user-email')!, 'utf8@example.com');
    setInputValue(el.querySelector<HTMLInputElement>('#user-admin-username')!, 'utf8admin');

    const pwInput = el.querySelector<HTMLInputElement>('#user-password')!;
    const confirmInput = el.querySelector<HTMLInputElement>('#user-confirm-password')!;
    const form = el.querySelector<HTMLFormElement>('form')!;

    // 37 chars of 'é' = 74 UTF-8 bytes (> 72 max despite char count < 72).
    const tooLongMultibyte = 'é'.repeat(37);
    setInputValue(pwInput, tooLongMultibyte);
    setInputValue(confirmInput, tooLongMultibyte);
    fixture.detectChanges();

    expect(el.querySelector('.user-edit-bytes')?.textContent).toContain('74 / 72 octets UTF-8');
    expect(el.querySelector('.user-edit-bytes--invalid')).not.toBeNull();

    form.dispatchEvent(new Event('submit'));
    await flush(fixture);

    expect(api.createUser).not.toHaveBeenCalled();
    expect(el.querySelector('.user-edit-errors-list')?.textContent).toContain('72 octets UTF-8');

    // 4 chars of 'é' = 8 UTF-8 bytes (>= 8 min despite char count < 8).
    const validMinMultibyte = 'é'.repeat(4);
    setInputValue(pwInput, validMinMultibyte);
    setInputValue(confirmInput, validMinMultibyte);
    fixture.detectChanges();

    expect(el.querySelector('.user-edit-bytes')?.textContent).toContain('8 / 72 octets UTF-8');
    expect(el.querySelector('.user-edit-bytes--invalid')).toBeNull();

    form.dispatchEvent(new Event('submit'));
    await flush(fixture);

    expect(api.createUser).toHaveBeenCalledWith(
      expect.objectContaining({
        password: validMinMultibyte,
        confirmPassword: validMinMultibyte,
      }),
    );
  });

  it('locks username and email for KC-managed users and omits them from update payload', async () => {
    const kcLockedUser: AdminUserDetailResponse = {
      ...USER_TWO,
      item: {
        ...USER_TWO.item,
        username: null,
        email: null,
      },
      kcDataLocked: true,
      showAdminCreds: false,
    };
    const api = {
      getUser: vi.fn().mockResolvedValue(kcLockedUser),
      listUsers: vi.fn(),
      createUser: vi.fn(),
      updateUser: vi.fn().mockResolvedValue({ ok: true }),
    };

    TestBed.configureTestingModule({
      imports: [AdminUserEditPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: createSessionStub() },
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: '2' })) } },
      ],
    });

    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    const fixture = TestBed.createComponent(AdminUserEditPage);
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector<HTMLInputElement>('#user-username')?.disabled).toBe(true);
    expect(el.querySelector<HTMLInputElement>('#user-email')?.disabled).toBe(true);
    expect(el.querySelector('#user-admin-username')).toBeNull();
    expect(el.textContent).toContain('KC:9a8b7c6d…');
    expect(el.textContent).toContain(USER_TWO.item.kcSub!);
    expect(el.textContent).toContain('gérés par Keycloak');

    // Submit succeeds even though locked username/email are empty, and omits them from payload.
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await flush(fixture);

    expect(api.updateUser).toHaveBeenCalledTimes(1);
    const [, sentPayload] = api.updateUser.mock.calls[0] as [number, Record<string, unknown>];
    expect(sentPayload).not.toHaveProperty('username');
    expect(sentPayload).not.toHaveProperty('email');
    expect(sentPayload).not.toHaveProperty('adminUsername');
    expect(sentPayload).toMatchObject({ langPref: 'en', groupId: 2, isAdmin: false });
  });

  it('tracks dirty state in canDeactivate and bypasses confirmation during save navigation', async () => {
    const api = {
      getUser: vi.fn().mockResolvedValue(USER_ONE),
      listUsers: vi.fn(),
      createUser: vi.fn(),
      updateUser: vi.fn().mockResolvedValue({ ok: true }),
    };
    const overlay = {
      open: vi
        .fn()
        .mockReturnValueOnce({ afterClosed: of(false) })
        .mockReturnValueOnce({ afterClosed: of(true) }),
    };

    TestBed.configureTestingModule({
      imports: [AdminUserEditPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: createSessionStub() },
        { provide: AcOverlayService, useValue: overlay },
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: '1' })) } },
      ],
    });

    const fixture = TestBed.createComponent(AdminUserEditPage);
    await flush(fixture);

    const cmp = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;

    // Clean form does not prompt.
    expect(await cmp.canDeactivate()).toBe(true);
    expect(overlay.open).not.toHaveBeenCalled();

    // Dirty form prompts and honors cancel then confirm.
    setInputValue(el.querySelector<HTMLInputElement>('#user-username')!, 'alice-updated');
    fixture.detectChanges();

    expect(await cmp.canDeactivate()).toBe(false);
    expect(await cmp.canDeactivate()).toBe(true);
    expect(overlay.open).toHaveBeenCalledTimes(2);

    // Save resets snapshot and navigates inside runWithoutPrompt (no extra prompt).
    const router = TestBed.inject(Router);
    let canLeaveDuringNav: boolean | null = null;
    vi.spyOn(router, 'navigateByUrl').mockImplementation(async () => {
      canLeaveDuringNav = await cmp.canDeactivate();
      return true;
    });

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await flush(fixture);

    expect(api.updateUser).toHaveBeenCalledWith(1, expect.objectContaining({ username: 'alice-updated' }));
    expect(canLeaveDuringNav).toBe(true);
    expect(overlay.open).toHaveBeenCalledTimes(2);
  });
});
