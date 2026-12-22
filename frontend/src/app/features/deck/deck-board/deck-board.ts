import { Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, signal } from '@angular/core';
import { DeckStore } from '../../shared/domain/deck-store';
import type { Card, HydratedLine } from '../../shared/domain/models';
import { familyKey } from '../../shared/domain/ownership-api.service';
import { AcCardPile } from '../../../ui/metier';
import { AcSkeleton } from '../../../ui/containers';
import { AcOverlayService } from '../../../ui/overlay';
import { DECK_ALT_ARTS } from '../deck-alt-arts';
import { copyIssueOf, lineIssues } from '../deck-legality';
import { openCardZoom } from '../../shared/card-zoom/card-zoom.overlay';
import { boardGroups, fitColumns, layoutBoard } from './board-layout';

/** Narrowest card the board shows, to keep it readable: a wider board gets more columns, so fewer rows. */
const MIN_CARD = 150;
/** The board's CSS: a group's side padding (--ac-space-5) and the gap between cards (--ac-space-3). */
const PADDING = 20;
const GAP = 12;
/** Columns before the board is measured. */
const DEFAULT_COLUMNS = 8;

/**
 * « Aperçu » from 768 px: the whole deck at a glance, as its image. One column group per type, each card a pile of its
 * copies. Editable (editor): a stepper on each pile; a card brought to 0 leaves the board (« Annuler » in the toast).
 * « Regrouper les illustrations » (editor): the prints of a card share one pile, copy 1 of its brush in front, and the
 * pile's stepper adds and removes copies of the card as the search does.
 */

/** A pile of a card's prints: its copies (copy 1 first), its family, its legality issues and ownership warning. */
interface Stack {
  key: string;
  prints: string[];
  issues: readonly string[];
  warning: string | null;
}
@Component({
  selector: 'app-deck-board',
  imports: [AcCardPile, AcSkeleton],
  templateUrl: './deck-board.html',
  styleUrl: './deck-board.scss',
})
export class DeckBoard {
  protected readonly deck = inject(DeckStore);
  private readonly overlay = inject(AcOverlayService);
  /** Editor only: prints of the deck's cards (per-deck alt-art mode). */
  protected readonly altArts = inject(DECK_ALT_ARTS, { optional: true });
  readonly readonly = input(false);
  /** The board's width, measured: the number of card columns follows it. */
  private readonly width = signal(0);

  /** Steppers on the piles (the editor's board): DeckStore.steppersShown. */
  protected readonly editable = computed(() => !this.readonly() && this.deck.steppersShown());
  protected readonly issues = computed(() => lineIssues(this.deck));
  protected readonly noIssues: readonly string[] = [];
  /** The board's lines, a card's prints on one pile when « Regrouper les illustrations » is on, and those piles. */
  private readonly piles = computed(() => {
    const lines = this.deck.lines().filter((l) => l.quantity > 0);
    const stacks = new Map<string, Stack>();
    const alt = this.altArts;
    if (!alt || !this.editable() || !alt.stackPrints()) return { lines, stacks };
    const issues = this.issues();
    const warnings = alt.warnings?.();
    const out: HydratedLine[] = [];
    const done = new Set<string>();
    for (const line of lines) {
      const choice = alt.choiceFor(line.card.reference);
      const members = choice ? alt.members(choice) : null;
      if (!choice || !members || choice.options.options.length < 2) {
        out.push(line);
        continue;
      }
      const key = familyKey(choice.family);
      if (done.has(key)) continue;
      done.add(key);
      const prints = alt.copyPrints(line.card) ?? [];
      const front = lines.find((l) => l.card.reference === prints[0])?.card ?? line.card;
      const memberWarnings = [...new Set([...members].map((r) => warnings?.get(r)).filter((w): w is string => !!w))];
      out.push({ card: front, quantity: prints.length || line.quantity });
      stacks.set(front.reference, {
        key,
        prints: prints.length ? prints : Array<string>(line.quantity).fill(line.card.reference),
        issues: [...new Set([...members].flatMap((r) => issues.get(r) ?? []))],
        warning: memberWarnings.length ? memberWarnings.join(' · ') : null,
      });
    }
    return { lines: out, stacks };
  });
  protected readonly stacks = computed(() => this.piles().stacks);
  /** The groups, sorted: recomputed when the cards change, not when the board is resized. */
  private readonly board = computed(() => boardGroups(this.piles().lines));
  /** Card columns the width allows: a number, so a resize that keeps it changes nothing downstream. */
  private readonly columns = computed(() => {
    const width = this.width();
    return width ? fitColumns(width, this.board().length, MIN_CARD, PADDING, GAP) : DEFAULT_COLUMNS;
  });
  protected readonly groups = computed(() => layoutBoard(this.board(), this.columns()));

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(([entry]) => this.width.set(Math.round(entry.contentRect.width)));
      observer.observe(host);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  /** A pile keeps its place while its front print changes. */
  protected trackOf(line: HydratedLine): string {
    return this.stacks().get(line.card.reference)?.key ?? line.card.reference;
  }

  /** A pile's copies: of the card's whole family on a pile of its prints. */
  protected setQuantity(card: Card, quantity: number): void {
    if (!this.editable()) return;
    if (this.altArts && this.stacks().has(card.reference)) this.altArts.setFamilyQuantity(card, quantity);
    else this.deck.setQuantity(card, quantity);
  }

  protected quantityOf(card: Card): number {
    return this.stacks().get(card.reference)?.prints.length ?? this.deck.quantities().get(card.reference) ?? 0;
  }

  /** Copies a pile can have: the card's limit on a pile of its prints, shared with its other prints otherwise. */
  protected maxOf(card: Card): number {
    // A pile of prints holds the whole family: its cap is the card's (familyCap), not the front print's (maxFor, which
    // takes off the family's other prints and would clamp « − » on 3 copies down to 1).
    return this.stacks().has(card.reference) ? this.deck.familyCap(card) : (this.altArts?.maxFor(card, false) ?? this.deck.maxFor(card));
  }

  /** `card` has a brush (several illustrations, the deck editable). */
  protected canIllustrate(card: Card): boolean {
    return this.editable() && !!this.altArts?.canIllustrate(card);
  }

  /** Ownership alt-art warning for `card` (across all prints of a grouped stack). */
  protected warningOf(card: Card): string | null {
    const stack = this.stacks().get(card.reference);
    if (stack) return stack.warning;
    return this.altArts?.warnings?.().get(card.reference) ?? null;
  }

  /** The brush of a card: its illustrations in this deck. */
  protected illustrate(card: Card): void {
    if (!this.editable()) return;
    this.altArts?.openPicker(this.overlay, card);
  }

  /** The card large, with its copies and prints when the deck can be edited (the site's card lightbox). */
  protected zoom(card: Card): void {
    const editable = !this.readonly() && this.deck.editable();
    const controls = (c: Card) => ({
      quantity: editable
        ? {
            value: this.quantityOf(c),
            max: this.maxOf(c),
            change: (n: number) => this.setQuantity(c, n),
            issue: () => copyIssueOf(this.deck, c),
          }
        : undefined,
      illustrations: editable ? (this.altArts?.pickerFor(c) ?? undefined) : undefined,
    });
    // The board's piles, group by group, in the order they are shown.
    const cards = this.groups().flatMap((g) => g.lines.map((l) => l.card));
    openCardZoom(this.overlay, { card, ...controls(card), siblings: { cards, controls } });
  }
}
