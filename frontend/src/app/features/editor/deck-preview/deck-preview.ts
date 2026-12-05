import { Component, computed, inject, input, signal } from '@angular/core';
import { AcButton } from '../../../ui/buttons';
import { AcSkeleton } from '../../../ui/containers';
import { AcCardTile, AcDeckSection } from '../../../ui/metier';
import { AcOverlayService } from '../../../ui/overlay';
import { FavoritesService } from '../../shared/domain/favorites.service';
import { EditorAltArts } from '../editor-alt-arts';
import type { Card } from '../../shared/domain/models';
import { DeckStore, displayName } from '../../shared/domain/deck-store';
import { openCardZoom } from '../../shared/card-zoom/card-zoom.overlay';
import { openAltArtPicker } from '../alt-art-picker/alt-art-picker.overlay';

/** « Aperçu » / « Cartes »: count line, « Tout replier », one section per type with tiles. */
@Component({
  selector: 'app-deck-preview',
  imports: [AcDeckSection, AcCardTile, AcButton, AcSkeleton],
  templateUrl: './deck-preview.html',
  styleUrl: './deck-preview.scss',
})
export class DeckPreview {
  protected readonly deck = inject(DeckStore);
  private readonly overlay = inject(AcOverlayService);
  protected readonly favorites = inject(FavoritesService);
  /** Editor only: prints of the deck's cards (per-deck alt-art mode). */
  protected readonly altArts = inject(EditorAltArts, { optional: true });
  readonly readonly = input(false);
  /** Three columns on compact (consultation « Cartes »). */
  readonly dense = input(false);
  protected readonly labels = {
    expandAll: $localize`:@@editor.preview.expandAll:Tout déplier`,
    collapseAll: $localize`:@@editor.preview.collapseAll:Tout replier`,
  };
  protected readonly closed = signal(new Set<string>());
  protected readonly allClosed = computed(() => this.deck.groups().length > 0 && this.deck.groups().every((g) => this.closed().has(g.id)));

  setOpen(id: string, open: boolean): void {
    this.closed.update((s) => {
      const next = new Set(s);
      if (open) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** A tile's visual: the card large, with its copies when the deck can be edited (the site's card lightbox). */
  protected zoom(card: Card): void {
    const editable = !this.readonly() && this.deck.editable();
    const controls = (c: Card) => ({
      quantity: editable ? { value: this.deck.quantities().get(c.reference) ?? 0, max: this.deck.maxFor(c), change: (n: number) => this.deck.setQuantity(c, n) } : undefined,
      illustrations: editable ? (this.altArts?.pickerFor(c) ?? undefined) : undefined,
    });
    // The cards of the sections left open, in the order they are shown.
    const cards = this.deck.groups().filter((g) => !this.closed().has(g.id)).flatMap((g) => g.lines.map((l) => l.card));
    openCardZoom(this.overlay, { card, ...controls(card), siblings: { cards, controls } });
  }

  /** `card` has a brush (several illustrations, the deck editable). */
  protected canIllustrate(card: Card): boolean {
    return !this.readonly() && !!this.altArts?.canIllustrate(card);
  }

  protected setQuantity(card: Card, quantity: number): void {
    if (!this.readonly()) this.deck.setQuantity(card, quantity);
  }

  /** The brush of a card: its illustrations in this deck. */
  protected illustrate(card: Card): void {
    if (this.readonly()) return;
    const data = this.altArts?.pickerFor(card);
    if (data) openAltArtPicker(this.overlay, displayName(card), data);
  }

  toggleAll(): void {
    this.closed.set(this.allClosed() ? new Set() : new Set(this.deck.groups().map((g) => g.id)));
  }
}
