import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { cardImageUrl } from '../../../../../../../../shared/card-renderer/dist/index';
import { AdminNavService } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import { DEFAULT_ART_CONFIG, pickCanonicalCommon, type CardRenderInput } from '../../../core/card-renderer.service';
import { CardVisualExportService, type RenderAndUploadResult } from '../../../core/card-visual-export.service';
import { composeEffectTexts } from '../../../core/effect-text';
import {
  CARD_LOCALES,
  familyNumberOf,
  isFanReference,
  isValidEchoLine,
  localizedValue,
  raritySegmentOf,
  type ArtConfig,
  type CardDetailResponse,
  type CardFamily,
  type CardLocale,
  type CardPrint,
  type ChangeCategory,
  type ErrataMode,
  type PreviewLang,
  type ReminderMode,
} from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { diffLocaleMap, errorMessage } from '../../../core/utils';
import { ALTERED_CORE } from '../../../embed/host';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { AcIcon } from '../../../ui/icon/icon';
import { ReferentialHeaderActions } from '../../../ui/referential-header-actions/referential-header-actions';
import { ToastService } from '../../../ui/toast/toast.service';
import { CardPreview } from '../card-preview/card-preview';
import type {
  EditableEffectLine,
  FragmentChangeEvent,
  MoveLineEvent,
  ReminderChangeEvent,
} from '../effect-lines-editor/effect-lines-editor';
import type { PickedFragment } from '../fragment-picker/fragment-picker';
import { CardForgeLevel1 } from './card-forge-level1/card-forge-level1';
import { CardForgeLevel2 } from './card-forge-level2/card-forge-level2';
import { CardForgeLevel3 } from './card-forge-level3/card-forge-level3';
import { CardForgeVariantBar } from './card-forge-variant-bar/card-forge-variant-bar';
import {
  buildEffectLineInputs,
  isArtConfigDifferent,
  isLevel1ContentDirty,
  isLevel2ContentDirty,
  moveArrayItem,
  parseIntOrNull,
  type LevelStats,
  type VariantGroup,
} from './card-forge.models';

const MAX_PRINTED_IMG_CACHE = 200;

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
  templateUrl: './card-forge.html',
  styleUrl: './card-forge.scss',
})
export class CardForge {
  private readonly api = inject(CardApiService);
  private readonly host = inject(ALTERED_CORE);
  private readonly visualExport = inject(CardVisualExportService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly confirm = inject(ConfirmService);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  private readonly toast = inject(ToastService);

  readonly familyId = input<number | null>(null);
  readonly initialPrintRef = input<string | null>(null);

  readonly backToList = output<void>();
  readonly staleChanged = output<void>();

  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly actionError = signal<string | null>(null);
  protected readonly actionWarning = signal<string | null>(null);
  protected readonly family = signal<CardFamily | null>(null);
  protected readonly prints = signal<CardPrint[]>([]);
  protected readonly activePrintRef = signal<string | null>(null);
  protected readonly cardDetail = signal<CardDetailResponse | null>(null);
  protected readonly familyDraftCount = signal(0);
  private readonly commonCardDetail = signal<CardDetailResponse | null>(null);

  // Level 1 (Family) form state
  protected readonly l1Locale = signal<CardLocale>('en_US');
  protected readonly l1Names = signal<Record<string, string>>({});
  protected readonly l1Flavors = signal<Record<string, string>>({});
  protected readonly l1Type = signal('CHARACTER');
  protected readonly l1SubTypes = signal<string[]>([]);

  // Level 2 (Gameplay Variant) form state
  protected readonly l2MainCost = signal('');
  protected readonly l2RecallCost = signal('');
  protected readonly l2Forest = signal('');
  protected readonly l2Mountain = signal('');
  protected readonly l2Ocean = signal('');
  protected readonly l2Reserve = signal('');
  protected readonly l2Permanent = signal('');
  protected readonly l2Lines = signal<EditableEffectLine[]>([]);
  protected readonly l2SiblingChecked = signal<Record<string, boolean>>({});
  private nextLineUid = 1;
  private defaultEchoTriggerPromise?: Promise<PickedFragment | null>;

  // Level 3 (Art / Print) form state
  protected readonly l3ReprintOf = signal('');
  protected readonly l3ArtistId = signal('');
  protected readonly l3CollectorNum = signal('');
  protected readonly l3Public = signal(false);
  protected readonly l3Ownerless = signal(false);
  protected readonly l3Errated = signal(false);
  protected readonly l3ArtConfig = signal<ArtConfig>({ ...DEFAULT_ART_CONFIG });
  protected readonly l3SelectedFile = signal<File | null>(null);
  protected readonly l3PreviewArtUrl = signal<string | null>(null);
  protected readonly previewLang = signal<PreviewLang>(this.store.uiLang() === 'fr' ? 'fr' : 'en');
  private readonly preferredReminderMode = signal<ReminderMode>('printed');
  private readonly printedImgCache = new Map<string, boolean>();
  private readonly printedImgInFlight = new Map<string, Promise<boolean>>();
  private readonly printedImgRev = signal(0);

  // Per-level save state (category + errataMode + reason)
  protected readonly l1Category = signal<ChangeCategory>('correction');
  protected readonly l1ErrataMode = signal<ErrataMode>('auto');
  protected readonly l2Category = signal<ChangeCategory>('correction');
  protected readonly l2ErrataMode = signal<ErrataMode>('auto');
  protected readonly l1Reason = signal('');
  protected readonly l2Reason = signal('');
  protected readonly l3Reason = signal('');
  protected readonly savingLevel = signal<1 | 2 | 3 | null>(null);

  // Quick Variant / Alt-Art creation drawers
  protected readonly showR2Picker = signal(false);
  protected readonly showAltArtForm = signal(false);
  protected readonly altSetRef = signal('');
  protected readonly altProductRef = signal('A');
  protected readonly altArtistId = signal('');
  protected readonly creatingVariant = signal(false);

  private loadedObjectUrl: string | null = null;
  private loadSeq = 0;
  private detailSeq = 0;
  private lastLoadedTargetKey: string | null = null;

  protected readonly canEdit = computed(() => !!this.store.context()?.sections.cards.canEdit);
  protected readonly canPublish = computed(() => !!this.store.context()?.sections.cards.canPublish);
  protected readonly canViewHistory = computed(() => !!this.store.context()?.sections?.history?.access);

  protected readonly isActivePrintUnrenderedFan = computed(() => {
    const p = this.activePrint();
    return (
      !!p &&
      isFanReference(p.reference) &&
      !p.hasCommunityImages &&
      !this.l3ReprintOf().trim() &&
      !this.l3SelectedFile()
    );
  });

  protected readonly activePrint = computed<CardPrint | null>(() => {
    const ref = this.activePrintRef();
    const list = this.prints();
    return list.find((p) => p.reference === ref) ?? list[0] ?? null;
  });

  protected readonly activeRaritySegment = computed(() => {
    const p = this.activePrint();
    return p ? raritySegmentOf(p.reference) || p.rarityReference : '';
  });

  protected readonly variantGroups = computed<VariantGroup[]>(() => {
    const groups = new Map<string, VariantGroup>();
    for (const p of this.prints()) {
      const seg = raritySegmentOf(p.reference) || p.rarityReference;
      const key = `${p.factionReference}:${seg}`;
      let g = groups.get(key);
      if (!g) {
        g = {
          key,
          faction: p.factionReference,
          raritySegment: seg,
          label: `${p.factionReference} · ${seg}`,
          prints: [],
        };
        groups.set(key, g);
      }
      g.prints.push(p);
    }
    return [...groups.values()];
  });

  protected readonly activeVariantGroup = computed<VariantGroup | null>(() => {
    const p = this.activePrint();
    if (!p) return null;
    const seg = raritySegmentOf(p.reference) || p.rarityReference;
    return this.variantGroups().find((g) => g.faction === p.factionReference && g.raritySegment === seg) ?? null;
  });

  protected readonly siblingVariantGroups = computed(() => {
    const cur = this.activeVariantGroup();
    if (!cur) return [];
    return this.variantGroups().filter((g) => g.key !== cur.key);
  });

  protected readonly level3ImpactedPrints = computed<CardPrint[]>(() => {
    const cur = this.activePrint();
    if (!cur) return [];
    const reprints = this.prints().filter((p) => p.reprintOf === cur.reference);
    return [cur, ...reprints];
  });

  protected readonly level2ImpactedPrints = computed<CardPrint[]>(() => {
    const cur = this.activeVariantGroup();
    if (!cur) return [];
    const out: CardPrint[] = [...cur.prints];
    const checked = this.l2SiblingChecked();
    for (const g of this.siblingVariantGroups()) {
      if (checked[g.key]) out.push(...g.prints);
    }
    return out;
  });

  protected readonly level1ImpactedPrints = computed<CardPrint[]>(() => this.prints());

  protected readonly reprintCandidates = computed(() => {
    const cur = this.activePrint();
    if (!cur) return [];
    return this.prints().filter(
      (p) =>
        p.reference !== cur.reference &&
        p.cardFamilyId === cur.cardFamilyId &&
        p.factionReference === cur.factionReference &&
        p.rarityReference === cur.rarityReference &&
        !p.reprintOf,
    );
  });

  protected readonly isHero = computed(() => this.l1Type() === 'HERO');
  protected readonly isSpell = computed(() => this.l1Type() === 'SPELL');

  protected readonly isLevel1Dirty = computed(() => {
    const fam = this.family();
    if (!fam || this.loading()) return false;
    return (
      isLevel1ContentDirty(fam, this.l1Names(), this.l1Flavors(), this.l1Type(), this.l1SubTypes()) ||
      this.l1Reason().trim().length > 0 ||
      this.l1ErrataMode() === 'forceTrue'
    );
  });

  protected readonly isLevel2Dirty = computed(() => {
    const pr = this.activePrint();
    const detail = this.cardDetail();
    if (!pr || this.loading() || detail?.print.reference !== pr.reference) return false;
    const hasCheckedSibling = Object.values(this.l2SiblingChecked()).some(Boolean);
    return (
      isLevel2ContentDirty(pr, detail, this.currentL2Stats(), buildEffectLineInputs(this.l2Lines())) ||
      hasCheckedSibling ||
      this.l2Reason().trim().length > 0 ||
      this.l2ErrataMode() === 'forceTrue'
    );
  });

  protected readonly isLevel3Dirty = computed(() => {
    const pr = this.activePrint();
    if (!pr || this.loading()) return false;
    return (
      this.isLevel3MetaDirty(pr) ||
      !!this.l3SelectedFile() ||
      isArtConfigDifferent(pr.artConfig, this.l3ArtConfig()) ||
      this.l3Reason().trim().length > 0
    );
  });

  readonly hasUnsavedChanges = computed(
    () => !this.loading() && !this.loadError() && (this.isLevel1Dirty() || this.isLevel2Dirty() || this.isLevel3Dirty()),
  );

  protected readonly hidePrintedReminder = computed<boolean>(() => {
    const p = this.activePrint();
    if (!p) return false;
    if (p.hasCommunityImages) return false;
    if (isFanReference(p.reference)) return !this.canEdit();
    this.printedImgRev();
    const url = this.printedImageUrlFor(p, this.previewLang());
    if (!url) return true;
    return this.printedImgCache.get(url) === false;
  });

  protected readonly previewReminderMode = computed<ReminderMode>(() =>
    this.hidePrintedReminder() && this.preferredReminderMode() === 'printed'
      ? 'expert'
      : this.preferredReminderMode(),
  );

  protected readonly previewInput = computed<CardRenderInput>(() => this.buildPreviewRenderInput(this.previewReminderMode()));

  protected readonly historyButtonTitle = computed(() => {
    const count = this.familyDraftCount();
    if (count > 0) {
      return $localize`:@@forge.historyDraftTitle:${count}:count: modification(s) non encore exportée(s) dans une release CardsData sur cette famille.`;
    }
    return '';
  });

  protected readonly previewStatusLabel = computed(() => {
    const p = this.activePrint();
    if (!p) return '';
    if (!p.isPublic && p.visualsStale) return $localize`:@@forge.statusDraftStale:Brouillon · Visuel à régénérer`;
    if (p.visualsStale) return $localize`:@@forge.statusStale:Visuel à régénérer`;
    if (!p.isPublic) return $localize`:@@forge.statusDraft:Brouillon`;
    return $localize`:@@forge.statusPublic:Publiée`;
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
      this.revokeObjectUrl();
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
      const url = untracked(() => this.printedImageUrlFor(p, lang));
      if (!url || typeof Image === 'undefined') return;
      untracked(() => this.probePrintedImage(url));
    });
  }

  protected async onBackToList(): Promise<void> {
    if (this.savingLevel() !== null) return;
    if (this.hasUnsavedChanges() && !(await this.askDiscardChanges())) return;
    this.nav.runWithoutGuard(() => this.backToList.emit());
  }

  protected onPreviewReminderModeChange(mode: ReminderMode): void {
    if (mode === 'printed' && this.hidePrintedReminder()) return;
    this.preferredReminderMode.set(mode);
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
      this.commonCardDetail()?.print.reference !== canonicalCommon.reference;
    try {
      const [, commonRes] = await Promise.all([
        this.loadPrintDetail(ref, seq),
        needCommonRefresh
          ? this.api.getCard(canonicalCommon.reference).catch((err) => {
              this.actionWarning.set(
                $localize`:@@forge.commonBaselineFailed:Impossible de charger la commune de référence pour la comparaison (${canonicalCommon.reference}:ref:) : ${this.errText(err)}:err:.`,
              );
              return null;
            })
          : Promise.resolve(null),
      ]);
      if (seq !== this.detailSeq) return;
      if (commonRes) {
        this.commonCardDetail.set(commonRes);
      }
    } catch (err) {
      if (seq !== this.detailSeq) return;
      this.activePrintRef.set(prevRef);
      if (fam && prevRef) this.nav.syncPrintUrl(fam.id, prevRef);
      this.actionError.set(this.errText(err));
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
    return this.nav.phpSectionUrl('cardref-history', {
      domain: 'cards',
      family: fam?.id ?? null,
      print: level === 2 || level === 3 ? pr?.reference ?? null : null,
      level: level ?? null,
    });
  }

  protected setL1Name(loc: CardLocale, val: string): void {
    this.l1Names.update((m) => ({ ...m, [loc]: val }));
  }

  protected setL1Flavor(loc: CardLocale, val: string): void {
    this.l1Flavors.update((m) => ({ ...m, [loc]: val }));
  }

  protected toggleL1SubType(ref: string): void {
    this.l1SubTypes.update((cur) => (cur.includes(ref) ? cur.filter((x) => x !== ref) : [...cur, ref]));
  }

  protected addL2Line(slot: 'MAIN_EFFECT' | 'ECHO_EFFECT'): void {
    if (slot === 'ECHO_EFFECT' && this.l2Lines().some((l) => l.slot === 'ECHO_EFFECT')) return;
    const uid = this.nextLineUid++;
    this.l2Lines.update((cur) => [
      ...cur,
      { uid, slot, trigger: null, condition: null, output: null, reminders: [] },
    ]);
    if (slot === 'ECHO_EFFECT') {
      void this.loadDefaultEchoTrigger().then((trig) => {
        if (!trig || this.destroyRef.destroyed) return;
        this.l2Lines.update((cur) =>
          cur.map((l) => (l.uid === uid && l.slot === 'ECHO_EFFECT' && !l.trigger ? { ...l, trigger: trig } : l)),
        );
      });
    }
  }

  protected setL2Fragment(uid: number, part: 'trigger' | 'condition' | 'output', val: PickedFragment | null): void {
    this.l2Lines.update((cur) => cur.map((l) => (l.uid === uid ? { ...l, [part]: val } : l)));
  }

  protected onL2FragmentChange(event: FragmentChangeEvent): void {
    this.setL2Fragment(event.uid, event.part, event.value);
  }

  protected onL2MoveLine(event: MoveLineEvent): void {
    this.l2Lines.update((cur) => moveArrayItem(cur, event.index, event.delta));
  }

  protected removeL2Line(uid: number): void {
    this.l2Lines.update((cur) => cur.filter((l) => l.uid !== uid));
  }

  protected onL2AddReminder(event: ReminderChangeEvent): void {
    const clean = event.reminderId.trim();
    if (!clean) return;
    this.l2Lines.update((cur) =>
      cur.map((l) =>
        l.uid === event.uid && !l.reminders.includes(clean) ? { ...l, reminders: [...l.reminders, clean] } : l,
      ),
    );
  }

  protected onL2RemoveReminder(event: ReminderChangeEvent): void {
    this.l2Lines.update((cur) =>
      cur.map((l) => (l.uid === event.uid ? { ...l, reminders: l.reminders.filter((r) => r !== event.reminderId) } : l)),
    );
  }

  protected onToggleSibling(event: { key: string; checked: boolean }): void {
    this.l2SiblingChecked.update((m) => ({ ...m, [event.key]: event.checked }));
  }

  protected onArtFileSelected(event: Event): void {
    const inputEl = event.target as HTMLInputElement;
    const file = inputEl.files?.[0] ?? null;
    if (!file) return;
    this.l3SelectedFile.set(file);
    this.revokeObjectUrl();
    this.loadedObjectUrl = URL.createObjectURL(file);
    this.l3PreviewArtUrl.set(this.loadedObjectUrl);
  }

  protected onReprintChange(ref: string): void {
    this.l3ReprintOf.set(ref);
    this.revokeObjectUrl();
    if (ref) {
      this.l3SelectedFile.set(null);
      const orig = this.prints().find((p) => p.reference === ref);
      if (orig?.artConfig) {
        this.l3ArtConfig.set({ ...DEFAULT_ART_CONFIG, ...orig.artConfig });
      }
      this.l3PreviewArtUrl.set(this.api.sourceArtProxyUrl(ref));
    } else if (this.activePrint()) {
      const p = this.activePrint()!;
      this.l3ArtConfig.set(p.artConfig ? { ...DEFAULT_ART_CONFIG, ...p.artConfig } : { ...DEFAULT_ART_CONFIG });
      this.l3PreviewArtUrl.set(
        p.hasCommunityImages || !isFanReference(p.reference) ? this.api.sourceArtProxyUrl(p.reference) : null,
      );
    }
  }

  protected setZoom(raw: string): void {
    const zoom = Math.min(300, Math.max(100, Math.round(Number(raw) || 100)));
    this.l3ArtConfig.update((c) => ({ ...c, zoom }));
  }

  protected toggleFlipX(): void {
    this.l3ArtConfig.update((c) => ({ ...c, flipX: !c.flipX }));
  }

  protected resetCrop(): void {
    this.l3ArtConfig.set({ ...DEFAULT_ART_CONFIG });
  }

  protected async saveLevel1(): Promise<void> {
    const fam = this.family();
    if (!fam || this.savingLevel() !== null || !this.canEdit()) return;
    this.actionError.set(null);
    this.actionWarning.set(null);

    if (!(this.l1Names()['en_US'] ?? '').trim()) {
      this.actionError.set($localize`:@@create.errEnName:Le nom anglais (en_US) est obligatoire.`);
      return;
    }

    const namePatch = diffLocaleMap(fam.name, this.l1Names());
    const flavorPatch = diffLocaleMap(fam.flavorText, this.l1Flavors());
    const l1ContentDirty = isLevel1ContentDirty(fam, this.l1Names(), this.l1Flavors(), this.l1Type(), this.l1SubTypes());
    const forceErrata = this.l1ErrataMode() === 'forceTrue';

    if (!l1ContentDirty && !forceErrata) {
      this.toast.show($localize`:@@forge.noChanges:Aucune modification à enregistrer.`);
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
      this.syncLevel1FromFamily(updatedFam ?? { ...fam, ...this.localLevel1Snapshot(fam) });

      const pr = this.activePrint();
      const renderResult: RenderAndUploadResult =
        pr && l1ContentDirty
          ? await this.visualExport.renderAndUploadPrint(pr.reference, {
              reprintOf: pr.reprintOf ?? '',
              reason,
              persistArtConfig: false,
              requireSourceArt: false,
              printHint: pr,
              commonDetail: this.commonCardDetail(),
              familyPrints: this.prints(),
              onCommonRefreshError: (ref, err) => {
                warnings.push(
                  $localize`:@@forge.commonBaselineFailed:Impossible de charger la commune de référence pour la comparaison (${ref}:ref:) : ${errorMessage(err)}:err:.`,
                );
              },
            })
          : 'skipped';

      await this.refreshPrintsAndDraftCount(fam.id);
      this.staleChanged.emit();
      this.notifyPostSaveResult(renderResult, l1ContentDirty ? otherImpactedCount : 0, warnings);
    } catch (err) {
      if (metaSaved) {
        this.actionWarning.set(
          $localize`:@@forge.savedRefreshFailed:Modifications enregistrées, mais l’actualisation ou la génération du visuel a échoué : ${errorMessage(err)}:err:.`,
        );
        await this.refreshPrintsAndDraftCount(fam.id, true);
        this.staleChanged.emit();
      } else {
        this.actionError.set(errorMessage(err));
      }
    } finally {
      this.savingLevel.set(null);
    }
  }

  protected async saveLevel2(): Promise<void> {
    const fam = this.family();
    const pr = this.activePrint();
    const seg = this.activeRaritySegment();
    if (!fam || !pr || !seg || this.savingLevel() !== null || !this.canEdit()) return;
    this.actionError.set(null);
    this.actionWarning.set(null);

    const lines = buildEffectLineInputs(this.l2Lines());
    for (const l of this.l2Lines()) {
      if (!l.trigger && !l.condition && !l.output) continue;
      if (l.slot === 'ECHO_EFFECT' && !isValidEchoLine(l)) {
        this.actionError.set(
          $localize`:@@forge.echoTriggerRequired:Une capacité de Soutien / Écho nécessite un déclencheur Écho ({D} ou {I}).`,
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
    const nextStats = this.currentL2Stats();
    const l2ContentDirty = isLevel2ContentDirty(pr, this.cardDetail(), nextStats, lines) || alsoApplyTo.length > 0;
    const forceErrata = this.l2ErrataMode() === 'forceTrue';
    if (!l2ContentDirty && !forceErrata) {
      this.toast.show($localize`:@@forge.noChanges:Aucune modification à enregistrer.`);
      return;
    }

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
        category: this.l2Category(),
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
            commonDetail: this.commonCardDetail(),
            familyPrints: this.prints(),
            refreshCommonBaseline: alsoApplyTo.length > 0,
            onCommonRefreshError: (ref, err) => {
              warnings.push(
                $localize`:@@forge.commonBaselineFailed:Impossible de charger la commune de référence pour la comparaison (${ref}:ref:) : ${errorMessage(err)}:err:.`,
              );
            },
          })
        : 'skipped';

      await Promise.all([this.refreshLevel2Only(pr.reference), this.refreshPrintsAndDraftCount(fam.id)]);
      this.staleChanged.emit();
      this.notifyPostSaveResult(renderResult, l2ContentDirty ? otherImpactedCount : 0, warnings);
    } catch (err) {
      if (metaSaved) {
        this.actionWarning.set(
          $localize`:@@forge.savedRefreshFailed:Modifications enregistrées, mais l’actualisation ou la génération du visuel a échoué : ${errorMessage(err)}:err:.`,
        );
        await this.refreshPrintsAndDraftCount(fam.id, true);
        this.staleChanged.emit();
      } else {
        this.actionError.set(errorMessage(err));
      }
    } finally {
      this.savingLevel.set(null);
    }
  }

  protected async saveLevel3(): Promise<void> {
    const fam = this.family();
    const pr = this.activePrint();
    if (!pr || this.savingLevel() !== null || !this.canEdit()) return;
    this.actionError.set(null);
    this.actionWarning.set(null);

    const reprint = this.l3ReprintOf().trim();
    const nextArtistId = this.l3ArtistId() ? Number(this.l3ArtistId()) : null;
    const nextCollector = this.l3CollectorNum().trim();
    const nextPublic = this.l3Public();
    const publicChanged = this.canPublish() && nextPublic !== !!pr.isPublic;
    const matchedDetail = this.cardDetail()?.print.reference === pr.reference ? this.cardDetail() : null;
    const prevErrated = !!(pr.isErrated ?? matchedDetail?.status?.errated);
    const erratedChanged = this.l3Errated() !== prevErrated;
    const artistChanged = nextArtistId !== null && nextArtistId !== (pr.artistId ?? null);
    const collectorChanged = nextCollector !== (pr.collectorNumberFormatted ?? '');
    const reprintChanged = reprint !== (pr.reprintOf ?? '');
    const ownerlessChanged = this.l3Ownerless() !== !!pr.isOwnerless;
    const l3MetaDirty =
      artistChanged ||
      collectorChanged ||
      reprintChanged ||
      publicChanged ||
      erratedChanged ||
      ownerlessChanged;
    const file = this.l3SelectedFile();
    const snapshotArtConfig: ArtConfig = { ...this.l3ArtConfig() };
    const l3ArtDirty = !!file || reprintChanged || isArtConfigDifferent(pr.artConfig, this.l3ArtConfig());

    if (!l3MetaDirty && !l3ArtDirty) {
      this.toast.show($localize`:@@forge.noChanges:Aucune modification à enregistrer.`);
      return;
    }

    const reason = this.l3Reason().trim() || null;
    this.savingLevel.set(3);
    let metaSaved = false;
    try {
      if (l3MetaDirty) {
        const flags: Record<string, boolean> = {};
        if (publicChanged) flags['isPublic'] = nextPublic;
        if (erratedChanged) flags['isErrated'] = this.l3Errated();
        if (ownerlessChanged) flags['isOwnerless'] = this.l3Ownerless();

        await this.api.patchPrint(pr.reference, {
          ...(artistChanged ? { artistId: nextArtistId } : {}),
          ...(collectorChanged ? { collectorNumberFormatted: nextCollector } : {}),
          ...(reprintChanged ? { reprintOf: reprint } : {}),
          ...(Object.keys(flags).length > 0 ? { flags } : {}),
          ...(erratedChanged ? {} : { category: 'form', errataMode: 'forceFalse' }),
          reason,
        });
        metaSaved = true;
        this.l3Reason.set('');
      }

      const warnings: string[] = [];
      let renderResult: RenderAndUploadResult = 'skipped';
      if (l3ArtDirty || artistChanged || collectorChanged) {
        renderResult = await this.visualExport.renderAndUploadPrint(pr.reference, {
          sourceFile: file,
          reprintOf: reprint,
          reason,
          artConfigSnapshot: l3ArtDirty ? snapshotArtConfig : undefined,
          persistArtConfig: l3ArtDirty,
          requireSourceArt: l3ArtDirty,
          printHint: pr,
          commonDetail: this.commonCardDetail(),
          familyPrints: this.prints(),
          onCommonRefreshError: (ref, err) => {
            warnings.push(
              $localize`:@@forge.commonBaselineFailed:Impossible de charger la commune de référence pour la comparaison (${ref}:ref:) : ${errorMessage(err)}:err:.`,
            );
          },
        });
      }

      this.l3SelectedFile.set(null);
      this.l3Reason.set('');
      await Promise.all([
        this.refreshLevel3Only(pr.reference),
        fam ? this.refreshPrintsAndDraftCount(fam.id) : Promise.resolve(),
      ]);
      this.staleChanged.emit();
      this.notifyPostSaveResult(renderResult, 0, warnings);
    } catch (err) {
      if (metaSaved) {
        this.actionWarning.set(
          $localize`:@@forge.savedRefreshFailed:Modifications enregistrées, mais l’actualisation ou la génération du visuel a échoué : ${errorMessage(err)}:err:.`,
        );
        if (fam) await this.refreshPrintsAndDraftCount(fam.id, true);
        this.staleChanged.emit();
      } else {
        this.actionError.set(errorMessage(err));
      }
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
      this.toast.show($localize`:@@forge.variantCreated:Variante créée : ${created.reference}:ref:.`);
      this.lastLoadedTargetKey = `${fam.id}|${created.reference}`;
      this.nav.syncPrintUrl(fam.id, created.reference);
      await this.loadFamily(fam.id, created.reference);
      this.staleChanged.emit();
    } catch (err) {
      this.actionError.set(this.errText(err));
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
      this.toast.show($localize`:@@forge.altArtCreated:Illustration alternative créée : ${created.reference}:ref:.`);
      this.lastLoadedTargetKey = `${source.cardFamilyId}|${created.reference}`;
      this.nav.syncPrintUrl(source.cardFamilyId, created.reference);
      await this.loadFamily(source.cardFamilyId, created.reference);
      this.staleChanged.emit();
    } catch (err) {
      this.actionError.set(this.errText(err));
    } finally {
      this.creatingVariant.set(false);
    }
  }

  private async confirmDiscardAndLoad(fid: number | null, pref: string | null, targetKey: string): Promise<void> {
    if (!(await this.askDiscardChanges())) return;
    this.lastLoadedTargetKey = targetKey;
    await this.loadTarget(fid, pref);
  }

  private askDiscardChanges(): Promise<boolean> {
    return this.confirm.ask({
      title: $localize`:@@common.unsavedTitle:Modifications non enregistrées`,
      message: $localize`:@@common.unsavedMsg:Des modifications non enregistrées seront perdues. Continuer quand même ?`,
      confirmLabel: $localize`:@@common.discard:Ignorer les modifications`,
      cancelLabel: $localize`:@@common.cancel:Annuler`,
      danger: true,
    });
  }

  private currentL2Stats(): LevelStats {
    return {
      mainCost: parseIntOrNull(this.l2MainCost()),
      recallCost: parseIntOrNull(this.l2RecallCost()),
      forestPower: this.isHero() || this.isSpell() ? null : parseIntOrNull(this.l2Forest()),
      mountainPower: this.isHero() || this.isSpell() ? null : parseIntOrNull(this.l2Mountain()),
      oceanPower: this.isHero() || this.isSpell() ? null : parseIntOrNull(this.l2Ocean()),
      reserve: this.isHero() ? parseIntOrNull(this.l2Reserve()) : null,
      permanent: this.isHero() ? parseIntOrNull(this.l2Permanent()) : null,
    };
  }

  private isLevel3MetaDirty(pr: CardPrint): boolean {
    const reprint = this.l3ReprintOf().trim();
    const nextArtistId = this.l3ArtistId() ? Number(this.l3ArtistId()) : null;
    const nextCollector = this.l3CollectorNum().trim();
    const publicChanged = this.canPublish() && this.l3Public() !== !!pr.isPublic;
    const matchedDetail = this.cardDetail()?.print.reference === pr.reference ? this.cardDetail() : null;
    const prevErrated = !!(pr.isErrated ?? matchedDetail?.status?.errated);
    return (
      (nextArtistId !== null && nextArtistId !== (pr.artistId ?? null)) ||
      nextCollector !== (pr.collectorNumberFormatted ?? '') ||
      reprint !== (pr.reprintOf ?? '') ||
      publicChanged ||
      this.l3Errated() !== prevErrated ||
      this.l3Ownerless() !== !!pr.isOwnerless
    );
  }

  private localLevel1Snapshot(fam: CardFamily): Partial<CardFamily> {
    const namePatch = diffLocaleMap(fam.name, this.l1Names());
    const flavorPatch = diffLocaleMap(fam.flavorText, this.l1Flavors());
    return {
      name: { ...fam.name, ...(namePatch ?? {}) },
      flavorText: { ...fam.flavorText, ...(flavorPatch ?? {}) },
      cardTypeReference: this.l1Type(),
      subTypes: [...this.l1SubTypes()],
    };
  }

  private syncLevel1FromFamily(fam: CardFamily): void {
    this.family.set(fam);
    this.l1Names.set({ ...(fam.name ?? {}) });
    this.l1Flavors.set({ ...(fam.flavorText ?? {}) });
    this.l1Type.set(fam.cardTypeReference);
    this.l1SubTypes.set([...(fam.subTypes ?? [])]);
    this.l1Category.set('correction');
    this.l1ErrataMode.set('auto');
    this.l1Reason.set('');
    this.cardDetail.update((cur) => (cur ? { ...cur, family: fam } : cur));
  }

  private async refreshLevel2Only(printRef: string): Promise<void> {
    const card = await this.api.getCard(printRef);
    if (this.activePrintRef() !== printRef || this.destroyRef.destroyed) return;
    this.cardDetail.update((cur) =>
      cur && cur.print.reference === printRef
        ? {
            ...cur,
            mainEffect: card.mainEffect,
            echoEffect: card.echoEffect,
            effects: card.effects,
            print: {
              ...cur.print,
              mainCost: card.print.mainCost,
              recallCost: card.print.recallCost,
              forestPower: card.print.forestPower,
              mountainPower: card.print.mountainPower,
              oceanPower: card.print.oceanPower,
              reserve: card.print.reserve,
              permanent: card.print.permanent,
              hasCommunityImages: card.print.hasCommunityImages,
              imageVersion: card.print.imageVersion,
              visualsStale: card.print.visualsStale,
            },
          }
        : card,
    );
    const targetPrint = this.prints().find((p) => p.reference === printRef);
    const canonicalCommon = pickCanonicalCommon(this.prints(), targetPrint);
    if (card.print.rarityReference === 'C' && (!canonicalCommon || canonicalCommon.reference === card.print.reference)) {
      this.commonCardDetail.set(card);
    }
    this.populateLevel2Form(card);
  }

  private async refreshLevel3Only(printRef: string): Promise<void> {
    const card = await this.api.getCard(printRef);
    if (this.activePrintRef() !== printRef || this.destroyRef.destroyed) return;
    this.cardDetail.update((cur) =>
      cur && cur.print.reference === printRef
        ? {
            ...cur,
            artist: card.artist,
            status: card.status,
            print: {
              ...cur.print,
              reprintOf: card.print.reprintOf,
              artistId: card.print.artistId,
              collectorNumberFormatted: card.print.collectorNumberFormatted,
              isPublic: card.print.isPublic,
              isOwnerless: card.print.isOwnerless,
              isErrated: card.print.isErrated,
              hasCommunityImages: card.print.hasCommunityImages,
              imageVersion: card.print.imageVersion,
              artConfig: card.print.artConfig,
              visualsStale: card.print.visualsStale,
            },
          }
        : card,
    );
    this.populateLevel3Form(card);
  }

  private async refreshPrintsAndDraftCount(familyId: number, ignoreError = false): Promise<void> {
    try {
      const [res, draftCount] = await Promise.all([
        this.api.getFamily(familyId),
        this.loadFamilyDraftCount(familyId),
      ]);
      if (this.family()?.id !== familyId || this.destroyRef.destroyed) return;
      this.prints.set(res.prints ?? []);
      this.familyDraftCount.set(draftCount);
    } catch (err) {
      if (!ignoreError) throw err;
    }
  }

  private notifyPostSaveResult(
    renderResult: RenderAndUploadResult,
    otherStaleCount: number,
    extraWarnings: readonly string[] = [],
  ): void {
    if (renderResult === 'source_error') {
      this.actionError.set(
        $localize`:@@forge.savedVisualsFailed:Modifications enregistrées, mais l’illustration source est introuvable : le visuel reste à régénérer.`,
      );
    } else {
      this.toast.show($localize`:@@forge.saved:Modifications enregistrées.`);
    }
    const allWarnings = [...extraWarnings];
    if (otherStaleCount > 0) {
      allWarnings.push(
        $localize`:@@forge.otherPrintsStale:${otherStaleCount}:count: autre(s) carte(s) concernée(s) conservent un visuel à régénérer.`,
      );
    }
    if (allWarnings.length > 0) {
      this.actionWarning.set(allWarnings.join(' '));
    }
  }

  private buildCommonBaseline(mode: ReminderMode) {
    const active = this.activePrint();
    if (!active || active.rarityReference !== 'R') return null;
    return this.visualExport.buildCommonBaseline(this.commonCardDetail(), mode);
  }

  private buildPreviewRenderInput(mode: ReminderMode): CardRenderInput {
    const pr = this.activePrint();
    const refs = this.store.referentials();
    const { mainEffect, echoEffect } = composeEffectTexts(
      this.l2Lines(),
      refs?.keywords,
      refs?.reminders,
      mode,
      refs?.fragmentReminders,
    );
    const artistId = this.l3ArtistId() ? Number(this.l3ArtistId()) : null;
    const setRef = pr?.setReference ?? '';
    return {
      reference: pr?.reference ?? '',
      cardTypeReference: this.l1Type(),
      factionReference: pr?.factionReference ?? 'AX',
      rarityReference: pr?.rarityReference ?? 'C',
      setReference: setRef,
      setMeta: this.store.setByRef(setRef),
      collectorNumberFormatted: this.l3CollectorNum().trim() || null,
      artistName: this.store.artistName(artistId),
      name: this.l1Names(),
      mainEffect,
      echoEffect,
      flavorText: this.l1Flavors(),
      subTypes: this.l1SubTypes(),
      mainCost: parseIntOrNull(this.l2MainCost()),
      recallCost: parseIntOrNull(this.l2RecallCost()),
      forestPower: this.isHero() || this.isSpell() ? null : parseIntOrNull(this.l2Forest()),
      mountainPower: this.isHero() || this.isSpell() ? null : parseIntOrNull(this.l2Mountain()),
      oceanPower: this.isHero() || this.isSpell() ? null : parseIntOrNull(this.l2Ocean()),
      reserve: this.isHero() ? parseIntOrNull(this.l2Reserve()) : null,
      permanent: this.isHero() ? parseIntOrNull(this.l2Permanent()) : null,
      artConfig: this.l3ArtConfig(),
      setLogoUrl: this.store.setLogoUrl(this.store.setByRef(setRef)),
      hasCommunityImages: pr?.hasCommunityImages,
      imageVersion: pr?.imageVersion,
      commonCard: this.buildCommonBaseline(mode),
    };
  }

  private printedImageUrlFor(p: CardPrint, lang: PreviewLang): string {
    const ctx = this.store.context();
    return cardImageUrl(p.reference, {
      locale: lang,
      cdnUrl: ctx?.cdnUrl || this.host.services.cdn || undefined,
      communityCdnUrl: ctx?.communityCdnUrl || ctx?.cdnUrl || undefined,
      hasCommunityImages: p.hasCommunityImages,
      imageVersion: p.imageVersion,
    });
  }

  private probePrintedImage(url: string): void {
    if (this.printedImgCache.has(url) || this.printedImgInFlight.has(url)) return;
    const probe = new Promise<boolean>((resolve) => {
      const img = new Image();
      const finish = (ok: boolean) => {
        img.onload = null;
        img.onerror = null;
        resolve(ok);
      };
      img.onload = () => finish(true);
      img.onerror = () => finish(false);
      img.src = url;
    }).then((ok) => {
      this.printedImgInFlight.delete(url);
      if (this.destroyRef.destroyed) return ok;
      if (this.printedImgCache.size >= MAX_PRINTED_IMG_CACHE) {
        const oldest = this.printedImgCache.keys().next().value;
        if (oldest !== undefined) this.printedImgCache.delete(oldest);
      }
      this.printedImgCache.set(url, ok);
      this.printedImgRev.update((v) => v + 1);
      return ok;
    });
    this.printedImgInFlight.set(url, probe);
  }

  private loadDefaultEchoTrigger(): Promise<PickedFragment | null> {
    if (!this.defaultEchoTriggerPromise) {
      this.defaultEchoTriggerPromise = (async () => {
        try {
          if (typeof this.api.searchEffectFragments !== 'function') return null;
          const res = await this.api.searchEffectFragments({
            type: 'Trigger',
            slot: 'ECHO_EFFECT',
            page: 1,
            pageSize: 1,
          });
          const item = res.items?.[0];
          if (!item) return null;
          return {
            id: item.idGd,
            type: item.type,
            slot: item.slot,
            keywordReference: item.keywordReference,
            text: item.text,
          };
        } catch {
          this.defaultEchoTriggerPromise = undefined;
          return null;
        }
      })();
    }
    return this.defaultEchoTriggerPromise;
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
          this.loadError.set(this.errText(err));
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
        this.loadFamilyDraftCount(id),
      ]);
      if (seq !== this.loadSeq) return;
      this.family.set(res.family);
      this.prints.set(res.prints ?? []);
      this.familyDraftCount.set(draftCount);

      this.syncLevel1FromFamily(res.family);

      const chosenRef =
        (targetPrintRef && res.prints.some((p) => p.reference === targetPrintRef) ? targetPrintRef : null) ??
        res.prints[0]?.reference ??
        null;
      this.commonCardDetail.set(null);
      this.activePrintRef.set(chosenRef);

      if (!chosenRef) {
        this.cardDetail.set(null);
        this.clearLevel2And3State();
        return;
      }

      const dSeq = ++this.detailSeq;
      const chosenPrint = (res.prints ?? []).find((p) => p.reference === chosenRef);
      const commonPrint = pickCanonicalCommon(res.prints ?? [], chosenPrint);
      const commonPromise =
        commonPrint && commonPrint.reference !== chosenRef
          ? this.api.getCard(commonPrint.reference).catch((err) => {
              this.actionWarning.set(
                $localize`:@@forge.commonBaselineFailed:Impossible de charger la commune de référence pour la comparaison (${commonPrint.reference}:ref:) : ${this.errText(err)}:err:.`,
              );
              return null;
            })
          : Promise.resolve(null);
      const [, commonRes] = await Promise.all([this.loadPrintDetail(chosenRef, dSeq), commonPromise]);
      if (seq !== this.loadSeq || dSeq !== this.detailSeq) return;
      if (commonRes) {
        this.commonCardDetail.set(commonRes);
      } else if (commonPrint && commonPrint.reference === chosenRef) {
        this.commonCardDetail.set(this.cardDetail());
      }
    } catch (err) {
      if (seq === this.loadSeq) {
        this.loadError.set(this.errText(err));
      }
    } finally {
      if (seq === this.loadSeq) this.loading.set(false);
    }
  }

  private async loadFamilyDraftCount(familyId: number): Promise<number> {
    if (typeof this.api.getHistory !== 'function') return 0;
    try {
      const res = await this.api.getHistory({
        domain: 'cards',
        familyId,
        status: 'draft',
        revertState: 'active',
        page: 1,
        pageSize: 1,
      });
      return Math.max(res.total ?? 0, res.items?.length ?? 0);
    } catch {
      return 0;
    }
  }

  private async loadPrintDetail(ref: string, seq = ++this.detailSeq): Promise<void> {
    const card = await this.api.getCard(ref);
    if (seq !== this.detailSeq) return;
    this.cardDetail.set(card);
    const targetPrint = this.prints().find((p) => p.reference === ref);
    const canonicalCommon = pickCanonicalCommon(this.prints(), targetPrint);
    if (card.print.rarityReference === 'C' && (!canonicalCommon || canonicalCommon.reference === card.print.reference)) {
      this.commonCardDetail.set(card);
    }
    this.populateLevel2Form(card);
    this.populateLevel3Form(card);
  }

  private populateLevel2Form(card: CardDetailResponse): void {
    const p = card.print;
    this.l2Category.set('correction');
    this.l2ErrataMode.set('auto');
    this.l2Reason.set('');
    this.l2MainCost.set(p.mainCost != null ? String(p.mainCost) : '');
    this.l2RecallCost.set(p.recallCost != null ? String(p.recallCost) : '');
    this.l2Forest.set(p.forestPower != null ? String(p.forestPower) : '');
    this.l2Mountain.set(p.mountainPower != null ? String(p.mountainPower) : '');
    this.l2Ocean.set(p.oceanPower != null ? String(p.oceanPower) : '');
    this.l2Reserve.set(p.reserve != null ? String(p.reserve) : '');
    this.l2Permanent.set(p.permanent != null ? String(p.permanent) : '');
    this.l2SiblingChecked.set({});
    this.l2Lines.set(
      (card.effects ?? []).map((e) => ({
        uid: this.nextLineUid++,
        slot: e.slot === 'ECHO_EFFECT' ? 'ECHO_EFFECT' : 'MAIN_EFFECT',
        trigger: e.trigger ? { ...e.trigger, slot: e.slot } : null,
        condition: e.condition ? { ...e.condition } : null,
        output: e.output ? { ...e.output } : null,
        reminders: [...(e.reminders ?? [])],
      })),
    );
  }

  private populateLevel3Form(card: CardDetailResponse): void {
    const p = card.print;
    this.l3Reason.set('');
    this.l3ReprintOf.set(p.reprintOf ?? '');
    this.l3ArtistId.set(p.artistId ? String(p.artistId) : '');
    this.l3CollectorNum.set(p.collectorNumberFormatted ?? '');
    this.l3Public.set(!!p.isPublic);
    this.l3Ownerless.set(!!p.isOwnerless);
    this.l3Errated.set(!!(p.isErrated ?? card.status?.errated));
    this.l3ArtConfig.set(p.artConfig ? { ...DEFAULT_ART_CONFIG, ...p.artConfig } : { ...DEFAULT_ART_CONFIG });
    this.l3SelectedFile.set(null);
    this.revokeObjectUrl();
    const shouldProbeArt = !!p.reprintOf || !!p.hasCommunityImages || !isFanReference(p.reference);
    this.l3PreviewArtUrl.set(shouldProbeArt ? this.api.sourceArtProxyUrl(p.reprintOf || p.reference) : null);
  }

  private clearLevel2And3State(): void {
    this.l2Category.set('correction');
    this.l2ErrataMode.set('auto');
    this.l2Reason.set('');
    this.l2MainCost.set('');
    this.l2RecallCost.set('');
    this.l2Forest.set('');
    this.l2Mountain.set('');
    this.l2Ocean.set('');
    this.l2Reserve.set('');
    this.l2Permanent.set('');
    this.l2SiblingChecked.set({});
    this.l2Lines.set([]);
    this.l3Reason.set('');
    this.l3ReprintOf.set('');
    this.l3ArtistId.set('');
    this.l3CollectorNum.set('');
    this.l3Public.set(false);
    this.l3Ownerless.set(false);
    this.l3Errated.set(false);
    this.l3ArtConfig.set({ ...DEFAULT_ART_CONFIG });
    this.l3SelectedFile.set(null);
    this.revokeObjectUrl();
    this.l3PreviewArtUrl.set(null);
  }

  private errText(err: unknown): string {
    return errorMessage(err);
  }

  private revokeObjectUrl(): void {
    if (this.loadedObjectUrl) {
      URL.revokeObjectURL(this.loadedObjectUrl);
      this.loadedObjectUrl = null;
    }
  }
}

export { CARD_LOCALES };
