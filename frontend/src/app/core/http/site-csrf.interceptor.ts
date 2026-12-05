import type { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { SiteBootstrapService } from '../bootstrap/site-bootstrap.service';

/**
 * Adds X-CSRF-Token on same-origin writes and Accept: application/json on same-origin calls.
 * Public upstream services (cards, CDN, uniques) never receive the site CSRF token.
 */
export const siteCsrfInterceptor: HttpInterceptorFn = (req, next) => {
  const bootstrap = inject(SiteBootstrapService);
  const baseUrl = bootstrap.baseUrl().replace(/\/+$/, '');
  const isSameOrigin = req.url.startsWith('/') && !req.url.startsWith('//');
  if (!isSameOrigin) return next(req);

  const isSitePath = baseUrl === '' || req.url.startsWith(`${baseUrl}/`);
  if (!isSitePath) return next(req);

  const write = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
  const headers: Record<string, string> = {};
  if (!req.headers.has('Accept')) headers['Accept'] = 'application/json';
  if (write && bootstrap.csrf()) headers['X-CSRF-Token'] = bootstrap.csrf();

  return Object.keys(headers).length ? next(req.clone({ setHeaders: headers })) : next(req);
};
