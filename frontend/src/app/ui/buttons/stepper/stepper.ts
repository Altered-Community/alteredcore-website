import { Component, computed, input, model } from '@angular/core';
import { AcIcon } from '../../icon';

/** Copy counter: `overlay` sits on card tiles, `inline` in deck rows. */
@Component({
  selector: 'ac-stepper',
  imports: [AcIcon],
  templateUrl: './stepper.html',
  styleUrl: './stepper.scss',
})
export class AcStepper {
  readonly value = model(0);
  readonly min = input(0);
  readonly max = input(3);
  readonly appearance = input<'overlay' | 'inline' | 'box'>('inline');
  /**
   * `vertical` (overlay): « + » on top, the count, « − » below, smaller buttons (28 px) whose hit area stays
   * `--ac-hit-min`; on the edge of a card tile on phones, clear of the card's text.
   */
  readonly orientation = input<'horizontal' | 'vertical'>('horizontal');
  /** The change cannot be taken yet: the buttons keep their place and refuse, rather than show a count nobody keeps. */
  readonly disabled = input(false);
  readonly label = input('');
  readonly itemName = input('');
  /** Why the count is a problem (too many copies): the count turns red, the text is its tooltip and is read out. */
  readonly issue = input('');

  protected readonly copiesLabel = $localize`:@@ui.stepper.copies:Exemplaires`;
  protected readonly decLabel = computed(() => {
    const name = this.itemName();
    return name ? $localize`:@@ui.stepper.removeOneOf:Retirer un exemplaire de ${name}:name:` : $localize`:@@ui.stepper.removeOne:Retirer un exemplaire`;
  });
  protected readonly incLabel = computed(() => {
    const name = this.itemName();
    return name ? $localize`:@@ui.stepper.addOneOf:Ajouter un exemplaire de ${name}:name:` : $localize`:@@ui.stepper.addOne:Ajouter un exemplaire`;
  });
  protected readonly iconSize = computed(() => (this.appearance() === 'overlay' && this.orientation() === 'horizontal' ? 16 : 14));

  step(delta: number): void {
    if (this.disabled()) return;
    const next = Math.max(this.min(), Math.min(this.max(), this.value() + delta));
    if (next !== this.value()) this.value.set(next);
  }
}
