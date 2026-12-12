import { describe, expect, it } from 'vitest';
import { toRouteUrl, toSiteUrl } from './site-url.serializer';

describe('site-url.serializer', () => {
  it('maps /pages/deck and /pages/deckbuilder back and forth', () => {
    expect(toRouteUrl('/pages/deck?id=abc&tab=main')).toBe('/pages/decks/abc/main');
    expect(toSiteUrl('/pages/decks/abc/main')).toBe('/pages/deck?id=abc&tab=main');
    expect(toRouteUrl('/pages/deckbuilder?id=abc&view=deck')).toBe('/pages/decks/abc/edit/deck');
    expect(toSiteUrl('/pages/decks/abc/edit/deck')).toBe('/pages/deckbuilder?id=abc&view=deck');
  });

  it('maps /pages/rebuilder legacy aliases only for actual rebuilder routes and leaves other slugs untouched', () => {
    expect(toRouteUrl('/pages/rebuilder')).toBe('/pages/decks');
    expect(toRouteUrl('/pages/rebuilder?id=abc')).toBe('/pages/decks/abc/edit');
    expect(toRouteUrl('/pages/rebuilder/deck?id=abc')).toBe('/pages/decks/abc');
    expect(toRouteUrl('/pages/rebuilder/deck?id=abc&tab=main')).toBe('/pages/decks/abc/main');
    expect(toRouteUrl('/pages/rebuilder/deckbuilder')).toBe('/pages/decks/new');
    expect(toRouteUrl('/pages/rebuilder/deckbuilder?id=abc&view=deck')).toBe('/pages/decks/abc/edit/deck');
    expect(toRouteUrl('/pages/rebuilder/decks/new')).toBe('/pages/decks/new');
    expect(toRouteUrl('/pages/rebuilder/decks/abc/edit')).toBe('/pages/decks/abc/edit');
    expect(toRouteUrl('/pages/rebuilder/cards?faction=AX')).toBe('/pages/rebuilder/cards?faction=AX');
    expect(toRouteUrl('/pages/rebuilder/unknown/deep/path')).toBe('/pages/rebuilder/unknown/deep/path');
  });

  it('handles malformed percent-encoding, trailing /pages/decks/, and duplicate id query params safely', () => {
    expect(() => toRouteUrl('/pages/rebuilder/%E0%A4%A')).not.toThrow();
    expect(() => toSiteUrl('/pages/decks/%E0%A4%A')).not.toThrow();
    expect(toSiteUrl('/pages/decks/')).toBe('/pages/decks/');
    expect(toSiteUrl('/pages/decks/abc?id=other&foo=1')).toBe('/pages/deck?id=abc&foo=1');
  });
});
