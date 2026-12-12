import { Component, ElementRef, Injector, afterNextRender, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { illegalLabel, problemCount, type DeckLegality } from '../../shared/domain/deck-legality';
import { cardCount, rarityLimits } from '../../shared/domain/format-rules';
import { DeckStore } from '../../shared/domain/deck-store';
import { formatInfo } from '../../shared/domain/formats';
import { AcIconButton } from '../../../ui/buttons';
import { AcBadge, AcTerrainTotals } from '../../../ui/chips';
import { AcSkeleton } from '../../../ui/containers';
import { AcIcon } from '../../../ui/icon';
import { AcCardArt, AcCostCurve, AcRarityLimits, factionColor } from '../../../ui/metier';
import { AcOverlayService } from '../../../ui/overlay';
import { openHeroZoom } from '../../shared/card-zoom/card-zoom.overlay';

/** From this length the title takes one type size less, so that two lines keep the bar's height. */
const LONG_NAME = 40;

/**
 * The deck bar from 768 px, above the deck page and the editor: hero art, faction border, name (two lines at most),
 * format and badges, counts per type, cost curve, terrain totals, then the page's actions (`[barActions]`).
 * `reduced` (editor search and starting hand): one row, smaller art, a mini curve with the `highlight` bucket outlined.
 */
@Component({
  selector: 'app-deck-bar',
  imports: [NgTemplateOutlet, RouterLink, AcCardArt, AcCostCurve, AcRarityLimits, AcTerrainTotals, AcBadge, AcIcon, AcIconButton, AcSkeleton],
  host: { '[class.reduced]': 'reduced()', '[class.opening]': 'deck.opening()', '[attr.aria-busy]': 'deck.opening() || null' },
  templateUrl: './deck-bar.html',
  styleUrl: './deck-bar.scss',
})
export class DeckBar {
  protected readonly deck = inject(DeckStore);
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  private readonly overlay = inject(AcOverlayService);

  readonly reduced = input(false);
  readonly legality = input.required<DeckLegality>();
  /** Editor: the art opens « Choisir un héros », the settings button on it, the rename button next to the name, the number of problems. */
  readonly editable = input(false);
  /** Shows the problem count on the illegal badge while ownership is resolving (prevents reduced-bar width shift). */
  readonly showProblems = input(false);
  /** Bucket of the mini curve outlined (cost of the last card added). */
  readonly highlight = input<number | null>(null);
  readonly openSettings = output<void>();
  readonly changeHero = output<void>();
  readonly showLegality = output<void>();

  protected readonly renaming = signal(false);
  protected readonly border = computed(() => factionColor(this.deck.hero()?.faction));
  protected readonly long = computed(() => this.deck.name().length > LONG_NAME);
  /** Rares, Exalteds and Uniques against the format's caps. */
  protected readonly rarityLimits = computed(() => rarityLimits(this.deck.stats().rarity, this.deck.rules(), this.deck.hero()?.name));
  /** The total against the format's minimum (its maximum once over it). */
  protected readonly cardCount = computed(() => cardCount(this.deck.total(), this.deck.rules()));
  /** Green from the format's minimum to its maximum, red outside. */
  protected readonly totalTone = computed(() => {
    const { bound, outside } = this.cardCount();
    if (bound === null) return 'neutral';
    return outside ? 'red' : 'green';
  });
  protected readonly totalLabel = computed(() => {
    const { minCards = null, maxCards = null } = this.deck.rules() ?? {};
    const total = this.deck.total();
    if (minCards !== null && maxCards !== null && minCards !== maxCards) return $localize`:@@deck.bar.totalRange:${total}:total: cartes, de ${minCards}:min: à ${maxCards}:max: dans ce format`;
    if (minCards !== null) return $localize`:@@deck.bar.totalMin:${total}:total: cartes, ${minCards}:min: minimum dans ce format`;
    return '';
  });
  protected readonly formatLabel = computed(() => formatInfo(this.deck.format()).label);
  protected readonly problems = computed(() => problemCount(this.legality()));
  protected readonly illegalLabel = computed(() => illegalLabel(this.editable() || this.showProblems() ? this.problems() : 0));
  protected readonly labels = {
    legalDetails: $localize`:@@deck.bar.legalDetails:Légal : voir les règles du format`,
    illegalDetails: $localize`:@@deck.page.illegalDetails:Non légal : voir le détail`,
    settings: $localize`:@@ui.deckSummary.settings:Réglages du deck : héros, format, visibilité`,
    changeHero: $localize`:@@ui.deckSummary.changeHero:Changer de héros`,
    rename: $localize`:@@ui.editableTitle.rename:Renommer le deck`,
    name: $localize`:@@ui.editableTitle.label:Nom du deck`,
    public: $localize`:@@deck.page.public:Public`,
    private: $localize`:@@deck.page.private:Privé`,
  };
  protected readonly zoomLabel = computed(() => {
    const name = this.deck.hero()?.name;
    return name ? $localize`:@@ui.cardTile.zoom:Agrandir ${name}:name:` : this.labels.changeHero;
  });

  constructor() {
    effect(() => {
      if (!this.editable()) untracked(() => this.renaming.set(false));
    });
  }

  /**
   * The portrait: the hero's card large; on an editable deck, with « Changer de héros » (also the chip on the portrait).
   * No hero yet on an editable deck: the hero picker straight away.
   */
  protected zoomHero(): void {
    const hero = this.deck.hero();
    if (hero) openHeroZoom(this.overlay, hero, this.editable() ? () => this.changeHero.emit() : undefined);
    else if (this.editable()) this.changeHero.emit();
  }

  protected startRename(): void {
    if (!this.editable()) return;
    this.renaming.set(true);
    afterNextRender(
      () => {
        const field = this.el.querySelector<HTMLInputElement>('input.rename');
        field?.focus();
        field?.select();
      },
      { injector: this.injector },
    );
  }

  /** Enter or leaving the field keeps the name (an empty one is ignored), Escape cancels. */
  protected endRename(value: string | null, restoreFocus = false): void {
    if (!this.renaming()) return;
    this.renaming.set(false);
    const name = value?.trim();
    if (name && name !== this.deck.name() && this.editable()) this.deck.rename(name);
    if (restoreFocus) afterNextRender(() => this.el.querySelector<HTMLElement>('.rename-button')?.focus(), { injector: this.injector });
  }
}
