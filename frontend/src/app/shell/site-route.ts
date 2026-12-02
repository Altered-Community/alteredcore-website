import { runtimeConfig } from '../core/bootstrap/site-bootstrap.service';
import { isRawPhpPagePath } from '../core/features/feature-manifest';

export interface SiteRouteTarget {
  path: string;
  queryParams?: Record<string, string>;
}

export function resolveSiteRoute(
  url: string,
  baseUrl: string,
  codePageSlugs: readonly string[] = runtimeConfig().flags.codePageSlugs ?? [],
): string | null {
  if (!url || url === '#') return null;
  if (/^https?:\/\//i.test(url) || url.startsWith('//')) return null;
  const base = baseUrl.replace(/\/+$/, '');
  const rel = base && url.startsWith(base) ? url.slice(base.length) : url;
  const normalized = rel.startsWith('/') ? rel : `/${rel}`;
  if (isRawPhpPagePath(normalized, codePageSlugs) || normalized.startsWith('/admin') || normalized.startsWith('/auth/')) {
    return null;
  }
  return normalized;
}

export function resolveSiteRouteTarget(
  url: string,
  baseUrl: string,
  codePageSlugs?: readonly string[],
): SiteRouteTarget | null {
  const rel = resolveSiteRoute(url, baseUrl, codePageSlugs);
  if (!rel) return null;
  const qIndex = rel.indexOf('?');
  if (qIndex < 0) return { path: rel };
  const path = rel.slice(0, qIndex) || '/';
  const params = new URLSearchParams(rel.slice(qIndex + 1));
  const queryParams: Record<string, string> = {};
  params.forEach((v, k) => {
    queryParams[k] = v;
  });
  return Object.keys(queryParams).length ? { path, queryParams } : { path };
}
