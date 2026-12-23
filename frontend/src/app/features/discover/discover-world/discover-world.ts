import { DOCUMENT } from '@angular/common';
import { AfterViewInit, Component, DestroyRef, ElementRef, OnDestroy, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { factionIconSrc } from '../../../core/assets';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { AcFeatureLink } from '../../../ui/feature-link/feature-link';
import { AcIcon } from '../../../ui/icon';
import { setOfReference } from '../../shared/domain/card-art';
import { CardCatalogService } from '../../shared/domain/card-catalog.service';
import {
  WORLD_CURATED_CARDS,
  WORLD_FACTIONS,
  WORLD_SET_ARTS,
  createShuffleQueue,
  nextDiscoverTabIndex,
  type DiscoverFaction,
  type DiscoverFactionTab,
  type DiscoverTexts,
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
  selector: 'app-discover-world',
  imports: [AcIcon, AcFeatureLink],
  templateUrl: './discover-world.html',
  styleUrl: './discover-world.scss',
})
export class DiscoverWorld implements OnInit, AfterViewInit, OnDestroy {
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly catalog = inject(CardCatalogService);
  private readonly doc = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly hostEl = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly texts = input.required<DiscoverTexts>();
  readonly worldLang = input.required<string>();
  readonly selectedFaction = input.required<DiscoverFactionTab>();
  readonly factionSelected = output<DiscoverFactionTab>();

  protected readonly factions = WORLD_FACTIONS;
  protected readonly introBlocks = [1, 2, 3] as const;

  private readonly introQueue = createShuffleQueue(WORLD_SET_ARTS);
  private readonly currentSetArt = signal<WorldSetArt>(this.introQueue.next());
  protected readonly setArtChanging = signal(false);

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

  private readonly loadedFactionArt = signal<Partial<Record<DiscoverFaction['marker'], FactionArtPair>>>({});
  private readonly factionQueues = new Map<
    DiscoverFaction['marker'],
    { hero: ShuffleQueue<string>; card: ShuffleQueue<string> }
  >();
  private readonly cardCache = new Map<string, Promise<FactionCardArt>>();
  private readonly slotTokens = new Map<string, number>();
  private setArtToken = 0;

  private activeTab: DiscoverFactionTab = 'intro';
  private carouselPaused = false;
  private inViewport = true;
  private viewportObserver: IntersectionObserver | null = null;
  private carouselTimeouts: ReturnType<typeof setTimeout>[] = [];
  private carouselIntervals: ReturnType<typeof setInterval>[] = [];
  private swapTimers: ReturnType<typeof setTimeout>[] = [];
  private viewReady = false;

  ngOnInit(): void {
    const initial = this.selectedFaction();
    this.activeTab = initial;
    if (initial !== 'intro') {
      const faction = WORLD_FACTIONS.find((f) => f.slug === initial);
      if (faction) void this.loadFactionPair(faction.marker);
    }
  }

  ngAfterViewInit(): void {
    this.viewReady = true;
    const win = this.doc.defaultView;
    const IO =
      win?.IntersectionObserver ?? (typeof IntersectionObserver === 'function' ? IntersectionObserver : undefined);
    if (IO) {
      this.inViewport = false;
      this.viewportObserver = new IO((entries) => {
        if (this.destroyRef.destroyed) return;
        const visible = entries.some((e) => e.isIntersecting);
        if (visible === this.inViewport) return;
        this.inViewport = visible;
        if (visible) this.restartCarousel();
        else this.clearCarouselTimers();
      });
      this.viewportObserver.observe(this.hostEl.nativeElement);
      return;
    }
    this.restartCarousel();
  }

  ngOnDestroy(): void {
    this.viewportObserver?.disconnect();
    this.viewportObserver = null;
    this.clearCarouselTimers();
    for (const t of this.swapTimers) clearTimeout(t);
    this.swapTimers = [];
  }

  /** Synchronizes internal carousel/art transition state when the parent updates the tab (e.g. hashchange). */
  syncFaction(slug: DiscoverFactionTab): void {
    const prev = this.activeTab;
    if (slug === prev) return;
    this.activeTab = slug;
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

  protected t(key: string): string {
    return this.texts()[key] ?? key;
  }

  protected factionLogoSrc(marker: DiscoverFaction['marker']): string {
    return factionIconSrc(marker);
  }

  protected factionLinkLabel(code: DiscoverFaction['code'], slug: string): string {
    const name = this.texts()[`world.faction.${code}.name`] ?? slug;
    return (this.texts()['world.link.cards'] ?? '').replace('{faction}', name);
  }

  protected factionArt(marker: DiscoverFaction['marker']): FactionArtPair {
    return this.loadedFactionArt()[marker] ?? EMPTY_PAIR;
  }

  protected selectFaction(slug: DiscoverFactionTab): void {
    this.factionSelected.emit(slug);
    this.syncFaction(slug);
  }

  protected onFactionTabKeydown(event: KeyboardEvent, currentIndex: number): void {
    const order: readonly DiscoverFactionTab[] = ['intro', ...WORLD_FACTIONS.map((f) => f.slug)];
    const next = nextDiscoverTabIndex(event, currentIndex, order.length);
    if (next === null) return;
    const slug = order[next];
    this.selectFaction(slug);
    this.doc.getElementById(`world-tab-${slug}`)?.focus();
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

  protected onContainerFocusOut(event: FocusEvent): void {
    const container = event.currentTarget;
    const next = event.relatedTarget;
    if (container instanceof HTMLElement && next instanceof Node && container.contains(next)) return;
    this.resumeCarousel();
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
    if (!this.viewReady || !this.inViewport || this.prefersReducedMotion()) return;
    const tab = this.activeTab;
    const guard = (fn: () => void) => () => {
      if (!this.carouselPaused && this.inViewport && !this.doc.hidden) fn();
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
}
