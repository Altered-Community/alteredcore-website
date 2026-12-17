import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AlteredCardElement,
  assetRefOf,
  biomeVariants,
  buildQrPayload,
  cardAssetUrl,
  cardEffects,
  cardIllustrationSources,
  cardImageUrl,
  clearCardFetchCache,
  communitySetLogoUrl,
  effectFontPx,
  frameAssetPath,
  heroPortraitUrl,
  isCardReference,
  isFanReference,
  isUniqueReference,
  linesHtml,
  qrModules,
  renderCardElement,
  selectFrameType,
  supportFontPx,
  type CardRenderData,
} from './index';

const ASSETS_ROOT = resolve(__dirname, '../../../assets/card-renderer');

afterEach(() => {
  clearCardFetchCache();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('CDN & reference helpers', () => {
  it('recognizes ALT_ and FAN_ references including unique serials', () => {
    expect(isCardReference('ALT_CORE_B_AX_01_C')).toBe(true);
    expect(isCardReference('ALT_EOLE_B_OR_109_U_374')).toBe(true);
    expect(isCardReference('FAN_MYSET_P_BR_12_R1')).toBe(true);
    expect(isCardReference('FAN_TEST_A_LY_05_E')).toBe(true);
    expect(isCardReference('BAD_REF')).toBe(false);

    expect(isFanReference('FAN_MYSET_P_BR_12_R1')).toBe(true);
    expect(isFanReference('ALT_CORE_B_AX_01_C')).toBe(false);

    expect(isUniqueReference('ALT_EOLE_B_OR_109_U_374')).toBe(true);
    expect(isUniqueReference('FAN_SET_B_OR_10_U_4')).toBe(true);
    expect(assetRefOf('ALT_EOLE_B_OR_109_U_374')).toBe('ALT_EOLE_B_OR_109_U');
  });

  it('prioritizes community/ URLs with cache-busting ?v= when hasCommunityImages is true', () => {
    expect(
      cardImageUrl('FAN_MYSET_P_AX_01_C', {
        locale: 'fr',
        hasCommunityImages: true,
        imageVersion: 7,
      }),
    ).toBe('https://cdn.alteredcore.org/community/cards/fr/MYSET/FAN_MYSET_P_AX_01_C.webp?v=7');

    expect(
      cardAssetUrl('ALT_CORE_B_AX_01_C', {
        hasCommunityImages: true,
        imageVersion: 3,
        communityCdnUrl: 'http://localhost:8008/storage/cdn',
      }),
    ).toBe('http://localhost:8008/storage/cdn/community/cards/assets/CORE/ALT_CORE_B_AX_01_C.webp?v=3');

    expect(
      heroPortraitUrl('ALT_DUSTERCB_B_AX_01_C_12', { hasCommunityImages: false }),
    ).toBe('https://cdn.alteredcore.org/cards/hero/ALT_DUSTER_A_AX_01_C_1.webp');

    expect(
      communitySetLogoUrl({ reference: 'MYSET', hasLogo: true, logoVersion: 5, logoExtension: 'png' }),
    ).toBe('https://cdn.alteredcore.org/community/assets/logos/MYSET.png?v=5');
  });

  it('orders community illustration sources first for FAN_ and custom prints', () => {
    const sources = cardIllustrationSources(
      {
        reference: 'FAN_CUSTOM_A_YZ_04_R1',
        set: { reference: 'CUSTOM' },
        hasCommunityImages: true,
        imageVersion: 11,
        imagePath: { en: 'https://cdn.alteredcore.org/community/cards/en/CUSTOM/FAN_CUSTOM_A_YZ_04_R1.webp?v=11' },
      },
      'T3',
    );
    expect(sources[0]).toBe(
      'https://cdn.alteredcore.org/community/cards/assets/CUSTOM/FAN_CUSTOM_A_YZ_04_R1.webp?v=11',
    );
    expect(sources[1]).toBe(
      'https://cdn.alteredcore.org/community/illustrations/CUSTOM/FAN_CUSTOM_A_YZ_04_R1_FRAMELESS_T3.webp?v=11',
    );
    expect(sources[2]).toBe(
      'https://cdn.alteredcore.org/community/cards/en/CUSTOM/FAN_CUSTOM_A_YZ_04_R1.webp?v=11',
    );
  });
});

describe('frame selection across rarities and card types', () => {
  const shortMain = '{J} Draw a card.';
  const longMain = 'x'.repeat(210);
  const echo = '{D} Boost me.';

  it('selects T1-T4 character frames across COMMON, RARE, EXALTED, UNIQUE', () => {
    expect(selectFrameType({ reference: 'ALT_CORE_B_AX_01_C', cardType: { reference: 'CHARACTER' }, mainEffect: shortMain, echoEffect: echo })).toBe('char_c_1');
    expect(selectFrameType({ reference: 'ALT_CORE_B_AX_01_C', cardType: { reference: 'CHARACTER' }, mainEffect: longMain, echoEffect: echo })).toBe('char_c_2');
    expect(selectFrameType({ reference: 'ALT_CORE_B_AX_01_C', cardType: { reference: 'CHARACTER' }, mainEffect: shortMain })).toBe('char_c_3');
    expect(selectFrameType({ reference: 'ALT_CORE_B_AX_01_C', cardType: { reference: 'CHARACTER' }, mainEffect: longMain })).toBe('char_c_4');

    expect(selectFrameType({ reference: 'ALT_CORE_B_BR_01_R1', cardType: { reference: 'CHARACTER' }, mainEffect: shortMain, echoEffect: echo })).toBe('char_r_1');
    expect(selectFrameType({ reference: 'ALT_EOLE_B_OR_01_E', cardType: { reference: 'CHARACTER' }, mainEffect: shortMain })).toBe('char_e_3');
    expect(selectFrameType({ reference: 'ALT_CORE_B_LY_01_U_55', cardType: { reference: 'CHARACTER' }, mainEffect: longMain, echoEffect: echo })).toBe('char_u_2');
  });

  it('selects spell, landmark permanent, expedition permanent, hero, and token frames whose PNGs exist', () => {
    const cases: Array<[CardRenderData, string]> = [
      [{ reference: 'ALT_CORE_B_AX_01_C', cardType: { reference: 'SPELL' }, mainEffect: shortMain }, 'spell_c_3'],
      [{ reference: 'ALT_CORE_B_AX_01_R1', cardType: { reference: 'SPELL' }, mainEffect: shortMain, echoEffect: echo }, 'spell_r_1'],
      [{ reference: 'ALT_CORE_B_AX_01_C', cardType: { reference: 'LANDMARK_PERMANENT' }, mainEffect: shortMain }, 'perm_c_3'],
      [{ reference: 'ALT_EOLE_B_OR_01_E', cardType: { reference: 'PERMANENT' }, mainEffect: shortMain }, 'perm_e_3'],
      [{ reference: 'ALT_CYCLONE_B_MU_01_R1', cardType: { reference: 'EXPEDITION_PERMANENT' }, mainEffect: shortMain, echoEffect: echo }, 'expperm_r_1'],
      [{ reference: 'ALT_CORE_B_YZ_01_C', cardType: { reference: 'HERO' } }, 'hero_c_1'],
      [{ reference: 'ALT_CORE_B_OR_01_C', cardType: { reference: 'TOKEN' }, mainEffect: shortMain }, 'tok_c_1'],
      [{ reference: 'ALT_CORE_B_NE_01_C', cardType: { reference: 'TOKEN' }, mainEffect: 'x'.repeat(120) }, 'tok_ne_2'],
      [{ reference: 'ALT_CORE_B_NE_01_C', cardType: { reference: 'TOKEN_LANDMARK_PERMANENT' } }, 'tok_ne_perm'],
    ];

    for (const [card, expectedFrame] of cases) {
      const ft = selectFrameType(card);
      expect(ft).toBe(expectedFrame);
      const faction = card.reference.split('_')[3] as 'AX' | 'BR' | 'LY' | 'MU' | 'OR' | 'YZ' | 'NE';
      const relPath = frameAssetPath(faction, ft);
      expect(existsSync(resolve(ASSETS_ROOT, relPath)), `missing ${relPath}`).toBe(true);
    }
  });

  it('computes biome badge variants accurately', () => {
    expect(biomeVariants([0, 4, 2])).toEqual(['zero', 'best', 'normal']);
    expect(biomeVariants([3, 3, 1])).toEqual(['normal', 'normal', 'small']);
    expect(biomeVariants([0, 0, 5])).toEqual(['zero', 'zero', 'normal']);
  });
});

describe('text formatting and QR generation', () => {
  it('parses icons, keywords, links, gold text, italic reminders, and step font sizing', () => {
    const { main, echo } = cardEffects({
      reference: 'ALT_CORE_B_AX_01_C',
      mainEffect: '{J} [Resupply] and [[Anchored]] (#gold#) (Reminder & <tag>)  Next {2}',
      echoEffect: '{D} Echo line',
    });
    const html = linesHtml(main);
    expect(html).toContain('class="glyph"');
    expect(html).toContain('class="b">Resupply</span>');
    expect(html).toContain('class="b u">Anchored</span>');
    expect(html).toContain('class="i gold">gold</span>');
    expect(html).toContain('&lt;tag&gt;');
    expect(html).toContain('class="num"');
    expect(linesHtml(echo)).toContain('Echo line');

    expect(effectFontPx(50)).toBe(31);
    expect(effectFontPx(260)).toBe(25);
    expect(supportFontPx(190)).toBe(19);
  });

  it('builds QR modules and skips nonce for uniques', () => {
    const qr = qrModules('ALT_CORE_B_AX_01_C');
    expect(qr.size).toBeGreaterThanOrEqual(21);
    expect(qr.path.startsWith('M')).toBe(true);

    expect(buildQrPayload('ALT_CORE_B_AX_01_U_1', 'UNIQUE', true)).toBe('ALT_CORE_B_AX_01_U_1');
    expect(buildQrPayload('ALT_CORE_B_AX_01_C', 'COMMON', true)).toMatch(/^ALT_CORE_B_AX_01_C-[A-Za-z0-9]{10}$/);
  });
});

describe('DOM renderer and <altered-card> Web Component', () => {
  it('renders character card with bgTransform, biomes, effects, echo, QR, and collector footer', () => {
    const handle = renderCardElement(
      {
        reference: 'FAN_MYSET_B_AX_02_C',
        name: { en: 'Brass Automaton', fr: 'Automate de Laiton' },
        cardType: { reference: 'CHARACTER', name: { en: 'Character' } },
        cardSubTypes: [{ reference: 'ROBOT', name: { en: 'Robot' } }],
        cardRarity: { reference: 'COMMON' },
        mainCost: 3,
        recallCost: 2,
        forestPower: 1,
        mountainPower: 4,
        oceanPower: 0,
        mainEffect: { en: '{J} Gain #1 Boost#.' },
        echoEffect: { en: '{D} Draw 1.' },
        artists: [{ name: 'Jane Doe' }],
        set: { reference: 'MYSET', code: 'MYS' },
      },
      {
        locale: 'en',
        bgTransform: { zoom: 140, x: 25, y: 70, flipX: true },
        illustrationSource: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      },
    );

    const el = handle.element;
    expect(el.dataset['frameType']).toBe('char_c_1');
    expect(el.querySelector('.ac-card-title')?.textContent).toBe('Brass Automaton');
    expect(el.querySelector('.ac-card-type')?.textContent).toBe('Character - Robot');
    expect(el.querySelector('.ac-card-cost--main')?.textContent).toBe('3');
    expect(el.querySelector('.ac-card-cost--recall')?.textContent).toBe('2');
    expect(el.querySelectorAll('.ac-card-biome-row')).toHaveLength(3);
    expect(el.querySelector('.ac-card-echo')?.textContent).toContain('Echo'.slice(0, 0) + 'Draw 1.');
    expect(el.querySelector('.ac-card-qr svg path')).not.toBeNull();
    expect(el.querySelector('.ac-card-artist')?.textContent).toContain('Jane Doe');

    const pan = el.querySelector('.ac-card-art-pan') as HTMLElement;
    const img = el.querySelector('.ac-card-art-img') as HTMLImageElement;
    expect(pan.style.transform).toBe('scale(1.4)');
    expect(pan.style.transformOrigin).toBe('25% 70%');
    expect(img.style.objectPosition).toBe('75% 70%');
    expect(img.style.transform).toBe('scaleX(-1)');

    handle.cleanup();
  });

  it('renders hero reserve and landmark slot markers', () => {
    const handle = renderCardElement({
      reference: 'ALT_CORE_B_OR_01_C',
      name: 'Sigismar & Wingspan',
      cardType: { reference: 'HERO', name: 'Hero' },
      reserve: 2,
      permanent: 3,
      mainEffect: '{T} Create a Brassbug token.',
    });
    expect(handle.element.querySelectorAll('.ac-card-hero-slot-group--reserve .ac-card-hero-rect')).toHaveLength(2);
    expect(handle.element.querySelectorAll('.ac-card-hero-slot-group--landmarks .ac-card-hero-rect')).toHaveLength(3);
    handle.cleanup();
  });

  it('batches <altered-card> requests via POST /api/cards/batch and emits light-DOM canvas ready marker', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => [
        {
          reference: 'FAN_CUSTOM_A_BR_01_R1',
          name: { fr: 'Dragon Mécanique', en: 'Clockwork Dragon' },
          cardType: { reference: 'CHARACTER', name: { fr: 'Personnage' } },
          cardRarity: { reference: 'RARE' },
          mainCost: 5,
          recallCost: 4,
          forestPower: 5,
          mountainPower: 6,
          oceanPower: 4,
          mainEffect: { fr: '{J} Brûle tout.' },
          hasCommunityImages: true,
          imageVersion: 9,
        },
      ],
    }));
    vi.stubGlobal('fetch', fetchMock);

    const el = document.createElement('altered-card') as AlteredCardElement;
    el.setAttribute('ref', 'FAN_CUSTOM_A_BR_01_R1');
    el.setAttribute('locale', 'fr');
    document.body.appendChild(el);

    await vi.waitFor(() => {
      expect(el.shadowRoot?.querySelector('.ac-card-title')?.textContent).toBe('Dragon Mécanique');
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://cards.alteredcore.org/api/cards/batch?locale=fr');

    const art = el.shadowRoot?.querySelector('.ac-card-art-img') as HTMLImageElement;
    expect(art.src).toContain('/community/cards/assets/CUSTOM/FAN_CUSTOM_A_BR_01_R1.webp?v=9');

    // Simulate frame/art/biome/logo loads finishing in jsdom so ready resolves
    for (const img of el.shadowRoot?.querySelectorAll('img') ?? []) {
      img.dispatchEvent(new Event('load'));
    }
    await vi.waitFor(() => {
      expect(el.dataset['ready']).toBe('true');
    });
    expect(el.querySelector('canvas')).not.toBeNull();
  });
});
