import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Service, computed, inject, signal, type Signal } from '@angular/core';
import { Observable, firstValueFrom, of } from 'rxjs';
import { SiteBootstrapService } from '../bootstrap/site-bootstrap.service';
import type { SiteUser } from '../bootstrap/site-bootstrap.models';

/**
 * Abstract session contract used by card/deck domain services (defaults to guest in unit tests).
 */
@Service({ factory: () => new GuestSession() })
export abstract class AuthSession {
  abstract readonly token: Signal<string | null>;
  abstract readonly isLoggedIn: Signal<boolean>;
  abstract readonly username: Signal<string | null>;
  abstract readonly sessionRestoring: Signal<boolean>;
  abstract readonly sessionNotice: Signal<string | null>;
  abstract ensureFresh(): Observable<void>;
  abstract refresh(): Observable<boolean>;
  login?(returnTo?: string, action?: 'login' | 'register'): void;
}

class GuestSession extends AuthSession {
  readonly token = signal<string | null>(null).asReadonly();
  readonly isLoggedIn = signal(false).asReadonly();
  readonly username = signal<string | null>(null).asReadonly();
  readonly sessionRestoring = signal(false).asReadonly();
  readonly sessionNotice = signal<string | null>(null).asReadonly();
  ensureFresh(): Observable<void> {
    return of(undefined);
  }
  refresh(): Observable<boolean> {
    return of(false);
  }
}

export interface LocalLoginResult {
  ok: boolean;
  error?: string;
  user?: SiteUser | null;
  csrf?: string;
}

@Service()
export class AuthService extends AuthSession {
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly http = inject(HttpClient, { optional: true });
  private readonly doc = inject(DOCUMENT);

  readonly user = this.bootstrap.user;
  readonly token = signal<string | null>(null).asReadonly();
  readonly isLoggedIn = computed(() => !!this.bootstrap.user());
  readonly username = computed(() => this.bootstrap.user()?.username ?? null);
  readonly isAdmin = this.bootstrap.isAdmin;
  readonly sessionRestoring = signal(false).asReadonly();
  readonly sessionNotice = signal<string | null>(null).asReadonly();

  ensureFresh(): Observable<void> {
    return of(undefined);
  }

  refresh(): Observable<boolean> {
    return of(false);
  }

  override login(returnTo?: string, action?: 'login' | 'register'): void {
    const win = this.doc.defaultView;
    if (!win) return;
    const auth = this.bootstrap.auth();
    const target = returnTo || `${win.location.pathname}${win.location.search}${win.location.hash}`;
    const sep = auth.loginUrl.includes('?') ? '&' : '?';
    const url =
      auth.provider === 'keycloak'
        ? `${auth.loginUrl}${sep}return=${encodeURIComponent(target)}${action === 'register' ? '&action=register' : ''}`
        : `${auth.loginUrl}${sep}redirect=${encodeURIComponent(target)}`;
    win.location.assign(url);
  }

  async logout(): Promise<void> {
    const win = this.doc.defaultView;
    const auth = this.bootstrap.auth();
    if (auth.provider === 'keycloak') {
      win?.location.assign(auth.logoutUrl);
      return;
    }
    if (this.http) {
      await firstValueFrom(this.http.post(auth.logoutUrl, {}));
      this.bootstrap.setAuthState(null);
      await this.bootstrap.refresh();
    } else {
      win?.location.assign(auth.logoutUrl);
    }
  }

  async localLogin(identifier: string, password: string, rememberMe: boolean): Promise<LocalLoginResult> {
    if (!this.http) return { ok: false, error: 'HTTP unavailable' };
    try {
      const res = await firstValueFrom(
        this.http.post<LocalLoginResult>(this.bootstrap.siteUrl('/auth/local-login'), {
          identifier,
          password,
          remember_me: rememberMe,
          csrf_token: this.bootstrap.csrf(),
        }),
      );
      if (res.ok) {
        this.bootstrap.setAuthState(res.user ?? null, res.csrf);
        await this.bootstrap.refresh();
      }
      return res;
    } catch (err: unknown) {
      const e = err as { error?: { error?: string } };
      return { ok: false, error: e.error?.error ?? 'Login failed' };
    }
  }

  async localRegister(username: string, email: string, password: string, passwordConfirm: string): Promise<LocalLoginResult> {
    if (!this.http) return { ok: false, error: 'HTTP unavailable' };
    try {
      const res = await firstValueFrom(
        this.http.post<LocalLoginResult>(this.bootstrap.siteUrl('/auth/local-register'), {
          username,
          email,
          password,
          password_confirm: passwordConfirm,
          csrf_token: this.bootstrap.csrf(),
        }),
      );
      if (res.ok) {
        this.bootstrap.setAuthState(res.user ?? null, res.csrf);
        await this.bootstrap.refresh();
      }
      return res;
    } catch (err: unknown) {
      const e = err as { error?: { error?: string } };
      return { ok: false, error: e.error?.error ?? 'Registration failed' };
    }
  }

  markUnauthenticated(): void {
    if (this.bootstrap.user() !== null) {
      this.bootstrap.setAuthState(null);
    }
  }
}
