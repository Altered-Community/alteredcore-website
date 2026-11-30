import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Service, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthSession } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import type { CollectionImportEntry } from './collection-csv';
import { cardLocale } from '../../../core/i18n/locale.service';

/** Most copies of a card in the collection (the site's `set_qty` caps at 99). */
export const COLLECTION_MAX = 99;

export interface CollectionSummary {
  enabled: boolean;
  lineCount: number;
  totalQty: number;
  byRarity: { C: number; R: number; E: number; U: number };
  updatedAt: string | null;
  text: string;
}

export interface PlaysetSummaryBucket {
  faction: string;
  cardSet: string;
  total: number;
  owned1: number;
  owned2: number;
  owned3: number;
  playsetComplete: number;
  zero?: number;
  one?: number;
  two?: number;
}

export interface PlaysetCard {
  reference: string;
  name?: string | Record<string, string>;
  faction?: string | { code?: string };
  cardSet?: string | { reference?: string };
  rarity?: string | { reference?: string };
  quantity?: number;
}

export interface PlaysetCardsPage {
  cards: PlaysetCard[];
  totalItems: number;
}

interface RawPlaysetBucket {
  faction: string;
  cardSet: string;
  total: number;
  owned1?: number;
  owned2?: number;
  owned3?: number;
  playsetComplete?: number;
  zero?: number;
  one?: number;
  two?: number;
  threePlus?: number;
}

interface RawPlaysetCardsResponse {
  member?: PlaysetCard[];
  cards?: PlaysetCard[];
  totalItems?: number;
  iter?: { total?: number };
}

function normalizeBuckets(raw: unknown): PlaysetSummaryBucket[] {
  let rows: RawPlaysetBucket[] = [];
  if (Array.isArray(raw)) {
    rows = raw as RawPlaysetBucket[];
  } else if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    for (const k of ['buckets', 'groups', 'member', 'sets']) {
      if (Array.isArray(obj[k])) {
        rows = obj[k] as RawPlaysetBucket[];
        break;
      }
    }
  }
  return rows.map((b) => ({
    faction: b.faction,
    cardSet: b.cardSet,
    total: b.total,
    owned1: b.owned1 ?? b.one ?? 0,
    owned2: b.owned2 ?? b.two ?? 0,
    owned3: b.owned3 ?? b.threePlus ?? 0,
    playsetComplete: b.playsetComplete ?? b.threePlus ?? 0,
    zero: b.zero,
    one: b.one,
    two: b.two,
  }));
}

/**
 * The user's physical collection, the site's (feature cards: `collection-qty`, the collection API behind it):
 * the copies of each card, changed from the card browser as on the site's former card search. Signed in, with the site's
 * collection turned on (`COLLECTION_MODE`) only.
 */
@Service()
export class CollectionService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthSession);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly features = inject(FeatureAccess);
  private readonly quantities = signal<ReadonlyMap<string, number>>(new Map());
  private readonly on = signal(false);
  /** Cards whose request runs. */
  private readonly inFlight = new Set<string>();
  /** Last quantity asked per card while its request runs: sent once it ends. */
  private readonly queued = new Map<string, number>();
  /** Copies can be read and changed. */
  readonly enabled = computed(() => this.on() && this.auth.isLoggedIn() && this.features.isActive('cards'));

  constructor() {
    effect(() => {
      const active = this.auth.isLoggedIn() && this.features.isActive('cards');
      const user = active ? this.auth.username() : null;
      untracked(() => {
        this.on.set(false);
        this.quantities.set(new Map());
        if (!user) return;
        this.http.get<{ enabled?: boolean; quantities?: Record<string, number> }>(this.url()).subscribe({
          next: (res) => {
            this.quantities.set(new Map(Object.entries(res?.quantities ?? {})));
            this.on.set(!!res?.enabled);
          },
          error: () => undefined,
        });
      });
    });
  }

  quantity(reference: string): number {
    return this.quantities().get(reference) ?? 0;
  }

  /** Shown at once; back to the site's quantity if the change fails. Changes made while one runs: the last one is sent next. */
  set(reference: string, quantity: number): void {
    if (!this.enabled()) return;
    const qty = Math.max(0, Math.min(COLLECTION_MAX, Math.round(quantity)));
    const before = this.quantity(reference);
    this.write(reference, qty);
    if (this.inFlight.has(reference)) this.queued.set(reference, qty);
    else this.send(this.url(), reference, qty, before);
  }

  private send(url: string, reference: string, qty: number, before: number): void {
    this.inFlight.add(reference);
    const body = new URLSearchParams({ ref: reference, qty: String(qty) }).toString();
    const done = (saved: number) => {
      this.inFlight.delete(reference);
      const next = this.queued.get(reference);
      this.queued.delete(reference);
      if (next !== undefined && next !== saved) this.send(url, reference, next, saved);
      else this.write(reference, saved);
    };
    this.http
      .post<{ ok?: boolean; qty?: number }>(url, body, { headers: new HttpHeaders({ 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }) })
      .subscribe({ next: (res) => done(res?.ok ? (res.qty ?? qty) : before), error: () => done(before) });
  }

  private write(reference: string, qty: number): void {
    this.quantities.update((map) => {
      const next = new Map(map);
      if (qty > 0) next.set(reference, qty);
      else next.delete(reference);
      return next;
    });
  }

  /** Fetches the physical collection summary and editable text (`/api/cards/collection-import`). */
  getSummary(): Promise<CollectionSummary> {
    return firstValueFrom(this.http.get<CollectionSummary>(this.importUrl()));
  }

  /** Saves the edited physical collection text. */
  saveText(collection: string): Promise<CollectionSummary & { ok: boolean }> {
    return firstValueFrom(this.http.post<CollectionSummary & { ok: boolean }>(this.importUrl(), { action: 'save', collection }));
  }

  /** Clears the physical collection. */
  clearAll(): Promise<CollectionSummary & { ok: boolean }> {
    return firstValueFrom(this.http.post<CollectionSummary & { ok: boolean }>(this.importUrl(), { action: 'clear' }));
  }

  /** Replaces the physical collection in batched 100-card chunks (`import_prepare` → `import_batch` → `import_finish`). */
  async importEntries(entries: readonly CollectionImportEntry[]): Promise<CollectionSummary & { ok: boolean }> {
    const url = this.importUrl();
    await firstValueFrom(this.http.post(url, { action: 'import_prepare' }));
    for (let i = 0; i < entries.length; i += 100) {
      await firstValueFrom(this.http.post(url, { action: 'import_batch', cards: entries.slice(i, i + 100) }));
    }
    return firstValueFrom(this.http.post<CollectionSummary & { ok: boolean }>(url, { action: 'import_finish' }));
  }

  /** Playset progress buckets (`/api/cards/playset`). */
  async getPlaysetSummary(rarity = ''): Promise<PlaysetSummaryBucket[]> {
    let hp = new HttpParams().set('locale', cardLocale());
    if (rarity) hp = hp.set('rarity', rarity);
    const raw = await firstValueFrom(this.http.get<unknown>(this.bootstrap.siteUrl('/api/cards/playset'), { params: hp }));
    return normalizeBuckets(raw);
  }

  /** Paginated playset cards (`/api/cards/playset-cards`). */
  async getPlaysetCards(query: { page: number; itemsPerPage?: number; rarity?: string; copies?: string; name?: string }): Promise<PlaysetCardsPage> {
    let hp = new HttpParams()
      .set('locale', cardLocale())
      .set('page', String(query.page))
      .set('itemsPerPage', String(query.itemsPerPage ?? 30));
    if (query.rarity) hp = hp.set('rarity', query.rarity);
    if (query.copies) hp = hp.set('copies', query.copies);
    const q = query.name?.trim();
    if (q) hp = hp.set('name', q);
    const res = await firstValueFrom(
      this.http.get<RawPlaysetCardsResponse>(this.bootstrap.siteUrl('/api/cards/playset-cards'), { params: hp }),
    );
    const cards = res.member ?? res.cards ?? [];
    return { cards, totalItems: res.totalItems ?? res.iter?.total ?? cards.length };
  }

  private url(): string {
    return this.bootstrap.siteUrl('/api/cards/collection-qty');
  }

  private importUrl(): string {
    return this.bootstrap.siteUrl('/api/cards/collection-import');
  }
}
