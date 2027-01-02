import { Component, DestroyRef, ElementRef, effect, inject, input, output, signal, viewChildren } from '@angular/core';
import { AdminNavService } from '../../core/admin-nav.service';
import { CardApiService } from '../../core/card-api.service';
import { localizedValue } from '../../core/models';
import { ReferentialStore } from '../../core/referential.store';
import { errorMessage, inputValue, normalizeSearch } from '../../core/utils';
import { AcIcon } from '@ac/ui/icon';

export interface FamilySuggestion {
  id: number;
  name: string;
  type: string;
}

@Component({
  selector: 'ac-family-autocomplete',
  imports: [AcIcon],
  templateUrl: './family-autocomplete.html',
  styleUrl: './family-autocomplete.scss',
})
export class FamilyAutocomplete {
  private readonly api = inject(CardApiService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  private readonly optionEls = viewChildren<ElementRef<HTMLElement>>('optEl');
  protected readonly inputValue = inputValue;

  readonly inputId = input('cr-family-search');
  readonly familyId = input<number | null>(null);
  readonly familyName = input('');
  readonly disabled = input(false);
  readonly required = input(false);
  readonly unresolvedRef = input<string | null>(null);
  readonly label = input($localize`:@@cardref.lore.family:Famille de cartes`);
  readonly placeholder = input($localize`:@@cardref.lore.familyPlaceholder:Nom de la carte…`);
  readonly hint = input($localize`:@@cardref.lore.familyHint:Cherchez-la par son nom. Modifiable, pas supprimable.`);
  readonly emptyText = input($localize`:@@cardref.lore.familyNone:Aucune famille de cartes ne porte ce nom.`);

  readonly picked = output<FamilySuggestion>();

  protected readonly text = signal('');
  protected readonly items = signal<FamilySuggestion[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly open = signal(false);
  protected readonly activeIndex = signal(-1);
  protected readonly liveAnnouncement = signal('');

  private committedText = '';
  private timer: ReturnType<typeof setTimeout> | null = null;
  private abortCtrl: AbortController | null = null;
  private reqSeq = 0;

  constructor() {
    this.destroyRef.onDestroy(() => {
      if (this.timer) clearTimeout(this.timer);
      this.abortCtrl?.abort();
    });
    effect(() => {
      const name = this.familyName();
      const id = this.familyId();
      const display = name || (id ? String(id) : '');
      this.committedText = display;
      this.text.set(display);
    });
    effect(() => {
      const idx = this.activeIndex();
      if (!this.open() || idx < 0) return;
      const el = this.optionEls()[idx]?.nativeElement;
      el?.scrollIntoView?.({ block: 'nearest' });
    });
  }

  protected onInput(raw: string): void {
    this.text.set(raw);
    if (this.timer) clearTimeout(this.timer);
    this.abortCtrl?.abort();
    this.abortCtrl = null;
    this.error.set(null);
    const q = raw.trim();
    if (q.length < 2) {
      this.reqSeq++;
      this.loading.set(false);
      this.items.set([]);
      this.liveAnnouncement.set('');
      this.close();
      return;
    }
    this.timer = setTimeout(() => {
      const seq = ++this.reqSeq;
      const ctrl = new AbortController();
      this.abortCtrl = ctrl;
      this.loading.set(true);
      this.error.set(null);
      this.open.set(true);
      void this.api
        .searchFamilies({ q, pageSize: 20 }, ctrl.signal)
        .then((res) => {
          if (seq !== this.reqSeq) return;
          const uiLang = this.store.uiLang();
          const qNorm = normalizeSearch(q);
          const mapped: FamilySuggestion[] = (res.items ?? []).map((f) => ({
            id: f.id,
            name: localizedValue(f.name, uiLang) || `#${f.id}`,
            type: this.store.cardTypeName(f.cardTypeReference),
          }));
          mapped.sort((a, b) => {
            const aStarts = normalizeSearch(a.name).startsWith(qNorm) ? 0 : 1;
            const bStarts = normalizeSearch(b.name).startsWith(qNorm) ? 0 : 1;
            if (aStarts !== bStarts) return aStarts - bStarts;
            const cmp = a.name.localeCompare(b.name);
            return cmp !== 0 ? cmp : a.id - b.id;
          });
          this.items.set(mapped);
          this.activeIndex.set(-1);
          this.open.set(true);
          this.liveAnnouncement.set(mapped.length === 0 ? this.emptyText() : `${mapped.length}`);
        })
        .catch((err) => {
          if (ctrl.signal.aborted || seq !== this.reqSeq) return;
          const msg = errorMessage(err);
          this.items.set([]);
          this.error.set(msg);
          this.open.set(true);
          this.liveAnnouncement.set(msg);
        })
        .finally(() => {
          if (seq === this.reqSeq) {
            this.loading.set(false);
            if (this.abortCtrl === ctrl) this.abortCtrl = null;
          }
        });
    }, 200);
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (!this.open()) return;
    const list = this.items();
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (list.length === 0) return;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      this.activeIndex.update((i) => (i + delta + list.length) % list.length);
    } else if (event.key === 'Enter') {
      const idx = this.activeIndex();
      if (idx >= 0 && idx < list.length) {
        event.preventDefault();
        this.select(list[idx]);
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    }
  }

  protected onBlur(): void {
    if (this.timer) clearTimeout(this.timer);
    this.abortCtrl?.abort();
    this.abortCtrl = null;
    this.reqSeq++;
    this.loading.set(false);
    this.error.set(null);
    this.close();
    this.text.set(this.committedText);
  }

  protected select(item: FamilySuggestion): void {
    this.close();
    this.error.set(null);
    this.committedText = item.name;
    this.text.set(item.name);
    this.picked.emit(item);
  }

  protected onOptionMouseDown(event: MouseEvent, item: FamilySuggestion): void {
    event.preventDefault();
    this.select(item);
  }

  protected activeDescendant(): string | null {
    return this.open() && this.activeIndex() >= 0 ? `${this.inputId()}-opt-${this.activeIndex()}` : null;
  }

  private close(): void {
    this.open.set(false);
    this.activeIndex.set(-1);
  }
}
