import { Component, computed, input, output } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { factionIconSrc } from '../../../core/assets';
import { uiLocale } from '../../../core/i18n/locale.service';
import { relativeTime } from '../../../core/relative-time';
import type { DeckListItem } from '../card-models';
import { AcIconButton, AcLikeButton } from '../../buttons';
import { AcBadge, AcRaritySummary } from '../../chips';
import { AcIcon } from '../../icon';
import { AcCardArt } from '../card-art/card-art';
import { factionName } from '../factions';

const numberFormatters = new Map<string, { num: Intl.NumberFormat; pct: Intl.NumberFormat }>();
function formattersFor(locale: string): { num: Intl.NumberFormat; pct: Intl.NumberFormat } {
  let hit = numberFormatters.get(locale);
  if (!hit) {
    hit = { num: new Intl.NumberFormat(locale), pct: new Intl.NumberFormat(locale, { style: 'percent' }) };
    numberFormatters.set(locale, hit);
  }
  return hit;
}

/**
 * Deck in the deck list: grid card (expanded) or row (compact).
 * Every variant shows a green check on a legal deck and a red cross on an illegal one (it opens the rules:
 * `legalityClick`); nothing while the legality is unknown.
 * `mine`: visibility, draft, card count and rarities. `community`: author, tournament record (wins, losses, share of
 * games won, over every tournament the deck was played in), last update and like count instead (every listed deck is
 * public); the like and « Dupliquer » buttons sit outside the link and emit `likeToggle` and `duplicate`. `contest`: card count and rarities, a « Gagnant » badge
 * on the winners of the Starter Deck Contest.
 */
@Component({
  selector: 'ac-deck-card',
  imports: [NgTemplateOutlet, RouterLink, AcCardArt, AcBadge, AcIcon, AcRaritySummary, AcIconButton, AcLikeButton],
  host: { '[class]': "'ac-deck-card--' + layout()" },
  templateUrl: './deck-card.html',
  styleUrl: './deck-card.scss',
})
export class AcDeckCard {
  readonly deck = input.required<DeckListItem>();
  readonly layout = input<'grid' | 'row'>('grid');
  readonly variant = input<'mine' | 'community' | 'contest'>('mine');
  /** The card leads to the deck's editor, on « Aperçu », instead of its page (the user's own deck, from 768 px). */
  readonly openInEditor = input(false);
  /** Load hero art immediately without waiting for viewport dwell (above-the-fold cards). */
  readonly eager = input(false);
  readonly likeToggle = output<void>();
  /** « Dupliquer » (community): the page asks for the copy's name and makes it. */
  readonly duplicate = output<void>();
  /** « Non légal » badge clicked: the page opens the deck's rules window. */
  readonly legalityClick = output<void>();
  /** Failed rules known (as on the site's decks page: no badge when the API gives no reason). */
  protected readonly illegal = computed(() => this.deck().legality.state === 'illegal');
  protected readonly showDraft = computed(() => this.variant() === 'mine' && this.deck().draft);
  protected readonly illegalLabel = computed(() => $localize`:@@ui.deckCard.illegalRules:Non légal : voir le détail de ${this.deck().name}:name:`);
  protected readonly link = computed(() => (this.openInEditor() ? ['/pages/decks', this.deck().id, 'edit', 'apercu'] : ['/pages/decks', this.deck().id]));
  protected readonly factionLogo = computed(() => {
    const code = this.deck().hero?.faction;
    return code ? factionIconSrc(code) || null : null;
  });
  protected readonly factionLabel = computed(() => factionName(this.deck().hero?.faction));
  protected readonly updatedLabel = computed(() => relativeTime(this.deck().updatedAt));
  protected readonly legalLabel = $localize`:@@ui.deckCard.legal:Légal`;
  protected readonly illegalText = $localize`:@@ui.deckCard.illegal:Non légal`;
  protected readonly publicLabel = $localize`:@@ui.deckCard.public:Public`;
  protected readonly privateLabel = $localize`:@@ui.deckCard.private:Privé`;
  protected readonly draftLabel = $localize`:@@ui.deckCard.draft:Archivé`;
  protected readonly winnerLabel = $localize`:@@ui.deckCard.winner:Gagnant`;
  protected readonly noHero = $localize`:@@ui.deckCard.noHero:Sans héros`;
  protected readonly duplicateLabel = computed(() => $localize`:@@ui.deckCard.duplicate:Dupliquer ${this.deck().name}:name:`);
  protected readonly likeLabel = computed(() => {
    const { name, likes } = this.deck();
    return likes === 1
      ? $localize`:@@ui.deckCard.likeOne:J’aime ${name}:name:, ${likes}:likes: j’aime`
      : $localize`:@@ui.deckCard.like:J’aime ${name}:name:, ${likes}:likes: j’aime`;
  });
  /** « 5 V – 2 D » and « 71 % » (community): the deck's games in tournament. */
  protected readonly record = computed(() => {
    const t = this.variant() === 'community' ? this.deck().tournament : null;
    if (!t) return null;
    const { num: nf, pct: pf } = formattersFor(uiLocale());
    const wins = nf.format(t.wins);
    const losses = nf.format(t.losses);
    const rate = t.winRate === null ? null : pf.format(t.winRate / 100);
    const count = t.tournaments.length;
    return {
      score: $localize`:@@ui.deckCard.record:${wins}:wins: V – ${losses}:losses: D`,
      rate,
      spoken: rate
        ? $localize`:@@ui.deckCard.recordSpokenRate:en tournoi ${wins}:wins: victoires, ${losses}:losses: défaites, ${rate}:rate: de victoires`
        : $localize`:@@ui.deckCard.recordSpoken:en tournoi ${wins}:wins: victoires, ${losses}:losses: défaites`,
      title:
        count === 1
          ? $localize`:@@ui.deckCard.recordTitleOne:Joué en tournoi : ${t.tournaments[0]}:tournament:`
          : count > 1
            ? $localize`:@@ui.deckCard.recordTitleMany:Joué dans ${count}:count: tournois : ${t.tournaments.join(', ')}:tournaments:`
            : $localize`:@@ui.deckCard.recordTitle:Joué en tournoi`,
    };
  });
  protected readonly ariaLabel = computed(() => {
    const d = this.deck();
    const v = this.variant();
    const countLabel =
      v !== 'community'
        ? (uiLocale() === 'fr' ? d.total <= 1 : d.total === 1)
          ? $localize`:@@ui.deckCard.countOne:${d.total}:count: carte`
          : $localize`:@@ui.deckCard.count:${d.total}:count: cartes`
        : null;
    const legality = d.legal ? this.legalLabel : this.illegal() ? this.illegalText : null;
    const visibility = v === 'mine' ? (d.isPublic ? this.publicLabel : this.privateLabel) : null;
    return [
      d.name,
      d.hero?.name || this.noHero,
      d.formatLabel,
      countLabel,
      legality,
      visibility,
      this.showDraft() ? this.draftLabel : null,
      d.winner ? this.winnerLabel : null,
      v === 'community' && d.author ? $localize`:@@ui.deckCard.by:par ${d.author}:author:` : null,
      this.record()?.spoken,
    ]
      .filter(Boolean)
      .join(', ');
  });
}
