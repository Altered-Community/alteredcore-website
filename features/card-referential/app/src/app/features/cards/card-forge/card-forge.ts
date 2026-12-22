import { UpperCasePipe } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, input, output, signal } from '@angular/core';
import { AdminNavService } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import {
  CardRendererService,
  DEFAULT_ART_CONFIG,
  pickCanonicalCommon,
  type CardRenderInput,
} from '../../../core/card-renderer.service';
import {
  CARD_LOCALES,
  composeEffectTexts,
  familyNumberOf,
  isValidEchoLine,
  localizedValue,
  raritySegmentOf,
  type ArtConfig,
  type CardDetailResponse,
  type CardFamily,
  type CardLocale,
  type CardPrint,
  type ChangeCategory,
  type EffectLineInput,
  type ErrataMode,
  type HistoryActionGroupDto,
  type PreviewLang,
  type ReminderMode,
} from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { AcIcon } from '../../../ui/icon/icon';
import { ToastService } from '../../../ui/toast/toast.service';
import { CardPreview } from '../card-preview/card-preview';
import { FragmentPicker, type PickedFragment } from '../fragment-picker/fragment-picker';
import { ErrataControls } from '../../history/errata-controls/errata-controls';

interface VariantGroup {
  key: string;
  faction: string;
  raritySegment: string;
  label: string;
  prints: CardPrint[];
}

interface EditableEffectLine {
  uid: number;
  slot: 'MAIN_EFFECT' | 'ECHO_EFFECT';
  trigger: PickedFragment | null;
  condition: PickedFragment | null;
  output: PickedFragment | null;
  reminders: string[];
}

interface FamilyDraftState {
  actionCount: number;
  familyCreatePending: boolean;
  familyDraftPending: boolean;
  printDraftRefs: ReadonlySet<string>;
  pendingPublishRefs: ReadonlySet<string>;
}

const EMPTY_FAMILY_DRAFTS: FamilyDraftState = {
  actionCount: 0,
  familyCreatePending: false,
  familyDraftPending: false,
  printDraftRefs: new Set<string>(),
  pendingPublishRefs: new Set<string>(),
};

function computeFamilyDraftState(
  familyId: number,
  items: readonly HistoryActionGroupDto[],
  total: number,
): FamilyDraftState {
  const familyKey = String(familyId);
  const allChanges = items.flatMap((g) => g.changes ?? []).sort((a, b) => a.id - b.id);
  let familyCreatePending = false;
  let familyDraftPending = false;
  const printDraftRefs = new Set<string>();
  const pendingPublishRefs = new Set<string>();
  const earliestIsPublicBefore = new Map<string, string | null>();

  for (const c of allChanges) {
    if (c.isReverted || c.releaseId != null) continue;
    if (c.entityType === 'cardFamily' && c.entityKey === familyKey) {
      familyDraftPending = true;
      if (c.operation === 'create') familyCreatePending = true;
      continue;
    }
    if (c.entityType === 'print' || c.entityType === 'printEffects') {
      printDraftRefs.add(c.entityKey);
      if (c.entityType === 'print' && c.operation === 'create') {
        pendingPublishRefs.add(c.entityKey);
      } else if (
        c.entityType === 'print' &&
        c.operation === 'update' &&
        c.revertedChangeId == null &&
        !earliestIsPublicBefore.has(c.entityKey)
      ) {
        const pubDiff = (c.diffs ?? []).find((d) => d.field === 'isPublic');
        if (pubDiff) {
          earliestIsPublicBefore.set(c.entityKey, pubDiff.before ?? null);
        }
      }
    }
  }

  for (const [ref, before] of earliestIsPublicBefore) {
    if (before !== null && before.trim().toLowerCase() === 'false') {
      pendingPublishRefs.add(ref);
    }
  }

  return {
    actionCount: Math.max(total, items.length),
    familyCreatePending,
    familyDraftPending,
    printDraftRefs,
    pendingPublishRefs,
  };
}

@Component({
  selector: 'ac-card-forge',
  imports: [AcIcon, CardPreview, ErrataControls, FragmentPicker, UpperCasePipe],
  templateUrl: './card-forge.html',
  styleUrl: './card-forge.scss',
})
export class CardForge {
  private readonly api = inject(CardApiService);
  private readonly renderer = inject(CardRendererService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  private readonly toast = inject(ToastService);

  readonly familyId = input<number | null>(null);
  readonly initialPrintRef = input<string | null>(null);
  readonly releaseBadgeCount = input<number>(0);
  readonly releasesButtonTitle = input<string>('');

  readonly backToList = output<void>();
  readonly staleChanged = output<void>();

  protected readonly locales = CARD_LOCALES;
  protected readonly loading = signal(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly family = signal<CardFamily | null>(null);
  protected readonly prints = signal<CardPrint[]>([]);
  protected readonly activePrintRef = signal<string | null>(null);
  protected readonly cardDetail = signal<CardDetailResponse | null>(null);
  protected readonly familyDrafts = signal<FamilyDraftState>(EMPTY_FAMILY_DRAFTS);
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
  protected readonly previewReminderMode = signal<ReminderMode>('printed');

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
  protected readonly r2Faction = signal('');
  protected readonly showAltArtForm = signal(false);
  protected readonly altSetRef = signal('');
  protected readonly altProductRef = signal('A');
  protected readonly altArtistId = signal('');
  protected readonly creatingVariant = signal(false);

  private loadedObjectUrl: string | null = null;
  private loadSeq = 0;
  private detailSeq = 0;

  protected readonly canEdit = computed(() => !!this.store.context()?.sections.cards.canEdit);
  protected readonly canPublish = computed(() => !!this.store.context()?.sections.cards.canPublish);
  protected readonly isActivePrintUnrenderedFan = computed(() => {
    const p = this.activePrint();
    return (
      !!p &&
      p.reference.toUpperCase().startsWith('FAN_') &&
      !p.hasCommunityImages &&
      !this.l3ReprintOf().trim() &&
      !this.l3SelectedFile()
    );
  });
  protected readonly hasEchoLine = computed(() => this.l2Lines().some((l) => l.slot === 'ECHO_EFFECT'));
  protected readonly echoLimitTitle = $localize`:@@effects.echoLimitHint:Une carte ne peut avoir qu’un seul effet de soutien.`;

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

  protected readonly hasR1 = computed(() => this.prints().some((p) => raritySegmentOf(p.reference) === 'R1'));
  protected readonly hasR2 = computed(() => this.prints().some((p) => raritySegmentOf(p.reference) === 'R2'));
  protected readonly hasE = computed(() => this.prints().some((p) => raritySegmentOf(p.reference) === 'E'));

  protected readonly outOfFactionChoices = computed(() => {
    const baseFaction = this.prints()[0]?.factionReference ?? '';
    return (this.store.referentials()?.factions ?? []).filter((f) => f.reference !== baseFaction);
  });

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

  /** Canonical Common (`C`) sibling rendered baseline used to highlight Rare (`R`) divergences in gold. */
  private buildCommonBaselineFromDetail(common: CardDetailResponse | null, mode: ReminderMode) {
    if (!common || common.print.rarityReference !== 'C') return null;
    const refs = this.store.referentials();
    const hasStructuredLines = (common.effects?.length ?? 0) > 0;
    const composed = hasStructuredLines
      ? composeEffectTexts(common.effects, refs?.keywords, refs?.reminders, mode, refs?.fragmentReminders)
      : null;
    return this.renderer.toCardRenderData(
      CardRendererService.toRenderInput(common.family, common.print, {
        artistName: common.artist?.nickName ?? '',
        mainEffect: composed ? composed.mainEffect : mode === 'printed' ? (common.mainEffect ?? {}) : {},
        echoEffect: composed ? composed.echoEffect : mode === 'printed' ? (common.echoEffect ?? {}) : {},
        setLogoUrl: null,
      }),
    );
  }

  private buildCommonBaseline(mode: ReminderMode) {
    const active = this.activePrint();
    if (!active || active.rarityReference !== 'R') return null;
    return this.buildCommonBaselineFromDetail(this.commonCardDetail(), mode);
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
      mainCost: this.parseNum(this.l2MainCost()),
      recallCost: this.parseNum(this.l2RecallCost()),
      forestPower: this.isHero() || this.isSpell() ? null : this.parseNum(this.l2Forest()),
      mountainPower: this.isHero() || this.isSpell() ? null : this.parseNum(this.l2Mountain()),
      oceanPower: this.isHero() || this.isSpell() ? null : this.parseNum(this.l2Ocean()),
      reserve: this.isHero() ? this.parseNum(this.l2Reserve()) : null,
      permanent: this.isHero() ? this.parseNum(this.l2Permanent()) : null,
      artConfig: this.l3ArtConfig(),
      setLogoUrl: this.store.setLogoUrl(this.store.setByRef(setRef)),
      hasCommunityImages: pr?.hasCommunityImages,
      imageVersion: pr?.imageVersion,
      commonCard: this.buildCommonBaseline(mode),
    };
  }

  protected readonly previewInput = computed<CardRenderInput>(() => this.buildPreviewRenderInput(this.previewReminderMode()));

  protected readonly familyDraftCount = computed(() => this.familyDrafts().actionCount);

  protected readonly historyButtonTitle = computed(() => {
    const count = this.familyDraftCount();
    if (count > 0) {
      return $localize`:@@forge.historyDraftTitle:${count}:count: brouillon(s) en attente de release sur cette famille.`;
    }
    return '';
  });

  protected hasPrintPendingDraft(p: CardPrint): boolean {
    const d = this.familyDrafts();
    return d.familyDraftPending || d.printDraftRefs.has(p.reference);
  }

  protected isPrintPendingPublish(p: CardPrint): boolean {
    if (!p.isPublic) return false;
    const d = this.familyDrafts();
    return d.familyCreatePending || d.pendingPublishRefs.has(p.reference);
  }

  protected printChipTag(p: CardPrint): { label: string; title: string } | null {
    if (!p.isPublic) {
      return {
        label: $localize`:@@forge.draftTag:Brouillon`,
        title: $localize`:@@forge.draftTagTitle:Non publiée : cette carte n’apparaît pas dans la recherche publique.`,
      };
    }
    if (this.isPrintPendingPublish(p)) {
      return {
        label: $localize`:@@forge.pendingDraftTag:Draft`,
        title: $localize`:@@forge.pendingPublishTitle:Publication en attente de release (toujours en draft).`,
      };
    }
    if (this.hasPrintPendingDraft(p)) {
      return {
        label: $localize`:@@forge.pendingDraftTag:Draft`,
        title: $localize`:@@forge.pendingEditTitle:Modification(s) en attente de release.`,
      };
    }
    return null;
  }

  protected readonly previewStatusLabel = computed(() => {
    const p = this.activePrint();
    if (!p) return '';
    if (p.visualsStale) return $localize`:@@forge.statusStale:Visuel à régénérer`;
    if (!p.isPublic) return $localize`:@@forge.statusDraft:Brouillon`;
    if (this.isPrintPendingPublish(p)) return $localize`:@@forge.statusPendingPublish:Draft · À publier`;
    if (this.hasPrintPendingDraft(p)) return $localize`:@@forge.statusPublicDraft:Publiée · Draft`;
    return $localize`:@@forge.statusPublic:Publiée`;
  });

  protected readonly previewStatusTone = computed<'green' | 'orange' | 'neutral'>(() => {
    const p = this.activePrint();
    if (!p) return 'neutral';
    if (p.visualsStale) return 'orange';
    if (!p.isPublic) return 'neutral';
    if (this.isPrintPendingPublish(p) || this.hasPrintPendingDraft(p)) return 'orange';
    return 'green';
  });

  constructor() {
    this.destroyRef.onDestroy(() => this.revokeObjectUrl());
    effect(() => {
      const fid = this.familyId();
      const pref = this.initialPrintRef();
      void this.loadTarget(fid, pref);
    });
  }

  protected familyDisplayName(): string {
    return localizedValue(this.l1Names(), this.store.uiLang()) || `#${this.family()?.id ?? ''}`;
  }

  protected refLabel(entry: { reference: string; name?: Record<string, string> }): string {
    return localizedValue(entry.name, this.store.uiLang()) || entry.reference;
  }

  protected async selectPrint(ref: string): Promise<void> {
    if (this.savingLevel() !== null) return;
    const prevRef = this.activePrintRef();
    const seq = ++this.detailSeq;
    this.activePrintRef.set(ref);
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
        needCommonRefresh ? this.api.getCard(canonicalCommon.reference).catch(() => null) : Promise.resolve(null),
      ]);
      if (seq !== this.detailSeq) return;
      if (commonRes) {
        this.commonCardDetail.set(commonRes);
      }
    } catch (err) {
      if (seq !== this.detailSeq) return;
      this.activePrintRef.set(prevRef);
      if (fam && prevRef) this.nav.syncPrintUrl(fam.id, prevRef);
      this.toast.show(err instanceof Error ? err.message : String(err), 'danger');
    }
  }

  protected printShortLabel(p: CardPrint): string {
    return `${p.setReference} · ${p.productReference} · ${p.factionReference} · ${p.reference.split('_')[5] ?? p.rarityReference}`;
  }

  protected adminPrintUrl(p: CardPrint): string {
    return this.nav.phpSectionUrl('cardref-cards', { family: p.cardFamilyId, print: p.reference });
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
          return null;
        }
      })();
    }
    return this.defaultEchoTriggerPromise;
  }

  protected addL2Line(slot: 'MAIN_EFFECT' | 'ECHO_EFFECT'): void {
    if (slot === 'ECHO_EFFECT' && this.hasEchoLine()) return;
    const uid = this.nextLineUid++;
    this.l2Lines.update((cur) => [
      ...cur,
      { uid, slot, trigger: null, condition: null, output: null, reminders: [] },
    ]);
    if (slot === 'ECHO_EFFECT') {
      void this.loadDefaultEchoTrigger().then((trig) => {
        if (!trig) return;
        this.l2Lines.update((cur) =>
          cur.map((l) => (l.uid === uid && l.slot === 'ECHO_EFFECT' && !l.trigger ? { ...l, trigger: trig } : l)),
        );
      });
    }
  }

  protected setL2Fragment(uid: number, part: 'trigger' | 'condition' | 'output', val: PickedFragment | null): void {
    this.l2Lines.update((cur) => cur.map((l) => (l.uid === uid ? { ...l, [part]: val } : l)));
  }

  protected addL2Reminder(uid: number, reminderId: string): void {
    const clean = reminderId.trim();
    if (!clean) return;
    this.l2Lines.update((cur) =>
      cur.map((l) => (l.uid === uid && !l.reminders.includes(clean) ? { ...l, reminders: [...l.reminders, clean] } : l)),
    );
  }

  protected removeL2Reminder(uid: number, reminderId: string): void {
    this.l2Lines.update((cur) =>
      cur.map((l) => (l.uid === uid ? { ...l, reminders: l.reminders.filter((r) => r !== reminderId) } : l)),
    );
  }

  protected reminderLabel(id: string): string {
    const rem = this.store.referentials()?.reminders?.find((r) => r.id === id);
    if (!rem) return id;
    const text = localizedValue(rem.text, this.store.uiLang());
    return text ? `${id} · ${text}` : id;
  }

  protected moveL2Line(idx: number, delta: -1 | 1): void {
    this.l2Lines.update((cur) => {
      const next = [...cur];
      const target = idx + delta;
      if (target < 0 || target >= next.length) return cur;
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  }

  protected removeL2Line(uid: number): void {
    this.l2Lines.update((cur) => cur.filter((l) => l.uid !== uid));
  }

  protected toggleSibling(key: string, checked: boolean): void {
    this.l2SiblingChecked.update((m) => ({ ...m, [key]: checked }));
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
    if (ref) {
      this.l3SelectedFile.set(null);
      const orig = this.prints().find((p) => p.reference === ref);
      if (orig?.artConfig) {
        this.l3ArtConfig.set({ ...orig.artConfig });
      }
      this.l3PreviewArtUrl.set(this.api.sourceArtProxyUrl(ref));
    } else if (this.activePrint()) {
      const p = this.activePrint()!;
      this.l3PreviewArtUrl.set(
        p.hasCommunityImages || !p.reference.toUpperCase().startsWith('FAN_')
          ? this.api.sourceArtProxyUrl(p.reference)
          : null,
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
    if (!(this.l1Names()['en_US'] ?? '').trim()) {
      this.toast.show($localize`:@@create.errEnName:Le nom anglais (en_US) est obligatoire.`, 'danger');
      return;
    }

    const namePatch: Record<string, string> = {};
    const flavorPatch: Record<string, string> = {};
    for (const loc of CARD_LOCALES) {
      const n = (this.l1Names()[loc] ?? '').trim();
      if (n !== (fam.name?.[loc] ?? '')) namePatch[loc] = n;
      const f = (this.l1Flavors()[loc] ?? '').trim();
      if (f !== (fam.flavorText?.[loc] ?? '')) flavorPatch[loc] = f;
    }
    const prevSubs = [...(fam.subTypes ?? [])].sort().join('|');
    const nextSubs = [...this.l1SubTypes()].sort().join('|');
    const l1ContentDirty =
      Object.keys(namePatch).length > 0 ||
      Object.keys(flavorPatch).length > 0 ||
      this.l1Type() !== fam.cardTypeReference ||
      prevSubs !== nextSubs;
    const forceErrata = this.l1ErrataMode() === 'forceTrue';

    if (!l1ContentDirty && !forceErrata) {
      this.toast.show($localize`:@@forge.noChanges:Aucune modification à enregistrer.`);
      return;
    }

    const reason = this.l1Reason().trim() || null;
    this.savingLevel.set(1);
    let metaSaved = false;
    try {
      await this.api.patchFamily(fam.id, {
        ...(Object.keys(namePatch).length ? { name: namePatch } : {}),
        ...(Object.keys(flavorPatch).length ? { flavorText: flavorPatch } : {}),
        cardTypeReference: this.l1Type(),
        subTypes: this.l1SubTypes(),
        category: this.l1Category(),
        errataMode: this.l1ErrataMode(),
        reason,
      });
      metaSaved = true;

      const pr = this.activePrint();
      const renderResult =
        pr && l1ContentDirty
          ? await this.renderAndUploadActivePrint(pr, null, pr.reprintOf ?? '', reason, {
              persistArtConfig: false,
              requireSourceArt: false,
            })
          : 'skipped';

      this.l1Reason.set('');
      this.l1Category.set('correction');
      this.l1ErrataMode.set('auto');
      if (renderResult === 'source_error') {
        this.toast.show(
          $localize`:@@forge.savedVisualsFailed:Modifications enregistrées, mais l’illustration source est introuvable : le visuel reste à régénérer.`,
          'danger',
        );
      } else {
        this.toast.show($localize`:@@forge.saved:Modifications enregistrées.`);
      }
      await this.reloadCurrent();
      this.staleChanged.emit();
    } catch (err) {
      if (metaSaved) {
        await this.reloadCurrent();
        this.staleChanged.emit();
      }
      this.toast.show(err instanceof Error ? err.message : String(err), 'danger');
    } finally {
      this.savingLevel.set(null);
    }
  }

  protected async saveLevel2(): Promise<void> {
    const fam = this.family();
    const pr = this.activePrint();
    const seg = this.activeRaritySegment();
    if (!fam || !pr || !seg || this.savingLevel() !== null || !this.canEdit()) return;

    const lines: EffectLineInput[] = [];
    for (const l of this.l2Lines()) {
      if (!l.trigger && !l.condition && !l.output) continue;
      if (l.slot === 'ECHO_EFFECT' && !isValidEchoLine(l)) {
        this.toast.show(
          $localize`:@@forge.echoTriggerRequired:Une capacité de Soutien / Écho nécessite un déclencheur Écho ({D} ou {I}).`,
          'danger',
        );
        return;
      }
      lines.push({
        triggerId: l.trigger?.id ?? null,
        conditionId: l.condition?.id ?? null,
        effectId: l.output?.id ?? null,
        reminders: l.reminders.length > 0 ? [...l.reminders] : null,
        slot: l.slot,
      });
    }
    const alsoApplyTo: string[] = [];
    const checked = this.l2SiblingChecked();
    for (const g of this.siblingVariantGroups()) {
      if (checked[g.key]) {
        for (const sp of g.prints) alsoApplyTo.push(sp.reference);
      }
    }
    const nextStats = {
      mainCost: this.parseNum(this.l2MainCost()),
      recallCost: this.parseNum(this.l2RecallCost()),
      forestPower: this.isHero() || this.isSpell() ? null : this.parseNum(this.l2Forest()),
      mountainPower: this.isHero() || this.isSpell() ? null : this.parseNum(this.l2Mountain()),
      oceanPower: this.isHero() || this.isSpell() ? null : this.parseNum(this.l2Ocean()),
      reserve: this.isHero() ? this.parseNum(this.l2Reserve()) : null,
      permanent: this.isHero() ? this.parseNum(this.l2Permanent()) : null,
    };

    const l2ContentDirty = this.isLevel2Dirty(pr, this.cardDetail(), nextStats, lines) || alsoApplyTo.length > 0;
    const forceErrata = this.l2ErrataMode() === 'forceTrue';
    if (!l2ContentDirty && !forceErrata) {
      this.toast.show($localize`:@@forge.noChanges:Aucune modification à enregistrer.`);
      return;
    }

    const reason = this.l2Reason().trim() || null;
    this.savingLevel.set(2);
    let metaSaved = false;
    try {
      await this.api.updateVariant(fam.id, seg, {
        stats: nextStats,
        lines,
        ...(alsoApplyTo.length ? { alsoApplyTo } : {}),
        category: this.l2Category(),
        errataMode: this.l2ErrataMode(),
        reason,
      });
      metaSaved = true;

      const renderResult = l2ContentDirty
        ? await this.renderAndUploadActivePrint(pr, null, pr.reprintOf ?? '', reason, {
            persistArtConfig: false,
            requireSourceArt: false,
            refreshCommonBaseline: alsoApplyTo.length > 0,
          })
        : 'skipped';

      this.l2Reason.set('');
      this.l2Category.set('correction');
      this.l2ErrataMode.set('auto');
      if (renderResult === 'source_error') {
        this.toast.show(
          $localize`:@@forge.savedVisualsFailed:Modifications enregistrées, mais l’illustration source est introuvable : le visuel reste à régénérer.`,
          'danger',
        );
      } else {
        this.toast.show($localize`:@@forge.saved:Modifications enregistrées.`);
      }
      await this.reloadCurrent();
      this.staleChanged.emit();
    } catch (err) {
      if (metaSaved) {
        await this.reloadCurrent();
        this.staleChanged.emit();
      }
      this.toast.show(err instanceof Error ? err.message : String(err), 'danger');
    } finally {
      this.savingLevel.set(null);
    }
  }

  protected async saveLevel3(): Promise<void> {
    const pr = this.activePrint();
    if (!pr || this.savingLevel() !== null || !this.canEdit()) return;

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
    const l3ArtDirty = !!file || reprintChanged || this.artConfigDirty(pr);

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
      }

      // Only re-render community images when artwork, crop, reprint, artist credit, or collector number changed.
      let renderResult: 'uploaded' | 'skipped' | 'source_error' = 'skipped';
      if (l3ArtDirty || artistChanged || collectorChanged) {
        renderResult = await this.renderAndUploadActivePrint(pr, file, reprint, reason, {
          artConfigSnapshot: l3ArtDirty ? snapshotArtConfig : undefined,
          persistArtConfig: l3ArtDirty,
          requireSourceArt: l3ArtDirty,
        });
      }

      this.l3SelectedFile.set(null);
      this.l3Reason.set('');
      if (renderResult === 'source_error') {
        this.toast.show(
          $localize`:@@forge.savedVisualsFailed:Modifications enregistrées, mais l’illustration source est introuvable : le visuel reste à régénérer.`,
          'danger',
        );
      } else {
        this.toast.show($localize`:@@forge.saved:Modifications enregistrées.`);
      }
      await this.reloadCurrent();
      this.staleChanged.emit();
    } catch (err) {
      if (metaSaved) {
        await this.reloadCurrent();
        this.staleChanged.emit();
      }
      this.toast.show(err instanceof Error ? err.message : String(err), 'danger');
    } finally {
      this.savingLevel.set(null);
    }
  }

  private async renderAndUploadActivePrint(
    pr: CardPrint,
    file: File | null,
    reprint: string,
    reason: string | null,
    opts: {
      artConfigSnapshot?: ArtConfig;
      persistArtConfig: boolean;
      requireSourceArt: boolean;
      refreshCommonBaseline?: boolean;
    },
  ): Promise<'uploaded' | 'skipped' | 'source_error'> {
    if (!this.renderer.hasUniversalRenderer()) {
      if (opts.requireSourceArt) {
        throw new Error(
          $localize`:@@forge.rendererUnavailable:Le moteur de rendu est indisponible : les visuels n’ont pas pu être générés.`,
        );
      }
      return 'skipped';
    }

    let adobeRgbOpt: { adobeRgbSource?: boolean } | undefined;
    let artSource: Blob | null = file;
    if (!artSource) {
      if (!reprint && !pr.hasCommunityImages && pr.reference.toUpperCase().startsWith('FAN_')) {
        if (opts.requireSourceArt) {
          throw new Error(
            $localize`:@@forge.sourceArtMissing:Aucune illustration source disponible : importez une image ou choisissez une réédition.`,
          );
        }
        return 'skipped';
      }
      const artRes = await fetch(this.api.sourceArtProxyUrl(reprint || pr.reference), {
        credentials: 'same-origin',
      });
      if (!artRes.ok) {
        if (opts.requireSourceArt) {
          throw new Error(
            $localize`:@@forge.sourceArtFetchFailed:Impossible de récupérer l’illustration source (HTTP ${artRes.status}:status:) : les visuels n’ont pas été mis à jour.`,
          );
        }
        return 'source_error';
      }
      const colorSpace = artRes.headers.get('X-Source-Color-Space')?.trim().toLowerCase();
      if (colorSpace === 'adobe-rgb' || colorSpace === 'srgb') {
        adobeRgbOpt = { adobeRgbSource: colorSpace === 'adobe-rgb' };
      }
      artSource = await artRes.blob();
    }

    // Reload authoritative saved card state from CardApi so unsaved edits in other levels never bleed onto CDN images.
    const freshCard = await this.api.getCard(pr.reference);
    const refs = this.store.referentials();
    const hasStructuredLines = (freshCard.effects?.length ?? 0) > 0;
    const composed = hasStructuredLines
      ? composeEffectTexts(freshCard.effects, refs?.keywords, refs?.reminders, 'printed', refs?.fragmentReminders)
      : null;

    let commonDetail = this.commonCardDetail();
    if (freshCard.print.rarityReference === 'R') {
      const canonicalCommon = pickCanonicalCommon(this.prints(), freshCard.print);
      if (canonicalCommon && (opts.refreshCommonBaseline || commonDetail?.print.reference !== canonicalCommon.reference)) {
        commonDetail = await this.api.getCard(canonicalCommon.reference).catch(() => commonDetail);
      }
    }

    const setRef = freshCard.print.setReference;
    const setMeta = this.store.setByRef(setRef);
    const exportArtConfig = opts.artConfigSnapshot
      ? { ...opts.artConfigSnapshot }
      : freshCard.print.artConfig
        ? { ...DEFAULT_ART_CONFIG, ...freshCard.print.artConfig }
        : { ...DEFAULT_ART_CONFIG };

    const renderInput = CardRendererService.toRenderInput(freshCard.family, freshCard.print, {
      artistName: freshCard.artist?.nickName ?? this.store.artistName(freshCard.print.artistId),
      mainEffect: composed ? composed.mainEffect : (freshCard.mainEffect ?? {}),
      echoEffect: composed ? composed.echoEffect : (freshCard.echoEffect ?? {}),
      setLogoUrl: this.store.setLogoUrl(setMeta),
      setMeta,
    });
    renderInput.artConfig = exportArtConfig;
    renderInput.commonCard =
      freshCard.print.rarityReference === 'R' ? this.buildCommonBaselineFromDetail(commonDetail, 'printed') : null;

    const bundle = await this.renderer.exportAllLocales(renderInput, artSource, adobeRgbOpt);
    const fd = this.renderer.buildUploadFormData(bundle, {
      ...(opts.persistArtConfig ? { artConfig: exportArtConfig } : {}),
      sourceFile: file,
      reason,
    });
    await this.api.uploadPrintImages(pr.reference, fd);
    return 'uploaded';
  }

  private isLevel2Dirty(
    pr: CardPrint,
    detail: CardDetailResponse | null,
    nextStats: {
      mainCost: number | null;
      recallCost: number | null;
      forestPower: number | null;
      mountainPower: number | null;
      oceanPower: number | null;
      reserve: number | null;
      permanent: number | null;
    },
    nextLines: EffectLineInput[],
  ): boolean {
    if (
      nextStats.mainCost !== (pr.mainCost ?? null) ||
      nextStats.recallCost !== (pr.recallCost ?? null) ||
      nextStats.forestPower !== (pr.forestPower ?? null) ||
      nextStats.mountainPower !== (pr.mountainPower ?? null) ||
      nextStats.oceanPower !== (pr.oceanPower ?? null) ||
      nextStats.reserve !== (pr.reserve ?? null) ||
      nextStats.permanent !== (pr.permanent ?? null)
    ) {
      return true;
    }
    const prevLines = (detail?.effects ?? []).map((e) => ({
      triggerId: e.trigger?.id ?? null,
      conditionId: e.condition?.id ?? null,
      effectId: e.output?.id ?? null,
      reminders: (e.reminders ?? []).join(';'),
    }));
    if (prevLines.length !== nextLines.length) return true;
    return prevLines.some(
      (p, i) =>
        p.triggerId !== nextLines[i].triggerId ||
        p.conditionId !== nextLines[i].conditionId ||
        p.effectId !== nextLines[i].effectId ||
        p.reminders !== (nextLines[i].reminders ?? []).join(';'),
    );
  }

  protected async quickAddVariant(raritySegment: 'R1' | 'R2' | 'E', faction?: string): Promise<void> {
    const fam = this.family();
    const base = this.prints()[0];
    if (!fam || !base || this.creatingVariant() || !this.canEdit()) return;
    this.creatingVariant.set(true);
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
      this.nav.syncPrintUrl(fam.id, created.reference);
      await this.loadFamily(fam.id, created.reference);
      this.staleChanged.emit();
    } catch (err) {
      this.toast.show(err instanceof Error ? err.message : String(err), 'danger');
    } finally {
      this.creatingVariant.set(false);
    }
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
    this.creatingVariant.set(true);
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
      this.nav.syncPrintUrl(source.cardFamilyId, created.reference);
      await this.loadFamily(source.cardFamilyId, created.reference);
      this.staleChanged.emit();
    } catch (err) {
      this.toast.show(err instanceof Error ? err.message : String(err), 'danger');
    } finally {
      this.creatingVariant.set(false);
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
          this.loadError.set(err instanceof Error ? err.message : String(err));
          this.loading.set(false);
        }
      }
    }
  }

  private async reloadCurrent(): Promise<void> {
    const fam = this.family();
    if (!fam) return;
    await this.loadFamily(fam.id, this.activePrintRef());
  }

  private async loadFamily(id: number, targetPrintRef: string | null): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.loadError.set(null);
    try {
      const [res, draftState] = await Promise.all([
        this.api.getFamily(id),
        this.loadFamilyDrafts(id),
      ]);
      if (seq !== this.loadSeq) return;
      this.family.set(res.family);
      this.prints.set(res.prints ?? []);
      this.familyDrafts.set(draftState);

      // Populate Level 1 and reset sticky save controls
      this.l1Names.set({ ...(res.family.name ?? {}) });
      this.l1Flavors.set({ ...(res.family.flavorText ?? {}) });
      this.l1Type.set(res.family.cardTypeReference);
      this.l1SubTypes.set([...(res.family.subTypes ?? [])]);
      this.l1Category.set('correction');
      this.l1ErrataMode.set('auto');
      this.l1Reason.set('');

      const chosenRef =
        (targetPrintRef && res.prints.some((p) => p.reference === targetPrintRef) ? targetPrintRef : null) ??
        res.prints[0]?.reference ??
        null;
      this.commonCardDetail.set(null);
      this.activePrintRef.set(chosenRef);
      const dSeq = ++this.detailSeq;
      const chosenPrint = chosenRef ? (res.prints ?? []).find((p) => p.reference === chosenRef) : null;
      const commonPrint = pickCanonicalCommon(res.prints ?? [], chosenPrint);
      const commonPromise =
        commonPrint && commonPrint.reference !== chosenRef
          ? this.api.getCard(commonPrint.reference).catch(() => null)
          : Promise.resolve(null);
      const [, commonRes] = await Promise.all([
        chosenRef ? this.loadPrintDetail(chosenRef, dSeq) : Promise.resolve(),
        commonPromise,
      ]);
      if (seq !== this.loadSeq || dSeq !== this.detailSeq) return;
      if (commonRes) {
        this.commonCardDetail.set(commonRes);
      } else if (commonPrint && commonPrint.reference === chosenRef) {
        this.commonCardDetail.set(this.cardDetail());
      }
    } catch (err) {
      if (seq === this.loadSeq) {
        this.loadError.set(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (seq === this.loadSeq) this.loading.set(false);
    }
  }

  private async loadFamilyDrafts(familyId: number): Promise<FamilyDraftState> {
    if (typeof this.api.getHistory !== 'function') return EMPTY_FAMILY_DRAFTS;
    try {
      const first = await this.api.getHistory({
        domain: 'cards',
        familyId,
        status: 'draft',
        revertState: 'active',
        page: 1,
        pageSize: 100,
      });
      const items = [...(first.items ?? [])];
      const total = first.total ?? items.length;
      const maxPages = Math.min(5, Math.ceil(total / Math.max(1, first.pageSize || 100)));
      if (maxPages > 1) {
        const rest = await Promise.all(
          Array.from({ length: maxPages - 1 }, (_, i) =>
            this.api
              .getHistory({
                domain: 'cards',
                familyId,
                status: 'draft',
                revertState: 'active',
                page: i + 2,
                pageSize: 100,
              })
              .catch(() => null),
          ),
        );
        for (const page of rest) {
          if (page?.items?.length) items.push(...page.items);
        }
      }
      return computeFamilyDraftState(familyId, items, total);
    } catch {
      return EMPTY_FAMILY_DRAFTS;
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
    const p = card.print;

    // Level 2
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

    // Level 3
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
    const shouldProbeArt = !!p.reprintOf || !!p.hasCommunityImages || !p.reference.toUpperCase().startsWith('FAN_');
    this.l3PreviewArtUrl.set(shouldProbeArt ? this.api.sourceArtProxyUrl(p.reprintOf || p.reference) : null);
  }

  private artConfigDirty(p: CardPrint): boolean {
    const a = p.artConfig ?? DEFAULT_ART_CONFIG;
    const b = this.l3ArtConfig();
    return a.zoom !== b.zoom || a.x !== b.x || a.y !== b.y || a.flipX !== b.flipX;
  }

  private parseNum(raw: string): number | null {
    const t = raw.trim();
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) ? Math.trunc(n) : null;
  }

  private revokeObjectUrl(): void {
    if (this.loadedObjectUrl) {
      URL.revokeObjectURL(this.loadedObjectUrl);
      this.loadedObjectUrl = null;
    }
  }
}
