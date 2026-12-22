import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { RULES_OBSERVED_IDS, getRulesTocSections } from '../rules-toc';
import { RulesPage } from './rules.page';

async function waitForContent(el: HTMLElement): Promise<void> {
  for (let i = 0; i < 40; i++) {
    if (el.querySelector('section#mots-cles')) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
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

    try {
      setup('en');
      const fixture = TestBed.createComponent(RulesPage);
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;

      await waitForContent(el);
      fixture.detectChanges();

      expect(scrollIntoViewSpy).toHaveBeenCalled();

      el.querySelector<HTMLButtonElement>('.rules-back-top button')?.click();
      expect(scrollToSpy).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
      fixture.destroy();
    } finally {
      Element.prototype.scrollIntoView = origScrollIntoView;
    }
  });
});
