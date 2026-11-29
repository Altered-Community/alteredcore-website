import { describe, expect, it } from 'vitest';
import { toRouteUrl, toSiteUrl } from './site-url.serializer';

describe('site-url.serializer', () => {
  it('maps /pages/deck and /pages/deckbuilder back and forth', () => {
    expect(toRouteUrl('/pages/deck?id=abc&tab=main')).toBe('/pages/decks/abc/main');
    expect(toSiteUrl('/pages/decks/abc/main')).toBe('/pages/deck?id=abc&tab=main');
    expect(toRouteUrl('/pages/deckbuilder?id=abc&view=deck')).toBe('/pages/decks/abc/edit/deck');
    expect(toSiteUrl('/pages/decks/abc/edit/deck')).toBe('/pages/deckbuilder?id=abc&view=deck');
  });

  it('maps /pages/rebuilder legacy aliases and unknown deep paths to /pages/decks', () => {
    expect(toRouteUrl('/pages/rebuilder')).toBe('/pages/decks');
    expect(toRouteUrl('/pages/rebuilder?id=abc')).toBe('/pages/decks/abc/edit');
    expect(toRouteUrl('/pages/rebuilder/deck?id=abc')).toBe('/pages/decks/abc');
    expect(toRouteUrl('/pages/rebuilder/decks/new')).toBe('/pages/decks/new');
    expect(toRouteUrl('/pages/rebuilder/cards?faction=AX')).toBe('/pages/cards?faction=AX');
    expect(toRouteUrl('/pages/rebuilder/unknown/deep/path')).toBe('/pages/decks');
  });
});
