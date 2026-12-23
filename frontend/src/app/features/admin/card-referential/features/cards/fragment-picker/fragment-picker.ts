import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { CardApiService } from '../../../core/card-api.service';
import {
  localizedValue,
  resolveEffectText,
  type EffectFragmentItem,
  type EffectFragmentRef,
  type KeywordEntry,
} from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { errorMessage, inputValue } from '../../../core/utils';
import { AcIcon } from '@ac/ui/icon';

export interface PickedFragment {
  id: number;
  type: 'Trigger' | 'Condition' | 'Output';
  slot?: 'MAIN_EFFECT' | 'ECHO_EFFECT' | null;
  keywordReference: string | null;
  text: Record<string, string>;
}

let nextPickerId = 1;

@Component({
  selector: 'ac-fragment-picker',
  imports: [AcIcon],
  templateUrl: './fragment-picker.html',
  styleUrl: './fragment-picker.scss',
})
export class FragmentPicker {
  private readonly api = inject(CardApiService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly store = inject(ReferentialStore);
  protected readonly inputValue = inputValue;

  private readonly listboxEl = viewChild<ElementRef<HTMLElement>>('listboxEl');

  readonly fragmentType = input.required<'Trigger' | 'Condition' | 'Output'>();
  readonly slotFilter = input<'MAIN_EFFECT' | 'ECHO_EFFECT' | null>(null);
  readonly selected = input<EffectFragmentRef | PickedFragment | null>(null);
  readonly required = input<boolean>(false);
  readonly disabled = input<boolean>(false);
  readonly label = input<string>('');

  readonly picked = output<PickedFragment | null>();

  protected readonly inputId = `cr-fp-${nextPickerId++}`;
  protected readonly query = signal('');
  protected readonly open = signal(false);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly results = signal<EffectFragmentItem[]>([]);
  protected readonly activeIndex = signal(-1);
  protected readonly defaultListboxLabel = $localize`:@@cardref.effects.picker.listboxLabel:Suggestions de fragments`;

  private timer: ReturnType<typeof setTimeout> | null = null;
  private abortCtrl: AbortController | null = null;
  private seq = 0;

  private readonly keywordsByRef = computed<ReadonlyMap<string, KeywordEntry>>(
    () => new Map((this.store.referentials()?.keywords ?? []).map((k) => [k.reference, k])),
  );

  protected readonly selectedLabel = computed(() => {
    const sel = this.selected();
    if (!sel) return '';
    return this.formatFragmentText(sel.text, sel.id);
  });

  protected readonly activeDescendant = computed(() =>
    this.open() && this.activeIndex() >= 0 ? `${this.inputId}-opt-${this.activeIndex()}` : null,
  );

  protected readonly liveAnnouncement = computed(() => {
    if (this.error()) return this.error() ?? '';
    if (!this.open()) return '';
    if (this.loading()) return $localize`:@@cardref.common.loading:Chargement…`;
    const count = this.results().length;
    if (count === 0) return $localize`:@@cardref.effects.picker.empty:Aucun fragment correspondant.`;
    return $localize`:@@cardref.effects.picker.resultCount:${count}:count: fragment(s) trouvé(s).`;
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.cancelPending();
    });

    // Clear cached suggestions whenever the fragment type or slot filter changes.
    effect(() => {
      this.fragmentType();
      this.slotFilter();
      untracked(() => {
        this.cancelPending();
        this.results.set([]);
        this.error.set(null);
        this.loading.set(false);
        this.close();
      });
    });
  }

  protected onFocus(): void {
    if (this.disabled()) return;
    this.open.set(true);
    if (this.results().length === 0 && !this.loading()) {
      void this.searchNow(this.query());
    }
  }

  protected onInput(value: string): void {
    this.query.set(value);
    this.open.set(true);
    this.activeIndex.set(-1);
    this.error.set(null);
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.searchNow(value);
    }, 200);
  }

  protected onKeydown(event: KeyboardEvent): void {
    const list = this.results();
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!this.open()) {
        event.preventDefault();
        this.open.set(true);
        if (list.length === 0 && !this.loading()) {
          void this.searchNow(this.query());
        } else if (list.length > 0) {
          this.activeIndex.set(event.key === 'ArrowDown' ? 0 : list.length - 1);
          this.scrollActiveIntoView();
        }
        return;
      }
      event.preventDefault();
      if (list.length === 0) return;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      this.activeIndex.update((i) => {
        if (i < 0) return delta > 0 ? 0 : list.length - 1;
        return (i + delta + list.length) % list.length;
      });
      this.scrollActiveIntoView();
    } else if (event.key === 'Enter') {
      const idx = this.activeIndex();
      if (this.open() && idx >= 0 && idx < list.length) {
        event.preventDefault();
        this.choose(list[idx]);
      }
    } else if (event.key === 'Escape') {
      if (!this.open()) return;
      event.preventDefault();
      event.stopPropagation();
      this.close();
    }
  }

  protected onBlur(): void {
    this.cancelPending();
    this.loading.set(false);
    this.close();
  }

  protected onOptionMouseDown(event: MouseEvent, item: EffectFragmentItem): void {
    event.preventDefault();
    this.choose(item);
  }

  protected choose(item: EffectFragmentItem): void {
    this.cancelPending();
    this.close();
    this.query.set('');
    this.error.set(null);
    this.picked.emit({
      id: item.idGd,
      type: item.type,
      slot: item.slot,
      keywordReference: item.keywordReference,
      text: item.text,
    });
  }

  protected clear(): void {
    this.cancelPending();
    this.query.set('');
    this.error.set(null);
    this.results.set([]);
    this.close();
    this.picked.emit(null);
  }

  protected itemText(item: EffectFragmentItem): string {
    return this.formatFragmentText(item.text, item.idGd);
  }

  private cancelPending(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.abortCtrl?.abort();
    this.abortCtrl = null;
    this.seq++;
  }

  private close(): void {
    this.open.set(false);
    this.activeIndex.set(-1);
  }

  private scrollActiveIntoView(): void {
    const idx = this.activeIndex();
    if (idx < 0) return;
    queueMicrotask(() => {
      const list = this.listboxEl()?.nativeElement;
      const opt = list?.querySelector<HTMLElement>(`#${this.inputId}-opt-${idx}`);
      opt?.scrollIntoView?.({ block: 'nearest' });
    });
  }

  private formatFragmentText(text: Record<string, string> | undefined, id: number): string {
    const uiLang = this.store.uiLang();
    const raw = localizedValue(text, uiLang);
    if (!raw) return `#${id}`;
    const locale = uiLang === 'fr' ? 'fr_FR' : 'en_US';
    return resolveEffectText(raw, locale, this.keywordsByRef()) || raw;
  }

  private async searchNow(q: string): Promise<void> {
    this.abortCtrl?.abort();
    const ctrl = new AbortController();
    this.abortCtrl = ctrl;
    const n = ++this.seq;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.searchEffectFragments(
        {
          q: q.trim(),
          type: this.fragmentType(),
          slot: this.slotFilter() ?? undefined,
          page: 1,
          pageSize: 30,
        },
        ctrl.signal,
      );
      if (n !== this.seq || ctrl.signal.aborted || this.destroyRef.destroyed) return;
      this.results.set(res.items ?? []);
      this.activeIndex.set(-1);
    } catch (err) {
      if (n !== this.seq || ctrl.signal.aborted || this.destroyRef.destroyed) return;
      this.results.set([]);
      this.activeIndex.set(-1);
      this.error.set(errorMessage(err));
    } finally {
      if (n === this.seq && !this.destroyRef.destroyed) {
        this.loading.set(false);
        if (this.abortCtrl === ctrl) this.abortCtrl = null;
      }
    }
  }
}
