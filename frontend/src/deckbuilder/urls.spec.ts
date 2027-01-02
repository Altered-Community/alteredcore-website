import { LocationStrategy, PlatformLocation } from '@angular/common';
import { MockPlatformLocation } from '@angular/common/testing';
import { TestBed } from '@angular/core/testing';
import { DefaultUrlSerializer } from '@angular/router';
import { SiteUrlSerializer } from '../app/core/router/site-url.serializer';
import { DeckUrls, PagesLocationStrategy } from './urls';

describe('PagesLocationStrategy', () => {
  function at(url: string, base: string): LocationStrategy {
    const location = new MockPlatformLocation({ startUrl: `https://app.test${url}` });
    return TestBed.configureTestingModule({
      providers: [
        { provide: PlatformLocation, useValue: location },
        { provide: LocationStrategy, useFactory: () => new PagesLocationStrategy(location, base) },
      ],
    }).inject(LocationStrategy);
  }

  it.each([
    ['/', '/deck?id=a', '/pages/deck?id=a'],
    ['/app/', '/app/deckbuilder?id=guest-1', '/app/pages/deckbuilder?id=guest-1'],
  ])('under %s, reads %s as a page of the site and writes it back', (base, url, internal) => {
    const strategy = at(url, base);
    expect(strategy.path()).toBe(internal);
    expect(strategy.prepareExternalUrl(internal.slice(base.length - 1))).toBe(url);
  });

  it.each(['/foo/decks', '/app-other/decks', '/bar/deck?id=1'])(
    'under /app/, leaves unrelated host path %s unchanged',
    (url) => {
      const strategy = at(url, '/app/');
      expect(strategy.path()).toBe(url);
    },
  );
});

describe('DeckUrls', () => {
  const urls = new DeckUrls();
  const serializer = new SiteUrlSerializer();

  it.each(['/pages/decks', '/pages/decks?tab=community', '/pages/deck?id=a', '/pages/deckbuilder?id=a'])('takes %s', (url) => {
    expect(urls.shouldProcessUrl(serializer.parse(url))).toBe(true);
  });

  it.each(['/', '/pages', '/pages/play', '/pages/cards'])('leaves %s to the page', (url) => {
    expect(urls.shouldProcessUrl(new DefaultUrlSerializer().parse(url))).toBe(false);
  });
});
