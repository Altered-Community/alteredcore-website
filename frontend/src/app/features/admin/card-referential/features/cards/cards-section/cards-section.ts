import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { AdminNavService } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import { localizedValue, type CardFamily } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ReleaseStatusService } from '../../../core/release-status.service';
import { errorMessage, inputValue, selectValue } from '../../../core/utils';
import { AcIcon } from '@ac/ui/icon';
import { AdminPagination } from '../../../../ui/admin-pagination/admin-pagination';
import { ReferentialHeaderActions } from '../../../ui/referential-header-actions/referential-header-actions';
import { CardForge } from '../card-forge/card-forge';
import { CreateFamily } from '../create-family/create-family';

@Component({
  selector: 'ac-cards-section',
  imports: [AcIcon, AdminPagination, CardForge, CreateFamily, ReferentialHeaderActions],
  templateUrl: './cards-section.html',
  styleUrl: './cards-section.scss',
})
export class CardsSection {
  private readonly api = inject(CardApiService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  protected readonly releaseStatus = inject(ReleaseStatusService);

  protected readonly inputValue = inputValue;
  protected readonly selectValue = selectValue;

  protected readonly qInput = signal(this.nav.state().q);
  protected readonly typeFilter = signal(this.nav.state().type);
  protected readonly loading = signal(false);
  protected readonly searching = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly items = signal<CardFamily[]>([]);
  protected readonly total = signal(0);
  protected readonly pageSize = signal(50);

  protected readonly paginationAriaLabel = $localize`:@@cardref.common.pagination:Pagination`;

  private listSeq = 0;
  private listAbortCtrl: AbortController | null = null;

  protected readonly canEdit = computed(() => !!this.store.context()?.sections.cards.canEdit);

  protected readonly mode = computed<'search' | 'create' | 'forge'>(() => {
    const s = this.nav.state();
    // `&new=1` only mounts the creation form for editors; read-only actors fall back to the search list.
    if (s.creating && this.canEdit()) return 'create';
    if (s.familyId || s.printRef) return 'forge';
    return 'search';
  });

  protected readonly totalPages = computed(() => Math.max(1, Math.ceil(this.total() / Math.max(1, this.pageSize()))));

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.listAbortCtrl?.abort();
      this.listAbortCtrl = null;
    });
    void this.store.ensureReferentialsLoaded();
    effect(() => {
      const s = this.nav.state();
      if (s.section === 'cardref-cards' && this.mode() === 'search') {
        this.qInput.set(s.q);
        this.typeFilter.set(s.type);
        void this.fetchFamilies(s.q, s.type, s.page);
      }
    });
    void this.releaseStatus.refresh();
  }

  protected async onSearchSubmit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.searching()) return;
    const q = this.qInput().trim();
    if (q && /^[A-Za-z0-9]+(_[A-Za-z0-9]+){2,}$/.test(q)) {
      this.searching.set(true);
      try {
        const card = await this.api.getCard(q.toUpperCase());
        this.nav.openPrint(card.print.reference, card.family.id);
        return;
      } catch {
        // Fall through to family search when the input is not an exact print reference.
      } finally {
        this.searching.set(false);
      }
    }
    this.nav.openSearch(q, this.typeFilter(), 1, true);
  }

  protected onTypeChange(type: string): void {
    this.typeFilter.set(type);
    this.nav.openSearch(this.qInput().trim(), type, 1, true);
  }

  protected goToPage(p: number): void {
    this.nav.openSearch(this.qInput().trim(), this.typeFilter(), p, true);
  }

  protected familyName(f: CardFamily): string {
    return localizedValue(f.name, this.store.uiLang()) || `#${f.id}`;
  }

  protected subTypesText(f: CardFamily): string {
    return (f.subTypes ?? []).map((s) => this.store.subTypeName(s)).join(', ');
  }

  protected refLabel(entry: { reference: string; name?: Record<string, string> }): string {
    return localizedValue(entry.name, this.store.uiLang()) || entry.reference;
  }

  private async fetchFamilies(q: string, type: string, page: number): Promise<void> {
    this.listAbortCtrl?.abort();
    const ctrl = new AbortController();
    this.listAbortCtrl = ctrl;
    const seq = ++this.listSeq;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.searchFamilies({ q, type, page, pageSize: 50 }, ctrl.signal);
      if (seq !== this.listSeq || ctrl.signal.aborted || this.destroyRef.destroyed) return;
      this.items.set(res.items ?? []);
      this.total.set(res.total ?? 0);
      this.pageSize.set(res.pageSize ?? 50);
    } catch (err) {
      if (seq === this.listSeq && !ctrl.signal.aborted && !this.destroyRef.destroyed) {
        this.error.set(errorMessage(err));
      }
    } finally {
      if (seq === this.listSeq && !this.destroyRef.destroyed) {
        this.loading.set(false);
        if (this.listAbortCtrl === ctrl) this.listAbortCtrl = null;
      }
    }
  }
}
