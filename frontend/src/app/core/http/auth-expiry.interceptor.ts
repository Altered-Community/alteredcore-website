import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse, HttpResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, tap, throwError } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { SiteBootstrapService } from '../bootstrap/site-bootstrap.service';
import { isSameSiteUrl } from './safe-url';

/**
 * Watches same-origin responses for `X-Ac-Auth-State: unauthenticated` and flips client auth
 * state to guest immediately (replacing the legacy global `window.fetch` wrapper in nav.php).
 */
export const authExpiryInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const bootstrap = inject(SiteBootstrapService);
  const doc = inject(DOCUMENT);
  if (!isSameSiteUrl(req.url, bootstrap.baseUrl(), doc.defaultView?.location?.origin)) {
    return next(req);
  }

  const handleExpiry = () => {
    const wasLoggedIn = auth.isLoggedIn();
    auth.markUnauthenticated();
    if (wasLoggedIn) {
      void bootstrap.refresh();
    }
  };

  return next(req).pipe(
    tap((event) => {
      if (event instanceof HttpResponse && event.headers.get('X-Ac-Auth-State') === 'unauthenticated') {
        handleExpiry();
      }
    }),
    catchError((err: unknown) => {
      if (err instanceof HttpErrorResponse && err.headers?.get('X-Ac-Auth-State') === 'unauthenticated') {
        handleExpiry();
      }
      return throwError(() => err);
    }),
  );
};
