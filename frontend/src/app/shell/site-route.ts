import { runtimeConfig } from '../core/bootstrap/site-bootstrap.service';
import { isRawPhpPagePath, stripBaseUrlFromPath } from '../core/features/feature-manifest';

export interface SiteRouteTarget {
  path: string;
  queryParams?: Record<string, string | string[]>;
  fragment?: string;
}

const URI_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;

export function resolveSiteRoute(
  url: string,
  baseUrl: string,
  codePageSlugs: readonly string[] = runtimeConfig().flags.codePageSlugs ?? [],
): string | null {
  const trimmed = (url || '').trim();
  if (!trimmed || trimmed === '#') return null;
  if (URI_SCHEME_RE.test(trimmed) || trimmed.startsWith('//')) return null;
  const rel = stripBaseUrlFromPath(trimmed, baseUrl);
  const normalized = rel.startsWith('/') ? rel : `/${rel}`;
  const pathOnly = normalized.split(/[?#]/, 1)[0];
  const isAdminPath = pathOnly === '/admin' || (pathOnly.startsWith('/admin/') && !/\.php$/i.test(pathOnly));
  if (pathOnly !== '/' && pathOnly !== '/index.php' && !pathOnly.startsWith('/pages/') && !isAdminPath) {
    return null;
  }
  if (isRawPhpPagePath(normalized, codePageSlugs)) {
    return null;
  }
  return normalized.replace(/^(\/pages\/[a-z0-9_-]+)\.php(?=[?#]|$)/i, '$1');
}

export function resolveSiteRouteTarget(
  url: string,
  baseUrl: string,
  codePageSlugs?: readonly string[],
): SiteRouteTarget | null {
  const rel = resolveSiteRoute(url, baseUrl, codePageSlugs);
  if (!rel) return null;
  const hashIndex = rel.indexOf('#');
  const withoutHash = hashIndex >= 0 ? rel.slice(0, hashIndex) : rel;
  const fragment = hashIndex >= 0 ? rel.slice(hashIndex + 1) : undefined;
  const qIndex = withoutHash.indexOf('?');
  const path = (qIndex >= 0 ? withoutHash.slice(0, qIndex) : withoutHash) || '/';

  const target: SiteRouteTarget = { path };
  if (qIndex >= 0) {
    const params = new URLSearchParams(withoutHash.slice(qIndex + 1));
    const queryParams: Record<string, string | string[]> = {};
    params.forEach((v, k) => {
      if (Object.hasOwn(queryParams, k)) {
        const prev = queryParams[k];
        queryParams[k] = Array.isArray(prev) ? [...prev, v] : [prev, v];
      } else {
        queryParams[k] = v;
      }
    });
    if (Object.keys(queryParams).length) {
      target.queryParams = queryParams;
    }
  }
  if (fragment) {
    target.fragment = fragment;
  }
  return target;
}
