import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { parseDiscoverRich, resolveDiscoverTexts } from '../discover-data';
import { DiscoverPage } from './discover.page';

describe('DiscoverPage native Angular rendering', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    setRuntimeConfigForTests({ lang: 'fr', uiLang: 'fr' });
    TestBed.configureTestingModule({
      imports: [DiscoverPage],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    resetRuntimeConfigForTests();
  });

  it('parses rich Discover text markup without HTML injection', () => {
    expect(parseDiscoverRich('Play **Altered** on [BGA](https://boardgamearena.com) now.')).toEqual([
      { kind: 'text', text: 'Play ' },
      { kind: 'strong', text: 'Altered' },
      { kind: 'text', text: ' on ' },
      { kind: 'link', label: 'BGA', href: 'https://boardgamearena.com' },
      { kind: 'text', text: ' now.' },
    ]);
  });

  it('falls back to English for unsupported languages', () => {
    const de = resolveDiscoverTexts('de');
    const en = resolveDiscoverTexts('en');
    expect(de['header.title']).toBe(en['header.title']);
  });

  it('renders all 6 sections immediately without calling /api/v1/site/discover and switches tabs', async () => {
    const fixture = TestBed.createComponent(DiscoverPage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelectorAll('.discover-section').length).toBe(6);
    expect(el.querySelector('#world-panel-intro')?.hasAttribute('hidden')).toBe(false);
    expect(el.querySelector('#world-panel-axiom')?.hasAttribute('hidden')).toBe(true);

    // Clicking Axiom switches the tab and loads its curated hero + card artwork from the cards API
    el.querySelector<HTMLButtonElement>('#world-tab-axiom')?.click();
    fixture.detectChanges();
    expect(el.querySelector('#world-panel-intro')?.hasAttribute('hidden')).toBe(true);
    expect(el.querySelector('#world-panel-axiom')?.hasAttribute('hidden')).toBe(false);
    const framesBefore = el.querySelectorAll('#world-panel-axiom .discover-art__frame.ac-skeleton');
    expect(framesBefore.length).toBe(2);

    const artReqs = http.match((r) => r.url.includes('/api/cards/'));
    expect(artReqs.length).toBe(2);
    for (const r of artReqs) r.flush({ name: 'Card', imagePath: 'https://cdn.example/card.webp', artists: [{ name: 'Artist' }] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
    expect(el.querySelectorAll('#world-panel-axiom .discover-art__frame.ac-skeleton').length).toBe(0);

    // Phase icons use bootstrap.cdnUrl() rather than a hardcoded host
    const phaseIcon = el.querySelector<HTMLImageElement>('.discover-day__icon');
    expect(phaseIcon?.getAttribute('src')).toContain('/bga/icons/dawn.png');

    // Clicking Frontier format switches the format tab, and ArrowRight moves to Draft
    const frontierTab = el.querySelector<HTMLButtonElement>('#decks-tab-frontier');
    frontierTab?.click();
    fixture.detectChanges();
    expect(el.querySelector('#decks-panel-frontier')?.hasAttribute('hidden')).toBe(false);
    expect(el.querySelector('#decks-panel-standard')?.hasAttribute('hidden')).toBe(true);

    frontierTab?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();
    expect(el.querySelector('#decks-panel-draft')?.hasAttribute('hidden')).toBe(false);
  });
});
