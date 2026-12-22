/**
 * Bounded LRU cache shared across SPA services.
 * With `ttlMs > 0`, entries expire that long after being set (reads past the TTL miss and evict).
 * Optionally supports `shouldExpire(value)` to restrict TTL expiration to certain values (e.g. negative cache entries).
 */
export class LruCache<K, V> {
  private readonly entries = new Map<K, { value: V; at: number }>();

  constructor(
    private readonly capacity: number,
    private readonly ttlMs = 0,
    private readonly shouldExpire?: (value: V) => boolean,
  ) {}

  has(key: K): boolean {
    return this.fresh(key) !== undefined;
  }

  get(key: K): V | undefined {
    const hit = this.fresh(key);
    if (hit === undefined) return undefined;
    this.entries.delete(key);
    this.entries.set(key, hit);
    return hit.value;
  }

  set(key: K, value: V): void {
    this.entries.delete(key);
    this.entries.set(key, { value, at: Date.now() });
    while (this.entries.size > this.capacity) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  delete(key: K): boolean {
    return this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }

  *values(): IterableIterator<V> {
    for (const entry of this.entries.values()) {
      yield entry.value;
    }
  }

  get size(): number {
    return this.entries.size;
  }

  private fresh(key: K): { value: V; at: number } | undefined {
    const hit = this.entries.get(key);
    if (hit === undefined) return undefined;
    if (
      this.ttlMs > 0 &&
      (!this.shouldExpire || this.shouldExpire(hit.value)) &&
      Date.now() - hit.at >= this.ttlMs
    ) {
      this.entries.delete(key);
      return undefined;
    }
    return hit;
  }
}
