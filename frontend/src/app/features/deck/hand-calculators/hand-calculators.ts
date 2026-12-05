import { Component, computed, input, linkedSignal, signal } from '@angular/core';
import { bestFraction, oddsGroups, pAtLeast, pAtLeastOne, pComboBoth, type OddsGroup } from '../../shared/domain/hand-odds';
import type { HydratedLine } from '../../shared/domain/models';
import { cardImageSources } from '../../shared/domain/card-art';
import { GROUP_LABELS, groupIdOfType } from '../../shared/domain/deck-view';
import { HAND_SIZE } from '../../shared/domain/test-hand';
import { AcCardSurface } from '../../../ui/containers';
import { AcCombobox, AcInput, type ComboOption } from '../../../ui/fields';
import { AcIcon } from '../../../ui/icon';
import { AcProbabilityBars, type AcProbabilityBar } from '../../../ui/metier';

/**
 * « Calculateurs »: odds of drawing chosen cards among n (1 to the deck size, 6 by default),
 * and of a two-card combo, as on the site.
 */
@Component({
  selector: 'app-hand-calculators',
  imports: [AcCardSurface, AcCombobox, AcInput, AcIcon, AcProbabilityBars],
  templateUrl: './hand-calculators.html',
  styleUrl: './hand-calculators.scss',
})
export class HandCalculators {
  readonly lines = input.required<HydratedLine[]>();

  /** Stable numeric id per `OddsGroup.key` so removing/reordering lines never remaps selected chips onto another card. */
  private readonly keyIds = new Map<string, number>();
  private nextId = 0;

  private readonly groups = computed(() => oddsGroups(this.lines()));
  private readonly indexedGroups = computed(() =>
    this.groups().map((g) => ({ ...g, stableId: this.idFor(g.key) })),
  );
  protected readonly deckSize = computed(() => this.groups().reduce((n, g) => n + g.qty, 0));
  /** Card thumbnails, grouped by type (the site's calculators list). */
  protected readonly options = computed<ComboOption[]>(() =>
    this.indexedGroups().map((g) => ({
      id: g.stableId,
      text: optionText(g),
      thumb: cardImageSources(g.reference)[0],
      group: GROUP_LABELS[groupIdOfType(g.type)].label,
    })),
  );

  protected readonly drawnInput = signal(String(HAND_SIZE));
  protected readonly drawn = computed(() => {
    const parsed = Number.parseInt(this.drawnInput(), 10);
    const n = Number.isNaN(parsed) ? HAND_SIZE : parsed;
    return Math.max(1, Math.min(n, this.deckSize() || HAND_SIZE));
  });

  protected readonly cards = linkedSignal<ComboOption[], ComboOption[]>({
    source: this.options,
    computation: (opts, prev) => reconcilePicked(opts, prev?.value),
  });
  protected readonly groupA = linkedSignal<ComboOption[], ComboOption[]>({
    source: this.options,
    computation: (opts, prev) => reconcilePicked(opts, prev?.value),
  });
  protected readonly groupB = linkedSignal<ComboOption[], ComboOption[]>({
    source: this.options,
    computation: (opts, prev) => reconcilePicked(opts, prev?.value),
  });

  protected readonly cardBars = computed<AcProbabilityBar[]>(() => {
    const K = this.copies(this.cards());
    const N = this.deckSize();
    const n = this.drawn();
    const at = (t: number) => (K ? pAtLeast(N, K, n, t) : null);
    return [
      { key: '0', label: '0', p: K ? 1 - pAtLeastOne(N, K, n) : null },
      { key: '1', label: '1+', p: at(1) },
      { key: '2', label: '2+', p: at(2) },
      { key: '3', label: '3+', p: at(3) },
    ];
  });
  protected readonly cardRatio = computed(() => {
    const K = this.copies(this.cards());
    return K ? this.ratioText(pAtLeast(this.deckSize(), K, this.drawn(), 1)) : '';
  });

  /** A combo needs two different cards: B drops what A already holds (A and B stay disjoint). */
  private readonly comboCopies = computed(() => {
    const a = this.groupA();
    const inA = new Set(a.map((o) => o.id));
    return { a: this.copies(a), b: this.copies(this.groupB().filter((o) => !inA.has(o.id))) };
  });
  protected readonly comboBars = computed<AcProbabilityBar[]>(() => {
    const { a, b } = this.comboCopies();
    const N = this.deckSize();
    const n = this.drawn();
    return [
      { key: 'a', label: 'A', p: a ? pAtLeastOne(N, a, n) : null },
      { key: 'b', label: 'B', p: b ? pAtLeastOne(N, b, n) : null },
      { key: 'ab', label: 'A + B', p: a && b ? pComboBoth(N, a, b, n) : null },
    ];
  });
  protected readonly comboRatio = computed(() => {
    const { a, b } = this.comboCopies();
    return a && b ? this.ratioText(pComboBoth(this.deckSize(), a, b, this.drawn())) : '';
  });

  private idFor(key: string): number {
    const existing = this.keyIds.get(key);
    if (existing !== undefined) return existing;
    const id = this.nextId++;
    this.keyIds.set(key, id);
    return id;
  }

  private copies(picked: ComboOption[]): number {
    const byId = new Map(this.indexedGroups().map((g) => [g.stableId, g.qty]));
    return picked.reduce((n, o) => n + (byId.get(o.id) ?? 0), 0);
  }

  /** « ≈ 3 sur 4 mains » (6 cards drawn), « ≈ 3 chances sur 4 » otherwise. */
  private ratioText(p: number): string {
    const f = bestFraction(p);
    if (!f) return '';
    return this.drawn() === HAND_SIZE
      ? $localize`:@@deck.calc.ratioHands:≈ ${f.x}:x: sur ${f.y}:y: mains`
      : $localize`:@@deck.calc.ratio:≈ ${f.x}:x: chances sur ${f.y}:y:`;
  }
}

/** Drops removed options and refreshes `text`/`thumb` for kept selections when `lines()` changes. */
function reconcilePicked(options: readonly ComboOption[], previous: readonly ComboOption[] | undefined): ComboOption[] {
  if (!previous?.length) return [];
  const byId = new Map(options.map((o) => [o.id, o]));
  return previous.flatMap((picked) => {
    const fresh = byId.get(picked.id);
    return fresh ? [fresh] : [];
  });
}

/** « Fée Clochette C ×3 »; a unique shows its costs instead (each unique is a card of its own). */
function optionText(g: OddsGroup): string {
  return `${g.name} ${g.rarity} ${g.unique ? `${g.mainCost}/${g.recallCost}` : `×${g.qty}`}`;
}
