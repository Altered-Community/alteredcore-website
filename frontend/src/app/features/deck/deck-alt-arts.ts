import { InjectionToken, type Signal } from '@angular/core';
import type { Observable } from 'rxjs';
import type { AcOverlayService } from '../../ui/overlay';
import type { CardZoomData } from '../shared/card-zoom/card-zoom.overlay';
import type { Card } from '../shared/domain/models';
import type { AltArtChoice } from '../shared/domain/ownership-api.service';

/**
 * Optional alt-art integration provided by the editor to shared deck presentation components
 * (`DeckBoard`, `DeckPreview`, `DeckListView`) so `features/deck/` never depends on `features/editor/`.
 */
export interface DeckAltArts {
  readonly canChoose: Signal<boolean>;
  readonly stackPrints: Signal<boolean>;
  readonly warnings: Signal<ReadonlyMap<string, string>>;
  readonly tokensChoice: Signal<boolean | null>;
  choiceFor(reference: string): AltArtChoice | null;
  members(choice: AltArtChoice): ReadonlySet<string>;
  copyPrints(card: Card): string[] | null;
  maxFor(card: Card, asFamily: boolean): number;
  canIllustrate(card: Card): boolean;
  pickerFor(card: Card): NonNullable<CardZoomData['illustrations']> | null;
  setFamilyQuantity(card: Card, quantity: number): void;
  openPicker(overlay: AcOverlayService, card: Card): void;
  confirmDefaults(overlay: AcOverlayService): Observable<string | null>;
}

export const DECK_ALT_ARTS = new InjectionToken<DeckAltArts>('DECK_ALT_ARTS');
