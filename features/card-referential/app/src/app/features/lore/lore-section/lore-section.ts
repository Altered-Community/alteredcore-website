import { Component, computed, effect, inject, signal } from '@angular/core';
import { AdminNavService, type LoreNavState } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import { localizedValue, type CardPrint, type LoreStoryItem } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ReleaseStatusService } from '../../../core/release-status.service';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { EntityHistory } from '../../../ui/entity-history/entity-history';
import { FamilyAutocomplete, type FamilySuggestion } from '../../../ui/family-autocomplete/family-autocomplete';
import { AcIcon } from '../../../ui/icon/icon';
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

function buildLoreCardOptions(prints: readonly CardPrint[], setNameOf: (ref: string) => string): { key: string; label: string }[] {
  const seen = new Map<string, string>();
  for (const p of prints) {
    const parts = p.reference.split('_');
    if (parts.length < 5 || parts[0] !== 'ALT') continue;
    const key = parts.slice(0, 5).join('_');
    if (!seen.has(key)) {
      const setLabel = setNameOf(p.setReference);
      seen.set(key, setLabel ? `${key} · ${setLabel}` : key);
    }
  }
  return [...seen.entries()].map(([key, label]) => ({ key, label }));
}

@Component({
  selector: 'ac-lore-section',
  imports: [AcIcon, EntityHistory, FamilyAutocomplete, ReferentialHeaderActions],
  templateUrl: './lore-section.html',
  styleUrl: './lore-section.scss',
})
export class LoreSection {
  private readonly api = inject(CardApiService);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  private readonly releaseStatus = inject(ReleaseStatusService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);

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
  protected readonly cardType = signal('');
  protected readonly cardOptions = signal<{ key: string; label: string }[]>([]);
  protected readonly cardReference = signal('');
  protected readonly date = signal('');
  protected readonly narrator = signal('');
  protected readonly author = signal('Yoshi');
  protected readonly longValues = signal<Record<LongFieldKey, string>>({
    flavorTextEn: '',
    flavorTextFr: '',
    inspirationEn: '',
    inspirationFr: '',
    storyEn: '',
    storyFr: '',
  });
  protected readonly reason = signal('');
  protected readonly historyRefresh = signal(0);

  protected readonly longFields = LONG_FIELDS;
  private listSeq = 0;
  private formSeq = 0;
  private cardsSeq = 0;

  protected readonly editTitle = computed(() => {
    const state = this.navState();
    if (!state.id) return $localize`:@@lore.new:Nouveau lore`;
    const cur = this.current();
    const base = cur?.name || cur?.unresolvedCardReference || $localize`:@@lore.untitled:(sans titre)`;
    return cur?.cardReference ? `${base} · ${cur.cardReference}` : base;
  });

  protected readonly historyHeading = $localize`:@@links.history:Historique`;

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
        this.unresolvedInput.set(s.unresolved);
        void this.loadList(s.q, s.unresolved, s.page);
      }
    });
  }

  protected longFieldLabel(field: LongFieldKey): string {
    switch (field) {
      case 'flavorTextEn':
        return $localize`:@@lore.flavorTextEn:Texte d'ambiance (EN)`;
      case 'flavorTextFr':
        return $localize`:@@lore.flavorTextFr:Texte d'ambiance (FR)`;
      case 'inspirationEn':
        return $localize`:@@lore.inspirationEn:Inspiration (EN)`;
      case 'inspirationFr':
        return $localize`:@@lore.inspirationFr:Inspiration (FR)`;
      case 'storyEn':
        return $localize`:@@lore.storyEn:Histoire (EN)`;
      case 'storyFr':
        return $localize`:@@lore.storyFr:Histoire (FR)`;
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
    this.cardType.set(suggestion.type);
    this.cardReference.set('');
    void this.loadFamilyCards(suggestion.id, '');
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.saving() || !this.canEdit()) return;
    this.saving.set(true);
    this.formError.set(null);
    try {
      const long = this.longValues();
      const body: Record<string, unknown> = {
        cardReference: this.cardReference().trim(),
        date: this.date().trim(),
        narrator: this.narrator().trim(),
        author: this.author().trim(),
        flavorTextEn: long.flavorTextEn.replaceAll('\r\n', '\n').trim(),
        flavorTextFr: long.flavorTextFr.replaceAll('\r\n', '\n').trim(),
        inspirationEn: long.inspirationEn.replaceAll('\r\n', '\n').trim(),
        inspirationFr: long.inspirationFr.replaceAll('\r\n', '\n').trim(),
        storyEn: long.storyEn.replaceAll('\r\n', '\n').trim(),
        storyFr: long.storyFr.replaceAll('\r\n', '\n').trim(),
        reason: this.reason().trim() || null,
      };
      if (this.cardFamilyId()) {
        body['cardFamilyId'] = this.cardFamilyId();
      }
      const id = this.navState().id;
      const saved = id ? await this.api.updateLore(id, body) : await this.api.createLore(body);
      this.toast.show($localize`:@@lore.saved:Lore enregistré : visible dès maintenant sur les pages des cartes ; exporté dans CardsData avec la prochaine release.`);
      void this.releaseStatus.refresh();
      this.reason.set('');
      if (id) {
        this.historyRefresh.update((v) => v + 1);
        await this.loadDetail(id);
      } else {
        this.nav.openLore({ id: saved.id, creating: false, familyId: null });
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
      title: $localize`:@@lore.deleteTitle:Supprimer cette histoire ?`,
      message: $localize`:@@lore.deleteText:L'histoire est retirée de CardApi et des pages des cartes immédiatement ; l'export CardsData enregistre la suppression avec la prochaine release.`,
      confirmLabel: $localize`:@@common.delete:Supprimer`,
      danger: true,
    });
    if (!ok) return;
    this.deleting.set(true);
    this.formError.set(null);
    try {
      await this.api.deleteLore(id, this.reason().trim() || null);
      this.toast.show($localize`:@@lore.deleted:Lore supprimé : retiré dès maintenant des pages des cartes ; l'export CardsData suit avec la prochaine release.`);
      void this.releaseStatus.refresh();
      this.nav.openLore({ id: null, creating: false, familyId: null });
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

  private async loadList(q: string, unresolved: boolean, page: number): Promise<void> {
    const seq = ++this.listSeq;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.searchLore({ q: q.trim(), unresolved, page, pageSize: 50 });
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
    this.cardType.set('');
    this.cardOptions.set([]);
    this.cardReference.set('');
    this.date.set('');
    this.narrator.set('');
    this.author.set('Yoshi');
    this.longValues.set({
      flavorTextEn: '',
      flavorTextFr: '',
      inspirationEn: '',
      inspirationFr: '',
      storyEn: '',
      storyFr: '',
    });
    this.reason.set('');
    if (familyId) void this.loadFamilyCards(familyId, '');
  }

  private async loadDetail(id: string): Promise<void> {
    const seq = ++this.formSeq;
    this.formLoading.set(true);
    this.formError.set(null);
    try {
      const lore = await this.api.getLore(id);
      if (seq !== this.formSeq) return;
      this.current.set(lore);
      this.cardFamilyId.set(lore.cardFamilyId ?? null);
      this.familyName.set(localizedValue(lore.familyName, this.store.uiLang()) || lore.name || '');
      this.cardType.set(this.store.cardTypeName(lore.type));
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
      if (lore.cardFamilyId) {
        await this.loadFamilyCards(lore.cardFamilyId, lore.cardReference ?? '');
      } else {
        this.cardOptions.set(lore.cardReference ? [{ key: lore.cardReference, label: lore.cardReference }] : []);
      }
    } catch (err) {
      if (seq === this.formSeq) {
        this.current.set(null);
        this.formError.set(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (seq === this.formSeq) this.formLoading.set(false);
    }
  }

  private async loadFamilyCards(familyId: number, currentCardRef: string): Promise<void> {
    const seq = ++this.cardsSeq;
    try {
      const res = await this.api.getFamily(familyId);
      if (seq !== this.cardsSeq) return;
      const famName = localizedValue(res.family.name, this.store.uiLang());
      if (famName) this.familyName.set(famName);
      this.cardType.set(this.store.cardTypeName(res.family.cardTypeReference));
      const opts = buildLoreCardOptions(res.prints ?? [], (ref) => this.store.setName(ref));
      if (currentCardRef && !opts.some((o) => o.key === currentCardRef)) {
        opts.push({ key: currentCardRef, label: currentCardRef });
      }
      this.cardOptions.set(opts);
    } catch {
      if (seq !== this.cardsSeq) return;
      this.cardOptions.set(currentCardRef ? [{ key: currentCardRef, label: currentCardRef }] : []);
    }
  }
}
