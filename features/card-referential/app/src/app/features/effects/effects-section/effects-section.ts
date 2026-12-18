import { Component, computed, inject, signal } from '@angular/core';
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
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { AcIcon } from '../../../ui/icon/icon';
import { ToastService } from '../../../ui/toast/toast.service';
import { ErrataControls } from '../../history/errata-controls/errata-controls';

const ALTERED_MARKUP_TOKENS = [
  { code: '{R}', label: 'Réserve' },
  { code: '{J}', label: 'Main' },
  { code: '{H}', label: 'Flèche' },
  { code: '{T}', label: 'Épuiser' },
  { code: '{D}', label: 'Défausse' },
  { code: '{V}', label: 'Forêt' },
  { code: '{M}', label: 'Montagne' },
  { code: '{O}', label: 'Océan' },
  { code: '{X}', label: 'X' },
  { code: '{I}', label: 'Infinie' },
  { code: '{E}', label: 'Écho' },
  { code: '{1}', label: '1' },
  { code: '{2}', label: '2' },
  { code: '{3}', label: '3' },
] as const;

@Component({
  selector: 'ac-effects-section',
  imports: [AcIcon, ErrataControls],
  templateUrl: './effects-section.html',
  styleUrl: './effects-section.scss',
})
export class EffectsSection {
  private readonly api = inject(CardApiService);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);

  protected readonly locales = CARD_LOCALES;
  protected readonly tokens = ALTERED_MARKUP_TOKENS;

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
  protected readonly loadingUsage = signal(false);
  protected readonly draftText = signal<Record<string, string>>({});
  protected readonly draftSlot = signal<'MAIN_EFFECT' | 'ECHO_EFFECT' | ''>('');
  protected readonly draftKeyword = signal('');
  protected readonly category = signal<ChangeCategory>('rewording');
  protected readonly errataMode = signal<ErrataMode>('auto');
  protected readonly reason = signal('');
  protected readonly saving = signal(false);
  protected readonly focusedLocale = signal<CardLocale>('en_US');

  private listSeq = 0;
  private usageSeq = 0;

  protected readonly canEdit = computed(() => !!this.store.context()?.sections.effects.canEdit);
  protected readonly totalPages = computed(() => Math.max(1, Math.ceil(this.total() / Math.max(1, this.pageSize()))));
  private readonly keywordsByRef = computed<ReadonlyMap<string, KeywordEntry>>(
    () => new Map((this.store.referentials()?.keywords ?? []).map((k) => [k.reference, k])),
  );

  constructor() {
    void this.store.ensureReferentialsLoaded();
    void this.loadList();
  }

  async loadList(): Promise<void> {
    const seq = ++this.listSeq;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.searchEffectFragments({
        q: this.q().trim(),
        type: this.typeFilter(),
        slot: this.slotFilter(),
        page: this.page(),
        pageSize: 50,
      });
      if (seq !== this.listSeq) return;
      this.items.set(res.items ?? []);
      this.total.set(res.total ?? 0);
      this.pageSize.set(res.pageSize ?? 50);
    } catch (err) {
      if (seq === this.listSeq) {
        this.error.set(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (seq === this.listSeq) this.loading.set(false);
    }
  }

  protected onSearchSubmit(event: Event): void {
    event.preventDefault();
    this.page.set(1);
    void this.loadList();
  }

  protected goToPage(p: number): void {
    this.page.set(p);
    void this.loadList();
  }

  protected async selectFragment(item: EffectFragmentItem): Promise<void> {
    const seq = ++this.usageSeq;
    this.selected.set(item);
    this.draftText.set({ ...(item.text ?? {}) });
    this.draftSlot.set(item.slot ?? '');
    this.draftKeyword.set(item.keywordReference ?? '');
    this.category.set('rewording');
    this.errataMode.set('auto');
    this.reason.set('');
    this.usage.set(null);
    this.loadingUsage.set(true);
    try {
      const u = await this.api.getEffectFragmentUsage(item.idGd);
      if (seq !== this.usageSeq) return;
      this.usage.set(u);
    } catch {
      if (seq === this.usageSeq) {
        this.usage.set(null);
      }
    } finally {
      if (seq === this.usageSeq) this.loadingUsage.set(false);
    }
  }

  protected setLocaleText(loc: CardLocale, val: string): void {
    this.draftText.update((m) => ({ ...m, [loc]: val }));
  }

  protected insertToken(token: string): void {
    const loc = this.focusedLocale();
    this.draftText.update((m) => ({ ...m, [loc]: (m[loc] ?? '') + token }));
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
    if (!sel || this.saving() || !this.canEdit()) return;

    const textPatch: Record<string, string> = {};
    for (const loc of CARD_LOCALES) {
      const nextVal = (this.draftText()[loc] ?? '').trim();
      const prevVal = sel.text?.[loc] ?? '';
      if (nextVal !== prevVal) textPatch[loc] = nextVal;
    }
    const nextKeyword = this.draftKeyword().trim();
    const keywordChanged = nextKeyword !== (sel.keywordReference ?? '');
    const nextSlot = this.draftSlot();
    const slotChanged = sel.type === 'Trigger' && !!nextSlot && nextSlot !== (sel.slot ?? '');

    if (Object.keys(textPatch).length === 0 && !keywordChanged && !slotChanged) {
      this.toast.show($localize`:@@forge.noChanges:Aucune modification à enregistrer.`);
      return;
    }

    const u = this.usage();
    const impactedPrints = u?.prints.length ?? 0;
    const impactedUniques = u?.uniquePrints ?? 0;

    if (impactedPrints > 0 || impactedUniques > 0) {
      const ok = await this.confirm.ask({
        title: $localize`:@@effects.confirmTitle:Modifier ce fragment ?`,
        message: $localize`:@@effects.confirmMsg:Cette modification affecte ${impactedPrints}:prints: édition(s) non-unique(s) et ${impactedUniques}:uniques: unique(s). Les visuels concernés seront marqués à régénérer.`,
        confirmLabel: $localize`:@@common.save:Enregistrer`,
      });
      if (!ok) return;
    }

    this.saving.set(true);
    try {
      const body: Record<string, unknown> = {
        reason: this.reason().trim() || null,
        category: this.category(),
        errataMode: this.errataMode(),
      };
      if (Object.keys(textPatch).length) body['text'] = textPatch;
      if (keywordChanged) {
        body['keywordReference'] = nextKeyword;
      }
      if (slotChanged) {
        body['slot'] = nextSlot;
      }
      const updated = await this.api.patchEffectFragment(sel.idGd, body);
      if (this.selected()?.idGd === sel.idGd) {
        this.selected.set(updated);
        this.draftText.set({ ...(updated.text ?? {}) });
        this.draftSlot.set(updated.slot ?? '');
        this.draftKeyword.set(updated.keywordReference ?? '');
        this.category.set('rewording');
        this.errataMode.set('auto');
        this.reason.set('');
      }
      this.toast.show($localize`:@@effects.saved:Fragment #${sel.idGd}:id: mis à jour.`);
      await this.loadList();
    } catch (err) {
      this.toast.show(err instanceof Error ? err.message : String(err), 'danger');
    } finally {
      this.saving.set(false);
    }
  }
}
