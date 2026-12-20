import { Service, signal, type WritableSignal } from '@angular/core';
import { LruCache } from '../../../core/lru-cache';
import {
  cardBackUrl,
  cardImageSources,
  isFanReference,
  isUniqueReference,
  type CardImageOptions,
} from '../card-art-urls';
import type { Locale } from '../card-models';

export type PrintedImageStatus = 'available' | 'missing' | 'unknown';

const MAX_CACHE_ENTRIES = 4000;
const NEGATIVE_TTL_MS = 60_000;
const PROBE_TIMEOUT_MS = 8_000;

function cacheKey(ref: string, locale: string, opts?: CardImageOptions): string {
  return `${ref.trim().toUpperCase()}|${locale.trim().toLowerCase()}|${opts?.hasCommunityImages ? 1 : 0}|${opts?.imageVersion ?? 0}`;
}

/**
 * Session cache tracking whether each non-unique card print has a reachable printed CDN image.
 * Uses per-key signals so resolving one card never triggers recomputation on unrelated tiles.
 * Negative (`missing`) entries expire after 60 s so transient network errors self-heal.
 */
@Service()
export class PrintedImageAvailability {
  private readonly cache = new LruCache<string, boolean>(MAX_CACHE_ENTRIES, NEGATIVE_TTL_MS, (v) => v === false);
  private readonly keySignals = new LruCache<string, WritableSignal<PrintedImageStatus>>(MAX_CACHE_ENTRIES);
  private readonly inFlight = new Map<string, Promise<boolean>>();
  private generation = 0;

  /**
   * Synchronously true for unrendered `FAN_` prints that are *known* to have no community CDN assets yet
   * (`hasCommunityImages === false`). When the flag is not known (`undefined`), stays `'unknown'`.
   */
  isKnownUnprinted(ref: string, opts?: CardImageOptions): boolean {
    if (!ref) return false;
    return !isUniqueReference(ref) && isFanReference(ref) && opts?.hasCommunityImages === false;
  }

  status(ref: string, locale: string, opts?: CardImageOptions): PrintedImageStatus {
    if (!ref || isUniqueReference(ref)) return 'unknown';
    if (this.isKnownUnprinted(ref, opts)) return 'missing';
    const key = cacheKey(ref, locale, opts);
    const sig = this.signalFor(key);
    const raw = this.cache.get(key);
    const resolved: PrintedImageStatus = raw === true ? 'available' : raw === false ? 'missing' : 'unknown';
    if (sig() !== resolved) {
      // Keep expired negative entries accurate without writing inside a reactive read unless needed.
      return resolved;
    }
    return sig();
  }

  markAvailable(ref: string, locale: string, opts?: CardImageOptions): void {
    if (!ref || isUniqueReference(ref)) return;
    this.set(cacheKey(ref, locale, opts), true);
  }

  markMissing(ref: string, locale: string, opts?: CardImageOptions): void {
    if (!ref || isUniqueReference(ref)) return;
    this.set(cacheKey(ref, locale, opts), false);
  }

  /** Probes candidate CDN URLs in order (excluding `cardBackUrl()`); deduplicated per key. */
  probe(ref: string, locale: string, opts?: CardImageOptions): Promise<boolean | null> {
    if (!ref || isUniqueReference(ref)) return Promise.resolve(null);
    if (this.isKnownUnprinted(ref, opts)) return Promise.resolve(false);

    const key = cacheKey(ref, locale, opts);
    const cached = this.cache.get(key);
    if (cached === true) return Promise.resolve(true);
    if (cached === false) return Promise.resolve(false);

    const fallback = cardBackUrl();
    const realUrls = cardImageSources(ref, locale as Locale, opts).filter((u) => u !== fallback);
    if (realUrls.length === 0) {
      this.markMissing(ref, locale, opts);
      return Promise.resolve(false);
    }
    if (typeof Image === 'undefined') {
      return Promise.resolve(null);
    }

    const existing = this.inFlight.get(key);
    if (existing) return existing;

    const gen = this.generation;
    const promise = (async () => {
      for (const url of realUrls) {
        const ok = await this.loadOnce(url);
        if (gen !== this.generation) return false;
        if (ok) {
          this.set(key, true);
          return true;
        }
      }
      if (gen === this.generation) {
        this.set(key, false);
      }
      return false;
    })().finally(() => {
      if (this.inFlight.get(key) === promise) {
        this.inFlight.delete(key);
      }
    });

    this.inFlight.set(key, promise);
    return promise;
  }

  clear(): void {
    this.generation++;
    this.cache.clear();
    this.inFlight.clear();
    // Flip any cached key signals back to 'unknown' before clearing the LRU map.
    for (const sig of this.keySignals.values()) {
      sig.set('unknown');
    }
    this.keySignals.clear();
  }

  private signalFor(key: string): WritableSignal<PrintedImageStatus> {
    let sig = this.keySignals.get(key);
    if (!sig) {
      const raw = this.cache.get(key);
      const initial: PrintedImageStatus = raw === true ? 'available' : raw === false ? 'missing' : 'unknown';
      sig = signal<PrintedImageStatus>(initial);
      this.keySignals.set(key, sig);
    }
    return sig;
  }

  private set(key: string, value: boolean): void {
    const prev = this.cache.get(key);
    if (prev === value) return;
    this.cache.set(key, value);
    const nextStatus: PrintedImageStatus = value ? 'available' : 'missing';
    const sig = this.keySignals.get(key);
    if (sig) {
      // If a negative entry expired, sig() may still hold 'missing'; pulse through 'unknown' so subscribers re-fire.
      if (sig() === nextStatus) sig.set('unknown');
      sig.set(nextStatus);
    }
  }

  private loadOnce(url: string): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const img = new Image();
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        img.onload = null;
        img.onerror = null;
        resolve(ok);
      };
      const timer = setTimeout(() => done(false), PROBE_TIMEOUT_MS);
      img.onload = () => done(true);
      img.onerror = () => done(false);
      img.src = url;
    });
  }
}
