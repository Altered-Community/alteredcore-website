import { DOCUMENT } from '@angular/common';
import { inject } from '@angular/core';
import type { NavigationError } from '@angular/router';
import { SiteBootstrapService } from '../bootstrap/site-bootstrap.service';
import { toSiteUrl } from './site-url.serializer';

const RELOAD_STORAGE_KEY = 'ac.chunkReload';
const RELOAD_COOLDOWN_MS = 15_000;

const CHUNK_LOAD_ERROR_RE =
  /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|chunkloaderror|loading chunk \S+ failed|unable to preload css/i;

export interface StaleChunkRecoveryDeps {
  siteUrl: (path: string) => string;
  navigate: (url: string) => void;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  now?: () => number;
}

/** Detects dynamic-import / lazy-chunk failures typically caused by a fresh deploy replacing hashed JS bundles. */
export function isChunkLoadError(err: unknown): boolean {
  if (!err) return false;
  const name = typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : '';
  if (name === 'ChunkLoadError') return true;
  const message =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && 'message' in err
        ? String((err as { message: unknown }).message)
        : String(err);
  return CHUNK_LOAD_ERROR_RE.test(message);
}

/**
 * Recovers from a stale lazy-route chunk 404 after a deploy/rebuild by performing a single full navigation
 * to the target URL so the browser loads the new manifest and bundle hashes.
 * Returns true when a recovery navigation was triggered.
 */
export function recoverFromStaleChunk(
  error: Pick<NavigationError, 'error' | 'url'>,
  deps: StaleChunkRecoveryDeps,
): boolean {
  if (!isChunkLoadError(error.error)) return false;
  const raw = (error.url || '/').trim();
  if (!raw.startsWith('/') || raw.startsWith('//')) return false;

  const targetUrl = deps.siteUrl(toSiteUrl(raw));
  const now = (deps.now ?? Date.now)();
  const storage = deps.storage;

  if (storage) {
    try {
      const prevRaw = storage.getItem(RELOAD_STORAGE_KEY);
      if (prevRaw) {
        const prev = JSON.parse(prevRaw) as { url?: unknown; ts?: unknown };
        if (prev.url === targetUrl && typeof prev.ts === 'number' && now - prev.ts < RELOAD_COOLDOWN_MS) {
          return false;
        }
      }
      storage.setItem(RELOAD_STORAGE_KEY, JSON.stringify({ url: targetUrl, ts: now }));
    } catch {
      // Restricted storage (e.g. private browsing quota): still attempt a single recovery navigation.
    }
  }

  deps.navigate(targetUrl);
  return true;
}

/** Router `withNavigationErrorHandler` callback for recovering stale SPA tabs after a deploy or rebuild. */
export function handleStaleChunkNavigationError(error: NavigationError): void {
  const doc = inject(DOCUMENT);
  const win = doc.defaultView;
  if (!win) return;
  const bootstrap = inject(SiteBootstrapService);
  recoverFromStaleChunk(error, {
    siteUrl: (path) => bootstrap.siteUrl(path),
    navigate: (url) => win.location.assign(url),
    storage: (() => {
      try {
        return win.sessionStorage;
      } catch {
        return null;
      }
    })(),
  });
}
