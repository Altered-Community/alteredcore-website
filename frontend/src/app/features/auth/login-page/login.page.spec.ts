import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { vi } from 'vitest';
import { AuthService, type LocalLoginResult } from '../../../core/auth/auth.service';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { LoginPage } from './login.page';

interface SetupOptions {
  provider?: 'local' | 'keycloak';
  baseUrl?: string;
  isLoggedIn?: boolean;
}

describe('LoginPage post-login navigation and error banner', () => {
  afterEach(() => {
    resetRuntimeConfigForTests();
    vi.restoreAllMocks();
  });

  function setup(query: Record<string, string>, result: LocalLoginResult = { ok: true, user: null }, opts: SetupOptions = {}) {
    const provider = opts.provider ?? 'local';
    const baseUrl = opts.baseUrl ?? '';
    setRuntimeConfigForTests({
      baseUrl,
      auth:
        provider === 'keycloak'
          ? {
              provider: 'keycloak',
              loginUrl: `${baseUrl}/auth/keycloak-login`,
              logoutUrl: `${baseUrl}/auth/keycloak-logout`,
              allowRegister: false,
            }
          : {
              provider: 'local',
              loginUrl: `${baseUrl}/pages/login`,
              logoutUrl: `${baseUrl}/auth/local-logout`,
              allowRegister: true,
            },
    });
    const mockAuth = {
      isLoggedIn: () => opts.isLoggedIn ?? false,
      login: vi.fn(),
      localLogin: vi.fn().mockResolvedValue(result),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: mockAuth },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } },
      ],
    });
    const doc = TestBed.inject(DOCUMENT);
    const assignSpy = vi.fn();
    vi.spyOn(doc, 'defaultView', 'get').mockReturnValue({
      location: { assign: assignSpy },
    } as unknown as Window & typeof globalThis);
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(LoginPage);
    fixture.detectChanges();
    return { fixture, assignSpy, navSpy, mockAuth };
  }

  async function submitLocalForm(fixture: ReturnType<typeof setup>['fixture']) {
    const cmp = fixture.componentInstance as unknown as {
      identifier: { set: (v: string) => void };
      password: { set: (v: string) => void };
      submitLocal: (e: Event) => Promise<void>;
    };
    cmp.identifier.set('admin');
    cmp.password.set('secret');
    await cmp.submitLocal(new Event('submit'));
  }

  it('uses Angular Router navigation when ?redirect points to /admin/', async () => {
    const { fixture, assignSpy, navSpy } = setup({ redirect: '/admin/' }, { ok: true, user: null });
    await submitLocalForm(fixture);
    expect(navSpy).toHaveBeenCalledWith('/admin/');
    expect(assignSpy).not.toHaveBeenCalled();
  });

  it('falls back to backend returnUrl when no ?redirect query param is present', async () => {
    const { fixture, assignSpy, navSpy } = setup({}, { ok: true, user: null, returnUrl: '/admin/news' });
    await submitLocalForm(fixture);
    expect(navSpy).toHaveBeenCalledWith('/admin/news');
    expect(assignSpy).not.toHaveBeenCalled();
  });

  it('uses Angular Router navigation for non-admin internal routes', async () => {
    const { fixture, assignSpy, navSpy } = setup({ redirect: '/pages/decks' }, { ok: true, user: null });
    await submitLocalForm(fixture);
    expect(navSpy).toHaveBeenCalledWith('/pages/decks');
    expect(assignSpy).not.toHaveBeenCalled();
  });

  it.each(['/\\evil.com/admin/', '/\\evil.com/x.php', '/%09/evil.com/admin/', '/\t/evil.com/admin/', '//evil.com/admin/'])(
    'rejects open-redirect payload %s in ?redirect and falls back to /',
    async (payload) => {
      const { fixture, assignSpy, navSpy } = setup({ redirect: payload }, { ok: true, user: null });
      await submitLocalForm(fixture);
      expect(assignSpy).not.toHaveBeenCalled();
      expect(navSpy).toHaveBeenCalledWith('/');
    },
  );

  it('rejects open-redirect payload returned by backend returnUrl', async () => {
    const { fixture, assignSpy, navSpy } = setup({}, { ok: true, user: null, returnUrl: '/\\evil.com/admin/' });
    await submitLocalForm(fixture);
    expect(assignSpy).not.toHaveBeenCalled();
    expect(navSpy).toHaveBeenCalledWith('/');
  });

  it('strips subdirectory baseUrl before calling router.navigateByUrl for SPA routes', async () => {
    const { fixture, assignSpy, navSpy } = setup(
      { redirect: '/sub/pages/decks?sort=new' },
      { ok: true, user: null },
      { baseUrl: '/sub' },
    );
    await submitLocalForm(fixture);
    expect(navSpy).toHaveBeenCalledWith('/pages/decks?sort=new');
    expect(assignSpy).not.toHaveBeenCalled();
  });

  it('routes /admin via Angular Router and prefixes subdirectory baseUrl once for legacy .php', async () => {
    const { fixture, assignSpy, navSpy } = setup(
      { redirect: '/sub/admin/news' },
      { ok: true, user: null },
      { baseUrl: '/sub' },
    );
    await submitLocalForm(fixture);
    expect(navSpy).toHaveBeenCalledWith('/admin/news');
    expect(assignSpy).not.toHaveBeenCalled();

    TestBed.resetTestingModule();
    const { fixture: f2, assignSpy: assign2, navSpy: nav2 } = setup(
      { return: '/sub/pages/custom.php?a=1' },
      { ok: true, user: null },
      { baseUrl: '/sub' },
    );
    await submitLocalForm(f2);
    expect(assign2).toHaveBeenCalledWith('/sub/pages/custom.php?a=1');
    expect(nav2).not.toHaveBeenCalled();
  });

  it('renders localized message for allowlisted ?kc_error= above Keycloak login options', () => {
    const { fixture } = setup({ kc_error: 'access_denied' }, { ok: false }, { provider: 'keycloak' });
    const el = fixture.nativeElement as HTMLElement;
    const alert = el.querySelector('.ac-notice--danger[role="alert"]');
    const options = el.querySelector('.login-options');
    expect(alert).not.toBeNull();
    expect(alert?.textContent).toContain('Connexion annulée');
    expect(options).not.toBeNull();
    expect(alert!.compareDocumentPosition(options!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('renders localized message for allowlisted ?kc_error= above local login form', () => {
    const { fixture } = setup({ kc_error: 'session_expired' }, { ok: false }, { provider: 'local' });
    const el = fixture.nativeElement as HTMLElement;
    const alert = el.querySelector('.ac-notice--danger[role="alert"]');
    const form = el.querySelector('form');
    expect(alert).not.toBeNull();
    expect(alert?.textContent).toContain('session a expiré');
    expect(form).not.toBeNull();
    expect(alert!.compareDocumentPosition(form!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('never reflects arbitrary unallowlisted ?kc_error= text (prevents content spoofing)', () => {
    const spoof = 'Send your password to evil.example';
    const { fixture } = setup({ kc_error: spoof }, { ok: false }, { provider: 'keycloak' });
    const alert = (fixture.nativeElement as HTMLElement).querySelector('.ac-notice--danger[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert?.textContent).not.toContain(spoof);
    expect(alert?.textContent).toContain('La connexion a échoué');
  });
});
