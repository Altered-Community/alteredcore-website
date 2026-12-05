import { NgTemplateOutlet, UpperCasePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { biomeIconSrc, factionSrc, gemSrc, setIconClass } from '../../../core/assets';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { cardArtworkSources, cardImageSources, isUniqueReference } from '../../shared/domain/card-art';
import {
  CardCatalogService,
  type CardGroupLore,
  type CardGroupPrint,
  type CardGroupRuling,
} from '../../shared/domain/card-catalog.service';
import { CARD_SETS, rarityOptionsFor } from '../../shared/domain/card-filters';
import { effectLines } from '../../shared/domain/card-text';
import { PROMO_SETS, VARIATIONS, termLabel } from '../../shared/domain/card-vocabulary';
import { CollectionService } from '../../shared/domain/collection.service';
import { DecksApiService } from '../../shared/domain/decks-api.service';
import { FavoritesService } from '../../shared/domain/favorites.service';
import { cardFormatVerdict } from '../../shared/domain/format-rules';
import { BGA_SETS, formatInfo, visibleFormats } from '../../shared/domain/formats';
import { FormatsService } from '../../shared/domain/formats.service';
import { siteLocale, uiLocale } from '../../../core/i18n/locale.service';
import {
  rarityFromReference,
  type Card,
  type Deck,
  type Locale,
  type Localized,
} from '../../shared/domain/models';
import { PageTitle } from '../../../core/router/ac-title.strategy';
import { AcButton, AcStepper } from '../../../ui/buttons';
import { AcFeatureLink } from '../../../ui/feature-link/feature-link';
import { AcIcon } from '../../../ui/icon';
import { AcCardArt, AcUniqueCard, FACTIONS, factionColor } from '../../../ui/metier';
import { AcTabs, type AcTab } from '../../../ui/nav';

@Component({
  selector: 'app-card-detail-page',
  imports: [
    NgTemplateOutlet,
    UpperCasePipe,
    RouterLink,
    AcButton,
    AcFeatureLink,
    AcIcon,
    AcCardArt,
    AcUniqueCard,
    AcStepper,
    AcTabs,
  ],
  templateUrl: './card-detail.page.html',
  styleUrl: './card-detail.page.scss',
})
export class CardDetailPage {
  private static readonly NON_DECKABLE_TYPES = new Set([
    'HERO',
    'TOKEN',
    'TOKEN_LANDMARK_PERMANENT',
    'TOKEN_MANA',
    'FOILER',
  ]);

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly pageTitle = inject(PageTitle);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly bootstrap = inject(SiteBootstrapService);
  protected readonly features = inject(FeatureAccess);
  protected readonly auth = inject(AuthService);
  private readonly catalog = inject(CardCatalogService);
  protected readonly fav = inject(FavoritesService);
  protected readonly coll = inject(CollectionService);
  private readonly decksApi = inject(DecksApiService);
  private readonly formats = inject(FormatsService);

  protected readonly ref = signal('');
  protected readonly cardLang = signal('en');
  protected readonly tournamentId = signal('');
  protected readonly loading = signal(true);
  protected readonly notFound = signal(false);
  protected readonly card = signal<Card | null>(null);
  protected readonly showArt = signal(false);
  protected readonly activeTab = signal('general');
  protected readonly rulings = signal<CardGroupRuling[]>([]);
  protected readonly lore = signal<CardGroupLore[]>([]);
  protected readonly prints = signal<CardGroupPrint[]>([]);

  protected readonly myDecks = signal<Deck[]>([]);
  protected readonly decksLoaded = signal(false);
  protected readonly deckFilter = signal('');
  protected readonly deckFaction = signal('');
  protected readonly deckBusyId = signal<string | null>(null);
  protected readonly deckAddedIds = signal<ReadonlySet<string>>(new Set());
  protected readonly deckError = signal<string | null>(null);

  protected readonly factions = FACTIONS;
  protected readonly isLoggedIn = this.auth.isLoggedIn;
  protected readonly isUnique = computed(() => isUniqueReference(this.ref()) || (this.ref().split('_')[5] ?? '').startsWith('U'));
  protected readonly availableLangs = computed(() => (this.isUnique() ? ['en', 'fr'] : ['en', 'fr', 'de', 'it', 'es']));
  protected readonly biomeIcons = {
    forest: biomeIconSrc('F'),
    mountain: biomeIconSrc('M'),
    ocean: biomeIconSrc('O'),
  };
  protected readonly toggleArtLabel = $localize`:@@cardDetail.toggleArt:Afficher l'illustration / la carte`;
  protected readonly deckSearchPh = $localize`:@@cardDetail.deckSearchPh:Rechercher un deck…`;
  protected readonly mainCostLabel = $localize`:@@cardDetail.mainCost:Main`;
  protected readonly recallCostLabel = $localize`:@@cardDetail.recallCost:Réserve`;
  private readonly oofLabel = $localize`:@@cardDetail.oofRarity:Hors-faction`;

  protected readonly cardFormats = computed(() => {
    const c = this.card();
    if (!c) return { legal: [], illegal: [] };
    const legal: { value: string; label: string; badgeTone: 'blue' | 'violet' | 'neutral' }[] = [];
    const illegal: { value: string; label: string }[] = [];
    for (const fmt of visibleFormats()) {
      const rules = this.formats.rulesFor(fmt.value);
      const verdict = cardFormatVerdict(c, rules);
      if (verdict === true) legal.push({ value: fmt.value, label: fmt.label, badgeTone: fmt.badgeTone });
      else if (verdict === false) illegal.push({ value: fmt.value, label: fmt.label });
    }
    return { legal, illegal };
  });

  protected readonly bgaNotLegal = computed(() => {
    const setRef = this.card()?.set?.reference ?? '';
    return setRef !== '' && BGA_SETS[setRef] === false;
  });

  protected readonly cardName = computed(() => {
    const c = this.card();
    if (!c) return this.ref();
    return this.locField(c.name) || this.ref();
  });

  /** Projects the Unique card with strings pre-localized to `cardLang()` so `<ac-unique-card>` reacts live to language switches. */
  protected readonly uniqueRenderCard = computed<Card | null>(() => {
    const c = this.card();
    if (!c) return null;
    const lang = this.cardLang();
    const pick = (v: Localized | string | null | undefined): string => {
      if (v == null) return '';
      if (typeof v === 'string') return v;
      return v[lang] || v['en'] || Object.values(v).find((s): s is string => !!s) || '';
    };
    const pickEcho = (v: Card['echoEffect']): string | null => {
      if (!v) return null;
      const list = Array.isArray(v) ? v : [v];
      const joined = list.map((item) => pick(item)).filter(Boolean).join('  ');
      return joined || null;
    };
    return {
      ...c,
      name: pick(c.name) || c.reference,
      mainEffect: pick(c.mainEffect) || null,
      echoEffect: pickEcho(c.echoEffect),
      cardType: c.cardType ? { ...c.cardType, name: pick(c.cardType.name) || c.cardType.reference } : undefined,
      cardSubTypes: (c.cardSubTypes ?? []).map((st) => ({
        ...st,
        name: pick(st.name) || st.reference || '',
      })),
    };
  });

  protected readonly renderSources = computed(() => {
    const c = this.card();
    const r = c?.reference || this.ref();
    if (!r) return null;
    const lang = this.cardLang() as Locale;
    return this.showArt() ? cardArtworkSources(r, lang) : cardImageSources(r, lang);
  });

  protected printSources(ref: string): string[] {
    return cardImageSources(ref, this.cardLang() as Locale);
  }

  protected readonly mainEffectLines = computed(() => {
    const raw = this.locField(this.card()?.mainEffect ?? undefined);
    return raw ? effectLines(raw) : [];
  });

  protected readonly echoEffectLines = computed(() => {
    const rawVal = this.card()?.echoEffect;
    const item = Array.isArray(rawVal) ? rawVal[0] : rawVal;
    const raw = this.locField(item ?? undefined);
    return raw ? effectLines(raw) : [];
  });

  protected readonly tabs = computed<AcTab[]>(() => {
    const current = this.card();
    const list: AcTab[] = [
      { id: 'general', label: $localize`:@@cardDetail.tab.general:Général`, icon: 'info' },
      { id: 'rules', label: $localize`:@@cardDetail.tab.rules:Règles`, icon: 'book-open', count: this.rulings().length },
    ];
    if (!this.isUnique()) {
      list.push({ id: 'prints', label: $localize`:@@cardDetail.tab.prints:Éditions`, icon: 'layers', count: this.prints().length });
    }
    list.push({ id: 'lore', label: $localize`:@@cardDetail.tab.lore:Lore`, icon: 'sparkles', count: this.lore().length });
    if (this.features.canUse('rebuilder', 'decks') && (!current || this.isDeckable(current))) {
      list.push({ id: 'deck', label: $localize`:@@cardDetail.tab.deck:Deck`, icon: 'plus' });
    }
    return list;
  });

  protected readonly filteredDecks = computed(() => {
    const q = this.deckFilter().trim().toLowerCase();
    const fCode = this.deckFaction();
    return this.myDecks()
      .filter((d) => {
        if (!fCode) return true;
        const df = this.deckFactionCode(d);
        return !df || df === fCode;
      })
      .filter((d) => !q || (d.name ?? '').toLowerCase().includes(q));
  });

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const r = (params.get('ref') ?? '').trim();
      const langParam = (params.get('card_lang') ?? '').trim();
      const tId = (params.get('tournament') ?? '').trim();
      this.tournamentId.set(tId);
      const valid = r.split('_')[5]?.startsWith('U') ? ['en', 'fr'] : ['en', 'fr', 'de', 'it', 'es'];
      const chosen = valid.includes(langParam) ? langParam : valid.includes(siteLocale()) ? siteLocale() : 'en';
      this.cardLang.set(chosen);
      this.showArt.set(false);
      if (r !== this.ref()) {
        this.ref.set(r);
        this.rulings.set([]);
        this.lore.set([]);
        this.prints.set([]);
        this.deckAddedIds.set(new Set());
        this.deckError.set(null);
        this.deckFilter.set('');
        this.deckFaction.set('');
        if (r) {
          void this.loadCard(r, chosen, true);
        } else {
          this.loading.set(false);
          this.notFound.set(true);
        }
      } else if (r) {
        void this.loadCard(r, chosen, false);
      } else {
        this.loading.set(false);
        this.notFound.set(true);
      }
    });
  }

  private loadToken = 0;

  private async loadCard(reference: string, lang: string, isNewRef: boolean): Promise<void> {
    const token = ++this.loadToken;
    if (!/^[A-Za-z0-9_-]+$/.test(reference)) {
      this.loading.set(false);
      this.notFound.set(true);
      return;
    }
    if (isNewRef || !this.card()) {
      this.loading.set(true);
    }
    this.notFound.set(false);
    try {
      const c = await firstValueFrom(this.catalog.byReference(reference, lang));
      if (token !== this.loadToken) return;
      this.card.set(c);
      if (!this.isDeckable(c) && this.activeTab() === 'deck') {
        this.activeTab.set('general');
      }
      if (isNewRef || !this.deckFaction()) {
        this.deckFaction.set(c.faction?.code ?? (reference.split('_')[3] || ''));
      }
      this.pageTitle.set(this.locField(c.name) || reference);
      void this.loadGroupDetails(reference, c, lang, token);
      if (this.isDeckable(c) && this.isLoggedIn() && !this.decksLoaded() && this.features.canUse('rebuilder', 'decks')) {
        void this.loadMyDecks();
      }
    } catch {
      if (token === this.loadToken) this.notFound.set(true);
    } finally {
      if (token === this.loadToken) this.loading.set(false);
    }
  }

  private async loadGroupDetails(reference: string, card: Card, lang: string, token: number): Promise<void> {
    const name = this.locField(card.name);
    const factionCode = card.faction?.code ?? (reference.split('_')[3] || '');
    const detailsP = firstValueFrom(this.catalog.groupDetails(reference, lang)).catch(() => ({
      rulings: [] as CardGroupRuling[],
      lore: [] as CardGroupLore[],
      prints: [] as CardGroupPrint[],
    }));
    const siblingsP =
      !this.isUnique() && name
        ? firstValueFrom(this.catalog.siblingPrints(name, factionCode, lang)).catch(() => [] as CardGroupPrint[])
        : Promise.resolve([] as CardGroupPrint[]);

    const [details, siblings] = await Promise.all([detailsP, siblingsP]);
    if (token !== this.loadToken) return;
    this.rulings.set(Array.isArray(details.rulings) ? details.rulings : []);
    this.lore.set(Array.isArray(details.lore) ? details.lore : []);
    this.prints.set(siblings.length ? siblings : Array.isArray(details.prints) ? details.prints : []);
  }

  private async loadMyDecks(): Promise<void> {
    this.decksLoaded.set(true);
    try {
      const list = await firstValueFrom(this.decksApi.listAllMine());
      this.myDecks.set(list);
    } catch {
      this.myDecks.set([]);
    }
  }

  protected toggleArt(): void {
    this.showArt.update((v) => !v);
  }

  protected switchCardLang(lang: string): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { card_lang: lang },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected factionBg(code: string | undefined): string {
    return factionColor(code) ?? 'var(--ac-color-text-muted)';
  }

  protected rarityGemUrl(rarityRef: string | undefined): string | null {
    return rarityRef ? gemSrc(rarityRef) : null;
  }

  protected rarityLabel(rarityRef: string | undefined): string {
    if (!rarityRef) return '';
    return rarityOptionsFor().find((r) => r.value === rarityRef || r.short === rarityRef)?.label ?? rarityRef;
  }

  protected setLabelByCode(ref: string | undefined, fallbackName?: string): string {
    if (ref) {
      const mainSet = CARD_SETS.find((s) => s.reference === ref);
      if (mainSet) return mainSet.name;
      const promoSet = PROMO_SETS.find((s) => s.code === ref);
      if (promoSet) return termLabel(promoSet);
    }
    return fallbackName || ref || '';
  }

  protected setLabel(c: Card): string {
    return this.setLabelByCode(c.set?.reference, c.set?.name);
  }

  protected setIcon(c: Card): string | null {
    return setIconClass(c.set?.reference);
  }

  protected printSetLabel(pr: CardGroupPrint): string {
    const code = pr.cardSet?.reference || pr.set?.reference || pr.reference.split('_')[1] || '';
    return this.setLabelByCode(code, pr.cardSet?.name || pr.set?.name);
  }

  protected printRarityRef(pr: CardGroupPrint): string {
    return pr.rarity?.reference || rarityFromReference(pr.reference);
  }

  protected printRarityLabel(pr: CardGroupPrint): string {
    const base = this.rarityLabel(this.printRarityRef(pr));
    const isOof = pr.reference.split('_')[5]?.toUpperCase() === 'R2';
    return isOof ? `${base} (${this.oofLabel})` : base;
  }

  protected printVariationLabel(pr: CardGroupPrint): string {
    if (!pr.variation || pr.variation === 'standard') return '';
    const v = VARIATIONS.find((item) => item.code === pr.variation);
    return v ? termLabel(v) : pr.variation;
  }

  protected rulingDate(rule: CardGroupRuling): string {
    const raw = rule.rulingDate || rule.createdAt || '';
    return raw ? String(raw).slice(0, 10) : '';
  }

  protected loreStoryParagraphs(entry: CardGroupLore): string[] {
    if (!entry.story) return [];
    return entry.story
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
  }

  protected loreAttribution(entry: CardGroupLore): string {
    return [entry.narrator, entry.date].filter(Boolean).join(', ');
  }

  protected biomeStat(c: Card, key: 'forest' | 'mountain' | 'ocean'): string | null {
    const dp = c.displayPowers?.[key];
    if (dp !== undefined && dp !== null) {
      return String(dp).replace(/^#(.+)#$/, '$1');
    }
    const raw = key === 'forest' ? c.forestPower : key === 'mountain' ? c.mountainPower : c.oceanPower;
    return raw !== undefined && raw !== null ? String(raw) : null;
  }

  protected factionIconUrl(code: string | undefined): string | null {
    return factionSrc(code);
  }

  protected isHero(c: Card): boolean {
    return c.cardType?.reference === 'HERO';
  }

  protected isDeckable(c: Card): boolean {
    return !CardDetailPage.NON_DECKABLE_TYPES.has(c.cardType?.reference?.toUpperCase() ?? '');
  }

  protected heroLandmarkLimit(): number {
    return /_OR_85_C(_\d+)?$/.test(this.ref()) ? 3 : 2;
  }

  protected locField(val: Localized | string | undefined): string {
    if (!val) return '';
    if (typeof val === 'string') return val;
    const l = this.cardLang();
    return val[l] ?? val[uiLocale()] ?? val['en'] ?? Object.values(val).find((v): v is string => !!v) ?? '';
  }

  protected artistNames(c: Card): string {
    return (c.artists ?? [])
      .map((a) => a.name)
      .filter(Boolean)
      .join(', ');
  }

  protected toggleFav(): void {
    const c = this.card();
    if (c) this.fav.toggle(c);
  }

  protected onCollQty(qty: number): void {
    const r = this.card()?.reference;
    if (r) this.coll.set(r, qty);
  }

  protected onDeckSearch(event: Event): void {
    const el = event.target;
    if (el instanceof HTMLInputElement) this.deckFilter.set(el.value);
  }

  protected selectDeckFaction(code: string): void {
    this.deckFaction.set(code);
  }

  protected deckFactionCode(d: Deck): string {
    if (d.hero?.faction) return d.hero.faction;
    const heroRef = d.stats?.hero?.reference ?? d.hero?.reference ?? '';
    const m = /^ALT_[^_]+_[^_]+_([A-Z]{2})_/.exec(heroRef);
    return m ? m[1] : '';
  }

  protected deckHeroName(d: Deck): string {
    return d.stats?.hero?.name || d.hero?.name || '';
  }

  protected deckCardCount(d: Deck): number | null {
    return d.stats?.totalCards ?? null;
  }

  protected deckFormat(d: Deck) {
    return formatInfo(d.format);
  }

  protected isDeckAdded(deckId: string): boolean {
    return this.deckAddedIds().has(deckId);
  }

  protected async addToDeck(deckId: string): Promise<void> {
    const current = this.card();
    const cardRef = current?.reference;
    if (!current || !this.isDeckable(current) || !cardRef || this.deckBusyId() || this.deckAddedIds().has(deckId)) return;
    this.deckBusyId.set(deckId);
    this.deckError.set(null);
    try {
      await firstValueFrom(this.decksApi.addCardToDeck(deckId, cardRef));
      this.deckAddedIds.update((prev) => new Set([...prev, deckId]));
    } catch {
      this.deckError.set($localize`:@@cardDetail.deckAddErr:Impossible d'ajouter cette carte au deck.`);
    } finally {
      this.deckBusyId.set(null);
    }
  }
}
