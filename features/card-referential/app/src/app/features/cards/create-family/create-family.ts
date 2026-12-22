import { UpperCasePipe } from '@angular/common';
import { Component, computed, inject, output, signal } from '@angular/core';
import { CardApiService } from '../../../core/card-api.service';
import { DEFAULT_ART_CONFIG, type CardRenderInput } from '../../../core/card-renderer.service';
import {
  CARD_LOCALES,
  composeEffectTexts,
  isValidEchoLine,
  localizedValue,
  type CardLocale,
  type EffectLineInput,
  type PreviewLang,
  type ReminderMode,
} from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { AcIcon } from '../../../ui/icon/icon';
import { ToastService } from '../../../ui/toast/toast.service';
import { CardPreview } from '../card-preview/card-preview';
import { FragmentPicker, type PickedFragment } from '../fragment-picker/fragment-picker';

interface DraftEffectLine {
  uid: number;
  slot: 'MAIN_EFFECT' | 'ECHO_EFFECT';
  trigger: PickedFragment | null;
  condition: PickedFragment | null;
  output: PickedFragment | null;
}

@Component({
  selector: 'ac-create-family',
  imports: [AcIcon, CardPreview, FragmentPicker, UpperCasePipe],
  templateUrl: './create-family.html',
  styleUrl: './create-family.scss',
})
export class CreateFamily {
  private readonly api = inject(CardApiService);
  protected readonly store = inject(ReferentialStore);
  private readonly toast = inject(ToastService);

  readonly cancelled = output<void>();
  readonly created = output<{ familyId: number; printRef: string | null }>();

  protected readonly locales = CARD_LOCALES;
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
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

  protected readonly lines = signal<DraftEffectLine[]>([]);
  protected readonly reason = signal('');
  private nextLineUid = 1;
  private defaultEchoTriggerPromise?: Promise<PickedFragment | null>;

  protected readonly setsOrdered = computed(() => {
    const all = this.store.sortedSets();
    return [
      ...all.filter((s) => s.origin === 'FanContent'),
      ...all.filter((s) => s.origin !== 'FanContent'),
    ];
  });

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
      mainCost: this.parseNum(this.mainCost()),
      recallCost: this.parseNum(this.recallCost()),
      forestPower: this.isHero() || this.isSpell() ? null : this.parseNum(this.forestPower()),
      mountainPower: this.isHero() || this.isSpell() ? null : this.parseNum(this.mountainPower()),
      oceanPower: this.isHero() || this.isSpell() ? null : this.parseNum(this.oceanPower()),
      reserve: this.isHero() ? this.parseNum(this.reserve()) : null,
      permanent: this.isHero() ? this.parseNum(this.permanent()) : null,
      artConfig: { ...DEFAULT_ART_CONFIG },
      setLogoUrl: this.store.setLogoUrl(this.store.setByRef(this.setReference())),
    };
  });

  constructor() {
    const firstSet = this.setsOrdered()[0]?.reference ?? '';
    if (firstSet) {
      this.setReference.set(firstSet);
      void this.refreshNextNumber();
    }
  }

  protected async onSetOrFactionChange(setRef?: string, factionRef?: string): Promise<void> {
    if (setRef !== undefined) this.setReference.set(setRef);
    if (factionRef !== undefined) this.factionReference.set(factionRef);
    await this.refreshNextNumber();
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

  protected readonly hasEchoLine = computed(() => this.lines().some((l) => l.slot === 'ECHO_EFFECT'));
  protected readonly echoLimitTitle = $localize`:@@effects.echoLimitHint:Une carte ne peut avoir qu’un seul effet de soutien.`;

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

  protected addLine(slot: 'MAIN_EFFECT' | 'ECHO_EFFECT'): void {
    if (slot === 'ECHO_EFFECT' && this.hasEchoLine()) return;
    const uid = this.nextLineUid++;
    this.lines.update((cur) => [
      ...cur,
      { uid, slot, trigger: null, condition: null, output: null },
    ]);
    if (slot === 'ECHO_EFFECT') {
      void this.loadDefaultEchoTrigger().then((trig) => {
        if (!trig) return;
        this.lines.update((cur) =>
          cur.map((l) => (l.uid === uid && l.slot === 'ECHO_EFFECT' && !l.trigger ? { ...l, trigger: trig } : l)),
        );
      });
    }
  }

  protected setLineFragment(uid: number, part: 'trigger' | 'condition' | 'output', val: PickedFragment | null): void {
    this.lines.update((cur) => cur.map((l) => (l.uid === uid ? { ...l, [part]: val } : l)));
  }

  protected moveLine(index: number, delta: -1 | 1): void {
    this.lines.update((cur) => {
      const next = [...cur];
      const target = index + delta;
      if (target < 0 || target >= next.length) return cur;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  protected removeLine(uid: number): void {
    this.lines.update((cur) => cur.filter((l) => l.uid !== uid));
  }

  protected refLabel(entry: { reference: string; name?: Record<string, string> }): string {
    return localizedValue(entry.name, this.store.uiLang()) || entry.reference;
  }

  protected async submit(publish: boolean): Promise<void> {
    if (this.saving()) return;
    const enName = (this.names()['en_US'] ?? '').trim();
    if (!enName) {
      this.error.set($localize`:@@create.errEnName:Le nom anglais (en_US) est obligatoire.`);
      return;
    }
    if (!this.setReference()) {
      this.error.set($localize`:@@create.errSet:Veuillez choisir une extension.`);
      return;
    }

    const linesPayload: EffectLineInput[] = [];
    for (const l of this.lines()) {
      if (!l.trigger && !l.condition && !l.output) continue;
      if (l.slot === 'ECHO_EFFECT' && !isValidEchoLine(l)) {
        this.error.set(
          $localize`:@@forge.echoTriggerRequired:Une capacité de Soutien / Écho nécessite un déclencheur Écho ({D} ou {I}).`,
        );
        return;
      }
      linesPayload.push({
        triggerId: l.trigger?.id ?? null,
        conditionId: l.condition?.id ?? null,
        effectId: l.output?.id ?? null,
        slot: l.slot,
      });
    }

    const cleanDict = (src: Record<string, string>): Record<string, string> => {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(src)) {
        const t = v.trim();
        if (t) out[k] = t;
      }
      return out;
    };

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
          mainCost: this.parseNum(this.mainCost()),
          recallCost: this.parseNum(this.recallCost()),
          forestPower: this.isHero() || this.isSpell() ? null : this.parseNum(this.forestPower()),
          mountainPower: this.isHero() || this.isSpell() ? null : this.parseNum(this.mountainPower()),
          oceanPower: this.isHero() || this.isSpell() ? null : this.parseNum(this.oceanPower()),
          reserve: this.isHero() ? this.parseNum(this.reserve()) : null,
          permanent: this.isHero() ? this.parseNum(this.permanent()) : null,
          lines: linesPayload,
        },
        reason: this.reason().trim() || null,
      });
      this.toast.show($localize`:@@create.success:Carte créée : ${res.print?.reference ?? res.family.id}:ref:.`);
      this.created.emit({ familyId: res.family.id, printRef: res.print?.reference ?? null });
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.saving.set(false);
    }
  }

  private async refreshNextNumber(): Promise<void> {
    const s = this.setReference();
    const f = this.factionReference();
    if (!s || !f) return;
    try {
      const res = await this.api.getNextNumber(s, f);
      this.numberFormatted.set(res.formatted);
      this.usedNumbers.set(res.usedNumbers ?? []);
    } catch {
      // keep manual number
    }
  }

  private parseNum(raw: string): number | null {
    const t = raw.trim();
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) ? Math.trunc(n) : null;
  }
}
