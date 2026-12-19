import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { gemSrc } from '../../../core/assets';
import { AuthService } from '../../../core/auth/auth.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { cardLocale } from '../../../core/i18n/locale.service';
import { AcButton } from '../../../ui/buttons';
import { AcCheckbox, AcTextValue } from '../../../ui/fields';
import { AcIcon } from '../../../ui/icon';
import { FACTIONS, factionName } from '../../../ui/metier/factions';
import { AcOverlayService } from '../../../ui/overlay';
import { openCardZoom } from '../../shared/card-zoom/card-zoom.overlay';
import { canRank } from '../../shared/domain/alt-art-defaults';
import { cardImageUrl } from '../../shared/domain/card-art';
import { RARITY_OPTIONS, TYPE_OPTIONS, cardTypeCodes, rarityLabel, typeOptionsFor } from '../../shared/domain/card-filters';
import {
  OwnershipApiService,
  familyKey,
  formatAltArtConflict,
  type AltArtFamily,
  type AltArtOptions,
} from '../../shared/domain/ownership-api.service';
import { OwnershipSubnav } from '../ownership-subnav/ownership-subnav';

const COST_VALUES = [0, 1, 2, 3, 4, 5, 6] as const;

const CARD_TYPE_LABELS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(TYPE_OPTIONS.map((t) => [t.value, t.label])),
  PERMANENT: $localize`:@@core.deckGroup.permanent:Permanent`,
  TOKEN: $localize`:@@altArts.typeToken:Jeton`,
  TOKEN_LANDMARK_PERMANENT: $localize`:@@altArts.typeTokenLandmark:Jeton Repère`,
  TOKEN_MANA: $localize`:@@deck.play.mana:Mana`,
};

@Component({
  selector: 'app-alt-arts-page',
  imports: [AcButton, AcCheckbox, AcIcon, AcTextValue, OwnershipSubnav],
  templateUrl: './alt-arts.page.html',
  styleUrl: './alt-arts.page.scss',
})
export class AltArtsPage {
  protected readonly auth = inject(AuthService);
  private readonly ownership = inject(OwnershipApiService);
  private readonly features = inject(FeatureAccess);
  private readonly overlay = inject(AcOverlayService);
  private readonly destroyRef = inject(DestroyRef);

  private searchToken = 0;
  private resetToken = 0;
  private rawOffset = 0;
  private submittedName = '';
  private readonly savedRefs = new Map<string, string[]>();
  private readonly latestSlotsByFamily = new Map<string, string[]>();
  private readonly savingFamilies = new Set<string>();
  private readonly pendingFamilies = new Set<string>();

  protected readonly isLoggedIn = this.auth.isLoggedIn;
  protected readonly ownedEnabled = computed(() => this.features.canUse('ownership', 'ownership'));
  protected readonly familyKey = familyKey;
  protected readonly gemSrc = gemSrc;

  protected readonly factions = FACTIONS;
  protected readonly typeOptions = typeOptionsFor(true);
  protected readonly rarityOptions = RARITY_OPTIONS;
  protected readonly costValues = COST_VALUES;

  protected readonly nameQuery = signal('');
  protected readonly selectedFactions = signal<string[]>([]);
  protected readonly selectedTypes = signal<string[]>([]);
  protected readonly selectedRarities = signal<string[]>([]);
  protected readonly selectedCost = signal<number | null>(null);
  protected readonly hideNonChoices = signal(true);

  protected readonly loading = signal(false);
  protected readonly loadingMore = signal(false);
  protected readonly hasMore = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly authExpired = signal(false);
  protected readonly familyErrors = signal<Record<string, string>>({});
  protected readonly families = signal<AltArtFamily[]>([]);
  protected readonly optionsMap = signal<Record<string, AltArtOptions>>({});

  protected readonly searchPh = $localize`:@@altArts.searchPh:Rechercher par nom…`;
  protected readonly hideLabel = $localize`:@@altArts.hideNonChoices:Masquer les non-choix`;
  protected readonly tokenSelectedLabel = $localize`:@@altArts.tokenSelected:Choisie`;
  protected readonly tokenSelectLabel = $localize`:@@altArts.tokenSelect:Choisir`;
  protected readonly factionLabel = $localize`:@@search.filters.faction:Faction`;
  protected readonly typeLabel = $localize`:@@search.filters.type:Type`;
  protected readonly rarityLabel = $localize`:@@search.filters.rarity:Rareté`;
  protected readonly costLabel = $localize`:@@altArts.filterCost:Coût en mana`;

  constructor() {
    effect(() => {
      const enabled = this.ownedEnabled();
      const loggedIn = this.isLoggedIn();
      const user = loggedIn ? (this.auth.username?.() ?? '') : null;
      if (!enabled || !loggedIn || user === null) {
        untracked(() => {
          this.searchToken++;
          this.resetToken++;
          this.rawOffset = 0;
          this.submittedName = '';
          this.loading.set(false);
          this.loadingMore.set(false);
          this.hasMore.set(false);
          this.error.set(null);
          this.authExpired.set(false);
          this.familyErrors.set({});
          this.families.set([]);
          this.optionsMap.set({});
          this.savedRefs.clear();
          this.latestSlotsByFamily.clear();
          this.savingFamilies.clear();
          this.pendingFamilies.clear();
        });
        return;
      }
      untracked(() => {
        this.resetToken++;
        this.authExpired.set(false);
        this.savedRefs.clear();
        this.latestSlotsByFamily.clear();
        this.savingFamilies.clear();
        this.pendingFamilies.clear();
        void this.search(false);
      });
    });

    this.ownership.preferenceSaved$?.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(({ family, slotReferences }) => {
      const k = familyKey(family);
      if (this.savingFamilies.has(k) || this.pendingFamilies.has(k)) return;
      const cur = this.optionsMap()[k];
      if (!cur) return;
      const base = cur.options[0]?.reference ?? '';
      const nextSlots = slotReferences.map((reference, i) => ({
        slotIndex: i + 1,
        reference,
        isExplicitChoice: reference !== base,
      }));
      this.savedRefs.set(k, [...slotReferences]);
      this.optionsMap.update((m) => ({ ...m, [k]: { ...cur, slots: nextSlots } }));
    });

    this.destroyRef.onDestroy(() => {
      this.searchToken++;
      this.resetToken++;
      this.pendingFamilies.clear();
      this.savingFamilies.clear();
      this.latestSlotsByFamily.clear();
    });
  }

  protected onNameInput(event: Event): void {
    const el = event.target;
    if (el instanceof HTMLInputElement) this.nameQuery.set(el.value);
  }

  protected toggleFaction(code: string): void {
    this.selectedFactions.update((prev) => (prev.includes(code) ? prev.filter((x) => x !== code) : [...prev, code]));
    void this.search(false);
  }

  protected toggleType(code: string): void {
    this.selectedTypes.update((prev) => (prev.includes(code) ? prev.filter((x) => x !== code) : [...prev, code]));
    void this.search(false);
  }

  protected toggleRarity(code: string): void {
    this.selectedRarities.update((prev) => (prev.includes(code) ? prev.filter((x) => x !== code) : [...prev, code]));
    void this.search(false);
  }

  protected toggleCost(cost: number): void {
    this.selectedCost.update((cur) => (cur === cost ? null : cost));
    void this.search(false);
  }

  protected onHideToggle(next: boolean): void {
    this.hideNonChoices.set(next);
    void this.search(false);
  }

  protected submitSearch(event: Event): void {
    event.preventDefault();
    void this.search(false);
  }

  protected async search(append: boolean): Promise<void> {
    if (this.destroyRef.destroyed) return;
    if (append) {
      if (this.loading() || this.loadingMore()) return;
      this.loadingMore.set(true);
      this.error.set(null);
    } else {
      this.loading.set(true);
      this.error.set(null);
      this.familyErrors.set({});
      this.submittedName = this.nameQuery();
      this.rawOffset = 0;
    }
    const token = ++this.searchToken;
    const queryName = this.submittedName;
    const skip = append ? this.rawOffset : 0;
    try {
      const res = await firstValueFrom(
        this.ownership.searchAltArts({
          name: queryName,
          hideNonChoices: this.hideNonChoices(),
          skip,
          factions: this.selectedFactions(),
          cardTypes: cardTypeCodes(this.selectedTypes(), { includeLegacyPermanent: true }),
          rarities: this.selectedRarities(),
          cost: this.selectedCost(),
        }),
      );
      if (token !== this.searchToken || this.destroyRef.destroyed) return;
      this.rawOffset = skip + res.families.length;
      if (append) {
        this.families.update((prev) => {
          const seen = new Set(prev.map((item) => familyKey(item)));
          const added = res.families.filter((item) => {
            const k = familyKey(item);
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
          });
          return added.length ? [...prev, ...added] : prev;
        });
        this.optionsMap.update((prev) => ({ ...res.options, ...prev }));
        for (const [k, optData] of Object.entries(res.options)) {
          if (!this.savedRefs.has(k) && !this.savingFamilies.has(k)) {
            this.savedRefs.set(k, optData.slots.map((s) => s.reference));
          }
        }
      } else {
        const prevOptions = this.optionsMap();
        const mergedOptions: Record<string, AltArtOptions> = { ...res.options };
        for (const key of Array.from(this.savedRefs.keys())) {
          if (!this.savingFamilies.has(key) && !this.pendingFamilies.has(key)) {
            this.savedRefs.delete(key);
          }
        }
        for (const [k, optData] of Object.entries(res.options)) {
          if (this.savingFamilies.has(k) || this.pendingFamilies.has(k)) {
            const optimistic = prevOptions[k];
            if (optimistic) mergedOptions[k] = optimistic;
          } else {
            this.savedRefs.set(k, optData.slots.map((s) => s.reference));
          }
        }
        this.families.set(res.families);
        this.optionsMap.set(mergedOptions);
      }
      this.hasMore.set(Boolean(res.hasMore) && res.families.length > 0);
    } catch (err: unknown) {
      if (token === this.searchToken && !this.destroyRef.destroyed) {
        if (err instanceof HttpErrorResponse && err.status === 401) {
          this.authExpired.set(true);
        } else {
          this.error.set($localize`:@@altArts.loadError:Impossible de charger les illustrations alternatives.`);
        }
      }
    } finally {
      if (token === this.searchToken && !this.destroyRef.destroyed) {
        this.loading.set(false);
        this.loadingMore.set(false);
      }
    }
  }

  protected dataOf(f: AltArtFamily): AltArtOptions | null {
    return this.optionsMap()[familyKey(f)] ?? null;
  }

  protected familyErrorOf(f: AltArtFamily): string | null {
    return this.familyErrors()[familyKey(f)] ?? null;
  }

  protected familyMeta(f: AltArtFamily): string {
    const typeText = f.cardType ? (CARD_TYPE_LABELS[f.cardType] ?? f.cardType) : '';
    const factionText = f.faction ? (factionName(f.faction) || f.faction) : '';
    const rarityText = f.rarity ? rarityLabel(f.rarity) : '';
    return [typeText, factionText, rarityText].filter(Boolean).join(' · ');
  }

  protected ownedLabel(qty: number | null): string {
    if (qty === null) return $localize`:@@altArts.unlimited:Illimitée`;
    if (qty === 0) return $localize`:@@editor.altArtPicker.notOwned:Non possédée`;
    if (qty === 1) return $localize`:@@editor.altArtPicker.ownedOne:1 possédée`;
    return $localize`:@@editor.altArtPicker.ownedMany:${qty}:n: possédées`;
  }

  protected imgOf(ref: string): string {
    return cardImageUrl(ref, cardLocale());
  }

  protected readonly disabledSlotKeys = computed<ReadonlySet<string>>(() => {
    const out = new Set<string>();
    const map = this.optionsMap();
    for (const f of this.families()) {
      const fk = familyKey(f);
      const optData = map[fk];
      if (!optData) continue;
      const slotRefs = optData.slots.map((s) => s.reference);
      for (const opt of optData.options) {
        for (let rank = 0; rank < optData.slots.length; rank++) {
          const slot = optData.slots[rank];
          if (slot.reference === opt.reference) continue;
          if (!canRank({ family: f, options: optData }, slotRefs, rank, opt.reference)) {
            out.add(`${fk}|${opt.reference}|${slot.slotIndex}`);
          }
        }
      }
    }
    return out;
  });

  protected isSlotDisabled(
    f: AltArtFamily,
    optData: AltArtOptions,
    opt: AltArtOptions['options'][number],
    slot: AltArtOptions['slots'][number],
  ): boolean {
    if (slot.reference === opt.reference) return false;
    return this.disabledSlotKeys().has(`${familyKey(f)}|${opt.reference}|${slot.slotIndex}`);
  }

  protected groupLabel(illustrationNum: number, single = false): string {
    if (single) return $localize`:@@altArt.tile:Illustration ${illustrationNum}:n:`;
    return $localize`:@@altArts.illusGroup:Cartes de Illustration ${illustrationNum}:n:`;
  }

  protected cardSlotLabel(slotIndex: number): string {
    if (slotIndex === 1) return $localize`:@@altArts.card1:1ère carte`;
    if (slotIndex === 2) return $localize`:@@altArts.card2:2ème carte`;
    if (slotIndex === 3) return $localize`:@@altArts.card3:3ème carte`;
    return $localize`:@@altArts.cardN:${slotIndex}:n:ème carte`;
  }

  protected zoomIllusLabel(illustrationNum: number): string {
    return $localize`:@@altArts.zoomIllus:Agrandir Illustration ${illustrationNum}:n:`;
  }

  protected zoomFanLabel(slot: AltArtOptions['slots'][number], optData: AltArtOptions): string {
    const idx = optData.options.findIndex((o) => o.reference === slot.reference);
    const n = idx >= 0 ? idx + 1 : 1;
    if (optData.slots.length === 1) {
      return this.zoomIllusLabel(n);
    }
    const slotLabel = this.cardSlotLabel(slot.slotIndex);
    return $localize`:@@altArts.zoomCardIllus:Agrandir ${slotLabel}:slot: : Illustration ${n}:n:`;
  }

  protected openZoom(ref: string, name?: string): void {
    openCardZoom(this.overlay, { card: { reference: ref, name } });
  }

  protected pickSlot(f: AltArtFamily, slotIndex: number, reference: string): void {
    const k = familyKey(f);
    const cur = this.optionsMap()[k];
    if (!cur) return;
    const currentSlot = cur.slots.find((s) => s.slotIndex === slotIndex);
    if (!currentSlot || currentSlot.reference === reference) return;

    if (!this.savedRefs.has(k)) {
      this.savedRefs.set(k, cur.slots.map((s) => s.reference));
    }

    const nextSlots = cur.slots
      .map((s) => (s.slotIndex === slotIndex ? { ...s, reference } : s))
      .sort((a, b) => a.slotIndex - b.slotIndex);

    this.familyErrors.update((errs) => {
      if (!(k in errs)) return errs;
      const next = { ...errs };
      delete next[k];
      return next;
    });
    this.optionsMap.update((m) => ({ ...m, [k]: { ...cur, slots: nextSlots } }));
    this.latestSlotsByFamily.set(
      k,
      nextSlots.map((s) => s.reference),
    );

    void this.enqueueSave(f, k);
  }

  private async enqueueSave(f: AltArtFamily, k: string): Promise<void> {
    if (this.destroyRef.destroyed) return;
    if (this.savingFamilies.has(k)) {
      this.pendingFamilies.add(k);
      return;
    }
    this.savingFamilies.add(k);
    const gen = this.resetToken;
    let lastErr: unknown;

    try {
      do {
        this.pendingFamilies.delete(k);
        if (gen !== this.resetToken || this.destroyRef.destroyed) return;
        const currentData = this.optionsMap()[k];
        const refs = currentData ? currentData.slots.map((s) => s.reference) : this.latestSlotsByFamily.get(k);
        if (!refs) return;
        try {
          await firstValueFrom(this.ownership.setAltArtPreference(f, refs));
          if (gen !== this.resetToken || this.destroyRef.destroyed) return;
          this.savedRefs.set(k, refs);
          lastErr = null;
        } catch (err: unknown) {
          if (gen !== this.resetToken || this.destroyRef.destroyed) return;
          lastErr = err;
        }
      } while (this.pendingFamilies.has(k) && gen === this.resetToken && !this.destroyRef.destroyed);
    } finally {
      if (gen === this.resetToken && !this.destroyRef.destroyed) {
        this.savingFamilies.delete(k);
        this.latestSlotsByFamily.delete(k);
      }
    }

    if (lastErr && gen === this.resetToken && !this.destroyRef.destroyed) {
      if (lastErr instanceof HttpErrorResponse && lastErr.status === 401) {
        this.authExpired.set(true);
      }
      const confirmed = this.savedRefs.get(k);
      if (confirmed) {
        this.optionsMap.update((m) => {
          const cur = m[k];
          if (!cur) return m;
          return {
            ...m,
            [k]: {
              ...cur,
              slots: cur.slots.map((s, i) => ({ ...s, reference: confirmed[i] ?? s.reference })),
            },
          };
        });
      }
      const baseMsg = $localize`:@@altArts.saveError:Impossible d'enregistrer votre choix.`;
      const conflict = formatAltArtConflict(lastErr);
      this.familyErrors.update((errs) => ({ ...errs, [k]: conflict ? `${baseMsg} ${conflict}` : baseMsg }));
    }
  }
}
