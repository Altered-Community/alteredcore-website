import { Component, input, output } from '@angular/core';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';

/**
 * Shared status banner shown for owned non-guest archived decks (`isDraft`) across `DeckPage` and `EditorPage`.
 * Preserves the existing `@@deck.page.archivedBanner` and `@@deck.page.unarchive` i18n keys.
 */
@Component({
  selector: 'app-archived-deck-banner',
  imports: [AcButton, AcIcon],
  host: {
    role: 'status',
    '[attr.aria-busy]': 'busy() || null',
  },
  templateUrl: './archived-deck-banner.html',
  styleUrl: './archived-deck-banner.scss',
})
export class ArchivedDeckBanner {
  readonly busy = input(false);
  readonly disabled = input(false);
  readonly unarchive = output<void>();
}
