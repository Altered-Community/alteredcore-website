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
import { PROMO_SETS, termLabel } from '../../shared/domain/card-vocabulary';
import { CollectionService } from '../../shared/domain/collection.service';
import { DecksApiService } from '../../shared/domain/decks-api.service';
import { FavoritesService } from '../../shared/domain/favorites.service';
import { allowedInFormat } from '../../shared/domain/format-rules';
import { BGA_SETS, visibleFormats } from '../../shared/domain/formats';
import { FormatsService } from '../../shared/domain/formats.service';
import { siteLocale, uiLocale } from '../../../core/i18n/locale.service';
import { localizedText, type Card, type Deck, type Locale, type Localized } from '../../shared/domain/models';
import { PageTitle } from '../../../core/router/ac-title.strategy';
import { AcButton, AcStepper } from '../../../ui/buttons';
import { AcFeatureLink } from '../../../ui/feature-link/feature-link';
import { AcIcon } from '../../../ui/icon';
import { AcCardArt, factionColor } from '../../../ui/metier';
import { AcTabs, type AcTab } from '../../../ui/nav';

@Component({
  selector: 'app-card-detail-page',
  imports: [NgTemplateOutlet, UpperCasePipe, RouterLink, AcButton, AcFeatureLink, AcIcon, AcCardArt, AcStepper, AcTabs],
  templateUrl: './card-detail.page.html',
  styleUrl: './card-detail.page.scss',
})
export class CardDetailPage {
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
  protected readonly showArtwork = signal(false);
  protected readonly activeTab = signal('general');
  protected readonly rulings = signal<CardGroupRuling[]>([]);
  protected readonly lore = signal<CardGroupLore[]>([]);
  protected readonly prints = signal<CardGroupPrint[]>([]);

  protected readonly myDecks = signal<Deck[]>([]);
  protected readonly decksLoaded = signal(false);
  protected readonly deckFilter = signal('');
  protected readonly deckBusyId = signal<string | null>(null);
  protected readonly deckAddedId = signal<string | null>(null);
  protected readonly deckError = signal<string | null>(null);

  protected readonly isLoggedIn = this.auth.isLoggedIn;
  protected readonly isUnique = computed(() => isUniqueReference(this.ref()) || (this.ref().split('_')[5] ?? '').startsWith('U'));
  protected readonly availableLangs = computed(() => (this.isUnique() ? ['en', 'fr'] : ['en', 'fr', 'de', 'it', 'es']));
  protected readonly biomeIcons = {
    forest: biomeIconSrc('F'),
    mountain: biomeIconSrc('M'),
    ocean: biomeIconSrc('O'),
  };
  protected readonly deckSearchPh = $localize`:@@cardDetail.deckSearchPh:Rechercher un deck…`;
  protected readonly mainCostLabel = $localize`:@@cardDetail.mainCost:Main`;
  protected readonly recallCostLabel = $localize`:@@cardDetail.recallCost:Réserve`;

  protected readonly cardFormats = computed(() => {
    const c = this.card();
    if (!c) return { legal: [], illegal: [] };
    const legal: { value: string; label: string; badgeTone: 'blue' | 'violet' | 'neutral' }[] = [];
    const illegal: { value: string; label: string }[] = [];
    for (const fmt of visibleFormats()) {
      const rules = this.formats.rulesFor(fmt.value);
      if (!rules) continue;
      if (allowedInFormat(c, rules)) legal.push({ value: fmt.value, label: fmt.label, badgeTone: fmt.badgeTone });
      else illegal.push({ value: fmt.value, label: fmt.label });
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
    return localizedText(c.name, this.cardLang() as Locale) || this.ref();
  });

  protected readonly renderSources = computed(() => {
    const c = this.card();
    const r = c?.reference || this.ref();
    if (!r) return null;
    const lang = this.cardLang() as Locale;
    return this.showArtwork() ? cardArtworkSources(r, lang) : cardImageSources(r, lang);
  });

  protected printSources(ref: string): string[] {
    return cardImageSources(ref, this.cardLang() as Locale);
  }

  protected readonly mainEffectLines = computed(() => {
    const raw = localizedText(this.card()?.mainEffect, this.cardLang() as Locale);
    return raw ? effectLines(raw) : [];
  });

  protected readonly echoEffectLines = computed(() => {
    const rawVal = this.card()?.echoEffect;
    const item = Array.isArray(rawVal) ? rawVal[0] : rawVal;
    const raw = localizedText(item, this.cardLang() as Locale);
    return raw ? effectLines(raw) : [];
  });

  protected readonly tabs = computed<AcTab[]>(() => {
    const list: AcTab[] = [
      { id: 'general', label: $localize`:@@cardDetail.tab.general:Général`, icon: 'info' },
      { id: 'rules', label: $localize`:@@cardDetail.tab.rules:Règles`, icon: 'book-open', count: this.rulings().length },
    ];
    if (!this.isUnique()) {
      list.push({ id: 'prints', label: $localize`:@@cardDetail.tab.prints:Éditions`, icon: 'layers', count: this.prints().length });
    }
    list.push({ id: 'lore', label: $localize`:@@cardDetail.tab.lore:Lore`, icon: 'sparkles', count: this.lore().length });
    if (this.features.canUse('rebuilder', 'decks')) {
      list.push({ id: 'deck', label: $localize`:@@cardDetail.tab.deck:Deck`, icon: 'plus' });
    }
    return list;
  });

  protected readonly filteredDecks = computed(() => {
    const q = this.deckFilter().trim().toLowerCase();
    const c = this.card();
    const fCode = c?.faction?.code;
    return this.myDecks()
      .filter((d) => {
        if (!fCode) return true;
        const heroRef = d.stats?.hero?.reference ?? d.hero?.reference ?? '';
        const df = d.hero?.faction ?? (heroRef.split('_')[3] || '');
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
      this.showArtwork.set(false);
      if (r !== this.ref()) {
        this.ref.set(r);
        void this.loadCard(r, chosen);
      } else if (r) {
        void this.loadCard(r, chosen);
      } else {
        this.loading.set(false);
        this.notFound.set(true);
      }
    });
  }

  private loadToken = 0;

  private async loadCard(reference: string, lang: string): Promise<void> {
    const token = ++this.loadToken;
    if (!/^[A-Za-z0-9_-]+$/.test(reference)) {
      this.loading.set(false);
      this.notFound.set(true);
      return;
    }
    this.loading.set(true);
    this.notFound.set(false);
    try {
      const c = await firstValueFrom(this.catalog.byReference(reference, lang));
      if (token !== this.loadToken) return;
      this.card.set(c);
      this.pageTitle.set(localizedText(c.name, lang as Locale) || reference);
      void this.loadGroupDetails(reference, token);
      if (this.isLoggedIn() && !this.decksLoaded() && this.features.canUse('rebuilder', 'decks')) {
        void this.loadMyDecks();
      }
    } catch {
      if (token === this.loadToken) this.notFound.set(true);
    } finally {
      if (token === this.loadToken) this.loading.set(false);
    }
  }

  private async loadGroupDetails(reference: string, token: number): Promise<void> {
    const details = await firstValueFrom(this.catalog.groupDetails(reference));
    if (token !== this.loadToken) return;
    this.rulings.set(details.rulings);
    this.lore.set(details.lore);
    this.prints.set(details.prints);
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
    this.showArtwork.update((v) => !v);
  }

  protected switchCardLang(lang: string): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { card_lang: lang },
      queryParamsHandling: 'merge',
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
    return rarityOptionsFor().find((r) => r.value === rarityRef)?.label ?? rarityRef;
  }

  protected setLabel(c: Card): string {
    const ref = c.set?.reference ?? '';
    if (ref) {
      const mainSet = CARD_SETS.find((s) => s.reference === ref);
      if (mainSet) return mainSet.name;
      const promoSet = PROMO_SETS.find((s) => s.code === ref);
      if (promoSet) return termLabel(promoSet);
    }
    return c.set?.name || ref;
  }

  protected setIcon(c: Card): string | null {
    return setIconClass(c.set?.reference);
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

  protected async addToDeck(deckId: string): Promise<void> {
    const cardRef = this.card()?.reference;
    if (!cardRef || this.deckBusyId()) return;
    this.deckBusyId.set(deckId);
    this.deckError.set(null);
    this.deckAddedId.set(null);
    try {
      await firstValueFrom(this.decksApi.addCardToDeck(deckId, cardRef));
      this.deckAddedId.set(deckId);
    } catch {
      this.deckError.set($localize`:@@cardDetail.deckAddErr:Impossible d'ajouter cette carte au deck.`);
    } finally {
      this.deckBusyId.set(null);
    }
  }
}
