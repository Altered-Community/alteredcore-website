import { Service, inject, signal, type WritableSignal } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { parseCardReference, setOfReference } from '@ac/card-renderer';
import { LruCache } from '../../../core/lru-cache';
import { RICH_CARD_LOADER } from '../../rich-content/rich-card-loader';
import { normalizeRarityRef, type Card } from '../card-models';

const MAX_CACHE_ENTRIES = 500;
const NEGATIVE_TTL_MS = 60_000;

export interface CommonBaselinePrintHint {
  reference: string;
  rarity?: { reference?: string } | null;
  cardRarity?: { reference?: string } | null;
  variation?: string;
}

export interface EnsureCommonBaselineOptions {
  extraPrints?: readonly CommonBaselinePrintHint[];
  loader?: (reference: string, locale: string) => Observable<Card>;
}

type RarityLikeCard =
  | {
      reference?: string;
      rarity?: { reference?: string } | null;
      cardRarity?: { reference?: string } | null;
    }
  | null
  | undefined;

function resolvedRarity(card: RarityLikeCard): 'COMMON' | 'RARE' | 'UNIQUE' | 'EXALTED' | null {
  if (!card) return null;
  const explicit = card.cardRarity?.reference ?? card.rarity?.reference;
  if (explicit?.trim()) {
    return normalizeRarityRef(explicit);
  }
  const parsed = card.reference ? parseCardReference(card.reference) : null;
  if (!parsed) return null;
  if (parsed.rarity.startsWith('R')) return 'RARE';
  if (parsed.rarity === 'C') return 'COMMON';
  if (parsed.rarity === 'E') return 'EXALTED';
  if (parsed.rarity.startsWith('U')) return 'UNIQUE';
  return null;
}

/** True when a card (or print stub) represents a Rare (`R`, `R1`, `R2`, `RARE`) print. */
export function isRareCard(card: RarityLikeCard): boolean {
  return resolvedRarity(card) === 'RARE';
}

/** True when a card (or print stub) represents a Common (`C`, `COMMON`) print. */
export function isCommonCard(card: RarityLikeCard): boolean {
  return resolvedRarity(card) === 'COMMON';
}

function localizedKeyCount(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === 'string') return value.trim() ? 1 : null;
  if (typeof value !== 'object' || Array.isArray(value)) return 0;
  return Object.values(value as Record<string, unknown>).filter(
    (v): v is string => typeof v === 'string' && v.trim().length > 0,
  ).length;
}

/**
 * True only when a card fetched under a specific locale demonstrably carries >= 2 languages
 * in its primary text field (falling back to echoEffect/name only when mainEffect is absent).
 */
function hasMultipleLocales(card: Card): boolean {
  const mainCount = localizedKeyCount(card.mainEffect);
  if (mainCount !== null) return mainCount >= 2;
  if (Array.isArray(card.echoEffect)) {
    const nonEmpty = card.echoEffect.map(localizedKeyCount).filter((n): n is number => n !== null);
    if (nonEmpty.length > 0) return nonEmpty.every((n) => n >= 2);
  } else {
    const echoCount = localizedKeyCount(card.echoEffect);
    if (echoCount !== null) return echoCount >= 2;
  }
  const nameCount = localizedKeyCount(card.name);
  return nameCount !== null && nameCount >= 2;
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
 *
 * Uses per-reference signals so seeding/resolving one Common never invalidates unrelated cards,
 * and expires negative (`null`) lookups after 60 s so transient API errors self-heal.
 */
@Service()
export class CommonCardBaselineService {
  private readonly defaultLoader = inject(RICH_CARD_LOADER, { optional: true });
  private readonly multilingualCache = new LruCache<string, Card>(MAX_CACHE_ENTRIES);
  private readonly localeCache = new LruCache<string, Card | null>(
    MAX_CACHE_ENTRIES,
    NEGATIVE_TTL_MS,
    (v) => v === null,
  );
  private readonly refSignals = new LruCache<string, WritableSignal<number>>(MAX_CACHE_ENTRIES);
  private readonly inFlight = new Map<string, Promise<Card | null>>();
  private generation = 0;

  private signalFor(normRef: string): WritableSignal<number> {
    let sig = this.refSignals.get(normRef);
    if (!sig) {
      sig = signal(0);
      this.refSignals.set(normRef, sig);
    }
    return sig;
  }

  private notifyRef(normRef: string): void {
    const sig = this.refSignals.get(normRef);
    if (sig) sig.update((n) => n + 1);
  }

  private storeCommon(card: Card, locale?: string): string | null {
    if (!isCommonCard(card) || !card.reference?.trim()) return null;
    const normRef = card.reference.trim().toUpperCase();
    let changed = false;

    if (locale) {
      const key = `${locale.trim().toLowerCase()}|${normRef}`;
      if (this.localeCache.get(key) !== card) {
        this.localeCache.set(key, card);
        changed = true;
      }
      if (hasMultipleLocales(card) && this.multilingualCache.get(normRef) !== card) {
        this.multilingualCache.set(normRef, card);
        changed = true;
      }
    } else if (this.multilingualCache.get(normRef) !== card) {
      // Unscoped seed (e.g. SearchApi v2 multilingual payload).
      this.multilingualCache.set(normRef, card);
      changed = true;
    }

    return changed ? normRef : null;
  }

  /** Seeds a single card into the baseline cache when it is a Common print. */
  seed(card: Card | null | undefined, locale?: string): void {
    if (!card) return;
    const updatedRef = this.storeCommon(card, locale);
    if (updatedRef) this.notifyRef(updatedRef);
  }

  /** Seeds any Common prints found in a loaded page/batch, notifying only the updated references. */
  seedMany(cards: readonly Card[], locale?: string): void {
    const updated = new Set<string>();
    for (const card of cards) {
      const ref = this.storeCommon(card, locale);
      if (ref) updated.add(ref);
    }
    for (const ref of updated) this.notifyRef(ref);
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
    if (!rareReference?.trim()) return null;
    const normLocale = locale.trim().toLowerCase() || 'en';
    const candidates = commonBaselineCandidates(rareReference, extraPrints);
    if (!candidates.length) return null;
    for (const ref of candidates) {
      this.signalFor(ref)();
    }
    return this.lookup(candidates, normLocale);
  }

  private fetchCandidate(
    cand: string,
    normLocale: string,
    loader: (reference: string, locale: string) => Observable<Card>,
  ): Promise<Card | null> {
    const cacheKey = `${normLocale}|${cand}`;
    const existing = this.inFlight.get(cacheKey);
    if (existing) return existing;

    const gen = this.generation;
    const promise = (async (): Promise<Card | null> => {
      try {
        const loaded = await firstValueFrom(loader(cand, normLocale));
        if (gen !== this.generation) return null;
        if (isCommonCard(loaded)) {
          const updatedRef = this.storeCommon(loaded, normLocale);
          let aliasUpdated = false;
          if (this.localeCache.get(cacheKey) !== loaded) {
            this.localeCache.set(cacheKey, loaded);
            aliasUpdated = true;
          }
          if (updatedRef) this.notifyRef(updatedRef);
          if (aliasUpdated && cand !== updatedRef) this.notifyRef(cand);
          return loaded;
        }
        this.localeCache.set(cacheKey, null);
        return null;
      } catch {
        if (gen === this.generation) {
          this.localeCache.set(cacheKey, null);
        }
        return null;
      }
    })().finally(() => {
      if (this.inFlight.get(cacheKey) === promise) {
        this.inFlight.delete(cacheKey);
      }
    });

    this.inFlight.set(cacheKey, promise);
    return promise;
  }

  /** Ensures the Common baseline for a Rare print is cached, fetching lazily if needed. */
  async ensure(
    rareReference: string,
    locale: string,
    options?: EnsureCommonBaselineOptions,
  ): Promise<Card | null> {
    if (!rareReference?.trim()) return null;
    const normLocale = locale.trim().toLowerCase() || 'en';
    const candidates = commonBaselineCandidates(rareReference, options?.extraPrints);
    if (!candidates.length) return null;

    const cached = this.lookup(candidates, normLocale);
    if (cached) return cached;

    const loader = options?.loader ?? this.defaultLoader;
    if (!loader) return null;

    for (const cand of candidates) {
      const cacheKey = `${normLocale}|${cand}`;
      const hit = this.localeCache.get(cacheKey);
      if (hit) return hit;
      if (hit === null) continue;
      const loaded = await this.fetchCandidate(cand, normLocale, loader);
      if (loaded) return loaded;
    }
    return null;
  }

  /** Clears all cached baselines and in-flight entries (for test isolation). */
  clear(): void {
    this.generation++;
    this.multilingualCache.clear();
    this.localeCache.clear();
    this.inFlight.clear();
    for (const sig of this.refSignals.values()) {
      sig.update((n) => n + 1);
    }
    this.refSignals.clear();
  }
}
