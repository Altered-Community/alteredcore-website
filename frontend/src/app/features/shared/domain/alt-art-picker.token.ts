import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';
import type { AcOverlayService } from '../../../ui/overlay';
import type { AltArtChoice } from './ownership-api.service';

/** Where a choice of the brush applies: this deck only (its overrides) or every deck (the player's preferences). */
export type AltArtScope = 'deck' | 'global';

/** Structural contract matching the editor alt-art picker input without upward feature coupling. */
export interface AltArtPickerData {
  /** The card's family, with the player's default alt arts. */
  choice: () => AltArtChoice;
  /** The family's copies in the deck, one print a copy. */
  prints: () => readonly string[];
  /** The illustration of the 1st, 2nd and 3rd card in this deck (its own choices, then the player's preferences). */
  cards: () => readonly string[];
  /** The family's copies in the deck, one print a copy, copy 1 first (as on the deck board). */
  copies: () => readonly string[];
  /** The deck chooses its own illustrations for this card (overrides), instead of following the preferences. */
  pinned: () => boolean;
  /** The 1st, 2nd and 3rd card take `cards` for this deck or everywhere; errors reach the caller. */
  setCards: (cards: readonly string[], scope: AltArtScope) => Observable<void>;
  /** The family follows the player's preferences again in this deck. */
  reset: () => void;
}

export type AltArtPickerOpener = (overlay: AcOverlayService, name: string, data: AltArtPickerData) => void;

/** Provided lazily at the app root so shared code never imports the editor feature directly. */
export const ALT_ART_PICKER_OPENER = new InjectionToken<AltArtPickerOpener>('ALT_ART_PICKER_OPENER');
