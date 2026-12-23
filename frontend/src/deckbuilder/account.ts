import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { computed, signal } from '@angular/core';
import { catchError, defer, from, of, switchMap, throwError } from 'rxjs';
import { hostConfig } from '../app/core/host/host-config';
import { AuthSession } from '../app/core/host/auth-session';
import type { DeckbuilderAccount } from './options';

export class PageAccountSession extends AuthSession {
  readonly user = signal<DeckbuilderAccount['user']>(null);
  readonly isLoggedIn = computed(() => !!this.user());
  readonly username = computed(() => this.user()?.username ?? null);

  constructor(private readonly account: DeckbuilderAccount) {
    super();
    this.user.set(account.user);
  }

  login(): void {
    this.account.login();
  }
}

/**
 * Signs the calls to the decks API with the account's token, and only those. A refused token is renewed once; when the
 * session is over, a read goes out again without a token: public decks stay readable.
 */
export function decksTokenInterceptor(account: DeckbuilderAccount): HttpInterceptorFn {
  return (req, next) => {
    const { decks } = hostConfig().services;
    if (!decks || !req.url.startsWith(`${decks}/`)) return next(req);
    const send = (token: string) => next(req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }));
    const ask = (get: () => Promise<string | null>) => defer(() => from(get())).pipe(catchError(() => of(null)));
    return ask(() => account.token()).pipe(
      switchMap((token) => {
        if (!token) return next(req);
        return send(token).pipe(
          catchError((error: unknown) => {
            if (!(error instanceof HttpErrorResponse) || error.status !== 401) return throwError(() => error);
            return ask(() => account.refresh()).pipe(
              switchMap((renewed) => (renewed ? send(renewed) : req.method === 'GET' ? next(req) : throwError(() => error))),
            );
          }),
        );
      }),
    );
  };
}
