import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { AdminNavService, type LoreNavState } from '../../../core/admin-nav.service';
import { ApiError, CardApiService } from '../../../core/card-api.service';
import { localizedValue, type CardPrint, type LoreStoryItem } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ReleaseStatusService } from '../../../core/release-status.service';
import { checkboxChecked, errorMessage, inputValue, normalizeText, selectValue } from '../../../core/utils';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { EntityHistory } from '../../../ui/entity-history/entity-history';
import { FamilyAutocomplete, type FamilySuggestion } from '../../../ui/family-autocomplete/family-autocomplete';
import { AcIcon } from '@ac/ui/icon';
import { registerBeforeUnloadGuard } from '../../../../core/unsaved-changes';
import { AdminPagination } from '../../../../ui/admin-pagination/admin-pagination';
import { ReferentialHeaderActions } from '../../../ui/referential-header-actions/referential-header-actions';
import { ToastService } from '../../../ui/toast/toast.service';

const LONG_FIELDS = [
  'flavorTextEn',
  'flavorTextFr',
  'inspirationEn',
  'inspirationFr',
  'storyEn',
  'storyFr',
] as const;

type LongFieldKey = (typeof LONG_FIELDS)[number];

export const DEFAULT_LORE_AUTHOR = 'Yoshi';

export function buildLoreCardOptions(prints: readonly CardPrint[], setNameOf: (ref: string) => string): { key: string; label: string }[] {
  const seen = new Map<string, string>();
  for (const p of prints) {
    const parts = p.reference.split('_');
    if (parts.length < 5 || (parts[0] !== 'ALT' && parts[0] !== 'FAN')) continue;
    const key = parts.slice(0, 5).join('_');
    if (!seen.has(key)) {
      const setLabel = setNameOf(p.setReference);
      seen.set(key, setLabel ? `${key} · ${setLabel}` : key);
    }
  }
  return [...seen.entries()].map(([key, label]) => ({ key, label }));
}

function emptyLongValues(): Record<LongFieldKey, string> {
  return {
    flavorTextEn: '',
    flavorTextFr: '',
    inspirationEn: '',
    inspirationFr: '',
    storyEn: '',
    storyFr: '',
  };
}

@Component({
  selector: 'ac-lore-section',
  imports: [AcIcon, AdminPagination, EntityHistory, FamilyAutocomplete, ReferentialHeaderActions],
  templateUrl: './lore-section.html',
  styleUrl: './lore-section.scss',
})
export class LoreSection {
  private readonly api = inject(CardApiService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  private readonly releaseStatus = inject(ReleaseStatusService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);
  protected readonly inputValue = inputValue;
  protected readonly selectValue = selectValue;
  protected readonly checkboxChecked = checkboxChecked;

  protected readonly navState = computed<LoreNavState>(() => this.nav.state().lore);
  protected readonly canEdit = computed(() => !!this.store.context()?.sections.lore.canEdit);
  protected readonly isFormMode = computed(() => !!(this.navState().id || (this.navState().creating && this.canEdit())));
  protected readonly headerHistoryParams = computed(() => {
    const id = this.navState().id;
    return id
      ? { domain: 'lore_rulings', entityType: 'loreStory', entityKey: id }
      : { domain: 'lore_rulings', entityType: 'loreStory' };
  });

  // List state
  protected readonly qInput = signal('');
  protected readonly unresolvedInput = signal(false);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly items = signal<LoreStoryItem[]>([]);
  protected readonly total = signal(0);
  protected readonly pageSize = signal(50);
  protected readonly totalPages = computed(() => Math.max(1, Math.ceil(this.total() / Math.max(1, this.pageSize()))));

  // Form state
  protected readonly formLoading = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly deleting = signal(false);
  protected readonly current = signal<LoreStoryItem | null>(null);
  protected readonly cardFamilyId = signal<number | null>(null);
  protected readonly familyName = signal('');
  private readonly rawType = signal('');
  private readonly pickedTypeLabel = signal('');
  private readonly rawPrints = signal<CardPrint[]>([]);
  private readonly loadedCardRef = signal('');
  protected readonly cardType = computed(() => {
    const raw = this.rawType();
    return raw ? this.store.cardTypeName(raw) : this.pickedTypeLabel();
  });
  protected readonly cardOptions = computed(() => {
    const opts = buildLoreCardOptions(this.rawPrints(), (ref) => this.store.setName(ref));
    const currentCardRef = this.loadedCardRef();
    if (currentCardRef && !opts.some((o) => o.key === currentCardRef)) {
      opts.push({ key: currentCardRef, label: currentCardRef });
    }
    return opts;
  });
  protected readonly cardReference = signal('');
  protected readonly date = signal('');
  protected readonly narrator = signal('');
  protected readonly author = signal(DEFAULT_LORE_AUTHOR);
  protected readonly longValues = signal<Record<LongFieldKey, string>>(emptyLongValues());
  protected readonly reason = signal('');
  protected readonly historyRefresh = signal(0);

  protected readonly longFields = LONG_FIELDS;
  private listSeq = 0;
  private formSeq = 0;
  private cardsSeq = 0;
  private listAbort: AbortController | null = null;
  private detailAbort: AbortController | null = null;
  private cardsAbort: AbortController | null = null;
  private lastModeKey: string | null = null;

  protected readonly editTitle = computed(() => {
    const state = this.navState();
    if (!state.id) return $localize`:@@cardref.lore.new:Nouveau lore`;
    const cur = this.current();
    const base = cur ? this.displayTitle(cur) : $localize`:@@cardref.lore.untitled:(sans titre)`;
    return cur?.cardReference ? `${base} · ${cur.cardReference}` : base;
  });

  protected readonly historyHeading = $localize`:@@cardref.links.history:Historique`;

  protected readonly hasUnsavedChanges = computed(() => {
    if (!this.isFormMode() || !this.canEdit()) return false;
    if (this.reason().trim() !== '') return true;
    const long = this.longValues();
    const cur = this.current();
    if (cur) {
      return (
        (this.cardFamilyId() ?? null) !== (cur.cardFamilyId ?? null) ||
        normalizeText(this.cardReference()) !== normalizeText(cur.cardReference) ||
        normalizeText(this.date()) !== normalizeText(cur.date) ||
        normalizeText(this.narrator()) !== normalizeText(cur.narrator) ||
        normalizeText(this.author()) !== normalizeText(cur.author) ||
        LONG_FIELDS.some((k) => normalizeText(long[k]) !== normalizeText(cur[k]))
      );
    }
    if (this.navState().creating && !this.navState().id) {
      return (
        (this.cardFamilyId() ?? null) !== (this.navState().familyId ?? null) ||
        this.cardReference().trim() !== '' ||
        this.date().trim() !== '' ||
        this.narrator().trim() !== '' ||
        this.author().trim() !== DEFAULT_LORE_AUTHOR ||
        LONG_FIELDS.some((k) => normalizeText(long[k]) !== '')
      );
    }
    return false;
  });

  constructor() {
    registerBeforeUnloadGuard(() => this.hasUnsavedChanges(), this.destroyRef);
    const unregisterGuard = this.nav.registerUnsavedGuard((next, current) => {
      if (current.section !== 'cardref-lore') return true;
      if (
        next.section === 'cardref-lore' &&
        next.lore.id === current.lore.id &&
        next.lore.creating === current.lore.creating &&
        next.lore.familyId === current.lore.familyId
      ) {
        return true;
      }
      return this.canLeave();
    });
    this.destroyRef.onDestroy(() => {
      unregisterGuard();
      this.listAbort?.abort();
      this.detailAbort?.abort();
      this.cardsAbort?.abort();
    });
    void this.store.ensureReferentialsLoaded();
    void this.releaseStatus.refresh();
    effect(() => {
      const s = this.navState();
      if (s.id) {
        const key = `edit:${s.id}`;
        if (key !== this.lastModeKey) {
          this.lastModeKey = key;
          this.listAbort?.abort();
          void this.loadDetail(s.id);
        }
        return;
      }
      if (s.creating && this.canEdit()) {
        const key = `create:${s.familyId ?? ''}`;
        if (key !== this.lastModeKey) {
          this.lastModeKey = key;
          this.listAbort?.abort();
          this.initCreate(s.familyId);
        }
        return;
      }
      const key = `list:${s.q}\0${s.unresolved ? 1 : 0}\0${s.page}`;
      if (key !== this.lastModeKey) {
        this.lastModeKey = key;
        this.formSeq++;
        this.cardsSeq++;
        this.detailAbort?.abort();
        this.cardsAbort?.abort();
        this.formLoading.set(false);
        this.formError.set(null);
        this.current.set(null);
        this.qInput.set(s.q);
        this.unresolvedInput.set(s.unresolved);
        void this.loadList(s.q, s.unresolved, s.page);
      }
    });
  }

  async canLeave(): Promise<boolean> {
    if (this.saving() || this.deleting()) return false;
    if (!this.hasUnsavedChanges()) return true;
    return this.confirm.ask({
      title: $localize`:@@cardref.common.unsavedTitle:Modifications non enregistrées`,
      message: $localize`:@@cardref.common.unsavedMsg:Des modifications non enregistrées seront perdues. Continuer quand même ?`,
      confirmLabel: $localize`:@@cardref.common.discard:Ignorer les modifications`,
      danger: true,
    });
  }

  protected displayTitle(item: LoreStoryItem): string {
    return item.name || item.unresolvedCardReference || $localize`:@@cardref.lore.untitled:(sans titre)`;
  }

  protected longFieldLabel(field: LongFieldKey): string {
    switch (field) {
      case 'flavorTextEn':
        return $localize`:@@cardref.lore.flavorTextEn:Texte d'ambiance (EN)`;
      case 'flavorTextFr':
        return $localize`:@@cardref.lore.flavorTextFr:Texte d'ambiance (FR)`;
      case 'inspirationEn':
        return $localize`:@@cardref.lore.inspirationEn:Inspiration (EN)`;
      case 'inspirationFr':
        return $localize`:@@cardref.lore.inspirationFr:Inspiration (FR)`;
      case 'storyEn':
        return $localize`:@@cardref.lore.storyEn:Histoire (EN)`;
      case 'storyFr':
        return $localize`:@@cardref.lore.storyFr:Histoire (FR)`;
    }
  }

  protected setLongValue(field: LongFieldKey, value: string): void {
    this.longValues.update((cur) => ({ ...cur, [field]: value }));
  }

  protected onSearchSubmit(event: Event): void {
    event.preventDefault();
    this.nav.openLore({ q: this.qInput().trim(), unresolved: this.unresolvedInput(), page: 1, id: null, creating: false }, true);
  }

  protected goToPage(page: number): void {
    this.nav.openLore({ page: Math.max(1, page) }, true);
  }

  protected familyDisplay(item: LoreStoryItem): string {
    return localizedValue(item.familyName, this.store.uiLang()) || (item.cardFamilyId ? `#${item.cardFamilyId}` : '');
  }

  protected onFamilyPicked(suggestion: FamilySuggestion): void {
    if (suggestion.id === this.cardFamilyId()) return;
    this.cardFamilyId.set(suggestion.id);
    this.familyName.set(suggestion.name);
    this.rawType.set('');
    this.pickedTypeLabel.set(suggestion.type);
    this.rawPrints.set([]);
    this.loadedCardRef.set('');
    this.cardReference.set('');
    void this.loadFamilyCards(suggestion.id, '');
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.saving() || !this.canEdit()) return;
    const startId = this.navState().id;
    const startCreating = this.navState().creating;
    if (startId && !this.current()) return;
    this.saving.set(true);
    this.formError.set(null);
    try {
      const prevFamId = this.current()?.cardFamilyId ?? null;
      const long = this.longValues();
      const body: Record<string, unknown> = {
        cardReference: this.cardReference().trim(),
        date: this.date().trim(),
        narrator: this.narrator().trim(),
        author: this.author().trim(),
        flavorTextEn: normalizeText(long.flavorTextEn),
        flavorTextFr: normalizeText(long.flavorTextFr),
        inspirationEn: normalizeText(long.inspirationEn),
        inspirationFr: normalizeText(long.inspirationFr),
        storyEn: normalizeText(long.storyEn),
        storyFr: normalizeText(long.storyFr),
        reason: this.reason().trim() || null,
      };
      if (this.cardFamilyId()) {
        body['cardFamilyId'] = this.cardFamilyId();
      }
      const saved = startId ? await this.api.updateLore(startId, body) : await this.api.createLore(body);
      this.toast.show($localize`:@@cardref.lore.saved:Lore enregistré : visible dès maintenant sur les pages des cartes ; exporté dans CardsData avec la prochaine release.`);
      void this.releaseStatus.refresh();
      if (this.navState().id !== startId || this.navState().creating !== startCreating) return;
      this.reason.set('');
      if (startId) {
        this.applyLore(saved);
        if (saved.cardFamilyId && saved.cardFamilyId !== prevFamId) {
          void this.loadFamilyCards(saved.cardFamilyId, saved.cardReference ?? '');
        } else if (saved.cardFamilyId) {
          this.loadedCardRef.set(saved.cardReference ?? '');
        } else {
          this.cardsSeq++;
          this.rawPrints.set([]);
          this.loadedCardRef.set(saved.cardReference ?? '');
        }
        this.historyRefresh.update((v) => v + 1);
      } else {
        this.nav.runWithoutGuard(() => this.nav.openLore({ id: saved.id, creating: false, familyId: null }));
      }
    } catch (err) {
      if (this.navState().id === startId && this.navState().creating === startCreating) {
        this.formError.set(errorMessage(err));
      }
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(): Promise<void> {
    const id = this.navState().id;
    if (!id || this.deleting() || !this.canEdit() || !this.current()) return;
    const ok = await this.confirm.ask({
      title: $localize`:@@cardref.lore.deleteTitle:Supprimer cette histoire ?`,
      message: $localize`:@@cardref.lore.deleteText:L'histoire est retirée de CardApi et des pages des cartes immédiatement ; l'export CardsData enregistre la suppression avec la prochaine release.`,
      confirmLabel: $localize`:@@cardref.common.delete:Supprimer`,
      danger: true,
    });
    if (!ok || this.navState().id !== id || !this.canEdit()) return;
    this.deleting.set(true);
    this.formError.set(null);
    try {
      await this.api.deleteLore(id, this.reason().trim() || null);
      this.toast.show($localize`:@@cardref.lore.deleted:Lore supprimé : retiré dès maintenant des pages des cartes ; l'export CardsData suit avec la prochaine release.`);
      void this.releaseStatus.refresh();
      if (this.navState().id !== id) return;
      this.nav.runWithoutGuard(() => this.nav.openLore({ id: null, creating: false, familyId: null }));
    } catch (err) {
      if (this.navState().id === id) {
        this.formError.set(errorMessage(err));
      }
    } finally {
      this.deleting.set(false);
    }
  }

  protected onHistoryReverted(): void {
    void this.releaseStatus.refresh();
    const id = this.navState().id;
    if (id) void this.loadDetail(id, { silent: true });
  }

  private async loadList(q: string, unresolved: boolean, page: number): Promise<void> {
    this.listAbort?.abort();
    const controller = new AbortController();
    this.listAbort = controller;
    const seq = ++this.listSeq;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.searchLore({ q: q.trim(), unresolved, page, pageSize: 50 }, controller.signal);
      if (seq !== this.listSeq || controller.signal.aborted) return;
      this.items.set(res.items ?? []);
      this.total.set(res.total ?? 0);
      this.pageSize.set(res.pageSize ?? 50);
    } catch (err) {
      if (seq === this.listSeq && !controller.signal.aborted) this.error.set(errorMessage(err));
    } finally {
      if (seq === this.listSeq) this.loading.set(false);
    }
  }

  private resetFormSignals(): void {
    this.current.set(null);
    this.cardFamilyId.set(null);
    this.familyName.set('');
    this.rawType.set('');
    this.pickedTypeLabel.set('');
    this.rawPrints.set([]);
    this.loadedCardRef.set('');
    this.cardReference.set('');
    this.date.set('');
    this.narrator.set('');
    this.author.set(DEFAULT_LORE_AUTHOR);
    this.longValues.set(emptyLongValues());
    this.reason.set('');
  }

  private applyLore(lore: LoreStoryItem): void {
    this.current.set(lore);
    this.cardFamilyId.set(lore.cardFamilyId ?? null);
    this.familyName.set(localizedValue(lore.familyName, this.store.uiLang()) || lore.name || '');
    this.rawType.set(lore.type ?? '');
    this.pickedTypeLabel.set('');
    this.cardReference.set(lore.cardReference ?? '');
    this.date.set(lore.date ?? '');
    this.narrator.set(lore.narrator ?? '');
    this.author.set(lore.author ?? '');
    this.longValues.set({
      flavorTextEn: lore.flavorTextEn ?? '',
      flavorTextFr: lore.flavorTextFr ?? '',
      inspirationEn: lore.inspirationEn ?? '',
      inspirationFr: lore.inspirationFr ?? '',
      storyEn: lore.storyEn ?? '',
      storyFr: lore.storyFr ?? '',
    });
    this.reason.set('');
  }

  private initCreate(familyId: number | null): void {
    const seq = ++this.formSeq;
    this.cardsSeq++;
    this.detailAbort?.abort();
    this.cardsAbort?.abort();
    this.formLoading.set(false);
    this.formError.set(null);
    this.resetFormSignals();
    this.cardFamilyId.set(familyId);
    if (familyId) void this.loadFamilyCards(familyId, '', seq);
  }

  private async loadDetail(id: string, options?: { silent?: boolean }): Promise<void> {
    const silent = options?.silent ?? false;
    this.detailAbort?.abort();
    const controller = new AbortController();
    this.detailAbort = controller;
    const seq = ++this.formSeq;
    if (!silent) {
      this.cardsSeq++;
      this.cardsAbort?.abort();
      this.resetFormSignals();
      this.formLoading.set(true);
    }
    this.formError.set(null);
    try {
      const lore = await this.api.getLore(id, controller.signal);
      if (seq !== this.formSeq || controller.signal.aborted || this.navState().id !== id) return;
      this.applyLore(lore);
      if (lore.cardFamilyId) {
        await this.loadFamilyCards(lore.cardFamilyId, lore.cardReference ?? '', seq);
      } else {
        this.cardsSeq++;
        this.cardsAbort?.abort();
        this.rawPrints.set([]);
        this.loadedCardRef.set(lore.cardReference ?? '');
      }
    } catch (err) {
      if (seq === this.formSeq && !controller.signal.aborted) {
        if (!silent || (err instanceof ApiError && err.status === 404)) this.current.set(null);
        this.formError.set(errorMessage(err));
      }
    } finally {
      if (seq === this.formSeq && !silent) this.formLoading.set(false);
    }
  }

  private async loadFamilyCards(familyId: number, currentCardRef: string, expectedFormSeq?: number): Promise<void> {
    this.cardsAbort?.abort();
    const controller = new AbortController();
    this.cardsAbort = controller;
    const seq = ++this.cardsSeq;
    try {
      const res = await this.api.getFamily(familyId, controller.signal);
      if (seq !== this.cardsSeq || controller.signal.aborted) return;
      if (expectedFormSeq !== undefined && expectedFormSeq !== this.formSeq) return;
      const famName = localizedValue(res.family.name, this.store.uiLang());
      if (famName) this.familyName.set(famName);
      this.rawType.set(res.family.cardTypeReference ?? '');
      this.pickedTypeLabel.set('');
      this.rawPrints.set(res.prints ?? []);
      this.loadedCardRef.set(currentCardRef);
    } catch {
      if (seq !== this.cardsSeq || controller.signal.aborted) return;
      if (expectedFormSeq !== undefined && expectedFormSeq !== this.formSeq) return;
      this.rawPrints.set([]);
      this.loadedCardRef.set(currentCardRef);
    }
  }
}
