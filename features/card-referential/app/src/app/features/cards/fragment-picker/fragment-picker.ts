import { Component, computed, inject, input, output, signal } from '@angular/core';
import { CardApiService } from '../../../core/card-api.service';
import {
  localizedValue,
  resolveEffectText,
  type EffectFragmentItem,
  type EffectFragmentRef,
  type KeywordEntry,
} from '../../../core/models';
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
  readonly required = input<boolean>(false);
  readonly disabled = input<boolean>(false);
  readonly label = input<string>('');

  readonly picked = output<PickedFragment | null>();

  protected readonly query = signal('');
  protected readonly open = signal(false);
  protected readonly loading = signal(false);
  protected readonly results = signal<EffectFragmentItem[]>([]);

  private timer: ReturnType<typeof setTimeout> | null = null;
  private seq = 0;

  private readonly keywordsByRef = computed<ReadonlyMap<string, KeywordEntry>>(
    () => new Map((this.store.referentials()?.keywords ?? []).map((k) => [k.reference, k])),
  );

  protected readonly selectedLabel = computed(() => {
    const sel = this.selected();
    if (!sel) return '';
    return this.formatFragmentText(sel.text, sel.id);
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

  protected onEscape(event: Event): void {
    if (!this.open()) return;
    event.stopPropagation();
    this.open.set(false);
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
    return this.formatFragmentText(item.text, item.idGd);
  }

  private formatFragmentText(text: Record<string, string> | undefined, id: number): string {
    const uiLang = this.store.uiLang();
    const raw = localizedValue(text, uiLang);
    if (!raw) return `#${id}`;
    const locale = uiLang === 'fr' ? 'fr_FR' : 'en_US';
    return resolveEffectText(raw, locale, this.keywordsByRef()) || raw;
  }

  private async searchNow(q: string): Promise<void> {
    const n = ++this.seq;
    this.loading.set(true);
    try {
      const res = await this.api.searchEffectFragments({
        q: q.trim(),
        type: this.fragmentType(),
        slot: this.slotFilter() ?? undefined,
        page: 1,
        pageSize: 30,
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
