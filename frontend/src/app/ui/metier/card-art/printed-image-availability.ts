import { Service, signal } from '@angular/core';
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

function cacheKey(ref: string, locale: string, opts?: CardImageOptions): string {
  return `${ref.trim().toUpperCase()}|${locale.trim().toLowerCase()}|${opts?.hasCommunityImages ? 1 : 0}|${opts?.imageVersion ?? 0}`;
}

/**
 * Session cache tracking whether each non-unique card print has a reachable printed CDN image.
 * Optimistic by default (`'unknown'`) to avoid flicker on normal cards and keep jsdom tests deterministic.
 */
@Service()
export class PrintedImageAvailability {
  private readonly cache = new Map<string, boolean>();
  private readonly revision = signal(0);
  private readonly inFlight = new Map<string, Promise<boolean>>();

  /**
   * Synchronously true for unrendered `FAN_` prints that are *known* to have no community CDN assets yet
   * (`hasCommunityImages === false`). When the flag is not known (`undefined`, e.g. a freshly navigated
   * ref before its card has loaded) the print stays `'unknown'` rather than being assumed missing.
   */
  isKnownUnprinted(ref: string, opts?: CardImageOptions): boolean {
    if (!ref) return false;
    return !isUniqueReference(ref) && isFanReference(ref) && opts?.hasCommunityImages === false;
  }

  status(ref: string, locale: string, opts?: CardImageOptions): PrintedImageStatus {
    this.revision();
    if (!ref || isUniqueReference(ref)) return 'unknown';
    if (this.isKnownUnprinted(ref, opts)) return 'missing';
    const hit = this.cache.get(cacheKey(ref, locale, opts));
    if (hit === true) return 'available';
    if (hit === false) return 'missing';
    return 'unknown';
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
    const current = this.status(ref, locale, opts);
    if (current === 'available') return Promise.resolve(true);
    if (current === 'missing') return Promise.resolve(false);

    const fallback = cardBackUrl();
    const realUrls = cardImageSources(ref, locale as Locale, opts).filter((u) => u !== fallback);
    if (realUrls.length === 0) {
      this.markMissing(ref, locale, opts);
      return Promise.resolve(false);
    }
    if (typeof Image === 'undefined') {
      return Promise.resolve(null);
    }

    const key = cacheKey(ref, locale, opts);
    const existing = this.inFlight.get(key);
    if (existing) return existing;

    const promise = (async () => {
      for (const url of realUrls) {
        const ok = await this.loadOnce(url);
        if (ok) {
          this.set(key, true);
          return true;
        }
      }
      this.set(key, false);
      return false;
    })().finally(() => {
      this.inFlight.delete(key);
    });

    this.inFlight.set(key, promise);
    return promise;
  }

  clear(): void {
    this.cache.clear();
    this.inFlight.clear();
    this.revision.update((v) => v + 1);
  }

  private set(key: string, value: boolean): void {
    const prev = this.cache.get(key);
    if (prev === value) return;
    if (prev === undefined && this.cache.size >= MAX_CACHE_ENTRIES) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.delete(key);
    this.cache.set(key, value);
    this.revision.update((v) => v + 1);
  }

  private loadOnce(url: string): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const img = new Image();
      img.onload = () => resolve(true);
      img.onerror = () => resolve(false);
      img.src = url;
    });
  }
}
