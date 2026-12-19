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
import { ReleaseStatusService } from '../../../core/release-status.service';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { AcIcon } from '../../../ui/icon/icon';
import { ReferentialHeaderActions } from '../../../ui/referential-header-actions/referential-header-actions';
import { ToastService } from '../../../ui/toast/toast.service';
import { ErrataControls } from '../../history/errata-controls/errata-controls';

function buildAlteredMarkupTokens() {
  return [
    { code: '{R}', label: $localize`:@@markup.reserve:Réserve` },
    { code: '{J}', label: $localize`:@@markup.hand:Main` },
    { code: '{H}', label: $localize`:@@markup.arrow:Flèche` },
    { code: '{T}', label: $localize`:@@markup.exhaust:Épuiser` },
    { code: '{D}', label: $localize`:@@markup.discard:Défausse` },
    { code: '{V}', label: $localize`:@@markup.forest:Forêt` },
    { code: '{M}', label: $localize`:@@markup.mountain:Montagne` },
    { code: '{O}', label: $localize`:@@markup.ocean:Océan` },
    { code: '{X}', label: 'X' },
    { code: '{I}', label: $localize`:@@markup.infinite:Infinie` },
    { code: '{E}', label: $localize`:@@markup.echo:Écho` },
    { code: '{1}', label: '1' },
    { code: '{2}', label: '2' },
    { code: '{3}', label: '3' },
  ] as const;
}

@Component({
  selector: 'ac-effects-section',
  imports: [AcIcon, ErrataControls, ReferentialHeaderActions],
  templateUrl: './effects-section.html',
  styleUrl: './effects-section.scss',
})
export class EffectsSection {
  private readonly api = inject(CardApiService);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  private readonly releaseStatus = inject(ReleaseStatusService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);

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
  protected readonly loadingUsage = signal(false);
  protected readonly draftText = signal<Record<string, string>>({});
  protected readonly category = signal<ChangeCategory>('rewording');
  protected readonly errataMode = signal<ErrataMode>('auto');
  protected readonly reason = signal('');
  protected readonly confirming = signal(false);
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
    void this.releaseStatus.refresh();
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
    if (!sel || this.saving() || this.confirming() || this.loadingUsage() || !this.canEdit()) return;

    const textPatch: Record<string, string> = {};
    for (const loc of CARD_LOCALES) {
      const nextVal = (this.draftText()[loc] ?? '').trim();
      const prevVal = sel.text?.[loc] ?? '';
      if (nextVal !== prevVal) textPatch[loc] = nextVal;
    }
    const forceErrata = this.errataMode() === 'forceTrue';

    if (Object.keys(textPatch).length === 0 && !forceErrata) {
      this.toast.show($localize`:@@forge.noChanges:Aucune modification à enregistrer.`);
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
          title: $localize`:@@effects.confirmTitle:Modifier ce fragment ?`,
          message: $localize`:@@effects.confirmMsg:Cette modification affecte ${impactedPrints}:prints: édition(s) non-unique(s) et ${impactedUniques}:uniques: unique(s). Les visuels concernés seront marqués à régénérer.`,
          confirmLabel: $localize`:@@common.save:Enregistrer`,
        });
      } finally {
        this.confirming.set(false);
      }
      if (!ok || this.selected()?.idGd !== sel.idGd) return;
    }

    this.saving.set(true);
    try {
      const body: Record<string, unknown> = {
        reason: this.reason().trim() || null,
        category: this.category(),
        errataMode: this.errataMode(),
      };
      if (Object.keys(textPatch).length) body['text'] = textPatch;
      const updated = await this.api.patchEffectFragment(sel.idGd, body);
      if (this.selected()?.idGd === sel.idGd) {
        this.selected.set({ ...updated, printCount: updated.printCount ?? sel.printCount });
        this.draftText.set({ ...(updated.text ?? {}) });
        this.category.set('rewording');
        this.errataMode.set('auto');
        this.reason.set('');
      }
      this.toast.show($localize`:@@effects.saved:Fragment #${sel.idGd}:id: mis à jour.`);
      void this.releaseStatus.refresh();
      await this.loadList();
    } catch (err) {
      this.toast.show(err instanceof Error ? err.message : String(err), 'danger');
    } finally {
      this.saving.set(false);
    }
  }
}
