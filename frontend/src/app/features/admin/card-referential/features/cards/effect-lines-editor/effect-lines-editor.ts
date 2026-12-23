import { UpperCasePipe } from '@angular/common';
import { Component, computed, inject, input, output } from '@angular/core';
import { goldTokens, markGoldTokens, type GoldToken } from '@ac/card-renderer';
import { localizedValue, type CardLocale } from '../../../core/models';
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
  /** Gold zones set by hand, by locale (`CardEffectLine.gold`). */
  gold: Record<string, string>;
}

/** The text of a Rare's ability line in one locale, split into the pieces printed in gold or not. */
export interface GoldLineView {
  locale: CardLocale;
  tokens: readonly GoldToken[];
  /** Set by hand, not deduced from the Common. */
  manual: boolean;
}

export interface GoldChangeEvent {
  uid: number;
  locale: CardLocale;
  /** The line's text with `#…#` marks; `null` for automatic zones. */
  marked: string | null;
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
  imports: [AcIcon, FragmentPicker, UpperCasePipe],
  templateUrl: './effect-lines-editor.html',
  styleUrl: './effect-lines-editor.scss',
})
export class EffectLinesEditor {
  protected readonly store = inject(ReferentialStore);

  readonly lines = input.required<readonly EditableEffectLine[]>();
  readonly disabled = input(false);
  readonly showReminders = input(false);
  /** By line `uid`; a line without a view has no gold text to edit. */
  readonly goldViews = input<ReadonlyMap<number, GoldLineView>>(new Map());
  readonly addMainLabel = input<string>($localize`:@@cardref.forge.addMain:Principal`);
  readonly conditionLabel = input<string>($localize`:@@cardref.effects.condition:Condition`);
  readonly emptyLabel = input<string>($localize`:@@cardref.effects.noneYet:Aucune capacité.`);

  readonly addLine = output<'MAIN_EFFECT' | 'ECHO_EFFECT'>();
  readonly fragmentChange = output<FragmentChangeEvent>();
  readonly moveLine = output<MoveLineEvent>();
  readonly removeLine = output<number>();
  readonly addReminder = output<ReminderChangeEvent>();
  readonly removeReminder = output<ReminderChangeEvent>();
  readonly goldChange = output<GoldChangeEvent>();

  /** Last piece clicked, where a Shift+click range starts. */
  private goldAnchor: { uid: number; locale: CardLocale; index: number } | null = null;

  protected readonly hasEchoLine = computed(() => this.lines().some((l) => l.slot === 'ECHO_EFFECT'));
  protected readonly echoLimitTitle = $localize`:@@cardref.effects.echoLimitHint:Une carte ne peut avoir qu’un seul effet de soutien.`;

  protected reminderLabel(id: string): string {
    const rem = this.store.referentials()?.reminders?.find((r) => r.id === id);
    if (!rem) return id;
    const text = localizedValue(rem.text, this.store.uiLang());
    return text ? `${id} · ${text}` : id;
  }

  protected toggleGold(uid: number, view: GoldLineView, index: number, extend: boolean): void {
    const { locale, tokens } = view;
    const anchor = this.goldAnchor;
    const from = extend && anchor?.uid === uid && anchor.locale === locale ? anchor.index : index;
    const gold = from === index ? !tokens[index].gold : !!tokens[from]?.gold;
    const [start, end] = from < index ? [from, index] : [index, from];
    const marked = markGoldTokens(
      tokens.map((t, i) => (t.markable && i >= start && i <= end ? { ...t, gold } : t)),
    );
    // Marking can split or join pieces: only keep the anchor while the indexes still hold.
    this.goldAnchor = goldTokens(marked).length === tokens.length ? { uid, locale, index } : null;
    this.goldChange.emit({ uid, locale, marked });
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
