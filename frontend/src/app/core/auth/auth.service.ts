import { DOCUMENT } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Service, computed, inject, signal, type Signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SiteBootstrapService } from '../bootstrap/site-bootstrap.service';
import type { SiteUser } from '../bootstrap/site-bootstrap.models';
import { extractApiError } from '../http/api-error';

/**
 * Abstract session contract used by card/deck domain modules (defaults to guest in unit tests).
 */
@Service({ factory: () => new GuestSession() })
export abstract class AuthSession {
  abstract readonly isLoggedIn: Signal<boolean>;
  abstract readonly username: Signal<string | null>;
  abstract login(returnTo?: string, action?: 'login' | 'register'): void;
}

class GuestSession extends AuthSession {
  readonly isLoggedIn = signal(false).asReadonly();
  readonly username = signal<string | null>(null).asReadonly();
  login(): void {
    void 0;
  }
}

/**
 * Validates and normalizes an internal post-login return path.
 * Strips `baseUrl` when prefixed and rejects open-redirect vectors (protocol-relative `//`,
 * backslashes `\`, raw or percent-encoded ASCII control characters, or non-leading `/` paths).
 */
function hasControlOrBackslash(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x5c) return true;
  }
  return false;
}

export function safeInternalReturnPath(raw: string | null | undefined, baseUrl = ''): string | null {
  if (!raw) return null;
  if (hasControlOrBackslash(raw)) return null;
  if (/%(?:[01][0-9a-f]|7f|5c)/i.test(raw)) return null;
  if (!raw.startsWith('/') || raw.startsWith('//')) return null;

  let path = raw;
  const base = baseUrl.replace(/\/+$/, '');
  if (base) {
    if (path === base) {
      path = '/';
    } else if (path.startsWith(`${base}/`)) {
      path = path.slice(base.length);
    } else if (path.startsWith(`${base}?`) || path.startsWith(`${base}#`)) {
      path = `/${path.slice(base.length)}`;
    }
  }

  if (!path.startsWith('/') || path.startsWith('//') || hasControlOrBackslash(path)) return null;
  try {
    const parsed = new URL(path, 'https://ac.invalid');
    if (parsed.origin !== 'https://ac.invalid') return null;
  } catch {
    return null;
  }
  return path;
}

export interface LocalLoginResult {
  ok: boolean;
  error?: string;
  user?: SiteUser | null;
  csrf?: string;
  returnUrl?: string;
}

@Service()
export class AuthService extends AuthSession {
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly http = inject(HttpClient, { optional: true });
  private readonly doc = inject(DOCUMENT);

  readonly user = this.bootstrap.user;
  readonly isLoggedIn = computed(() => !!this.bootstrap.user());
  readonly username = computed(() => this.bootstrap.user()?.username ?? null);
  readonly isAdmin = this.bootstrap.isAdmin;

  override login(returnTo?: string, action?: 'login' | 'register'): void {
    const win = this.doc.defaultView;
    if (!win) return;
    const auth = this.bootstrap.auth();
    const rawTarget = returnTo || `${win.location.pathname}${win.location.search}${win.location.hash}`;
    const safePath = safeInternalReturnPath(rawTarget, this.bootstrap.baseUrl()) ?? '/';
    const sep = auth.loginUrl.includes('?') ? '&' : '?';
    const url =
      auth.provider === 'keycloak'
        ? `${auth.loginUrl}${sep}return=${encodeURIComponent(this.bootstrap.siteUrl(safePath))}${action === 'register' ? '&action=register' : ''}`
        : `${auth.loginUrl}${sep}redirect=${encodeURIComponent(safePath)}`;
    win.location.assign(url);
  }

  async logout(): Promise<void> {
    const win = this.doc.defaultView;
    const auth = this.bootstrap.auth();
    if (!this.http) {
      this.submitLogoutForm(auth.logoutUrl);
      return;
    }
    if (auth.provider === 'keycloak') {
      const res = await this.postWithCsrfRetry<{ ok?: boolean; redirectUrl?: string }>(auth.logoutUrl, {});
      this.bootstrap.setAuthState(null);
      win?.location.assign(this.safeLogoutRedirect(res?.redirectUrl, win.location.origin));
      return;
    }
    await this.postWithCsrfRetry(auth.logoutUrl, {});
    this.bootstrap.setAuthState(null);
    await this.bootstrap.refresh();
  }

  private async postWithCsrfRetry<T = unknown>(url: string, body: unknown): Promise<T> {
    if (!this.http) return undefined as T;
    try {
      return await firstValueFrom(this.http.post<T>(url, body));
    } catch (err) {
      if (err instanceof HttpErrorResponse && err.status === 403) {
        await this.bootstrap.refresh();
        return await firstValueFrom(this.http.post<T>(url, body));
      }
      throw err;
    }
  }

  private safeLogoutRedirect(raw: string | undefined, origin?: string): string {
    const fallback = this.bootstrap.siteUrl('/');
    const candidate = raw?.trim();
    if (!candidate) return fallback;
    if (candidate.startsWith('/') && !candidate.startsWith('//')) {
      return safeInternalReturnPath(candidate) ?? fallback;
    }
    try {
      const parsed = new URL(candidate, origin || 'https://ac.invalid');
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin === 'https://ac.invalid' ? fallback : parsed.href;
      }
    } catch {
      // Fall through to safe site root.
    }
    return fallback;
  }

  private submitLogoutForm(actionUrl: string): void {
    const form = this.doc.createElement('form');
    form.method = 'POST';
    form.action = actionUrl;
    const input = this.doc.createElement('input');
    input.type = 'hidden';
    input.name = 'csrf_token';
    input.value = this.bootstrap.csrf();
    form.appendChild(input);
    this.doc.body?.appendChild(form);
    form.submit();
  }

  async localLogin(identifier: string, password: string, rememberMe: boolean): Promise<LocalLoginResult> {
    if (!this.http) return { ok: false, error: $localize`:@@auth.error.httpUnavailable:Service réseau indisponible.` };
    try {
      const res = await firstValueFrom(
        this.http.post<LocalLoginResult>(this.bootstrap.siteUrl('/auth/local-login'), {
          identifier,
          password,
          remember_me: rememberMe,
        }),
      );
      if (res.ok) {
        this.bootstrap.setAuthState(res.user ?? null, res.csrf);
        await this.bootstrap.refresh();
      }
      return res;
    } catch (err: unknown) {
      return { ok: false, error: extractApiError(err, $localize`:@@auth.error.loginFailed:Échec de la connexion.`) };
    }
  }

  async localRegister(username: string, email: string, password: string, passwordConfirm: string): Promise<LocalLoginResult> {
    if (!this.http) return { ok: false, error: $localize`:@@auth.error.httpUnavailable:Service réseau indisponible.` };
    try {
      const res = await firstValueFrom(
        this.http.post<LocalLoginResult>(this.bootstrap.siteUrl('/auth/local-register'), {
          username,
          email,
          password,
          password_confirm: passwordConfirm,
        }),
      );
      if (res.ok) {
        this.bootstrap.setAuthState(res.user ?? null, res.csrf);
        await this.bootstrap.refresh();
      }
      return res;
    } catch (err: unknown) {
      return { ok: false, error: extractApiError(err, $localize`:@@auth.error.registerFailed:Échec de l’inscription.`) };
    }
  }

  async deleteAccount(): Promise<{ ok: boolean }> {
    if (!this.http) return { ok: false };
    const res = await firstValueFrom(
      this.http.post<{ ok: boolean }>(this.bootstrap.siteUrl('/api/v1/site/account'), {
        action: 'delete_account',
      }),
    );
    if (res.ok) {
      this.bootstrap.setAuthState(null);
      await this.bootstrap.refresh();
    }
    return res;
  }

  markUnauthenticated(): void {
    if (this.bootstrap.user() !== null) {
      this.bootstrap.setAuthState(null);
    }
  }
}
