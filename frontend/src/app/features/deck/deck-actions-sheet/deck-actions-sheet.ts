import { Component, inject } from '@angular/core';
import type { DeckImageSource } from '../../shared/domain/deck-image';
import { AcIcon } from '../../../ui/icon';
import { AcOverlayRef } from '../../../ui/overlay';
import { runDeckImageAction, type DeckImageAction } from '../deck-image-actions';
import { handleMenuKeydown } from '../menu-keydown';

export interface DeckActionsData {
  canDelete?: boolean;
  /** The user's own deck: whether it is archived (« Désarchiver ») or not (« Archiver »); `null` hides the action. */
  archived?: boolean | null;
  /** The deck's image (« Copier en image »), `null` outside the site. */
  image?: DeckImageSource | null;
  /** The deck's name: the saved image's. */
  name?: string;
}

/**
 * What the sheet asks the page to do. An image action has already started (the clipboard and the new tab need the
 * click): `image` resolves with the toast's message.
 */
export type DeckActionsResult = 'copy' | 'duplicate' | 'archive' | 'delete' | { image: Promise<string | null> };

/** « Plus d'actions » sheet on mobile. */
@Component({
  selector: 'app-deck-actions',
  imports: [AcIcon],
  host: { class: 'ac-overlay-content' },
  templateUrl: './deck-actions-sheet.html',
  styleUrl: './deck-actions-sheet.scss',
})
export class DeckActionsSheet {
  protected readonly ref = inject<AcOverlayRef<DeckActionsResult, DeckActionsData>>(AcOverlayRef);
  /** « Supprimer » only for the user's own decks (fail-closed when omitted). */
  protected readonly canDelete = this.ref.data?.canDelete === true;
  protected readonly imageSource = this.ref.data?.image ?? null;
  protected readonly archived = this.ref.data?.archived ?? null;
  protected readonly onMenuKeydown = handleMenuKeydown;

  protected image(action: DeckImageAction): void {
    if (!this.imageSource) return;
    this.ref.close({ image: runDeckImageAction(action, this.imageSource, this.ref.data?.name ?? '') });
  }
}
