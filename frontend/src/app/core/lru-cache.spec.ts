import { describe, expect, it, vi } from 'vitest';
import { LruCache } from './lru-cache';

describe('LruCache', () => {
  it('evicts the least recently used entry on capacity overflow', () => {
    const cache = new LruCache<string, number>(2);
    cache.set('a', 1);
    cache.set('b', 2);
    expect(cache.get('a')).toBe(1);
    cache.set('c', 3);
    expect(cache.has('a')).toBe(true);
    expect(cache.has('b')).toBe(false);
    expect(cache.get('c')).toBe(3);
    expect([...cache.values()]).toEqual([1, 3]);
  });

  it('supports optional TTL and selective expiration predicate', () => {
    vi.useFakeTimers();
    try {
      const cache = new LruCache<string, boolean>(4, 1000, (v) => v === false);
      cache.set('ok', true);
      cache.set('miss', false);
      vi.advanceTimersByTime(1000);
      expect(cache.get('ok')).toBe(true);
      expect(cache.get('miss')).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});
