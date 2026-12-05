import { stripBaseUrl } from '../bootstrap/site-bootstrap.service';
import type { SiteBootstrapPayload } from '../bootstrap/site-bootstrap.models';
import { isBootstrapRouteVisible } from '../features/feature-manifest';
import { toRouteUrl } from '../router/site-url.serializer';

export interface PrefetchedAnswer {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  url: string;
  body: string;
}

const pending = new Map<string, Promise<PrefetchedAnswer | null>>();

export function prefetch(url: string): void {
  if (pending.has(url)) return;
  pending.set(
    url,
    fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(async (res) => {
        const body = await res.text();
        if (!res.ok) return null;
        const headers: Record<string, string> = {};
        res.headers.forEach((value, name) => (headers[name] = value));
        return { status: res.status, statusText: res.statusText, headers, url: res.url, body };
      })
      .catch(() => null),
  );
}

export function takePrefetched(url: string): Promise<PrefetchedAnswer | null> | undefined {
  const answer = pending.get(url);
  pending.delete(url);
  return answer;
}

export function clearPrefetched(): void {
  pending.clear();
}

export function deckApiUrl(base: string, id: string, locale: string): string {
  return `${base.replace(/\/$/, '')}/api/decks/${encodeURIComponent(id)}?locale=${encodeURIComponent(locale)}`;
}

/**
 * Prefetches the deck JSON immediately on startup when landing on a deck route
 * (`/pages/decks/:id`, `/pages/deck?id=…`, `/pages/deckbuilder?id=…`, `/pages/rebuilder/deck?id=…`)
 * while the lazy route chunk downloads.
 */
export function prefetchInitialRoute(bootstrap: SiteBootstrapPayload, pathname: string, search: string): void {
  const decks = bootstrap.services.decks;
  if (!decks) return;
  const rel = stripBaseUrl(pathname, bootstrap.baseUrl);
  if (!isBootstrapRouteVisible(bootstrap, rel)) return;
  const route = toRouteUrl(`${rel}${search}`);
  if (!isBootstrapRouteVisible(bootstrap, route)) return;
  const match = /^\/pages\/decks\/([^/?#]+)/.exec(route);
  const id = match ? decodeURIComponent(match[1]) : '';
  if (!id || id === 'new' || id.startsWith('guest-')) return;
  prefetch(deckApiUrl(decks, id, bootstrap.uiLang || 'fr'));
}
