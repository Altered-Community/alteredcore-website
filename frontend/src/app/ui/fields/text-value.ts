import { Directive, ElementRef, effect, inject, input } from '@angular/core';

/**
 * `[acTextValue]` in place of `[value]` on a text field the user types in. `[value]` writes the field on every
 * keystroke (the model follows the field, the binding writes it back), and a write while the touch keyboard composes
 * a word (accents, suggestions, autocorrect) breaks the composition: letters lost or doubled, « é » that won't go in.
 * This one writes only a value the field doesn't already show, and waits for the end of a composition.
 */
@Directive({
  selector: 'input[acTextValue], textarea[acTextValue]',
  host: {
    '(compositionstart)': 'composing = true',
    // No write when it ends: the `input` event that goes with it (before or after, by browser) gives the model the field's value.
    '(compositionend)': 'composing = false',
  },
})
export class AcTextValue {
  private readonly el = inject<ElementRef<HTMLInputElement | HTMLTextAreaElement>>(ElementRef).nativeElement;
  readonly acTextValue = input<string | null | undefined>('');
  protected composing = false;

  constructor() {
    effect(() => this.write(this.acTextValue()));
  }

  private write(value: string | null | undefined): void {
    const v = value ?? '';
    if (!this.composing && this.el.value !== v) this.el.value = v;
  }
}
