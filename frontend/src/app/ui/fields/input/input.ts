import { Component, ElementRef, computed, forwardRef, input, model, output, viewChild } from '@angular/core';
import { NG_VALUE_ACCESSOR } from '@angular/forms';
import { AcIcon, type AcIconName } from '../../icon';
import { nextId, ValueAccessor } from '../value-accessor';
import { AcTextValue } from '../text-value';

/** Text field with optional label and leading icon: `ac-field` / `ac-input` (design-system/css/components/field.css). */
@Component({
  selector: 'ac-input',
  imports: [AcIcon, AcTextValue],
  host: { class: 'ac-field' },
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => AcInput), multi: true }],
  templateUrl: './input.html',
  styleUrl: './input.scss',
})
export class AcInput extends ValueAccessor<string> {
  readonly value = model('');
  readonly label = input('');
  readonly ariaLabel = input('');
  readonly placeholder = input('');
  readonly type = input('text');
  readonly icon = input<AcIconName | undefined>(undefined);
  /** A picture in the icon's place (`ac-input-icon__lead`: a terrain); without a visible label, `ariaLabel` is also its title. */
  readonly leadImage = input<string | null>(null);
  /** An `alteredicons` glyph in the icon's place (the hand or reserve symbol). */
  readonly leadGlyph = input<string | null>(null);
  readonly required = input(false);
  readonly invalid = input(false);
  readonly disabled = input(false);
  readonly clearable = input(false);
  /** Shown, not edited (a link to copy); focusing it selects the text. */
  readonly readonly = input(false);
  readonly autocomplete = input('off');
  readonly maxlength = input<number | null>(null);
  readonly describedBy = input<string | null>(null);
  readonly appearance = input<'default' | 'subtle'>('default');
  readonly inputmode = input<string | null>(null);
  readonly enterkeyhint = input<string | null>(null);
  readonly enter = output<string>();
  protected readonly id = nextId('ac-input');
  protected readonly isDisabled = computed(() => this.disabled() || this.formDisabled());
  protected readonly showClear = computed(() => this.clearable() && !this.readonly() && !this.isDisabled() && !!this.value());
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');

  override writeValue(v: string | null | undefined): void {
    this.value.set(v ?? '');
  }

  focus(): void {
    this.field()?.nativeElement.focus();
  }
}
