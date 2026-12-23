import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { AdminNavService } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import {
  CARD_LOCALES,
  localizedValue,
  resolveEffectText,
  type CardLocale,
  type ChangeCategory,
  type EffectFragmentItem,
  type EffectFragmentUsage,
  type ErrataMode,
  type KeywordEntry,
} from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ReleaseStatusService } from '../../../core/release-status.service';
import { diffLocaleMap, errorMessage, inputValue, normalizeText, selectValue } from '../../../core/utils';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { AcIcon } from '@ac/ui/icon';
import { AdminPagination } from '../../../../ui/admin-pagination/admin-pagination';
import { ReferentialHeaderActions } from '../../../ui/referential-header-actions/referential-header-actions';
import { ToastService } from '../../../ui/toast/toast.service';
import { ErrataControls } from '../../history/errata-controls/errata-controls';

function buildAlteredMarkupTokens() {
  return [
    { code: '{R}', label: $localize`:@@cardref.markup.reserve:Réserve` },
    { code: '{J}', label: $localize`:@@cardref.markup.hand:Main` },
    { code: '{H}', label: $localize`:@@cardref.markup.arrow:Flèche` },
    { code: '{T}', label: $localize`:@@cardref.markup.exhaust:Épuiser` },
    { code: '{D}', label: $localize`:@@cardref.markup.discard:Défausse` },
    { code: '{V}', label: $localize`:@@cardref.markup.forest:Forêt` },
    { code: '{M}', label: $localize`:@@cardref.markup.mountain:Montagne` },
    { code: '{O}', label: $localize`:@@cardref.markup.ocean:Océan` },
    { code: '{X}', label: 'X' },
    { code: '{I}', label: $localize`:@@cardref.markup.infinite:Infinie` },
    { code: '{E}', label: $localize`:@@cardref.markup.echo:Écho` },
    { code: '{1}', label: '1' },
    { code: '{2}', label: '2' },
    { code: '{3}', label: '3' },
  ] as const;
}

@Component({
  selector: 'ac-effects-section',
  imports: [AcIcon, AdminPagination, ErrataControls, ReferentialHeaderActions],
  templateUrl: './effects-section.html',
  styleUrl: './effects-section.scss',
})
export class EffectsSection {
  private readonly api = inject(CardApiService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  private readonly releaseStatus = inject(ReleaseStatusService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);
  protected readonly inputValue = inputValue;
  protected readonly selectValue = selectValue;

  private readonly panelHeading = viewChild<ElementRef<HTMLElement>>('panelHeading');
  private readonly localeTextareas = viewChildren<ElementRef<HTMLTextAreaElement>>('localeTextarea');

  protected readonly locales = CARD_LOCALES;
  protected readonly tokens = buildAlteredMarkupTokens();

  protected readonly q = signal('');
  protected readonly typeFilter = signal('');
  protected readonly slotFilter = signal('');
  protected readonly page = signal(1);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly items = signal<EffectFragmentItem[]>([]);
  protected readonly total = signal(0);
  protected readonly pageSize = signal(50);

  protected readonly selected = signal<EffectFragmentItem | null>(null);
  protected readonly usage = signal<EffectFragmentUsage | null>(null);
  protected readonly usageError = signal<string | null>(null);
  protected readonly loadingUsage = signal(false);
  protected readonly draftText = signal<Record<string, string>>({});
  protected readonly category = signal<ChangeCategory>('rewording');
  protected readonly errataMode = signal<ErrataMode>('auto');
  protected readonly reason = signal('');
  protected readonly confirming = signal(false);
  protected readonly saving = signal(false);
  protected readonly saveError = signal<string | null>(null);
  protected readonly reloadWarning = signal<string | null>(null);
  protected readonly focusedLocale = signal<CardLocale>('en_US');

  private listSeq = 0;
  private usageSeq = 0;
  private listAbort: AbortController | null = null;
  private usageAbort: AbortController | null = null;

  protected readonly canEdit = computed(() => !!this.store.context()?.sections.effects.canEdit);
  protected readonly totalPages = computed(() => Math.max(1, Math.ceil(this.total() / Math.max(1, this.pageSize()))));
  private readonly keywordsByRef = computed<ReadonlyMap<string, KeywordEntry>>(
    () => new Map((this.store.referentials()?.keywords ?? []).map((k) => [k.reference, k])),
  );

  readonly hasUnsavedChanges = computed(() => {
    const sel = this.selected();
    if (!sel) return false;
    if (this.reason().trim() !== '' || this.errataMode() !== 'auto' || this.category() !== 'rewording') {
      return true;
    }
    return CARD_LOCALES.some(
      (loc) => normalizeText(this.draftText()[loc]) !== normalizeText(sel.text?.[loc]),
    );
  });

  constructor() {
    const initial = this.nav.state().effects;
    this.q.set(initial.q);
    this.typeFilter.set(initial.type === 'Trigger' || initial.type === 'Condition' || initial.type === 'Output' ? initial.type : '');
    this.slotFilter.set(initial.slot === 'MAIN_EFFECT' || initial.slot === 'ECHO_EFFECT' ? initial.slot : '');
    this.page.set(Math.max(1, initial.page));

    const unregister = this.nav.registerUnsavedGuard((next, current) => {
      if (current.section !== 'cardref-effects') return true;
      if (next.section !== 'cardref-effects') return this.canLeave();
      if (next.effects.id !== current.effects.id) return this.canLeave();
      return true;
    });
    this.destroyRef.onDestroy(() => {
      unregister();
      this.listAbort?.abort();
      this.usageAbort?.abort();
    });

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (this.hasUnsavedChanges()) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    this.destroyRef.onDestroy(() => window.removeEventListener('beforeunload', onBeforeUnload));

    void this.store.ensureReferentialsLoaded();
    void this.releaseStatus.refresh();
    void this.loadList().then(() => {
      if (initial.id && !this.selected()) {
        const match = this.items().find((item) => item.idGd === initial.id);
        if (match) void this.selectFragment(match);
      }
    });
  }

  async canLeave(): Promise<boolean> {
    if (this.saving() || this.confirming()) return false;
    if (!this.hasUnsavedChanges()) return true;
    return this.confirm.ask({
      title: $localize`:@@cardref.common.unsavedTitle:Modifications non enregistrées`,
      message: $localize`:@@cardref.common.unsavedMsg:Des modifications non enregistrées seront perdues. Continuer quand même ?`,
      confirmLabel: $localize`:@@cardref.common.discard:Ignorer les modifications`,
      danger: true,
    });
  }

  async loadList(options: { silent?: boolean } = {}): Promise<boolean> {
    const seq = ++this.listSeq;
    this.listAbort?.abort();
    const controller = new AbortController();
    this.listAbort = controller;
    if (!options.silent) {
      this.loading.set(true);
      this.error.set(null);
    }
    try {
      const res = await this.api.searchEffectFragments(
        {
          q: this.q().trim(),
          type: this.typeFilter(),
          slot: this.slotFilter(),
          page: this.page(),
          pageSize: 50,
        },
        controller.signal,
      );
      if (seq !== this.listSeq || controller.signal.aborted) return false;
      this.items.set(res.items ?? []);
      this.total.set(res.total ?? 0);
      this.pageSize.set(res.pageSize ?? 50);
      this.reloadWarning.set(null);
      return true;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return false;
      if (seq === this.listSeq && !controller.signal.aborted) {
        if (options.silent) {
          this.reloadWarning.set(
            $localize`:@@cardref.effects.reloadWarning:Fragment mis à jour, mais l’actualisation de la liste a échoué : ${errorMessage(err)}:error:`,
          );
        } else {
          this.error.set(errorMessage(err));
        }
      }
      return false;
    } finally {
      if (!options.silent && seq === this.listSeq) this.loading.set(false);
    }
  }

  protected onSearchSubmit(event: Event): void {
    event.preventDefault();
    this.page.set(1);
    this.syncUrl();
    void this.loadList();
  }

  protected onTypeFilterChange(value: string): void {
    this.typeFilter.set(value);
    this.page.set(1);
    this.syncUrl();
    void this.loadList();
  }

  protected onSlotFilterChange(value: string): void {
    this.slotFilter.set(value);
    this.page.set(1);
    this.syncUrl();
    void this.loadList();
  }

  protected goToPage(p: number): void {
    this.page.set(Math.max(1, p));
    this.syncUrl();
    void this.loadList();
  }

  protected fragmentTypeLabel(type: EffectFragmentItem['type']): string {
    switch (type) {
      case 'Trigger':
        return $localize`:@@cardref.effects.trigger:Déclencheur`;
      case 'Condition':
        return $localize`:@@cardref.effects.condition:Condition`;
      case 'Output':
        return $localize`:@@cardref.effects.output:Effet`;
      default:
        return type;
    }
  }

  protected tokenAriaLabel(tok: { code: string; label: string }): string {
    return `${tok.code} — ${tok.label}`;
  }

  protected async selectFragment(item: EffectFragmentItem): Promise<void> {
    if (this.saving() || this.confirming()) return;
    if (this.selected()?.idGd === item.idGd) return;
    if (this.selected() && this.hasUnsavedChanges()) {
      const ok = await this.confirm.ask({
        title: $localize`:@@cardref.common.unsavedTitle:Modifications non enregistrées`,
        message: $localize`:@@cardref.common.unsavedMsg:Des modifications non enregistrées seront perdues. Continuer quand même ?`,
        confirmLabel: $localize`:@@cardref.common.discard:Ignorer les modifications`,
        danger: true,
      });
      if (!ok || this.saving() || this.confirming()) return;
    }

    const seq = ++this.usageSeq;
    this.usageAbort?.abort();
    const controller = new AbortController();
    this.usageAbort = controller;

    this.selected.set(item);
    this.draftText.set({ ...(item.text ?? {}) });
    this.category.set('rewording');
    this.errataMode.set('auto');
    this.reason.set('');
    this.saveError.set(null);
    this.usage.set(null);
    this.usageError.set(null);
    this.loadingUsage.set(true);
    this.syncUrl(item.idGd);

    queueMicrotask(() => {
      if (this.selected()?.idGd === item.idGd) {
        this.panelHeading()?.nativeElement.focus();
      }
    });

    try {
      const u = await this.api.getEffectFragmentUsage(item.idGd, controller.signal);
      if (seq !== this.usageSeq || controller.signal.aborted) return;
      this.usage.set(u);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (seq === this.usageSeq && !controller.signal.aborted) {
        this.usage.set(null);
        this.usageError.set(
          $localize`:@@cardref.effects.usageError:Impossible de charger l’analyse d’impact (${errorMessage(err)}:error:). L’estimation utilise le compteur du fragment.`,
        );
      }
    } finally {
      if (seq === this.usageSeq) this.loadingUsage.set(false);
    }
  }

  protected setLocaleText(loc: CardLocale, val: string): void {
    this.draftText.update((m) => ({ ...m, [loc]: val }));
  }

  protected insertToken(token: string): void {
    if (!this.canEdit() || this.saving() || this.confirming()) return;
    const loc = this.focusedLocale();
    const ta = this.localeTextareas().find((r) => r.nativeElement.dataset['locale'] === loc)?.nativeElement ?? null;
    const current = this.draftText()[loc] ?? '';
    const start = ta && typeof ta.selectionStart === 'number' ? ta.selectionStart : current.length;
    const end = ta && typeof ta.selectionEnd === 'number' ? ta.selectionEnd : start;
    const next = `${current.slice(0, start)}${token}${current.slice(end)}`;
    this.draftText.update((m) => ({ ...m, [loc]: next }));
    if (ta) {
      const caret = start + token.length;
      ta.value = next;
      ta.focus();
      ta.setSelectionRange(caret, caret);
    }
  }

  protected previewText(item: EffectFragmentItem): string {
    const uiLang = this.store.uiLang();
    const raw = localizedValue(item.text, uiLang);
    if (!raw) return `#${item.idGd}`;
    const locale = uiLang === 'fr' ? 'fr_FR' : 'en_US';
    return resolveEffectText(raw, locale, this.keywordsByRef()) || raw;
  }

  protected async saveFragment(): Promise<void> {
    const sel = this.selected();
    if (!sel || this.saving() || this.confirming() || this.loadingUsage() || !this.canEdit()) return;
    this.saveError.set(null);

    const prevMap: Record<string, string> = {};
    const nextMap: Record<string, string> = {};
    for (const loc of CARD_LOCALES) {
      prevMap[loc] = sel.text?.[loc] ?? '';
      nextMap[loc] = this.draftText()[loc] ?? '';
    }
    const textPatch = diffLocaleMap(prevMap, nextMap) ?? {};
    const forceErrata = this.errataMode() === 'forceTrue';

    if (Object.keys(textPatch).length === 0 && !forceErrata) {
      this.toast.show($localize`:@@cardref.forge.noChanges:Aucune modification à enregistrer.`);
      return;
    }

    const u = this.usage();
    const impactedPrints = u ? u.prints.length : (sel.printCount ?? 0);
    const impactedUniques = u?.uniquePrints ?? 0;

    if (impactedPrints > 0 || impactedUniques > 0) {
      this.confirming.set(true);
      let ok: boolean;
      try {
        ok = await this.confirm.ask({
          title: $localize`:@@cardref.effects.confirmTitle:Modifier ce fragment ?`,
          message: $localize`:@@cardref.effects.confirmMsg:Cette modification affecte ${impactedPrints}:prints: édition(s) non-unique(s) et ${impactedUniques}:uniques: unique(s). Les visuels concernés seront marqués à régénérer.`,
          confirmLabel: $localize`:@@cardref.common.save:Enregistrer`,
        });
      } finally {
        this.confirming.set(false);
      }
      if (!ok || this.selected()?.idGd !== sel.idGd) return;
    }

    this.saving.set(true);
    let saved = false;
    try {
      const body: Record<string, unknown> = {
        reason: this.reason().trim() || null,
        category: this.category(),
        errataMode: this.errataMode(),
      };
      if (Object.keys(textPatch).length) body['text'] = textPatch;
      const updated = await this.api.patchEffectFragment(sel.idGd, body);
      saved = true;
      if (this.selected()?.idGd === sel.idGd) {
        this.selected.set({ ...updated, printCount: updated.printCount ?? sel.printCount });
        this.draftText.set({ ...(updated.text ?? {}) });
        this.category.set('rewording');
        this.errataMode.set('auto');
        this.reason.set('');
      }
      this.toast.show($localize`:@@cardref.effects.saved:Fragment #${sel.idGd}:id: mis à jour.`);
    } catch (err) {
      this.saveError.set(errorMessage(err));
    } finally {
      this.saving.set(false);
    }

    if (!saved) return;

    void this.releaseStatus.refresh();
    await this.loadList({ silent: true });
  }

  private syncUrl(selectedId: number | null = this.selected()?.idGd ?? null): void {
    if (this.nav.state().section !== 'cardref-effects') return;
    this.nav.runWithoutGuard(() => {
      this.nav.openEffects(
        {
          q: this.q().trim(),
          type: this.typeFilter(),
          slot: this.slotFilter(),
          page: this.page(),
          id: selectedId,
        },
        true,
      );
    });
  }
}
