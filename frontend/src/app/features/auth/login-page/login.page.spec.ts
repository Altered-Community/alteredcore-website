import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { vi } from 'vitest';
import { AuthService, type LocalLoginResult } from '../../../core/auth/auth.service';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { LoginPage } from './login.page';

describe('LoginPage post-login navigation', () => {
  afterEach(() => {
    resetRuntimeConfigForTests();
    vi.restoreAllMocks();
  });

  function setup(query: Record<string, string>, result: LocalLoginResult) {
    setRuntimeConfigForTests({ auth: { provider: 'local', loginUrl: '/pages/login', logoutUrl: '/auth/local-logout', allowRegister: true } });
    const mockAuth = {
      isLoggedIn: () => false,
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
    return { fixture, assignSpy, navSpy };
  }

  it('uses full-page location.assign when ?redirect points to /admin/', async () => {
    const { fixture, assignSpy, navSpy } = setup({ redirect: '/admin/' }, { ok: true, user: null });
    const cmp = fixture.componentInstance as unknown as {
      identifier: { set: (v: string) => void };
      password: { set: (v: string) => void };
      submitLocal: (e: Event) => Promise<void>;
    };
    cmp.identifier.set('admin');
    cmp.password.set('secret');
    await cmp.submitLocal(new Event('submit'));
    expect(assignSpy).toHaveBeenCalledWith('/admin/');
    expect(navSpy).not.toHaveBeenCalled();
  });

  it('falls back to backend returnUrl when no ?redirect query param is present', async () => {
    const { fixture, assignSpy, navSpy } = setup({}, { ok: true, user: null, returnUrl: '/sub/admin/' });
    const cmp = fixture.componentInstance as unknown as {
      identifier: { set: (v: string) => void };
      password: { set: (v: string) => void };
      submitLocal: (e: Event) => Promise<void>;
    };
    cmp.identifier.set('admin');
    cmp.password.set('secret');
    await cmp.submitLocal(new Event('submit'));
    expect(assignSpy).toHaveBeenCalledWith('/sub/admin/');
    expect(navSpy).not.toHaveBeenCalled();
  });

  it('uses Angular Router navigation for non-admin internal routes', async () => {
    const { fixture, assignSpy, navSpy } = setup({ redirect: '/pages/decks' }, { ok: true, user: null });
    const cmp = fixture.componentInstance as unknown as {
      identifier: { set: (v: string) => void };
      password: { set: (v: string) => void };
      submitLocal: (e: Event) => Promise<void>;
    };
    cmp.identifier.set('alice');
    cmp.password.set('secret');
    await cmp.submitLocal(new Event('submit'));
    expect(navSpy).toHaveBeenCalledWith('/pages/decks');
    expect(assignSpy).not.toHaveBeenCalled();
  });
});
