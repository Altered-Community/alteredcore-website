import { Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DeckStore } from '../../shared/domain/deck-store';
import type { Card } from '../../shared/domain/models';
import { formatInfo } from '../../shared/domain/formats';
import { openCardZoom } from '../../shared/card-zoom/card-zoom.overlay';
import { AcCollapsible, AcSkeleton } from '../../../ui/containers';
import { AcDeckRow, AcDeckSection, AcDeckStats, AcDeckSummary } from '../../../ui/metier';
import { AcOverlayService } from '../../../ui/overlay';
import { DECK_ALT_ARTS } from '../deck-alt-arts';
import { AcButton } from '../../../ui/buttons';
import { cardIssueOf, editorLegality, lineIssues, openEditorLegality } from '../deck-legality';

/** Mobile « Mon deck »: summary card, Stats card, flat grouped lists (steppers or read-only). */
@Component({
  selector: 'app-deck-list-view',
  imports: [AcDeckSummary, AcCollapsible, AcDeckStats, AcDeckRow, AcDeckSection, AcButton, AcSkeleton],
  templateUrl: './deck-list-view.html',
  styleUrl: './deck-list-view.scss',
})
export class DeckListView {
  /** Editor only (not the deck page): illustrations used more times than owned. */
  protected readonly altArts = inject(DECK_ALT_ARTS, { optional: true });
  protected readonly deck = inject(DeckStore);
  private readonly overlay = inject(AcOverlayService);
  private readonly destroyRef = inject(DestroyRef);
  readonly readonly = input(false);
  /** Temporarily disables edits (e.g. while a guest deck moves to the account) without hiding the summary card. */
  readonly locked = input(false);
  readonly openSettings = output<void>();
  readonly changeHero = output<void>();
  readonly openTokenArts = output<void>();
  /** A message for the page's notice (« Arts par défaut »). */
  readonly notice = output<string>();
  protected readonly statsOpen = signal(true);
  protected readonly formatLabel = computed(() => formatInfo(this.deck.format()).label);
  protected readonly legality = computed(() => editorLegality(this.deck));
  protected readonly issues = computed(() => lineIssues(this.deck));
  protected readonly noIssues: readonly string[] = [];

  protected showLegality(): void {
    openEditorLegality(this.overlay, this.deck);
  }

  protected chooseTokenArts(): void {
    if (this.readonly() || this.locked()) return;
    this.openTokenArts.emit();
  }

  protected setQuantity(card: Card, quantity: number): void {
    if (this.readonly() || this.locked()) return;
    this.deck.setQuantity(card, quantity);
  }

  protected canIllustrate(card: Card): boolean {
    return !this.readonly() && !this.locked() && this.deck.steppersShown() && !!this.altArts?.canIllustrate(card);
  }

  protected illustrate(card: Card): void {
    if (this.readonly() || this.locked()) return;
    this.altArts?.openPicker(this.overlay, card);
  }

  protected zoom(card: Card): void {
    const editable = !this.readonly() && !this.locked() && this.deck.editable();
    const controls = (c: Card) => ({
      quantity: editable
        ? {
            value: this.deck.quantities().get(c.reference) ?? 0,
            max: this.altArts?.maxFor(c, false) ?? this.deck.maxFor(c),
            change: (n: number) => this.deck.setQuantity(c, n),
            issue: () => cardIssueOf(this.deck, c),
          }
        : undefined,
      illustrations: editable ? (this.altArts?.pickerFor(c) ?? undefined) : undefined,
    });
    const cards = this.deck.groups().flatMap((g) => g.lines.map((l) => l.card));
    openCardZoom(this.overlay, { card, ...controls(card), siblings: { cards, controls } });
  }

  protected applyDefaults(): void {
    if (!this.altArts || this.readonly() || this.locked()) return;
    this.altArts
      .confirmDefaults(this.overlay)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((message) => {
        if (message) this.notice.emit(message);
      });
  }
}
