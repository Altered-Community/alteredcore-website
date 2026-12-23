import { Component, computed, inject, input, output } from '@angular/core';
import { localizedValue } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { AcIcon } from '@ac/ui/icon';
import { FragmentPicker, type PickedFragment } from '../fragment-picker/fragment-picker';

export interface EditableEffectLine {
  uid: number;
  slot: 'MAIN_EFFECT' | 'ECHO_EFFECT';
  trigger: PickedFragment | null;
  condition: PickedFragment | null;
  output: PickedFragment | null;
  reminders: string[];
}

export interface FragmentChangeEvent {
  uid: number;
  part: 'trigger' | 'condition' | 'output';
  value: PickedFragment | null;
}

export interface MoveLineEvent {
  index: number;
  delta: -1 | 1;
}

export interface ReminderChangeEvent {
  uid: number;
  reminderId: string;
}

@Component({
  selector: 'ac-effect-lines-editor',
  imports: [AcIcon, FragmentPicker],
  templateUrl: './effect-lines-editor.html',
  styleUrl: './effect-lines-editor.scss',
})
export class EffectLinesEditor {
  protected readonly store = inject(ReferentialStore);

  readonly lines = input.required<readonly EditableEffectLine[]>();
  readonly disabled = input(false);
  readonly showReminders = input(false);
  readonly addMainLabel = input<string>($localize`:@@cardref.forge.addMain:Principal`);
  readonly conditionLabel = input<string>($localize`:@@cardref.effects.condition:Condition`);
  readonly emptyLabel = input<string>($localize`:@@cardref.effects.noneYet:Aucune capacité.`);

  readonly addLine = output<'MAIN_EFFECT' | 'ECHO_EFFECT'>();
  readonly fragmentChange = output<FragmentChangeEvent>();
  readonly moveLine = output<MoveLineEvent>();
  readonly removeLine = output<number>();
  readonly addReminder = output<ReminderChangeEvent>();
  readonly removeReminder = output<ReminderChangeEvent>();

  protected readonly hasEchoLine = computed(() => this.lines().some((l) => l.slot === 'ECHO_EFFECT'));
  protected readonly echoLimitTitle = $localize`:@@cardref.effects.echoLimitHint:Une carte ne peut avoir qu’un seul effet de soutien.`;

  protected reminderLabel(id: string): string {
    const rem = this.store.referentials()?.reminders?.find((r) => r.id === id);
    if (!rem) return id;
    const text = localizedValue(rem.text, this.store.uiLang());
    return text ? `${id} · ${text}` : id;
  }

  protected onAddReminder(uid: number, event: Event): void {
    const select = event.target;
    if (!(select instanceof HTMLSelectElement)) return;
    const value = select.value;
    select.value = '';
    if (!value.trim()) return;
    this.addReminder.emit({ uid, reminderId: value });
  }
}
