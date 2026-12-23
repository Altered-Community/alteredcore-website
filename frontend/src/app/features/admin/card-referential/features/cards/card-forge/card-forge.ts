import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { AdminNavService } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import { pickCanonicalCommon } from '../../../core/card-renderer.service';
import { CardVisualExportService, type RenderAndUploadResult } from '../../../core/card-visual-export.service';
import {
  CARD_LOCALES,
  familyNumberOf,
  isFanReference,
  isValidEchoLine,
  localizedValue,
  type ArtConfig,
  type CardLocale,
  type ReminderMode,
} from '../../../core/models';
import { EntityDeletionService } from '../../../core/entity-deletion.service';
import { ReferentialStore } from '../../../core/referential.store';
import { diffLocaleMap, errorMessage } from '../../../core/utils';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { AcIcon } from '@ac/ui/icon';
import { ReferentialHeaderActions } from '../../../ui/referential-header-actions/referential-header-actions';
import { ToastService } from '../../../ui/toast/toast.service';
import { CardPreview } from '../card-preview/card-preview';
import type { FragmentChangeEvent, GoldChangeEvent, MoveLineEvent, ReminderChangeEvent } from '../effect-lines-editor/effect-lines-editor';
import type { PickedFragment } from '../fragment-picker/fragment-picker';
import { CardForgeLevel1 } from './card-forge-level1/card-forge-level1';
import { CardForgeLevel2 } from './card-forge-level2/card-forge-level2';
import { CardForgeLevel3 } from './card-forge-level3/card-forge-level3';
import { CardForgeVariantBar } from './card-forge-variant-bar/card-forge-variant-bar';
import { buildEffectLineInputs, isArtConfigDifferent, isLevel1ContentDirty, isLevel2ContentDirty } from './card-forge.models';
import { CardForgeState } from './card-forge.state';

@Component({
  selector: 'ac-card-forge',
  imports: [
    AcIcon,
    CardForgeLevel1,
    CardForgeLevel2,
    CardForgeLevel3,
    CardForgeVariantBar,
    CardPreview,
    ReferentialHeaderActions,
  ],
  providers: [CardForgeState],
  templateUrl: './card-forge.html',
  styleUrl: './card-forge.scss',
})
export class CardForge {
  private readonly api = inject(CardApiService);
  private readonly visualExport = inject(CardVisualExportService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly confirm = inject(ConfirmService);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  private readonly toast = inject(ToastService);
  private readonly deletion = inject(EntityDeletionService);
  protected readonly state = inject(CardForgeState);

  readonly familyId = input<number | null>(null);
  readonly initialPrintRef = input<string | null>(null);

  readonly backToList = output<void>();
  readonly staleChanged = output<void>();

  protected readonly actionError = signal<string | null>(null);
  protected readonly actionWarning = signal<string | null>(null);
  protected readonly savingLevel = signal<1 | 2 | 3 | null>(null);

  // Quick Variant / Alt-Art creation drawers
  protected readonly showR2Picker = signal(false);
  protected readonly showAltArtForm = signal(false);
  protected readonly altSetRef = signal('');
  protected readonly altProductRef = signal('A');
  protected readonly altArtistId = signal('');
  protected readonly creatingVariant = signal(false);
  protected readonly deleting = signal(false);

  private loadSeq = 0;
  private detailSeq = 0;
  private lastLoadedTargetKey: string | null = null;

  // Aliases into component-scoped CardForgeState (preserves template and spec surface)
  protected readonly loading = this.state.loading;
  protected readonly loadError = this.state.loadError;
  protected readonly family = this.state.family;
  protected readonly prints = this.state.prints;
  protected readonly activePrintRef = this.state.activePrintRef;
  protected readonly cardDetail = this.state.cardDetail;
  protected readonly familyDraftCount = this.state.familyDraftCount;

  protected readonly l1Locale = this.state.l1Locale;
  protected readonly l1Names = this.state.l1Names;
  protected readonly l1Flavors = this.state.l1Flavors;
  protected readonly l1Type = this.state.l1Type;
  protected readonly l1SubTypes = this.state.l1SubTypes;
  protected readonly l1Category = this.state.l1Category;
  protected readonly l1ErrataMode = this.state.l1ErrataMode;
  protected readonly l1Reason = this.state.l1Reason;

  protected readonly l2MainCost = this.state.l2MainCost;
  protected readonly l2RecallCost = this.state.l2RecallCost;
  protected readonly l2Forest = this.state.l2Forest;
  protected readonly l2Mountain = this.state.l2Mountain;
  protected readonly l2Ocean = this.state.l2Ocean;
  protected readonly l2Reserve = this.state.l2Reserve;
  protected readonly l2Permanent = this.state.l2Permanent;
  protected readonly l2Lines = this.state.l2Lines;
  protected readonly l2GoldViews = this.state.l2GoldViews;
  protected readonly l2SiblingChecked = this.state.l2SiblingChecked;
  protected readonly l2Category = this.state.l2Category;
  protected readonly l2ErrataMode = this.state.l2ErrataMode;
  protected readonly l2Reason = this.state.l2Reason;

  protected readonly l3ReprintOf = this.state.l3ReprintOf;
  protected readonly l3ArtistId = this.state.l3ArtistId;
  protected readonly l3CollectorNum = this.state.l3CollectorNum;
  protected readonly l3Public = this.state.l3Public;
  protected readonly l3Ownerless = this.state.l3Ownerless;
  protected readonly l3Errated = this.state.l3Errated;
  protected readonly l3ArtConfig = this.state.l3ArtConfig;
  protected readonly l3SelectedFile = this.state.l3SelectedFile;
  protected readonly l3PreviewArtUrl = this.state.l3PreviewArtUrl;
  protected readonly l3Reason = this.state.l3Reason;
  protected readonly previewLang = this.state.previewLang;

  protected readonly canEdit = this.state.canEdit;
  protected readonly canPublish = this.state.canPublish;
  protected readonly canViewHistory = this.state.canViewHistory;
  protected readonly canDeletePrint = this.state.canDeletePrint;
  protected readonly canDeleteFamily = this.state.canDeleteFamily;
  protected readonly canEditLevel1 = this.state.canEditLevel1;
  protected readonly canEditLevel2 = this.state.canEditLevel2;
  protected readonly canEditLevel3 = this.state.canEditLevel3;
  protected readonly isLockedByPublishPermission = this.state.isLockedByPublishPermission;
  protected readonly isActivePrintUnrenderedFan = this.state.isActivePrintUnrenderedFan;
  protected readonly activePrint = this.state.activePrint;
  protected readonly activeRaritySegment = this.state.activeRaritySegment;
  protected readonly siblingVariantGroups = this.state.siblingVariantGroups;
  protected readonly level3ImpactedPrints = this.state.level3ImpactedPrints;
  protected readonly level2ImpactedPrints = this.state.level2ImpactedPrints;
  protected readonly level1ImpactedPrints = this.state.level1ImpactedPrints;
  protected readonly reprintCandidates = this.state.reprintCandidates;
  protected readonly isHero = this.state.isHero;
  protected readonly isSpell = this.state.isSpell;
  protected readonly isLevel1Dirty = this.state.isLevel1Dirty;
  protected readonly isLevel2Dirty = this.state.isLevel2Dirty;
  protected readonly isLevel3Dirty = this.state.isLevel3Dirty;
  readonly hasUnsavedChanges = this.state.hasUnsavedChanges;
  protected readonly hidePrintedReminder = this.state.hidePrintedReminder;
  protected readonly previewReminderMode = this.state.previewReminderMode;
  protected readonly previewInput = this.state.previewInput;

  protected readonly historyButtonTitle = computed(() => {
    const count = this.familyDraftCount();
    if (count > 0) {
      return $localize`:@@cardref.forge.historyDraftTitle:${count}:count: modification(s) non encore exportée(s) dans une release CardsData sur cette famille.`;
    }
    return '';
  });

  protected readonly previewStatusLabel = computed(() => {
    const p = this.activePrint();
    if (!p) return '';
    if (!p.isPublic && p.visualsStale) return $localize`:@@cardref.forge.statusDraftStale:Brouillon · Visuel à régénérer`;
    if (p.visualsStale) return $localize`:@@cardref.forge.statusStale:Visuel à régénérer`;
    if (!p.isPublic) return $localize`:@@cardref.forge.statusDraft:Brouillon`;
    return $localize`:@@cardref.forge.statusPublic:Publiée`;
  });

  protected readonly previewStatusTone = computed<'green' | 'orange' | 'neutral'>(() => {
    const p = this.activePrint();
    if (!p) return 'neutral';
    if (p.visualsStale) return 'orange';
    if (!p.isPublic) return 'neutral';
    return 'green';
  });

  constructor() {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (this.hasUnsavedChanges()) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    const unregisterGuard = this.nav.registerUnsavedGuard((next, current) => {
      if (!this.hasUnsavedChanges()) return true;
      if (
        next.section !== current.section ||
        next.familyId !== current.familyId ||
        next.creating !== current.creating ||
        (next.printRef && next.printRef !== this.activePrintRef())
      ) {
        return this.askDiscardChanges();
      }
      return true;
    });
    this.destroyRef.onDestroy(() => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      unregisterGuard();
    });

    effect(() => {
      const fid = this.familyId();
      const pref = this.initialPrintRef();
      const targetKey = `${fid ?? ''}|${pref ?? ''}`;
      untracked(() => {
        if (targetKey === this.lastLoadedTargetKey) return;
        if (this.lastLoadedTargetKey !== null && this.hasUnsavedChanges()) {
          void this.confirmDiscardAndLoad(fid, pref, targetKey);
          return;
        }
        this.lastLoadedTargetKey = targetKey;
        void this.loadTarget(fid, pref);
      });
    });

    effect(() => {
      const p = this.activePrint();
      const lang = this.previewLang();
      if (!p || p.hasCommunityImages || isFanReference(p.reference)) return;
      const url = untracked(() => this.state.printedImageUrlFor(p, lang));
      if (!url || typeof Image === 'undefined') return;
      untracked(() => this.state.probePrintedImage(url));
    });
  }

  protected async onBackToList(): Promise<void> {
    if (this.savingLevel() !== null) return;
    if (this.hasUnsavedChanges() && !(await this.askDiscardChanges())) return;
    this.nav.runWithoutGuard(() => this.backToList.emit());
  }

  protected onPreviewReminderModeChange(mode: ReminderMode): void {
    this.state.setPreviewReminderMode(mode);
  }

  protected familyDisplayName(): string {
    return localizedValue(this.l1Names(), this.store.uiLang()) || `#${this.family()?.id ?? ''}`;
  }

  protected async selectPrint(ref: string): Promise<void> {
    if (this.savingLevel() !== null || ref === this.activePrintRef()) return;
    if ((this.isLevel2Dirty() || this.isLevel3Dirty()) && !(await this.askDiscardChanges())) {
      return;
    }
    const prevRef = this.activePrintRef();
    const seq = ++this.detailSeq;
    this.activePrintRef.set(ref);
    this.actionError.set(null);
    this.actionWarning.set(null);
    const fam = this.family();
    if (fam) this.nav.syncPrintUrl(fam.id, ref);
    const targetPrint = this.prints().find((p) => p.reference === ref);
    const canonicalCommon = pickCanonicalCommon(this.prints(), targetPrint);
    const needCommonRefresh =
      !!canonicalCommon &&
      canonicalCommon.reference !== ref &&
      this.state.commonCardDetail()?.print.reference !== canonicalCommon.reference;
    try {
      const [, commonRes] = await Promise.all([
        this.loadPrintDetail(ref, seq),
        needCommonRefresh
          ? this.api.getCard(canonicalCommon.reference).catch((err) => {
              this.actionWarning.set(this.commonBaselineWarning(canonicalCommon.reference, err));
              return null;
            })
          : Promise.resolve(null),
      ]);
      if (seq !== this.detailSeq) return;
      if (commonRes) {
        this.state.commonCardDetail.set(commonRes);
      }
    } catch (err) {
      if (seq !== this.detailSeq) return;
      this.activePrintRef.set(prevRef);
      if (fam && prevRef) this.nav.syncPrintUrl(fam.id, prevRef);
      this.actionError.set(errorMessage(err));
    }
  }

  protected openHistoryLink(event: MouseEvent, level?: 1 | 2 | 3): void {
    const fam = this.family();
    const pr = this.activePrint();
    this.nav.openHistoryFromLink(event, {
      domain: 'cards',
      familyId: fam?.id ?? null,
      printRef: level === 2 || level === 3 ? (pr?.reference ?? null) : null,
      level: level ?? null,
    });
  }

  protected historyUrl(level?: 1 | 2 | 3): string {
    const fam = this.family();
    const pr = this.activePrint();
    return this.nav.sectionUrl('cardref-history', {
      domain: 'cards',
      family: fam?.id ?? null,
      print: level === 2 || level === 3 ? (pr?.reference ?? null) : null,
      level: level ?? null,
    });
  }

  protected setL1Name(loc: CardLocale, val: string): void {
    this.state.setL1Name(loc, val);
  }

  protected setL1Flavor(loc: CardLocale, val: string): void {
    this.state.setL1Flavor(loc, val);
  }

  protected toggleL1SubType(ref: string): void {
    this.state.toggleL1SubType(ref);
  }

  protected addL2Line(slot: 'MAIN_EFFECT' | 'ECHO_EFFECT'): void {
    this.state.addL2Line(slot);
  }

  protected setL2Fragment(uid: number, part: 'trigger' | 'condition' | 'output', val: PickedFragment | null): void {
    this.state.setL2Fragment(uid, part, val);
  }

  protected onL2FragmentChange(event: FragmentChangeEvent): void {
    this.state.applyL2FragmentChange(event);
  }

  protected onL2MoveLine(event: MoveLineEvent): void {
    this.state.moveL2Line(event);
  }

  protected removeL2Line(uid: number): void {
    this.state.removeL2Line(uid);
  }

  protected onL2AddReminder(event: ReminderChangeEvent): void {
    this.state.addL2Reminder(event);
  }

  protected onL2RemoveReminder(event: ReminderChangeEvent): void {
    this.state.removeL2Reminder(event);
  }

  protected onL2GoldChange(event: GoldChangeEvent): void {
    this.state.setL2Gold(event);
  }

  protected onToggleSibling(event: { key: string; checked: boolean }): void {
    this.state.toggleSibling(event);
  }

  protected onArtFileSelected(event: Event): void {
    const inputEl = event.target as HTMLInputElement;
    this.state.selectArtFile(inputEl.files?.[0] ?? null);
  }

  protected onReprintChange(ref: string): void {
    this.state.applyReprintChange(ref);
  }

  protected setZoom(raw: string): void {
    this.state.setZoom(raw);
  }

  protected toggleFlipX(): void {
    this.state.toggleFlipX();
  }

  protected resetCrop(): void {
    this.state.resetCrop();
  }

  protected async saveLevel1(): Promise<void> {
    const fam = this.family();
    if (!fam || this.savingLevel() !== null || !this.canEditLevel1()) return;
    this.actionError.set(null);
    this.actionWarning.set(null);

    if (!(this.l1Names()['en_US'] ?? '').trim()) {
      this.actionError.set($localize`:@@cardref.create.errEnName:Le nom anglais (en_US) est obligatoire.`);
      return;
    }

    const namePatch = diffLocaleMap(fam.name, this.l1Names());
    const flavorPatch = diffLocaleMap(fam.flavorText, this.l1Flavors());
    const l1ContentDirty = isLevel1ContentDirty(fam, this.l1Names(), this.l1Flavors(), this.l1Type(), this.l1SubTypes());
    const forceErrata = this.l1ErrataMode() === 'forceTrue';

    if (!l1ContentDirty && !forceErrata) {
      this.toast.show($localize`:@@cardref.forge.noChanges:Aucune modification à enregistrer.`);
      return;
    }

    const reason = this.l1Reason().trim() || null;
    const otherImpactedCount = Math.max(0, this.level1ImpactedPrints().length - 1);
    const warnings: string[] = [];
    this.savingLevel.set(1);
    let metaSaved = false;
    try {
      const updatedFam = await this.api.patchFamily(fam.id, {
        ...(namePatch ? { name: namePatch } : {}),
        ...(flavorPatch ? { flavorText: flavorPatch } : {}),
        cardTypeReference: this.l1Type(),
        subTypes: this.l1SubTypes(),
        category: this.l1Category(),
        errataMode: this.l1ErrataMode(),
        reason,
      });
      metaSaved = true;
      this.state.syncLevel1FromFamily(updatedFam ?? { ...fam, ...this.state.localLevel1Snapshot(fam) });

      const pr = this.activePrint();
      const renderResult: RenderAndUploadResult =
        pr && l1ContentDirty
          ? await this.visualExport.renderAndUploadPrint(pr.reference, {
              reprintOf: pr.reprintOf ?? '',
              reason,
              persistArtConfig: false,
              requireSourceArt: false,
              printHint: pr,
              commonDetail: this.state.commonCardDetail(),
              familyPrints: this.prints(),
              onCommonRefreshError: (ref, err) => warnings.push(this.commonBaselineWarning(ref, err)),
            })
          : 'skipped';

      await this.state.refreshPrintsAndDraftCount(fam.id);
      this.staleChanged.emit();
      this.notifyPostSaveResult(renderResult, l1ContentDirty ? otherImpactedCount : 0, warnings);
    } catch (err) {
      await this.handleSaveError(fam.id, metaSaved, err);
    } finally {
      this.savingLevel.set(null);
    }
  }

  protected async saveLevel2(): Promise<void> {
    const fam = this.family();
    const pr = this.activePrint();
    const seg = this.activeRaritySegment();
    if (!fam || !pr || !seg || this.savingLevel() !== null || !this.canEditLevel2()) return;
    this.actionError.set(null);
    this.actionWarning.set(null);

    const lines = buildEffectLineInputs(this.l2Lines());
    for (const l of this.l2Lines()) {
      if (!l.trigger && !l.condition && !l.output) continue;
      if (l.slot === 'ECHO_EFFECT' && !isValidEchoLine(l)) {
        this.actionError.set(
          $localize`:@@cardref.forge.echoTriggerRequired:Une capacité de Soutien / Écho nécessite un déclencheur Écho ({D} ou {I}).`,
        );
        return;
      }
    }
    const alsoApplyTo: string[] = [];
    const checked = this.l2SiblingChecked();
    for (const g of this.siblingVariantGroups()) {
      if (checked[g.key]) {
        for (const sp of g.prints) alsoApplyTo.push(sp.reference);
      }
    }
    const nextStats = this.state.currentL2Stats();
    const l2ContentDirty = isLevel2ContentDirty(pr, this.cardDetail(), nextStats, lines) || alsoApplyTo.length > 0;
    const forceErrata = this.l2ErrataMode() === 'forceTrue';
    if (!l2ContentDirty && !forceErrata) {
      this.toast.show($localize`:@@cardref.forge.noChanges:Aucune modification à enregistrer.`);
      return;
    }

    // Gold zones are presentation: alone, they do not make the card errated unless asked.
    const goldOnly =
      l2ContentDirty &&
      alsoApplyTo.length === 0 &&
      !isLevel2ContentDirty(pr, this.cardDetail(), nextStats, lines, { ignoreGold: true });
    const category =
      goldOnly && this.l2Category() === 'correction' && this.l2ErrataMode() === 'auto' ? 'form' : this.l2Category();

    const reason = this.l2Reason().trim() || null;
    const otherImpactedCount = Math.max(0, this.level2ImpactedPrints().length - 1);
    const warnings: string[] = [];
    this.savingLevel.set(2);
    let metaSaved = false;
    try {
      await this.api.updateVariant(fam.id, seg, {
        stats: { ...nextStats },
        lines,
        ...(alsoApplyTo.length ? { alsoApplyTo } : {}),
        category,
        errataMode: this.l2ErrataMode(),
        reason,
      });
      metaSaved = true;
      this.l2Reason.set('');
      this.l2Category.set('correction');
      this.l2ErrataMode.set('auto');
      this.l2SiblingChecked.set({});

      const renderResult: RenderAndUploadResult = l2ContentDirty
        ? await this.visualExport.renderAndUploadPrint(pr.reference, {
            reprintOf: pr.reprintOf ?? '',
            reason,
            persistArtConfig: false,
            requireSourceArt: false,
            printHint: pr,
            commonDetail: this.state.commonCardDetail(),
            familyPrints: this.prints(),
            refreshCommonBaseline: alsoApplyTo.length > 0,
            onCommonRefreshError: (ref, err) => warnings.push(this.commonBaselineWarning(ref, err)),
          })
        : 'skipped';

      await Promise.all([
        this.state.refreshLevel2Only(pr.reference),
        this.state.refreshPrintsAndDraftCount(fam.id),
      ]);
      this.staleChanged.emit();
      this.notifyPostSaveResult(renderResult, l2ContentDirty ? otherImpactedCount : 0, warnings);
    } catch (err) {
      await this.handleSaveError(fam.id, metaSaved, err);
    } finally {
      this.savingLevel.set(null);
    }
  }

  protected async saveLevel3(): Promise<void> {
    const fam = this.family();
    const pr = this.activePrint();
    if (!pr || this.savingLevel() !== null || !this.canEditLevel3()) return;
    this.actionError.set(null);
    this.actionWarning.set(null);

    const meta = this.state.level3MetaChanges(pr);
    const file = this.l3SelectedFile();
    const snapshotArtConfig: ArtConfig = { ...this.l3ArtConfig() };
    const l3ArtDirty = !!file || meta.reprintChanged || isArtConfigDifferent(pr.artConfig, this.l3ArtConfig());

    if (!meta.dirty && !l3ArtDirty) {
      this.toast.show($localize`:@@cardref.forge.noChanges:Aucune modification à enregistrer.`);
      return;
    }

    const reason = this.l3Reason().trim() || null;
    this.savingLevel.set(3);
    let metaSaved = false;
    try {
      if (meta.dirty) {
        const flags: Record<string, boolean> = {};
        if (meta.publicChanged) flags['isPublic'] = meta.nextPublic;
        if (meta.erratedChanged) flags['isErrated'] = this.l3Errated();
        if (meta.ownerlessChanged) flags['isOwnerless'] = this.l3Ownerless();

        await this.api.patchPrint(pr.reference, {
          ...(meta.artistChanged ? { artistId: meta.nextArtistId } : {}),
          ...(meta.collectorChanged ? { collectorNumberFormatted: meta.nextCollector } : {}),
          ...(meta.reprintChanged ? { reprintOf: meta.reprint } : {}),
          ...(Object.keys(flags).length > 0 ? { flags } : {}),
          ...(meta.erratedChanged ? {} : { category: 'form', errataMode: 'forceFalse' }),
          reason,
        });
        metaSaved = true;
        this.l3Reason.set('');
      }

      const warnings: string[] = [];
      let renderResult: RenderAndUploadResult = 'skipped';
      if (l3ArtDirty || meta.artistChanged || meta.collectorChanged) {
        renderResult = await this.visualExport.renderAndUploadPrint(pr.reference, {
          sourceFile: file,
          reprintOf: meta.reprint,
          reason,
          artConfigSnapshot: l3ArtDirty ? snapshotArtConfig : undefined,
          persistArtConfig: l3ArtDirty,
          requireSourceArt: l3ArtDirty,
          printHint: pr,
          commonDetail: this.state.commonCardDetail(),
          familyPrints: this.prints(),
          onCommonRefreshError: (ref, err) => warnings.push(this.commonBaselineWarning(ref, err)),
        });
      }

      this.l3SelectedFile.set(null);
      this.l3Reason.set('');
      await Promise.all([
        this.state.refreshLevel3Only(pr.reference),
        fam ? this.state.refreshPrintsAndDraftCount(fam.id) : Promise.resolve(),
      ]);
      this.staleChanged.emit();
      this.notifyPostSaveResult(renderResult, 0, warnings);
    } catch (err) {
      await this.handleSaveError(fam?.id ?? null, metaSaved, err);
    } finally {
      this.savingLevel.set(null);
    }
  }

  protected async quickAddVariant(raritySegment: 'R1' | 'R2' | 'E', faction?: string): Promise<void> {
    const fam = this.family();
    const base = this.prints()[0];
    if (!fam || !base || this.creatingVariant() || !this.canEdit()) return;
    if (this.hasUnsavedChanges() && !(await this.askDiscardChanges())) return;
    this.creatingVariant.set(true);
    this.actionError.set(null);
    this.actionWarning.set(null);
    try {
      const created = await this.api.createVariant(fam.id, {
        setReference: base.setReference,
        raritySegment,
        factionReference: faction ?? base.factionReference,
        productReference: 'B',
        number: familyNumberOf(base.reference),
        copyFromReference: base.reference,
        isPublic: false,
      });
      this.showR2Picker.set(false);
      this.toast.show($localize`:@@cardref.forge.variantCreated:Variante créée : ${created.reference}:ref:.`);
      this.lastLoadedTargetKey = `${fam.id}|${created.reference}`;
      this.nav.syncPrintUrl(fam.id, created.reference);
      await this.loadFamily(fam.id, created.reference);
      this.staleChanged.emit();
    } catch (err) {
      this.actionError.set(errorMessage(err));
    } finally {
      this.creatingVariant.set(false);
    }
  }

  protected onQuickAddVariant(event: { raritySegment: 'R1' | 'R2' | 'E'; faction?: string }): void {
    void this.quickAddVariant(event.raritySegment, event.faction);
  }

  protected openAltArtDrawer(): void {
    const p = this.activePrint();
    if (!p) return;
    this.altSetRef.set(p.setReference);
    this.altProductRef.set('A');
    this.altArtistId.set(p.artistId ? String(p.artistId) : '');
    this.showAltArtForm.set(true);
  }

  protected async submitAltArt(): Promise<void> {
    const source = this.activePrint();
    if (!source || this.creatingVariant() || !this.canEdit()) return;
    if (this.hasUnsavedChanges() && !(await this.askDiscardChanges())) return;
    this.creatingVariant.set(true);
    this.actionError.set(null);
    this.actionWarning.set(null);
    try {
      const created = await this.api.createAltArt({
        sourceReference: source.reference,
        setReference: this.altSetRef() || source.setReference,
        productReference: this.altProductRef() || 'A',
        artistId: this.altArtistId() ? Number(this.altArtistId()) : null,
        isPublic: false,
      });
      this.showAltArtForm.set(false);
      this.toast.show($localize`:@@cardref.forge.altArtCreated:Illustration alternative créée : ${created.reference}:ref:.`);
      this.lastLoadedTargetKey = `${source.cardFamilyId}|${created.reference}`;
      this.nav.syncPrintUrl(source.cardFamilyId, created.reference);
      await this.loadFamily(source.cardFamilyId, created.reference);
      this.staleChanged.emit();
    } catch (err) {
      this.actionError.set(errorMessage(err));
    } finally {
      this.creatingVariant.set(false);
    }
  }

  /** Deletes the active print and shows another one of the card. */
  protected async deletePrint(): Promise<void> {
    const fam = this.family();
    const print = this.activePrint();
    if (!fam || !print || !this.canDeletePrint() || !(await this.canStartDeletion())) return;
    const next = this.prints().find((p) => p.reference !== print.reference);
    if (!next || !(await this.runDeletion('prints', print.reference, print.reference))) return;
    this.toast.show($localize`:@@cardref.forge.printDeleted:Édition supprimée : ${print.reference}:ref:.`);
    this.lastLoadedTargetKey = `${fam.id}|${next.reference}`;
    this.nav.syncPrintUrl(fam.id, next.reference);
    await this.loadFamily(fam.id, next.reference);
    this.staleChanged.emit();
  }

  /** Deletes the whole card (every print) and goes back to the search. */
  protected async deleteFamily(): Promise<void> {
    const fam = this.family();
    if (!fam || !this.canDeleteFamily() || !(await this.canStartDeletion())) return;
    if (!(await this.runDeletion('families', fam.id, this.familyDisplayName()))) return;
    this.toast.show($localize`:@@cardref.forge.familyDeleted:Carte supprimée.`);
    this.nav.runWithoutGuard(() => this.backToList.emit());
  }

  private async canStartDeletion(): Promise<boolean> {
    if (this.deleting() || this.creatingVariant() || this.savingLevel() !== null) return false;
    return !this.hasUnsavedChanges() || this.askDiscardChanges();
  }

  private async runDeletion(resource: 'prints' | 'families', key: string | number, label: string): Promise<boolean> {
    this.deleting.set(true);
    this.actionError.set(null);
    this.actionWarning.set(null);
    try {
      const outcome = await this.deletion.run({ resource, key, label });
      if (outcome.status === 'refused') this.actionError.set(outcome.message);
      return outcome.status === 'deleted';
    } finally {
      this.deleting.set(false);
    }
  }

  private async confirmDiscardAndLoad(fid: number | null, pref: string | null, targetKey: string): Promise<void> {
    if (!(await this.askDiscardChanges())) return;
    this.lastLoadedTargetKey = targetKey;
    await this.loadTarget(fid, pref);
  }

  private askDiscardChanges(): Promise<boolean> {
    return this.confirm.ask({
      title: $localize`:@@cardref.common.unsavedTitle:Modifications non enregistrées`,
      message: $localize`:@@cardref.common.unsavedMsg:Des modifications non enregistrées seront perdues. Continuer quand même ?`,
      confirmLabel: $localize`:@@cardref.common.discard:Ignorer les modifications`,
      cancelLabel: $localize`:@@cardref.common.cancel:Annuler`,
      danger: true,
    });
  }

  private commonBaselineWarning(ref: string, err: unknown): string {
    return $localize`:@@cardref.forge.commonBaselineFailed:Impossible de charger la commune de référence pour la comparaison (${ref}:ref:) : ${errorMessage(err)}:err:.`;
  }

  private async handleSaveError(familyId: number | null, metaSaved: boolean, err: unknown): Promise<void> {
    if (metaSaved) {
      this.actionWarning.set(
        $localize`:@@cardref.forge.savedRefreshFailed:Modifications enregistrées, mais l’actualisation ou la génération du visuel a échoué : ${errorMessage(err)}:err:.`,
      );
      if (familyId !== null) await this.state.refreshPrintsAndDraftCount(familyId, true);
      this.staleChanged.emit();
    } else {
      this.actionError.set(errorMessage(err));
    }
  }

  private notifyPostSaveResult(
    renderResult: RenderAndUploadResult,
    otherStaleCount: number,
    extraWarnings: readonly string[] = [],
  ): void {
    if (renderResult === 'source_error') {
      this.actionError.set(
        $localize`:@@cardref.forge.savedVisualsFailed:Modifications enregistrées, mais l’illustration source est introuvable : le visuel reste à régénérer.`,
      );
    } else {
      this.toast.show($localize`:@@cardref.forge.saved:Modifications enregistrées.`);
    }
    const allWarnings = [...extraWarnings];
    if (otherStaleCount > 0) {
      allWarnings.push(
        $localize`:@@cardref.forge.otherPrintsStale:${otherStaleCount}:count: autre(s) carte(s) concernée(s) conservent un visuel à régénérer.`,
      );
    }
    if (allWarnings.length > 0) {
      this.actionWarning.set(allWarnings.join(' '));
    }
  }

  private async loadTarget(familyId: number | null, printRef: string | null): Promise<void> {
    if (familyId) {
      await this.loadFamily(familyId, printRef);
      return;
    }
    if (printRef) {
      const seq = ++this.loadSeq;
      this.loading.set(true);
      this.loadError.set(null);
      try {
        const card = await this.api.getCard(printRef);
        if (seq !== this.loadSeq) return;
        await this.loadFamily(card.family.id, card.print.reference);
      } catch (err) {
        if (seq === this.loadSeq) {
          this.loadError.set(errorMessage(err));
          this.loading.set(false);
        }
      }
    }
  }

  private async loadFamily(id: number, targetPrintRef: string | null): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.loadError.set(null);
    this.actionError.set(null);
    this.actionWarning.set(null);
    this.showR2Picker.set(false);
    this.showAltArtForm.set(false);
    try {
      const [res, draftCount] = await Promise.all([
        this.api.getFamily(id),
        this.state.loadFamilyDraftCount(id),
      ]);
      if (seq !== this.loadSeq) return;
      this.family.set(res.family);
      this.prints.set(res.prints ?? []);
      this.familyDraftCount.set(draftCount);
      this.state.familyUniqueCount.set(res.uniqueCount ?? 0);

      this.state.syncLevel1FromFamily(res.family);

      const chosenRef =
        (targetPrintRef && res.prints.some((p) => p.reference === targetPrintRef) ? targetPrintRef : null) ??
        res.prints[0]?.reference ??
        null;
      this.state.commonCardDetail.set(null);
      this.activePrintRef.set(chosenRef);

      if (!chosenRef) {
        this.cardDetail.set(null);
        this.state.clearLevel2And3State();
        return;
      }

      const dSeq = ++this.detailSeq;
      const chosenPrint = (res.prints ?? []).find((p) => p.reference === chosenRef);
      const commonPrint = pickCanonicalCommon(res.prints ?? [], chosenPrint);
      const commonPromise =
        commonPrint && commonPrint.reference !== chosenRef
          ? this.api.getCard(commonPrint.reference).catch((err) => {
              this.actionWarning.set(this.commonBaselineWarning(commonPrint.reference, err));
              return null;
            })
          : Promise.resolve(null);
      const [, commonRes] = await Promise.all([this.loadPrintDetail(chosenRef, dSeq), commonPromise]);
      if (seq !== this.loadSeq || dSeq !== this.detailSeq) return;
      if (commonRes) {
        this.state.commonCardDetail.set(commonRes);
      } else if (commonPrint && commonPrint.reference === chosenRef) {
        this.state.commonCardDetail.set(this.cardDetail());
      }
    } catch (err) {
      if (seq === this.loadSeq) {
        this.loadError.set(errorMessage(err));
      }
    } finally {
      if (seq === this.loadSeq) this.loading.set(false);
    }
  }

  private async loadPrintDetail(ref: string, seq = ++this.detailSeq): Promise<void> {
    const card = await this.api.getCard(ref);
    if (seq !== this.detailSeq) return;
    this.cardDetail.set(card);
    const targetPrint = this.prints().find((p) => p.reference === ref);
    const canonicalCommon = pickCanonicalCommon(this.prints(), targetPrint);
    if (card.print.rarityReference === 'C' && (!canonicalCommon || canonicalCommon.reference === card.print.reference)) {
      this.state.commonCardDetail.set(card);
    }
    this.state.populateLevel2Form(card);
    this.state.populateLevel3Form(card);
  }
}

export { CARD_LOCALES };
