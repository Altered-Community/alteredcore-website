import { HttpClient, HttpErrorResponse, HttpHeaders, HttpParams } from '@angular/common/http';
import { Service, computed, effect, inject, signal, untracked } from '@angular/core';
import { Observable, Subscription, finalize, firstValueFrom, map, shareReplay } from 'rxjs';
import { AuthSession } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { cardLocale } from '../../../core/i18n/locale.service';
import type { CollectionImportEntry } from './collection-csv';
import {
  COLLECTION_MAX,
  diffCollectionEntries,
  emptyCollectionSummary,
  extractCollectionEntries,
  normalizeBuckets,
  normalizePlaysetCard,
  normalizePlaysetSummary,
  parseCollectionText,
  summarizeCollectionEntries,
  type BulkCollectionCard,
  type CollectionSummary,
  type PlaysetCardsPage,
  type PlaysetCardsQuery,
  type PlaysetSummaryBucket,
  type RawCollectionEntry,
  type RawPlaysetCardsResponse,
} from './collection-normalize';

export {
  COLLECTION_MAX,
  extractCollectionEntries,
  parseCollectionText,
  summarizeCollectionEntries,
  type CollectionSummary,
  type PlaysetCard,
  type PlaysetCardVersion,
  type PlaysetCardsPage,
  type PlaysetCardsQuery,
  type PlaysetCardsSummary,
  type PlaysetSummaryBucket,
} from './collection-normalize';

const MERGE_PATCH_HEADERS = new HttpHeaders({
  'Content-Type': 'application/merge-patch+json',
  Accept: 'application/json',
});

/**
 * The user's physical collection via the site's collection service relay (`/api/v1/services/collection/api/collection*`):
 * card quantities (for the card browser), bulk text/ZIP import/export, and playset completion.
 * Active only when signed in with `COLLECTION_MODE` enabled and `cards` feature active.
 */
@Service()
export class CollectionService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthSession);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly features = inject(FeatureAccess);
  private readonly quantities = signal<ReadonlyMap<string, number>>(new Map());
  private readonly foilQuantities = signal<ReadonlyMap<string, number>>(new Map());
  private readonly entryIds = new Map<string, number>();
  private readonly foilEntryIds = new Map<string, number>();
  /** Authoritative server foil counts (not optimistically mutated before `send()` reads them). */
  private readonly serverFoilQty = new Map<string, number>();
  private readonly on = signal(false);
  /** Cards whose request runs. */
  private readonly inFlight = new Set<string>();
  /** Active single-card write subscriptions, cancelled before bulk mutations. */
  private readonly inFlightSubs = new Map<string, Subscription>();
  /** Last quantity asked per card while its request runs: sent once it ends. */
  private readonly queued = new Map<string, number>();
  private inFlightInitialLoad: { gen: number; obs$: Observable<RawCollectionEntry[]> } | null = null;
  private readonly retryTick = signal(0);
  private sessionGen = 0;
  private bulkGen = 0;
  private bulkBusy = false;
  private bulkQueue: Promise<unknown> = Promise.resolve();
  private readonly configured = computed(
    () =>
      this.auth.isLoggedIn() &&
      this.features.isActive('cards') &&
      this.bootstrap.flags().collectionMode &&
      !!this.bootstrap.collectionApiUrl(),
  );
  /** Copies can be read and changed. */
  readonly enabled = computed(() => this.on() && this.configured());
  /** True when the initial collection load failed (recoverable via `retry()`). */
  readonly loadError = signal(false);
  /** Monotonically incremented whenever a server write (POST/PATCH/DELETE) is confirmed. */
  readonly confirmedRevision = signal(0);
  /** Monotonically incremented whenever a single-card `set()` write fails and rolls back. */
  readonly lastError = signal(0);

  constructor() {
    effect((onCleanup) => {
      const base = this.bootstrap.collectionApiUrl();
      const user = this.configured() ? this.auth.username() : null;
      this.retryTick();
      const gen = ++this.sessionGen;
      untracked(() => {
        this.on.set(false);
        this.loadError.set(false);
        this.quantities.set(new Map());
        this.foilQuantities.set(new Map());
        this.entryIds.clear();
        this.foilEntryIds.clear();
        this.serverFoilQty.clear();
        for (const sub of this.inFlightSubs.values()) sub.unsubscribe();
        this.inFlightSubs.clear();
        this.inFlight.clear();
        this.queued.clear();
        this.inFlightInitialLoad = null;
        if (!user || !base) return;
        const startBulkGen = this.bulkGen;
        const sub = this.fetchCollectionShared$(base, gen).subscribe({
          next: (entries) => {
            if (gen !== this.sessionGen) return;
            if (startBulkGen === this.bulkGen && !this.bulkBusy && this.inFlight.size === 0) {
              this.syncEntries(entries);
              this.on.set(true);
            }
          },
          error: () => {
            if (gen !== this.sessionGen) return;
            this.loadError.set(true);
          },
        });
        onCleanup(() => sub.unsubscribe());
      });
    });
  }

  retry(): void {
    this.retryTick.update((n) => n + 1);
  }

  private fetchCollectionShared$(base: string, gen: number): Observable<RawCollectionEntry[]> {
    if (this.inFlightInitialLoad && this.inFlightInitialLoad.gen === gen) {
      return this.inFlightInitialLoad.obs$;
    }
    const obs$: Observable<RawCollectionEntry[]> = this.http.get<unknown>(`${base}/api/collection`).pipe(
      map((raw) => extractCollectionEntries(raw)),
      finalize(() => {
        if (this.inFlightInitialLoad?.obs$ === obs$) {
          this.inFlightInitialLoad = null;
        }
      }),
      shareReplay({ bufferSize: 1, refCount: true }),
    );
    this.inFlightInitialLoad = { gen, obs$ };
    return obs$;
  }

  quantity(reference: string): number {
    const total = (this.quantities().get(reference) ?? 0) + (this.foilQuantities().get(reference) ?? 0);
    return Math.min(COLLECTION_MAX, total);
  }

  /** Foil copies owned for `reference` (surfaced separately from non-foil stepper edits). */
  foilQuantity(reference: string): number {
    return this.foilQuantities().get(reference) ?? 0;
  }

  /** Shown at once; back to the site's quantity if the change fails. Changes made while one runs: the last one is sent next. */
  set(reference: string, quantity: number): void {
    const base = this.bootstrap.collectionApiUrl();
    if (!this.enabled() || !base || this.bulkBusy || !Number.isFinite(quantity)) return;
    const desiredTotal = Math.max(0, Math.min(COLLECTION_MAX, Math.round(quantity)));
    const beforeTotal = this.quantity(reference);
    if (!this.inFlight.has(reference) && desiredTotal === beforeTotal) return;
    this.writeTotal(reference, desiredTotal);
    if (this.inFlight.has(reference)) this.queued.set(reference, desiredTotal);
    else this.send(base, reference, desiredTotal, beforeTotal, this.sessionGen, this.bulkGen);
  }

  private send(base: string, reference: string, desiredTotal: number, beforeTotal: number, gen: number, opBulkGen: number): void {
    this.inFlight.add(reference);
    const nonFoilId = this.entryIds.get(reference) ?? 0;
    const foilId = this.foilEntryIds.get(reference) ?? 0;
    const foilQty = this.serverFoilQty.get(reference) ?? 0;
    const targetNonFoil = Math.max(0, desiredTotal - foilQty);
    const isCurrent = () => gen === this.sessionGen && opBulkGen === this.bulkGen;
    let finished = false;
    const done = (savedTotal: number, succeeded: boolean) => {
      finished = true;
      if (!isCurrent()) return;
      this.inFlight.delete(reference);
      this.inFlightSubs.delete(reference);
      if (succeeded) {
        this.confirmedRevision.update((n) => n + 1);
      }
      const next = this.queued.get(reference);
      this.queued.delete(reference);
      if (next !== undefined && next !== savedTotal) {
        this.send(base, reference, next, savedTotal, gen, opBulkGen);
        return;
      }
      this.writeTotal(reference, savedTotal);
    };
    const onError = () => {
      if (!isCurrent()) return;
      this.lastError.update((n) => n + 1);
      done(beforeTotal, false);
    };

    // Foil-only card lowered below its foil count: update/delete the foil entry directly.
    if (nonFoilId === 0 && foilId > 0 && desiredTotal < foilQty) {
      if (desiredTotal === 0) {
        const sub = this.http.delete<void>(`${base}/api/collection/${foilId}`).subscribe({
          next: () => {
            if (!isCurrent()) return;
            this.foilEntryIds.delete(reference);
            this.serverFoilQty.delete(reference);
            this.writeFoil(reference, 0);
            done(0, true);
          },
          error: onError,
        });
        if (!finished) this.inFlightSubs.set(reference, sub);
        return;
      }
      const sub = this.http
        .patch<RawCollectionEntry>(`${base}/api/collection/${foilId}`, { quantity: desiredTotal }, { headers: MERGE_PATCH_HEADERS })
        .subscribe({
          next: () => {
            if (!isCurrent()) return;
            this.serverFoilQty.set(reference, desiredTotal);
            this.writeFoil(reference, desiredTotal);
            done(desiredTotal, true);
          },
          error: onError,
        });
      if (!finished) this.inFlightSubs.set(reference, sub);
      return;
    }

    if (nonFoilId > 0 && targetNonFoil === 0) {
      const sub = this.http.delete<void>(`${base}/api/collection/${nonFoilId}`).subscribe({
        next: () => {
          if (!isCurrent()) return;
          this.entryIds.delete(reference);
          done(foilQty, true);
        },
        error: onError,
      });
      if (!finished) this.inFlightSubs.set(reference, sub);
      return;
    }

    if (nonFoilId > 0) {
      const sub = this.http
        .patch<RawCollectionEntry>(`${base}/api/collection/${nonFoilId}`, { quantity: targetNonFoil }, { headers: MERGE_PATCH_HEADERS })
        .subscribe({
          next: () => done(Math.min(COLLECTION_MAX, targetNonFoil + foilQty), true),
          error: onError,
        });
      if (!finished) this.inFlightSubs.set(reference, sub);
      return;
    }

    if (targetNonFoil === 0) {
      done(foilQty, false);
      return;
    }

    const sub = this.http
      .post<RawCollectionEntry>(`${base}/api/collection`, { cardReference: reference, quantity: targetNonFoil, isFoil: false })
      .subscribe({
        next: (res) => {
          if (!isCurrent()) return;
          const newId = Number(res?.id ?? 0);
          if (Number.isSafeInteger(newId) && newId > 0) this.entryIds.set(reference, newId);
          done(Math.min(COLLECTION_MAX, targetNonFoil + foilQty), true);
        },
        error: onError,
      });
    if (!finished) this.inFlightSubs.set(reference, sub);
  }

  private write(reference: string, qty: number): void {
    this.quantities.update((map) => {
      const next = new Map(map);
      if (qty > 0) next.set(reference, qty);
      else next.delete(reference);
      return next;
    });
  }

  private writeFoil(reference: string, qty: number): void {
    this.foilQuantities.update((map) => {
      const next = new Map(map);
      if (qty > 0) next.set(reference, qty);
      else next.delete(reference);
      return next;
    });
  }

  private writeTotal(reference: string, total: number): void {
    const foil = this.serverFoilQty.get(reference) ?? 0;
    if (total >= foil) {
      this.writeFoil(reference, foil);
      this.write(reference, total - foil);
    } else {
      this.write(reference, 0);
      this.writeFoil(reference, total);
    }
  }

  private syncEntries(entries: readonly RawCollectionEntry[]): void {
    const qtyMap = new Map<string, number>();
    const foilMap = new Map<string, number>();
    this.entryIds.clear();
    this.foilEntryIds.clear();
    this.serverFoilQty.clear();
    for (const entry of entries) {
      const ref = typeof entry?.cardReference === 'string' ? entry.cardReference : '';
      const qty = Number(entry?.quantity ?? 0);
      const id = Number(entry?.id ?? 0);
      if (!ref || !Number.isFinite(qty) || qty <= 0) continue;
      if (entry?.isFoil) {
        const nextFoil = (foilMap.get(ref) ?? 0) + qty;
        foilMap.set(ref, nextFoil);
        this.serverFoilQty.set(ref, nextFoil);
        if (Number.isSafeInteger(id) && id > 0 && !this.foilEntryIds.has(ref)) {
          this.foilEntryIds.set(ref, id);
        }
      } else {
        qtyMap.set(ref, (qtyMap.get(ref) ?? 0) + qty);
        if (Number.isSafeInteger(id) && id > 0 && !this.entryIds.has(ref)) {
          this.entryIds.set(ref, id);
        }
      }
    }
    this.quantities.set(qtyMap);
    this.foilQuantities.set(foilMap);
  }

  private async withRetry<T>(op: () => Promise<T>, maxAttempts = 3, gen?: number): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (gen !== undefined && gen !== this.sessionGen) throw new Error('Session changed');
      try {
        return await op();
      } catch (err) {
        lastError = err;
        if (
          err instanceof HttpErrorResponse &&
          err.status >= 400 &&
          err.status < 500 &&
          err.status !== 408 &&
          err.status !== 429
        ) {
          throw err;
        }
        if (attempt < maxAttempts - 1) {
          await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
        }
      }
    }
    throw lastError;
  }

  private runBulkLocked<T>(op: (gen: number) => Promise<T>): Promise<T> {
    const gen = this.sessionGen;
    const run = async (): Promise<T> => {
      if (gen !== this.sessionGen) throw new Error('Session changed');
      this.bulkBusy = true;
      this.bulkGen++;
      for (const sub of this.inFlightSubs.values()) sub.unsubscribe();
      this.inFlightSubs.clear();
      this.inFlight.clear();
      this.queued.clear();
      try {
        return await op(gen);
      } finally {
        this.bulkBusy = false;
      }
    };
    const next = this.bulkQueue.then(run, run);
    this.bulkQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private async deleteIdBatches(base: string, ids: readonly number[], gen: number): Promise<void> {
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      await this.withRetry(
        () => firstValueFrom(this.http.delete<void>(`${base}/api/collection/batch`, { body: { ids: chunk } })),
        3,
        gen,
      );
    }
  }

  private async postCardBatches(base: string, cards: readonly BulkCollectionCard[], gen: number): Promise<void> {
    for (let i = 0; i < cards.length; i += 100) {
      if (gen !== this.sessionGen) throw new Error('Session changed');
      const chunk = cards.slice(i, i + 100);
      await firstValueFrom(this.http.post<void>(`${base}/api/collection/batch`, { cards: chunk }));
    }
  }

  private async resyncBestEffort(base: string, gen: number): Promise<void> {
    if (gen !== this.sessionGen) return;
    try {
      const refreshed = extractCollectionEntries(await firstValueFrom(this.http.get<unknown>(`${base}/api/collection`)));
      if (gen === this.sessionGen) {
        this.syncEntries(refreshed);
        this.on.set(true);
        this.confirmedRevision.update((n) => n + 1);
      }
    } catch {
      // Preserve the original write failure when recovery sync also fails.
    }
  }

  private replaceCollection(
    cards: readonly BulkCollectionCard[],
    options: { preserveFoil?: boolean } = {},
  ): Promise<CollectionSummary & { ok: boolean }> {
    return this.runBulkLocked(async (gen) => {
      if (!this.configured()) throw new Error('Collection disabled');
      const base = this.bootstrap.collectionApiUrl();
      const existing = extractCollectionEntries(await firstValueFrom(this.http.get<unknown>(`${base}/api/collection`)));
      if (gen !== this.sessionGen) throw new Error('Session changed');

      const { toAdd, toPatch, deleteIds } = diffCollectionEntries(existing, cards, Boolean(options.preserveFoil));

      let mutated = false;
      try {
        if (toAdd.length > 0) {
          mutated = true;
          await this.postCardBatches(base, toAdd, gen);
        }
        for (const item of toPatch) {
          mutated = true;
          await this.withRetry(
            () =>
              firstValueFrom(
                this.http.patch<RawCollectionEntry>(
                  `${base}/api/collection/${item.id}`,
                  { quantity: item.quantity },
                  { headers: MERGE_PATCH_HEADERS },
                ),
              ),
            3,
            gen,
          );
        }
        if (deleteIds.length > 0) {
          mutated = true;
          await this.deleteIdBatches(base, deleteIds, gen);
        }
      } catch (err) {
        if (mutated) await this.resyncBestEffort(base, gen);
        throw err;
      }

      if (gen !== this.sessionGen) throw new Error('Session changed');
      const refreshed = mutated
        ? extractCollectionEntries(await firstValueFrom(this.http.get<unknown>(`${base}/api/collection`)))
        : existing;
      if (gen !== this.sessionGen) throw new Error('Session changed');
      this.syncEntries(refreshed);
      this.on.set(true);
      this.confirmedRevision.update((n) => n + 1);
      return { ok: true, ...summarizeCollectionEntries(refreshed, true) };
    });
  }

  /** Fetches the physical collection summary and editable text directly from the collection service relay. */
  async getSummary(): Promise<CollectionSummary> {
    if (!this.configured()) return emptyCollectionSummary(false);
    const gen = this.sessionGen;
    const startBulkGen = this.bulkGen;
    const base = this.bootstrap.collectionApiUrl();
    const entries = await firstValueFrom(this.fetchCollectionShared$(base, gen));
    if (gen === this.sessionGen && startBulkGen === this.bulkGen && !this.bulkBusy && this.inFlight.size === 0) {
      this.syncEntries(entries);
      this.on.set(true);
      this.loadError.set(false);
    }
    return summarizeCollectionEntries(entries, true);
  }

  /** Saves the edited physical collection text without modifying or deleting `isFoil: true` entries. */
  saveText(collection: string): Promise<CollectionSummary & { ok: boolean }> {
    const parsed = parseCollectionText(collection);
    const cards = [...parsed.entries()].map(([cardReference, quantity]) => ({ cardReference, quantity, isFoil: false }));
    return this.replaceCollection(cards, { preserveFoil: true });
  }

  /** Clears the physical collection. */
  clearAll(): Promise<CollectionSummary & { ok: boolean }> {
    return this.runBulkLocked(async (gen) => {
      if (!this.configured()) throw new Error('Collection disabled');
      const base = this.bootstrap.collectionApiUrl();
      const existing = extractCollectionEntries(await firstValueFrom(this.http.get<unknown>(`${base}/api/collection`)));
      if (gen !== this.sessionGen) throw new Error('Session changed');
      const ids = existing.map((e) => Number(e.id ?? 0)).filter((id) => id > 0);
      if (ids.length > 0) {
        try {
          await this.deleteIdBatches(base, ids, gen);
        } catch (err) {
          await this.resyncBestEffort(base, gen);
          throw err;
        }
      }
      if (gen !== this.sessionGen) throw new Error('Session changed');
      this.syncEntries([]);
      this.confirmedRevision.update((n) => n + 1);
      return { ok: true, ...emptyCollectionSummary(true) };
    });
  }

  /** Replaces the physical collection in batched 100-card chunks. */
  importEntries(entries: readonly CollectionImportEntry[]): Promise<CollectionSummary & { ok: boolean }> {
    const cards = entries.map((e) => ({
      cardReference: e.cardReference,
      quantity: Number.isFinite(e.quantity) ? Math.max(1, Math.min(COLLECTION_MAX, Math.round(e.quantity))) : 0,
      isFoil: !!e.isFoil,
    }));
    return this.replaceCollection(cards, { preserveFoil: !cards.some((c) => c.isFoil) });
  }

  /** Playset progress buckets (`GET /api/collection/playset` via collection service relay). */
  async getPlaysetSummary(rarity: string | readonly string[] = ''): Promise<PlaysetSummaryBucket[]> {
    const base = this.bootstrap.collectionApiUrl();
    if (!base) return [];
    let hp = new HttpParams().set('locale', cardLocale());
    const rarities = Array.isArray(rarity) ? rarity : rarity ? [rarity] : [];
    for (const r of rarities) {
      if (r) hp = hp.append('rarity[]', r);
    }
    const raw = await firstValueFrom(this.http.get<unknown>(`${base}/api/collection/playset`, { params: hp }));
    return normalizeBuckets(raw);
  }

  /** Paginated playset cards (`GET /api/collection/playset/cards` via collection service relay). */
  async getPlaysetCards(query: PlaysetCardsQuery): Promise<PlaysetCardsPage> {
    const base = this.bootstrap.collectionApiUrl();
    if (!base) return { cards: [], totalItems: 0, summary: null };
    const page = Math.max(1, query.page);
    const perPage = Math.min(100, Math.max(1, query.itemsPerPage ?? 30));
    let hp = new HttpParams()
      .set('locale', cardLocale())
      .set('page', String(page))
      .set('itemsPerPage', String(perPage));
    for (const s of query.cardSets ?? []) {
      if (s) hp = hp.append('cardSet[]', s);
    }
    for (const f of query.factions ?? []) {
      if (f) hp = hp.append('faction[]', f);
    }
    const rarities = query.rarities?.length ? query.rarities : query.rarity ? [query.rarity] : [];
    for (const r of rarities) {
      if (r) hp = hp.append('rarity[]', r);
    }
    const copies = Array.isArray(query.copies) ? query.copies : query.copies ? [query.copies] : [];
    for (const c of copies) {
      if (c) hp = hp.append('copies[]', c);
    }
    const q = query.name?.trim();
    if (q) hp = hp.set('name', q);
    const res = await firstValueFrom(
      this.http.get<RawPlaysetCardsResponse>(`${base}/api/collection/playset/cards`, { params: hp }),
    );
    const rawItems = res.items ?? res.member ?? res.cards ?? [];
    const cards = rawItems.map(normalizePlaysetCard).filter((c) => !!c.reference);
    return {
      cards,
      totalItems: res.totalItems ?? res.iter?.total ?? cards.length,
      summary: normalizePlaysetSummary(res.summary),
    };
  }
}
