import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, from, switchMap, throwError } from 'rxjs';
import { SiteBootstrapService } from '../bootstrap/site-bootstrap.service';
import { isSameSiteUrl } from './safe-url';

function isCsrfError(err: unknown): boolean {
  if (!(err instanceof HttpErrorResponse) || err.status !== 403) return false;
  const body = err.error;
  if (typeof body === 'string') {
    const low = body.toLowerCase();
    return low.includes('csrf') || body.includes('Invalid form token.');
  }
  if (body && typeof body === 'object') {
    const obj = body as Record<string, unknown>;
    for (const key of ['error', 'message', 'detail', 'title', 'code']) {
      const val = obj[key];
      if (typeof val === 'string') {
        const low = val.toLowerCase();
        if (low.includes('csrf') || val.includes('Invalid form token.')) return true;
      }
    }
  }
  return false;
}

/**
 * Adds `X-CSRF-Token` on same-origin writes and `Accept: application/json` on same-origin calls.
 * Retries a same-origin write once on a CSRF-403 after refreshing the bootstrap token.
 * Public upstream services (cards, CDN, uniques) never receive the site CSRF token.
 */
export const siteCsrfInterceptor: HttpInterceptorFn = (req, next) => {
  const bootstrap = inject(SiteBootstrapService);
  const doc = inject(DOCUMENT);
  if (!isSameSiteUrl(req.url, bootstrap.baseUrl(), doc.defaultView?.location?.origin)) {
    return next(req);
  }

  const write = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
  const sentCsrf = bootstrap.csrf();
  const headers: Record<string, string> = {};
  if (!req.headers.has('Accept')) headers['Accept'] = 'application/json';
  if (write && sentCsrf) headers['X-CSRF-Token'] = sentCsrf;

  const authedReq = Object.keys(headers).length ? req.clone({ setHeaders: headers }) : req;
  if (!write) return next(authedReq);

  return next(authedReq).pipe(
    catchError((err: unknown) => {
      if (!isCsrfError(err)) return throwError(() => err);
      return from(bootstrap.refresh()).pipe(
        switchMap(() => {
          const nextCsrf = bootstrap.csrf();
          if (!nextCsrf || nextCsrf === sentCsrf) return throwError(() => err);
          return next(authedReq.clone({ setHeaders: { 'X-CSRF-Token': nextCsrf } }));
        }),
      );
    }),
  );
};
