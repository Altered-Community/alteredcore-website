import { inject, makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';
import { defer, from, switchMap } from 'rxjs';
import { AcOverlayService } from '../../ui/overlay';
import { ALT_ART_PICKER_OPENER, type AltArtPickerOpener } from '../shared/domain/alt-art-picker.token';
import { DeckCreateFailurePrompt, type DeckCreateFailureChoice } from '../shared/domain/deck-create-failure';

/** The windows the decks open from their services, loaded on demand. */
export function provideDeckBuilder(): EnvironmentProviders {
  return makeEnvironmentProviders([
    {
      provide: DeckCreateFailurePrompt,
      useFactory: () => {
        const overlay = inject(AcOverlayService);
        return {
          ask: (message: string) =>
            defer(() =>
              from(import('../shared/create-deck-failed/create-deck-failed.overlay')).pipe(
                switchMap((m) =>
                  m.openCreateDeckFailed(overlay, message).afterClosed.pipe(
                    switchMap((choice) => [choice ?? ('cancel' as DeckCreateFailureChoice)]),
                  ),
                ),
              ),
            ),
        } satisfies DeckCreateFailurePrompt;
      },
    },
    {
      provide: ALT_ART_PICKER_OPENER,
      useValue: ((overlay, name, data) => {
        void import('../editor/alt-art-picker/alt-art-picker.overlay')
          .then((m) => m.openAltArtPicker(overlay, name, data))
          .catch(() => undefined);
      }) satisfies AltArtPickerOpener,
    },
  ]);
}
