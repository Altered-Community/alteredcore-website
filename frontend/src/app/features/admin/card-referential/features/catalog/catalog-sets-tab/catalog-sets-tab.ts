import { Component, ElementRef, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { CardApiService } from '../../../core/card-api.service';
import {
  CARD_LOCALES,
  localizedValue,
  type CardLocale,
  type CardSet,
} from '../../../core/models';
import { EntityDeletionService } from '../../../core/entity-deletion.service';
import { ReferentialStore } from '../../../core/referential.store';
import { ReleaseStatusService } from '../../../core/release-status.service';
import { checkboxChecked, cleanDict, diffLocaleMap, errorMessage, inputValue, normalizeText, selectValue } from '../../../core/utils';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { EntityHistory } from '../../../ui/entity-history/entity-history';
import { AcIcon } from '@ac/ui/icon';
import { ToastService } from '../../../ui/toast/toast.service';

const SET_REF_RE = /^[A-Z][A-Z0-9]{1,23}$/;

interface SetSnapshot {
  origin: 'Official' | 'FanContent';
  org: string;
  isBase: boolean;
  names: Record<string, string>;
}

@Component({
  selector: 'ac-catalog-sets-tab',
  imports: [AcIcon, EntityHistory],
  templateUrl: './catalog-sets-tab.html',
  styleUrl: './catalog-sets-tab.scss',
})
export class CatalogSetsTab {
  private readonly api = inject(CardApiService);
  protected readonly store = inject(ReferentialStore);
  private readonly releaseStatus = inject(ReleaseStatusService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);
  private readonly deletion = inject(EntityDeletionService);
  protected readonly inputValue = inputValue;
  protected readonly selectValue = selectValue;
  protected readonly checkboxChecked = checkboxChecked;

  readonly canEdit = input<boolean>(false);
  readonly canDelete = input<boolean>(false);
  readonly initialRef = input<string>('');
  readonly selectedRefChange = output<string>();

  private readonly panelHeading = viewChild<ElementRef<HTMLElement>>('panelHeading');

  protected readonly locales = CARD_LOCALES;
  protected readonly editingSet = signal<CardSet | null>(null);
  protected readonly creatingSet = signal(false);
  protected readonly setRef = signal('');
  protected readonly setOrigin = signal<'Official' | 'FanContent'>('FanContent');
  protected readonly setOrg = signal('REUNION');
  protected readonly setIsBase = signal(false);
  protected readonly setNames = signal<Record<string, string>>({});
  protected readonly setReason = signal('');
  protected readonly saving = signal(false);
  protected readonly logoUploading = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly reloadWarning = signal<string | null>(null);
  protected readonly historyRefresh = signal(0);

  private baseline: SetSnapshot | null = null;
  private appliedInitialRef = '';
  private shouldFocusPanel = false;

  protected readonly busy = computed(() => this.saving() || this.logoUploading());
  protected readonly hasHistoryAccess = computed(() => !!this.store.context()?.sections?.history?.access);

  readonly dirty = computed(() => {
    if (this.creatingSet()) {
      const hasName = CARD_LOCALES.some((loc) => normalizeText(this.setNames()[loc] ?? '') !== '');
      return !!(
        this.setRef().trim() ||
        hasName ||
        this.setIsBase() ||
        this.setReason().trim() ||
        this.setOrigin() !== 'FanContent'
      );
    }
    const ed = this.editingSet();
    if (!ed || !this.baseline) return false;
    if (this.setOrigin() !== this.baseline.origin) return true;
    if (this.setOrg() !== this.baseline.org) return true;
    if (this.setIsBase() !== this.baseline.isBase) return true;
    if (this.setReason().trim() !== '') return true;
    return diffLocaleMap(this.baseline.names, this.setNames()) !== null;
  });

  constructor() {
    effect(() => {
      const targetRef = this.initialRef().trim().toUpperCase();
      if (!targetRef || targetRef === this.appliedInitialRef) return;
      const found = this.store.sortedSets().find((s) => s.reference === targetRef);
      if (found) {
        this.appliedInitialRef = targetRef;
        this.applyEditSet(found, false);
      }
    });
  }

  async canLeave(): Promise<boolean> {
    if (this.busy()) return false;
    if (!this.dirty()) return true;
    return this.confirm.ask({
      title: $localize`:@@cardref.common.unsavedTitle:Modifications non enregistrées`,
      message: $localize`:@@cardref.common.unsavedMsg:Des modifications non enregistrées seront perdues. Continuer quand même ?`,
      confirmLabel: $localize`:@@cardref.common.discard:Ignorer les modifications`,
      danger: true,
    });
  }

  protected setDisplayName(s: CardSet): string {
    return localizedValue(s.name, this.store.uiLang()) || s.reference;
  }

  protected originLabel(origin: 'Official' | 'FanContent'): string {
    return origin === 'Official'
      ? $localize`:@@cardref.catalog.originOfficial:Officielle (ALT_)`
      : $localize`:@@cardref.catalog.originFanContent:Contenu fan (FAN_)`;
  }

  protected onOriginChange(raw: string): void {
    const nextOrigin: 'Official' | 'FanContent' = raw === 'Official' ? 'Official' : 'FanContent';
    this.setOrigin.set(nextOrigin);
    if (this.creatingSet()) {
      this.setOrg.set(this.defaultOrgForOrigin(nextOrigin));
    }
  }

  protected setSetNameLoc(loc: CardLocale, val: string): void {
    this.setNames.update((m) => ({ ...m, [loc]: val }));
  }

  protected async openNewSet(): Promise<void> {
    if (this.busy() || !this.canEdit()) return;
    if (!(await this.canLeave())) return;
    this.editingSet.set(null);
    this.creatingSet.set(true);
    this.setRef.set('');
    this.setOrigin.set('FanContent');
    this.setOrg.set(this.defaultOrgForOrigin('FanContent'));
    this.setIsBase.set(false);
    this.setNames.set({ en_US: '' });
    this.setReason.set('');
    this.formError.set(null);
    this.reloadWarning.set(null);
    this.baseline = null;
    this.appliedInitialRef = '';
    this.selectedRefChange.emit('');
    this.focusPanelSoon();
  }

  protected async openEditSet(s: CardSet): Promise<void> {
    if (this.busy()) return;
    if (this.editingSet()?.reference === s.reference && !this.creatingSet()) return;
    if (!(await this.canLeave())) return;
    this.applyEditSet(s, true);
  }

  protected async cancelEdit(): Promise<void> {
    if (this.busy()) return;
    if (!(await this.canLeave())) return;
    this.closePanel();
  }

  protected async saveSet(): Promise<void> {
    if (this.busy() || !this.canEdit()) return;
    this.formError.set(null);
    this.reloadWarning.set(null);

    const isCreating = this.creatingSet();
    const cur = this.editingSet();
    if (!isCreating && !cur) return;

    const normalizedRef = this.setRef().trim().toUpperCase();
    if (isCreating) {
      if (!SET_REF_RE.test(normalizedRef)) {
        this.formError.set(
          $localize`:@@cardref.catalog.errSetRefFormat:Le code d’extension doit comporter 2 à 24 lettres majuscules ou chiffres, commencer par une lettre et ne contenir aucun underscore (_).`,
        );
        return;
      }
      if (this.store.sortedSets().some((s) => s.reference === normalizedRef)) {
        this.formError.set($localize`:@@cardref.catalog.errSetRefDuplicate:L’extension ${normalizedRef}:ref: existe déjà.`);
        return;
      }
    }

    const origin = this.setOrigin();
    const org = this.setOrg().trim().toUpperCase();
    if (origin === 'Official' && org !== 'EQUINOX') {
      this.formError.set($localize`:@@cardref.catalog.errOfficialOrg:Une extension officielle doit être rattachée à l’organisation EQUINOX.`);
      return;
    }
    if (origin === 'FanContent' && org === 'EQUINOX') {
      this.formError.set($localize`:@@cardref.catalog.errFanOrg:Une extension communautaire ne peut pas être rattachée à l’organisation EQUINOX.`);
      return;
    }

    const en = normalizeText(this.setNames()['en_US'] ?? '');
    if (!en) {
      this.formError.set($localize`:@@cardref.create.errEnName:Le nom anglais (en_US) est obligatoire.`);
      return;
    }

    const cleanNames = cleanDict(this.setNames());

    this.saving.set(true);
    let metaSaved = false;
    try {
      if (isCreating) {
        await this.api.createSet({
          reference: normalizedRef,
          origin,
          organizationReference: org,
          isBaseSet: this.setIsBase(),
          name: cleanNames,
          reason: this.setReason().trim() || null,
        });
        metaSaved = true;
        this.toast.show($localize`:@@cardref.catalog.setCreated:Extension créée.`);
      } else if (cur) {
        await this.api.patchSet(cur.reference, {
          origin,
          organizationReference: org,
          isBaseSet: this.setIsBase(),
          name: cleanNames,
          reason: this.setReason().trim() || null,
        });
        metaSaved = true;
        this.toast.show($localize`:@@cardref.catalog.setSaved:Extension mise à jour.`);
      }
    } catch (err) {
      this.formError.set(errorMessage(err));
    } finally {
      this.saving.set(false);
    }

    if (!metaSaved) return;

    this.historyRefresh.update((v) => v + 1);
    this.closePanel();
    void this.releaseStatus.refresh();

    try {
      await this.store.reloadReferentials();
    } catch (err) {
      this.reloadWarning.set(
        $localize`:@@cardref.catalog.reloadAfterSaveWarning:Modification enregistrée, mais l’actualisation de la liste a échoué : ${errorMessage(err)}:error:`,
      );
    }
  }

  protected async onLogoSelected(event: Event): Promise<void> {
    const inputEl = event.target as HTMLInputElement;
    const file = inputEl.files?.[0] ?? null;
    inputEl.value = '';

    const s = this.editingSet();
    if (!s || !file || this.busy() || !this.canEdit()) return;

    const targetRef = s.reference;
    this.formError.set(null);
    this.reloadWarning.set(null);
    this.logoUploading.set(true);
    let uploaded = false;
    try {
      await this.api.uploadSetLogo(targetRef, file, this.setReason().trim() || undefined);
      uploaded = true;
      this.toast.show($localize`:@@cardref.catalog.logoUploaded:Logo d’extension mis à jour.`);
    } catch (err) {
      this.formError.set(errorMessage(err));
    } finally {
      this.logoUploading.set(false);
    }

    if (!uploaded) return;

    this.historyRefresh.update((v) => v + 1);
    void this.releaseStatus.refresh();

    try {
      await this.store.reloadReferentials();
      if (this.editingSet()?.reference === targetRef) {
        const refreshed = this.store.setByRef(targetRef);
        if (refreshed) this.editingSet.set(refreshed);
      }
    } catch (err) {
      this.reloadWarning.set(
        $localize`:@@cardref.catalog.reloadAfterUploadWarning:Logo mis à jour, mais l’actualisation du référentiel a échoué : ${errorMessage(err)}:error:`,
      );
    }
  }

  private defaultOrgForOrigin(origin: 'Official' | 'FanContent'): string {
    if (origin === 'Official') return 'EQUINOX';
    return this.store.sortedOrganizations().find((o) => o.reference !== 'EQUINOX')?.reference ?? 'REUNION';
  }

  protected async deleteSet(): Promise<void> {
    const cur = this.editingSet();
    if (!cur || this.busy() || !this.canDelete()) return;
    this.formError.set(null);
    this.reloadWarning.set(null);
    this.saving.set(true);
    try {
      const outcome = await this.deletion.run({
        resource: 'sets',
        key: cur.reference,
        label: cur.reference,
        reason: this.setReason().trim() || null,
      });
      if (outcome.status === 'refused') this.formError.set(outcome.message);
      if (outcome.status !== 'deleted') return;
      this.toast.show($localize`:@@cardref.catalog.setDeleted:Extension supprimée.`);
    } finally {
      this.saving.set(false);
    }

    this.closePanel();
    void this.releaseStatus.refresh();
    try {
      await this.store.reloadReferentials();
    } catch (err) {
      this.reloadWarning.set(
        $localize`:@@cardref.catalog.reloadAfterSaveWarning:Modification enregistrée, mais l’actualisation de la liste a échoué : ${errorMessage(err)}:error:`,
      );
    }
  }

  private applyEditSet(s: CardSet, focus: boolean): void {
    const names = { ...(s.name ?? {}) };
    this.creatingSet.set(false);
    this.editingSet.set(s);
    this.setRef.set(s.reference);
    this.setOrigin.set(s.origin);
    this.setOrg.set(s.organizationReference);
    this.setIsBase.set(s.isBaseSet);
    this.setNames.set(names);
    this.setReason.set('');
    this.formError.set(null);
    this.reloadWarning.set(null);
    this.baseline = {
      origin: s.origin,
      org: s.organizationReference,
      isBase: s.isBaseSet,
      names,
    };
    this.appliedInitialRef = s.reference;
    this.selectedRefChange.emit(s.reference);
    if (focus) this.focusPanelSoon();
  }

  private closePanel(): void {
    this.creatingSet.set(false);
    this.editingSet.set(null);
    this.baseline = null;
    this.formError.set(null);
    this.appliedInitialRef = '';
    this.selectedRefChange.emit('');
  }

  private focusPanelSoon(): void {
    if (this.shouldFocusPanel) return;
    this.shouldFocusPanel = true;
    queueMicrotask(() => {
      this.shouldFocusPanel = false;
      this.panelHeading()?.nativeElement.focus();
    });
  }
}
