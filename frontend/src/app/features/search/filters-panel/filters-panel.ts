import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, model, output, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { debounceTime, distinctUntilChanged, map, of, switchMap } from 'rxjs';
import { uiLocale } from '../../../core/i18n/locale.service';
import { subtypeFacetParams } from '../../shared/domain/subtype-facets';
import { SUPPORT_TITLE, ZERO_POWER_LABEL, emptySupport, hasEffectCriteria, isAccountSource, rarityOptionsFor, newEffectBlock, newEffectId, parseCostExpression, setsFor, supportsArtists, supportsTextSearch, supportsZeroPower, typeOptionsFor, withRarities, type AltArtsMode, type CardSource, type CostRelation, type EffectBlock, type OutOfFactionMode, type SearchFilters } from '../../shared/domain/card-filters';
import { CardCatalogService, type EffectSlot } from '../../shared/domain/card-catalog.service';
import { PROMO_SETS, SUBTYPES, termLabel } from '../../shared/domain/card-vocabulary';
import { uniquesForbidden } from '../../shared/domain/format-rules';
import { FormatsService } from '../../shared/domain/formats.service';
import { formatInfo } from '../../shared/domain/formats';
import { biomeIconSrc } from '../../../core/assets';
import { ICONS } from '../../shared/domain/card-text';
import type { DeckFormat } from '../../shared/domain/models';
import { AcButton } from '../../../ui/buttons';
import { effectTitle } from '../effect-editor/effect-editor.overlay';
import { AcChip, AcIconToggleGroup, AcLogicDivider } from '../../../ui/chips';
import { AcFilterSection } from '../../../ui/containers';
import { AcCombobox, AcInput, AcSegmented, AcSelect, type ComboOption } from '../../../ui/fields';
import { AcIcon } from '../../../ui/icon';
import { AcEffectSummary, AcExtensionTile, FACTIONS } from '../../../ui/metier';

/** Filter controls shared by the desktop aside and the mobile « Filtres » sheet. */
@Component({
  selector: 'app-filters-panel',
  imports: [NgTemplateOutlet, AcInput, AcCombobox, AcSelect, AcFilterSection, AcExtensionTile, AcIconToggleGroup, AcChip, AcSegmented, AcEffectSummary, AcLogicDivider, AcButton, AcIcon],
  host: { '[class.sheet]': "mode() === 'sheet'" },
  templateUrl: './filters-panel.html',
  styleUrl: './filters-panel.scss',
})
export class FiltersPanel {
  private readonly catalog = inject(CardCatalogService);
  private readonly formats = inject(FormatsService);
  readonly source = input<CardSource>('all');
  readonly mode = input<'aside' | 'sheet'>('aside');
  /** Overrides whether the name input is shown inside the panel (defaults to true in `aside`, false in `sheet`). */
  readonly showNameSearch = input<boolean | null>(null);
  protected readonly showName = computed(() => this.showNameSearch() ?? this.mode() === 'aside');
  /** Editor: the deck's format, for the « légales » filter of the account tabs. */
  readonly format = input<DeckFormat | null>(null);
  /** Card browser only: the editor locks the faction to the hero's. */
  readonly factionFilter = input(false);
  /** Editor: the hero's faction the search is locked to (the subtypes offered are counted in it). */
  readonly faction = input<string | null>(null);
  readonly value = model.required<SearchFilters>();
  /** Opens the effect editor on a main effect (its index) or on the support effect. */
  readonly editEffect = output<EffectSlot>();
  protected readonly supportTitle = SUPPORT_TITLE;
  protected readonly emptySupport = emptySupport;
  protected readonly hasSupport = computed(() => hasEffectCriteria(this.value().support));

  protected readonly rarities = computed(() => rarityOptionsFor().map((r) => ({ value: r.value, icon: r.icon, label: r.label, short: r.short })));
  protected readonly legalFilter = computed(() => isAccountSource(this.source()));
  protected readonly legalLabel = computed(() => $localize`:@@search.filters.legalOnly:Légales en ${formatInfo(this.format()).label}:format:`);
  /** Heroes, tokens and mana in the card browser too (`factionFilter`: the card browser). */
  protected readonly types = computed(() => typeOptionsFor(this.factionFilter()));
  protected readonly zeroPower = computed(() => supportsZeroPower(this.source()));
  protected readonly zeroPowerLabel = ZERO_POWER_LABEL;
  /** In the cost fields: the hand and reserve symbols (`alteredicons`, as the site's search). */
  protected readonly glyphs = { hand: ICONS['H'].glyph, reserve: ICONS['R'].glyph };
  /** In the power fields: the terrains. */
  protected readonly biomes = {
    forest: biomeIconSrc('F'),
    mountain: biomeIconSrc('M'),
    ocean: biomeIconSrc('O'),
  };
  protected readonly factions = FACTIONS;
  protected readonly environments = [
    { value: 'all' as const, label: $localize`:@@search.filters.allFormats:Tous les formats` },
    { value: 'frontier' as const, label: 'Frontier' },
  ];
  protected readonly supportsEffects = computed(() => this.source() === 'all' && this.catalog.supportsUnified);
  protected readonly costRelations: { value: CostRelation; label: string }[] = [
    { value: '', label: $localize`:@@search.filters.costRelation.any:Gestion des coûts` },
    { value: 'eq', label: $localize`:@@search.filters.costRelation.eq:Main = Réserve` },
    { value: 'main_gt', label: $localize`:@@search.filters.costRelation.mainGt:Main > Réserve` },
    { value: 'recall_gt', label: $localize`:@@search.filters.costRelation.recallGt:Réserve > Main` },
  ];
  /** Editor on unified search: warn when UNIQUE is active in a No-Unique format (`nuc`, `singleton_nuc`). */
  protected readonly uniqueFormatWarning = computed<string | null>(() => {
    if (this.factionFilter() || this.source() !== 'all') return null;
    const fmt = this.format();
    if (!fmt || !this.value().rarities.includes('UNIQUE')) return null;
    const rules = this.formats.rulesFor(fmt);
    const forbidden = rules ? uniquesForbidden(rules) : fmt === 'nuc' || fmt === 'singleton_nuc';
    if (!forbidden) return null;
    const label = formatInfo(fmt).label;
    return $localize`:@@core.rules.noUniques:Cartes uniques interdites en ${label}:format:`;
  });
  protected readonly labels = {
    none: $localize`:@@search.filters.none:Aucune`,
    all: $localize`:@@search.filters.all:Toutes`,
  };
  protected readonly sets = computed(() => setsFor());
  /** Favoris: the site filters them by faction, set and rarity only (« légales », another faction in the editor); no other field. */
  protected readonly limited = computed(() => this.source() === 'favorites');
  protected readonly supportsCostAndEffect = computed(() => !isAccountSource(this.source()));
  /**
   * Alt-art / promo print filter: card browser (`/pages/cards`) and digital ownership (`owned`, where every card is
   * owned). In the deckbuilder's `all` tab, a card's standard print stands for its family and alt arts are chosen via
   * the brush.
   */
  protected readonly supportsAltArts = computed(() => (this.source() === 'all' && this.factionFilter()) || this.source() === 'owned');
  /** Search in the card's text, under the name field. */
  protected readonly textSearch = computed(() => supportsTextSearch(this.source()));
  protected readonly altArtsModes: { value: AltArtsMode; label: string }[] = [
    { value: 'off', label: $localize`:@@search.filters.prints.standard:Standard` },
    { value: 'with', label: $localize`:@@search.filters.prints.with:Toutes` },
    { value: 'only', label: $localize`:@@search.filters.prints.only:Alt arts` },
  ];
  protected readonly outOfFactionModes: { value: OutOfFactionMode; label: string }[] = [
    { value: 'yes', label: $localize`:@@search.filters.outOfFaction.yes:Oui` },
    { value: 'all', label: $localize`:@@search.filters.outOfFaction.all:Toutes` },
    { value: 'no', label: $localize`:@@search.filters.outOfFaction.no:Non` },
  ];
  protected readonly allSets = computed(() => this.sets().map((s) => s.reference));
  protected readonly advancedOpen = signal(false);
  protected readonly mainInvalid = computed(() => parseCostExpression(this.value().mainCost) === null);
  protected readonly recallInvalid = computed(() => parseCostExpression(this.value().recallCost) === null);
  protected readonly powerInvalid = computed(() => {
    const v = this.value();
    return { forest: parseCostExpression(v.forestPower) === null, mountain: parseCostExpression(v.mountainPower) === null, ocean: parseCostExpression(v.oceanPower) === null };
  });
  /** Every subtype (`id`: index in `SUBTYPES`), as shown once picked: name alone. */
  protected readonly allSubtypes: ComboOption[] = SUBTYPES.map((k, id) => ({ id, text: termLabel(k) }));
  /**
   * Cards per subtype with the other filters (`/api/v2/search/facets`), « Toutes les cartes » and « Uniques »; `null`
   * elsewhere, while it loads the first time, or when the API cannot count. Asked again once the filters stay still.
   */
  private readonly facets = toSignal(
    toObservable(computed(() => subtypeFacetParams(this.source(), this.value(), this.faction(), this.factionFilter()))).pipe(
      map((params) => ({ params, key: params?.toString() ?? '' })),
      distinctUntilChanged((a, b) => a.key === b.key),
      debounceTime(250),
      switchMap(({ params }) => (params ? this.catalog.subtypeFacets(params) : of(null))),
    ),
    { initialValue: null },
  );
  /**
   * The subtypes offered: those still giving cards, with their count (« Mage · 10 »), and the ones picked (to untick
   * them, even at 0); every subtype when there is no count.
   */
  protected readonly subtypeOptions = computed<ComboOption[]>(() => {
    const facets = this.facets();
    if (!facets) return this.allSubtypes;
    const picked = new Set(this.value().subtypes);
    const fmt = new Intl.NumberFormat(uiLocale());
    return SUBTYPES.flatMap((k, id) => {
      const n = facets[k.code] ?? 0;
      if (!n && !picked.has(k.code)) return [];
      const text = `${termLabel(k)} · ${fmt.format(n)}`;
      // The same object while the count holds: the list (CDK listbox) keeps its checked options by reference.
      let option = this.countedSubtypes.get(id);
      if (!option || option.text !== text) {
        option = { id, text };
        this.countedSubtypes.set(id, option);
      }
      return [option];
    });
  });
  private readonly countedSubtypes = new Map<number, ComboOption>();
  /** Every promo edition (`id`: index in `PROMO_SETS`), allocated once so CDK listbox keeps stable references. */
  private readonly allPromos: ComboOption[] = PROMO_SETS.map((p, id) => ({ id, text: termLabel(p) }));
  /** Promo editions of the chosen sets (`id`: index in `PROMO_SETS`). */
  protected readonly promoOptions = computed<ComboOption[]>(() => {
    const sets = this.value().sets;
    return this.allPromos.filter((_, id) => sets.includes(PROMO_SETS[id].parent));
  });
  protected readonly pickedPromos = computed(() => {
    const offered = new Set(this.promoOptions().map((o) => o.id));
    return this.value()
      .promoSets.map((code) => this.allPromos[PROMO_SETS.findIndex((p) => p.code === code)])
      .filter((o): o is ComboOption => !!o && offered.has(o.id));
  });
  /** Every artist of the catalog (empty until the search API lists them: no field). */
  private readonly artists = toSignal(this.catalog.artists(), { initialValue: [] as string[] });
  protected readonly artistOptions = computed<ComboOption[]>(() => (supportsArtists(this.source()) ? this.artists().map((text, id) => ({ id, text })) : []));
  protected readonly pickedArtists = computed(() => this.artistOptions().filter((o) => this.value().artists.includes(o.text)));
  protected readonly hasAdvanced = computed(() => !this.limited() || !this.factionFilter());

  protected picked(codes: string[]): ComboOption[] {
    return codes.map((c) => this.allSubtypes[SUBTYPES.findIndex((t) => t.code === c)]).filter((o): o is ComboOption => !!o);
  }

  protected codes(values: ComboOption[]): string[] {
    return values.map((v) => SUBTYPES[v.id]?.code).filter((c): c is string => !!c);
  }

  protected artistNames(values: ComboOption[]): string[] {
    return values.map((v) => v.text);
  }

  /**
   * « Toutes » (every printing) or « Alt arts » (the alt arts alone): the promo editions of the chosen sets join the search
   * (as on the site), all of them until some are picked; « Standard »: back to the standard prints.
   */
  protected setAltArts(mode: AltArtsMode): void {
    this.set({ altArts: mode, promoSets: mode === 'off' ? [] : this.value().promoSets });
  }

  protected setPromos(values: ComboOption[]): void {
    this.set({ promoSets: values.map((v) => PROMO_SETS[v.id]?.code).filter((c): c is string => !!c) });
  }


  protected effectTitle(index: number): string {
    return effectTitle(index);
  }

  set(partial: Partial<SearchFilters>): void {
    this.value.set({ ...this.value(), ...partial });
  }

  protected setCostRelation(value: string): void {
    this.set({ costRelation: value === 'eq' || value === 'main_gt' || value === 'recall_gt' ? value : '' });
  }

  protected toggleNoEffect(on: boolean): void {
    if (on) {
      this.set({ noEffect: true, effects: [], support: emptySupport() });
    } else {
      this.set({ noEffect: false });
    }
  }

  protected openSupportEditor(): void {
    if (this.value().noEffect) this.set({ noEffect: false });
    this.editEffect.emit('support');
  }

  setRarities(rarities: string[]): void {
    this.value.set(withRarities(this.value(), rarities));
  }

  setSets(nextSets: string[]): void {
    const allowed = new Set(PROMO_SETS.filter((p) => nextSets.includes(p.parent)).map((p) => p.code));
    const promoSets = this.value().promoSets.filter((code) => allowed.has(code));
    this.set({ sets: nextSets, promoSets });
  }

  toggleSet(ref: string, on: boolean): void {
    const cur = this.value().sets.filter((s) => s !== ref);
    this.setSets(on ? [...cur, ref] : cur);
  }

  toggleFaction(code: string, on: boolean): void {
    const cur = this.value().factions.filter((f) => f !== code);
    this.set({ factions: on ? [...cur, code] : cur });
  }

  toggleOtherFaction(code: string, on: boolean): void {
    const cur = this.value().otherFactions.filter((f) => f !== code);
    this.set({ otherFactions: on ? [...cur, code] : cur });
  }

  toggleType(t: string, on: boolean): void {
    const cur = this.value().types.filter((x) => x !== t);
    this.set({ types: on ? [...cur, t] : cur });
  }

  addEffect(): void {
    const effects: EffectBlock[] = [...this.value().effects, newEffectBlock()];
    this.set({ effects, ...(this.value().noEffect ? { noEffect: false } : {}) });
    this.editEffect.emit(effects.length - 1);
  }

  /** A copy of effect `i` right after it, with its own id. */
  duplicateEffect(i: number): void {
    const effects = [...this.value().effects];
    effects.splice(i + 1, 0, { ...effects[i], id: newEffectId() });
    this.set({ effects });
  }

  removeEffect(i: number): void {
    this.set({ effects: this.value().effects.filter((_, idx) => idx !== i) });
  }
}
