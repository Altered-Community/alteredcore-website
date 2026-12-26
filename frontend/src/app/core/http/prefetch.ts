import { stripBaseUrl } from '../bootstrap/site-bootstrap.service';
import type { SiteBootstrapPayload } from '../bootstrap/site-bootstrap.models';
import { isBootstrapRouteVisible } from '../features/feature-manifest';
import { toRouteUrl } from '../router/site-url.serializer';
import { deckApiUrl } from './deck-api-url';

export interface PrefetchedAnswer {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  url: string;
  body: string;
}

const PREFETCH_TTL_MS = 30_000;
/** Deterministic client-error statuses cached once so opening a private/missing deck does not fire a duplicate GET. */
const CACHEABLE_ERROR_STATUSES = new Set([401, 403, 404]);

interface PendingEntry {
  promise: Promise<PrefetchedAnswer | null>;
  timer: ReturnType<typeof setTimeout> | null;
}

const pending = new Map<string, PendingEntry>();

export function prefetch(url: string): void {
  if (pending.has(url)) return;
  const entry: PendingEntry = {
    promise: fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(async (res) => {
        const body = await res.text();
        if (!res.ok && !CACHEABLE_ERROR_STATUSES.has(res.status)) return null;
        const headers: Record<string, string> = {};
        res.headers.forEach((value, name) => (headers[name] = value));
        return { status: res.status, statusText: res.statusText, headers, url: res.url, body };
      })
      .catch(() => null),
    timer: setTimeout(() => {
      if (pending.get(url) === entry) pending.delete(url);
    }, PREFETCH_TTL_MS),
  };
  pending.set(url, entry);
}

export function takePrefetched(url: string): Promise<PrefetchedAnswer | null> | undefined {
  const entry = pending.get(url);
  if (!entry) return undefined;
  if (entry.timer !== null) clearTimeout(entry.timer);
  pending.delete(url);
  return entry.promise;
}

export function clearPrefetched(): void {
  for (const entry of pending.values()) {
    if (entry.timer !== null) clearTimeout(entry.timer);
  }
  pending.clear();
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
  if (!match) return;
  let id: string;
  try {
    id = decodeURIComponent(match[1]);
  } catch {
    return;
  }
  if (!id || id === 'new' || id.startsWith('guest-')) return;
  prefetch(deckApiUrl(decks, id, bootstrap.uiLang || 'fr'));
}
