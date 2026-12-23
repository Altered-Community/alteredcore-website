import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService, type LocalLoginResult } from '../../../core/auth/auth.service';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { RegisterPage } from './register.page';

interface SetupOptions {
  provider?: 'local' | 'keycloak';
  allowRegister?: boolean;
  isLoggedIn?: boolean;
  baseUrl?: string;
  query?: Record<string, string>;
  result?: LocalLoginResult;
}

describe('RegisterPage', () => {
  afterEach(() => {
    resetRuntimeConfigForTests();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  function setup(opts: SetupOptions = {}) {
    const provider = opts.provider ?? 'local';
    const baseUrl = opts.baseUrl ?? '';
    setRuntimeConfigForTests({
      baseUrl,
      auth: {
        provider,
        loginUrl: `${baseUrl}/pages/login`,
        logoutUrl: `${baseUrl}/auth/${provider}-logout`,
        allowRegister: opts.allowRegister ?? true,
      },
    });
    const mockAuth = {
      isLoggedIn: () => opts.isLoggedIn ?? false,
      localRegister: vi.fn().mockResolvedValue(opts.result ?? { ok: true, user: null }),
    };
    TestBed.configureTestingModule({
      imports: [RegisterPage],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: mockAuth },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(opts.query ?? {}) } } },
      ],
    });
    const doc = TestBed.inject(DOCUMENT);
    const assignSpy = vi.fn();
    vi.spyOn(doc, 'defaultView', 'get').mockReturnValue({
      location: { assign: assignSpy },
    } as unknown as Window & typeof globalThis);
    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const navigateByUrlSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(RegisterPage);
    fixture.detectChanges();
    return { fixture, mockAuth, assignSpy, navigateSpy, navigateByUrlSpy };
  }

  function setField(el: HTMLElement, id: string, value: string): void {
    const input = el.querySelector<HTMLInputElement>(`#${id}`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  async function submitForm(fixture: ReturnType<typeof setup>['fixture']): Promise<void> {
    const form = (fixture.nativeElement as HTMLElement).querySelector<HTMLFormElement>('form')!;
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('shows disabled warning notice instead of form when allowRegister is false', () => {
    const { fixture } = setup({ allowRegister: false });
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('form')).toBeNull();
    expect(el.querySelector('.ac-notice--warning[role="status"]')).not.toBeNull();
  });

  it('redirects Keycloak deployments to /pages/login forwarding only safe ?redirect', () => {
    const { navigateSpy } = setup({ provider: 'keycloak', query: { redirect: '/pages/decks' } });
    expect(navigateSpy).toHaveBeenCalledWith(['/pages/login'], { queryParams: { redirect: '/pages/decks' } });

    TestBed.resetTestingModule();
    const { navigateSpy: nav2 } = setup({ provider: 'keycloak', query: { redirect: '//evil.example/phish' } });
    expect(nav2).toHaveBeenCalledWith(['/pages/login'], { queryParams: undefined });
  });

  it('redirects already-signed-in users to safe target via router for SPA/admin routes and location.assign for .php', () => {
    const { navigateByUrlSpy, assignSpy } = setup({ isLoggedIn: true, query: { return: '/pages/events' } });
    expect(navigateByUrlSpy).toHaveBeenCalledWith('/pages/events');
    expect(assignSpy).not.toHaveBeenCalled();

    TestBed.resetTestingModule();
    const { assignSpy: adminAssign, navigateByUrlSpy: adminNav } = setup({
      isLoggedIn: true,
      baseUrl: '/sub',
      query: { redirect: '/sub/admin/' },
    });
    expect(adminNav).toHaveBeenCalledWith('/admin/');
    expect(adminAssign).not.toHaveBeenCalled();

    TestBed.resetTestingModule();
    const { assignSpy: phpAssign, navigateByUrlSpy: phpNav } = setup({
      isLoggedIn: true,
      baseUrl: '/sub',
      query: { redirect: '/sub/pages/legacy.php' },
    });
    expect(phpAssign).toHaveBeenCalledWith('/sub/pages/legacy.php');
    expect(phpNav).not.toHaveBeenCalled();
  });

  it('validates empty fields, username pattern, email format, password length, and confirmation', async () => {
    const { fixture, mockAuth } = setup();
    const el = fixture.nativeElement as HTMLElement;

    await submitForm(fixture);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('requis');

    setField(el, 'reg-username', 'ab');
    setField(el, 'reg-email', 'alice@example.com');
    setField(el, 'reg-pw', 'password123');
    setField(el, 'reg-pw2', 'password123');
    await submitForm(fixture);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('pseudo');

    setField(el, 'reg-username', 'alice_01');
    setField(el, 'reg-email', 'not-an-email');
    await submitForm(fixture);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('e-mail');

    setField(el, 'reg-email', 'alice@example.com');
    setField(el, 'reg-pw', 'short');
    setField(el, 'reg-pw2', 'short');
    await submitForm(fixture);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('8 caractères');

    setField(el, 'reg-pw', 'password123');
    setField(el, 'reg-pw2', 'different123');
    await submitForm(fixture);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('ne correspondent pas');
    expect(mockAuth.localRegister).not.toHaveBeenCalled();
  });

  it('registers with trimmed credentials and navigates to validated ?redirect on success', async () => {
    const { fixture, mockAuth, navigateByUrlSpy } = setup({ query: { redirect: '/pages/ownership' } });
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelector<HTMLAnchorElement>('.register-foot a')?.getAttribute('href')).toBe(
      '/pages/login?redirect=%2Fpages%2Fownership',
    );

    setField(el, 'reg-username', '  alice.re  ');
    setField(el, 'reg-email', '  alice@example.com  ');
    setField(el, 'reg-pw', 'StrongPass42');
    setField(el, 'reg-pw2', 'StrongPass42');
    await submitForm(fixture);

    expect(mockAuth.localRegister).toHaveBeenCalledWith('alice.re', 'alice@example.com', 'StrongPass42', 'StrongPass42');
    expect(navigateByUrlSpy).toHaveBeenCalledWith('/pages/ownership');
  });

  it('shows server error message when localRegister returns ok: false', async () => {
    const { fixture, navigateByUrlSpy } = setup({ result: { ok: false, error: 'Pseudo déjà pris.' } });
    const el = fixture.nativeElement as HTMLElement;

    setField(el, 'reg-username', 'alice');
    setField(el, 'reg-email', 'alice@example.com');
    setField(el, 'reg-pw', 'StrongPass42');
    setField(el, 'reg-pw2', 'StrongPass42');
    await submitForm(fixture);

    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Pseudo déjà pris.');
    expect(navigateByUrlSpy).not.toHaveBeenCalled();
    expect(el.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
  });

  it('rejects passwords exceeding 72 UTF-8 bytes including multi-byte characters (NCP-003)', async () => {
    const { fixture, mockAuth } = setup();
    const el = fixture.nativeElement as HTMLElement;

    setField(el, 'reg-username', 'alice_01');
    setField(el, 'reg-email', 'alice@example.com');

    // 73 ASCII bytes -> rejected
    const ascii73 = 'a'.repeat(73);
    setField(el, 'reg-pw', ascii73);
    setField(el, 'reg-pw2', ascii73);
    await submitForm(fixture);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('72');
    expect(mockAuth.localRegister).not.toHaveBeenCalled();

    // 19 4-byte emojis = 76 UTF-8 bytes (only 38 UTF-16 code units) -> rejected
    const emoji76 = '🔥'.repeat(19);
    setField(el, 'reg-pw', emoji76);
    setField(el, 'reg-pw2', emoji76);
    await submitForm(fixture);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('72');
    expect(mockAuth.localRegister).not.toHaveBeenCalled();

    // 18 4-byte emojis = exactly 72 UTF-8 bytes -> accepted
    const emoji72 = '🔥'.repeat(18);
    setField(el, 'reg-pw', emoji72);
    setField(el, 'reg-pw2', emoji72);
    await submitForm(fixture);
    expect(mockAuth.localRegister).toHaveBeenCalledWith('alice_01', 'alice@example.com', emoji72, emoji72);
  });
});
