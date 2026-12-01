import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { AfterViewInit, Component, DestroyRef, ElementRef, OnDestroy, computed, effect, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { PageTitle } from '../../../core/router/ac-title.strategy';
import { AcFeatureLink } from '../../../ui/feature-link/feature-link';
import { AcIcon } from '../../../ui/icon';
import { cardImageUrl } from '../../shared/domain/card-art';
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
  parseDiscoverRich,
  pickRandom,
  resolveDiscoverTexts,
  type DiscoverFaction,
  type DiscoverFactionTab,
  type DiscoverFormatSlug,
  type DiscoverRichSegment,
  type DiscoverSectionId,
} from '../discover-data';

interface FactionCardArt {
  src: string;
  alt: string;
  credit: string;
}

interface FactionArtPair {
  hero: FactionCardArt | null;
  card: FactionCardArt | null;
}

interface RawCardArtInfo {
  name?: string | Record<string, string>;
  imagePath?: string | Record<string, string>;
  artists?: { name?: string }[];
}

@Component({
  selector: 'app-discover-page',
  imports: [RouterLink, AcIcon, AcFeatureLink],
  templateUrl: './discover.page.html',
  styleUrl: './discover.page.scss',
})
export class DiscoverPage implements AfterViewInit, OnDestroy {
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly http = inject(HttpClient);
  private readonly pageTitle = inject(PageTitle);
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

  private readonly pickedSetArt = pickRandom(WORLD_SET_ARTS);
  private readonly pickedPlayRarity = pickRandom(PLAY_ART_RARITIES);
  private readonly pickedDeckArt = pickRandom(DECK_ASIDE_ARTS);
  protected readonly joinCards = JOIN_CARDS.map((card) => ({
    ...card,
    pickedArt: pickRandom(card.art),
  }));

  protected readonly setArt = computed(() => {
    const name = this.worldLang() === 'fr' ? this.pickedSetArt.fr : this.pickedSetArt.en;
    const altTpl = this.texts()['world.intro.art.alt'] ?? '{set}';
    return {
      src: this.bootstrap.siteUrl(`/assets/img/discover/sets/${this.pickedSetArt.slug}.webp`),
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
      return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', year: 'numeric' }).format(
        new Date(`${PROJECT_SHIPPED_UPDATED}T00:00:00Z`),
      );
    } catch {
      return PROJECT_SHIPPED_UPDATED;
    }
  });

  protected readonly shippedUpdatedParts = computed(() => {
    const raw = this.texts()['project.updated'] ?? '{date}';
    const [before, after = ''] = raw.split('{date}');
    return { before, after };
  });

  private readonly loadedFactionArt = signal<Partial<Record<DiscoverFaction['marker'], FactionArtPair>>>({});
  private readonly loadingFactions = new Set<string>();

  private observer: IntersectionObserver | null = null;
  private videoTimers: ReturnType<typeof setTimeout>[] = [];
  private videoCleanup: (() => void) | null = null;

  constructor() {
    this.applyInitialHash();
    effect(() => {
      const title = this.texts()['meta.title'];
      if (title) this.pageTitle.set(title);
    });
    effect(() => {
      const slug = this.selectedFaction();
      const faction = WORLD_FACTIONS.find((f) => f.slug === slug);
      if (faction) void this.ensureFactionArt(faction.marker);
    });
  }

  ngAfterViewInit(): void {
    this.setupIntersectionObserver();
    this.setupGameplayVideo();
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    this.videoCleanup?.();
    for (const t of this.videoTimers) clearTimeout(t);
    this.videoTimers = [];
  }

  protected t(key: string): string {
    return this.texts()[key] ?? key;
  }

  protected rich(key: string): DiscoverRichSegment[] {
    return parseDiscoverRich(this.t(key));
  }

  protected factionLogoSrc(marker: DiscoverFaction['marker']): string {
    return this.bootstrap.siteUrl(`/features/cards/assets/faction/${marker}.png`);
  }

  protected factionLinkLabel(code: DiscoverFaction['code'], slug: string): string {
    const name = this.texts()[`world.faction.${code}.name`] ?? slug;
    return (this.texts()['world.link.cards'] ?? '').replace('{faction}', name);
  }

  protected factionArt(marker: DiscoverFaction['marker']): FactionArtPair {
    return this.loadedFactionArt()[marker] ?? { hero: null, card: null };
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
    this.doc.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  protected selectFaction(slug: DiscoverFactionTab): void {
    this.selectedFaction.set(slug);
  }

  protected onFactionTabKeydown(event: KeyboardEvent, currentIndex: number): void {
    const order: readonly DiscoverFactionTab[] = ['intro', ...WORLD_FACTIONS.map((f) => f.slug)];
    const next = this.nextTabIndex(event, currentIndex, order.length);
    if (next === null) return;
    const slug = order[next];
    this.selectedFaction.set(slug);
    this.doc.getElementById(`world-tab-${slug}`)?.focus();
  }

  protected selectFormat(slug: DiscoverFormatSlug): void {
    this.selectedFormat.set(slug);
  }

  protected onFormatTabKeydown(event: KeyboardEvent, currentIndex: number): void {
    const next = this.nextTabIndex(event, currentIndex, DECK_FORMATS.length);
    if (next === null) return;
    const slug = DECK_FORMATS[next].slug;
    this.selectedFormat.set(slug);
    this.doc.getElementById(`decks-tab-${slug}`)?.focus();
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

  private applyInitialHash(): void {
    const hash = this.doc.defaultView?.location.hash ?? '';
    const worldMatch = /^#world-([a-z]+)$/.exec(hash);
    if (worldMatch) {
      const candidate = worldMatch[1];
      if (candidate === 'intro') {
        this.selectedFaction.set('intro');
      } else {
        const matchFaction = WORLD_FACTIONS.find((f) => f.slug === candidate);
        if (matchFaction) this.selectedFaction.set(matchFaction.slug);
      }
    }
    const formatMatch = /^#decks-([a-z_]+)$/.exec(hash);
    if (formatMatch) {
      const matchFmt = DECK_FORMATS.find((f) => f.slug === formatMatch[1]);
      if (matchFmt) this.selectedFormat.set(matchFmt.slug);
    }
  }

  private async ensureFactionArt(marker: DiscoverFaction['marker']): Promise<void> {
    if (this.loadedFactionArt()[marker] || this.loadingFactions.has(marker)) return;
    this.loadingFactions.add(marker);
    const heroRef = pickRandom(WORLD_CURATED_CARDS.heros[marker]);
    const cardRef = pickRandom(WORLD_CURATED_CARDS.cards[marker]);
    const [hero, card] = await Promise.all([this.fetchCardArt(heroRef), this.fetchCardArt(cardRef)]);
    this.loadedFactionArt.update((prev) => ({ ...prev, [marker]: { hero, card } }));
  }

  private async fetchCardArt(ref: string): Promise<FactionCardArt> {
    const lang = this.worldLang();
    const cardsApi = this.bootstrap.cardsApiUrl();
    const fallbackSrc = cardImageUrl(ref, lang === 'fr' ? 'fr' : 'en');
    if (!cardsApi) return { src: fallbackSrc, alt: ref, credit: '' };
    try {
      const data = await firstValueFrom(
        this.http.get<RawCardArtInfo>(`${cardsApi}/api/cards/${encodeURIComponent(ref)}`, {
          params: { locale: lang },
        }),
      );
      const name =
        typeof data?.name === 'string'
          ? data.name
          : (data?.name?.[lang] ?? data?.name?.['en'] ?? ref);
      const rawImg =
        typeof data?.imagePath === 'string'
          ? data.imagePath
          : (data?.imagePath?.[lang] ?? data?.imagePath?.['en'] ?? '');
      const artist = (data?.artists ?? [])
        .map((a) => a?.name?.trim())
        .filter((a): a is string => !!a)
        .join(', ');
      const credit = artist ? (this.texts()['world.credit'] ?? '').replace('{artist}', artist) : '';
      return { src: rawImg || fallbackSrc, alt: name, credit };
    } catch {
      return { src: fallbackSrc, alt: ref, credit: '' };
    }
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
    const win = this.doc.defaultView;
    if (win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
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

    const restart = () => {
      holding = true;
      video.currentTime = 0;
      this.activePhase.set(null);
      this.activeCue.set(-1);
      this.videoTimers.push(
        setTimeout(() => {
          if (this.destroyRef.destroyed) return;
          holding = false;
          update();
          video.playbackRate = rate;
          void video.play().catch(() => undefined);
        }, holdStart),
      );
    };

    const onEnded = () => {
      this.videoTimers.push(setTimeout(restart, holdEnd));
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
