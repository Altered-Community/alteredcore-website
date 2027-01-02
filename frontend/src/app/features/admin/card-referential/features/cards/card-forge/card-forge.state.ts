import { DestroyRef, Service, computed, inject, signal } from '@angular/core';
import { applyManualGold, cardImageUrl, goldBody, goldTextOf, goldTokens, markedEffectTexts } from '@ac/card-renderer';
import { CardApiService } from '../../../core/card-api.service';
import { DEFAULT_ART_CONFIG, pickCanonicalCommon, type CardRenderInput } from '../../../core/card-renderer.service';
import { ALTERED_CORE } from '../../../core/cardref-host.token';
import { CardVisualExportService } from '../../../core/card-visual-export.service';
import { composeEffectTexts } from '../../../core/effect-text';
import {
  CARD_LOCALES,
  isFanReference,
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
import { diffLocaleMap } from '../../../core/utils';
import type {
  EditableEffectLine,
  FragmentChangeEvent,
  GoldChangeEvent,
  GoldLineView,
  MoveLineEvent,
  ReminderChangeEvent,
} from '../effect-lines-editor/effect-lines-editor';
import type { PickedFragment } from '../fragment-picker/fragment-picker';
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

export interface Level3MetaChanges {
  reprint: string;
  nextArtistId: number | null;
  nextCollector: string;
  nextPublic: boolean;
  artistChanged: boolean;
  collectorChanged: boolean;
  reprintChanged: boolean;
  publicChanged: boolean;
  erratedChanged: boolean;
  ownerlessChanged: boolean;
  dirty: boolean;
}

/**
 * Component-scoped state holder for `CardForge`:
 * - printed-image CDN probe cache (bounded LRU-style map + in-flight dedup)
 * - local art-preview object URLs (auto-revoked on destroy)
 * - cached default ECHO_EFFECT trigger lookup (retried on failure)
 * - L1/L2/L3 form signals, derived computeds, dirty checks, and partial refresh helpers
 */
@Service({ autoProvided: false })
export class CardForgeState {
  private readonly api = inject(CardApiService);
  private readonly host = inject(ALTERED_CORE);
  private readonly visualExport = inject(CardVisualExportService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly store = inject(ReferentialStore);

  // Load & entity state
  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly family = signal<CardFamily | null>(null);
  readonly prints = signal<CardPrint[]>([]);
  readonly activePrintRef = signal<string | null>(null);
  readonly cardDetail = signal<CardDetailResponse | null>(null);
  readonly familyDraftCount = signal(0);
  readonly familyUniqueCount = signal(0);
  readonly commonCardDetail = signal<CardDetailResponse | null>(null);

  // Level 1 (Family) form state
  readonly l1Locale = signal<CardLocale>('en_US');
  readonly l1Names = signal<Record<string, string>>({});
  readonly l1Flavors = signal<Record<string, string>>({});
  readonly l1Type = signal('CHARACTER');
  readonly l1SubTypes = signal<string[]>([]);
  readonly l1Category = signal<ChangeCategory>('correction');
  readonly l1ErrataMode = signal<ErrataMode>('auto');
  readonly l1Reason = signal('');

  // Level 2 (Gameplay Variant) form state
  readonly l2MainCost = signal('');
  readonly l2RecallCost = signal('');
  readonly l2Forest = signal('');
  readonly l2Mountain = signal('');
  readonly l2Ocean = signal('');
  readonly l2Reserve = signal('');
  readonly l2Permanent = signal('');
  readonly l2Lines = signal<EditableEffectLine[]>([]);
  readonly l2SiblingChecked = signal<Record<string, boolean>>({});
  readonly l2Category = signal<ChangeCategory>('correction');
  readonly l2ErrataMode = signal<ErrataMode>('auto');
  readonly l2Reason = signal('');

  // Level 3 (Art / Print) form state
  readonly l3ReprintOf = signal('');
  readonly l3ArtistId = signal('');
  readonly l3CollectorNum = signal('');
  readonly l3Public = signal(false);
  readonly l3Ownerless = signal(false);
  readonly l3Errated = signal(false);
  readonly l3ArtConfig = signal<ArtConfig>({ ...DEFAULT_ART_CONFIG });
  readonly l3SelectedFile = signal<File | null>(null);
  readonly l3PreviewArtUrl = signal<string | null>(null);
  readonly l3Reason = signal('');
  readonly previewLang = signal<PreviewLang>(this.store.uiLang() === 'fr' ? 'fr' : 'en');
  private readonly preferredReminderMode = signal<ReminderMode>('printed');

  // Probe cache, echo trigger cache & local object URL state
  private nextLineUid = 1;
  private defaultEchoTriggerPromise?: Promise<PickedFragment | null>;
  private readonly printedImgCache = new Map<string, boolean>();
  private readonly printedImgInFlight = new Map<string, Promise<boolean>>();
  private readonly printedImgRev = signal(0);
  private loadedObjectUrl: string | null = null;

  // Permissions & derived computeds
  readonly canEdit = computed(() => !!this.store.context()?.sections.cards.canEdit);
  readonly canPublish = computed(() => !!this.store.context()?.sections.cards.canPublish);
  readonly canDelete = computed(() => !!this.store.context()?.sections.cards.canDelete);
  readonly canViewHistory = computed(() => !!this.store.context()?.sections?.history?.access);

  readonly isActivePrintPublic = computed(() => !!this.activePrint()?.isPublic);
  readonly isActiveVariantPublic = computed(() => (this.activeVariantGroup()?.prints ?? []).some((p) => p.isPublic));
  readonly isFamilyPublic = computed(
    () => this.prints().some((p) => p.isPublic) || this.familyUniqueCount() > 0,
  );
  readonly canEditLevel3 = computed(() => this.canEdit() && (this.canPublish() || !this.isActivePrintPublic()));
  readonly canEditLevel2 = computed(() => this.canEdit() && (this.canPublish() || !this.isActiveVariantPublic()));
  readonly canEditLevel1 = computed(() => this.canEdit() && (this.canPublish() || !this.isFamilyPublic()));
  /** The active print alone; the last one goes with its card ({@link canDeleteFamily}). */
  readonly canDeletePrint = computed(() => this.canDelete() && this.prints().length > 1 && this.canEditLevel3());
  readonly canDeleteFamily = computed(() => this.canDelete() && this.canEditLevel1() && this.familyUniqueCount() === 0);
  readonly isLockedByPublishPermission = computed(
    () =>
      this.canEdit() &&
      !this.canPublish() &&
      (this.isActivePrintPublic() || this.isActiveVariantPublic() || this.isFamilyPublic()),
  );

  readonly activePrint = computed<CardPrint | null>(() => {
    const ref = this.activePrintRef();
    const list = this.prints();
    return list.find((p) => p.reference === ref) ?? list[0] ?? null;
  });

  readonly isActivePrintUnrenderedFan = computed(() => {
    const p = this.activePrint();
    return (
      !!p &&
      isFanReference(p.reference) &&
      !p.hasCommunityImages &&
      !this.l3ReprintOf().trim() &&
      !this.l3SelectedFile()
    );
  });

  readonly activeRaritySegment = computed(() => {
    const p = this.activePrint();
    return p ? raritySegmentOf(p.reference) || p.rarityReference : '';
  });

  readonly variantGroups = computed<VariantGroup[]>(() => {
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

  readonly activeVariantGroup = computed<VariantGroup | null>(() => {
    const p = this.activePrint();
    if (!p) return null;
    const seg = raritySegmentOf(p.reference) || p.rarityReference;
    return this.variantGroups().find((g) => g.faction === p.factionReference && g.raritySegment === seg) ?? null;
  });

  readonly siblingVariantGroups = computed(() => {
    const cur = this.activeVariantGroup();
    if (!cur) return [];
    return this.variantGroups().filter((g) => g.key !== cur.key);
  });

  readonly level3ImpactedPrints = computed<CardPrint[]>(() => {
    const cur = this.activePrint();
    if (!cur) return [];
    const reprints = this.prints().filter((p) => p.reprintOf === cur.reference);
    return [cur, ...reprints];
  });

  readonly level2ImpactedPrints = computed<CardPrint[]>(() => {
    const cur = this.activeVariantGroup();
    if (!cur) return [];
    const out: CardPrint[] = [...cur.prints];
    const checked = this.l2SiblingChecked();
    for (const g of this.siblingVariantGroups()) {
      if (checked[g.key]) out.push(...g.prints);
    }
    return out;
  });

  readonly level1ImpactedPrints = computed<CardPrint[]>(() => this.prints());

  readonly reprintCandidates = computed(() => {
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

  readonly isHero = computed(() => this.l1Type() === 'HERO');
  readonly isSpell = computed(() => this.l1Type() === 'SPELL');

  readonly isLevel1Dirty = computed(() => {
    const fam = this.family();
    if (!fam || this.loading()) return false;
    return (
      isLevel1ContentDirty(fam, this.l1Names(), this.l1Flavors(), this.l1Type(), this.l1SubTypes()) ||
      this.l1Reason().trim().length > 0 ||
      this.l1ErrataMode() === 'forceTrue'
    );
  });

  readonly isLevel2Dirty = computed(() => {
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

  readonly isLevel3Dirty = computed(() => {
    const pr = this.activePrint();
    if (!pr || this.loading()) return false;
    return (
      this.level3MetaChanges(pr).dirty ||
      !!this.l3SelectedFile() ||
      isArtConfigDifferent(pr.artConfig, this.l3ArtConfig()) ||
      this.l3Reason().trim().length > 0
    );
  });

  readonly hasUnsavedChanges = computed(
    () => !this.loading() && !this.loadError() && (this.isLevel1Dirty() || this.isLevel2Dirty() || this.isLevel3Dirty()),
  );

  readonly hidePrintedReminder = computed<boolean>(() => {
    const p = this.activePrint();
    if (!p) return false;
    if (p.hasCommunityImages) return false;
    if (isFanReference(p.reference)) return !this.canEdit();
    this.printedImgRev();
    const url = this.printedImageUrlFor(p, this.previewLang());
    if (!url) return true;
    return this.printedImgCache.get(url) === false;
  });

  readonly previewReminderMode = computed<ReminderMode>(() =>
    this.hidePrintedReminder() && this.preferredReminderMode() === 'printed'
      ? 'expert'
      : this.preferredReminderMode(),
  );

  readonly previewInput = computed<CardRenderInput>(() => this.buildPreviewRenderInput(this.previewReminderMode()));

  private readonly goldLocale = computed<CardLocale>(
    () => CARD_LOCALES.find((l) => l.startsWith(this.previewLang())) ?? 'en_US',
  );

  /** What each ability line of a Rare prints in gold in the preview's language, by line `uid`. */
  readonly l2GoldViews = computed<ReadonlyMap<number, GoldLineView>>(() => {
    const views = new Map<number, GoldLineView>();
    const pr = this.activePrint();
    if (pr?.rarityReference !== 'R') return views;
    const refs = this.store.referentials();
    const locale = this.goldLocale();
    const lines = this.l2Lines();
    const compose = (source: readonly EditableEffectLine[]) =>
      composeEffectTexts(source, refs?.keywords, refs?.reminders, 'expert', refs?.fragmentReminders);
    const subLines = (text: string) => text.split(/ {2}|\r?\n/).filter((l) => l.trim());
    const bodyOf = (text: string) => goldBody(text.replaceAll('#', ''));

    const automatic = markedEffectTexts(
      {
        reference: pr.reference,
        cardType: { reference: this.l1Type() },
        cardRarity: { reference: pr.rarityReference },
        ...compose(lines),
      },
      this.previewLang(),
      this.buildCommonBaseline('printed'),
    );
    const automaticByBody = new Map(
      [automatic.main, automatic.echo].flatMap(subLines).map((l) => [bodyOf(l), l] as const),
    );
    for (const line of lines) {
      const { mainEffect, echoEffect } = compose([line]);
      const text = mainEffect[locale] ?? echoEffect[locale] ?? '';
      if (!text.trim()) continue;
      const marked = subLines(text)
        .map((l) => automaticByBody.get(bodyOf(l)) ?? l)
        .join('\n');
      const manual = line.gold[locale];
      views.set(line.uid, {
        locale,
        tokens: goldTokens(applyManualGold(marked, manual)),
        manual: !!manual && bodyOf(manual) === bodyOf(text),
      });
    }
    return views;
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.clearPreviewUrls();
    });
  }

  // --- Preview object URL lifecycle ---

  setPreviewFileUrl(file: File): string {
    this.clearPreviewUrls();
    const url = URL.createObjectURL(file);
    this.loadedObjectUrl = url;
    return url;
  }

  clearPreviewUrls(): void {
    if (this.loadedObjectUrl) {
      URL.revokeObjectURL(this.loadedObjectUrl);
      this.loadedObjectUrl = null;
    }
  }

  // --- CDN printed-image probe cache ---

  printedImageUrlFor(p: CardPrint, lang: PreviewLang): string {
    const ctx = this.store.context();
    return cardImageUrl(p.reference, {
      locale: lang,
      cdnUrl: ctx?.cdnUrl || this.host.services.cdn || undefined,
      communityCdnUrl: ctx?.communityCdnUrl || ctx?.cdnUrl || undefined,
      hasCommunityImages: p.hasCommunityImages,
      imageVersion: p.imageVersion,
    });
  }

  probePrintedImage(url: string): void {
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

  // --- Form mutators ---

  setPreviewReminderMode(mode: ReminderMode): void {
    if (mode === 'printed' && this.hidePrintedReminder()) return;
    this.preferredReminderMode.set(mode);
  }

  setL1Name(loc: CardLocale, val: string): void {
    this.l1Names.update((m) => ({ ...m, [loc]: val }));
  }

  setL1Flavor(loc: CardLocale, val: string): void {
    this.l1Flavors.update((m) => ({ ...m, [loc]: val }));
  }

  toggleL1SubType(ref: string): void {
    this.l1SubTypes.update((cur) => (cur.includes(ref) ? cur.filter((x) => x !== ref) : [...cur, ref]));
  }

  addL2Line(slot: 'MAIN_EFFECT' | 'ECHO_EFFECT'): void {
    if (slot === 'ECHO_EFFECT' && this.l2Lines().some((l) => l.slot === 'ECHO_EFFECT')) return;
    const uid = this.nextLineUid++;
    this.l2Lines.update((cur) => [
      ...cur,
      { uid, slot, trigger: null, condition: null, output: null, reminders: [], gold: {} },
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

  setL2Fragment(uid: number, part: 'trigger' | 'condition' | 'output', val: PickedFragment | null): void {
    this.l2Lines.update((cur) =>
      cur.map((l) =>
        // The gold zones were set on the previous text.
        l.uid === uid ? { ...l, [part]: val, gold: l[part]?.id === val?.id ? l.gold : {} } : l,
      ),
    );
  }

  /** Sets the gold zones of a line for one locale; `null` makes them automatic again. */
  setL2Gold({ uid, locale, marked }: GoldChangeEvent): void {
    this.l2Lines.update((cur) =>
      cur.map((l) => {
        if (l.uid !== uid) return l;
        const gold = { ...l.gold };
        if (marked === null) delete gold[locale];
        else gold[locale] = marked;
        return { ...l, gold };
      }),
    );
  }

  moveL2Line(event: MoveLineEvent): void {
    this.l2Lines.update((cur) => moveArrayItem(cur, event.index, event.delta));
  }

  removeL2Line(uid: number): void {
    this.l2Lines.update((cur) => cur.filter((l) => l.uid !== uid));
  }

  addL2Reminder(event: ReminderChangeEvent): void {
    const clean = event.reminderId.trim();
    if (!clean) return;
    this.l2Lines.update((cur) =>
      cur.map((l) =>
        l.uid === event.uid && !l.reminders.includes(clean) ? { ...l, reminders: [...l.reminders, clean] } : l,
      ),
    );
  }

  removeL2Reminder(event: ReminderChangeEvent): void {
    this.l2Lines.update((cur) =>
      cur.map((l) => (l.uid === event.uid ? { ...l, reminders: l.reminders.filter((r) => r !== event.reminderId) } : l)),
    );
  }

  toggleSibling(event: { key: string; checked: boolean }): void {
    this.l2SiblingChecked.update((m) => ({ ...m, [event.key]: event.checked }));
  }

  applyL2FragmentChange(event: FragmentChangeEvent): void {
    this.setL2Fragment(event.uid, event.part, event.value);
  }

  selectArtFile(file: File | null): void {
    if (!file) return;
    this.l3SelectedFile.set(file);
    this.l3PreviewArtUrl.set(this.setPreviewFileUrl(file));
  }

  applyReprintChange(ref: string): void {
    this.l3ReprintOf.set(ref);
    this.clearPreviewUrls();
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

  setZoom(raw: string): void {
    const zoom = Math.min(300, Math.max(100, Math.round(Number(raw) || 100)));
    this.l3ArtConfig.update((c) => ({ ...c, zoom }));
  }

  toggleFlipX(): void {
    this.l3ArtConfig.update((c) => ({ ...c, flipX: !c.flipX }));
  }

  resetCrop(): void {
    this.l3ArtConfig.set({ ...DEFAULT_ART_CONFIG });
  }

  // --- Stats, snapshots & dirty checks ---

  currentL2Stats(): LevelStats {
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

  level3MetaChanges(pr: CardPrint): Level3MetaChanges {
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
    return {
      reprint,
      nextArtistId,
      nextCollector,
      nextPublic,
      artistChanged,
      collectorChanged,
      reprintChanged,
      publicChanged,
      erratedChanged,
      ownerlessChanged,
      dirty:
        artistChanged ||
        collectorChanged ||
        reprintChanged ||
        publicChanged ||
        erratedChanged ||
        ownerlessChanged,
    };
  }

  localLevel1Snapshot(fam: CardFamily): Partial<CardFamily> {
    const namePatch = diffLocaleMap(fam.name, this.l1Names());
    const flavorPatch = diffLocaleMap(fam.flavorText, this.l1Flavors());
    return {
      name: { ...fam.name, ...(namePatch ?? {}) },
      flavorText: { ...fam.flavorText, ...(flavorPatch ?? {}) },
      cardTypeReference: this.l1Type(),
      subTypes: [...this.l1SubTypes()],
    };
  }

  // --- Form sync, population & partial refresh helpers ---

  syncLevel1FromFamily(fam: CardFamily): void {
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

  populateLevel2Form(card: CardDetailResponse): void {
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
        gold: { ...(e.gold ?? {}) },
      })),
    );
  }

  populateLevel3Form(card: CardDetailResponse): void {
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
    this.clearPreviewUrls();
    const shouldProbeArt = !!p.reprintOf || !!p.hasCommunityImages || !isFanReference(p.reference);
    this.l3PreviewArtUrl.set(shouldProbeArt ? this.api.sourceArtProxyUrl(p.reprintOf || p.reference) : null);
  }

  clearLevel2And3State(): void {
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
    this.clearPreviewUrls();
    this.l3PreviewArtUrl.set(null);
  }

  async loadFamilyDraftCount(familyId: number): Promise<number> {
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

  async refreshPrintsAndDraftCount(familyId: number, ignoreError = false): Promise<void> {
    try {
      const [res, draftCount] = await Promise.all([
        this.api.getFamily(familyId),
        this.loadFamilyDraftCount(familyId),
      ]);
      if (this.family()?.id !== familyId || this.destroyRef.destroyed) return;
      this.prints.set(res.prints ?? []);
      this.familyUniqueCount.set(res.uniqueCount ?? 0);
      this.familyDraftCount.set(draftCount);
    } catch (err) {
      if (!ignoreError) throw err;
    }
  }

  async refreshLevel2Only(printRef: string): Promise<void> {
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

  async refreshLevel3Only(printRef: string): Promise<void> {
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

  // --- Default ECHO_EFFECT trigger lookup (cached, retries after failure) ---

  loadDefaultEchoTrigger(): Promise<PickedFragment | null> {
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
      goldText: goldTextOf(this.l2Lines()),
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
}
