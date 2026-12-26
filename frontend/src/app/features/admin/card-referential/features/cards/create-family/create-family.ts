import { UpperCasePipe } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, output, signal, untracked } from '@angular/core';
import { AdminNavService } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import { DEFAULT_ART_CONFIG, type CardRenderInput } from '../../../core/card-renderer.service';
import { composeEffectTexts } from '../../../core/effect-text';
import {
  CARD_LOCALES,
  isValidEchoLine,
  localizedValue,
  type CardLocale,
  type CardSet,
  type PreviewLang,
  type ReminderMode,
} from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { cleanDict, errorMessage, inputValue, selectValue, checkboxChecked } from '../../../core/utils';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { AcIcon } from '@ac/ui/icon';
import { ToastService } from '../../../ui/toast/toast.service';
import { buildEffectLineInputs, moveArrayItem, parseIntOrNull } from '../card-forge/card-forge.models';
import { CardPreview } from '../card-preview/card-preview';
import {
  EffectLinesEditor,
  type EditableEffectLine,
  type FragmentChangeEvent,
  type MoveLineEvent,
} from '../effect-lines-editor/effect-lines-editor';
import type { PickedFragment } from '../fragment-picker/fragment-picker';

@Component({
  selector: 'ac-create-family',
  imports: [AcIcon, CardPreview, EffectLinesEditor, UpperCasePipe],
  templateUrl: './create-family.html',
  styleUrl: './create-family.scss',
})
export class CreateFamily {
  private readonly api = inject(CardApiService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly confirm = inject(ConfirmService);
  protected readonly nav = inject(AdminNavService);
  protected readonly store = inject(ReferentialStore);
  private readonly toast = inject(ToastService);
  protected readonly inputValue = inputValue;
  protected readonly selectValue = selectValue;
  protected readonly checkboxChecked = checkboxChecked;

  readonly cancelled = output<void>();
  readonly created = output<{ familyId: number; printRef: string | null }>();

  protected readonly locales = CARD_LOCALES;
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly nextNumberError = signal<string | null>(null);
  protected readonly activeLocaleTab = signal<CardLocale>('en_US');
  protected readonly previewLang = signal<PreviewLang>(this.store.uiLang() === 'fr' ? 'fr' : 'en');
  protected readonly previewReminderMode = signal<ReminderMode>('expert');

  protected readonly setReference = signal('');
  protected readonly factionReference = signal('AX');
  protected readonly productReference = signal('B');
  protected readonly raritySegment = signal<'C' | 'E'>('C');
  protected readonly numberFormatted = signal('01');
  protected readonly usedNumbers = signal<string[]>([]);
  protected readonly cardTypeReference = signal('CHARACTER');
  protected readonly selectedSubTypes = signal<string[]>([]);
  protected readonly names = signal<Record<string, string>>({ en_US: '' });
  protected readonly flavorTexts = signal<Record<string, string>>({});
  protected readonly artistId = signal<string>('');
  protected readonly collectorNumberFormatted = signal('');
  protected readonly isOwnerless = signal(false);

  protected readonly mainCost = signal<string>('2');
  protected readonly recallCost = signal<string>('2');
  protected readonly forestPower = signal<string>('2');
  protected readonly mountainPower = signal<string>('2');
  protected readonly oceanPower = signal<string>('2');
  protected readonly reserve = signal<string>('');
  protected readonly permanent = signal<string>('');

  protected readonly lines = signal<EditableEffectLine[]>([]);
  protected readonly reason = signal('');
  protected readonly conditionOptionalLabel = $localize`:@@cardref.create.conditionOptional:Condition (optionnel)`;
  protected readonly addMainLabel = $localize`:@@cardref.effects.addMain:Capacité principale`;
  protected readonly emptyEffectsLabel = $localize`:@@cardref.create.noEffectsYet:Aucune capacité ajoutée.`;

  private nextLineUid = 1;
  private nextNumberSeq = 0;
  private defaultEchoTriggerPromise?: Promise<PickedFragment | null>;

  protected readonly fanContentSets = computed(() =>
    this.store.sortedSets().filter((s) => s.origin === 'FanContent'),
  );

  protected readonly setsOrdered = computed(() => {
    const all = this.store.sortedSets();
    return [
      ...all.filter((s) => s.origin === 'FanContent'),
      ...all.filter((s) => s.origin !== 'FanContent'),
    ];
  });

  protected readonly hasNoFanSets = computed(
    () => this.store.referentials() !== null && this.fanContentSets().length === 0,
  );
  protected readonly selectedSetIsOfficial = computed(
    () => this.store.setByRef(this.setReference())?.origin === 'Official',
  );
  protected readonly canAccessCatalog = computed(() => !!this.store.context()?.sections.catalog.access);

  protected readonly computedReference = computed(() => {
    const setObj = this.store.setByRef(this.setReference());
    const prefix = setObj?.origin === 'Official' ? 'ALT' : 'FAN';
    const setCode = this.setReference() || 'SET';
    const prod = this.productReference() || 'B';
    const fac = this.factionReference() || 'AX';
    const num = this.numberFormatted().trim() || '01';
    const rar = this.raritySegment();
    return `${prefix}_${setCode}_${prod}_${fac}_${num}_${rar}`;
  });

  protected readonly isHero = computed(() => this.cardTypeReference() === 'HERO');
  protected readonly isSpell = computed(() => this.cardTypeReference() === 'SPELL');
  protected readonly canPublish = computed(() => !!this.store.context()?.sections.cards.canPublish);

  readonly hasUnsavedChanges = computed(() => {
    const hasName = Object.values(this.names()).some((v) => v.trim().length > 0);
    const hasFlavor = Object.values(this.flavorTexts()).some((v) => v.trim().length > 0);
    return (
      hasName ||
      hasFlavor ||
      this.selectedSubTypes().length > 0 ||
      this.lines().length > 0 ||
      this.collectorNumberFormatted().trim().length > 0 ||
      this.artistId() !== '' ||
      this.isOwnerless() ||
      this.reason().trim().length > 0
    );
  });

  protected readonly previewInput = computed<CardRenderInput>(() => {
    const refs = this.store.referentials();
    const { mainEffect, echoEffect } = composeEffectTexts(
      this.lines(),
      refs?.keywords,
      refs?.reminders,
      this.previewReminderMode(),
      refs?.fragmentReminders,
    );
    const artistNum = this.artistId() ? Number(this.artistId()) : null;
    return {
      reference: this.computedReference(),
      cardTypeReference: this.cardTypeReference(),
      factionReference: this.factionReference(),
      rarityReference: this.raritySegment() === 'E' ? 'E' : 'C',
      setReference: this.setReference() || 'SET',
      setMeta: this.store.setByRef(this.setReference()),
      collectorNumberFormatted: this.collectorNumberFormatted().trim() || null,
      artistName: this.store.artistName(artistNum),
      name: this.names(),
      mainEffect,
      echoEffect,
      flavorText: this.flavorTexts(),
      subTypes: this.selectedSubTypes(),
      mainCost: parseIntOrNull(this.mainCost()),
      recallCost: parseIntOrNull(this.recallCost()),
      forestPower: this.isHero() || this.isSpell() ? null : parseIntOrNull(this.forestPower()),
      mountainPower: this.isHero() || this.isSpell() ? null : parseIntOrNull(this.mountainPower()),
      oceanPower: this.isHero() || this.isSpell() ? null : parseIntOrNull(this.oceanPower()),
      reserve: this.isHero() ? parseIntOrNull(this.reserve()) : null,
      permanent: this.isHero() ? parseIntOrNull(this.permanent()) : null,
      artConfig: { ...DEFAULT_ART_CONFIG },
      setLogoUrl: this.store.setLogoUrl(this.store.setByRef(this.setReference())),
    };
  });

  constructor() {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (this.hasUnsavedChanges()) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    const unregisterGuard = this.nav.registerUnsavedGuard(() =>
      this.hasUnsavedChanges() ? this.askDiscardChanges() : true,
    );
    this.destroyRef.onDestroy(() => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      unregisterGuard();
    });

    // Deep-link `&new=1` can mount CreateFamily before referentials finish loading asynchronously.
    // Prefer FanContent sets and never silently default to an Official `ALT_` set when none exist.
    effect(() => {
      const firstFanSet = this.fanContentSets()[0]?.reference ?? '';
      if (firstFanSet && this.setReference() === '') {
        untracked(() => {
          this.setReference.set(firstFanSet);
          void this.refreshNextNumber();
        });
      }
    });
  }

  protected async onCancel(): Promise<void> {
    if (this.saving()) return;
    if (this.hasUnsavedChanges() && !(await this.askDiscardChanges())) return;
    this.nav.runWithoutGuard(() => this.cancelled.emit());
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

  protected async onSetOrFactionChange(setRef?: string, factionRef?: string): Promise<void> {
    if (setRef !== undefined) this.setReference.set(setRef);
    if (factionRef !== undefined) this.factionReference.set(factionRef);
    await this.refreshNextNumber();
  }

  protected onRaritySegmentChange(raw: string): void {
    this.raritySegment.set(raw === 'E' ? 'E' : 'C');
  }

  protected setNameLoc(locale: CardLocale, val: string): void {
    this.names.update((cur) => ({ ...cur, [locale]: val }));
  }

  protected setFlavorLoc(locale: CardLocale, val: string): void {
    this.flavorTexts.update((cur) => ({ ...cur, [locale]: val }));
  }

  protected toggleSubType(ref: string): void {
    if (!ref) return;
    this.selectedSubTypes.update((cur) => (cur.includes(ref) ? cur.filter((x) => x !== ref) : [...cur, ref]));
  }

  protected onTabKeydown(event: KeyboardEvent, currentIndex: number): void {
    const count = this.locales.length;
    let nextIndex: number;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % count;
    else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + count) % count;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = count - 1;
    else return;

    event.preventDefault();
    const nextLoc = this.locales[nextIndex];
    this.activeLocaleTab.set(nextLoc);
    const list = (event.currentTarget as HTMLElement | null)?.parentElement;
    list?.querySelector<HTMLButtonElement>(`#cr-new-tab-${nextLoc}`)?.focus();
  }

  protected addLine(slot: 'MAIN_EFFECT' | 'ECHO_EFFECT'): void {
    if (slot === 'ECHO_EFFECT' && this.lines().some((l) => l.slot === 'ECHO_EFFECT')) return;
    const uid = this.nextLineUid++;
    this.lines.update((cur) => [
      ...cur,
      { uid, slot, trigger: null, condition: null, output: null, reminders: [], gold: {} },
    ]);
    if (slot === 'ECHO_EFFECT') {
      void this.loadDefaultEchoTrigger().then((trig) => {
        if (!trig || this.destroyRef.destroyed) return;
        this.lines.update((cur) =>
          cur.map((l) => (l.uid === uid && l.slot === 'ECHO_EFFECT' && !l.trigger ? { ...l, trigger: trig } : l)),
        );
      });
    }
  }

  protected onFragmentChange(event: FragmentChangeEvent): void {
    this.lines.update((cur) => cur.map((l) => (l.uid === event.uid ? { ...l, [event.part]: event.value } : l)));
  }

  protected onMoveLine(event: MoveLineEvent): void {
    this.lines.update((cur) => moveArrayItem(cur, event.index, event.delta));
  }

  protected removeLine(uid: number): void {
    this.lines.update((cur) => cur.filter((l) => l.uid !== uid));
  }

  protected refLabel(entry: { reference: string; name?: Record<string, string> }): string {
    return localizedValue(entry.name, this.store.uiLang()) || entry.reference;
  }

  protected codeAndLabel(entry: { reference: string; name?: Record<string, string> }): string {
    const label = localizedValue(entry.name, this.store.uiLang()).trim();
    if (!label || label.toUpperCase() === entry.reference.trim().toUpperCase()) {
      return entry.reference;
    }
    return `${entry.reference} — ${label}`;
  }

  protected setOptionLabel(set: CardSet): string {
    return `${this.codeAndLabel(set)} (${set.origin === 'FanContent' ? 'FAN' : 'ALT'})`;
  }

  protected async submit(publish: boolean): Promise<void> {
    if (this.saving()) return;
    const enName = (this.names()['en_US'] ?? '').trim();
    if (!enName) {
      this.error.set($localize`:@@cardref.create.errEnName:Le nom anglais (en_US) est obligatoire.`);
      return;
    }
    if (!this.setReference()) {
      this.error.set($localize`:@@cardref.create.errSet:Veuillez choisir une extension.`);
      return;
    }

    for (const l of this.lines()) {
      if (!l.trigger && !l.condition && !l.output) continue;
      if (l.slot === 'ECHO_EFFECT' && !isValidEchoLine(l)) {
        this.error.set(
          $localize`:@@cardref.forge.echoTriggerRequired:Une capacité de Soutien / Écho nécessite un déclencheur Écho ({D} ou {I}).`,
        );
        return;
      }
    }
    const linesPayload = buildEffectLineInputs(this.lines());

    this.saving.set(true);
    this.error.set(null);
    try {
      const res = await this.api.createFamily({
        cardTypeReference: this.cardTypeReference(),
        name: cleanDict(this.names()),
        flavorText: cleanDict(this.flavorTexts()),
        subTypes: this.selectedSubTypes(),
        initialPrint: {
          setReference: this.setReference(),
          factionReference: this.factionReference(),
          productReference: this.productReference(),
          raritySegment: this.raritySegment(),
          number: this.numberFormatted().trim(),
          artistId: this.artistId() ? Number(this.artistId()) : null,
          collectorNumberFormatted: this.collectorNumberFormatted().trim() || null,
          isPublic: publish && this.canPublish(),
          isOwnerless: this.isOwnerless(),
          mainCost: parseIntOrNull(this.mainCost()),
          recallCost: parseIntOrNull(this.recallCost()),
          forestPower: this.isHero() || this.isSpell() ? null : parseIntOrNull(this.forestPower()),
          mountainPower: this.isHero() || this.isSpell() ? null : parseIntOrNull(this.mountainPower()),
          oceanPower: this.isHero() || this.isSpell() ? null : parseIntOrNull(this.oceanPower()),
          reserve: this.isHero() ? parseIntOrNull(this.reserve()) : null,
          permanent: this.isHero() ? parseIntOrNull(this.permanent()) : null,
          lines: linesPayload,
        },
        reason: this.reason().trim() || null,
      });
      this.toast.show($localize`:@@cardref.create.success:Carte créée : ${res.print?.reference ?? res.family.id}:ref:.`);
      this.nav.runWithoutGuard(() => this.created.emit({ familyId: res.family.id, printRef: res.print?.reference ?? null }));
    } catch (err) {
      this.error.set(errorMessage(err));
    } finally {
      this.saving.set(false);
    }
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

  private async refreshNextNumber(): Promise<void> {
    const s = this.setReference();
    const f = this.factionReference();
    if (!s || !f) return;
    const seq = ++this.nextNumberSeq;
    this.nextNumberError.set(null);
    try {
      const res = await this.api.getNextNumber(s, f);
      if (seq !== this.nextNumberSeq || this.destroyRef.destroyed) return;
      this.numberFormatted.set(res.formatted);
      this.usedNumbers.set(res.usedNumbers ?? []);
    } catch (err) {
      if (seq !== this.nextNumberSeq || this.destroyRef.destroyed) return;
      const msg = errorMessage(err);
      this.nextNumberError.set(
        $localize`:@@cardref.create.nextNumberFailed:Impossible de récupérer le prochain numéro : ${msg}:err:.`,
      );
    }
  }
}
