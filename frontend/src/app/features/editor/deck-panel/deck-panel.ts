import { Overlay, type ConnectedPosition, type FlexibleConnectedPositionStrategy, type OverlayRef } from '@angular/cdk/overlay';
import { TemplatePortal } from '@angular/cdk/portal';
import { Component, DestroyRef, TemplateRef, ViewContainerRef, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { DeckStore } from '../../shared/domain/deck-store';
import type { Card } from '../../shared/domain/models';
import { openCardZoom } from '../../shared/card-zoom/card-zoom.overlay';
import { AcCardArt, AcDeckRow, AcUniqueCard } from '../../../ui/metier';
import { isUniqueReference } from '../../../ui/metier/card-art-urls';
import { AcOverlayService } from '../../../ui/overlay';
import { EditorAltArts } from '../editor-alt-arts';
import { lineIssues } from '../../deck/deck-legality';
import { AcSkeleton } from '../../../ui/containers';

const OPEN_DELAY_MS = 100;
const CLOSE_DELAY_MS = 60;
const PREVIEW_POSITIONS: ConnectedPosition[] = [
  { originX: 'start', originY: 'center', overlayX: 'end', overlayY: 'center', offsetX: -16 },
  { originX: 'end', originY: 'center', overlayX: 'start', overlayY: 'center', offsetX: 16 },
];

/** Desktop right-hand panel of the editor: the deck's cards grouped by type, with steppers (the deck bar holds the rest). */
@Component({
  selector: 'app-deck-panel',
  imports: [AcCardArt, AcDeckRow, AcSkeleton, AcUniqueCard],
  templateUrl: './deck-panel.html',
  styleUrl: './deck-panel.scss',
})
export class DeckPanel {
  /** Illustrations used more times than owned. */
  protected readonly altArts = inject(EditorAltArts, { optional: true });
  protected readonly deck = inject(DeckStore);
  private readonly overlay = inject(AcOverlayService);
  private readonly cdkOverlay = inject(Overlay);
  private readonly vcr = inject(ViewContainerRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly hoverPreviewTpl = viewChild<TemplateRef<unknown>>('hoverPreview');

  readonly readonly = input(false);
  protected readonly issues = computed(() => lineIssues(this.deck));
  protected readonly noIssues: readonly string[] = [];
  protected readonly hoveredCard = signal<Card | null>(null);
  protected readonly isUnique = (card: Card) => isUniqueReference(card.reference);

  private overlayRef: OverlayRef | null = null;
  private positionStrategy: FlexibleConnectedPositionStrategy | null = null;
  private openTimer?: ReturnType<typeof setTimeout>;
  private closeTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    effect(() => {
      const quantities = this.deck.quantities();
      const cur = this.hoveredCard();
      if (cur && !quantities.has(cur.reference)) {
        untracked(() => this.hidePreview());
      }
    });
    this.destroyRef.onDestroy(() => {
      clearTimeout(this.openTimer);
      clearTimeout(this.closeTimer);
      this.overlayRef?.dispose();
      this.overlayRef = null;
      this.positionStrategy = null;
    });
  }

  protected setQuantity(card: Card, quantity: number): void {
    if (!this.readonly()) this.deck.setQuantity(card, quantity);
  }

  protected onRowPointerEnter(card: Card, event: PointerEvent): void {
    if (event.pointerType === 'touch') return;
    clearTimeout(this.closeTimer);
    const origin = event.currentTarget as HTMLElement | null;
    if (!origin) return;
    if (this.hoveredCard() !== null) {
      clearTimeout(this.openTimer);
      this.showPreview(card, origin);
      return;
    }
    clearTimeout(this.openTimer);
    this.openTimer = setTimeout(() => this.showPreview(card, origin), OPEN_DELAY_MS);
  }

  protected onRowPointerLeave(event: PointerEvent): void {
    if (event.pointerType === 'touch') return;
    clearTimeout(this.openTimer);
    clearTimeout(this.closeTimer);
    this.closeTimer = setTimeout(() => this.hidePreview(), CLOSE_DELAY_MS);
  }

  protected hidePreview(): void {
    clearTimeout(this.openTimer);
    clearTimeout(this.closeTimer);
    this.hoveredCard.set(null);
    if (this.overlayRef?.hasAttached()) {
      this.overlayRef.detach();
    }
  }

  private showPreview(card: Card, origin: HTMLElement): void {
    const tpl = this.hoverPreviewTpl();
    if (!tpl) return;
    if (!this.overlayRef || !this.positionStrategy) {
      this.positionStrategy = this.cdkOverlay
        .position()
        .flexibleConnectedTo(origin)
        .withPositions(PREVIEW_POSITIONS)
        .withPush(true)
        .withViewportMargin(12);
      this.overlayRef = this.cdkOverlay.create({
        hasBackdrop: false,
        panelClass: 'ac-card-hover-preview-pane',
        scrollStrategy: this.cdkOverlay.scrollStrategies.reposition(),
        positionStrategy: this.positionStrategy,
      });
    } else {
      this.positionStrategy.setOrigin(origin);
    }
    this.hoveredCard.set(card);
    if (!this.overlayRef.hasAttached()) {
      this.overlayRef.attach(new TemplatePortal(tpl, this.vcr));
    } else {
      this.overlayRef.updatePosition();
    }
  }

  protected zoom(card: Card): void {
    this.hidePreview();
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
