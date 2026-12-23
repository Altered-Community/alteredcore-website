import { InjectionToken, type Signal } from '@angular/core';
import type { Observable } from 'rxjs';
import type { AcOverlayService } from '../../../ui/overlay';
import type { CardZoomData } from '../card-zoom/card-zoom.overlay';
import type { Card } from './models';
import type { AltArtChoice } from './ownership-api.service';

/**
 * Optional alt-art integration provided by the editor to shared deck presentation components
 * (`DeckBoard`, `DeckPreview`, `DeckListView`) and `SearchResults` so neither `features/deck/`
 * nor `features/search/` depends on `features/editor/`.
 */
export interface DeckAltArts {
  readonly enabled: Signal<boolean>;
  readonly canChoose: Signal<boolean>;
  readonly stackPrints: Signal<boolean>;
  readonly warnings: Signal<ReadonlyMap<string, string>>;
  readonly tokensChoice: Signal<boolean | null>;
  request(refs: readonly string[]): void;
  choiceFor(reference: string): AltArtChoice | null;
  members(choice: AltArtChoice): ReadonlySet<string>;
  copyPrints(card: Card): string[] | null;
  maxFor(card: Card, asFamily: boolean): number;
  blockedReason(card: Card): string | null;
  isFamilyCard(card: Card): boolean;
  familyQuantity(card: Card): number;
  setQuantity(card: Card, quantity: number): void;
  canIllustrate(card: Card): boolean;
  pickerFor(card: Card): NonNullable<CardZoomData['illustrations']> | null;
  setFamilyQuantity(card: Card, quantity: number): void;
  openPicker(overlay: AcOverlayService, card: Card): void;
  confirmDefaults(overlay: AcOverlayService): Observable<string | null>;
}

export const DECK_ALT_ARTS = new InjectionToken<DeckAltArts>('DECK_ALT_ARTS');
