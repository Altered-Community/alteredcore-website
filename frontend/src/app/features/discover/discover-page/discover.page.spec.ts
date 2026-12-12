import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { parseDiscoverRich, resolveDiscoverTexts } from '../discover-data';
import { DiscoverPage } from './discover.page';

class ImmediateImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  complete = false;
  naturalWidth = 0;
  private _src = '';
  get src(): string {
    return this._src;
  }
  set src(val: string) {
    this._src = val;
    this.complete = true;
    this.naturalWidth = 100;
    queueMicrotask(() => this.onload?.());
  }
}

describe('DiscoverPage native Angular rendering', () => {
  let http: HttpTestingController;
  let originalImage: typeof window.Image;

  beforeEach(() => {
    originalImage = window.Image;
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    window.history.replaceState(null, '', window.location.pathname);
    setRuntimeConfigForTests({
      lang: 'fr',
      uiLang: 'fr',
      services: {
        cards: 'https://cards.alteredcore.org',
        cdn: 'https://cdn.alteredcore.org',
        uniques: 'https://search.altered.re',
      },
    });
    TestBed.configureTestingModule({
      imports: [DiscoverPage],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    window.Image = originalImage;
    window.history.replaceState(null, '', window.location.pathname);
    vi.useRealTimers();
    vi.restoreAllMocks();
    try {
      http.verify();
    } finally {
      resetRuntimeConfigForTests();
      TestBed.resetTestingModule();
    }
  });

  it('parses rich Discover text markup including nested bold links without HTML injection', () => {
    expect(parseDiscoverRich('Play **Altered** on [BGA](https://boardgamearena.com) now.')).toEqual([
      { kind: 'text', text: 'Play ' },
      { kind: 'strong', text: 'Altered' },
      { kind: 'text', text: ' on ' },
      { kind: 'link', label: 'BGA', href: 'https://boardgamearena.com' },
      { kind: 'text', text: ' now.' },
    ]);

    expect(
      parseDiscoverRich('Order from [**Forgefire**](https://connect.forgefire.games/pages/product-collection-altered).'),
    ).toEqual([
      { kind: 'text', text: 'Order from ' },
      {
        kind: 'link',
        label: 'Forgefire',
        href: 'https://connect.forgefire.games/pages/product-collection-altered',
        children: [{ kind: 'strong', text: 'Forgefire' }],
      },
      { kind: 'text', text: '.' },
    ]);
  });

  it('falls back to English for unsupported languages', () => {
    const de = resolveDiscoverTexts('de');
    const en = resolveDiscoverTexts('en');
    expect(de['header.title']).toBe(en['header.title']);
  });

  it('renders bold Forgefire link and links to /pages/decks/new instead of /pages/deckbuilder', () => {
    const fixture = TestBed.createComponent(DiscoverPage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    const forgefireLink = el.querySelector<HTMLAnchorElement>('a[href*="forgefire"]');
    expect(forgefireLink).toBeTruthy();
    expect(forgefireLink?.querySelector('strong')?.textContent).toBe('Forgefire');
    expect(forgefireLink?.textContent).not.toContain('**');

    const newDeckLink = el.querySelector<HTMLAnchorElement>('a[href="/pages/decks/new"]');
    expect(newDeckLink).toBeTruthy();
    expect(el.querySelector('a[href="/pages/deckbuilder"]')).toBeNull();
  });

  it('loads faction art via CardCatalogService, uses CDN URLs, renders artist credits, and clears skeleton on img load', async () => {
    const fixture = TestBed.createComponent(DiscoverPage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelectorAll('.discover-section').length).toBe(6);
    expect(el.querySelector('#world-panel-intro')?.hasAttribute('hidden')).toBe(false);
    expect(el.querySelector('#world-panel-axiom')?.hasAttribute('hidden')).toBe(true);

    // Clicking Axiom switches tab, updates URL hash, and queries CardCatalogService (/api/cards/reference/)
    el.querySelector<HTMLButtonElement>('#world-tab-axiom')?.click();
    fixture.detectChanges();
    expect(el.querySelector('#world-panel-axiom')?.hasAttribute('hidden')).toBe(false);
    expect(window.location.hash).toBe('#world-axiom');
    expect(el.querySelectorAll('#world-panel-axiom .discover-art__frame.ac-skeleton').length).toBe(2);

    const artReqs = http.match((r) => r.url.includes('/api/cards/reference/'));
    expect(artReqs.length).toBe(2);
    for (const [idx, r] of artReqs.entries()) {
      const ref = decodeURIComponent(r.request.url.split('/').pop() ?? '');
      r.flush({
        reference: ref,
        name: { fr: `Carte FR ${idx}`, en: `Card EN ${idx}` },
        artists: [{ name: `Artiste ${idx}` }],
        imagePath: 'https://equinox-forbidden-s3.example/should-not-be-used.png',
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    // Skeleton MUST remain until images actually fire (load)
    expect(el.querySelectorAll('#world-panel-axiom .discover-art__frame.ac-skeleton').length).toBe(2);

    const imgs = [...el.querySelectorAll<HTMLImageElement>('#world-panel-axiom .discover-art__img')];
    expect(imgs).toHaveLength(2);
    expect(imgs[0].getAttribute('src')).toMatch(/^https:\/\/cdn\.alteredcore\.org\/cards\/fr\/[A-Z0-9]+\/ALT_.*\.webp$/);
    expect(imgs[0].getAttribute('src')).not.toContain('equinox-forbidden-s3');
    expect(imgs[0].getAttribute('alt')).toBe('Carte FR 0');
    expect(el.querySelector('#world-panel-axiom [data-slot="hero"] figcaption')?.textContent).toContain('Artiste 0');
    expect(el.querySelector('#world-panel-axiom [data-slot="card"] figcaption')?.textContent).toContain('Artiste 1');

    // Firing (load) on both images clears .ac-skeleton
    for (const img of imgs) img.dispatchEvent(new Event('load'));
    fixture.detectChanges();
    expect(el.querySelectorAll('#world-panel-axiom .discover-art__frame.ac-skeleton').length).toBe(0);
  });

  it('draws a fresh card pair on faction tab revisit and auto-rotates carousel while respecting hover pause', async () => {
    vi.useFakeTimers();
    window.Image = ImmediateImage as unknown as typeof window.Image;

    const fixture = TestBed.createComponent(DiscoverPage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    const initialSetSrc = el.querySelector<HTMLImageElement>('.discover-set__img')?.getAttribute('src');

    // Hovering pauses intro carousel
    const setFig = el.querySelector<HTMLElement>('.discover-set')!;
    setFig.dispatchEvent(new Event('mouseenter'));
    await vi.advanceTimersByTimeAsync(6000);
    fixture.detectChanges();
    expect(el.querySelector<HTMLImageElement>('.discover-set__img')?.getAttribute('src')).toBe(initialSetSrc);

    // Leaving resumes intro carousel and rotates after 5000ms + 300ms fade
    setFig.dispatchEvent(new Event('mouseleave'));
    await vi.advanceTimersByTimeAsync(5400);
    fixture.detectChanges();
    const rotatedSetSrc = el.querySelector<HTMLImageElement>('.discover-set__img')?.getAttribute('src');
    expect(rotatedSetSrc).not.toBe(initialSetSrc);

    // Switch to Axiom and load initial pair
    el.querySelector<HTMLButtonElement>('#world-tab-axiom')?.click();
    fixture.detectChanges();
    const firstReqs = http.match((r) => r.url.includes('/api/cards/reference/'));
    expect(firstReqs).toHaveLength(2);
    const firstRefs = firstReqs.map((r) => decodeURIComponent(r.request.url.split('/').pop() ?? ''));
    for (const r of firstReqs) {
      const ref = decodeURIComponent(r.request.url.split('/').pop() ?? '');
      r.flush({ reference: ref, name: { fr: ref }, artists: [{ name: 'Artist' }] });
    }
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    for (const img of el.querySelectorAll<HTMLImageElement>('#world-panel-axiom .discover-art__img')) {
      img.dispatchEvent(new Event('load'));
    }
    fixture.detectChanges();

    // After 3000ms, the hero slot rotates to the next hero in the shuffled queue
    await vi.advanceTimersByTimeAsync(3400);
    const heroRotateReqs = http.match((r) => r.url.includes('/api/cards/reference/'));
    expect(heroRotateReqs).toHaveLength(1);
    const nextHeroRef = decodeURIComponent(heroRotateReqs[0].request.url.split('/').pop() ?? '');
    expect(nextHeroRef).not.toBe(firstRefs[0]);
    heroRotateReqs[0].flush({ reference: nextHeroRef, name: { fr: nextHeroRef }, artists: [{ name: 'Artist 2' }] });
    await vi.advanceTimersByTimeAsync(400);
    fixture.detectChanges();
    expect(el.querySelector<HTMLImageElement>('#world-panel-axiom [data-slot="hero"] img')?.getAttribute('src')).toContain(nextHeroRef);

    // Leaving Axiom to Bravos and returning draws a fresh pair for Axiom
    el.querySelector<HTMLButtonElement>('#world-tab-bravos')?.click();
    fixture.detectChanges();
    for (const r of http.match((r) => r.url.includes('/api/cards/reference/'))) {
      const ref = decodeURIComponent(r.request.url.split('/').pop() ?? '');
      r.flush({ reference: ref, name: { fr: ref }, artists: [{ name: 'Bravos Artist' }] });
    }
    await vi.advanceTimersByTimeAsync(0);

    el.querySelector<HTMLButtonElement>('#world-tab-axiom')?.click();
    fixture.detectChanges();
    const revisitReqs = http.match((r) => r.url.includes('/api/cards/reference/'));
    expect(revisitReqs).toHaveLength(2);
    for (const r of revisitReqs) {
      const ref = decodeURIComponent(r.request.url.split('/').pop() ?? '');
      r.flush({ reference: ref, name: { fr: ref }, artists: [{ name: 'Revisit Artist' }] });
    }
    await vi.advanceTimersByTimeAsync(400);
    fixture.detectChanges();
    fixture.destroy();
  });

  it('syncs URL hashes for formats, sections, hashchange, and scrolls initial deep-link anchor', () => {
    const origScrollIntoView = Element.prototype.scrollIntoView;
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;
    window.history.replaceState(null, '', '#decks-frontier');

    try {
      const fixture = TestBed.createComponent(DiscoverPage);
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;

      expect(el.querySelector('#decks-panel-frontier')?.hasAttribute('hidden')).toBe(false);
      expect(el.querySelector('#decks-panel-standard')?.hasAttribute('hidden')).toBe(true);
      expect(scrollSpy).toHaveBeenCalled();

      // Keyboard ArrowRight on format tab moves to Draft and syncs hash
      const frontierTab = el.querySelector<HTMLButtonElement>('#decks-tab-frontier');
      frontierTab?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      fixture.detectChanges();
      expect(el.querySelector('#decks-panel-draft')?.hasAttribute('hidden')).toBe(false);
      expect(window.location.hash).toBe('#decks-draft');

      // Clicking TOC link updates hash to #gameplay
      el.querySelector<HTMLAnchorElement>('.ac-toc__list a[href="#gameplay"]')?.click();
      fixture.detectChanges();
      expect(window.location.hash).toBe('#gameplay');

      // hashchange event switches tab and scrolls
      scrollSpy.mockClear();
      window.history.replaceState(null, '', '#decks-nuc');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      fixture.detectChanges();
      expect(el.querySelector('#decks-panel-nuc')?.hasAttribute('hidden')).toBe(false);
      expect(scrollSpy).toHaveBeenCalled();
      fixture.destroy();
    } finally {
      Element.prototype.scrollIntoView = origScrollIntoView;
    }
  });

  it('pauses carousel when document is hidden and disables auto-rotation under prefers-reduced-motion', async () => {
    vi.useFakeTimers();
    window.Image = ImmediateImage as unknown as typeof window.Image;

    // Case 1: hidden tab prevents rotation
    const hiddenSpy = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const fixture1 = TestBed.createComponent(DiscoverPage);
    fixture1.detectChanges();
    const initialSrc1 = (fixture1.nativeElement as HTMLElement)
      .querySelector<HTMLImageElement>('.discover-set__img')
      ?.getAttribute('src');
    await vi.advanceTimersByTimeAsync(11000);
    fixture1.detectChanges();
    expect(
      (fixture1.nativeElement as HTMLElement).querySelector<HTMLImageElement>('.discover-set__img')?.getAttribute('src'),
    ).toBe(initialSrc1);
    fixture1.destroy();
    hiddenSpy.mockRestore();

    // Case 2: prefers-reduced-motion disables rotation
    const origMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })) as unknown as typeof window.matchMedia;

    try {
      const fixture2 = TestBed.createComponent(DiscoverPage);
      fixture2.detectChanges();
      const initialSrc2 = (fixture2.nativeElement as HTMLElement)
        .querySelector<HTMLImageElement>('.discover-set__img')
        ?.getAttribute('src');
      await vi.advanceTimersByTimeAsync(11000);
      fixture2.detectChanges();
      expect(
        (fixture2.nativeElement as HTMLElement).querySelector<HTMLImageElement>('.discover-set__img')?.getAttribute('src'),
      ).toBe(initialSrc2);
      fixture2.destroy();
    } finally {
      window.matchMedia = origMatchMedia;
    }
  });

  it('formats shippedUpdatedFormatted in UTC and updates meta description without static video autoplay', () => {
    const dtfSpy = vi.spyOn(Intl, 'DateTimeFormat');
    const fixture = TestBed.createComponent(DiscoverPage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    const timeEl = el.querySelector<HTMLTimeElement>('.discover-project__updated time');
    expect(timeEl?.getAttribute('datetime')).toBe('2026-10-16');
    expect(timeEl?.textContent).toContain('16');
    expect(dtfSpy).toHaveBeenCalledWith('fr', expect.objectContaining({ timeZone: 'UTC' }));

    const metaDesc = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    expect(metaDesc?.content).toBe(resolveDiscoverTexts('fr')['meta.description']);

    const video = el.querySelector<HTMLVideoElement>('video.discover-visual__video');
    expect(video?.hasAttribute('autoplay')).toBe(false);

    fixture.destroy();
    expect(document.querySelector('meta[name="description"]')).toBeNull();
  });

  it('clears setArtChanging and faction slot changing on preload error, supersede, and resets hover pause on tab switch', async () => {
    vi.useFakeTimers();
    let mode: 'ok' | 'fail' = 'ok';
    class ControlledImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      complete = false;
      naturalWidth = 0;
      set src(_val: string) {
        if (mode === 'ok') {
          this.complete = true;
          this.naturalWidth = 100;
          queueMicrotask(() => this.onload?.());
        } else {
          queueMicrotask(() => this.onerror?.());
        }
      }
    }
    window.Image = ControlledImage as unknown as typeof window.Image;

    const fixture = TestBed.createComponent(DiscoverPage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    // Trigger intro rotation so setArtChanging enters true (mid 300ms fade)
    await vi.advanceTimersByTimeAsync(5000);
    fixture.detectChanges();
    expect(el.querySelector('.discover-set__img')?.classList.contains('is-changing')).toBe(true);

    // Hover to pause, then supersede by switching away to Axiom before fade finishes
    el.querySelector('.discover-set')?.dispatchEvent(new Event('mouseenter'));
    el.querySelector<HTMLButtonElement>('#world-tab-axiom')?.click();
    fixture.detectChanges();
    expect(el.querySelector('.discover-set__img')?.classList.contains('is-changing')).toBe(false);

    // Load initial Axiom pair
    for (const r of http.match((req) => req.url.includes('/api/cards/reference/'))) {
      const ref = decodeURIComponent(r.request.url.split('/').pop() ?? '');
      r.flush({ reference: ref, name: { fr: ref }, artists: [{ name: 'Artist' }] });
    }
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    for (const img of el.querySelectorAll<HTMLImageElement>('#world-panel-axiom .discover-art__img')) {
      img.dispatchEvent(new Event('load'));
    }
    fixture.detectChanges();

    // Fail preload on next Axiom hero auto-rotation (also proves hover pause cleared on tab change)
    mode = 'fail';
    await vi.advanceTimersByTimeAsync(3000);
    const rotateReqs = http.match((req) => req.url.includes('/api/cards/reference/'));
    expect(rotateReqs).toHaveLength(1);
    const nextRef = decodeURIComponent(rotateReqs[0].request.url.split('/').pop() ?? '');
    rotateReqs[0].flush({ reference: nextRef, name: { fr: nextRef }, artists: [{ name: 'Artist 2' }] });
    await vi.advanceTimersByTimeAsync(50);
    fixture.detectChanges();
    expect(el.querySelector('#world-panel-axiom [data-slot="hero"] img')?.classList.contains('is-changing')).toBe(false);

    // Return to intro while preload fails: changing stays false
    el.querySelector<HTMLButtonElement>('#world-tab-intro')?.click();
    await vi.advanceTimersByTimeAsync(50);
    fixture.detectChanges();
    expect(el.querySelector('.discover-set__img')?.classList.contains('is-changing')).toBe(false);

    fixture.destroy();
  });

  it('loads faction art on initial #world-axiom deep link and switches on hashchange to #world-bravos', async () => {
    const origScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = vi.fn();
    window.history.replaceState(null, '', '#world-axiom');

    try {
      const fixture = TestBed.createComponent(DiscoverPage);
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;

      expect(el.querySelector('#world-panel-axiom')?.hasAttribute('hidden')).toBe(false);
      expect(el.querySelector('#world-panel-intro')?.hasAttribute('hidden')).toBe(true);
      const axReqs = http.match((r) => r.url.includes('/api/cards/reference/'));
      expect(axReqs).toHaveLength(2);
      for (const r of axReqs) {
        const ref = decodeURIComponent(r.request.url.split('/').pop() ?? '');
        r.flush({ reference: ref, name: { fr: ref }, artists: [{ name: 'Axiom Artist' }] });
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
      fixture.detectChanges();

      window.history.replaceState(null, '', '#world-bravos');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      fixture.detectChanges();
      expect(el.querySelector('#world-panel-bravos')?.hasAttribute('hidden')).toBe(false);
      expect(el.querySelector('#world-panel-axiom')?.hasAttribute('hidden')).toBe(true);
      const brReqs = http.match((r) => r.url.includes('/api/cards/reference/'));
      expect(brReqs).toHaveLength(2);
      for (const r of brReqs) {
        const ref = decodeURIComponent(r.request.url.split('/').pop() ?? '');
        r.flush({ reference: ref, name: { fr: ref }, artists: [{ name: 'Bravos Artist' }] });
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
      fixture.detectChanges();
      fixture.destroy();
    } finally {
      Element.prototype.scrollIntoView = origScrollIntoView;
    }
  });

  it('pauses carousel and gameplay video while off-screen via IntersectionObserver, falls back when video.play() rejects, and uses <ac-icon> for intro glyph (NED-003, NED-004, CHK-011)', async () => {
    vi.useFakeTimers();
    window.Image = ImmediateImage as unknown as typeof window.Image;
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockRejectedValue(new Error('NotAllowed'));

    const observers: { cb: IntersectionObserverCallback; targets: Element[]; disconnect: ReturnType<typeof vi.fn> }[] = [];
    const origIO = window.IntersectionObserver;
    class FakeIO {
      private readonly entry;
      constructor(cb: IntersectionObserverCallback) {
        this.entry = { cb, targets: [] as Element[], disconnect: vi.fn() };
        observers.push(this.entry);
      }
      observe(target: Element) {
        this.entry.targets.push(target);
      }
      unobserve() {
        /* noop */
      }
      disconnect() {
        this.entry.disconnect();
      }
      takeRecords() {
        return [];
      }
    }
    window.IntersectionObserver = FakeIO as unknown as typeof IntersectionObserver;

    try {
      const fixture = TestBed.createComponent(DiscoverPage);
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;

      // CHK-011: raw <i> replaced with <ac-icon>
      expect(el.querySelector('#world-tab-intro ac-icon')).not.toBeNull();
      expect(el.querySelector('#world-tab-intro > i')).toBeNull();

      const initialSrc = el.querySelector<HTMLImageElement>('.discover-set__img')?.getAttribute('src');
      // Off-screen: neither carousel nor gameplay video starts
      await vi.advanceTimersByTimeAsync(11000);
      fixture.detectChanges();
      expect(el.querySelector<HTMLImageElement>('.discover-set__img')?.getAttribute('src')).toBe(initialSrc);
      expect(playSpy).not.toHaveBeenCalled();

      // Enter viewport for all observed sections
      for (const o of observers) {
        o.cb(
          o.targets.map((target) => ({ target, isIntersecting: true }) as IntersectionObserverEntry),
          {} as IntersectionObserver,
        );
      }
      await vi.advanceTimersByTimeAsync(5400);
      fixture.detectChanges();
      expect(el.querySelector<HTMLImageElement>('.discover-set__img')?.getAttribute('src')).not.toBe(initialSrc);
      expect(playSpy).toHaveBeenCalledTimes(1);
      // Rejected play() disables cuesLive (all cues stay visible) and enables native controls
      const video = el.querySelector<HTMLVideoElement>('video.discover-visual__video')!;
      expect(video.controls).toBe(true);
      expect(el.querySelector('.discover-visual__cues.is-live')).toBeNull();

      fixture.destroy();
      for (const o of observers) {
        expect(o.disconnect).toHaveBeenCalled();
      }
    } finally {
      window.IntersectionObserver = origIO;
    }
  });
});
