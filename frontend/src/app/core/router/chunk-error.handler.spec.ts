import { vi } from 'vitest';
import { isChunkLoadError, recoverFromStaleChunk } from './chunk-error.handler';

function makeStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

describe('stale chunk navigation error handler', () => {
  it('recognizes Chrome, Firefox, Safari, and generic chunk load errors', () => {
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: http://example/chunk-ABC.js'))).toBe(true);
    expect(isChunkLoadError(new TypeError('error loading dynamically imported module: http://example/chunk-ABC.js'))).toBe(true);
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(Object.assign(new Error('boom'), { name: 'ChunkLoadError' }))).toBe(true);
    expect(isChunkLoadError(new Error('Normal application error'))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });

  it('triggers a full navigation to the canonical base-prefixed URL on a stale chunk error', () => {
    const navigate = vi.fn();
    const storage = makeStorage();

    const recovered = recoverFromStaleChunk(
      {
        url: '/pages/discover',
        error: new TypeError('Failed to fetch dynamically imported module: http://website.altered.local.gd:18181/frontend/dist/browser/chunk-OLD.js'),
      },
      {
        siteUrl: (p) => `/sub${p}`,
        navigate,
        storage,
        now: () => 1_000,
      },
    );

    expect(recovered).toBe(true);
    expect(navigate).toHaveBeenCalledWith('/sub/pages/discover');
  });

  it('converts internal deck route paths to public site URLs before reloading', () => {
    const navigate = vi.fn();
    recoverFromStaleChunk(
      {
        url: '/pages/decks/abc-123/edit',
        error: new TypeError('Failed to fetch dynamically imported module'),
      },
      {
        siteUrl: (p) => p,
        navigate,
        storage: makeStorage(),
        now: () => 1_000,
      },
    );

    expect(navigate).toHaveBeenCalledWith('/pages/deckbuilder?id=abc-123');
  });

  it('prevents infinite reload loops within the cooldown window for the same target URL', () => {
    const navigate = vi.fn();
    const storage = makeStorage();
    const err = { url: '/pages/discover', error: new TypeError('Failed to fetch dynamically imported module') };

    expect(recoverFromStaleChunk(err, { siteUrl: (p) => p, navigate, storage, now: () => 1_000 })).toBe(true);
    // Repeated failure 5 s later for the same URL -> suppressed.
    expect(recoverFromStaleChunk(err, { siteUrl: (p) => p, navigate, storage, now: () => 6_000 })).toBe(false);
    expect(navigate).toHaveBeenCalledTimes(1);

    // After cooldown (> 15 s) -> allowed again.
    expect(recoverFromStaleChunk(err, { siteUrl: (p) => p, navigate, storage, now: () => 20_000 })).toBe(true);
    expect(navigate).toHaveBeenCalledTimes(2);
  });

  it('ignores non-chunk errors and protocol-relative URLs', () => {
    const navigate = vi.fn();
    const storage = makeStorage();

    expect(
      recoverFromStaleChunk(
        { url: '/pages/discover', error: new Error('Guard failed') },
        { siteUrl: (p) => p, navigate, storage },
      ),
    ).toBe(false);

    expect(
      recoverFromStaleChunk(
        { url: '//evil.example/phish', error: new TypeError('Failed to fetch dynamically imported module') },
        { siteUrl: (p) => p, navigate, storage },
      ),
    ).toBe(false);

    expect(navigate).not.toHaveBeenCalled();
  });
});
