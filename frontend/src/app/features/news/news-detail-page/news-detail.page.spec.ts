import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PageTitle } from '../../../core/router/ac-title.strategy';
import { SiteApiService, type SiteNewsDetailPayload } from '../../../core/site-api/site-api.service';
import { NewsDetailPage } from './news-detail.page';

function makeArticle(overrides: Partial<SiteNewsDetailPayload> = {}): SiteNewsDetailPayload {
  return {
    id: 42,
    slug: 'nouvelle-extension',
    title: 'Nouvelle extension',
    excerpt: 'Résumé',
    contentHtml: '<p>Contenu officiel.</p>',
    imageUrl: 'https://cdn.example/cover.webp',
    youtubeEmbedUrl: null,
    dateFormatted: '16 octobre 2026',
    dateIso: '2026-10-16',
    categoryId: 3,
    categoryName: 'Annonces',
    siteName: 'Altered Re:Union',
    authors: 'Alice',
    translators: 'Bob',
    ...overrides,
  };
}

describe('NewsDetailPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  function setup(initialParams: Record<string, string>, getNewsDetail = vi.fn().mockResolvedValue(makeArticle())) {
    const queryParamMap$ = new BehaviorSubject(convertToParamMap(initialParams));
    const setTitle = vi.fn();
    TestBed.configureTestingModule({
      imports: [NewsDetailPage],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParamMap$.asObservable() } },
        { provide: SiteApiService, useValue: { getNewsDetail } },
        { provide: PageTitle, useValue: { set: setTitle } },
      ],
    });
    const fixture = TestBed.createComponent(NewsDetailPage);
    fixture.detectChanges();
    return { fixture, queryParamMap$, getNewsDetail, setTitle };
  }

  it.each<Record<string, string>>([{}, { id: '0' }, { id: '-5' }, { id: '1.5' }, { id: 'abc' }])(
    'marks not-found without fetching when query params %j lack a slug and valid positive integer id',
    async (params) => {
      const { fixture, getNewsDetail, setTitle } = setup(params);
      await fixture.whenStable();
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      expect(getNewsDetail).not.toHaveBeenCalled();
      expect(el.querySelector('.ac-empty__title')?.textContent).toContain('introuvable');
      expect(setTitle).toHaveBeenCalledWith('Page introuvable');
    },
  );

  it('loads article by id with preview flag, renders metadata, image fallback, and updates PageTitle', async () => {
    const article = makeArticle({ youtubeEmbedUrl: 'https://evil.example/embed/123' });
    const { fixture, getNewsDetail, setTitle } = setup({ id: '42', preview: '1' }, vi.fn().mockResolvedValue(article));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(getNewsDetail).toHaveBeenCalledWith({ slug: undefined, id: 42, preview: true });
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1.news-detail-title')?.textContent?.trim()).toBe('Nouvelle extension');
    expect(el.querySelector('.badge-category')?.textContent?.trim()).toBe('Annonces');
    expect(el.querySelector('.badge-source')?.textContent?.trim()).toBe('Altered Re:Union');
    expect(el.querySelector('.news-detail-credits')?.textContent).toContain('Alice');
    expect(el.querySelector('.news-detail-credits')?.textContent).toContain('Bob');
    expect(el.querySelector('iframe')).toBeNull();
    expect(el.querySelector<HTMLImageElement>('img.news-detail-image')?.getAttribute('src')).toBe('https://cdn.example/cover.webp');
    expect(el.textContent).toContain('Contenu officiel.');
    expect(setTitle).toHaveBeenCalledWith('Nouvelle extension');
  });

  it('renders iframe instead of cover image for allowlisted YouTube embed URLs', async () => {
    const article = makeArticle({ youtubeEmbedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ' });
    const { fixture } = setup({ slug: 'video-news' }, vi.fn().mockResolvedValue(article));
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const iframe = el.querySelector<HTMLIFrameElement>('iframe');
    expect(iframe).not.toBeNull();
    expect(iframe?.getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(el.querySelector('img.news-detail-image')).toBeNull();
  });

  it('differentiates HTTP 404 (not found) from HTTP 500 (retryable alert) and retries cleanly', async () => {
    const getNewsDetail = vi
      .fn()
      .mockRejectedValueOnce(new HttpErrorResponse({ status: 404, statusText: 'Not Found' }))
      .mockRejectedValueOnce(new HttpErrorResponse({ status: 500, statusText: 'Server Error' }))
      .mockResolvedValueOnce(makeArticle({ title: 'Récupéré' }));
    const { fixture, queryParamMap$ } = setup({ slug: 'missing' }, getNewsDetail);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.ac-empty')).not.toBeNull();
    expect(el.querySelector('[role="alert"]')).toBeNull();

    queryParamMap$.next(convertToParamMap({ slug: 'flaky' }));
    await fixture.whenStable();
    fixture.detectChanges();

    const retryBtn = el.querySelector<HTMLButtonElement>('[role="alert"] button');
    expect(retryBtn).not.toBeNull();
    retryBtn!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el.querySelector('h1.news-detail-title')?.textContent?.trim()).toBe('Récupéré');
  });

  it('ignores stale responses when query params change while an earlier fetch is still pending', async () => {
    let resolveFirst!: (val: SiteNewsDetailPayload) => void;
    const first = new Promise<SiteNewsDetailPayload>((res) => {
      resolveFirst = res;
    });
    const getNewsDetail = vi
      .fn()
      .mockReturnValueOnce(first)
      .mockResolvedValueOnce(makeArticle({ title: 'Article récent' }));
    const { fixture, queryParamMap$ } = setup({ slug: 'old' }, getNewsDetail);

    queryParamMap$.next(convertToParamMap({ slug: 'new' }));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('h1')?.textContent?.trim()).toBe('Article récent');

    resolveFirst(makeArticle({ title: 'Article obsolète' }));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('h1')?.textContent?.trim()).toBe('Article récent');
  });
});
