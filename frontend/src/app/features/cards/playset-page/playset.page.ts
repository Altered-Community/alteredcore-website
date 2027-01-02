import { DecimalPipe } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { factionSrc, gemSrc, setIconClass } from '../../../core/assets';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { cardLocale } from '../../../core/i18n/locale-state';
import { parseSearchFilter } from '../../../core/text-search';
import { AcButton, AcStepper } from '../../../ui/buttons';
import { AcFeatureLink } from '../../../ui/feature-link/feature-link';
import { AcTextValue } from '../../../ui/fields';
import { AcIcon } from '../../../ui/icon';
import { FACTIONS, factionName } from '../../../ui/metier';
import { cardBackUrl, cardImageUrl, factionOfReference, isOutOfFactionReference, rarityOfReference, setOfReference } from '../../shared/domain/card-art';
import { CARD_SETS, NON_UNIQUE_RARITIES, RARITY_OPTIONS, defaultSetsFor, setName } from '../../shared/domain/card-filters';
import {
  CollectionService,
  type PlaysetCard,
  type PlaysetCardVersion,
  type PlaysetCardsSummary,
  type PlaysetSummaryBucket,
} from '../../shared/domain/collection.service';
import { localizedText, rarityFromReference } from '../../shared/domain/models';

export type PlaysetCopiesBucket = '0' | '1-2' | '3' | '4plus';

export interface PlaysetStats {
  total: number;
  n0: number;
  n1: number;
  n2: number;
  n3: number;
  owned: number;
  needed: number;
  pct: number;
  cardsToComplete: number;
  copiesToAcquire: number;
}

/** Copies-based playset stats capped at 3 per reference: owned = n1 + 2·n2 + 3·n3, needed = 3·total. */
export function computePlaysetStats(rows: readonly PlaysetSummaryBucket[]): PlaysetStats {
  let n0 = 0;
  let n1 = 0;
  let n2 = 0;
  let n3 = 0;
  let total = 0;
  for (const r of rows) {
    const r1 = r.owned1 ?? r.one ?? 0;
    const r2 = r.owned2 ?? r.two ?? 0;
    const r3 = r.owned3 ?? r.playsetComplete ?? 0;
    const rTotal = r.total ?? (r.zero ?? 0) + r1 + r2 + r3;
    const r0 = r.zero !== undefined ? r.zero : Math.max(0, rTotal - r1 - r2 - r3);
    n0 += r0;
    n1 += r1;
    n2 += r2;
    n3 += r3;
    total += rTotal;
  }
  const owned = n1 + 2 * n2 + 3 * n3;
  const needed = 3 * total;
  const pct = needed > 0 ? Math.min(100, Math.round((owned / needed) * 100)) : 0;
  return {
    total,
    n0,
    n1,
    n2,
    n3,
    owned,
    needed,
    pct,
    cardsToComplete: Math.max(0, total - n3),
    copiesToAcquire: Math.max(0, needed - owned),
  };
}

interface HeatmapColumn {
  code: string;
  name: string;
  icon: string | null;
  total: PlaysetStats;
}

interface HeatmapCell {
  setCode: string;
  setName: string;
  stats: PlaysetStats;
}

interface HeatmapRow {
  code: string;
  name: string;
  icon: string | null;
  total: PlaysetStats;
  cells: HeatmapCell[];
}

interface HeatmapModel {
  cols: HeatmapColumn[];
  rows: HeatmapRow[];
  grand: PlaysetStats;
}

const CANONICAL_BOOSTER_RE = /^ALT_([^_]+)_B_(.+)$/;
const FOLDED_PRODUCTS = ['B', 'A', 'P'] as const;

function extraPlaysetVariants(canonicalRef: string): string[] {
  const match = CANONICAL_BOOSTER_RE.exec(canonicalRef);
  if (!match) return [];
  const [, setCode, rest] = match;
  const sets = setCode === 'CORE' ? ['CORE', 'COREKS'] : [setCode];
  const variants: string[] = [];
  for (const s of sets) {
    for (const p of FOLDED_PRODUCTS) {
      const ref = `ALT_${s}_${p}_${rest}`;
      if (ref !== canonicalRef) variants.push(ref);
    }
  }
  return variants;
}

function copiesBucketOf(qty: number): PlaysetCopiesBucket {
  if (qty <= 0) return '0';
  if (qty <= 2) return '1-2';
  if (qty === 3) return '3';
  return '4plus';
}

@Component({
  selector: 'app-playset-page',
  imports: [DecimalPipe, RouterLink, AcButton, AcFeatureLink, AcIcon, AcStepper, AcTextValue],
  templateUrl: './playset.page.html',
  styleUrl: './playset.page.scss',
})
export class PlaysetPage {
  protected readonly auth = inject(AuthService);
  private readonly bootstrap = inject(SiteBootstrapService);
  protected readonly features = inject(FeatureAccess);
  protected readonly coll = inject(CollectionService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly isLoggedIn = this.auth.isLoggedIn;
  protected readonly collectionEnabled = computed(() => this.bootstrap.flags().collectionMode);

  protected readonly playsetSets = defaultSetsFor('all').map((s) => ({
    ...s,
    icon: setIconClass(s.reference),
  }));
  protected readonly playsetFactions = FACTIONS;
  protected readonly playsetRarities = RARITY_OPTIONS;
  protected readonly copyBuckets: readonly { value: PlaysetCopiesBucket; label: string }[] = [
    { value: '0', label: '0' },
    { value: '1-2', label: '1–2' },
    { value: '3', label: '3' },
    { value: '4plus', label: '4+' },
  ];

  // Dashboard rarity scope (multi-select, defaults to C + R + E)
  protected readonly dashboardRarities = signal<string[]>([...NON_UNIQUE_RARITIES]);

  // Exploration multi-select filters (empty array = all / unfiltered)
  protected readonly selectedSets = signal<string[]>([]);
  protected readonly selectedFactions = signal<string[]>([]);
  protected readonly selectedRarities = signal<string[]>([]);
  protected readonly selectedCopies = signal<PlaysetCopiesBucket[]>([]);
  protected readonly nameQuery = signal('');
  protected readonly page = signal(1);

  protected readonly summaryLoading = signal(false);
  protected readonly summaryRows = signal<PlaysetSummaryBucket[]>([]);
  protected readonly cardsLoading = signal(false);
  protected readonly cards = signal<PlaysetCard[]>([]);
  protected readonly cardsSummary = signal<PlaysetCardsSummary | null>(null);
  protected readonly totalCards = signal(0);
  protected readonly error = signal(false);
  protected readonly cardsError = signal(false);

  /**
   * Extra folded copies from `v.owned` not accounted for by canonical booster or known `COREKS`/`A`/`P`
   * entries in `CollectionService` at the moment the current cards batch synced with `coll`.
   */
  private readonly baselineExtraByRef = signal<ReadonlyMap<string, number>>(new Map());
  /** Tracks pre-edit booster quantities and baseline extras for refs with local edits not yet reflected by `/playset/cards`. */
  private readonly unconfirmedEdits = new Map<string, { extra: number; preQty: number }>();
  private baselineBatchId = 0;
  private syncedBaselineBatchId = -1;

  private readonly hoveredRefByCard = signal<Record<string, string>>({});
  private readonly failedUrls = signal<ReadonlySet<string>>(new Set());

  // Last CollectionService confirmed revision synced into summaryRows.
  private lastConfirmedRevision = untracked(() => this.coll.confirmedRevision());
  private summaryToken = 0;
  private cardsToken = 0;
  private wasReady = false;
  /** Cached unfiltered playset pool for accent-insensitive client-side name search (scoped to non-name filters + rev). */
  private playsetPoolCache: { key: string; cards: PlaysetCard[] } | null = null;

  /** Reflects optimistic/confirmed stepper changes on the active page without extra HTTP refreshes. */
  protected readonly displayedCardsSummary = computed<PlaysetCardsSummary | null>(() => {
    const base = this.cardsSummary();
    if (!base || !this.coll.enabled()) return base;
    let totalOwned = base.totalOwned;
    const ownedBuckets = { ...base.ownedBuckets };
    let changed = false;
    for (const c of this.cards()) {
      for (const v of c.versions) {
        const live = this.qtyForVersion(v);
        if (live === v.owned) continue;
        changed = true;
        totalOwned += live - v.owned;
        const prevB = copiesBucketOf(v.owned);
        const nextB = copiesBucketOf(live);
        if (prevB !== nextB) {
          ownedBuckets[prevB] = Math.max(0, (ownedBuckets[prevB] ?? 0) - 1);
          ownedBuckets[nextB] = (ownedBuckets[nextB] ?? 0) + 1;
        }
      }
    }
    return changed ? { ...base, totalOwned: Math.max(0, totalOwned), ownedBuckets } : base;
  });

  protected readonly totalPages = computed(() => Math.max(1, Math.ceil(this.totalCards() / 30)));
  protected readonly hasActiveFilters = computed(
    () =>
      this.selectedSets().length > 0 ||
      this.selectedFactions().length > 0 ||
      this.selectedRarities().length > 0 ||
      this.selectedCopies().length > 0 ||
      this.nameQuery().trim().length > 0,
  );

  protected readonly stats = computed(() => computePlaysetStats(this.summaryRows()));

  protected readonly heatmap = computed<HeatmapModel>(() => {
    const rows = this.summaryRows();
    const byFactionSet = new Map<string, PlaysetSummaryBucket[]>();
    const presentSets = new Set<string>();
    const presentFactions = new Set<string>();

    for (const r of rows) {
      presentSets.add(r.cardSet);
      presentFactions.add(r.faction);
      const key = `${r.faction}|${r.cardSet}`;
      const list = byFactionSet.get(key);
      if (list) list.push(r);
      else byFactionSet.set(key, [r]);
    }

    const colDefs: { code: string; name: string; icon: string | null }[] = [];
    const seenCols = new Set<string>();
    for (const s of CARD_SETS) {
      if (presentSets.has(s.reference)) {
        colDefs.push({ code: s.reference, name: s.name, icon: setIconClass(s.reference) });
        seenCols.add(s.reference);
      }
    }
    for (const code of presentSets) {
      if (!seenCols.has(code)) {
        colDefs.push({ code, name: code, icon: setIconClass(code) });
      }
    }

    const facDefs: { code: string; name: string; icon: string | null }[] = [];
    const seenFacs = new Set<string>();
    for (const f of FACTIONS) {
      if (presentFactions.has(f.code)) {
        facDefs.push({ code: f.code, name: f.name, icon: f.icon });
        seenFacs.add(f.code);
      }
    }
    for (const code of presentFactions) {
      if (!seenFacs.has(code)) {
        facDefs.push({ code, name: factionName(code) || code, icon: factionSrc(code) });
      }
    }

    const cols: HeatmapColumn[] = colDefs.map((c) => ({
      ...c,
      total: computePlaysetStats(rows.filter((r) => r.cardSet === c.code)),
    }));

    const heatRows: HeatmapRow[] = facDefs.map((f) => ({
      ...f,
      total: computePlaysetStats(rows.filter((r) => r.faction === f.code)),
      cells: colDefs.map((c) => ({
        setCode: c.code,
        setName: c.name,
        stats: computePlaysetStats(byFactionSet.get(`${f.code}|${c.code}`) ?? []),
      })),
    }));

    return { cols, rows: heatRows, grand: computePlaysetStats(rows) };
  });

  protected readonly searchPh = $localize`:@@playset.searchPh:Filtrer par nom…`;
  protected readonly kpiGlobalLabel = $localize`:@@playset.kpiGlobal:Complétude globale`;
  protected readonly copiesWord = $localize`:@@playset.copies:exemplaires`;
  protected readonly allSetsLabel = $localize`:@@playset.allSets:Tous les sets`;
  protected readonly allFactionsLabel = $localize`:@@playset.allFactions:Toutes les factions`;
  protected readonly completeLabel = $localize`:@@playset.complete:Complètes`;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.summaryToken++;
      this.cardsToken++;
    });

    effect(() => {
      const ready = this.collectionEnabled() && this.isLoggedIn();
      if (ready === this.wasReady) return;
      this.wasReady = ready;
      untracked(() => {
        if (ready) {
          this.lastConfirmedRevision = this.coll.confirmedRevision();
          void this.loadSummary();
          void this.loadCards();
        } else {
          this.summaryToken++;
          this.cardsToken++;
          this.summaryLoading.set(false);
          this.cardsLoading.set(false);
          this.summaryRows.set([]);
          this.cards.set([]);
          this.totalCards.set(0);
          this.cardsSummary.set(null);
          this.error.set(false);
          this.cardsError.set(false);
          this.baselineExtraByRef.set(new Map());
          this.unconfirmedEdits.clear();
          this.playsetPoolCache = null;
          this.syncedBaselineBatchId = -1;
        }
      });
    });

    effect(() => {
      const enabled = this.coll.enabled();
      const batch = this.cards();
      if (!enabled) {
        untracked(() => {
          this.syncedBaselineBatchId = -1;
          this.baselineExtraByRef.set(new Map());
        });
        return;
      }
      if (this.syncedBaselineBatchId === this.baselineBatchId) return;
      this.syncedBaselineBatchId = this.baselineBatchId;
      untracked(() => {
        const extra = new Map<string, number>();
        for (const c of batch) {
          for (const v of c.versions) {
            const otherQty = this.collOtherQty(v.reference);
            const liveFolded = this.coll.quantity(v.reference) + otherQty;
            const pending = this.unconfirmedEdits.get(v.reference);
            if (pending) {
              if (v.owned <= liveFolded + pending.extra) {
                const diff = v.owned - liveFolded;
                if (diff > 0) extra.set(v.reference, diff);
                this.unconfirmedEdits.delete(v.reference);
              } else {
                const effectiveFolded = Math.max(liveFolded, pending.preQty + otherQty);
                const diff = Math.max(pending.extra, v.owned - effectiveFolded);
                if (diff > 0) extra.set(v.reference, diff);
              }
            } else if (v.owned > liveFolded) {
              extra.set(v.reference, v.owned - liveFolded);
            }
          }
        }
        this.baselineExtraByRef.set(extra);
      });
    });

    effect(() => {
      const rev = this.coll.confirmedRevision();
      if (rev === this.lastConfirmedRevision) return;
      this.lastConfirmedRevision = rev;
      if (!this.collectionEnabled() || !this.isLoggedIn()) return;
      untracked(() => {
        void this.loadSummary(true);
      });
    });
  }

  protected async loadSummary(silent = false): Promise<void> {
    const token = ++this.summaryToken;
    const rarities = this.dashboardRarities();
    if (!rarities.length) {
      this.summaryRows.set([]);
      this.summaryLoading.set(false);
      this.error.set(false);
      return;
    }
    if (!silent) {
      this.summaryLoading.set(true);
      this.error.set(false);
    }
    try {
      const rows = await this.coll.getPlaysetSummary(rarities);
      if (token !== this.summaryToken) return;
      this.summaryRows.set(rows);
      this.error.set(false);
    } catch {
      if (token !== this.summaryToken) return;
      if (!silent) this.error.set(true);
    } finally {
      if (token === this.summaryToken) this.summaryLoading.set(false);
    }
  }

  protected async loadCards(): Promise<void> {
    const token = ++this.cardsToken;
    this.cardsLoading.set(true);
    this.cardsError.set(false);
    try {
      const nameFilter = parseSearchFilter(this.nameQuery());
      const res = nameFilter.isEmpty
        ? await this.coll.getPlaysetCards({
            page: this.page(),
            cardSets: this.selectedSets(),
            factions: this.selectedFactions(),
            rarities: this.selectedRarities(),
            copies: this.selectedCopies(),
          })
        : await this.searchPlaysetCardsAccentInsensitive(nameFilter);
      if (token !== this.cardsToken) return;
      this.baselineBatchId++;
      this.syncedBaselineBatchId = -1;
      this.hoveredRefByCard.set({});
      this.cards.set(res.cards);
      this.totalCards.set(res.totalItems);
      this.cardsSummary.set(res.summary);
    } catch {
      if (token !== this.cardsToken) return;
      this.cards.set([]);
      this.totalCards.set(0);
      this.cardsSummary.set(null);
      this.cardsError.set(true);
    } finally {
      if (token === this.cardsToken) this.cardsLoading.set(false);
    }
  }

  /**
   * CollectionApi's `name` query uses ASCII-only `stripos` (so `affame` misses `L'Affamé`).
   * Load the non-name-filtered pool once per filter scope and fold diacritics/ligatures via `parseSearchFilter`.
   */
  private async searchPlaysetCardsAccentInsensitive(
    filter: ReturnType<typeof parseSearchFilter>,
  ): Promise<{ cards: PlaysetCard[]; totalItems: number; summary: PlaysetCardsSummary }> {
    const cardSets = this.selectedSets();
    const factions = this.selectedFactions();
    const rarities = this.selectedRarities();
    const copies = this.selectedCopies();
    const cacheKey = JSON.stringify([cardLocale(), cardSets, factions, rarities, copies, this.coll.confirmedRevision()]);

    let pool: PlaysetCard[];
    if (this.playsetPoolCache?.key === cacheKey) {
      pool = this.playsetPoolCache.cards;
    } else {
      const batchSize = 100;
      const first = await this.coll.getPlaysetCards({
        page: 1,
        itemsPerPage: batchSize,
        cardSets,
        factions,
        rarities,
        copies,
      });
      const extraPages = Math.ceil(first.totalItems / batchSize);
      const rest =
        extraPages > 1
          ? await Promise.all(
              Array.from({ length: extraPages - 1 }, (_, i) =>
                this.coll.getPlaysetCards({
                  page: i + 2,
                  itemsPerPage: batchSize,
                  cardSets,
                  factions,
                  rarities,
                  copies,
                }),
              ),
            )
          : [];
      pool = [...first.cards, ...rest.flatMap((r) => r.cards)];
      this.playsetPoolCache = { key: cacheKey, cards: pool };
    }

    const matched = pool.filter((c) => filter.matches(this.cardName(c)));
    const ownedBuckets: Record<PlaysetCopiesBucket, number> = { '0': 0, '1-2': 0, '3': 0, '4plus': 0 };
    let totalVersions = 0;
    let totalOwned = 0;
    for (const c of matched) {
      for (const v of c.versions) {
        totalVersions++;
        totalOwned += v.owned;
        ownedBuckets[copiesBucketOf(v.owned)]++;
      }
    }

    const pageSize = 30;
    const clampedPage = Math.max(1, Math.min(Math.max(1, Math.ceil(matched.length / pageSize)), this.page()));
    const start = (clampedPage - 1) * pageSize;
    return {
      cards: matched.slice(start, start + pageSize),
      totalItems: matched.length,
      summary: { totalVersions, totalOwned, ownedBuckets },
    };
  }

  protected toggleDashboardRarity(code: string): void {
    this.dashboardRarities.update((cur) => (cur.includes(code) ? cur.filter((r) => r !== code) : [...cur, code]));
    void this.loadSummary();
  }

  protected toggleSet(code: string): void {
    this.selectedSets.update((cur) => (cur.includes(code) ? cur.filter((s) => s !== code) : [...cur, code]));
    this.page.set(1);
    void this.loadCards();
  }

  protected toggleFaction(code: string): void {
    this.selectedFactions.update((cur) => (cur.includes(code) ? cur.filter((f) => f !== code) : [...cur, code]));
    this.page.set(1);
    void this.loadCards();
  }

  protected toggleExploreRarity(code: string): void {
    this.selectedRarities.update((cur) => (cur.includes(code) ? cur.filter((r) => r !== code) : [...cur, code]));
    this.page.set(1);
    void this.loadCards();
  }

  protected toggleCopies(bucket: PlaysetCopiesBucket): void {
    this.selectedCopies.update((cur) => (cur.includes(bucket) ? cur.filter((c) => c !== bucket) : [...cur, bucket]));
    this.page.set(1);
    void this.loadCards();
  }

  protected clearCopies(): void {
    if (!this.selectedCopies().length) return;
    this.selectedCopies.set([]);
    this.page.set(1);
    void this.loadCards();
  }

  protected filterFromHeatmap(faction: string | null, setCode: string | null): void {
    this.selectedFactions.set(faction ? [faction] : []);
    this.selectedSets.set(setCode ? [setCode] : []);
    this.page.set(1);
    void this.loadCards();
  }

  protected resetFilters(): void {
    this.selectedSets.set([]);
    this.selectedFactions.set([]);
    this.selectedRarities.set([]);
    this.selectedCopies.set([]);
    this.nameQuery.set('');
    this.page.set(1);
    void this.loadCards();
  }

  protected onSearchInput(event: Event): void {
    const el = event.target;
    if (el instanceof HTMLInputElement) this.nameQuery.set(el.value);
  }

  protected submitSearch(event: Event): void {
    event.preventDefault();
    this.page.set(1);
    void this.loadCards();
  }

  protected goPage(next: number): void {
    this.page.set(Math.max(1, Math.min(this.totalPages(), next)));
    void this.loadCards();
  }

  protected heatmapBg(pct: number): string {
    const p = Math.max(0, Math.min(100, pct)) / 100;
    const t = p < 0.5 ? p / 0.5 : (p - 0.5) / 0.5;
    const fromVar = p < 0.5 ? '--ac-cards-heatmap-0' : '--ac-cards-heatmap-50';
    const toVar = p < 0.5 ? '--ac-cards-heatmap-50' : '--ac-cards-heatmap-100';
    return `color-mix(in hsl, var(${toVar}) ${(t * 100).toFixed(1)}%, var(${fromVar}))`;
  }

  protected cellTitle(factionLabel: string, setLabel: string, st: PlaysetStats): string {
    return `${factionLabel} · ${setLabel} — ${st.pct}% (${st.owned}/${st.needed} ${this.copiesWord}, ${st.n3} ${this.completeLabel})`;
  }

  protected isCellSelected(faction: string | null, setCode: string | null): boolean {
    const fSel = this.selectedFactions();
    const sSel = this.selectedSets();
    const fMatch = faction ? fSel.length === 1 && fSel[0] === faction : fSel.length === 0;
    const sMatch = setCode ? sSel.length === 1 && sSel[0] === setCode : sSel.length === 0;
    return fMatch && sMatch;
  }

  protected cardKey(c: PlaysetCard): string {
    return c.baseReference ?? c.reference;
  }

  protected cardName(c: PlaysetCard): string {
    return localizedText(c.name, cardLocale()) || c.reference;
  }

  protected cardSetLabel(c: PlaysetCard): string {
    const code =
      typeof c.cardSet === 'string'
        ? c.cardSet
        : c.cardSet?.reference || setOfReference(c.reference);
    return setName(code);
  }

  protected activeCardRef(c: PlaysetCard): string {
    return this.hoveredRefByCard()[this.cardKey(c)] || c.reference;
  }

  protected cardImg(c: PlaysetCard): string {
    const url = cardImageUrl(this.activeCardRef(c), cardLocale());
    return this.failedUrls().has(url) ? cardBackUrl() : url;
  }

  protected onImgError(c: PlaysetCard): void {
    const url = cardImageUrl(this.activeCardRef(c), cardLocale());
    if (this.failedUrls().has(url)) return;
    this.failedUrls.update((prev) => new Set([...prev, url]));
  }

  protected previewVersion(c: PlaysetCard, ref: string): void {
    if (!ref) return;
    const key = this.cardKey(c);
    this.hoveredRefByCard.update((map) => (map[key] === ref ? map : { ...map, [key]: ref }));
  }

  protected clearPreview(c: PlaysetCard): void {
    const key = this.cardKey(c);
    this.hoveredRefByCard.update((map) => {
      if (!(key in map)) return map;
      const next = { ...map };
      delete next[key];
      return next;
    });
  }

  protected onVersionFocusOut(c: PlaysetCard, event: FocusEvent): void {
    const host = event.currentTarget;
    const next = event.relatedTarget;
    if (host instanceof HTMLElement && next instanceof Node && host.contains(next)) return;
    this.clearPreview(c);
  }

  protected versionRarity(v: PlaysetCardVersion): string {
    return v.rarity || rarityFromReference(v.reference);
  }

  protected versionGemUrl(v: PlaysetCardVersion): string {
    return gemSrc(this.versionRarity(v));
  }

  protected versionTag(v: PlaysetCardVersion): string {
    const suffix = rarityOfReference(v.reference).toUpperCase();
    if (suffix === 'C' || suffix === 'R1' || suffix === 'R2' || suffix === 'E') return suffix;
    if (v.rarity === 'COMMON') return 'C';
    if (v.rarity === 'RARE') return v.transfuge ? 'R2' : 'R1';
    if (v.rarity === 'EXALTED') return 'E';
    return v.rarity ?? '';
  }

  protected isOofVersion(v: PlaysetCardVersion): boolean {
    return v.transfuge === true || isOutOfFactionReference(v.reference);
  }

  protected versionFactionCode(v: PlaysetCardVersion): string {
    return (v.faction || factionOfReference(v.reference)).toUpperCase();
  }

  protected versionFactionName(v: PlaysetCardVersion): string {
    const code = this.versionFactionCode(v);
    return factionName(code) || code;
  }

  protected versionFactionIcon(v: PlaysetCardVersion): string | null {
    return factionSrc(this.versionFactionCode(v));
  }

  private collOtherQty(canonicalRef: string): number {
    let sum = 0;
    for (const variant of extraPlaysetVariants(canonicalRef)) {
      sum += this.coll.quantity(variant);
    }
    return sum;
  }

  protected otherOwnedForVersion(v: PlaysetCardVersion): number {
    if (!this.coll.enabled()) return 0;
    return this.collOtherQty(v.reference) + (this.baselineExtraByRef().get(v.reference) ?? 0);
  }

  protected minQtyForVersion(v: PlaysetCardVersion): number {
    return this.otherOwnedForVersion(v);
  }

  protected maxQtyForVersion(v: PlaysetCardVersion): number {
    return Math.min(999, 99 + this.otherOwnedForVersion(v));
  }

  protected qtyForVersion(v: PlaysetCardVersion): number {
    if (!this.coll.enabled()) return v.owned;
    return this.coll.quantity(v.reference) + this.otherOwnedForVersion(v);
  }

  protected versionProgressPct(v: PlaysetCardVersion): number {
    return Math.min(100, Math.round((Math.min(this.qtyForVersion(v), 3) / 3) * 100));
  }

  protected fracClass(qty: number): string {
    if (qty === 0) return 'playset-version__frac playset-version__frac--missing';
    if (qty >= 4) return 'playset-version__frac playset-version__frac--extra';
    if (qty >= 3) return 'playset-version__frac playset-version__frac--complete';
    return 'playset-version__frac playset-version__frac--progress';
  }

  protected barFillClass(qty: number): string {
    if (qty === 0) return 'playset-version__fill playset-version__fill--missing';
    if (qty >= 4) return 'playset-version__fill playset-version__fill--extra';
    if (qty >= 3) return 'playset-version__fill playset-version__fill--complete';
    return 'playset-version__fill playset-version__fill--progress';
  }

  protected cardCapped(c: PlaysetCard): number {
    return c.versions.reduce((sum, v) => sum + Math.min(this.qtyForVersion(v), 3), 0);
  }

  protected cardNeeded(c: PlaysetCard): number {
    return 3 * c.versions.length;
  }

  protected versionItemName(c: PlaysetCard, v: PlaysetCardVersion): string {
    return `${this.cardName(c)} (${this.versionTag(v)})`;
  }

  protected versionProgressLabel(c: PlaysetCard, v: PlaysetCardVersion): string {
    return `${this.versionItemName(c, v)} — ${this.qtyForVersion(v)}/3`;
  }

  protected onStepperChange(v: PlaysetCardVersion, qty: number): void {
    if (!this.coll.enabled()) return;
    const curBooster = this.coll.quantity(v.reference);
    const nextBooster = Math.max(0, qty - this.otherOwnedForVersion(v));
    if (nextBooster === curBooster) return;
    const prev = this.unconfirmedEdits.get(v.reference);
    this.unconfirmedEdits.set(v.reference, {
      extra: prev?.extra ?? (this.baselineExtraByRef().get(v.reference) ?? 0),
      preQty: prev ? Math.max(prev.preQty, curBooster) : curBooster,
    });
    this.coll.set(v.reference, nextBooster);
  }
}
