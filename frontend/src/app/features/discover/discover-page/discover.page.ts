import { DOCUMENT } from '@angular/common';
import { AfterViewInit, Component, DestroyRef, ElementRef, OnDestroy, computed, effect, inject, signal, viewChild } from '@angular/core';
import { Meta } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { PageTitle } from '../../../core/router/ac-title.strategy';
import { AcFeatureLink } from '../../../ui/feature-link/feature-link';
import { AcIcon } from '../../../ui/icon';
import { setOfReference } from '../../shared/domain/card-art';
import { CardCatalogService } from '../../shared/domain/card-catalog.service';
import {
  DECK_ASIDE_ARTS,
  DECK_FIGURES,
  DECK_FORMATS,
  DECK_FORMAT_ROWS,
  DISCOVER_SECTIONS,
  GAMEPLAY_PHASES,
  GAMEPLAY_VIDEO_CUES,
  GAMEPLAY_VIDEO_PHASES,
  JOIN_CARDS,
  PLAY_ART_RARITIES,
  PLAY_TRACKS,
  PROJECT_SHIPPED_ITEMS,
  PROJECT_SHIPPED_UPDATED,
  PROJECT_WIP_ITEMS,
  WORLD_CURATED_CARDS,
  WORLD_FACTIONS,
  WORLD_SET_ARTS,
  createShuffleQueue,
  parseDiscoverRich,
  pickRandom,
  resolveDiscoverTexts,
  type DiscoverFaction,
  type DiscoverFactionTab,
  type DiscoverFormatSlug,
  type DiscoverRichSegment,
  type DiscoverSectionId,
  type ShuffleQueue,
  type WorldSetArt,
} from '../discover-data';

interface FactionCardArt {
  src: string;
  alt: string;
  credit: string;
}

type FactionSlotName = 'hero' | 'card';

interface FactionArtSlot {
  art: FactionCardArt | null;
  loaded: boolean;
  changing: boolean;
}

interface FactionArtPair {
  hero: FactionArtSlot;
  card: FactionArtSlot;
}

const EMPTY_SLOT: FactionArtSlot = { art: null, loaded: false, changing: false };
const EMPTY_PAIR: FactionArtPair = { hero: EMPTY_SLOT, card: EMPTY_SLOT };

const INTRO_CAROUSEL_MS = 5000;
const FACTION_CAROUSEL_MS = 6000;
const SWAP_FADE_MS = 300;

@Component({
  selector: 'app-discover-page',
  imports: [RouterLink, AcIcon, AcFeatureLink],
  templateUrl: './discover.page.html',
  styleUrl: './discover.page.scss',
})
export class DiscoverPage implements AfterViewInit, OnDestroy {
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly catalog = inject(CardCatalogService);
  private readonly pageTitle = inject(PageTitle);
  private readonly meta = inject(Meta);
  private readonly doc = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  private readonly rootEl = viewChild<ElementRef<HTMLElement>>('root');
  private readonly gameplayVideo = viewChild<ElementRef<HTMLVideoElement>>('gameplayVideo');

  protected readonly sections = DISCOVER_SECTIONS;
  protected readonly factions = WORLD_FACTIONS;
  protected readonly introBlocks = [1, 2, 3] as const;
  protected readonly diffItems = [1, 2, 3, 4, 5, 6] as const;
  protected readonly gameplayPhases = GAMEPLAY_PHASES;
  protected readonly cueNumbers = [1, 2, 3, 4, 5, 6] as const;
  protected readonly playTracks = PLAY_TRACKS;
  protected readonly stepNumbers = [1, 2, 3] as const;
  protected readonly deckFigures = DECK_FIGURES;
  protected readonly deckFormats = DECK_FORMATS;
  protected readonly deckFormatRows = DECK_FORMAT_ROWS;
  protected readonly shippedItems = PROJECT_SHIPPED_ITEMS;
  protected readonly wipItems = PROJECT_WIP_ITEMS;
  protected readonly shippedUpdatedIso = PROJECT_SHIPPED_UPDATED;

  protected readonly tocOpen = signal(false);
  protected readonly activeSection = signal<DiscoverSectionId>('world');
  protected readonly selectedFaction = signal<DiscoverFactionTab>('intro');
  protected readonly selectedFormat = signal<DiscoverFormatSlug>('standard');

  protected readonly activePhase = signal<string | null>(null);
  protected readonly activeCue = signal<number>(-1);
  protected readonly cuesLive = signal(false);

  protected readonly texts = computed(() => resolveDiscoverTexts(this.bootstrap.lang()));
  protected readonly worldLang = computed(() => {
    const lang = this.bootstrap.lang();
    return ['fr', 'es', 'it', 'de'].includes(lang) ? lang : 'en';
  });

  private readonly introQueue = createShuffleQueue(WORLD_SET_ARTS);
  private readonly currentSetArt = signal<WorldSetArt>(this.introQueue.next());
  protected readonly setArtChanging = signal(false);

  private readonly pickedPlayRarity = pickRandom(PLAY_ART_RARITIES);
  private readonly pickedDeckArt = pickRandom(DECK_ASIDE_ARTS);
  protected readonly joinCards = JOIN_CARDS.map((card) => ({
    ...card,
    pickedArt: pickRandom(card.art),
  }));

  protected readonly setArt = computed(() => {
    const picked = this.currentSetArt();
    const name = this.worldLang() === 'fr' ? picked.fr : picked.en;
    const altTpl = this.texts()['world.intro.art.alt'] ?? '{set}';
    return {
      src: this.bootstrap.siteUrl(`/assets/img/discover/sets/${picked.slug}.webp`),
      name,
      alt: altTpl.replace('{set}', name),
    };
  });

  protected readonly playAsideImg = computed(
    () => `${this.bootstrap.cdnUrl()}/illustrations/BISE/ALT_BISE_A_BR_58_${this.pickedPlayRarity}_FRAMELESS_T1.webp`,
  );
  protected readonly playAsideCredit = computed(() => (this.texts()['world.credit'] ?? '').replace('{artist}', 'Kevin Sidharta'));
  protected readonly bgaBadgeSrc = computed(() => {
    const lang = this.bootstrap.lang();
    const bgaLang = lang === 'fr' || lang === 'de' ? lang : 'en';
    return this.bootstrap.siteUrl(`/assets/img/bga/play_button_${bgaLang}.png`);
  });

  protected readonly deckAsideImg = computed(() => `${this.bootstrap.cdnUrl()}/illustrations/${this.pickedDeckArt.path}.webp`);
  protected readonly deckAsideCredit = computed(() =>
    (this.texts()['world.credit'] ?? '').replace('{artist}', this.pickedDeckArt.artist),
  );

  protected readonly rulesVideoSrc = computed(() => this.bootstrap.siteUrl('/assets/img/discover/day.mp4'));
  protected readonly rulesPosterSrc = computed(() => this.bootstrap.siteUrl('/assets/img/discover/day-poster.jpg'));
  protected readonly reunionLogoSrc = computed(() => this.bootstrap.siteUrl('/assets/img/discover/reunion-logo.png'));
  protected readonly bgaShortLogoSrc = computed(() => this.bootstrap.siteUrl('/assets/img/bga/short_logo.png'));

  protected readonly shippedUpdatedFormatted = computed(() => {
    const lang = this.bootstrap.lang();
    try {
      return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
        new Date(`${PROJECT_SHIPPED_UPDATED}T00:00:00Z`),
      );
    } catch {
      return PROJECT_SHIPPED_UPDATED;
    }
  });

  protected readonly playStepSegments = computed<Record<string, DiscoverRichSegment[]>>(() => {
    const texts = this.texts();
    const map: Record<string, DiscoverRichSegment[]> = {};
    for (const track of PLAY_TRACKS) {
      for (const i of this.stepNumbers) {
        const key = `play.${track.id}.step${i}`;
        map[key] = parseDiscoverRich(texts[key] ?? key);
      }
    }
    return map;
  });

  protected readonly shippedUpdatedParts = computed(() => {
    const raw = this.texts()['project.updated'] ?? '{date}';
    const [before, after = ''] = raw.split('{date}');
    return { before, after };
  });

  private readonly loadedFactionArt = signal<Partial<Record<DiscoverFaction['marker'], FactionArtPair>>>({});
  private readonly factionQueues = new Map<
    DiscoverFaction['marker'],
    { hero: ShuffleQueue<string>; card: ShuffleQueue<string> }
  >();
  private readonly cardCache = new Map<string, Promise<FactionCardArt>>();
  private readonly slotTokens = new Map<string, number>();
  private setArtToken = 0;

  private carouselPaused = false;
  private carouselTimeouts: ReturnType<typeof setTimeout>[] = [];
  private carouselIntervals: ReturnType<typeof setInterval>[] = [];
  private swapTimers: ReturnType<typeof setTimeout>[] = [];

  private observer: IntersectionObserver | null = null;
  private videoTimer: ReturnType<typeof setTimeout> | undefined;
  private videoCleanup: (() => void) | null = null;
  private initialScrollTarget: DiscoverSectionId | null = null;
  private viewReady = false;
  private readonly prevMetaDesc: string | null;
  private updatedMetaDesc = false;

  private readonly onHashChange = (): void => {
    this.applyHash(true);
  };

  constructor() {
    this.prevMetaDesc = this.meta.getTag('name="description"')?.content ?? null;
    this.initialScrollTarget = this.applyHash(false);
    effect(() => {
      const title = this.texts()['meta.title'];
      if (title) this.pageTitle.set(title);
      const description = this.texts()['meta.description'];
      if (description) {
        this.meta.updateTag({ name: 'description', content: description });
        this.updatedMetaDesc = true;
      }
    });
  }

  ngAfterViewInit(): void {
    this.viewReady = true;
    this.setupIntersectionObserver();
    this.setupGameplayVideo();
    this.restartCarousel();
    if (this.initialScrollTarget) {
      this.doc.getElementById(this.initialScrollTarget)?.scrollIntoView();
    }
    this.doc.defaultView?.addEventListener('hashchange', this.onHashChange);
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    this.videoCleanup?.();
    this.doc.defaultView?.removeEventListener('hashchange', this.onHashChange);
    this.clearCarouselTimers();
    for (const t of this.swapTimers) clearTimeout(t);
    this.swapTimers = [];
    clearTimeout(this.videoTimer);
    this.videoTimer = undefined;
    if (this.updatedMetaDesc) {
      if (this.prevMetaDesc !== null) {
        this.meta.updateTag({ name: 'description', content: this.prevMetaDesc });
      } else {
        this.meta.removeTag('name="description"');
      }
    }
  }

  protected t(key: string): string {
    return this.texts()[key] ?? key;
  }

  protected factionLogoSrc(marker: DiscoverFaction['marker']): string {
    return this.bootstrap.siteUrl(`/features/cards/assets/faction/${marker}.png`);
  }

  protected factionLinkLabel(code: DiscoverFaction['code'], slug: string): string {
    const name = this.texts()[`world.faction.${code}.name`] ?? slug;
    return (this.texts()['world.link.cards'] ?? '').replace('{faction}', name);
  }

  protected factionArt(marker: DiscoverFaction['marker']): FactionArtPair {
    return this.loadedFactionArt()[marker] ?? EMPTY_PAIR;
  }

  protected phaseIconSrc(phaseKey: string): string {
    return `${this.bootstrap.cdnUrl()}/bga/icons/${phaseKey}.png`;
  }

  protected joinCardImg(artPath: string): string {
    return `${this.bootstrap.cdnUrl()}/illustrations/${artPath}.webp`;
  }

  protected toggleToc(): void {
    this.tocOpen.update((v) => !v);
  }

  protected scrollToSection(id: DiscoverSectionId, event: Event): void {
    event.preventDefault();
    this.tocOpen.set(false);
    this.activeSection.set(id);
    this.replaceHash(`#${id}`);
    this.doc.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  protected selectFaction(slug: DiscoverFactionTab, updateHash = true): void {
    const prev = this.selectedFaction();
    const changed = slug !== prev;
    this.selectedFaction.set(slug);
    if (updateHash) this.replaceHash(`#world-${slug}`);
    if (changed) {
      this.carouselPaused = false;
      this.cancelTabTransition(prev);
      if (slug === 'intro') {
        this.advanceSetArt();
      } else {
        const faction = WORLD_FACTIONS.find((f) => f.slug === slug);
        if (faction) void this.loadFactionPair(faction.marker);
      }
      this.restartCarousel();
    }
  }

  private cancelTabTransition(tab: DiscoverFactionTab): void {
    if (tab === 'intro') {
      this.setArtToken++;
      this.setArtChanging.set(false);
      return;
    }
    const faction = WORLD_FACTIONS.find((f) => f.slug === tab);
    if (!faction) return;
    for (const slot of ['hero', 'card'] as const) {
      this.nextSlotToken(faction.marker, slot);
      if (this.factionArt(faction.marker)[slot].changing) {
        this.updateFactionSlot(faction.marker, slot, (prev) => ({ ...prev, changing: false }));
      }
    }
  }

  protected onFactionTabKeydown(event: KeyboardEvent, currentIndex: number): void {
    const order: readonly DiscoverFactionTab[] = ['intro', ...WORLD_FACTIONS.map((f) => f.slug)];
    const next = this.nextTabIndex(event, currentIndex, order.length);
    if (next === null) return;
    const slug = order[next];
    this.selectFaction(slug, true);
    this.doc.getElementById(`world-tab-${slug}`)?.focus();
  }

  protected selectFormat(slug: DiscoverFormatSlug, updateHash = true): void {
    this.selectedFormat.set(slug);
    if (updateHash) this.replaceHash(`#decks-${slug}`);
  }

  protected onFormatTabKeydown(event: KeyboardEvent, currentIndex: number): void {
    const next = this.nextTabIndex(event, currentIndex, DECK_FORMATS.length);
    if (next === null) return;
    const slug = DECK_FORMATS[next].slug;
    this.selectFormat(slug, true);
    this.doc.getElementById(`decks-tab-${slug}`)?.focus();
  }

  protected onSetArtLoad(): void {
    this.setArtChanging.set(false);
  }

  protected onFactionImgLoad(marker: DiscoverFaction['marker'], slot: FactionSlotName): void {
    this.updateFactionSlot(marker, slot, (prev) => ({ ...prev, loaded: true, changing: false }));
  }

  protected pauseCarousel(): void {
    this.carouselPaused = true;
  }

  protected resumeCarousel(): void {
    this.carouselPaused = false;
    this.restartCarousel();
  }

  private nextTabIndex(event: KeyboardEvent, currentIndex: number, length: number): number | null {
    let next: number | null = null;
    if (event.key === 'ArrowRight') next = (currentIndex + 1) % length;
    else if (event.key === 'ArrowLeft') next = (currentIndex - 1 + length) % length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = length - 1;
    if (next === null) return null;
    event.preventDefault();
    return next;
  }

  private replaceHash(hash: string): void {
    try {
      this.doc.defaultView?.history?.replaceState(null, '', hash);
    } catch {
      // Ignore History API errors in restricted environments.
    }
  }

  private applyHash(scroll: boolean): DiscoverSectionId | null {
    const hash = this.doc.defaultView?.location.hash ?? '';
    const worldMatch = /^#world-([a-z]+)$/.exec(hash);
    if (worldMatch) {
      const candidate = worldMatch[1];
      if (candidate === 'intro') {
        this.selectFaction('intro', false);
        this.activeSection.set('world');
        if (scroll) this.doc.getElementById('world')?.scrollIntoView();
        return 'world';
      }
      const matchFaction = WORLD_FACTIONS.find((f) => f.slug === candidate);
      if (matchFaction) {
        this.selectFaction(matchFaction.slug, false);
        this.activeSection.set('world');
        if (scroll) this.doc.getElementById('world')?.scrollIntoView();
        return 'world';
      }
    }
    const formatMatch = /^#decks-([a-z_]+)$/.exec(hash);
    if (formatMatch) {
      const matchFmt = DECK_FORMATS.find((f) => f.slug === formatMatch[1]);
      if (matchFmt) {
        this.selectFormat(matchFmt.slug, false);
        this.activeSection.set('decks');
        if (scroll) this.doc.getElementById('decks')?.scrollIntoView();
        return 'decks';
      }
    }
    const sectionMatch = /^#([a-z]+)$/.exec(hash);
    if (sectionMatch) {
      const matched = DISCOVER_SECTIONS.find((sec) => sec.id === sectionMatch[1]);
      if (matched) {
        this.activeSection.set(matched.id);
        if (scroll) this.doc.getElementById(matched.id)?.scrollIntoView();
        return matched.id;
      }
    }
    return null;
  }

  private prefersReducedMotion(): boolean {
    return !!this.doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }

  private getFactionQueue(marker: DiscoverFaction['marker']): { hero: ShuffleQueue<string>; card: ShuffleQueue<string> } {
    let q = this.factionQueues.get(marker);
    if (!q) {
      q = {
        hero: createShuffleQueue(WORLD_CURATED_CARDS.heros[marker]),
        card: createShuffleQueue(WORLD_CURATED_CARDS.cards[marker]),
      };
      this.factionQueues.set(marker, q);
    }
    return q;
  }

  private updateFactionSlot(
    marker: DiscoverFaction['marker'],
    slot: FactionSlotName,
    updater: (prev: FactionArtSlot) => FactionArtSlot,
  ): void {
    this.loadedFactionArt.update((prev) => {
      const existing = prev[marker] ?? EMPTY_PAIR;
      return {
        ...prev,
        [marker]: {
          ...existing,
          [slot]: updater(existing[slot]),
        },
      };
    });
  }

  private nextSlotToken(marker: DiscoverFaction['marker'], slot: FactionSlotName): number {
    const key = `${marker}:${slot}`;
    const next = (this.slotTokens.get(key) ?? 0) + 1;
    this.slotTokens.set(key, next);
    return next;
  }

  private isSlotTokenCurrent(marker: DiscoverFaction['marker'], slot: FactionSlotName, token: number): boolean {
    return !this.destroyRef.destroyed && this.slotTokens.get(`${marker}:${slot}`) === token;
  }

  private trackSwapTimer(fn: () => void, ms: number): void {
    const id = setTimeout(() => {
      this.swapTimers = this.swapTimers.filter((t) => t !== id);
      if (!this.destroyRef.destroyed) fn();
    }, ms);
    this.swapTimers.push(id);
  }

  private preloadImage(src: string, onReady: () => void, onError?: () => void): void {
    const win = this.doc.defaultView;
    if (!win || typeof win.Image !== 'function') {
      onReady();
      return;
    }
    const pre = new win.Image();
    let settled = false;
    const done = () => {
      if (settled || this.destroyRef.destroyed) return;
      settled = true;
      onReady();
    };
    pre.onload = done;
    pre.onerror = () => {
      if (settled || this.destroyRef.destroyed) return;
      settled = true;
      onError?.();
    };
    pre.src = src;
    if (pre.complete && pre.naturalWidth > 0) {
      pre.onload = null;
      pre.onerror = null;
      done();
    }
  }

  private advanceSetArt(): void {
    const next = this.introQueue.next();
    const token = ++this.setArtToken;
    this.setArtChanging.set(false);
    if (next.slug === this.currentSetArt().slug) return;
    const src = this.bootstrap.siteUrl(`/assets/img/discover/sets/${next.slug}.webp`);
    if (this.prefersReducedMotion()) {
      this.currentSetArt.set(next);
      return;
    }
    this.preloadImage(
      src,
      () => {
        if (token !== this.setArtToken || this.destroyRef.destroyed) return;
        this.setArtChanging.set(true);
        this.trackSwapTimer(() => {
          if (token !== this.setArtToken || this.destroyRef.destroyed) return;
          this.currentSetArt.set(next);
        }, SWAP_FADE_MS);
      },
      () => {
        if (token === this.setArtToken && !this.destroyRef.destroyed) {
          this.setArtChanging.set(false);
        }
      },
    );
  }

  private async loadFactionPair(marker: DiscoverFaction['marker']): Promise<void> {
    await Promise.all([this.advanceFactionSlot(marker, 'hero'), this.advanceFactionSlot(marker, 'card')]);
  }

  private async advanceFactionSlot(marker: DiscoverFaction['marker'], slot: FactionSlotName): Promise<void> {
    const q = this.getFactionQueue(marker);
    const ref = q[slot].next();
    const token = this.nextSlotToken(marker, slot);
    if (this.factionArt(marker)[slot].changing) {
      this.updateFactionSlot(marker, slot, (prev) => ({ ...prev, changing: false }));
    }
    const nextArt = await this.fetchCardArt(ref);
    if (!this.isSlotTokenCurrent(marker, slot, token)) return;

    const current = this.factionArt(marker)[slot];
    if (current.art?.src === nextArt.src) {
      if (current.changing) {
        this.updateFactionSlot(marker, slot, (prev) => ({ ...prev, changing: false }));
      }
      return;
    }

    // First image for this slot: skeleton stays until the <img> fires (load).
    if (!current.loaded) {
      this.updateFactionSlot(marker, slot, () => ({ art: nextArt, loaded: false, changing: false }));
      return;
    }

    if (this.prefersReducedMotion()) {
      this.updateFactionSlot(marker, slot, () => ({ art: nextArt, loaded: true, changing: false }));
      return;
    }

    this.preloadImage(
      nextArt.src,
      () => {
        if (!this.isSlotTokenCurrent(marker, slot, token)) return;
        this.updateFactionSlot(marker, slot, (prev) => ({ ...prev, changing: true }));
        this.trackSwapTimer(() => {
          if (!this.isSlotTokenCurrent(marker, slot, token)) return;
          this.updateFactionSlot(marker, slot, () => ({ art: nextArt, loaded: true, changing: true }));
        }, SWAP_FADE_MS);
      },
      () => {
        if (this.isSlotTokenCurrent(marker, slot, token)) {
          this.updateFactionSlot(marker, slot, (prev) => ({ ...prev, changing: false }));
        }
      },
    );
  }

  private fetchCardArt(ref: string): Promise<FactionCardArt> {
    const lang = this.worldLang();
    const cacheKey = `${lang}|${ref}`;
    const cached = this.cardCache.get(cacheKey);
    if (cached) return cached;

    const src = `${this.bootstrap.cdnUrl()}/cards/${lang}/${setOfReference(ref)}/${ref}.webp`;
    const req = firstValueFrom(this.catalog.byReference(ref, lang))
      .then((card): FactionCardArt => {
        const name =
          typeof card?.name === 'string'
            ? card.name
            : (card?.name?.[lang] ?? card?.name?.['en'] ?? Object.values(card?.name ?? {}).find(Boolean) ?? ref);
        const artist = (card?.artists ?? [])
          .map((a) => a?.name?.trim())
          .filter((a): a is string => !!a)
          .join(', ');
        const credit = artist ? (this.texts()['world.credit'] ?? '').replace('{artist}', artist) : '';
        return { src, alt: name, credit };
      })
      .catch((): FactionCardArt => {
        this.cardCache.delete(cacheKey);
        return { src, alt: ref, credit: '' };
      });
    this.cardCache.set(cacheKey, req);
    return req;
  }

  private clearCarouselTimers(): void {
    for (const t of this.carouselTimeouts) clearTimeout(t);
    for (const i of this.carouselIntervals) clearInterval(i);
    this.carouselTimeouts = [];
    this.carouselIntervals = [];
  }

  private scheduleEvery(intervalMs: number, delayMs: number, fn: () => void): void {
    const t = setTimeout(() => {
      if (this.destroyRef.destroyed) return;
      fn();
      const i = setInterval(() => {
        if (this.destroyRef.destroyed) return;
        fn();
      }, intervalMs);
      this.carouselIntervals.push(i);
    }, delayMs);
    this.carouselTimeouts.push(t);
  }

  private restartCarousel(): void {
    this.clearCarouselTimers();
    if (!this.viewReady || this.prefersReducedMotion()) return;
    const tab = this.selectedFaction();
    const guard = (fn: () => void) => () => {
      if (!this.carouselPaused && !this.doc.hidden) fn();
    };
    if (tab === 'intro') {
      this.scheduleEvery(INTRO_CAROUSEL_MS, INTRO_CAROUSEL_MS, guard(() => this.advanceSetArt()));
      return;
    }
    const faction = WORLD_FACTIONS.find((f) => f.slug === tab);
    if (!faction) return;
    this.scheduleEvery(
      FACTION_CAROUSEL_MS,
      FACTION_CAROUSEL_MS,
      guard(() => void this.advanceFactionSlot(faction.marker, 'card')),
    );
    this.scheduleEvery(
      FACTION_CAROUSEL_MS,
      FACTION_CAROUSEL_MS / 2,
      guard(() => void this.advanceFactionSlot(faction.marker, 'hero')),
    );
  }

  private setupIntersectionObserver(): void {
    const root = this.rootEl()?.nativeElement;
    if (!root || !('IntersectionObserver' in (this.doc.defaultView ?? {}))) return;
    const sectionEls = Array.from(root.querySelectorAll<HTMLElement>('.discover-section[id]'));
    if (!sectionEls.length) return;
    const visible: Record<string, boolean> = {};
    this.observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) visible[e.target.id] = e.isIntersecting;
        for (const s of sectionEls) {
          if (visible[s.id]) {
            const matched = DISCOVER_SECTIONS.find((sec) => sec.id === s.id);
            if (matched) this.activeSection.set(matched.id);
            break;
          }
        }
      },
      { rootMargin: '-25% 0px -60% 0px' },
    );
    for (const s of sectionEls) this.observer.observe(s);
  }

  private setupGameplayVideo(): void {
    const video = this.gameplayVideo()?.nativeElement;
    if (!video) return;
    if (this.prefersReducedMotion()) {
      video.removeAttribute('autoplay');
      video.pause();
      video.controls = false;
      return;
    }

    this.cuesLive.set(true);
    let holding = false;
    const rate = 0.8;
    const holdStart = 1500;
    const holdEnd = 3000;

    const update = () => {
      if (holding) return;
      let cueIdx = -1;
      for (let j = 0; j < GAMEPLAY_VIDEO_CUES.length; j++) {
        if (video.currentTime >= GAMEPLAY_VIDEO_CUES[j]) cueIdx = j;
      }
      this.activeCue.set(cueIdx);

      let phaseKey: string | null = null;
      for (const mk of GAMEPLAY_VIDEO_PHASES) {
        if (video.currentTime >= mk.at) phaseKey = mk.key;
      }
      this.activePhase.set(phaseKey);
    };

    const scheduleVideo = (fn: () => void, ms: number) => {
      clearTimeout(this.videoTimer);
      this.videoTimer = setTimeout(() => {
        this.videoTimer = undefined;
        if (!this.destroyRef.destroyed) fn();
      }, ms);
    };

    const restart = () => {
      holding = true;
      video.currentTime = 0;
      this.activePhase.set(null);
      this.activeCue.set(-1);
      scheduleVideo(() => {
        holding = false;
        update();
        video.playbackRate = rate;
        void video.play()?.catch?.(() => undefined);
      }, holdStart);
    };

    const onEnded = () => {
      scheduleVideo(restart, holdEnd);
    };

    video.muted = true;
    video.playsInline = true;
    video.loop = false;
    video.playbackRate = rate;
    video.addEventListener('timeupdate', update);
    video.addEventListener('ended', onEnded);
    this.videoCleanup = () => {
      video.removeEventListener('timeupdate', update);
      video.removeEventListener('ended', onEnded);
    };
    video.pause();
    restart();
  }
}
