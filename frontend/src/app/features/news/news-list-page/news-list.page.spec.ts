import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { SiteApiService, type SiteNewsItem, type SiteNewsListPayload } from '../../../core/site-api/site-api.service';
import { NewsListPage } from './news-list.page';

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
    categoryId: 7,
    categoryName: 'Annonces',
    sourceName: '',
    ...overrides,
  };
}

describe('NewsListPage', () => {
  let queryParams$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let getNewsSpy: ReturnType<typeof vi.fn>;
  let router: Router;

  beforeEach(() => {
    setRuntimeConfigForTests({ lang: 'fr', uiLang: 'fr' });
    queryParams$ = new BehaviorSubject(convertToParamMap({}));
    const payload: SiteNewsListPayload = {
      items: [
        makeNews({ id: 1, isRss: false, title: 'Native News' }),
        makeNews({ id: 1, isRss: true, title: 'RSS News', url: 'https://rss.example/1', sourceName: 'RSS' }),
      ],
      total: 12,
      page: 1,
      perPage: 6,
      totalPages: 2,
      perRow: 3,
      categories: [{ id: 7, name: 'Annonces' }],
    };
    getNewsSpy = vi.fn().mockResolvedValue(payload);

    TestBed.configureTestingModule({
      imports: [NewsListPage],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParams$.asObservable() } },
        { provide: SiteApiService, useValue: { getNews: getNewsSpy } },
      ],
    });
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetRuntimeConfigForTests();
  });

  it('tracks native and RSS items sharing the same id without NG0955 collision', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const fixture = TestBed.createComponent(NewsListPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    fixture.detectChanges();

    const cards = (fixture.nativeElement as HTMLElement).querySelectorAll('app-news-card');
    expect(cards.length).toBe(2);
    const logs = [...warnSpy.mock.calls, ...errorSpy.mock.calls].flat().map(String).join('\n');
    expect(logs).not.toContain('NG0955');
  });

  it('keeps draft search input separate from committed URL query during pagination and category selection', async () => {
    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const fixture = TestBed.createComponent(NewsListPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const input = el.querySelector<HTMLInputElement>('#news-search')!;
    input.value = 'uncommitted draft';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    // Clicking page 2 must NOT carry the uncommitted draft query
    const page2Btn = [...el.querySelectorAll<HTMLButtonElement>('.ac-pagination button')].find(
      (b) => b.textContent?.trim() === '2',
    );
    expect(page2Btn).toBeTruthy();
    page2Btn!.click();
    expect(navSpy).toHaveBeenLastCalledWith(['/pages/news'], {
      queryParams: { cat: undefined, p: 2, q: undefined },
    });

    // Clicking a category chip must NOT carry the uncommitted draft query
    const catChip = [...el.querySelectorAll<HTMLButtonElement>('.cat-filter .ac-chip')].find(
      (b) => b.textContent?.trim() === 'Annonces',
    );
    expect(catChip).toBeTruthy();
    catChip!.click();
    expect(navSpy).toHaveBeenLastCalledWith(['/pages/news'], {
      queryParams: { cat: 7, q: undefined },
    });

    // Submitting the search form DOES commit the draft query
    el.querySelector<HTMLFormElement>('form.news-search')!.dispatchEvent(new Event('submit'));
    expect(navSpy).toHaveBeenLastCalledWith(['/pages/news'], {
      queryParams: { cat: undefined, q: 'uncommitted draft' },
    });
  });

  it('preserves an already-committed URL query when paginating after typing another draft', async () => {
    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    queryParams$.next(convertToParamMap({ q: 'committed' }));

    const fixture = TestBed.createComponent(NewsListPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const input = el.querySelector<HTMLInputElement>('#news-search')!;
    expect(input.value).toBe('committed');

    input.value = 'typing-something-else';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const page2Btn = [...el.querySelectorAll<HTMLButtonElement>('.ac-pagination button')].find(
      (b) => b.textContent?.trim() === '2',
    );
    page2Btn!.click();
    expect(navSpy).toHaveBeenLastCalledWith(['/pages/news'], {
      queryParams: { cat: undefined, p: 2, q: 'committed' },
    });
  });
});
