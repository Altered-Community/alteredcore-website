import { DOCUMENT } from '@angular/common';
import { Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { AcFeatureLink } from '../../../ui/feature-link/feature-link';
import { AcIcon } from '../../../ui/icon';
import {
  DECK_ASIDE_ARTS,
  DECK_FIGURES,
  DECK_FORMATS,
  DECK_FORMAT_ROWS,
  nextDiscoverTabIndex,
  pickRandom,
  type DiscoverFormatSlug,
  type DiscoverTexts,
} from '../discover-data';

@Component({
  selector: 'app-discover-decks',
  imports: [RouterLink, AcIcon, AcFeatureLink],
  templateUrl: './discover-decks.html',
  styleUrl: './discover-decks.scss',
})
export class DiscoverDecks {
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly doc = inject(DOCUMENT);

  readonly texts = input.required<DiscoverTexts>();
  readonly selectedFormat = input.required<DiscoverFormatSlug>();
  readonly formatSelected = output<DiscoverFormatSlug>();

  protected readonly deckFigures = DECK_FIGURES;
  protected readonly deckFormats = DECK_FORMATS;
  protected readonly deckFormatRows = DECK_FORMAT_ROWS;

  private readonly pickedDeckArt = pickRandom(DECK_ASIDE_ARTS);

  protected readonly deckAsideImg = computed(() => `${this.bootstrap.cdnUrl()}/illustrations/${this.pickedDeckArt.path}.webp`);
  protected readonly deckAsideCredit = computed(() =>
    (this.texts()['world.credit'] ?? '').replace('{artist}', this.pickedDeckArt.artist),
  );
  protected readonly reunionLogoSrc = computed(() => this.bootstrap.siteUrl('/assets/img/discover/reunion-logo.png'));
  protected readonly bgaShortLogoSrc = computed(() => this.bootstrap.siteUrl('/assets/img/bga/short_logo.png'));

  protected t(key: string): string {
    return this.texts()[key] ?? key;
  }

  protected selectFormat(slug: DiscoverFormatSlug): void {
    this.formatSelected.emit(slug);
  }

  protected onFormatTabKeydown(event: KeyboardEvent, currentIndex: number): void {
    const next = nextDiscoverTabIndex(event, currentIndex, DECK_FORMATS.length);
    if (next === null) return;
    const slug = DECK_FORMATS[next].slug;
    this.selectFormat(slug);
    this.doc.getElementById(`decks-tab-${slug}`)?.focus();
  }
}
