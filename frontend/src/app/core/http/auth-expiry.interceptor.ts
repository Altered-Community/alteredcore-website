import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse, HttpResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, tap, throwError } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { isSameSiteUrl } from './safe-url';

/**
 * Watches same-origin responses for `X-Ac-Auth-State: unauthenticated` and flips client auth
 * state to guest immediately (replacing the legacy global `window.fetch` wrapper in nav.php).
 */
export const authExpiryInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const doc = inject(DOCUMENT);
  if (!isSameSiteUrl(req.url, '', doc.defaultView?.location?.origin)) {
    return next(req);
  }

  return next(req).pipe(
    tap((event) => {
      if (event instanceof HttpResponse && event.headers.get('X-Ac-Auth-State') === 'unauthenticated') {
        auth.markUnauthenticated();
      }
    }),
    catchError((err: unknown) => {
      if (err instanceof HttpErrorResponse && err.headers?.get('X-Ac-Auth-State') === 'unauthenticated') {
        auth.markUnauthenticated();
      }
      return throwError(() => err);
    }),
  );
};
