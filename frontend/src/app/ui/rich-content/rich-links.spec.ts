import { describe, expect, it } from 'vitest';
import { parseCardEmbedDataset, resolveRichLinkRoute } from './rich-links';

describe('rich-links', () => {
  it('parses .altered-card-embed dataset attributes with defaults', () => {
    const dataset = {
      ref: 'ALT_CORE_B_AX_01_C',
      unique: '1',
      url: '/pages/card?ref=ALT_CORE_B_AX_01_C',
    } as unknown as DOMStringMap;

    expect(parseCardEmbedDataset(dataset, 'https://cdn.example/card.jpg')).toEqual({
      ref: 'ALT_CORE_B_AX_01_C',
      unique: true,
      lang: 'en',
      imgSrc: 'https://cdn.example/card.jpg',
      detailUrl: '/pages/card?ref=ALT_CORE_B_AX_01_C',
    });

    expect(parseCardEmbedDataset(dataset, 'https://cdn.example/card.jpg', '  Robin Hood  ')).toEqual({
      ref: 'ALT_CORE_B_AX_01_C',
      unique: true,
      lang: 'en',
      imgSrc: 'https://cdn.example/card.jpg',
      imgAlt: 'Robin Hood',
      detailUrl: '/pages/card?ref=ALT_CORE_B_AX_01_C',
    });
  });

  it('resolves internal SPA links and strips baseUrl and .php suffix', () => {
    expect(resolveRichLinkRoute('/altered/', '/altered')).toBe('/');
    expect(resolveRichLinkRoute('/altered/pages/decks.php?page=2', '/altered')).toBe('/pages/decks?page=2');
    expect(resolveRichLinkRoute('/pages/card?ref=ALT_1', '')).toBe('/pages/card?ref=ALT_1');
  });

  it('ignores external URLs, anchors, native download endpoints, and admin PHP code pages', () => {
    expect(resolveRichLinkRoute('', '/altered')).toBeNull();
    expect(resolveRichLinkRoute('#section', '/altered')).toBeNull();
    expect(resolveRichLinkRoute('https://altered.gg/cards', '/altered')).toBeNull();
    expect(resolveRichLinkRoute('/pages/rss', '')).toBeNull();
    expect(resolveRichLinkRoute('/pages/re-bga-json-download?id=1', '')).toBeNull();
    expect(resolveRichLinkRoute('/pages/my-php-tool', '', ['my-php-tool'])).toBeNull();
    expect(resolveRichLinkRoute('/pages/my-php-tool.php?x=1', '', ['my-php-tool'])).toBeNull();
    expect(resolveRichLinkRoute('/pages/normal-cms-page', '', ['my-php-tool'])).toBe('/pages/normal-cms-page');
  });
});
