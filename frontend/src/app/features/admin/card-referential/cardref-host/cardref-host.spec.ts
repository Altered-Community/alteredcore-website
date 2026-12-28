import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminSession } from '../../core/admin.models';
import { AdminNavService } from '../core/admin-nav.service';
import { CardApiService } from '../core/card-api.service';
import { ALTERED_CORE, type AlteredCoreHost } from '../core/cardref-host.token';
import type { AdminContext } from '../core/models';
import { ReferentialStore } from '../core/referential.store';
import { CardRefHostComponent } from './cardref-host';

const READY_CTX: AdminContext = {
  configured: true,
  lang: 'fr',
  actor: 'alice',
  actorId: 'u1',
  cdnUrl: 'https://cdn.example',
  communityCdnUrl: 'https://comm.example',
  sections: {
    cards: { access: true, canEdit: true },
    effects: { access: true },
    catalog: { access: true },
    lore: { access: true },
    rulings: { access: true },
    releases: { access: true },
  },
};

function createHostToken(slug = 'cardref-cards'): AlteredCoreHost {
  return {
    baseUrl: '',
    siteName: 'AlteredCore',
    lang: 'fr',
    theme: 'light',
    csrf: 'csrf-token',
    services: {
      cardApi: 'https://cards.example',
      cdn: 'https://cdn.example',
      communityCdn: 'https://comm.example',
    },
    page: {
      slug,
      basePath: '/admin/cardref',
      assetsUrl: '/assets/card-renderer',
      apiUrl: '/api/card-referential/',
    },
    setTitle: vi.fn(),
  };
}

function createDeferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flush(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

describe('CardRefHostComponent', () => {
  const originalUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;

  afterEach(() => {
    window.history.replaceState(null, '', originalUrl || '/');
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('shows loading skeleton while initializing, then renders router-outlet once ready', async () => {
    window.history.replaceState(null, '', '/');
    const ctxDeferred = createDeferred<AdminContext>();
    const apiMock = { getContext: vi.fn(() => ctxDeferred.promise) };

    TestBed.configureTestingModule({
      imports: [CardRefHostComponent],
      providers: [
        provideRouter([]),
        { provide: ALTERED_CORE, useValue: createHostToken('cardref-lore') },
        { provide: CardApiService, useValue: apiMock },
        AdminNavService,
        ReferentialStore,
      ],
    });

    const fixture = TestBed.createComponent(CardRefHostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(apiMock.getContext).toHaveBeenCalledTimes(1);
    expect(TestBed.inject(AdminNavService).state().section).toBe('cardref-lore');
    expect(el.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(el.querySelector('router-outlet')).toBeNull();
    expect(el.querySelector('[role="alert"]')).toBeNull();

    ctxDeferred.resolve(READY_CTX);
    await flush();
    fixture.detectChanges();

    expect(el.querySelector('[aria-busy="true"]')).toBeNull();
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(el.querySelector('[role="status"]')).toBeNull();
    expect(el.querySelector('router-outlet')).not.toBeNull();
  });

  it('renders danger alert with error text when store initialization fails', async () => {
    const apiMock = {
      getContext: vi.fn().mockRejectedValueOnce(new Error('CardApi unreachable')),
    };

    TestBed.configureTestingModule({
      imports: [CardRefHostComponent],
      providers: [
        provideRouter([]),
        { provide: ALTERED_CORE, useValue: createHostToken() },
        { provide: CardApiService, useValue: apiMock },
        AdminNavService,
        ReferentialStore,
      ],
    });

    const fixture = TestBed.createComponent(CardRefHostComponent);
    fixture.detectChanges();
    await flush();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const alert = el.querySelector('.ac-notice--danger[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert?.textContent).toContain('CardApi unreachable');
    expect(el.querySelector('router-outlet')).toBeNull();
  });

  it('renders warning notice when CardApi is not configured', async () => {
    const apiMock = {
      getContext: vi.fn().mockResolvedValueOnce({ ...READY_CTX, configured: false }),
    };

    TestBed.configureTestingModule({
      imports: [CardRefHostComponent],
      providers: [
        provideRouter([]),
        { provide: ALTERED_CORE, useValue: createHostToken() },
        { provide: CardApiService, useValue: apiMock },
        AdminNavService,
        ReferentialStore,
      ],
    });

    const fixture = TestBed.createComponent(CardRefHostComponent);
    fixture.detectChanges();
    await flush();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.ac-notice--warning[role="status"]')).not.toBeNull();
    expect(el.querySelector('router-outlet')).toBeNull();
  });

  it('reloads ReferentialStore only when AdminSessionService preview activeGroupId changes', async () => {
    const preview = signal<AdminSession['preview'] | null>({
      enabled: true,
      activeGroupId: null,
      activeGroupName: null,
      groups: [],
    });
    const sessionMock: Pick<AdminSessionService, 'preview'> = { preview };
    const secondInit = createDeferred<AdminContext>();
    const apiMock = {
      getContext: vi
        .fn<() => Promise<AdminContext>>()
        .mockResolvedValueOnce(READY_CTX)
        .mockReturnValueOnce(secondInit.promise)
        .mockResolvedValueOnce(READY_CTX),
    };

    TestBed.configureTestingModule({
      imports: [CardRefHostComponent],
      providers: [
        provideRouter([]),
        { provide: ALTERED_CORE, useValue: createHostToken() },
        { provide: CardApiService, useValue: apiMock },
        { provide: AdminSessionService, useValue: sessionMock },
        AdminNavService,
        ReferentialStore,
      ],
    });

    const fixture = TestBed.createComponent(CardRefHostComponent);
    fixture.detectChanges();
    await flush();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(apiMock.getContext).toHaveBeenCalledTimes(1);
    expect(el.querySelector('router-outlet')).not.toBeNull();

    // Switching preview group triggers a reload and returns to the loading skeleton.
    preview.set({ enabled: true, activeGroupId: 7, activeGroupName: 'Editors', groups: [] });
    fixture.detectChanges();
    fixture.detectChanges();
    expect(apiMock.getContext).toHaveBeenCalledTimes(2);
    expect(el.querySelector('[aria-busy="true"]')).not.toBeNull();

    secondInit.resolve(READY_CTX);
    await flush();
    fixture.detectChanges();
    expect(el.querySelector('router-outlet')).not.toBeNull();

    // Updating the preview object without changing activeGroupId does not reload.
    preview.set({ enabled: true, activeGroupId: 7, activeGroupName: 'Editors renamed', groups: [] });
    fixture.detectChanges();
    expect(apiMock.getContext).toHaveBeenCalledTimes(2);

    // Clearing the preview group reloads again.
    preview.set({ enabled: true, activeGroupId: null, activeGroupName: null, groups: [] });
    fixture.detectChanges();
    await flush();
    fixture.detectChanges();
    expect(apiMock.getContext).toHaveBeenCalledTimes(3);
  });
});
