import { Component, DestroyRef, computed, effect, inject, input, output, untracked } from '@angular/core';
import { isAccountSource, type CardSource } from '../../shared/domain/card-filters';
import { isUniqueReference } from '../../shared/domain/card-art';
import { printKey } from '../../shared/domain/deck-prints';
import { addBlockedReason } from '../../shared/domain/format-rules';
import { formatInfo } from '../../shared/domain/formats';
import { DeckStore } from '../../shared/domain/deck-store';
import { AuthSession } from '../../../core/auth/auth.service';
import { localizedText, type Card } from '../../shared/domain/models';
import { cardLocale } from '../../../core/i18n/locale.service';
import { AcButton, AcIconButton } from '../../../ui/buttons';
import { AcSkeleton, AcVirtualGrid } from '../../../ui/containers';
import { AcInfiniteSentinel } from '../../../ui/infinite';
import { AcCardTile, AcDeckRow } from '../../../ui/metier';
import { AcOverlayService } from '../../../ui/overlay';
import { FavoritesService } from '../../shared/domain/favorites.service';
import { COLLECTION_MAX, CollectionService } from '../../shared/domain/collection.service';
import { openCardZoom } from '../../shared/card-zoom/card-zoom.overlay';
import { CardSearchStore } from '../card-search.store';
import { DECK_ALT_ARTS } from '../../shared/domain/deck-alt-arts.token';

const NO_ISSUES: readonly string[] = [];

@Component({
  selector: 'app-search-results',
  host: { '[style.--app-card-cols]': 'columns()' },
  imports: [AcCardTile, AcDeckRow, AcInfiniteSentinel, AcButton, AcIconButton, AcVirtualGrid, AcSkeleton],
  templateUrl: './search-results.html',
  styleUrl: './search-results.scss',
})
export class SearchResults {
  protected readonly search = inject(CardSearchStore);
  protected readonly deck = inject(DeckStore);
  protected readonly auth = inject(AuthSession);
  private readonly overlay = inject(AcOverlayService);
  protected readonly favorites = inject(FavoritesService);
  private readonly collection = inject(CollectionService);
  /** Editor: a card's plain print stands for all its prints, a copy added takes its default alt art. */
  private readonly altArts = inject(DECK_ALT_ARTS, { optional: true });
  readonly layout = input<'grid' | 'list'>('grid');
  /** Active search source (falls back to `search.source()` when omitted). */
  readonly source = input<CardSource | null>(null);
  protected readonly activeSource = computed<CardSource>(() => this.source() ?? this.search.source());
  /** Browse mode on digital ownership: read-only digital copy badge (`×N`) from `card.quantity`, no physical collection stepper. */
  protected readonly ownedBrowse = computed(() => this.browse() && this.activeSource() === 'owned');
  /** Card browser, signed in with the site's collection on (outside digital ownership): editable physical collection copies. */
  protected readonly collecting = computed(() => this.browse() && !this.ownedBrowse() && this.collection.enabled());
  /** Card browser: cards without quantity controls. */
  readonly browse = input(false);
  /** Columns of the grid (from 768 px); null leaves it to the column width. */
  readonly columns = input<number | null>(null);
  /** Uniques are read, not only recognised: the grid keeps at most 7 columns. */
  readonly readable = input(false);
  /** Emitted when the user resets filters from the empty state so hosts can cancel pending debounced edits. */
  readonly resetFilters = output<void>();
  protected readonly accountTab = computed(() => isAccountSource(this.activeSource()));
  /** Single-element key so Angular replaces the outer skeleton container instead of pushing it below newly loaded rows (CLS). */
  protected readonly skeletonBatch = computed(() => [this.search.cards().length] as const);
  /** Keyed by loaded count so page loads replace initial skeletons instead of moving DOM nodes below new rows (CLS). */
  protected readonly skeletons = computed(() => {
    const listed = this.search.cards().length;
    return Array.from({ length: listed ? 3 : 6 }, (_, i) => `${listed}-${i}`);
  });

  constructor() {
    // The families of the results: the copies a card counts and the print an added copy takes.
    effect(() => {
      const cards = this.search.cards();
      if (!this.browse() && this.altArts?.enabled()) untracked(() => this.altArts?.request(cards.map((c) => c.reference)));
    });
    // The store outlives the results (the editor's « Aperçu » and « Main de départ » views): with the sentinel gone, no
    // page is wanted any more, or the store would chain pages to the end of the search (Uniques: hundreds of thousands).
    inject(DestroyRef).onDestroy(() => this.search.setWantMore(false));
  }

  /** Digital ownership copy count carried on ownership search items (`card.quantity`). */
  protected ownedQuantityOf(card: Card): number {
    const raw = (card as Card & { quantity?: number }).quantity;
    return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  }

  /** Copies in the deck, physical collection, or read-only digital ownership badge. */
  protected quantityOf(card: Card): number {
    if (this.ownedBrowse()) return this.ownedQuantityOf(card);
    if (this.browse()) return this.collection.quantity(card.reference);
    if (this.altArts?.isFamilyCard(card)) return this.altArts.familyQuantity(card);
    return this.deck.quantities().get(card.reference) ?? 0;
  }

  protected maxOf(card: Card): number {
    if (this.browse()) return isUniqueReference(card.reference) ? 1 : COLLECTION_MAX;
    return this.altArts ? this.altArts.maxFor(card, true) : this.deck.maxFor(card);
  }

  /** The card's legality problems in the deck, while it has copies there. */
  protected issuesOf(card: Card): readonly string[] {
    if (this.browse() || this.quantityOf(card) === 0) return NO_ISSUES;
    return this.deck.cardIssues().get(printKey(card.reference)) ?? NO_ISSUES;
  }

  protected onReset(): void {
    this.search.reset();
    this.resetFilters.emit();
  }

  protected setQuantity(card: Card, quantity: number): void {
    if (this.ownedBrowse()) return;
    if (this.browse()) this.collection.set(card.reference, quantity);
    else if (this.altArts) this.altArts.setQuantity(card, quantity);
    else this.deck.setQuantity(card, quantity);
  }

  /** Why a card cannot be added in the deck's format or ownership (e.g. Unique in NUC, unowned alt art). */
  protected blockedReason(card: Card): string | null {
    if (this.browse()) return null;
    return (
      addBlockedReason(card, this.deck.rules(), formatInfo(this.deck.format()).label) ??
      this.altArts?.blockedReason(card) ??
      null
    );
  }

  protected cardLabel(card: Card): string {
    return localizedText(card.name, cardLocale()) || card.reference;
  }

  protected zoomLabel(card: Card): string {
    const name = this.cardLabel(card);
    return $localize`:@@ui.cardTile.zoom:Agrandir ${name}:name:`;
  }

  protected favoriteLabel(card: Card): string {
    const name = this.cardLabel(card);
    return this.favorites.has(card.reference)
      ? $localize`:@@ui.cardTile.unfavorite:Retirer ${name}:name: des favoris`
      : $localize`:@@ui.cardTile.favorite:Ajouter ${name}:name: aux favoris`;
  }

  /** A result's visual: the card large, with its copies in the deck (the site's deck builder lightbox), or in the collection in the browser. */
  protected zoom(card: Card): void {
    const controls = (c: Card) => {
      const editable = this.browse() ? this.collecting() : this.deck.editable() && !this.blockedReason(c);
      return {
        quantity: editable
          ? {
              value: this.quantityOf(c),
              max: this.maxOf(c),
              change: (n: number) => this.setQuantity(c, n),
              in: this.browse() ? ('collection' as const) : ('deck' as const),
              issue: () => this.issuesOf(c).join(' · '),
            }
          : undefined,
      };
    };
    // The results as loaded when the window opens: ← / → walk through them.
    openCardZoom(this.overlay, { card, ...controls(card), siblings: { cards: this.search.cards(), controls } });
  }

}
