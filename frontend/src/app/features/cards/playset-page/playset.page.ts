import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { cardImageUrl } from '../../../core/card-art';
import { CollectionService } from '../../../core/collection.service';
import { contentLocale } from '../../../core/locale';
import { AcButton, AcStepper } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';

interface PlaysetSummaryBucket {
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

interface PlaysetCard {
  reference: string;
  name?: string | Record<string, string>;
  faction?: string | { code?: string };
  cardSet?: string | { reference?: string };
  rarity?: string | { reference?: string };
  quantity?: number;
}

interface PlaysetCardsResponse {
  member?: PlaysetCard[];
  cards?: PlaysetCard[];
  totalItems?: number;
  iter?: { total?: number };
}

@Component({
  selector: 'app-playset-page',
  imports: [RouterLink, AcButton, AcIcon, AcStepper],
  templateUrl: './playset.page.html',
  styleUrl: './playset.page.scss',
})
export class PlaysetPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly bootstrap = inject(SiteBootstrapService);
  protected readonly coll = inject(CollectionService);

  protected readonly isLoggedIn = this.auth.isLoggedIn;
  protected readonly collectionEnabled = computed(() => this.bootstrap.flags().collectionMode);

  protected readonly rarityFilter = signal<'' | 'COMMON' | 'RARE' | 'EXALTED'>('');
  protected readonly copiesFilter = signal<'' | '0' | '1' | '2' | '3'>('');
  protected readonly nameQuery = signal('');
  protected readonly page = signal(1);

  protected readonly summaryLoading = signal(false);
  protected readonly summaryRows = signal<PlaysetSummaryBucket[]>([]);
  protected readonly cardsLoading = signal(false);
  protected readonly cards = signal<PlaysetCard[]>([]);
  protected readonly totalCards = signal(0);
  protected readonly error = signal(false);

  protected readonly totalPages = computed(() => Math.max(1, Math.ceil(this.totalCards() / 30)));
  protected readonly searchPh = $localize`:@@playset.searchPh:Filtrer par nom…`;

  ngOnInit(): void {
    if (!this.collectionEnabled() || !this.isLoggedIn()) return;
    void this.loadSummary();
    void this.loadCards();
  }

  protected async loadSummary(): Promise<void> {
    this.summaryLoading.set(true);
    this.error.set(false);
    try {
      let hp = new HttpParams().set('locale', contentLocale());
      const r = this.rarityFilter();
      if (r) hp = hp.set('rarity', r);
      const raw = await firstValueFrom(this.http.get<unknown>(this.bootstrap.siteUrl('/api/cards/playset'), { params: hp }));
      const rows = this.extractBuckets(raw);
      this.summaryRows.set(rows);
    } catch {
      this.error.set(true);
    } finally {
      this.summaryLoading.set(false);
    }
  }

  protected async loadCards(): Promise<void> {
    this.cardsLoading.set(true);
    try {
      let hp = new HttpParams().set('locale', contentLocale()).set('page', String(this.page())).set('itemsPerPage', '30');
      const r = this.rarityFilter();
      if (r) hp = hp.set('rarity', r);
      const cp = this.copiesFilter();
      if (cp) hp = hp.set('copies', cp);
      const q = this.nameQuery().trim();
      if (q) hp = hp.set('name', q);
      const res = await firstValueFrom(this.http.get<PlaysetCardsResponse>(this.bootstrap.siteUrl('/api/cards/playset-cards'), { params: hp }));
      const list = res.member ?? res.cards ?? [];
      this.cards.set(list);
      this.totalCards.set(res.totalItems ?? res.iter?.total ?? list.length);
    } catch {
      this.cards.set([]);
    } finally {
      this.cardsLoading.set(false);
    }
  }

  protected setRarity(val: '' | 'COMMON' | 'RARE' | 'EXALTED'): void {
    this.rarityFilter.set(val);
    this.page.set(1);
    void this.loadSummary();
    void this.loadCards();
  }

  protected onCopiesChange(event: Event): void {
    const el = event.target;
    if (el instanceof HTMLSelectElement) {
      this.copiesFilter.set(el.value as '' | '0' | '1' | '2' | '3');
      this.page.set(1);
      void this.loadCards();
    }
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

  protected cardName(c: PlaysetCard): string {
    if (typeof c.name === 'string') return c.name;
    if (c.name && typeof c.name === 'object') {
      const loc = contentLocale();
      return c.name[loc] ?? c.name['en'] ?? c.reference;
    }
    return c.reference;
  }

  protected cardImg(ref: string): string {
    return cardImageUrl(ref, contentLocale());
  }

  protected qtyFor(c: PlaysetCard): number {
    return this.coll.enabled() ? this.coll.quantity(c.reference) : (c.quantity ?? 0);
  }

  protected onStepperChange(ref: string, qty: number): void {
    this.coll.set(ref, qty);
  }

  protected completeCount(row: PlaysetSummaryBucket): number {
    return row.playsetComplete ?? row.threePlus ?? 0;
  }

  protected pct(row: PlaysetSummaryBucket): number {
    if (!row.total) return 0;
    return Math.min(100, Math.round((this.completeCount(row) / row.total) * 100));
  }

  private extractBuckets(raw: unknown): PlaysetSummaryBucket[] {
    if (Array.isArray(raw)) return raw as PlaysetSummaryBucket[];
    if (raw && typeof raw === 'object') {
      const obj = raw as Record<string, unknown>;
      for (const k of ['buckets', 'groups', 'member', 'sets']) {
        if (Array.isArray(obj[k])) return obj[k] as PlaysetSummaryBucket[];
      }
    }
    return [];
  }
}
