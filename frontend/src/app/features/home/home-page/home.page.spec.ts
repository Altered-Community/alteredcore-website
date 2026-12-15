import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { SiteApiService, type SiteHomePayload, type SiteNewsItem } from '../../../core/site-api/site-api.service';
import { HomePage } from './home.page';

function makeNews(overrides: Partial<SiteNewsItem>): SiteNewsItem {
  return {
    id: 1,
    slug: 'item',
    title: 'News Item',
    excerpt: 'Summary',
    dateFormatted: '01/06/2026',
    dateIso: '2026-06-01',
    isPinned: false,
    isRss: false,
    rssLink: null,
    url: '/pages/news-detail?slug=item',
    imageUrl: null,
    youtubeEmbedUrl: null,
    categoryId: 2,
    categoryName: 'Annonces',
    sourceName: '',
    ...overrides,
  };
}

function makeHomePayload(news: SiteNewsItem[]): SiteHomePayload {
  return {
    banner: { title: 'Altered', subtitle: 'Welcome', btnLabel: '', btnUrl: '', bgImageUrl: null },
    announcement: null,
    shop: { imageUrl: '/assets/img/shop.webp', url: 'https://shop.example' },
    news,
    perRow: 3,
    contentHtml: '',
    showNewsletter: false,
    hasAccountEmail: false,
  };
}

describe('HomePage', () => {
  beforeEach(() => {
    setRuntimeConfigForTests({ lang: 'fr', uiLang: 'fr' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetRuntimeConfigForTests();
  });

  it('renders native and RSS news items sharing the same numeric id without NG0955 collision', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const payload = makeHomePayload([
      makeNews({ id: 1, isRss: false, slug: 'native-post', title: 'Native Post' }),
      makeNews({ id: 1, isRss: true, slug: '', title: 'RSS Post', url: 'https://rss.example/1', sourceName: 'Blog' }),
    ]);

    TestBed.configureTestingModule({
      imports: [HomePage],
      providers: [
        provideRouter([]),
        { provide: SiteApiService, useValue: { getHome: () => Promise.resolve(payload) } },
      ],
    });

    const fixture = TestBed.createComponent(HomePage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    fixture.detectChanges();

    const cards = (fixture.nativeElement as HTMLElement).querySelectorAll('app-news-card');
    expect(cards.length).toBe(2);
    expect(cards[0].textContent).toContain('Native Post');
    expect(cards[1].textContent).toContain('RSS Post');

    const logs = [...warnSpy.mock.calls, ...errorSpy.mock.calls].flat().map(String).join('\n');
    expect(logs).not.toContain('NG0955');
  });
});
