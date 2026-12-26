import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { RULES_OBSERVED_IDS, getRulesTocSections } from '../rules-toc';
import { RulesPage } from './rules.page';

// The rules content is a lazy-loaded component (~1,800 lines of template): on a loaded CI runner
// it can take more than a few hundred ms to mount, so wait for it and fail loudly on timeout.
async function waitForContent(el: HTMLElement): Promise<void> {
  await vi.waitFor(
    () => {
      if (!el.querySelector('section#mots-cles')) throw new Error('rules content not mounted yet');
    },
    { timeout: 2000, interval: 10 },
  );
}

describe('RulesPage', () => {
  afterEach(() => {
    window.history.replaceState(null, '', window.location.pathname);
    vi.restoreAllMocks();
    resetRuntimeConfigForTests();
    TestBed.resetTestingModule();
  });

  function setup(lang: 'fr' | 'en' | 'de'): void {
    setRuntimeConfigForTests({
      baseUrl: '',
      lang,
      uiLang: lang === 'fr' ? 'fr' : 'en',
      services: {
        cards: 'https://cards.alteredcore.org',
        cdn: 'https://cdn.alteredcore.org',
        uniques: 'https://search.altered.re',
      },
    });
    TestBed.configureTestingModule({
      imports: [RulesPage],
      providers: [{ provide: DOCUMENT, useValue: document }],
    });
  }

  it('renders French content with static rules PDF, zones-layout-fr, CDN cards, biome icons, and no fallback notice', async () => {
    setup('fr');
    const fixture = TestBed.createComponent(RulesPage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    await waitForContent(el);
    fixture.detectChanges();

    expect(el.querySelectorAll('section[id]').length).toBe(13);
    expect(el.querySelector('.rules-fallback')).toBeNull();
    expect(el.querySelector('a.rules-pdf-link')?.getAttribute('href')).toBe('/assets/rules/Altered_Complete_Rules_5.0.pdf');
    expect(el.querySelector('img[src="/assets/rules/zones-layout-fr.png"]')).not.toBeNull();
    expect(el.querySelector('img[src="/assets/rules/zones-layout-en.png"]')).toBeNull();
    expect(el.querySelector('img[src^="https://cdn.alteredcore.org/cards/fr/"]')).not.toBeNull();
    expect(el.querySelector('img[src$="assets/biome/F.webp"]')).not.toBeNull();
    expect(el.querySelector('img[src$="assets/biome/M.webp"]')).not.toBeNull();
    expect(el.querySelector('img[src$="assets/biome/O.webp"]')).not.toBeNull();
    fixture.destroy();
  });

  it('renders English content without fallback notice when lang is en', async () => {
    setup('en');
    const fixture = TestBed.createComponent(RulesPage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    await waitForContent(el);
    fixture.detectChanges();

    expect(el.querySelectorAll('section[id]').length).toBe(13);
    expect(el.querySelector('.rules-fallback')).toBeNull();
    expect(el.querySelector('img[src="/assets/rules/zones-layout-en.png"]')).not.toBeNull();
    expect(el.querySelector('img[src="/assets/rules/zones-layout-fr.png"]')).toBeNull();
    expect(el.querySelector('img[src^="https://cdn.alteredcore.org/cards/en/"]')).not.toBeNull();
    fixture.destroy();
  });

  it('renders English content with bilingual fallback notice for unsupported locale', async () => {
    setup('de');
    const fixture = TestBed.createComponent(RulesPage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    await waitForContent(el);
    fixture.detectChanges();

    expect(el.querySelector('.rules-fallback')).not.toBeNull();
    expect(el.querySelector('img[src="/assets/rules/zones-layout-en.png"]')).not.toBeNull();
    fixture.destroy();
  });

  it('exposes 13 TOC sections and 5 phase sub-items, omits #construction, and toggles mobile TOC', async () => {
    setup('fr');
    const fixture = TestBed.createComponent(RulesPage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    const sections = getRulesTocSections();
    expect(sections.length).toBe(13);
    expect(sections.find((s) => s.id === 'jour')?.children?.length).toBe(5);
    expect(RULES_OBSERVED_IDS.length).toBe(18);
    expect(el.querySelectorAll('.ac-toc__list > li').length).toBe(13);
    expect(el.querySelectorAll('.ac-toc__sub > li').length).toBe(5);
    expect(el.querySelector('a[href="#construction"]')).toBeNull();

    const toggle = el.querySelector<HTMLButtonElement>('.rules-toc__toggle')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    el.querySelector<HTMLAnchorElement>('.ac-toc__list a[href="#mana"]')?.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fixture.destroy();
  });

  it('scrolls to initial hash deep link once lazy content mounts and supports back-to-top button', async () => {
    const origScrollIntoView = Element.prototype.scrollIntoView;
    const scrollIntoViewSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewSpy;
    const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    window.history.replaceState(null, '', '#anchored');

    setup('en');
    const fixture = TestBed.createComponent(RulesPage);
    try {
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;

      await waitForContent(el);
      fixture.detectChanges();

      // The initial-hash scroll runs in an afterRenderEffect once the content has mounted.
      await vi.waitFor(() => expect(scrollIntoViewSpy).toHaveBeenCalled(), { timeout: 2000, interval: 10 });

      el.querySelector<HTMLButtonElement>('.rules-back-top button')?.click();
      expect(scrollToSpy).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
    } finally {
      // Destroy before restoring scrollIntoView, even when an assertion failed: otherwise the
      // component's hashchange listener outlives the test and calls jsdom's missing scrollIntoView.
      fixture.destroy();
      Element.prototype.scrollIntoView = origScrollIntoView;
    }
  });

  it('highlights child #phase-* headings over their wrapping <section id="jour"> in TOC scroll-spy', async () => {
    let ioCallback: IntersectionObserverCallback | null = null;
    const observed = new Set<Element>();
    const origIO = window.IntersectionObserver;

    class MockIntersectionObserver implements IntersectionObserver {
      readonly root = null;
      readonly rootMargin = '';
      readonly scrollMargin = '';
      readonly thresholds: readonly number[] = [];
      constructor(cb: IntersectionObserverCallback) {
        ioCallback = cb;
      }
      observe(target: Element): void {
        observed.add(target);
      }
      unobserve(target: Element): void {
        observed.delete(target);
      }
      disconnect(): void {
        observed.clear();
      }
      takeRecords(): IntersectionObserverEntry[] {
        return [];
      }
    }

    (window as unknown as { IntersectionObserver: typeof IntersectionObserver }).IntersectionObserver =
      MockIntersectionObserver;
    setup('fr');
    const fixture = TestBed.createComponent(RulesPage);
    try {
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      await waitForContent(el);
      fixture.detectChanges();

      expect(ioCallback).not.toBeNull();
      const jourSection = el.querySelector<HTMLElement>('section#jour')!;
      const midiHeading = el.querySelector<HTMLElement>('h3#phase-midi')!;
      const midiBlock = midiHeading.closest<HTMLElement>('.rule-block')!;
      expect(observed.has(jourSection)).toBe(true);
      expect(observed.has(midiBlock)).toBe(true);

      // Both `<section id="jour">` and the child `#phase-midi` block intersect simultaneously:
      // child `#phase-midi` MUST take precedence over `#jour`.
      ioCallback!(
        [
          { target: jourSection, isIntersecting: true } as unknown as IntersectionObserverEntry,
          { target: midiBlock, isIntersecting: true } as unknown as IntersectionObserverEntry,
        ],
        {} as IntersectionObserver,
      );
      fixture.detectChanges();

      expect(el.querySelector('a[href="#phase-midi"]')?.getAttribute('aria-current')).toBe('true');
      expect(el.querySelector('a[href="#jour"]')?.getAttribute('aria-current')).toBeNull();

      // Leaving `#phase-midi` while still in `#jour` falls back to `#jour`
      ioCallback!(
        [{ target: midiBlock, isIntersecting: false } as unknown as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
      fixture.detectChanges();

      expect(el.querySelector('a[href="#jour"]')?.getAttribute('aria-current')).toBe('true');
      expect(el.querySelector('a[href="#phase-midi"]')?.getAttribute('aria-current')).toBeNull();
    } finally {
      fixture.destroy();
      (window as unknown as { IntersectionObserver: typeof IntersectionObserver }).IntersectionObserver = origIO;
    }
  });
});
