import { Service, inject, signal } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { parseCardReference, setOfReference } from '@ac/card-renderer';
import { RICH_CARD_LOADER } from '../../rich-content/rich-card-loader';
import type { Card } from '../card-models';

const MAX_CACHE_ENTRIES = 500;

export interface CommonBaselinePrintHint {
  reference: string;
  rarity?: { reference?: string };
  variation?: string;
}

export interface EnsureCommonBaselineOptions {
  extraPrints?: readonly CommonBaselinePrintHint[];
  loader?: (reference: string, locale: string) => Observable<Card>;
}

/** True when a card (or print stub) represents a Rare (`R`, `R1`, `R2`, `RARE`) print. */
export function isRareCard(
  card: { reference?: string; rarity?: { reference?: string } | null } | null | undefined,
): boolean {
  if (!card) return false;
  const rarityRef = card.rarity?.reference?.trim().toUpperCase() ?? '';
  if (rarityRef) {
    return rarityRef === 'RARE' || rarityRef === 'R' || rarityRef === 'R1' || rarityRef === 'R2';
  }
  const parsed = card.reference ? parseCardReference(card.reference) : null;
  return Boolean(parsed && parsed.rarity.startsWith('R'));
}

/** True when a card (or print stub) represents a Common (`C`, `COMMON`) print. */
export function isCommonCard(
  card: { reference?: string; rarity?: { reference?: string } | null } | null | undefined,
): boolean {
  if (!card) return false;
  const rarityRef = card.rarity?.reference?.trim().toUpperCase() ?? '';
  if (rarityRef) {
    return rarityRef === 'COMMON' || rarityRef === 'C';
  }
  const parsed = card.reference ? parseCardReference(card.reference) : null;
  return parsed?.rarity === 'C';
}

function setBounded<K, V>(map: Map<K, V>, key: K, value: V): void {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= MAX_CACHE_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

function isMultilingualCard(card: Card): boolean {
  const effect = card.mainEffect;
  if (effect == null) return true;
  if (typeof effect !== 'object' || Array.isArray(effect)) return false;
  const keys = Object.keys(effect).filter((k) => Boolean(effect[k]?.trim()));
  return keys.length !== 1;
}

/**
 * Computes ordered candidate Common reference IDs to compare a Rare print against.
 * Honors sibling print hints first (preferring same set + standard variation), then derives
 * the origin-faction `_C` reference (handling both `_R1` and transfuge/OOF `_R2` prints).
 */
export function commonBaselineCandidates(
  reference: string,
  extraPrints?: readonly CommonBaselinePrintHint[],
): string[] {
  const normRef = reference.trim().toUpperCase();
  const parsed = parseCardReference(normRef);
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (ref: string | undefined | null): void => {
    const up = ref?.trim().toUpperCase() ?? '';
    if (!up || up === normRef || seen.has(up)) return;
    seen.add(up);
    out.push(up);
  };

  if (extraPrints?.length) {
    const targetSet = parsed?.set ?? '';
    const ranked = extraPrints
      .filter((p) => isCommonCard(p) && Boolean(p.reference?.trim()))
      .map((p) => {
        const pp = parseCardReference(p.reference);
        const printSet = pp?.set || setOfReference(p.reference.toUpperCase());
        const sameSet = targetSet !== '' && printSet === targetSet;
        const isStandard = !p.variation || p.variation.trim().toLowerCase() === 'standard';
        const rank = sameSet && isStandard ? 0 : sameSet ? 1 : isStandard ? 2 : 3;
        return { ref: p.reference, rank };
      })
      .sort((a, b) => a.rank - b.rank);
    for (const item of ranked) push(item.ref);
  }

  if (parsed && parsed.rarity.startsWith('R')) {
    push(`${parsed.prefix}_${parsed.set}_${parsed.product}_${parsed.faction}_${parsed.number}_C`);
    if (parsed.product !== 'B') {
      push(`${parsed.prefix}_${parsed.set}_B_${parsed.faction}_${parsed.number}_C`);
    }
  }

  return out;
}

/**
 * Shared cache and resolver for the Common baseline print used to highlight Rare-vs-Common
 * divergences in gold (`@ac/card-renderer`'s `rare-diff.ts`).
 */
@Service()
export class CommonCardBaselineService {
  private readonly defaultLoader = inject(RICH_CARD_LOADER, { optional: true });
  private readonly multilingualCache = new Map<string, Card>();
  private readonly localeCache = new Map<string, Card | null>();
  private readonly inFlight = new Map<string, Promise<Card | null>>();
  private readonly tick = signal(0);

  private bump(): void {
    this.tick.update((n) => n + 1);
  }

  private storeCommon(card: Card, locale?: string): boolean {
    if (!isCommonCard(card) || !card.reference?.trim()) return false;
    const normRef = card.reference.trim().toUpperCase();
    let changed = false;

    if (locale) {
      const key = `${locale.trim().toLowerCase()}|${normRef}`;
      if (this.localeCache.get(key) !== card) {
        setBounded(this.localeCache, key, card);
        changed = true;
      }
    }
    if (isMultilingualCard(card) && this.multilingualCache.get(normRef) !== card) {
      setBounded(this.multilingualCache, normRef, card);
      changed = true;
    }
    return changed;
  }

  /** Seeds a single card into the baseline cache when it is a Common print. */
  seed(card: Card | null | undefined, locale?: string): void {
    if (!card) return;
    if (this.storeCommon(card, locale)) this.bump();
  }

  /** Seeds any Common prints found in a loaded page/batch in one reactive notification. */
  seedMany(cards: readonly Card[], locale?: string): void {
    let changed = false;
    for (const card of cards) {
      if (this.storeCommon(card, locale)) changed = true;
    }
    if (changed) this.bump();
  }

  private lookup(candidates: readonly string[], normLocale: string): Card | null {
    for (const ref of candidates) {
      const localized = this.localeCache.get(`${normLocale}|${ref}`);
      if (localized) return localized;
      const multi = this.multilingualCache.get(ref);
      if (multi) return multi;
    }
    return null;
  }

  /** Reactive lookup of the cached Common baseline for a Rare print reference. */
  get(
    rareReference: string,
    locale: string,
    extraPrints?: readonly CommonBaselinePrintHint[],
  ): Card | null {
    this.tick();
    if (!rareReference?.trim()) return null;
    const normLocale = locale.trim().toLowerCase() || 'en';
    return this.lookup(commonBaselineCandidates(rareReference, extraPrints), normLocale);
  }

  /** Ensures the Common baseline for a Rare print is cached, fetching lazily if needed. */
  ensure(
    rareReference: string,
    locale: string,
    options?: EnsureCommonBaselineOptions,
  ): Promise<Card | null> {
    if (!rareReference?.trim()) return Promise.resolve(null);
    const normLocale = locale.trim().toLowerCase() || 'en';
    const candidates = commonBaselineCandidates(rareReference, options?.extraPrints);
    if (!candidates.length) return Promise.resolve(null);

    const cached = this.lookup(candidates, normLocale);
    if (cached) return Promise.resolve(cached);

    const remaining = candidates.filter((ref) => this.localeCache.get(`${normLocale}|${ref}`) !== null);
    if (!remaining.length) return Promise.resolve(null);

    const loader = options?.loader ?? this.defaultLoader;
    if (!loader) return Promise.resolve(null);

    const flightKey = `${normLocale}|${remaining[0]}`;
    const existing = this.inFlight.get(flightKey);
    if (existing) return existing;

    const promise = (async (): Promise<Card | null> => {
      try {
        for (const cand of remaining) {
          const cacheKey = `${normLocale}|${cand}`;
          if (this.localeCache.get(cacheKey) === null) continue;
          try {
            const loaded = await firstValueFrom(loader(cand, normLocale));
            if (isCommonCard(loaded)) {
              const changed = this.storeCommon(loaded, normLocale);
              if (this.localeCache.get(cacheKey) !== loaded) {
                setBounded(this.localeCache, cacheKey, loaded);
                this.bump();
              } else if (changed) {
                this.bump();
              }
              return loaded;
            }
            setBounded(this.localeCache, cacheKey, null);
          } catch {
            setBounded(this.localeCache, cacheKey, null);
          }
        }
        return null;
      } finally {
        this.inFlight.delete(flightKey);
      }
    })();

    this.inFlight.set(flightKey, promise);
    return promise;
  }

  /** Clears all cached baselines and in-flight entries (for test isolation). */
  clear(): void {
    this.multilingualCache.clear();
    this.localeCache.clear();
    this.inFlight.clear();
    this.bump();
  }
}
