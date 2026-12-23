import { UpperCasePipe } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { AdminNavService, type RulingsNavState } from '../../../core/admin-nav.service';
import { ApiError, CardApiService } from '../../../core/card-api.service';
import {
  CARD_LOCALES,
  localizedValue,
  type CardLocale,
  type RulingItem,
  type RulingScopeChoice,
} from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ReleaseStatusService } from '../../../core/release-status.service';
import { detailsOpen, diffLocaleMap, errorMessage, inputValue, normalizeText } from '../../../core/utils';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { EntityHistory } from '../../../ui/entity-history/entity-history';
import { FamilyAutocomplete, type FamilySuggestion } from '../../../ui/family-autocomplete/family-autocomplete';
import { AcIcon } from '@ac/ui/icon';
import { registerBeforeUnloadGuard } from '../../../../core/unsaved-changes';
import { AdminPagination } from '../../../../ui/admin-pagination/admin-pagination';
import { ReferentialHeaderActions } from '../../../ui/referential-header-actions/referential-header-actions';
import { ToastService } from '../../../ui/toast/toast.service';

type TextField = 'title' | 'question' | 'answer';

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function sameScope(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((entry) => setA.has(entry));
}

@Component({
  selector: 'ac-rulings-section',
  imports: [AcIcon, AdminPagination, EntityHistory, FamilyAutocomplete, ReferentialHeaderActions, UpperCasePipe],
  templateUrl: './rulings-section.html',
  styleUrl: './rulings-section.scss',
})
export class RulingsSection {
  private readonly api = inject(CardApiService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  private readonly releaseStatus = inject(ReleaseStatusService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);

  protected readonly locales = CARD_LOCALES;
  protected readonly inputValue = inputValue;
  protected readonly detailsOpen = detailsOpen;
  protected readonly navState = computed<RulingsNavState>(() => this.nav.state().rulings);
  protected readonly canEdit = computed(() => !!this.store.context()?.sections.rulings.canEdit);
  protected readonly isFormMode = computed(() => !!(this.navState().id || (this.navState().creating && this.canEdit())));
  protected readonly headerHistoryParams = computed(() => {
    const id = this.navState().id;
    return id
      ? { domain: 'lore_rulings', entityType: 'ruling', entityKey: id }
      : { domain: 'lore_rulings', entityType: 'ruling' };
  });

  // List state
  protected readonly qInput = signal('');
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly items = signal<RulingItem[]>([]);
  protected readonly total = signal(0);
  protected readonly pageSize = signal(50);
  protected readonly totalPages = computed(() => Math.max(1, Math.ceil(this.total() / Math.max(1, this.pageSize()))));

  // Form state
  protected readonly formLoading = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly deleting = signal(false);
  protected readonly current = signal<RulingItem | null>(null);
  protected readonly cardFamilyId = signal<number | null>(null);
  protected readonly familyName = signal('');
  protected readonly date = signal(todayIso());
  protected readonly source = signal('');
  protected readonly scopeChoices = signal<RulingScopeChoice[]>([]);
  protected readonly scope = signal<string[]>([]);
  protected readonly texts = signal<Record<TextField, Record<string, string>>>({
    title: {},
    question: {},
    answer: {},
  });
  protected readonly reason = signal('');
  protected readonly openLocales = signal<ReadonlySet<CardLocale>>(new Set(['en_US', 'fr_FR']));
  protected readonly historyRefresh = signal(0);
  private readonly createDefaultDate = signal(todayIso());

  protected readonly extraScopeEntries = computed(() => {
    const known = new Set(this.scopeChoices().map((c) => c.entry));
    return this.scope().filter((entry) => !known.has(entry));
  });

  protected readonly editTitle = computed(() => {
    if (!this.navState().id) return $localize`:@@cardref.rulings.new:Nouvelle Q&R`;
    return this.familyName() || $localize`:@@cardref.rulings.untitled:(sans question)`;
  });

  protected readonly historyHeading = $localize`:@@cardref.links.history:Historique`;
  protected readonly symbolTokens = '{J}, {H}, {R}, {T}, {D}';
  protected readonly numberToken = '{1}';

  private listSeq = 0;
  private formSeq = 0;
  private scopeSeq = 0;
  private listAbort: AbortController | null = null;
  private detailAbort: AbortController | null = null;
  private scopeAbort: AbortController | null = null;
  private familyAbort: AbortController | null = null;
  private lastModeKey: string | null = null;

  protected readonly hasUnsavedChanges = computed(() => {
    if (!this.isFormMode() || !this.canEdit()) return false;
    if (this.reason().trim() !== '') return true;
    const draft = this.texts();
    const cur = this.current();
    if (cur) {
      return (
        (this.cardFamilyId() ?? null) !== (cur.cardFamilyId ?? null) ||
        normalizeText(this.date()) !== normalizeText(cur.date) ||
        normalizeText(this.source()) !== normalizeText(cur.source) ||
        !sameScope(this.scope(), cur.scope ?? []) ||
        diffLocaleMap(cur.title, draft.title) !== null ||
        diffLocaleMap(cur.question, draft.question) !== null ||
        diffLocaleMap(cur.answer, draft.answer) !== null
      );
    }
    if (this.navState().creating && !this.navState().id) {
      return (
        (this.cardFamilyId() ?? null) !== (this.navState().familyId ?? null) ||
        normalizeText(this.date()) !== this.createDefaultDate() ||
        this.source().trim() !== '' ||
        this.scope().length > 0 ||
        diffLocaleMap({}, draft.title) !== null ||
        diffLocaleMap({}, draft.question) !== null ||
        diffLocaleMap({}, draft.answer) !== null
      );
    }
    return false;
  });

  constructor() {
    registerBeforeUnloadGuard(() => this.hasUnsavedChanges(), this.destroyRef);
    const unregisterGuard = this.nav.registerUnsavedGuard((next, current) => {
      if (current.section !== 'cardref-rulings') return true;
      if (
        next.section === 'cardref-rulings' &&
        next.rulings.id === current.rulings.id &&
        next.rulings.creating === current.rulings.creating &&
        next.rulings.familyId === current.rulings.familyId
      ) {
        return true;
      }
      return this.canLeave();
    });
    this.destroyRef.onDestroy(() => {
      unregisterGuard();
      this.listAbort?.abort();
      this.detailAbort?.abort();
      this.scopeAbort?.abort();
      this.familyAbort?.abort();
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
      const key = `list:${s.q}\0${s.familyId ?? ''}\0${s.page}`;
      if (key !== this.lastModeKey) {
        this.lastModeKey = key;
        this.formSeq++;
        this.scopeSeq++;
        this.detailAbort?.abort();
        this.scopeAbort?.abort();
        this.familyAbort?.abort();
        this.formLoading.set(false);
        this.formError.set(null);
        this.current.set(null);
        this.qInput.set(s.q);
        void this.loadList(s.q, s.familyId, s.page);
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

  protected onSearchSubmit(event: Event): void {
    event.preventDefault();
    this.nav.openRulings({ q: this.qInput().trim(), page: 1, id: null, creating: false }, true);
  }

  protected goToPage(page: number): void {
    this.nav.openRulings({ page: Math.max(1, page) }, true);
  }

  protected familyDisplay(item: RulingItem): string {
    return localizedValue(item.familyName, this.store.uiLang()) || `#${item.cardFamilyId}`;
  }

  protected questionPreview(item: RulingItem): string {
    const raw = localizedValue(item.question, this.store.uiLang());
    return raw.length > 120 ? `${raw.slice(0, 119)}…` : raw || $localize`:@@cardref.rulings.untitled:(sans question)`;
  }

  protected titlePreview(item: RulingItem): string {
    return localizedValue(item.title, this.store.uiLang());
  }

  protected langsSummary(item: RulingItem): string {
    return Object.entries(item.question ?? {})
      .filter(([, text]) => typeof text === 'string' && text.trim().length > 0)
      .map(([l]) => l.slice(0, 2).toUpperCase())
      .join(' ');
  }

  protected scopeLabel(choice: RulingScopeChoice): string {
    const rarity =
      choice.rarity === 'R1'
        ? $localize`:@@cardref.rulings.rarityR1:Rare`
        : choice.rarity === 'R2'
          ? $localize`:@@cardref.rulings.rarityR2:Rare hors faction`
          : this.store.rarityName(choice.rarity);
    return `${rarity} · ${this.store.factionName(choice.faction)} · ${choice.entry}`;
  }

  protected isLocaleOpen(loc: CardLocale): boolean {
    return this.openLocales().has(loc);
  }

  protected onLocaleToggle(loc: CardLocale, open: boolean): void {
    this.openLocales.update((cur) => {
      if (cur.has(loc) === open) return cur;
      const next = new Set(cur);
      if (open) next.add(loc);
      else next.delete(loc);
      return next;
    });
  }

  protected setText(field: TextField, loc: CardLocale, value: string): void {
    this.texts.update((cur) => ({
      ...cur,
      [field]: { ...cur[field], [loc]: value },
    }));
  }

  protected toggleScope(entry: string): void {
    this.scope.update((cur) => (cur.includes(entry) ? cur.filter((x) => x !== entry) : [...cur, entry]));
  }

  protected onFamilyPicked(suggestion: FamilySuggestion): void {
    if (suggestion.id === this.cardFamilyId()) return;
    this.cardFamilyId.set(suggestion.id);
    this.familyName.set(suggestion.name);
    this.scope.set([]);
    void this.loadScopeChoices(suggestion.id);
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.saving() || !this.canEdit()) return;
    const startId = this.navState().id;
    const startCreating = this.navState().creating;
    if (startId && !this.current()) return;
    const dateVal = this.date().trim();
    if (dateVal && !/^\d{4}-\d{2}-\d{2}$/.test(dateVal)) {
      this.formError.set($localize`:@@cardref.rulings.errDate:La date s'écrit AAAA-MM-JJ.`);
      return;
    }
    const famId = this.cardFamilyId();
    if (!startId && !famId) {
      this.formError.set($localize`:@@cardref.rulings.errFamily:La famille de cartes est obligatoire.`);
      return;
    }

    this.saving.set(true);
    this.formError.set(null);
    try {
      const cur = this.current();
      const draft = this.texts();
      const body: Record<string, unknown> = {
        scope: this.scope(),
        date: dateVal,
        source: this.source().trim(),
        title: diffLocaleMap(cur?.title, draft.title) ?? {},
        question: diffLocaleMap(cur?.question, draft.question) ?? {},
        answer: diffLocaleMap(cur?.answer, draft.answer) ?? {},
        reason: this.reason().trim() || null,
      };
      if (famId) body['cardFamilyId'] = famId;

      const saved = startId ? await this.api.updateRuling(startId, body) : await this.api.createRuling(body);
      this.toast.show($localize`:@@cardref.rulings.saved:Q&R enregistrée.`);
      void this.releaseStatus.refresh();
      if (this.navState().id !== startId || this.navState().creating !== startCreating) return;
      this.reason.set('');
      if (startId) {
        this.applyRuling(saved, false);
        this.historyRefresh.update((v) => v + 1);
        await this.loadDetail(startId, { silent: true });
      } else {
        this.nav.runWithoutGuard(() => this.nav.openRulings({ id: saved.id, creating: false, familyId: null }));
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
      title: $localize`:@@cardref.rulings.deleteTitle:Supprimer cette Q&R ?`,
      message: $localize`:@@cardref.rulings.deleteText:Elle disparaît immédiatement des pages des cartes (données CardApi en direct) ; l'export CardsData enregistre la suppression avec la prochaine release.`,
      confirmLabel: $localize`:@@cardref.common.delete:Supprimer`,
      danger: true,
    });
    if (!ok || this.navState().id !== id || !this.canEdit()) return;
    this.deleting.set(true);
    this.formError.set(null);
    try {
      await this.api.deleteRuling(id, this.reason().trim() || null);
      this.toast.show($localize`:@@cardref.rulings.deleted:Q&R supprimée.`);
      void this.releaseStatus.refresh();
      if (this.navState().id !== id) return;
      this.nav.runWithoutGuard(() => this.nav.openRulings({ id: null, creating: false, familyId: null }));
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

  private async loadList(q: string, familyId: number | null, page: number): Promise<void> {
    this.listAbort?.abort();
    const controller = new AbortController();
    this.listAbort = controller;
    const seq = ++this.listSeq;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.searchRulings({ q: q.trim(), familyId, page, pageSize: 50 }, controller.signal);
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

  private initCreate(familyId: number | null): void {
    const seq = ++this.formSeq;
    this.scopeSeq++;
    this.detailAbort?.abort();
    this.scopeAbort?.abort();
    this.familyAbort?.abort();
    this.formLoading.set(false);
    this.formError.set(null);
    this.current.set(null);
    this.cardFamilyId.set(familyId);
    this.familyName.set('');
    const defaultDate = todayIso();
    this.createDefaultDate.set(defaultDate);
    this.date.set(defaultDate);
    this.source.set('');
    this.scope.set([]);
    this.scopeChoices.set([]);
    this.texts.set({ title: {}, question: {}, answer: {} });
    this.openLocales.set(new Set(['en_US', 'fr_FR']));
    this.reason.set('');
    if (familyId) {
      void this.loadScopeChoices(familyId);
      const controller = new AbortController();
      this.familyAbort = controller;
      void this.api
        .getFamily(familyId, controller.signal)
        .then((res) => {
          if (seq !== this.formSeq || controller.signal.aborted) return;
          this.familyName.set(localizedValue(res.family.name, this.store.uiLang()));
        })
        .catch(() => undefined);
    }
  }

  private applyRuling(r: RulingItem, resetOpenLocales: boolean): void {
    this.current.set(r);
    this.cardFamilyId.set(r.cardFamilyId);
    this.familyName.set(localizedValue(r.familyName, this.store.uiLang()));
    this.date.set(r.date ?? '');
    this.source.set(r.source ?? '');
    this.scope.set([...(r.scope ?? [])]);
    this.texts.set({
      title: { ...(r.title ?? {}) },
      question: { ...(r.question ?? {}) },
      answer: { ...(r.answer ?? {}) },
    });
    if (resetOpenLocales) {
      const open = new Set<CardLocale>(['en_US', 'fr_FR']);
      for (const loc of CARD_LOCALES) {
        if ((r.title?.[loc] ?? '').trim() || (r.question?.[loc] ?? '').trim() || (r.answer?.[loc] ?? '').trim()) {
          open.add(loc);
        }
      }
      this.openLocales.set(open);
    }
    this.reason.set('');
  }

  private resetFormSignals(): void {
    this.current.set(null);
    this.cardFamilyId.set(null);
    this.familyName.set('');
    const defaultDate = todayIso();
    this.createDefaultDate.set(defaultDate);
    this.date.set(defaultDate);
    this.source.set('');
    this.scope.set([]);
    this.scopeChoices.set([]);
    this.texts.set({ title: {}, question: {}, answer: {} });
    this.openLocales.set(new Set(['en_US', 'fr_FR']));
    this.reason.set('');
  }

  private async loadDetail(id: string, options?: { silent?: boolean }): Promise<void> {
    const silent = options?.silent ?? false;
    this.detailAbort?.abort();
    const controller = new AbortController();
    this.detailAbort = controller;
    const seq = ++this.formSeq;
    if (!silent) {
      this.scopeSeq++;
      this.scopeAbort?.abort();
      this.familyAbort?.abort();
      this.resetFormSignals();
      this.formLoading.set(true);
    }
    this.formError.set(null);
    try {
      const res = await this.api.getRuling(id, controller.signal);
      if (seq !== this.formSeq || controller.signal.aborted || this.navState().id !== id) return;
      this.scopeChoices.set(res.scopeChoices ?? []);
      this.applyRuling(res.ruling, !silent);
    } catch (err) {
      if (seq === this.formSeq && !controller.signal.aborted) {
        if (!silent || (err instanceof ApiError && err.status === 404)) this.current.set(null);
        this.formError.set(errorMessage(err));
      }
    } finally {
      if (seq === this.formSeq && !silent) this.formLoading.set(false);
    }
  }

  private async loadScopeChoices(familyId: number): Promise<void> {
    this.scopeAbort?.abort();
    const controller = new AbortController();
    this.scopeAbort = controller;
    const seq = ++this.scopeSeq;
    try {
      const choices = await this.api.getRulingScopeChoices(familyId, controller.signal);
      if (seq === this.scopeSeq && !controller.signal.aborted) this.scopeChoices.set(choices ?? []);
    } catch {
      if (seq === this.scopeSeq && !controller.signal.aborted) this.scopeChoices.set([]);
    }
  }
}
