import { Component, computed, inject, input } from '@angular/core';
import { DeckStore } from '../../shared/domain/deck-store';
import type { Card } from '../../shared/domain/models';
import { openCardZoom } from '../../shared/card-zoom/card-zoom.overlay';
import { AcDeckRow } from '../../../ui/metier';
import { AcOverlayService } from '../../../ui/overlay';
import { EditorAltArts } from '../editor-alt-arts';
import { lineIssues } from '../../deck/deck-legality';
import { AcSkeleton } from '../../../ui/containers';

/** Desktop right-hand panel of the editor: the deck's cards grouped by type, with steppers (the deck bar holds the rest). */
@Component({
  selector: 'app-deck-panel',
  imports: [AcDeckRow, AcSkeleton],
  templateUrl: './deck-panel.html',
  styleUrl: './deck-panel.scss',
})
export class DeckPanel {
  /** Illustrations used more times than owned. */
  protected readonly altArts = inject(EditorAltArts, { optional: true });
  protected readonly deck = inject(DeckStore);
  private readonly overlay = inject(AcOverlayService);
  readonly readonly = input(false);
  protected readonly issues = computed(() => lineIssues(this.deck));
  protected readonly noIssues: readonly string[] = [];

  protected setQuantity(card: Card, quantity: number): void {
    if (!this.readonly()) this.deck.setQuantity(card, quantity);
  }

  protected zoom(card: Card): void {
    const editable = !this.readonly() && this.deck.editable();
    const controls = (c: Card) => ({
      quantity: editable
        ? {
            value: this.deck.quantities().get(c.reference) ?? 0,
            max: this.altArts?.maxFor(c, false) ?? this.deck.maxFor(c),
            change: (n: number) => this.deck.setQuantity(c, n),
          }
        : undefined,
      illustrations: editable ? (this.altArts?.pickerFor(c) ?? undefined) : undefined,
    });
    const cards = this.deck.groups().flatMap((g) => g.lines.map((l) => l.card));
    openCardZoom(this.overlay, { card, ...controls(card), siblings: { cards, controls } });
  }
}
