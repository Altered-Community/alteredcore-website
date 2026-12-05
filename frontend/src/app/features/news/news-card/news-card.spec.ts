import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import type { SiteNewsItem } from '../../../core/site-api/site-api.service';
import { NewsCardComponent } from './news-card';

function makeItem(overrides: Partial<SiteNewsItem> = {}): SiteNewsItem {
  return {
    id: 42,
    slug: 'season-two',
    title: 'Season Two',
    excerpt: 'New cards arrive.',
    imageUrl: null,
    youtubeEmbedUrl: null,
    dateFormatted: '12/05/2026',
    dateIso: '2026-05-12',
    isPinned: false,
    isRss: false,
    rssLink: null,
    url: '/pages/news-detail?slug=season-two',
    sourceName: '',
    categoryId: 7,
    categoryName: 'Annonces',
    ...overrides,
  };
}

describe('NewsCardComponent', () => {
  it('renders an internal detail link, h3 heading by default, and category router link', () => {
    TestBed.configureTestingModule({
      imports: [NewsCardComponent],
      providers: [provideRouter([])],
    });
    const fixture = TestBed.createComponent(NewsCardComponent);
    fixture.componentRef.setInput('item', makeItem());
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h3.news-card-title a')?.getAttribute('href')).toBe('/pages/news-detail?slug=season-two');
    expect(el.querySelector('a.badge-category')?.getAttribute('href')).toBe('/pages/news?cat=7');
  });

  it('supports h2 heading and emits categorySelect in button mode', () => {
    TestBed.configureTestingModule({
      imports: [NewsCardComponent],
      providers: [provideRouter([])],
    });
    const fixture = TestBed.createComponent(NewsCardComponent);
    fixture.componentRef.setInput('item', makeItem({ slug: '', id: 99 }));
    fixture.componentRef.setInput('headingLevel', 2);
    fixture.componentRef.setInput('categoryMode', 'button');
    const selected: number[] = [];
    fixture.componentInstance.categorySelect.subscribe((id) => selected.push(id));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h2.news-card-title a')?.getAttribute('href')).toBe('/pages/news-detail?id=99');
    const btn = el.querySelector<HTMLButtonElement>('button.badge-category');
    expect(btn).not.toBeNull();
    btn!.click();
    expect(selected).toEqual([7]);
  });

  it('opens RSS items as external links', () => {
    TestBed.configureTestingModule({
      imports: [NewsCardComponent],
      providers: [provideRouter([])],
    });
    const fixture = TestBed.createComponent(NewsCardComponent);
    fixture.componentRef.setInput('item', makeItem({ isRss: true, url: 'https://example.com/post' }));
    fixture.detectChanges();

    const link = (fixture.nativeElement as HTMLElement).querySelector<HTMLAnchorElement>('.news-card-title a');
    expect(link?.getAttribute('href')).toBe('https://example.com/post');
    expect(link?.getAttribute('target')).toBe('_blank');
  });
});
