import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { cardImageUrl } from '../../shared/domain/card-art';
import {
  CollectionService,
  type PlaysetCard,
  type PlaysetCardVersion,
  type PlaysetSummaryBucket,
} from '../../shared/domain/collection.service';
import { cardLocale } from '../../../core/i18n/locale.service';
import { AcButton, AcStepper } from '../../../ui/buttons';
import { AcFeatureLink } from '../../../ui/feature-link/feature-link';
import { AcIcon } from '../../../ui/icon';

type PlaysetCopiesFilter = '' | '0' | '1-2' | '3' | '4plus';

@Component({
  selector: 'app-playset-page',
  imports: [RouterLink, AcButton, AcFeatureLink, AcIcon, AcStepper],
  templateUrl: './playset.page.html',
  styleUrl: './playset.page.scss',
})
export class PlaysetPage implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly bootstrap = inject(SiteBootstrapService);
  protected readonly features = inject(FeatureAccess);
  protected readonly coll = inject(CollectionService);

  protected readonly isLoggedIn = this.auth.isLoggedIn;
  protected readonly collectionEnabled = computed(() => this.bootstrap.flags().collectionMode);

  protected readonly rarityFilter = signal<'' | 'COMMON' | 'RARE' | 'EXALTED'>('');
  protected readonly copiesFilter = signal<PlaysetCopiesFilter>('');
  protected readonly nameQuery = signal('');
  protected readonly page = signal(1);

  protected readonly summaryLoading = signal(false);
  protected readonly summaryRows = signal<PlaysetSummaryBucket[]>([]);
  protected readonly cardsLoading = signal(false);
  protected readonly cards = signal<PlaysetCard[]>([]);
  protected readonly totalCards = signal(0);
  protected readonly error = signal(false);
  private readonly editedQty = signal<Record<string, number>>({});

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
      this.summaryRows.set(await this.coll.getPlaysetSummary(this.rarityFilter()));
    } catch {
      this.error.set(true);
    } finally {
      this.summaryLoading.set(false);
    }
  }

  protected async loadCards(): Promise<void> {
    this.cardsLoading.set(true);
    try {
      const res = await this.coll.getPlaysetCards({
        page: this.page(),
        rarity: this.rarityFilter(),
        copies: this.copiesFilter(),
        name: this.nameQuery(),
      });
      this.cards.set(res.cards);
      this.totalCards.set(res.totalItems);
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
      this.copiesFilter.set(el.value as PlaysetCopiesFilter);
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
      const loc = cardLocale();
      return c.name[loc] ?? c.name['en'] ?? c.reference;
    }
    return c.reference;
  }

  protected cardImg(c: PlaysetCard): string {
    return c.imagePath || cardImageUrl(c.reference, cardLocale());
  }

  protected versionTag(v: PlaysetCardVersion): string {
    const suffix = v.reference.split('_')[5];
    if (suffix === 'C' || suffix === 'R1' || suffix === 'R2' || suffix === 'E') return suffix;
    if (v.rarity === 'COMMON') return 'C';
    if (v.rarity === 'RARE') return v.transfuge ? 'R2' : 'R1';
    if (v.rarity === 'EXALTED') return 'E';
    return v.rarity ?? '';
  }

  protected qtyForVersion(v: PlaysetCardVersion): number {
    const edited = this.editedQty()[v.reference];
    if (edited !== undefined) return edited;
    return v.owned;
  }

  protected onStepperChange(ref: string, qty: number): void {
    this.editedQty.update((m) => ({ ...m, [ref]: qty }));
    this.coll.set(ref, qty);
  }

  protected completeCount(row: PlaysetSummaryBucket): number {
    return row.playsetComplete;
  }

  protected pct(row: PlaysetSummaryBucket): number {
    if (!row.total) return 0;
    return Math.min(100, Math.round((this.completeCount(row) / row.total) * 100));
  }
}
