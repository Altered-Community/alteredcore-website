import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { gemSrc } from '../../../core/assets';
import { AuthService } from '../../../core/auth/auth.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { cardLocale } from '../../../core/i18n/locale.service';
import { AcButton } from '../../../ui/buttons';
import { AcCheckbox } from '../../../ui/fields';
import { AcIcon } from '../../../ui/icon';
import { FACTIONS, factionName } from '../../../ui/metier/factions';
import { AcOverlayService } from '../../../ui/overlay';
import { openCardZoom } from '../../shared/card-zoom/card-zoom.overlay';
import { canRank } from '../../shared/domain/alt-art-defaults';
import { cardImageUrl } from '../../shared/domain/card-art';
import { RARITY_OPTIONS, TYPE_OPTIONS, UNIQUE_RARITY } from '../../shared/domain/card-filters';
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

const RARITY_LABELS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(RARITY_OPTIONS.flatMap((r) => [[r.short, r.label], [r.value, r.label]])),
  [UNIQUE_RARITY.short]: UNIQUE_RARITY.label,
  [UNIQUE_RARITY.value]: UNIQUE_RARITY.label,
};

function expandCardTypes(selected: readonly string[]): string[] {
  const out: string[] = [];
  for (const value of selected) {
    if (value === 'LANDMARK_PERMANENT') {
      out.push('LANDMARK_PERMANENT', 'PERMANENT');
    } else {
      const opt = TYPE_OPTIONS.find((t) => t.value === value);
      if (opt) out.push(...opt.codes);
      else out.push(value);
    }
  }
  return [...new Set(out)];
}

@Component({
  selector: 'app-alt-arts-page',
  imports: [AcButton, AcCheckbox, AcIcon, OwnershipSubnav],
  templateUrl: './alt-arts.page.html',
  styleUrl: './alt-arts.page.scss',
})
export class AltArtsPage implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly ownership = inject(OwnershipApiService);
  private readonly features = inject(FeatureAccess);
  private readonly overlay = inject(AcOverlayService);

  private searchToken = 0;
  private resetToken = 0;
  private readonly savedRefs = new Map<string, string[]>();
  private readonly savingFamilies = new Set<string>();
  private readonly pendingFamilies = new Set<string>();

  protected readonly isLoggedIn = this.auth.isLoggedIn;
  protected readonly ownedEnabled = computed(() => this.features.canUse('ownership', 'ownership'));
  protected readonly familyKey = familyKey;
  protected readonly gemSrc = gemSrc;

  protected readonly factions = FACTIONS;
  protected readonly typeOptions = TYPE_OPTIONS;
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

  ngOnInit(): void {
    if (!this.ownedEnabled() || !this.isLoggedIn()) return;
    void this.search(false);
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
    if (append) {
      if (this.loadingMore()) return;
      this.loadingMore.set(true);
    } else {
      this.loading.set(true);
      this.error.set(null);
      this.familyErrors.set({});
    }
    const token = ++this.searchToken;
    try {
      const res = await firstValueFrom(
        this.ownership.searchAltArts({
          name: this.nameQuery(),
          hideNonChoices: this.hideNonChoices(),
          skip: append ? this.families().length : 0,
          factions: this.selectedFactions(),
          cardTypes: expandCardTypes(this.selectedTypes()),
          rarities: this.selectedRarities(),
          cost: this.selectedCost(),
        }),
      );
      if (token !== this.searchToken) return;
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
          if (!this.savedRefs.has(k)) {
            this.savedRefs.set(k, optData.slots.map((s) => s.reference));
          }
        }
      } else {
        this.resetToken++;
        this.savedRefs.clear();
        this.savingFamilies.clear();
        this.pendingFamilies.clear();
        for (const [k, optData] of Object.entries(res.options)) {
          this.savedRefs.set(k, optData.slots.map((s) => s.reference));
        }
        this.families.set(res.families);
        this.optionsMap.set(res.options);
      }
      this.hasMore.set(res.hasMore);
    } catch (err: unknown) {
      if (token === this.searchToken) {
        if (err instanceof HttpErrorResponse && err.status === 401) {
          this.authExpired.set(true);
        } else {
          this.error.set($localize`:@@altArts.loadError:Impossible de charger les illustrations alternatives.`);
        }
      }
    } finally {
      if (token === this.searchToken) {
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
    const rarityText = f.rarity ? (RARITY_LABELS[f.rarity] ?? f.rarity) : '';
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

  protected isSlotDisabled(
    f: AltArtFamily,
    optData: AltArtOptions,
    opt: AltArtOptions['options'][number],
    slot: AltArtOptions['slots'][number],
  ): boolean {
    if (slot.reference === opt.reference) return false;
    const rank = optData.slots.indexOf(slot);
    if (rank < 0) return false;
    return !canRank(
      { family: f, options: optData },
      optData.slots.map((s) => s.reference),
      rank,
      opt.reference,
    );
  }

  protected groupLabel(illustrationNum: number): string {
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

    void this.enqueueSave(f, k);
  }

  private async enqueueSave(f: AltArtFamily, k: string): Promise<void> {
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
        const currentData = this.optionsMap()[k];
        if (!currentData || gen !== this.resetToken) return;
        const refs = currentData.slots.map((s) => s.reference);
        try {
          await firstValueFrom(this.ownership.setAltArtPreference(f, refs));
          if (gen !== this.resetToken) return;
          this.savedRefs.set(k, refs);
          lastErr = null;
        } catch (err: unknown) {
          lastErr = err;
        }
      } while (this.pendingFamilies.has(k) && gen === this.resetToken);
    } finally {
      if (gen === this.resetToken) {
        this.savingFamilies.delete(k);
      }
    }

    if (lastErr && gen === this.resetToken) {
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
