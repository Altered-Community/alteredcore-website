import { UpperCasePipe } from '@angular/common';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { AdminNavService, type RulingsNavState } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import {
  CARD_LOCALES,
  localizedValue,
  type CardLocale,
  type RulingItem,
  type RulingScopeChoice,
} from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ReleaseStatusService } from '../../../core/release-status.service';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { EntityHistory } from '../../../ui/entity-history/entity-history';
import { FamilyAutocomplete, type FamilySuggestion } from '../../../ui/family-autocomplete/family-autocomplete';
import { AcIcon } from '../../../ui/icon/icon';
import { ReferentialHeaderActions } from '../../../ui/referential-header-actions/referential-header-actions';
import { ToastService } from '../../../ui/toast/toast.service';

type TextField = 'title' | 'question' | 'answer';

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function diffLocaleMap(current: Record<string, string> | null | undefined, draft: Record<string, string>): Record<string, string> {
  const changes: Record<string, string> = {};
  for (const loc of CARD_LOCALES) {
    const next = (draft[loc] ?? '').replaceAll('\r\n', '\n').trim();
    const prev = current?.[loc] ?? '';
    if (next !== prev) changes[loc] = next;
  }
  return changes;
}

@Component({
  selector: 'ac-rulings-section',
  imports: [AcIcon, EntityHistory, FamilyAutocomplete, ReferentialHeaderActions, UpperCasePipe],
  templateUrl: './rulings-section.html',
  styleUrl: './rulings-section.scss',
})
export class RulingsSection {
  private readonly api = inject(CardApiService);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  private readonly releaseStatus = inject(ReleaseStatusService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);

  protected readonly locales = CARD_LOCALES;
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
  protected readonly historyRefresh = signal(0);

  protected readonly extraScopeEntries = computed(() => {
    const known = new Set(this.scopeChoices().map((c) => c.entry));
    return this.scope().filter((entry) => !known.has(entry));
  });

  protected readonly editTitle = computed(() => {
    if (!this.navState().id) return $localize`:@@rulings.new:Nouvelle Q&R`;
    return this.familyName() || $localize`:@@rulings.untitled:(sans question)`;
  });

  protected readonly historyHeading = $localize`:@@links.history:Historique`;

  private listSeq = 0;
  private formSeq = 0;
  private scopeSeq = 0;

  constructor() {
    void this.store.ensureReferentialsLoaded();
    void this.releaseStatus.refresh();
    effect(() => {
      const s = this.navState();
      if (s.id) {
        void this.loadDetail(s.id);
      } else if (s.creating && this.canEdit()) {
        this.initCreate(s.familyId);
      } else {
        this.qInput.set(s.q);
        void this.loadList(s.q, s.familyId, s.page);
      }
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
    return raw.length > 120 ? `${raw.slice(0, 119)}…` : raw || $localize`:@@rulings.untitled:(sans question)`;
  }

  protected titlePreview(item: RulingItem): string {
    return localizedValue(item.title, this.store.uiLang());
  }

  protected langsSummary(item: RulingItem): string {
    return Object.keys(item.question ?? {})
      .map((l) => l.slice(0, 2).toUpperCase())
      .join(' ');
  }

  protected scopeLabel(choice: RulingScopeChoice): string {
    const rarity =
      choice.rarity === 'R1'
        ? $localize`:@@rulings.rarityR1:Rare`
        : choice.rarity === 'R2'
          ? $localize`:@@rulings.rarityR2:Rare hors faction`
          : this.store.rarityName(choice.rarity);
    return `${rarity} · ${this.store.factionName(choice.faction)} · ${choice.entry}`;
  }

  protected isLocaleOpen(loc: CardLocale): boolean {
    return loc === 'en_US' || loc === 'fr_FR' || !!(this.texts().question[loc] ?? '').trim();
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
    const dateVal = this.date().trim();
    if (dateVal && !/^\d{4}-\d{2}-\d{2}$/.test(dateVal)) {
      this.formError.set($localize`:@@rulings.errDate:La date s'écrit AAAA-MM-JJ.`);
      return;
    }
    const famId = this.cardFamilyId();
    const id = this.navState().id;
    if (!id && !famId) {
      this.formError.set($localize`:@@rulings.errFamily:La famille de cartes est obligatoire.`);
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
        title: diffLocaleMap(cur?.title, draft.title),
        question: diffLocaleMap(cur?.question, draft.question),
        answer: diffLocaleMap(cur?.answer, draft.answer),
        reason: this.reason().trim() || null,
      };
      if (famId) body['cardFamilyId'] = famId;

      const saved = id ? await this.api.updateRuling(id, body) : await this.api.createRuling(body);
      this.toast.show($localize`:@@rulings.saved:Q&R enregistrée.`);
      void this.releaseStatus.refresh();
      this.reason.set('');
      if (id) {
        this.historyRefresh.update((v) => v + 1);
        await this.loadDetail(id);
      } else {
        this.nav.openRulings({ id: saved.id, creating: false, familyId: null });
      }
    } catch (err) {
      this.formError.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(): Promise<void> {
    const id = this.navState().id;
    if (!id || this.deleting() || !this.canEdit()) return;
    const ok = await this.confirm.ask({
      title: $localize`:@@rulings.deleteTitle:Supprimer cette Q&R ?`,
      message: $localize`:@@rulings.deleteText:Elle disparaît immédiatement des pages des cartes (données CardApi en direct) ; l'export CardsData enregistre la suppression avec la prochaine release.`,
      confirmLabel: $localize`:@@common.delete:Supprimer`,
      danger: true,
    });
    if (!ok) return;
    this.deleting.set(true);
    this.formError.set(null);
    try {
      await this.api.deleteRuling(id, this.reason().trim() || null);
      this.toast.show($localize`:@@rulings.deleted:Q&R supprimée.`);
      void this.releaseStatus.refresh();
      this.nav.openRulings({ id: null, creating: false, familyId: null });
    } catch (err) {
      this.formError.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.deleting.set(false);
    }
  }

  protected onHistoryReverted(): void {
    void this.releaseStatus.refresh();
    const id = this.navState().id;
    if (id) void this.loadDetail(id);
  }

  private async loadList(q: string, familyId: number | null, page: number): Promise<void> {
    const seq = ++this.listSeq;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.searchRulings({ q: q.trim(), familyId, page, pageSize: 50 });
      if (seq !== this.listSeq) return;
      this.items.set(res.items ?? []);
      this.total.set(res.total ?? 0);
      this.pageSize.set(res.pageSize ?? 50);
    } catch (err) {
      if (seq === this.listSeq) this.error.set(err instanceof Error ? err.message : String(err));
    } finally {
      if (seq === this.listSeq) this.loading.set(false);
    }
  }

  private initCreate(familyId: number | null): void {
    this.formSeq++;
    this.formLoading.set(false);
    this.formError.set(null);
    this.current.set(null);
    this.cardFamilyId.set(familyId);
    this.familyName.set('');
    this.date.set(todayIso());
    this.source.set('');
    this.scope.set([]);
    this.scopeChoices.set([]);
    this.texts.set({ title: {}, question: {}, answer: {} });
    this.reason.set('');
    if (familyId) {
      void this.loadScopeChoices(familyId);
      void this.api
        .getFamily(familyId)
        .then((res) => this.familyName.set(localizedValue(res.family.name, this.store.uiLang())))
        .catch(() => undefined);
    }
  }

  private async loadDetail(id: string): Promise<void> {
    const seq = ++this.formSeq;
    this.formLoading.set(true);
    this.formError.set(null);
    try {
      const res = await this.api.getRuling(id);
      if (seq !== this.formSeq) return;
      const r = res.ruling;
      this.current.set(r);
      this.cardFamilyId.set(r.cardFamilyId);
      this.familyName.set(localizedValue(r.familyName, this.store.uiLang()));
      this.date.set(r.date ?? '');
      this.source.set(r.source ?? '');
      this.scope.set([...(r.scope ?? [])]);
      this.scopeChoices.set(res.scopeChoices ?? []);
      this.texts.set({
        title: { ...(r.title ?? {}) },
        question: { ...(r.question ?? {}) },
        answer: { ...(r.answer ?? {}) },
      });
      this.reason.set('');
    } catch (err) {
      if (seq === this.formSeq) {
        this.current.set(null);
        this.formError.set(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (seq === this.formSeq) this.formLoading.set(false);
    }
  }

  private async loadScopeChoices(familyId: number): Promise<void> {
    const seq = ++this.scopeSeq;
    try {
      const choices = await this.api.getRulingScopeChoices(familyId);
      if (seq === this.scopeSeq) this.scopeChoices.set(choices ?? []);
    } catch {
      if (seq === this.scopeSeq) this.scopeChoices.set([]);
    }
  }
}
