import { Component, inject, signal } from '@angular/core';
import { isCardsListUrl } from '../../../core/router/list-reuse.strategy';
import { AcBreakpointService } from '../../../ui/layout.services';
import { AcAppBar, attachScrollPreservation } from '../../../ui/nav';
import { CardSearchStore } from '../../search/card-search.store';
import { CardSearch } from '../../search/card-search/card-search';

/**
 * Card browser (`/pages/cards`, in place of the site's card search with « Beta Deckbuilder »): the editor's search, filters
 * and results, with a faction filter and no quantity controls on the cards.
 */
@Component({
  selector: 'app-cards-page',
  providers: [CardSearchStore],
  imports: [AcAppBar, CardSearch],
  templateUrl: './cards.page.html',
  styleUrl: './cards.page.scss',
})
export class CardsPage {
  protected readonly bp = inject(AcBreakpointService);
  private readonly search = inject(CardSearchStore);
  protected readonly active = signal(true);

  constructor() {
    attachScrollPreservation({
      isTargetUrl: isCardsListUrl,
      onLeave: () => {
        this.active.set(false);
        this.search.setWantMore(false);
      },
      onReturn: () => this.active.set(true),
    });
  }
}
