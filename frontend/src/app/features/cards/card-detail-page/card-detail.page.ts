import { DOCUMENT, NgTemplateOutlet, UpperCasePipe } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { isCardReference, isUniqueInstanceReference } from '@ac/card-renderer/cdn';
import { biomeIconSrc, factionSrc, flagIconSrc, gemSrc, setIconClass } from '../../../core/assets';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import {
  cardArtworkSources,
  cardImageSources,
  factionOfReference,
  isOutOfFactionReference,
  rarityOfReference,
  setOfReference,
  uniqueCardId,
} from '../../shared/domain/card-art';
import {
  CardCatalogService,
  type CardGroupLore,
  type CardGroupPrint,
  type CardGroupRuling,
  type FrontierSeason,
  type ReminderMode,
} from '../../shared/domain/card-catalog.service';
import { CARD_SETS, rarityOptionsFor, typeOptionOf } from '../../shared/domain/card-filters';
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
  NON_DECKABLE_TYPES,
  THREE_LANDMARK_HERO_RE,
  localizedText,
  rarityFromReference,
  type Card,
  type Deck,
  type Locale,
  type Localized,
} from '../../shared/domain/models';
import { PageTitle } from '../../../core/router/ac-title.strategy';
import { parseSearchFilter } from '../../../core/text-search';
import { AcButton, AcStepper } from '../../../ui/buttons';
import { AcToast } from '../../../ui/containers';
import { AcFeatureLink } from '../../../ui/feature-link/feature-link';
import { AcTextValue } from '../../../ui/fields';
import { AcIcon } from '../../../ui/icon';
import { AcBreakpointService } from '../../../ui/layout.services';
import {
  highlightRareEffectDiff,
  resolveRareStatDiffs,
  splitFeatCompletedEffect,
  type CardRenderData,
  type RareStatDiffs,
} from '@ac/card-renderer';
import {
  AcCardArt,
  AcRenderedCard,
  AcUniqueCard,
  CommonCardBaselineService,
  FACTIONS,
  PrintedImageAvailability,
  factionColor,
  isCommonCard,
  isRareCard,
  toCardRenderData,
} from '../../../ui/metier';
import { normalizeRarityRef, rarityOf } from '../../../ui/metier/card-models';
import { canCopyImageToClipboard, copyPngBlobToClipboard } from '../../../ui/metier/rendered-card/card-snapshot.service';
import { AcTabs, type AcTab } from '../../../ui/nav';
import { parseReminderMode, readStoredReminderMode, writeStoredReminderMode } from './card-detail-format';

@Component({
  selector: 'app-card-detail-page',
  imports: [
    NgTemplateOutlet,
    UpperCasePipe,
    RouterLink,
    AcButton,
    AcToast,
    AcFeatureLink,
    AcIcon,
    AcCardArt,
    AcRenderedCard,
    AcUniqueCard,
    AcStepper,
    AcTabs,
    AcTextValue,
  ],
  templateUrl: './card-detail.page.html',
  styleUrl: './card-detail.page.scss',
})
export class CardDetailPage {
  private readonly doc = inject(DOCUMENT);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly pageTitle = inject(PageTitle);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly bootstrap = inject(SiteBootstrapService);
  protected readonly bp = inject(AcBreakpointService);
  protected readonly features = inject(FeatureAccess);
  protected readonly auth = inject(AuthService);
  private readonly catalog = inject(CardCatalogService);
  protected readonly fav = inject(FavoritesService);
  protected readonly coll = inject(CollectionService);
  private readonly decksApi = inject(DecksApiService);
  private readonly formats = inject(FormatsService);
  private readonly printedImages = inject(PrintedImageAvailability);
  private readonly commonBaseline = inject(CommonCardBaselineService);

  protected readonly ref = signal('');
  protected readonly cardLang = signal('en');
  private readonly preferredReminderMode = signal<ReminderMode>(readStoredReminderMode(this.doc.defaultView?.localStorage));
  protected readonly printedUnavailable = signal(false);
  protected readonly reminderMode = computed<ReminderMode>(() =>
    !this.isUnique() && this.printedUnavailable() && this.preferredReminderMode() === 'printed'
      ? 'expert'
      : this.preferredReminderMode(),
  );
  private readonly loadedReminderMode = signal<ReminderMode>(this.preferredReminderMode());
  protected readonly tournamentId = signal('');
  protected readonly loading = signal(true);
  protected readonly notFound = signal(false);
  protected readonly loadError = signal(false);
  protected readonly toast = signal<string | null>(null);
  protected readonly card = signal<Card | null>(null);
  protected readonly showArt = signal(false);
  protected readonly activeTab = signal('general');
  protected readonly rulings = signal<CardGroupRuling[]>([]);
  protected readonly lore = signal<CardGroupLore[]>([]);
  protected readonly prints = signal<CardGroupPrint[]>([]);
  private readonly siblingMissing = signal<ReadonlySet<string>>(new Set());
  private readonly siblingExpertCards = signal<ReadonlyMap<string, Card | null>>(new Map());
  private readonly siblingExpertInFlight = new Set<string>();
  protected readonly frontierSeasons = signal<FrontierSeason[] | null>(null);

  protected readonly myDecks = signal<Deck[]>([]);
  protected readonly decksLoaded = signal(false);
  protected readonly decksLoading = signal(false);
  protected readonly decksError = signal(false);
  protected readonly deckFilter = signal('');
  protected readonly deckFaction = signal('');
  private readonly deckBusy = signal<{ ref: string; deckId: string } | null>(null);
  protected readonly deckBusyForCurrent = computed(() => this.deckBusy()?.ref.toUpperCase() === this.ref().toUpperCase());
  protected readonly deckAddedIds = signal<ReadonlySet<string>>(new Set());
  protected readonly deckError = signal<string | null>(null);

  private readonly uniqueCardView = viewChild(AcUniqueCard);
  private readonly renderedCardView = viewChild(AcRenderedCard);
  private readonly heroCardArt = viewChild<AcCardArt>('heroCardArt');
  protected readonly copyImageBusy = signal(false);
  private readonly refHasEffects = signal(false);
  protected readonly factions = FACTIONS;
  protected readonly isLoggedIn = this.auth.isLoggedIn;
  protected readonly isUnique = computed(() => this.isUniqueRef(this.ref()));
  protected readonly baseCardRef = computed(() => {
    const id = uniqueCardId(this.ref());
    return id ? `${id}_C` : null;
  });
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
  protected readonly reminderOptions: readonly { value: ReminderMode; label: string; hint: string }[] = [
    {
      value: 'printed',
      label: $localize`:@@cardDetail.reminders.printed:Imprimé`,
      hint: $localize`:@@cardDetail.reminders.printedHint:Imprimé : rappels identiques à la carte physique`,
    },
    {
      value: 'beginner',
      label: $localize`:@@cardDetail.reminders.beginner:Débutant`,
      hint: $localize`:@@cardDetail.reminders.beginnerHint:Débutant : afficher tous les rappels de règles`,
    },
    {
      value: 'expert',
      label: $localize`:@@cardDetail.reminders.expert:Expert`,
      hint: $localize`:@@cardDetail.reminders.expertHint:Expert : masquer tous les rappels de règles`,
    },
  ];
  protected readonly visibleReminderOptions = computed(() =>
    !this.isUnique() && this.printedUnavailable()
      ? this.reminderOptions.filter((opt) => opt.value !== 'printed')
      : this.reminderOptions,
  );
  private readonly oofLabel = $localize`:@@cardDetail.oofRarity:Hors-faction`;

  protected readonly cardFormats = computed(() => {
    const c = this.card();
    if (!c || (!this.isDeckable(c) && !this.isHero(c))) return { legal: [], illegal: [] };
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

  /** Memoized live-render payloads for sibling prints whose scanned artwork is unavailable. */
  protected readonly siblingRenderedCards = computed<ReadonlyMap<string, CardRenderData>>(() => {
    const out = new Map<string, CardRenderData>();
    const current = this.card();
    const currentRef = current?.reference.trim().toUpperCase() ?? '';
    const lang = this.cardLang();
    const missingSet = this.siblingMissing();
    const loadedMap = this.siblingExpertCards();
    const fallbackLocale = uiLocale();
    const flavorText = this.cardFlavorText();
    for (const pr of this.prints()) {
      const ref = pr.reference.trim().toUpperCase();
      if (current && ref === currentRef && this.printedUnavailable()) {
        const currentRender = this.renderedCard();
        if (currentRender) out.set(ref, currentRender);
        continue;
      }
      const status = this.printedImages.status(ref, lang, {
        hasCommunityImages: pr.hasCommunityImages,
        imageVersion: pr.imageVersion,
      });
      if (status !== 'missing' && !missingSet.has(`${lang}|${ref}`)) continue;
      const loaded = loadedMap.get(`${lang}|${ref}`);
      if (loaded) {
        out.set(ref, toCardRenderData(loaded, lang, { fallbackLocale, flavorText }));
      }
    }
    return out;
  });

  /** First non-empty localized flavor text from card group lore entries, rendered on the card when space allows. */
  protected readonly cardFlavorText = computed<string | null>(() => {
    for (const entry of this.lore()) {
      const text = entry.flavorText?.trim();
      if (text) return text;
    }
    return null;
  });

  /** Common baseline card for Rare-vs-Common gold diff highlighting across live renders and detail panel. */
  private readonly commonBaselineCard = computed<Card | null>(() => {
    const c = this.card();
    if (!c) return null;
    if (isCommonCard(c)) return c;
    const lang = this.cardLang();
    const prints = this.prints();
    if (isRareCard(c)) return this.commonBaseline.get(c.reference, lang, prints);
    const rareSibling = prints.find((p) => isRareCard(p));
    return rareSibling ? this.commonBaseline.get(rareSibling.reference, lang, prints) : null;
  });

  protected readonly commonRenderedCard = computed<CardRenderData | null>(() => {
    const c = this.card();
    if (c && isCommonCard(c)) return this.renderedCard();
    const base = this.commonBaselineCard();
    return base ? toCardRenderData(base, this.cardLang(), { fallbackLocale: uiLocale() }) : null;
  });

  protected readonly heroCommonRenderedCard = computed<CardRenderData | null>(() => {
    const c = this.card();
    return c && isRareCard(c) ? this.commonRenderedCard() : null;
  });

  protected readonly rareStatDiffs = computed<RareStatDiffs>(() => {
    const rc = this.renderedCard();
    return rc
      ? resolveRareStatDiffs(rc, this.heroCommonRenderedCard())
      : { mainCost: false, recallCost: false, forest: false, mountain: false, ocean: false };
  });

  /** Projects the card into `@alteredcore/card-renderer`'s input shape for live non-unique rendering. */
  protected readonly renderedCard = computed<CardRenderData | null>(() => {
    const raw = this.card();
    if (!raw) return null;
    return toCardRenderData(raw, this.cardLang(), {
      fallbackLocale: uiLocale(),
      flavorText: this.cardFlavorText(),
    });
  });

  protected readonly renderSources = computed(() => {
    const c = this.card();
    const r = c?.reference || this.ref();
    if (!r) return null;
    const lang = this.cardLang() as Locale;
    const opts = c ? { hasCommunityImages: c.hasCommunityImages, imageVersion: c.imageVersion } : undefined;
    return this.showArt() ? cardArtworkSources(r, lang, opts) : cardImageSources(r, lang, opts);
  });

  protected printSources(pr: CardGroupPrint): string[] {
    return cardImageSources(pr.reference, this.cardLang() as Locale, {
      hasCommunityImages: pr.hasCommunityImages,
      imageVersion: pr.imageVersion,
    });
  }

  private echoRawText(rawVal: Card['echoEffect']): string {
    if (!rawVal) return '';
    const items = Array.isArray(rawVal) ? rawVal : [rawVal];
    return items
      .map((item) => this.locField(item ?? undefined))
      .filter(Boolean)
      .join('\n');
  }

  protected readonly mainEffectLines = computed(() => {
    const c = this.card();
    const raw = this.locField(c?.mainEffect ?? undefined);
    if (!c || !raw) return [];
    const common = isRareCard(c) ? this.commonBaselineCard() : null;
    if (common) {
      const commonRaw = this.locField(common.mainEffect ?? undefined);
      if (c.cardType?.reference?.toUpperCase() === 'FEAT' && !this.echoRawText(c.echoEffect)) {
        const rareSplit = splitFeatCompletedEffect(raw);
        if (rareSplit.completed) {
          const commonSplit = splitFeatCompletedEffect(commonRaw);
          const diffMain = highlightRareEffectDiff(commonSplit.main, rareSplit.main);
          const diffCompleted = highlightRareEffectDiff(commonSplit.completed, rareSplit.completed);
          return effectLines([diffMain, diffCompleted].filter(Boolean).join('\n'));
        }
      }
      return effectLines(highlightRareEffectDiff(commonRaw, raw));
    }
    return effectLines(raw);
  });

  protected readonly echoEffectLines = computed(() => {
    const c = this.card();
    const raw = this.echoRawText(c?.echoEffect);
    if (!c || !raw) return [];
    const common = isRareCard(c) ? this.commonBaselineCard() : null;
    if (common) {
      return effectLines(highlightRareEffectDiff(this.echoRawText(common.echoEffect), raw));
    }
    return effectLines(raw);
  });

  protected readonly hasEffects = computed(
    () => this.mainEffectLines().length > 0 || this.echoEffectLines().length > 0 || this.refHasEffects(),
  );

  /** Show the rules-aid control when the card has effects or a non-printed mode is active (e.g. reminder-only Token in Expert mode). */
  protected readonly showReminderToggle = computed(
    () => this.hasEffects() || this.loadedReminderMode() !== 'printed',
  );

  /** Use the live `@alteredcore/card-renderer` for non-unique cards whenever loaded reminder mode differs from printed scan or printed image is unavailable. */
  protected readonly useLiveRenderer = computed(
    () => !this.isUnique() && !this.showArt() && (this.loadedReminderMode() !== 'printed' || this.printedUnavailable()),
  );

  /** Whether the currently displayed card or illustration can be copied to the clipboard right now. */
  protected readonly canCopyImage = computed(() => {
    if (!this.card() || !canCopyImageToClipboard()) return false;
    if (!this.showArt() && (this.isUnique() || this.useLiveRenderer())) return true;
    return this.heroCardArt()?.hasImage() ?? false;
  });

  protected readonly printItems = computed(() =>
    this.prints().map((pr) => {
      const rarityRef = this.printRarityRef(pr);
      return {
        print: pr,
        sources: this.printSources(pr),
        setLabel: this.printSetLabel(pr),
        gemUrl: this.rarityGemUrl(rarityRef),
        rarityLabel: this.printRarityLabel(pr),
        variationLabel: this.printVariationLabel(pr),
      };
    }),
  );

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
    const nameFilter = parseSearchFilter(this.deckFilter());
    const fCode = this.deckFaction();
    return this.myDecks()
      .filter((d) => {
        if (!fCode) return true;
        const df = this.deckFactionCode(d);
        return !df || df === fCode;
      })
      .filter((d) => nameFilter.isEmpty || nameFilter.matches(d.name ?? ''));
  });

  private lastFavErrorSeq = untracked(() => this.fav.lastError?.() ?? 0);
  private lastCollErrorSeq = untracked(() => this.coll.lastError?.() ?? 0);
  private toastTimer?: ReturnType<typeof setTimeout>;
  private lastLoadedLang = '';
  private lastLoadedReminders: ReminderMode = this.preferredReminderMode();
  private lastLoadedPreferredReminders: ReminderMode = this.preferredReminderMode();

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.loadToken++;
      this.groupDetailsToken++;
      this.decksToken++;
      clearTimeout(this.toastTimer);
    });

    effect(() => {
      const prints = this.prints();
      const lang = this.cardLang();
      const missingSet = this.siblingMissing();
      const current = this.card();
      const currentRef = current?.reference.trim().toUpperCase() ?? '';
      untracked(() => {
        for (const pr of prints) {
          const ref = pr.reference.trim().toUpperCase();
          if (current && ref === currentRef && this.printedUnavailable()) continue;
          const status = this.printedImages.status(ref, lang, {
            hasCommunityImages: pr.hasCommunityImages,
            imageVersion: pr.imageVersion,
          });
          if (status === 'missing' || missingSet.has(`${lang}|${ref}`)) {
            this.loadSiblingExpertCard(pr.reference, lang);
          }
        }
      });
    });

    effect(() => {
      const seq = this.coll.lastError?.() ?? 0;
      if (seq > this.lastCollErrorSeq) {
        this.lastCollErrorSeq = seq;
        untracked(() => this.showToast($localize`:@@common.error:Une erreur est survenue.`));
      }
    });

    effect(() => {
      const seq = this.fav.lastError?.() ?? 0;
      if (seq > this.lastFavErrorSeq) {
        this.lastFavErrorSeq = seq;
        untracked(() => this.showToast($localize`:@@common.error:Une erreur est survenue.`));
      }
    });

    effect(() => {
      const loggedIn = this.isLoggedIn();
      const current = this.card();
      const canUseDecks = this.features.canUse('rebuilder', 'decks');
      untracked(() => {
        if (!loggedIn) {
          this.decksToken++;
          this.myDecks.set([]);
          this.decksLoaded.set(false);
          this.decksLoading.set(false);
          this.decksError.set(false);
          return;
        }
        if (current && this.isDeckable(current) && canUseDecks && !this.decksLoaded() && !this.decksLoading() && !this.decksError()) {
          void this.loadMyDecks();
        }
      });
    });

    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const r = (params.get('ref') ?? params.get('id') ?? '').trim().toUpperCase();
      const langParam = (params.get('card_lang') ?? '').trim();
      const remParam = parseReminderMode(params.get('reminders'));
      const tId = (params.get('tournament') ?? '').trim();
      this.tournamentId.set(tId);
      if (remParam) {
        this.preferredReminderMode.set(remParam);
      }
      const valid = this.isUniqueRef(r) ? ['en', 'fr'] : ['en', 'fr', 'de', 'it', 'es'];
      const chosen = valid.includes(langParam) ? langParam : valid.includes(siteLocale()) ? siteLocale() : 'en';
      this.cardLang.set(chosen);
      const existingCard = r === this.ref() ? this.card() : null;
      const knownOpts = existingCard
        ? { hasCommunityImages: existingCard.hasCommunityImages, imageVersion: existingCard.imageVersion }
        : undefined;
      this.printedUnavailable.set(
        Boolean(r) && !this.isUniqueRef(r) && this.printedImages.status(r, chosen, knownOpts) === 'missing',
      );
      if (r !== this.ref()) {
        this.ref.set(r);
        this.refHasEffects.set(false);
        this.lastLoadedLang = '';
        this.showArt.set(false);
        this.rulings.set([]);
        this.lore.set([]);
        this.prints.set([]);
        this.siblingMissing.set(new Set());
        this.siblingExpertCards.set(new Map());
        this.siblingExpertInFlight.clear();
        this.frontierSeasons.set(null);
        this.deckAddedIds.set(new Set());
        this.deckError.set(null);
        this.deckFilter.set('');
        this.deckFaction.set('');
        if (this.isUniqueRef(r) && this.activeTab() === 'prints') {
          this.activeTab.set('general');
        }
        if (r) {
          this.card.set(null);
          void this.loadCard(r, chosen, true);
        } else {
          this.loadToken++;
          this.groupDetailsToken++;
          this.card.set(null);
          this.loading.set(false);
          this.loadError.set(false);
          this.notFound.set(true);
        }
      } else if (r) {
        const langChanged = chosen !== this.lastLoadedLang;
        const remindersChanged = this.reminderMode() !== this.lastLoadedReminders;
        if (langChanged || remindersChanged || !this.card() || this.loadError()) {
          void this.loadCard(r, chosen, false, langChanged || !this.card());
        }
      } else {
        this.loadToken++;
        this.groupDetailsToken++;
        this.card.set(null);
        this.loading.set(false);
        this.loadError.set(false);
        this.notFound.set(true);
      }
    });
  }

  private loadToken = 0;
  private groupDetailsToken = 0;
  private decksToken = 0;

  private isUniqueRef(reference: string): boolean {
    return isUniqueInstanceReference(reference) || rarityOfReference(reference).toUpperCase().startsWith('U');
  }

  /** Resolves `false` only when the fetch failed (and kept the previous card, if any); a superseded load resolves `true`. */
  private async loadCard(reference: string, lang: string, isNewRef: boolean, refreshGroupDetails = true): Promise<boolean> {
    const token = ++this.loadToken;
    let mode = this.reminderMode();
    if (!/^[A-Za-z0-9_-]+$/.test(reference)) {
      this.card.set(null);
      this.loading.set(false);
      this.notFound.set(true);
      return true;
    }
    if (isNewRef || !this.card()) {
      this.loading.set(true);
    }
    this.notFound.set(false);
    this.loadError.set(false);
    try {
      const card$ = mode === 'printed' ? this.catalog.byReference(reference, lang) : this.catalog.byReference(reference, lang, mode);
      let c = await firstValueFrom(card$);
      if (token !== this.loadToken || this.destroyRef.destroyed) return true;
      const imgOpts = { hasCommunityImages: c.hasCommunityImages, imageVersion: c.imageVersion };
      const imgStatus = !this.isUnique() ? this.printedImages.status(c.reference, lang, imgOpts) : 'unknown';
      if (imgStatus === 'missing') {
        this.printedUnavailable.set(true);
        if (mode === 'printed') {
          c = await firstValueFrom(this.catalog.byReference(reference, lang, 'expert'));
          if (token !== this.loadToken || this.destroyRef.destroyed) return true;
          mode = 'expert';
        }
      } else if (!this.isUnique()) {
        this.printedUnavailable.set(false);
        if (this.preferredReminderMode() === 'printed' && mode !== 'printed') {
          c = await firstValueFrom(this.catalog.byReference(reference, lang));
          if (token !== this.loadToken || this.destroyRef.destroyed) return true;
          mode = 'printed';
        }
        if (mode !== 'printed') {
          void this.printedImages.probe(c.reference, lang, imgOpts).then((ok) => {
            if (ok === false && token === this.loadToken && !this.destroyRef.destroyed) {
              this.printedUnavailable.set(true);
            }
          });
        }
      }
      this.card.set(c);
      if (this.mainEffectLines().length > 0 || this.echoEffectLines().length > 0) {
        this.refHasEffects.set(true);
      }
      this.lastLoadedLang = lang;
      this.lastLoadedReminders = mode;
      this.lastLoadedPreferredReminders = this.preferredReminderMode();
      this.loadedReminderMode.set(mode);
      if (!this.isDeckable(c) && this.activeTab() === 'deck') {
        this.activeTab.set('general');
      }
      if (this.isUnique() && this.activeTab() === 'prints') {
        this.activeTab.set('general');
      }
      if (isNewRef) {
        this.deckFaction.set(c.faction?.code ?? factionOfReference(reference));
      }
      this.pageTitle.set(this.locField(c.name) || reference);
      if (refreshGroupDetails) {
        const groupToken = ++this.groupDetailsToken;
        void this.loadGroupDetails(reference, c, lang, groupToken);
      }
      if (
        this.isDeckable(c) &&
        this.isLoggedIn() &&
        !this.decksLoaded() &&
        !this.decksLoading() &&
        (isNewRef || !this.decksError()) &&
        this.features.canUse('rebuilder', 'decks')
      ) {
        void this.loadMyDecks();
      }
      return true;
    } catch (err: unknown) {
      if (token !== this.loadToken || this.destroyRef.destroyed) return true;
      const status = (err as { status?: number } | null)?.status;
      if (!isNewRef && this.card() && status === 404) {
        // The card was unpublished since it was displayed: do not keep showing it.
        this.card.set(null);
        this.notFound.set(true);
        return false;
      }
      if (!isNewRef && this.card()) {
        const queryParams: Record<string, string> = {};
        if (this.lastLoadedLang) {
          this.cardLang.set(this.lastLoadedLang);
          if ((this.route.snapshot?.queryParamMap?.get('card_lang') ?? '') !== this.lastLoadedLang) {
            queryParams['card_lang'] = this.lastLoadedLang;
          }
        }
        if (this.preferredReminderMode() !== this.lastLoadedPreferredReminders) {
          this.preferredReminderMode.set(this.lastLoadedPreferredReminders);
          writeStoredReminderMode(this.doc.defaultView?.localStorage, this.lastLoadedPreferredReminders);
        }
        if (
          this.route.snapshot?.queryParamMap?.has('reminders') &&
          this.route.snapshot.queryParamMap.get('reminders') !== this.lastLoadedPreferredReminders
        ) {
          queryParams['reminders'] = this.lastLoadedPreferredReminders;
        }
        if (Object.keys(queryParams).length > 0) {
          void this.router.navigate([], {
            relativeTo: this.route,
            queryParams,
            queryParamsHandling: 'merge',
            replaceUrl: true,
          });
        }
        this.showToast($localize`:@@common.error:Une erreur est survenue.`);
        return false;
      }
      if (isNewRef) this.card.set(null);
      // `404` and a `400` on a syntactically invalid reference mean "no such card"; everything else
      // (5xx, network `0`, a JS runtime error without `status`, a `400` on a valid ref) is a retryable failure.
      if (status === 404 || (status === 400 && !isCardReference(reference))) {
        this.notFound.set(true);
      } else {
        this.loadError.set(true);
      }
      return false;
    } finally {
      if (token === this.loadToken && !this.destroyRef.destroyed) this.loading.set(false);
    }
  }

  protected retryLoad(): void {
    const r = this.ref();
    if (r) void this.loadCard(r, this.cardLang(), !this.card());
  }

  private showToast(message: string): void {
    if (this.destroyRef.destroyed) return;
    this.toast.set(message);
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toast.set(null);
      this.toastTimer = undefined;
    }, 5000);
  }

  private async loadGroupDetails(reference: string, card: Card, lang: string, groupToken: number): Promise<void> {
    const name = this.locField(card.name);
    const factionCode = card.faction?.code ?? factionOfReference(reference);
    const detailsP = firstValueFrom(this.catalog.groupDetails(reference, lang)).catch(() => ({
      rulings: [] as CardGroupRuling[],
      lore: [] as CardGroupLore[],
      prints: [] as CardGroupPrint[],
    }));
    const siblingsP =
      !this.isUnique() && name
        ? firstValueFrom(this.catalog.siblingPrints(name, factionCode, lang)).catch(() => [] as CardGroupPrint[])
        : Promise.resolve([] as CardGroupPrint[]);
    const frontierSeasonsP =
      this.isUnique() && typeof this.catalog.frontierSeasons === 'function'
        ? firstValueFrom(this.catalog.frontierSeasons(reference)).catch(() => null)
        : Promise.resolve(null);

    const [details, siblings, fSeasons] = await Promise.all([detailsP, siblingsP, frontierSeasonsP]);
    if (groupToken !== this.groupDetailsToken || this.destroyRef.destroyed) return;
    this.rulings.set(Array.isArray(details.rulings) ? details.rulings : []);
    this.lore.set(Array.isArray(details.lore) ? details.lore : []);
    const resolvedPrints = siblings.length ? siblings : Array.isArray(details.prints) ? details.prints : [];
    this.prints.set(resolvedPrints);
    this.frontierSeasons.set(fSeasons);
    if (isRareCard(card)) {
      void this.commonBaseline.ensure(reference, lang, {
        extraPrints: resolvedPrints,
        loader: (r, l) => this.catalog.byReference(r, l),
      });
    }
  }

  protected async loadMyDecks(): Promise<void> {
    if (this.decksLoading()) return;
    const token = ++this.decksToken;
    this.decksLoading.set(true);
    this.decksError.set(false);
    try {
      const list = await firstValueFrom(this.decksApi.listAllMine());
      if (token !== this.decksToken) return;
      this.myDecks.set(list);
      this.decksLoaded.set(true);
    } catch {
      if (token !== this.decksToken) return;
      this.myDecks.set([]);
      this.decksError.set(true);
    } finally {
      if (token === this.decksToken) this.decksLoading.set(false);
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

  protected siblingCommonCard(pr: CardGroupPrint): CardRenderData | null {
    return isRareCard(pr) ? this.commonRenderedCard() : null;
  }

  protected siblingRenderedCard(pr: CardGroupPrint): CardRenderData | null {
    return this.siblingRenderedCards().get(pr.reference.trim().toUpperCase()) ?? null;
  }

  protected onSiblingArtLoaded(pr: CardGroupPrint): void {
    this.printedImages.markAvailable(pr.reference, this.cardLang(), {
      hasCommunityImages: pr.hasCommunityImages,
      imageVersion: pr.imageVersion,
    });
  }

  protected onSiblingArtMissing(pr: CardGroupPrint): void {
    const ref = pr.reference.trim().toUpperCase();
    const lang = this.cardLang();
    const key = `${lang}|${ref}`;
    this.printedImages.markMissing(pr.reference, lang, {
      hasCommunityImages: pr.hasCommunityImages,
      imageVersion: pr.imageVersion,
    });
    this.siblingMissing.update((prev) => (prev.has(key) ? prev : new Set([...prev, key])));
    this.loadSiblingExpertCard(pr.reference, lang);
    if (isRareCard(pr) && !this.commonBaselineCard()) {
      void this.commonBaseline.ensure(pr.reference, lang, {
        extraPrints: this.prints(),
        loader: (r, l) => this.catalog.byReference(r, l),
      });
    }
  }

  private loadSiblingExpertCard(reference: string, lang: string): void {
    const key = `${lang}|${reference.trim().toUpperCase()}`;
    if (this.siblingExpertCards().has(key) || this.siblingExpertInFlight.has(key)) return;
    this.siblingExpertInFlight.add(key);
    const groupToken = this.groupDetailsToken;
    void firstValueFrom(this.catalog.byReference(reference, lang, 'expert'))
      .then((card) => {
        if (groupToken !== this.groupDetailsToken || this.destroyRef.destroyed) return;
        this.siblingExpertCards.update((prev) => {
          const next = new Map(prev);
          next.set(key, card);
          return next;
        });
      })
      .catch(() => {
        if (groupToken !== this.groupDetailsToken || this.destroyRef.destroyed) return;
        this.siblingExpertCards.update((prev) => {
          const next = new Map(prev);
          next.set(key, null);
          return next;
        });
      })
      .finally(() => {
        this.siblingExpertInFlight.delete(key);
      });
  }

  protected onHeroArtLoaded(): void {
    if (this.showArt() || this.isUnique()) return;
    const c = this.card();
    if (!c) return;
    this.printedImages.markAvailable(c.reference, this.cardLang(), {
      hasCommunityImages: c.hasCommunityImages,
      imageVersion: c.imageVersion,
    });
  }

  protected onHeroArtMissing(): void {
    if (this.showArt() || this.isUnique()) return;
    const c = this.card();
    if (!c) return;
    this.printedImages.markMissing(c.reference, this.cardLang(), {
      hasCommunityImages: c.hasCommunityImages,
      imageVersion: c.imageVersion,
    });
    this.printedUnavailable.set(true);
    if (this.loadedReminderMode() === 'printed') {
      void this.loadCard(c.reference, this.cardLang(), false, false);
    }
  }

  protected switchReminderMode(mode: ReminderMode | undefined): void {
    if (!mode || mode === this.reminderMode()) return;
    if (mode === 'printed' && this.printedUnavailable() && !this.isUnique()) return;
    this.preferredReminderMode.set(mode);
    writeStoredReminderMode(this.doc.defaultView?.localStorage, mode);
    const r = this.ref();
    if (!r) return;
    if (this.route.snapshot?.queryParamMap?.has('reminders')) {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { reminders: mode },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
      return;
    }
    void this.loadCard(r, this.cardLang(), false, false);
  }

  protected factionBg(code: string | undefined): string {
    return factionColor(code) ?? 'var(--ac-color-text-muted)';
  }

  protected rarityGemUrl(rarityRef: string | undefined): string | null {
    return rarityRef ? gemSrc(rarityRef) : null;
  }

  protected rarityQueryValue(rarityRef: string): string {
    const normalized = normalizeRarityRef(rarityRef);
    if (normalized) return normalized;
    const up = rarityRef.trim().toUpperCase();
    return rarityOptionsFor().find((r) => r.value === up || r.short === up)?.value ?? rarityFromReference(this.ref()) ?? up;
  }

  protected rarityLabel(rarityRef: string | undefined): string {
    if (!rarityRef) return '';
    const norm = this.rarityQueryValue(rarityRef);
    return rarityOptionsFor().find((r) => r.value === norm || r.value === rarityRef || r.short === rarityRef)?.label ?? rarityRef;
  }

  protected cardRarityLabel(c: Card): string {
    return this.locField(c.rarity?.name) || this.rarityLabel(c.rarity?.reference);
  }

  protected displayCollectorNumber(c: Card): string | null {
    const raw = c.collectorNumberFormatedId?.trim();
    if (!raw) return null;
    const loc = this.cardLang().trim().toUpperCase().slice(0, 2);
    if (/^(EN|FR|ES|DE|IT)$/.test(loc) && /-(?:EN|FR|ES|DE|IT)$/i.test(raw)) {
      return raw.replace(/-(?:EN|FR|ES|DE|IT)$/i, `-${loc}`);
    }
    return raw;
  }

  protected setLabelByCode(
    ref: string | undefined,
    fallbackName?: string,
    localizedNames?: Localized,
    englishOnly = false,
  ): string {
    const lang = this.cardLang().trim().toLowerCase().slice(0, 2) || 'en';
    const fromMap = localizedNames?.[lang]?.trim();
    const fallback = fallbackName?.trim();
    const localizedApiName = localizedNames
      ? fromMap
      : !englishOnly || lang === 'en'
        ? fallback
        : undefined;
    if (localizedApiName && (!ref || localizedApiName.toLowerCase() !== ref.toLowerCase())) {
      return localizedApiName;
    }
    if (ref) {
      const mainSet = CARD_SETS.find((s) => s.reference === ref);
      if (mainSet) return mainSet.name;
      const promoSet = PROMO_SETS.find((s) => s.code === ref);
      if (promoSet) return termLabel(promoSet);
    }
    return fromMap || fallback || ref || '';
  }

  protected setLabel(c: Card): string {
    return this.setLabelByCode(c.set?.reference, c.set?.name, c.set?.names, !!c.set?.englishOnly);
  }

  protected setIcon(c: Card): string | null {
    return setIconClass(c.set?.reference);
  }

  protected printSetLabel(pr: CardGroupPrint): string {
    const code = pr.cardSet?.reference || pr.set?.reference || setOfReference(pr.reference);
    const names = pr.cardSet?.names ?? pr.set?.names;
    const name = pr.cardSet?.name || pr.set?.name;
    return this.setLabelByCode(code, name, names, true);
  }

  protected printRarityRef(pr: CardGroupPrint): string {
    return pr.rarity?.reference || rarityFromReference(pr.reference);
  }

  protected printRarityLabel(pr: CardGroupPrint): string {
    const base = this.rarityLabel(this.printRarityRef(pr));
    return isOutOfFactionReference(pr.reference) ? `${base} (${this.oofLabel})` : base;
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

  protected flagSrc(lang: string): string {
    return flagIconSrc(lang);
  }

  protected isDeckable(c: Card): boolean {
    return !NON_DECKABLE_TYPES.has(c.cardType?.reference?.toUpperCase() ?? '');
  }

  /** FUGUE Signature Tokens carry a positive Reserve cost (`MAIN_COST = null, RECALL_COST = 1|2`). */
  protected hasTokenRecallCost(c: Card): boolean {
    return (
      c.cardType?.reference?.toUpperCase() === 'TOKEN'
      && typeof c.recallCost === 'number'
      && Number.isFinite(c.recallCost)
      && c.recallCost > 0
    );
  }

  /** Only non-Exalted Characters have Unique variants in Altered. */
  protected canSearchUniques(c: Card): boolean {
    const type = c.cardType?.reference?.toUpperCase() ?? '';
    return type === 'CHARACTER' && rarityOf(c) !== 'EXALTED';
  }

  /** Whether a card type code maps to a valid `/pages/cards` filter option (e.g. excludes `FOILER`). */
  protected isSearchableType(typeRef: string): boolean {
    return typeOptionOf(typeRef) !== undefined;
  }

  protected heroReserveLimit(c: Card): number {
    return typeof c.reserve === 'number' && Number.isFinite(c.reserve) && c.reserve > 0 ? c.reserve : 2;
  }

  protected heroLandmarkLimit(c?: Card): number {
    if (typeof c?.permanent === 'number' && Number.isFinite(c.permanent) && c.permanent > 0) return c.permanent;
    const ref = c?.reference || this.ref();
    return THREE_LANDMARK_HERO_RE.test(ref) ? 3 : 2;
  }

  protected async copyCardImage(): Promise<void> {
    if (!this.canCopyImage() || this.copyImageBusy()) return;
    this.copyImageBusy.set(true);
    try {
      let blob: Blob | null = null;
      if (!this.showArt() && this.isUnique()) {
        blob = (await this.uniqueCardView()?.captureBlob()) ?? null;
      } else if (!this.showArt() && this.useLiveRenderer()) {
        blob = (await this.renderedCardView()?.captureBlob()) ?? null;
      } else {
        blob = (await this.heroCardArt()?.captureBlob()) ?? null;
      }
      const ok = blob ? await copyPngBlobToClipboard(blob) : false;
      this.showToast(
        ok
          ? $localize`:@@cardZoom.imageCopied:Image copiée !`
          : $localize`:@@cardZoom.imageCopyError:Impossible de copier l’image`,
      );
    } finally {
      this.copyImageBusy.set(false);
    }
  }

  protected locField(val: Localized | string | undefined): string {
    return localizedText(val, this.cardLang(), uiLocale());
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
    this.deckFaction.update((cur) => (cur === code ? '' : code));
  }

  protected deckFactionCode(d: Deck): string {
    if (d.hero?.faction) return d.hero.faction;
    const heroRef = d.stats?.hero?.reference ?? d.hero?.reference ?? '';
    return heroRef ? factionOfReference(heroRef) : '';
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
    if (!current || !this.isDeckable(current) || !cardRef || this.deckBusyForCurrent() || this.deckAddedIds().has(deckId)) return;
    const marker = { ref: cardRef, deckId };
    this.deckBusy.set(marker);
    this.deckError.set(null);
    try {
      await firstValueFrom(this.decksApi.addCardToDeck(deckId, cardRef));
      if (!this.destroyRef.destroyed && this.ref().toUpperCase() === cardRef.toUpperCase()) {
        this.deckAddedIds.update((prev) => new Set([...prev, deckId]));
      }
    } catch {
      if (!this.destroyRef.destroyed && this.ref().toUpperCase() === cardRef.toUpperCase()) {
        this.deckError.set($localize`:@@cardDetail.deckAddErr:Impossible d'ajouter cette carte au deck.`);
      }
    } finally {
      if (!this.destroyRef.destroyed && this.deckBusy() === marker) {
        this.deckBusy.set(null);
      }
    }
  }
}
