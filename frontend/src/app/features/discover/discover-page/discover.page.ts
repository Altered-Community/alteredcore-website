import { DOCUMENT } from '@angular/common';
import { AfterViewInit, Component, ElementRef, OnDestroy, computed, effect, inject, signal, viewChild } from '@angular/core';
import { Meta } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { PageTitle } from '../../../core/router/ac-title.strategy';
import { AcFeatureLink } from '../../../ui/feature-link/feature-link';
import { AcIcon } from '../../../ui/icon';
import {
  DECK_FORMATS,
  DISCOVER_SECTIONS,
  JOIN_CARDS,
  PLAY_ART_RARITIES,
  PLAY_TRACKS,
  PROJECT_SHIPPED_ITEMS,
  PROJECT_SHIPPED_UPDATED,
  PROJECT_WIP_ITEMS,
  WORLD_FACTIONS,
  parseDiscoverRich,
  pickRandom,
  resolveDiscoverTexts,
  type DiscoverFactionTab,
  type DiscoverFormatSlug,
  type DiscoverRichSegment,
  type DiscoverSectionId,
} from '../discover-data';
import { DiscoverDecks } from '../discover-decks/discover-decks';
import { DiscoverGameplay } from '../discover-gameplay/discover-gameplay';
import { DiscoverWorld } from '../discover-world/discover-world';

@Component({
  selector: 'app-discover-page',
  imports: [RouterLink, AcIcon, AcFeatureLink, DiscoverWorld, DiscoverGameplay, DiscoverDecks],
  templateUrl: './discover.page.html',
  styleUrl: './discover.page.scss',
})
export class DiscoverPage implements AfterViewInit, OnDestroy {
  private readonly bootstrap = inject(SiteBootstrapService);
  protected readonly features = inject(FeatureAccess);
  private readonly pageTitle = inject(PageTitle);
  private readonly meta = inject(Meta);
  private readonly doc = inject(DOCUMENT);

  private readonly rootEl = viewChild<ElementRef<HTMLElement>>('root');
  private readonly worldSection = viewChild(DiscoverWorld);

  protected readonly sections = DISCOVER_SECTIONS;
  protected readonly playTracks = PLAY_TRACKS;
  protected readonly stepNumbers = [1, 2, 3] as const;
  protected readonly shippedItems = PROJECT_SHIPPED_ITEMS;
  protected readonly wipItems = PROJECT_WIP_ITEMS;
  protected readonly shippedUpdatedIso = PROJECT_SHIPPED_UPDATED;

  protected readonly tocOpen = signal(false);
  protected readonly activeSection = signal<DiscoverSectionId>('world');
  protected readonly selectedFaction = signal<DiscoverFactionTab>('intro');
  protected readonly selectedFormat = signal<DiscoverFormatSlug>('standard');

  protected readonly texts = computed(() => resolveDiscoverTexts(this.bootstrap.lang()));
  protected readonly worldLang = computed(() => {
    const lang = this.bootstrap.lang();
    return ['fr', 'es', 'it', 'de'].includes(lang) ? lang : 'en';
  });

  private readonly pickedPlayRarity = pickRandom(PLAY_ART_RARITIES);
  protected readonly joinCards = JOIN_CARDS.map((card) => ({
    ...card,
    pickedArt: pickRandom(card.art),
  }));

  protected readonly playAsideImg = computed(
    () => `${this.bootstrap.cdnUrl()}/illustrations/BISE/ALT_BISE_A_BR_58_${this.pickedPlayRarity}_FRAMELESS_T1.webp`,
  );
  protected readonly playAsideCredit = computed(() => (this.texts()['world.credit'] ?? '').replace('{artist}', 'Kevin Sidharta'));
  protected readonly bgaBadgeSrc = computed(() => {
    const lang = this.bootstrap.lang();
    const bgaLang = lang === 'fr' || lang === 'de' ? lang : 'en';
    return this.bootstrap.siteUrl(`/assets/img/bga/play_button_${bgaLang}.png`);
  });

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

  private observer: IntersectionObserver | null = null;
  private initialScrollTarget: DiscoverSectionId | null = null;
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
    this.setupIntersectionObserver();
    if (this.initialScrollTarget) {
      this.doc.getElementById(this.initialScrollTarget)?.scrollIntoView();
    }
    this.doc.defaultView?.addEventListener('hashchange', this.onHashChange);
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
    this.doc.defaultView?.removeEventListener('hashchange', this.onHashChange);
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

  protected onFactionSelected(slug: DiscoverFactionTab, updateHash = true): void {
    this.selectedFaction.set(slug);
    if (updateHash) this.replaceHash(`#world-${slug}`);
  }

  protected onFormatSelected(slug: DiscoverFormatSlug, updateHash = true): void {
    this.selectedFormat.set(slug);
    if (updateHash) this.replaceHash(`#decks-${slug}`);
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
        this.onFactionSelected('intro', false);
        this.worldSection()?.syncFaction('intro');
        this.activeSection.set('world');
        if (scroll) this.doc.getElementById('world')?.scrollIntoView();
        return 'world';
      }
      const matchFaction = WORLD_FACTIONS.find((f) => f.slug === candidate);
      if (matchFaction) {
        this.onFactionSelected(matchFaction.slug, false);
        this.worldSection()?.syncFaction(matchFaction.slug);
        this.activeSection.set('world');
        if (scroll) this.doc.getElementById('world')?.scrollIntoView();
        return 'world';
      }
    }
    const formatMatch = /^#decks-([a-z_]+)$/.exec(hash);
    if (formatMatch) {
      const matchFmt = DECK_FORMATS.find((f) => f.slug === formatMatch[1]);
      if (matchFmt) {
        this.onFormatSelected(matchFmt.slug, false);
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
}
