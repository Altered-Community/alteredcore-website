import { Component, computed, inject, input, output, signal } from '@angular/core';
import { CardApiService } from '../../../core/card-api.service';
import { localizedValue, type EffectFragmentItem, type EffectFragmentRef } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { AcIcon } from '../../../ui/icon/icon';

export interface PickedFragment {
  id: number;
  type: 'Trigger' | 'Condition' | 'Output';
  slot?: 'MAIN_EFFECT' | 'ECHO_EFFECT' | null;
  keywordReference: string | null;
  text: Record<string, string>;
}

@Component({
  selector: 'ac-fragment-picker',
  imports: [AcIcon],
  templateUrl: './fragment-picker.html',
  styleUrl: './fragment-picker.scss',
})
export class FragmentPicker {
  private readonly api = inject(CardApiService);
  protected readonly store = inject(ReferentialStore);

  readonly fragmentType = input.required<'Trigger' | 'Condition' | 'Output'>();
  readonly slotFilter = input<'MAIN_EFFECT' | 'ECHO_EFFECT' | null>(null);
  readonly selected = input<EffectFragmentRef | PickedFragment | null>(null);
  readonly optional = input<boolean>(false);
  readonly disabled = input<boolean>(false);
  readonly label = input<string>('');

  readonly picked = output<PickedFragment | null>();

  protected readonly query = signal('');
  protected readonly open = signal(false);
  protected readonly loading = signal(false);
  protected readonly results = signal<EffectFragmentItem[]>([]);

  private timer: ReturnType<typeof setTimeout> | null = null;
  private seq = 0;

  protected readonly selectedLabel = computed(() => {
    const sel = this.selected();
    if (!sel) return '';
    return localizedValue(sel.text, this.store.uiLang()) || `#${sel.id}`;
  });

  protected onFocus(): void {
    if (this.disabled()) return;
    this.open.set(true);
    if (this.results().length === 0) {
      void this.searchNow('');
    }
  }

  protected onInput(value: string): void {
    this.query.set(value);
    this.open.set(true);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.searchNow(value), 200);
  }

  protected onBlur(): void {
    setTimeout(() => this.open.set(false), 160);
  }

  protected choose(item: EffectFragmentItem): void {
    this.open.set(false);
    this.query.set('');
    this.picked.emit({
      id: item.idGd,
      type: item.type,
      slot: item.slot,
      keywordReference: item.keywordReference,
      text: item.text,
    });
  }

  protected clear(): void {
    this.query.set('');
    this.picked.emit(null);
  }

  protected itemText(item: EffectFragmentItem): string {
    return localizedValue(item.text, this.store.uiLang()) || `#${item.idGd}`;
  }

  private async searchNow(q: string): Promise<void> {
    const n = ++this.seq;
    this.loading.set(true);
    try {
      const res = await this.api.searchEffectFragments({
        q: q.trim(),
        type: this.fragmentType(),
        slot: this.fragmentType() === 'Trigger' ? (this.slotFilter() ?? undefined) : undefined,
        page: 1,
        pageSize: 20,
      });
      if (n !== this.seq) return;
      this.results.set(res.items ?? []);
    } catch {
      if (n === this.seq) this.results.set([]);
    } finally {
      if (n === this.seq) this.loading.set(false);
    }
  }
}
