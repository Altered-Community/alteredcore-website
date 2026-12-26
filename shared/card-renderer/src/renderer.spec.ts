import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AlteredCardElement,
  CARD_RENDERER_STYLES,
  DEFAULT_ART_CONFIG,
  FRAME_LAYOUTS,
  OFFICIAL_SET_LOGOS,
  assetRefOf,
  biomeVariants,
  buildEmbeddedFontCss,
  buildFontFaceCss,
  buildQrPayload,
  cardAssetUrl,
  cardEffects,
  cardIllustrationSources,
  cardImageUrl,
  clearCardFetchCache,
  clearEmbeddedFontCssCache,
  collectorNumberOf,
  communitySetLogoUrl,
  effectFontPx,
  effectLines,
  frameAssetPath,
  frameVariantOf,
  heroArtUrls,
  heroPortraitUrl,
  applyManualGold,
  goldTextOf,
  goldTokens,
  highlightRareEffectDiff,
  markGoldTokens,
  inferAdobeRgbSourceForBlob,
  isCardReference,
  isFanReference,
  isUniqueInstanceReference,
  isUniqueReference,
  linesHtml,
  needsAdobeRgbToSrgbCorrection,
  pickCanonicalCommon,
  qrModules,
  qrVersion,
  fetchCardBatched,
  registerAlteredCardElement,
  renderCardElement,
  resolveRareStatDiffs,
  selectFrameType,
  supportFontPx,
  toCardRenderDataFromApi,
  typeLineOf,
  uniqueArtUrls,
  type CardRenderData,
} from './index';
import { relayoutCardFace } from './layout-fit';
import cdnParityFixtures from './cdn-parity.fixtures.json';

const ASSETS_ROOT = resolve(__dirname, '../../../assets/card-renderer');

afterEach(() => {
  clearCardFetchCache();
  clearEmbeddedFontCssCache();
  document.body.innerHTML = '';
  document.head.querySelectorAll('style[data-ac-fonts-base]').forEach((el) => el.remove());
  vi.unstubAllGlobals();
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

  it('isUniqueInstanceReference requires a serial while isUniqueReference stays lenient for art helpers', () => {
    expect(isUniqueInstanceReference('ALT_EOLE_B_OR_109_U_374')).toBe(true);
    expect(isUniqueInstanceReference(' fan_set_b_or_10_u_4 ')).toBe(true);
    expect(isUniqueInstanceReference('ALT_EOLE_B_OR_109_U')).toBe(false);
    expect(isUniqueInstanceReference('ALT_EOLE_B_OR_109_U_')).toBe(false);
    expect(isUniqueInstanceReference('ALT_EOLE_B_OR_109_U_12X')).toBe(false);
    expect(isUniqueInstanceReference('ALT_EOLE_B_OR_109_C_015')).toBe(false);
    expect(isUniqueInstanceReference('ALT_DUSTER_B_NE_FOILER_C')).toBe(false);
    expect(isUniqueInstanceReference('ALT_FUGUE_A_AX_04_C')).toBe(false);
    expect(isUniqueInstanceReference('ALT_CORE_P_AX_04_C')).toBe(false);
    expect(isUniqueReference('ALT_EOLE_B_OR_109_U')).toBe(true);
  });

  it('prioritizes stable community/ URLs with ?v={N} query version when hasCommunityImages is true', () => {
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
      heroPortraitUrl('FAN_MYSET_A_AX_01_C', { hasCommunityImages: true, imageVersion: 4 }),
    ).toBe('https://cdn.alteredcore.org/community/cards/hero/FAN_MYSET_A_AX_01_C_1.webp?v=4');

    expect(
      heroPortraitUrl('FAN_MYSET_A_AX_01_C', { hasCommunityImages: true, imageVersion: 0 }),
    ).toBe('https://cdn.alteredcore.org/community/cards/hero/FAN_MYSET_A_AX_01_C_1.webp');

    expect(
      heroPortraitUrl('ALT_DUSTERCB_B_AX_01_C_12', { hasCommunityImages: false }),
    ).toBe('https://cdn.alteredcore.org/cards/hero/ALT_DUSTER_A_AX_01_C_1.webp');

    expect(
      heroPortraitUrl('ALT_DUSTERCB_A_AX_01_C_42', { hasCommunityImages: true, imageVersion: 1 }),
    ).toBe('https://cdn.alteredcore.org/community/cards/hero/ALT_DUSTERCB_A_AX_01_C_42_1.webp?v=1');

    expect(
      communitySetLogoUrl({ reference: 'MYSET', hasLogo: true, logoVersion: 5, logoExtension: 'png' }),
    ).toBe('https://cdn.alteredcore.org/community/assets/logos/MYSET.png?v=5');

    // I7: lowercase ref normalization & empty logoExtension fallback to 'svg'
    expect(cardImageUrl('  alt_core_b_ax_04_c  ', { locale: 'fr' })).toBe(
      'https://cdn.alteredcore.org/cards/fr/CORE/ALT_CORE_B_AX_04_C.webp',
    );
    expect(cardAssetUrl('  alt_core_b_ax_04_u_12  ', { hasCommunityImages: true, imageVersion: 2 })).toBe(
      'https://cdn.alteredcore.org/community/cards/assets/CORE/ALT_CORE_B_AX_04_U.webp?v=2',
    );
    expect(heroArtUrls('alt_core_a_ax_01_c', { locale: 'en' })).toEqual([
      'https://cdn.alteredcore.org/illustrations/CORE/ALT_CORE_A_AX_01_C_FRAMELESS_T1.webp',
      'https://cdn.alteredcore.org/cards/assets/CORE/ALT_CORE_A_AX_01_C.webp',
      'https://cdn.alteredcore.org/cards/en/CORE/ALT_CORE_A_AX_01_C.webp',
    ]);
    expect(
      communitySetLogoUrl({ reference: ' myset ', hasLogo: true, logoVersion: 3, logoExtension: '' }),
    ).toBe('https://cdn.alteredcore.org/community/assets/logos/MYSET.svg?v=3');
    expect(
      communitySetLogoUrl(
        { reference: 'myset', hasLogo: true, logoVersion: 0, logoExtension: '   ' },
        { setLogoExtension: '' },
      ),
    ).toBe('https://cdn.alteredcore.org/community/assets/logos/MYSET.svg');
  });

  it('orders community illustration sources first for FAN_ and custom prints without nonexistent /community/illustrations/ URLs or Equinox fallbacks on FAN_', () => {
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
    expect(sources).toEqual([
      'https://cdn.alteredcore.org/community/cards/assets/CUSTOM/FAN_CUSTOM_A_YZ_04_R1.webp?v=11',
      'https://cdn.alteredcore.org/community/cards/en/CUSTOM/FAN_CUSTOM_A_YZ_04_R1.webp?v=11',
    ]);
    expect(sources.some((u) => u.includes('/community/illustrations/'))).toBe(false);

    // FAN_ uniques auto-route to community/ even when hasCommunityImages is omitted/false, with ZERO Equinox fallback
    const fanUniqueSources = cardIllustrationSources(
      {
        reference: 'FAN_CUSTOM_B_OR_10_U_42',
        set: { reference: 'CUSTOM' },
        imageVersion: 6,
      },
      'T2',
      { cdnUrl: 'https://cdn.example', communityCdnUrl: '   ' },
    );
    expect(fanUniqueSources).toEqual([
      'https://cdn.example/community/cards/assets/CUSTOM/FAN_CUSTOM_B_OR_10_U.webp?v=6',
    ]);

    // heroArtUrls skips Equinox fallbacks for FAN_ heroes and prioritizes community asset for community ALT_ heroes
    expect(heroArtUrls('FAN_S1_A_AX_01_C', { locale: 'fr', imageVersion: 2 })).toEqual([
      'https://cdn.alteredcore.org/community/cards/assets/S1/FAN_S1_A_AX_01_C.webp?v=2',
      'https://cdn.alteredcore.org/community/cards/fr/S1/FAN_S1_A_AX_01_C.webp?v=2',
    ]);
    expect(heroArtUrls('ALT_CORE_A_AX_01_C', { locale: 'fr', hasCommunityImages: true, imageVersion: 3 })[0]).toBe(
      'https://cdn.alteredcore.org/community/cards/assets/CORE/ALT_CORE_A_AX_01_C.webp?v=3',
    );
  });

  it('matches shared cdn-parity.fixtures.json across distinct CDN origins and whitespace communityCdnUrl fallback', () => {
    const scenarios = [
      { cdnUrl: 'https://cdn.alteredcore.org', communityCdnUrl: 'https://community.alteredcore.org', expectedComm: 'https://community.alteredcore.org' },
      { cdnUrl: 'https://custom.cdn.test', communityCdnUrl: '   ', expectedComm: 'https://custom.cdn.test' },
    ];
    for (const s of scenarios) {
      const sub = (tpl: string) =>
        tpl.replace('{CDN}', s.cdnUrl).replace('{COMMUNITY_CDN}', s.expectedComm);

      for (const tc of cdnParityFixtures.cardImage) {
        expect(
          cardImageUrl(tc.ref, {
            cdnUrl: s.cdnUrl,
            communityCdnUrl: s.communityCdnUrl,
            locale: tc.locale,
            hasCommunityImages: tc.hasCommunityImages,
            imageVersion: tc.imageVersion,
          }),
          `${tc.label} (${s.cdnUrl})`,
        ).toBe(sub(tc.expected));
      }

      for (const tc of cdnParityFixtures.heroPortrait) {
        expect(
          heroPortraitUrl(tc.ref, {
            cdnUrl: s.cdnUrl,
            communityCdnUrl: s.communityCdnUrl,
            hasCommunityImages: tc.hasCommunityImages,
            imageVersion: tc.imageVersion,
          }),
          `${tc.label} (${s.cdnUrl})`,
        ).toBe(sub(tc.expected));
      }

      for (const tc of cdnParityFixtures.uniqueArt) {
        expect(
          uniqueArtUrls(tc.ref, tc.frame, {
            cdnUrl: s.cdnUrl,
            communityCdnUrl: s.communityCdnUrl,
            hasCommunityImages: tc.hasCommunityImages,
            imageVersion: tc.imageVersion,
          }),
          `${tc.label} (${s.cdnUrl})`,
        ).toEqual(tc.expected.map(sub));
      }
    }

    // Empty/whitespace communityCdnUrl on communitySetLogoUrl also falls back to opts.cdnUrl (not hardcoded DEFAULT_CDN_URL)
    expect(
      communitySetLogoUrl(
        { reference: 'MYSET', hasLogo: true, logoVersion: 2, logoExtension: 'svg' },
        { cdnUrl: 'http://localhost:8008/cdn', communityCdnUrl: '  ' },
      ),
    ).toBe('http://localhost:8008/cdn/community/assets/logos/MYSET.svg?v=2');
  });

  it('infers adobeRgbSource accurately for official CORE..EOLE source-art Blobs vs user Files and community prints', () => {
    const webpBlob = new Blob(['webp'], { type: 'image/webp' });
    const pngBlob = new Blob(['png'], { type: 'image/png' });
    const userFile = new File(['webp'], 'custom.webp', { type: 'image/webp' });

    expect(inferAdobeRgbSourceForBlob({ reference: 'ALT_CORE_B_AX_01_C', hasCommunityImages: false }, webpBlob)).toBe(true);
    expect(inferAdobeRgbSourceForBlob({ reference: 'ALT_EOLE_B_OR_10_C' }, webpBlob)).toBe(true);
    expect(inferAdobeRgbSourceForBlob({ reference: 'ALT_CORE_B_AX_01_C', hasCommunityImages: true }, webpBlob)).toBe(false);
    expect(inferAdobeRgbSourceForBlob({ reference: 'ALT_DUSTER_B_AX_01_C', hasCommunityImages: false }, webpBlob)).toBe(false);
    expect(inferAdobeRgbSourceForBlob({ reference: 'FAN_CORE_B_AX_01_C', hasCommunityImages: false }, webpBlob)).toBe(false);
    expect(inferAdobeRgbSourceForBlob({ reference: 'ALT_CORE_B_AX_01_C', hasCommunityImages: false }, pngBlob)).toBe(false);
    expect(inferAdobeRgbSourceForBlob({ reference: 'ALT_CORE_B_AX_01_C', hasCommunityImages: false }, userFile)).toBe(false);
  });

  it('detects Adobe RGB CDN .webp art for CORE..EOLE while skipping DUSTER, FUGUE, community/, JPEGs, and data/blob URLs', () => {
    for (const set of ['CORE', 'COREKS', 'ALIZE', 'BISE', 'CYCLONE', 'EOLE']) {
      expect(needsAdobeRgbToSrgbCorrection(`https://cdn.alteredcore.org/illustrations/${set}/ALT_${set}_B_AX_01_C_FRAMELESS_T1.webp`)).toBe(true);
      expect(needsAdobeRgbToSrgbCorrection(`https://cdn.alteredcore.org/cards/assets/${set}/ALT_${set}_B_AX_01_U.webp`)).toBe(true);
    }
    expect(needsAdobeRgbToSrgbCorrection('https://cdn.alteredcore.org/illustrations/DUSTER/ALT_DUSTER_B_AX_01_C_FRAMELESS_T1.webp')).toBe(false);
    expect(needsAdobeRgbToSrgbCorrection('https://cdn.alteredcore.org/illustrations/FUGUE/ALT_FUGUE_B_LY_148_C_FRAMELESS_T1.webp')).toBe(false);
    expect(needsAdobeRgbToSrgbCorrection('https://cdn.alteredcore.org/community/cards/assets/CORE/ALT_CORE_B_AX_01_C.webp?v=2')).toBe(false);
    expect(needsAdobeRgbToSrgbCorrection('https://cdn.alteredcore.org/illustrations_hd/CORE/ALT_CORE_B_AX_01_C.jpg')).toBe(false);
    expect(needsAdobeRgbToSrgbCorrection('/assets/card-renderer/img/ALT_OFFICIAL_CARDBACK.png')).toBe(false);
    expect(needsAdobeRgbToSrgbCorrection('data:image/png;base64,abc')).toBe(false);
    expect(needsAdobeRgbToSrgbCorrection('blob:http://localhost/123')).toBe(false);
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

  it('selects spell, landmark permanent, expedition permanent, feat, hero, and token frames whose PNGs exist', () => {
    const cases: Array<[CardRenderData, string]> = [
      [{ reference: 'ALT_CORE_B_AX_01_C', cardType: { reference: 'SPELL' }, mainEffect: shortMain }, 'spell_c_3'],
      [{ reference: 'ALT_CORE_B_AX_01_R1', cardType: { reference: 'SPELL' }, mainEffect: shortMain, echoEffect: echo }, 'spell_r_1'],
      [{ reference: 'ALT_FUGUE_B_YZ_147_E', cardType: { reference: 'SPELL' }, mainEffect: shortMain }, 'spell_e_3'],
      [{ reference: 'ALT_CORE_B_AX_01_C', cardType: { reference: 'LANDMARK_PERMANENT' }, mainEffect: shortMain }, 'perm_c_3'],
      [{ reference: 'ALT_EOLE_B_OR_01_E', cardType: { reference: 'PERMANENT' }, mainEffect: shortMain }, 'perm_e_3'],
      [{ reference: 'ALT_EOLE_B_BR_122_E', cardType: { reference: 'LANDMARK_PERMANENT' }, cardSubTypes: [{ reference: 'FEAT' }], mainEffect: '{J} Gain 2 boosts.\n[Completed]: Draw a card.' }, 'feat_e_1'],
      [{ reference: 'ALT_EOLE_B_BR_118_R2', faction: { code: 'OR' }, cardType: { reference: 'LANDMARK_PERMANENT' }, cardSubTypes: [{ reference: 'FEAT' }], mainEffect: '{J} Gain 2 boosts.\n[Completed]: Draw a card.' }, 'feat_r_oof_1'],
      [{ reference: 'ALT_CYCLONE_B_MU_01_R1', cardType: { reference: 'EXPEDITION_PERMANENT' }, mainEffect: shortMain, echoEffect: echo }, 'expperm_r_1'],
      [{ reference: 'ALT_CORE_B_YZ_01_C', cardType: { reference: 'HERO' } }, 'hero_c_1'],
      [{ reference: 'ALT_CORE_B_OR_01_C', cardType: { reference: 'TOKEN' }, mainEffect: shortMain }, 'tok_c_1'],
      [{ reference: 'ALT_FUGUE_B_AX_148_C', cardType: { reference: 'TOKEN' }, recallCost: 2, mainEffect: 'I cost {2} less.\n(I am created in Reserve.)' }, 'tok_recall_2'],
      [{ reference: 'ALT_CORE_B_NE_01_C', cardType: { reference: 'TOKEN' }, mainEffect: 'x'.repeat(120) }, 'tok_ne_2'],
      [{ reference: 'ALT_CORE_B_NE_01_C', cardType: { reference: 'TOKEN_MANA' } }, 'tok_mana'],
      [{ reference: 'ALT_CORE_B_NE_01_C', cardType: { reference: 'TOKEN_LANDMARK_PERMANENT' } }, 'tok_ne_perm'],
      [{ reference: 'ALT_ALIZE_B_MU_41_C', cardType: { reference: 'SPELL' }, mainEffect: shortMain, echoEffect: echo }, 'spell_c_1'],
      [{ reference: 'ALT_BISE_B_MU_56_R1', cardType: { reference: 'CHARACTER' }, mainEffect: longMain, echoEffect: echo }, 'char_r_2'],
    ];

    for (const [card, expectedFrame] of cases) {
      const ft = selectFrameType(card);
      expect(ft).toBe(expectedFrame);
      const faction = (card.faction?.code ?? card.reference.split('_')[3]) as 'AX' | 'BR' | 'LY' | 'MU' | 'OR' | 'YZ' | 'NE';
      const relPath = frameAssetPath(faction, ft);
      const absPath = resolve(ASSETS_ROOT, relPath);
      expect(existsSync(absPath), `missing ${relPath}`).toBe(true);
      expect(readFileSync(absPath).length, `truncated ${relPath}`).toBeGreaterThan(50_000);
    }
  });

  it('ships valid SVG files for every official set logo and localizes collector number suffixes', () => {
    for (const setCode of OFFICIAL_SET_LOGOS) {
      const logoPath = resolve(ASSETS_ROOT, 'logos', `${setCode}.svg`);
      expect(existsSync(logoPath), `missing logo ${logoPath}`).toBe(true);
      const body = readFileSync(logoPath, 'utf8').trim();
      expect(body.startsWith('<svg') || body.startsWith('<?xml'), `corrupt logo ${logoPath}`).toBe(true);
    }

    expect(
      collectorNumberOf({ reference: 'ALT_FUGUE_B_AX_148_C', collectorNumberFormatedId: 'NEJ-109-T-EN' }, 'fr'),
    ).toBe('NEJ-109-T-FR');
    expect(effectFontPx(147, 2, 27, true)).toBe(24);
    expect(frameVariantOf('tok_recall_2')).toBe('T1');
    expect(frameVariantOf('tok_c_2')).toBe('T1');
    expect(frameVariantOf('tok_ne_2')).toBe('T1');

    // All 24 generated Exalted Spell frames exist and are non-truncated
    for (const f of ['AX', 'BR', 'LY', 'MU', 'OR', 'YZ'] as const) {
      for (const t of [1, 2, 3, 4] as const) {
        const relPath = frameAssetPath(f, `spell_e_${t}`);
        expect(relPath).toBe(`frames/OFFICIAL/${f}/ALT_${f}_E_FRAME_EXALTED_SPELL_T${t}.png`);
        const absPath = resolve(ASSETS_ROOT, relPath);
        expect(existsSync(absPath), `missing ${relPath}`).toBe(true);
        expect(readFileSync(absPath).length, `truncated ${relPath}`).toBeGreaterThan(50_000);
      }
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
      mainEffect: '{J} [Resupply] and [[Anchored]] (#gold#) ({T}) (Reminder & <tag>)  Next {0} {2} {X}',
      echoEffect: '{D} Echo line',
    });
    const html = linesHtml(main);
    expect(html).toContain('class="glyph"');
    expect(html).toContain('class="b">Resupply</span>');
    expect(html).toContain('class="b u">Anchored</span>');
    expect(html).toContain('class="i gold">gold</span>');
    expect(html).toContain('class="i rem">(Reminder &amp; &lt;tag&gt;)</span>');
    expect(html).not.toContain('class="glyph rem"');
    expect(html).toContain('class="num" role="img" aria-label="0">\ue022</span>');
    expect(html).toContain('class="num" role="img" aria-label="2">\ue01a</span>');
    expect(html).toContain('class="num" role="img" aria-label="X">\ue02c</span>');
    expect(linesHtml(echo)).toContain('Echo line');

    // Icons and circled numbers inside a reminder inherit the muted .rem class and scaled size
    const remWithIcon = linesHtml(effectLines('(Épuisez-le ({T}) et payez {2} de plus.)'));
    expect(remWithIcon).toContain('class="glyph rem"');
    expect(remWithIcon).toContain('class="num rem"');

    expect(effectFontPx(50)).toBe(31);
    expect(effectFontPx(260)).toBe(28);
    expect(supportFontPx(190)).toBe(19);

    // Multi-line #...# gold spans carry across "  " and "\n" cleanly without leaking literal '#'
    const multiLineGold = effectLines('#Line one  • Bullet two#  Plain three');
    expect(multiLineGold).toHaveLength(3);
    expect(multiLineGold[0].some((p) => p.kind === 'text' && p.text.includes('Line one') && p.gold)).toBe(true);
    expect(multiLineGold[1].some((p) => p.kind === 'text' && p.text.includes('Bullet two') && p.gold)).toBe(true);
    expect(multiLineGold[2].every((p) => !p.gold)).toBe(true);
    expect(linesHtml(multiLineGold)).not.toContain('#');
    expect(linesHtml(multiLineGold)).toContain('class="ac-card-line is-bullet"');
  });

  it('underlines Fleeting, Anchored, and Asleep status keywords across all 5 locales and raw codes', () => {
    const tokens = [
      '[Fleeting]', '[Anchored]', '[Asleep]',
      '[FLEETING]', '[FLEETING_CHAR]', '[FLEETING_CHA_P]',
      '[ANCHORED]', '[ANCHORED_FS]', '[ANCHORED_CHA_P]',
      '[ASLEEP]', '[ASLEEP_CHA_P]',
      '[Fugace]', '[Fugaces]', '[Ancré]', '[Ancrée]', '[Ancrés]', '[Ancrées]',
      '[Endormi]', '[Endormie]', '[Endormis]', '[Endormies]',
      '[Fugacidad]', '[Anclaje]', '[Sueño]',
      '[Vergänglich]', '[Vergängliche]', '[Verankert]', '[Schlafend]',
      '[Fugaci]', '[Ancorato]', '[Dormiente]',
    ];
    const html = linesHtml(effectLines(tokens.join(' ')));
    for (const tok of tokens) {
      const word = tok.slice(1, -1);
      expect(html, tok).toContain(`<span class="b u">${word}</span>`);
    }

    // Non-status keywords stay bold-only; unbracketed reminder text stays plain italic.
    const other = linesHtml(effectLines('[Resupply] [Sabotez] [Seasoned] (Its Base Cost is Reserve if Fleeting.)'));
    expect(other).toContain('<span class="b">Resupply</span>');
    expect(other).toContain('<span class="b">Sabotez</span>');
    expect(other).toContain('<span class="b">Seasoned</span>');
    expect(other).toContain('<span class="i rem">(Its Base Cost is Reserve if Fleeting.)</span>');
    expect(other).not.toContain('class="b u"');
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
    expect(el.querySelector('.ac-card-echo')?.textContent).toContain('Draw 1.');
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

  it('renders hero reserve and landmark slot markers with localized labels', () => {
    const handle = renderCardElement(
      {
        reference: 'ALT_DUSTER_B_OR_85_C',
        name: 'Matz & Hive',
        faction: { code: 'OR', name: 'Ordis' },
        cardType: { reference: 'HERO', name: { fr: 'Héros', en: 'Hero' } },
        reserve: 2,
        mainEffect: '{T} Créez un jeton.',
      },
      { locale: 'fr' },
    );
    expect(handle.element.querySelector('.ac-card-type')?.textContent).toBe('Héros Ordis');
    expect(handle.element.querySelector('.ac-card-hero-slot-group--reserve .ac-card-hero-slot-label')?.textContent).toBe('RÉSERVE');
    expect(handle.element.querySelector('.ac-card-hero-slot-group--landmarks .ac-card-hero-slot-label')?.textContent).toBe('REPÈRES');
    expect(handle.element.querySelectorAll('.ac-card-hero-slot-group--reserve .ac-card-hero-rect')).toHaveLength(2);
    expect(handle.element.querySelectorAll('.ac-card-hero-slot-group--landmarks .ac-card-hero-rect')).toHaveLength(3);
    handle.cleanup();
  });

  it('renders Feat cards with Completed effect split into the bottom bar and upper reminder banner', () => {
    const handle = renderCardElement(
      {
        reference: 'ALT_EOLE_B_BR_122_E',
        name: { fr: 'Tenez bon !' },
        faction: { code: 'BR', name: 'Bravos' },
        cardType: { reference: 'LANDMARK_PERMANENT', name: { fr: 'Repère Permanent' } },
        cardSubTypes: [{ reference: 'FEAT', name: { fr: 'Prouesse' } }],
        rarity: { reference: 'EXALTED' },
        mainCost: 2,
        recallCost: 2,
        mainEffect: { fr: '{J} Un Personnage ciblé gagne 2 boosts.\n[Accomplie] : Lorsqu’un Compagnon rejoint — Il gagne 1 boost.' },
      },
      { locale: 'fr' },
    );
    expect(handle.element.dataset['frameType']).toBe('feat_e_1');
    expect(handle.element.classList.contains('is-permanent')).toBe(true);
    expect(handle.element.querySelector('.ac-card-perm-reminder')?.textContent).toContain('Accomplissez-moi');
    expect(handle.element.querySelector('.ac-card-effects')?.textContent).not.toContain('Accomplie');
    expect(handle.element.querySelector('.ac-card-echo')?.textContent).toContain('Accomplie');
    expect(handle.element.querySelector('.ac-card-echo')?.textContent).toContain('—');
    handle.cleanup();
  });

  it('renders FUGUE Signature Tokens with recallCost only and hides biomes on TOKEN_MANA', () => {
    const recallToken = renderCardElement({
      reference: 'ALT_FUGUE_B_AX_148_C',
      name: 'Oddball',
      cardType: { reference: 'TOKEN', name: 'Token Character' },
      recallCost: 2,
      forestPower: 2,
      mountainPower: 2,
      oceanPower: 2,
      mainEffect: 'I cost {2} less.\n(I am created in Reserve.)',
    });
    expect(recallToken.element.dataset['frameType']).toBe('tok_recall_2');
    expect(recallToken.element.querySelector('.ac-card-cost--main')).toBeNull();
    expect(recallToken.element.querySelector('.ac-card-cost--recall')?.textContent).toBe('2');
    expect(recallToken.element.querySelectorAll('.ac-card-biome-badge')).toHaveLength(3);
    recallToken.cleanup();

    const manaToken = renderCardElement({
      reference: 'ALT_CORE_B_NE_01_C',
      name: 'Mana',
      cardType: { reference: 'TOKEN_MANA', name: 'Mana' },
    });
    expect(manaToken.element.querySelectorAll('.ac-card-biome-badge')).toHaveLength(0);
    manaToken.cleanup();

    // Exalted Spell uses generated EXALTED_SPELL frame with no synthetic .ac-card-exalted-panel
    const exaltedSpell = renderCardElement({
      reference: 'ALT_FUGUE_B_YZ_147_E',
      name: 'Boucle Périlleuse',
      faction: { code: 'YZ' },
      cardType: { reference: 'SPELL', name: 'Sort' },
      cardRarity: { reference: 'EXALTED' },
      mainCost: 7,
      recallCost: 7,
      mainEffect: '[Fugace].  Redressez huit Orbes.',
    });
    expect(exaltedSpell.element.dataset['frameType']).toBe('spell_e_3');
    expect(exaltedSpell.element.querySelector('.ac-card-exalted-panel')).toBeNull();
    expect(exaltedSpell.element.querySelector('.ac-card-frame-img')?.getAttribute('src')).toContain(
      'ALT_YZ_E_FRAME_EXALTED_SPELL_T3.png',
    );
    exaltedSpell.cleanup();

    // Expedition Permanent renders Gear/Wrench .ac-card-perm-badge SVG while Landmark Permanent does not
    const expPerm = renderCardElement({
      reference: 'ALT_ALIZE_B_MU_44_R1',
      name: 'Tente Florale',
      faction: { code: 'MU' },
      cardType: { reference: 'EXPEDITION_PERMANENT', name: "Permanent d'Expédition" },
      cardRarity: { reference: 'RARE' },
      mainCost: 2,
      recallCost: 1,
      mainEffect: '{J} [Ravitaillez].',
      echoEffect: '{D} Gagnez Ancré.',
    });
    expect(expPerm.element.dataset['frameType']).toBe('expperm_r_1');
    expect(expPerm.element.querySelector('.ac-card-perm-badge svg')).not.toBeNull();
    expect(expPerm.element.querySelector('div, p, ul, li, button')).toBeNull();
    expPerm.cleanup();

    const landPerm = renderCardElement({
      reference: 'ALT_ALIZE_B_AX_46_C',
      name: 'Galeries',
      faction: { code: 'AX' },
      cardType: { reference: 'LANDMARK_PERMANENT', name: 'Repère Permanent' },
      cardRarity: { reference: 'COMMON' },
      mainCost: 3,
      recallCost: 3,
      mainEffect: '{J} Piochez.',
    });
    expect(landPerm.element.dataset['frameType']).toBe('perm_c_3');
    expect(landPerm.element.querySelector('.ac-card-perm-badge')).toBeNull();
    landPerm.cleanup();
  });

  it('vertically centers effect boxes across echo-flex, compact-narrow, and tall QR-float frames', () => {
    for (const [id, spec] of Object.entries(FRAME_LAYOUTS)) {
      expect(spec.boxTop, `${id} boxTop`).toBeGreaterThan(50);
      expect(spec.boxBottom, `${id} boxBottom`).toBeGreaterThan(spec.boxTop + 10);
      expect(spec.boxBottom, `${id} boxBottom`).toBeLessThanOrEqual(94);
    }

    // Compact narrow frame (ALT_FUGUE_B_LY_148_C Shift in Expert mode): flex-centered narrow box, no QR float spacer
    const shiftExpert = renderCardElement(
      {
        reference: 'ALT_FUGUE_B_LY_148_C',
        name: 'Shift',
        cardType: { reference: 'TOKEN', name: 'Jeton Personnage' },
        cardSubTypes: [{ reference: 'COMPANION', name: 'Compagnon' }],
        recallCost: 1,
        forestPower: 1,
        mountainPower: 1,
        oceanPower: 1,
        mainEffect: '{R} Lancez un dé. Sur 4+ : Je gagne 1 boost.',
      },
      { locale: 'fr' },
    );
    expect(shiftExpert.element.dataset['frameType']).toBe('tok_recall_1');
    const expertEffects = shiftExpert.element.querySelector('.ac-card-effects') as HTMLElement;
    expect(expertEffects.classList.contains('is-flex')).toBe(true);
    expect(expertEffects.style.width).toBe('64.5%');
    expect(expertEffects.style.top).toBe('80.2%');
    expect(expertEffects.querySelector('.ac-card-qr-spacer')).toBeNull();
    // 28-char "Jeton Personnage - Compagnon" stays at full 28px (3.763cqw) matching official print
    const expertType = shiftExpert.element.querySelector('.ac-card-type') as HTMLElement;
    expect(expertType.style.fontSize).toBe('3.763cqw');
    shiftExpert.cleanup();

    // Tall single-box frame (Shift in Débutant mode): QR float cutout + vertical centering pad
    const shiftBeginner = renderCardElement(
      {
        reference: 'ALT_FUGUE_B_LY_148_C',
        name: 'Shift',
        cardType: { reference: 'TOKEN', name: 'Jeton Personnage' },
        cardSubTypes: [{ reference: 'COMPANION', name: 'Compagnon' }],
        recallCost: 1,
        forestPower: 1,
        mountainPower: 1,
        oceanPower: 1,
        mainEffect:
          "{R} Lancez un dé. Sur 4+ : Je gagne 1 boost. (Un boost est un compteur +1/+1/+1. Retirez-le lorsqu'il quitte la zone d'Expédition.)  (Je suis créé en Réserve. Vous pouvez me jouer en Expédition. Retirez-moi du jeu si je devais aller ailleurs.)",
      },
      { locale: 'fr' },
    );
    expect(shiftBeginner.element.dataset['frameType']).toBe('tok_recall_2');
    const beginnerEffects = shiftBeginner.element.querySelector('.ac-card-effects') as HTMLElement;
    expect(beginnerEffects.classList.contains('is-flex')).toBe(false);
    expect(beginnerEffects.style.top).toBe('69.2%');
    expect(beginnerEffects.querySelector('.ac-card-qr-spacer-top')).not.toBeNull();
    expect(beginnerEffects.querySelector('.ac-card-vpad')).not.toBeNull();
    shiftBeginner.cleanup();

    // Echo frame (Character T1): pure flex box with no QR float inside main box
    const charEcho = renderCardElement({
      reference: 'ALT_CORE_B_AX_01_C',
      name: 'Test',
      cardType: { reference: 'CHARACTER', name: 'Character' },
      mainEffect: '{J} Draw a card.',
      echoEffect: '{D} Gain 1 boost.',
    });
    expect(charEcho.element.dataset['frameType']).toBe('char_c_1');
    const charEffects = charEcho.element.querySelector('.ac-card-effects') as HTMLElement;
    expect(charEffects.classList.contains('is-flex')).toBe(true);
    expect(charEffects.querySelector('.ac-card-qr-spacer')).toBeNull();
    charEcho.cleanup();
  });

  it('falls back to ALT_OFFICIAL_CARDBACK placeholder and reports fallback status when illustrationSource fails', () => {
    const statuses: string[] = [];
    const handle = renderCardElement(
      {
        reference: 'ALT_ALIZE_B_LY_39_E',
        name: { fr: 'Tour de Passe-Passe' },
        cardType: { reference: 'SPELL', name: { fr: 'Sort' } },
        cardRarity: { reference: 'EXALTED' },
        mainCost: 2,
        recallCost: 2,
        mainEffect: { fr: 'Piochez une carte.' },
      },
      {
        locale: 'fr',
        assetsBaseUrl: '/assets/card-renderer',
        illustrationSource: '/papi/card-referential/source-art?reference=ALT_ALIZE_B_LY_39_E',
        bgTransform: { zoom: 180, x: 20, y: 80, flipX: true },
        onArtStatus: (s) => statuses.push(s),
      },
    );

    const artImg = handle.element.querySelector('.ac-card-art-img') as HTMLImageElement;
    const artPan = handle.element.querySelector('.ac-card-art-pan') as HTMLElement;
    expect(artImg.src).toContain('/papi/card-referential/source-art');

    // Simulate HTTP 404 on the source-art proxy
    artImg.dispatchEvent(new Event('error'));
    expect(artImg.src).toContain('/assets/card-renderer/img/ALT_OFFICIAL_CARDBACK.png');

    // Placeholder loads cleanly -> marks fallback status and resets transform so cardback isn't distorted
    artImg.dispatchEvent(new Event('load'));
    expect(handle.element.dataset['artStatus']).toBe('fallback');
    expect(handle.element.classList.contains('is-art-fallback')).toBe(true);
    expect(handle.element.querySelector('.ac-card-color-filter')).toBeNull();
    expect(artImg.classList.contains('is-broken')).toBe(false);
    expect(artPan.style.transform).toBe('scale(1)');
    expect(statuses).toEqual(['fallback']);
    handle.cleanup();
  });

  it('attaches an inline linearRGB SVG color matrix filter for CORE..EOLE CDN .webp art and skips FUGUE', () => {
    const coreCard = renderCardElement({
      reference: 'ALT_CORE_B_AX_04_C',
      name: 'Kelon Elemental',
      cardType: { reference: 'CHARACTER', name: 'Character' },
    });
    const coreArt = coreCard.element.querySelector('.ac-card-art-img') as HTMLImageElement;
    coreArt.dispatchEvent(new Event('load'));
    const filterSvg = document.getElementById('ac-cr-adobe-rgb-defs');
    const filterEl = filterSvg?.querySelector('filter');
    expect(filterEl).not.toBeNull();
    expect(filterEl?.getAttribute('color-interpolation-filters')).toBe('linearRGB');
    const filterId = filterEl?.getAttribute('id');
    expect(filterId).toBe('ac-cr-adobe-rgb');
    expect(coreCard.element.querySelector('.ac-card-color-filter')).toBeNull();
    expect(coreArt.style.filter).toContain(`#${filterId}`);
    expect(coreCard.element.dataset['artColorFix']).toBe('adobe-rgb');
    expect(coreCard.element.querySelector('div, p, ul, li, button')).toBeNull();
    coreCard.cleanup();

    const fugueCard = renderCardElement({
      reference: 'ALT_FUGUE_B_LY_148_C',
      name: 'Shift',
      cardType: { reference: 'TOKEN', name: 'Token' },
    });
    const fugueArt = fugueCard.element.querySelector('.ac-card-art-img') as HTMLImageElement;
    fugueArt.dispatchEvent(new Event('load'));
    expect(fugueCard.element.querySelector('.ac-card-color-filter')).toBeNull();
    expect(fugueArt.style.filter).toBe('');
    fugueCard.cleanup();
  });

  it('uses phrasing-only HTML, exposes localized a11y labels, hides stats on unhydrated cards, and auto-shows flavorText when space permits', () => {
    // Non-echo card with short effect + flavorText -> shows divider + flavorText and uses phrasing-only elements
    const kelon = renderCardElement(
      {
        reference: 'ALT_CORE_B_AX_04_C',
        name: { fr: 'Élémentaire de Kélon' },
        cardType: { reference: 'CHARACTER', name: { fr: 'Personnage' } },
        cardSubTypes: [{ reference: 'ELEMENTAL', name: { fr: 'Élémentaire' } }],
        mainCost: 2,
        recallCost: 2,
        forestPower: 1,
        mountainPower: 3,
        oceanPower: 3,
        mainEffect: { fr: '{H} Mettez une carte de votre main en Réserve.' },
        flavorText: { fr: 'Tout comme les ingénieurs Axiom, les Élémentaires de Kélon ont le goût de la découverte.' },
      },
      { locale: 'fr' },
    );
    expect(kelon.element.querySelector('div, p, ul, li, button')).toBeNull();
    expect(kelon.element.tagName).toBe('SPAN');
    expect([...kelon.element.querySelectorAll('.ac-card-biomes [role="listitem"]')].map((n) => n.getAttribute('aria-label'))).toEqual([
      'Forêt 1',
      'Montagne 3',
      'Océan 3',
    ]);
    const flavor = kelon.element.querySelector('.ac-card-flavor') as HTMLElement;
    expect(flavor).not.toBeNull();
    expect(flavor.classList.contains('is-hidden')).toBe(false);
    expect(flavor.querySelector('.ac-card-flavor-rule')).not.toBeNull();
    expect(flavor.querySelector('.ac-card-flavor-text')?.textContent).toContain('goût de la découverte');
    kelon.cleanup();

    // Echo-only card with empty main box (e.g. Alice) prints flavorText centered without a divider rule
    const alice = renderCardElement(
      {
        reference: 'ALT_CORE_B_YZ_13_C',
        name: 'Alice',
        cardType: { reference: 'CHARACTER', name: 'Personnage' },
        mainCost: 2,
        recallCost: 2,
        forestPower: 2,
        mountainPower: 2,
        oceanPower: 2,
        mainEffect: null,
        echoEffect: '{D} : [Après vous].',
        flavorText: '« Je parie que vous n’avez jamais parlé au Temps. »',
      },
      { locale: 'fr' },
    );
    const aliceFlavor = alice.element.querySelector('.ac-card-flavor') as HTMLElement;
    expect(aliceFlavor).not.toBeNull();
    expect(aliceFlavor.classList.contains('is-hidden')).toBe(false);
    expect(aliceFlavor.querySelector('.ac-card-flavor-rule')).toBeNull();
    expect(aliceFlavor.querySelector('.ac-card-flavor-text')?.textContent).toContain('parlé au Temps');
    alice.cleanup();

    // Card with a short main effect + Echo box shows divider + flavorText when space permits
    const withEcho = renderCardElement(
      {
        reference: 'ALT_EOLE_B_AX_106_U_1',
        name: 'Salamandre Furtive',
        cardType: { reference: 'CHARACTER', name: 'Personnage' },
        mainCost: 3,
        recallCost: 2,
        forestPower: 3,
        mountainPower: 0,
        oceanPower: 3,
        mainEffect: '{J} Piochez une carte.',
        echoEffect: '{D} : [Ravitaillez Épuisé].',
        flavorText: 'Parfaite pour passer sous les radars.',
      },
      { locale: 'fr' },
    );
    const echoFlavor = withEcho.element.querySelector('.ac-card-flavor') as HTMLElement;
    expect(echoFlavor).not.toBeNull();
    expect(echoFlavor.classList.contains('is-hidden')).toBe(false);
    expect(echoFlavor.querySelector('.ac-card-flavor-rule')).not.toBeNull();
    withEcho.cleanup();

    // Card with very long main effect hides flavorText automatically so ability text is never crowded
    const longMain = renderCardElement(
      {
        reference: 'ALT_CORE_B_AX_04_C',
        name: 'Long Effect',
        cardType: { reference: 'CHARACTER', name: 'Personnage' },
        mainCost: 2,
        recallCost: 2,
        forestPower: 1,
        mountainPower: 1,
        oceanPower: 1,
        mainEffect: '{H} '.repeat(60) + 'Effet très long qui remplit toute la zone de texte de la carte.',
        flavorText: 'Texte d’ambiance qui ne rentre pas.',
      },
      { locale: 'fr' },
    );
    expect(longMain.element.querySelector('.ac-card-flavor')?.classList.contains('is-hidden')).toBe(true);
    longMain.cleanup();

    // Unhydrated deck line with no costs/powers hides biome badges and cost orbs
    const unhydrated = renderCardElement({
      reference: 'ALT_CORE_B_OR_17_U_4785',
      name: 'Jeanne d’Arc',
    });
    expect(unhydrated.element.querySelector('.ac-card-cost')).toBeNull();
    expect(unhydrated.element.querySelector('.ac-card-biomes')).toBeNull();
    expect(unhydrated.element.querySelector('.ac-card-effects')).toBeNull();
    unhydrated.cleanup();
  });

  it('highlights Rare divergences in gold for costs, biomes, nested icons/numbers/keywords, and commonCard diffs', () => {
    // 1. Nested tokens inside #...# preserve bold keywords, icons, and circled digits with gold styling
    const lines = effectLines('#{D} : [Ravitaillez Épuisé].# (Défaussez-moi de la Réserve pour ça.)');
    expect(lines).toHaveLength(1);
    expect(lines[0].some((p) => p.kind === 'icon' && p.title === 'Discard from Reserve' && p.gold)).toBe(true);
    expect(lines[0].some((p) => p.kind === 'text' && p.text === 'Ravitaillez Épuisé' && p.bold && p.gold)).toBe(true);
    expect(lines[0].some((p) => p.kind === 'text' && p.text.includes('Défaussez-moi') && p.italic && !p.gold)).toBe(true);

    const numLines = effectLines('Base Cost #{2} or less.#');
    expect(numLines[0].some((p) => p.kind === 'number' && p.text === '2' && p.gold)).toBe(true);

    // Unmatched stray '#' stays literal and never turns following text gold
    const stray = effectLines('Card #1 gains [Ancré].');
    expect(stray[0].every((p) => !p.gold)).toBe(true);

    // Nested parentheses inside reminders preserve italic after the inner closing ')'
    const nestedParen = effectLines('(Épuisez-le ({T}) puis continuez.)');
    expect(nestedParen[0].some((p) => p.kind === 'text' && p.text.includes('puis continuez') && p.italic)).toBe(true);

    // Highlighted Rare Feat [Completed] line (leading '#') still splits into the bottom echo bar
    const rareFeat = renderCardElement(
      {
        reference: 'ALT_EOLE_B_LY_121_R1',
        name: 'Enfumez-les',
        cardType: { reference: 'LANDMARK_PERMANENT', name: 'Repère Permanent' },
        cardSubTypes: [{ reference: 'FEAT', name: 'Prouesse' }],
        cardRarity: { reference: 'RARE' },
        mainCost: 2,
        recallCost: 2,
        mainEffect: '{J} Piochez une carte.\n#[Accomplie] : Gagnez 2 boosts.#',
      },
      { locale: 'fr' },
    );
    expect(rareFeat.element.querySelector('.ac-card-echo .b.gold')?.textContent).toBe('Accomplie');
    rareFeat.cleanup();

    // 2. Explicit #...# displayCosts / displayPowers mark costs and biome values with .is-rare-diff
    const explicitRare = renderCardElement(
      {
        reference: 'ALT_CORE_B_LY_20_R1',
        name: 'Asmodée',
        cardType: { reference: 'CHARACTER', name: 'Personnage' },
        cardRarity: { reference: 'RARE' },
        mainCost: 5,
        recallCost: 5,
        displayCosts: { main: '#5#', recall: '5' },
        forestPower: 4,
        mountainPower: 4,
        oceanPower: 4,
        displayPowers: { forest: '#4#', mountain: '4', ocean: '#4#' },
        mainEffect: '{H} #Vous pouvez mettre# une carte de votre main en Réserve.',
        echoEffect: '#{D} : [Ravitaillez Épuisé].# (Défaussez-moi de la Réserve pour ça.)',
      },
      { locale: 'fr' },
    );
    expect(explicitRare.element.querySelector('.ac-card-cost--main')?.classList.contains('is-rare-diff')).toBe(true);
    expect(explicitRare.element.querySelector('.ac-card-cost--recall')?.classList.contains('is-rare-diff')).toBe(false);
    expect(explicitRare.element.querySelector('.ac-card-biome-row--f')?.classList.contains('is-rare-diff')).toBe(true);
    expect(explicitRare.element.querySelector('.ac-card-biome-row--m')?.classList.contains('is-rare-diff')).toBe(false);
    expect(explicitRare.element.querySelector('.ac-card-biome-row--o')?.classList.contains('is-rare-diff')).toBe(true);
    expect(explicitRare.element.querySelector('.ac-card-effects .gold')?.textContent).toBe('Vous pouvez mettre');
    expect(explicitRare.element.querySelector('.ac-card-echo .glyph.gold')).not.toBeNull();
    expect(explicitRare.element.querySelector('.ac-card-echo .b.gold')?.textContent).toBe('Ravitaillez Épuisé');
    expect(explicitRare.element.querySelector('.ac-card-echo .i.gold')).toBeNull();
    explicitRare.cleanup();

    // 3. Automatic commonCard diffing (Card Forge live preview / export) highlights stats, main, and echo without reminders
    const commonCard = {
      reference: 'ALT_ALIZE_B_LY_33_C',
      name: 'Le Bonhomme de Neige',
      cardType: { reference: 'CHARACTER', name: 'Personnage' },
      cardRarity: { reference: 'COMMON' },
      mainCost: 2,
      recallCost: 3,
      forestPower: 1,
      mountainPower: 3,
      oceanPower: 3,
      mainEffect: '{J} À moins que je ne sois en {O} : Je gagne [Fugace].',
      echoEffect: '',
    };
    const rareFromCommon = renderCardElement(
      {
        reference: 'ALT_ALIZE_B_LY_33_R1',
        name: 'Le Bonhomme de Neige',
        cardType: { reference: 'CHARACTER', name: 'Personnage' },
        cardRarity: { reference: 'RARE' },
        mainCost: 2,
        recallCost: 2,
        forestPower: 2,
        mountainPower: 3,
        oceanPower: 3,
        mainEffect: '{J} À moins que je ne sois en {O} : Je gagne [Fugace].',
        echoEffect: '{D} : [Ravitaillez Épuisé]. (Défaussez-moi de la Réserve pour ça.)',
      },
      { locale: 'fr', commonCard },
    );
    expect(rareFromCommon.element.querySelector('.ac-card-cost--main')?.classList.contains('is-rare-diff')).toBe(false);
    expect(rareFromCommon.element.querySelector('.ac-card-cost--recall')?.classList.contains('is-rare-diff')).toBe(true);
    expect(rareFromCommon.element.querySelector('.ac-card-biome-row--f')?.classList.contains('is-rare-diff')).toBe(true);
    expect(rareFromCommon.element.querySelector('.ac-card-biome-row--m')?.classList.contains('is-rare-diff')).toBe(false);
    expect(rareFromCommon.element.querySelector('.ac-card-effects .gold')).toBeNull();
    expect(rareFromCommon.element.querySelector('.ac-card-echo .glyph.gold')).not.toBeNull();
    expect(rareFromCommon.element.querySelector('.ac-card-echo .b.gold')?.textContent).toBe('Ravitaillez Épuisé');
    expect(rareFromCommon.element.querySelector('.ac-card-echo .i.gold')).toBeNull();
    rareFromCommon.cleanup();

    // 4. Common/Unique cards never receive Rare-diff stat classes even if commonCard is passed
    const commonRender = renderCardElement(commonCard, { locale: 'fr', commonCard });
    expect(commonRender.element.querySelector('.is-rare-diff')).toBeNull();
    commonRender.cleanup();
  });

  it('registers <altered-card> lazily and batches requests once registered', async () => {
    expect(window.AlteredRender).toBeUndefined();
    registerAlteredCardElement();
    expect(customElements.get('altered-card')).toBeDefined();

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

  it('toCardRenderDataFromApi preserves artConfig and handles nullish inputs; pickCanonicalCommon prioritizes same-set booster', () => {
    const prints = [
      { reference: 'ALT_CORE_P_AX_01_C', setReference: 'CORE', factionReference: 'AX', rarityReference: 'C', productReference: 'P' },
      { reference: 'ALT_CORE_B_AX_01_C', setReference: 'CORE', factionReference: 'AX', rarityReference: 'C', productReference: 'B', reprintOf: 'ALT_OLD_B_AX_01_C' },
      { reference: 'ALT_ALIZE_B_AX_01_C', setReference: 'ALIZE', factionReference: 'AX', rarityReference: 'C', productReference: 'B' },
      { reference: 'ALT_ALIZE_B_AX_01_R1', setReference: 'ALIZE', factionReference: 'AX', rarityReference: 'R', productReference: 'B' },
    ];
    expect(pickCanonicalCommon(prints, { setReference: 'ALIZE' })?.reference).toBe('ALT_ALIZE_B_AX_01_C');
    expect(pickCanonicalCommon(prints, { setReference: 'CORE' })?.reference).toBe('ALT_CORE_P_AX_01_C');
    expect(pickCanonicalCommon(null, null)).toBeNull();

    const customArt = { ...DEFAULT_ART_CONFIG, zoom: 140, x: 10, flipX: true };
    const mapped = toCardRenderDataFromApi(
      {
        family: { cardTypeReference: 'CHARACTER', name: { fr_FR: 'Test' }, subTypes: ['ROBOT'] },
        print: {
          reference: 'FAN_S1_B_AX_01_C',
          setReference: 'S1',
          factionReference: 'AX',
          rarityReference: 'C',
          hasCommunityImages: true,
          imageVersion: 2,
          artConfig: { zoom: 120 },
        },
        artist: { nickName: 'Jane' },
      },
      { cardTypes: [{ reference: 'CHARACTER', name: { fr_FR: 'Personnage' } }], cardSubTypes: [{ reference: 'ROBOT', name: { fr_FR: 'Robot' } }] },
      { reference: 'S1', hasLogo: true, logoVersion: 1, logoExtension: 'svg' },
      customArt,
    );
    expect(mapped.artConfig).toEqual(customArt);
    expect(mapped.artists).toEqual([{ name: 'Jane' }]);

    const fallbackArt = toCardRenderDataFromApi(
      {
        print: {
          reference: 'FAN_S1_B_AX_01_C',
          setReference: 'S1',
          factionReference: 'AX',
          rarityReference: 'C',
          artConfig: { zoom: 125 },
        },
      },
      null,
      null,
    );
    expect(fallbackArt.artConfig).toEqual({ zoom: 125 });
    expect(toCardRenderDataFromApi(null, null, null).reference).toBe('');
  });
});

describe('Hardening regressions', () => {
  it('uses UTF-8 byte sizing and overflow fallback in qrVersion()/qrModules()', () => {
    expect(qrVersion('a'.repeat(10))).toBe(1);
    expect(qrVersion('é'.repeat(10))).toBe(2);
    expect(qrModules('X'.repeat(300))).toEqual({ size: 0, path: '' });
    expect(qrModules('😀'.repeat(120))).toEqual({ size: 0, path: '' });

    const first = qrModules('ALT_CORE_B_AX_01_U_1');
    expect(first.size).toBeGreaterThan(0);
    // Touch-on-hit keeps it alive past 500 other entries
    for (let i = 0; i < 499; i++) {
      qrModules(`ALT_CORE_B_AX_01_U_${2000 + i}`);
    }
    expect(qrModules('ALT_CORE_B_AX_01_U_1')).toBe(first);
    // Adding one more evicts the least-recently-used key (2000), not ALT_CORE_B_AX_01_U_1
    qrModules('ALT_CORE_B_AX_01_U_9999');
    expect(qrModules('ALT_CORE_B_AX_01_U_1')).toBe(first);
  });

  it('does not permanently cache null fetch failures in fetchCardBatched()', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 500 } as Response)
      .mockResolvedValueOnce({ ok: false, status: 404 } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ reference: 'ALT_CORE_B_AX_01_C', name: 'Retry OK' }),
      } as Response);
    vi.stubGlobal('fetch', fetchMock);

    try {
      const first = await fetchCardBatched('ALT_CORE_B_AX_01_C', { fetchMode: 'single', apiUrl: 'https://test.local' });
      expect(first).toBeNull();
      const second = await fetchCardBatched('ALT_CORE_B_AX_01_C', { fetchMode: 'single', apiUrl: 'https://test.local' });
      expect(second?.reference).toBe('ALT_CORE_B_AX_01_C');
      expect(fetchMock).toHaveBeenCalledTimes(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('suppresses onArtStatus and onReady callbacks after cleanup()', async () => {
    const onArtStatus = vi.fn();
    const onReady = vi.fn();
    const handle = renderCardElement(
      { reference: 'ALT_CORE_B_AX_04_C', name: 'Test', cardType: { reference: 'CHARACTER', name: 'Character' } },
      { onArtStatus, onReady },
    );
    const art = handle.element.querySelector('.ac-card-art-img') as HTMLImageElement;
    handle.cleanup();
    art.dispatchEvent(new Event('load'));
    await handle.ready;
    expect(onArtStatus).not.toHaveBeenCalled();
    expect(onReady).not.toHaveBeenCalled();
  });

  it('scopes the art-stage 0.27% inset strictly to black-bleed frames so full-bleed cards have no dark top hairline', () => {
    expect(CARD_RENDERER_STYLES).toMatch(/\.ac-card-art-stage\s*\{[^}]*inset:\s*0;/);
    expect(CARD_RENDERER_STYLES).toMatch(/\.ac-card-face\.is-black-bleed\s+\.ac-card-art-stage\s*\{[^}]*inset:\s*0\.27%;/);
  });

  it('applies subtle translucent text-shadow on cost and biome numbers matching official printed cards', () => {
    const costRule = CARD_RENDERER_STYLES.match(/\.ac-card-cost\s*\{[^}]*\}/)?.[0] ?? '';
    const biomeRule = CARD_RENDERER_STYLES.match(/\.ac-card-biome-row\s*\{[^}]*\}/)?.[0] ?? '';
    expect(costRule).toMatch(/text-shadow:\s*[^;]*rgba\(0,\s*0,\s*0,/);
    expect(biomeRule).toMatch(/text-shadow:\s*[^;]*rgba\(0,\s*0,\s*0,/);
    expect(costRule).not.toContain('#000000');
    expect(biomeRule).not.toContain('#000000');
    expect(costRule).not.toContain('0.672cqw');
    expect(biomeRule).not.toContain('1.344cqw');
  });

  it('ships clean vector gradient biome SVGs without legacy #FFFFFF47 zero fills', () => {
    const biomesDir = resolve(ASSETS_ROOT, 'biomes');
    for (const biome of ['FOREST', 'MOUNTAIN', 'OCEAN']) {
      for (const variant of ['ZERO', 'SMALL', 'MID', 'BIG']) {
        const svgPath = resolve(biomesDir, `ALT_COMPONENT_${biome}_${variant}.svg`);
        expect(existsSync(svgPath), svgPath).toBe(true);
        const content = readFileSync(svgPath, 'utf8');
        expect(content).toContain('<linearGradient');
        if (variant === 'ZERO') {
          expect(content).not.toContain('#FFFFFF47');
        }
      }
    }
  });

  it('applies .is-double-digit scaling to multi-digit cost and biome values', () => {
    const handle = renderCardElement({
      reference: 'ALT_CORE_B_BR_24_C',
      name: 'Double Digit Test',
      cardType: { reference: 'CHARACTER', name: 'Character' },
      mainCost: 10,
      recallCost: 12,
      forestPower: 12,
      mountainPower: 3,
      oceanPower: 10,
    });
    const mainCost = handle.element.querySelector('.ac-card-cost--main');
    const recallCost = handle.element.querySelector('.ac-card-cost--recall');
    const forest = handle.element.querySelector('.ac-card-biome-row--f');
    const mountain = handle.element.querySelector('.ac-card-biome-row--m');
    const ocean = handle.element.querySelector('.ac-card-biome-row--o');

    expect(mainCost?.classList.contains('is-double-digit')).toBe(true);
    expect(recallCost?.classList.contains('is-double-digit')).toBe(true);
    expect(forest?.classList.contains('is-double-digit')).toBe(true);
    expect(mountain?.classList.contains('is-double-digit')).toBe(false);
    expect(ocean?.classList.contains('is-double-digit')).toBe(true);
    handle.cleanup();
  });

  it('centers hero reserve and landmark slot groups on the official pill centers with HapticPro em-box compensation', () => {
    const groupRule = CARD_RENDERER_STYLES.match(/\.ac-card-hero-slot-group\s*\{[^}]*\}/)?.[0] ?? '';
    const reserveRule = CARD_RENDERER_STYLES.match(/\.ac-card-hero-slot-group--reserve\s*\{[^}]*\}/)?.[0] ?? '';
    const landmarksRule = CARD_RENDERER_STYLES.match(/\.ac-card-hero-slot-group--landmarks\s*\{[^}]*\}/)?.[0] ?? '';
    const labelRule = CARD_RENDERER_STYLES.match(/\.ac-card-hero-slot-label\s*\{[^}]*\}/)?.[0] ?? '';

    expect(groupRule).toContain('translate(-50%, -50%)');
    expect(reserveRule).toContain('left: 31.15%;');
    expect(landmarksRule).toContain('left: 67.45%;');
    expect(labelRule).toContain('translateY(0.10em)');
  });
});

describe('Review regressions (security, fonts, rare-diff, frames, cdn, layout-fit, web-component)', () => {
  it('sanitizes unsafe schemes and CSS breakout characters in buildFontFaceCss()', () => {
    const cssInjected = buildFontFaceCss("https://x.test');body{display:none}/*");
    expect(cssInjected).not.toContain("');body");
    expect(cssInjected).toContain("\\'");
    expect(cssInjected).toContain('\\)');

    const cssJavascript = buildFontFaceCss('javascript:alert(1)');
    expect(cssJavascript).toContain("'/assets/card-renderer/fonts/");

    const cssEmpty = buildFontFaceCss('   ');
    expect(cssEmpty).toContain("'/assets/card-renderer/fonts/");
    expect(cssEmpty).not.toContain('NotoSansSymbols-circled');
  });

  it('evicts fontCssCache on partial font fetch failures and succeeds on retry', async () => {
    let call = 0;
    const fetchMock = vi.fn(async (url: string) => {
      call++;
      if (call === 4) {
        return { ok: false, status: 503 } as Response;
      }
      return {
        ok: true,
        arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
        url,
      } as unknown as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    const partial = await buildEmbeddedFontCss('/test-assets');
    expect(partial).toContain('data:font/');
    expect(partial).toContain('/test-assets/fonts/alteredicons.woff2');
    expect(partial).not.toContain('NotoSansSymbols-circled');

    const retried = await buildEmbeddedFontCss('/test-assets');
    expect(fetchMock).toHaveBeenCalledTimes(8);
    expect(retried).not.toContain('/test-assets/fonts/alteredicons.woff2');
    expect(retried.match(/data:font\//g)?.length).toBe(4);
  });

  it('preserves nested parentheses inside reminders during highlightRareEffectDiff()', () => {
    const common = '{J} Piochez une carte.';
    const rare = '{J} Piochez deux cartes. (Épuisez-le ({T}) et payez {2} de plus.)';
    const diffed = highlightRareEffectDiff(common, rare);
    expect(diffed).toBe('{J} Piochez #deux cartes.# (Épuisez-le ({T}) et payez {2} de plus.)');
    expect(diffed).not.toContain('#et payez');
  });

  it('highlights changed effects like the printed card in highlightRareEffectDiff()', () => {
    // ALT_BISE_B_BR_58_R1, gold zones read on the printed card.
    expect(
      highlightRareEffectDiff(
        '[Repérage] {3}.\n{J} Renvoyez un Personnage ciblé dans la main de son propriétaire.\n{R} Je gagne 2 boosts.',
        '[Repérage] {4}.\n{J} Envoyez un Personnage ciblé en Réserve.\n{R} Je gagne 3 boosts.',
      ),
    ).toBe('#[Repérage] {4}.#\n{J} Envoyez un Personnage ciblé #en Réserve.#\n{R} Je gagne #3 boosts.#');
  });

  it('uses the official gold zones where comparing with the Common guesses wrong', () => {
    // ALT_DUSTER_B_BR_101_R1, ALT_EOLE_B_YZ_112_R1 (printed cards); reminders and spaces do not matter.
    const sinon = "{J} S'il y a au moins six cartes dans votre défausse, je gagne 1 boost. Sinon, défaussez la première carte de votre deck.";
    expect(
      highlightRareEffectDiff(
        '{R} Vous pouvez payer {1} pour piocher une carte.',
        'Lorsque vous passez en premier — Vous pouvez payer {1} pour piocher une carte.',
      ),
    ).toBe('#Lorsque vous passez en premier —# Vous pouvez payer {1} pour piocher une carte.');
    const marked = `#${sinon.replace('boost.', 'boost.#')}`;
    expect(highlightRareEffectDiff('{H} Défaussez la première carte de votre deck.', sinon)).toBe(marked);
    expect(
      highlightRareEffectDiff('{H} Défaussez la première carte de votre deck.', `${sinon.replaceAll(' ', '\u00a0')} (Un rappel.)`),
    ).toBe(`${marked.replaceAll(' ', '\u00a0')} (Un rappel.)`);
  });

  it('keeps Rare-only added lines gold even when OFFICIAL_GOLD has an empty entry (The Snow Queen EN/FR & global collisions)', () => {
    // ALT_ALIZE_B_YZ_38_R1 (The Snow Queen) EN: line 3 is newly added on Rare despite empty OFFICIAL_GOLD key 1ms9mfb:
    const snowQueenCommonEn = 'I am [Eternal].\nExhausted Characters in Reserve remain exhausted during Morning.';
    const snowQueenRareEn =
      'I am [Eternal].\n' +
      'I am [Tough X], where X is the number of exhausted cards in Reserve.\n' +
      '{J} You may exhaust target card in Reserve.\n' +
      'Exhausted Characters in Reserve remain exhausted during Morning.';
    expect(highlightRareEffectDiff(snowQueenCommonEn, snowQueenRareEn)).toBe(
      'I am [Eternal].\n' +
        '#I am [Tough X], where X is the number of exhausted cards in Reserve.#\n' +
        '#{J} You may exhaust target card in Reserve.#\n' +
        'Exhausted Characters in Reserve remain exhausted during Morning.',
    );

    // ALT_ALIZE_B_YZ_38_R1 (La Reine des Neiges) FR: line 3 stays gold despite empty OFFICIAL_GOLD key 1v9trgx:
    const snowQueenCommonFr = 'Je suis [Éternel].\nLes Personnages épuisés en Réserve restent épuisés le Matin.';
    const snowQueenRareFr =
      'Je suis [Éternel].\n' +
      'Je suis [Coriace X], X étant le nombre de cartes épuisées en Réserve.\n' +
      '{J} Vous pouvez épuiser une carte ciblée en Réserve.\n' +
      'Les Personnages épuisés en Réserve restent épuisés le Matin.';
    expect(highlightRareEffectDiff(snowQueenCommonFr, snowQueenRareFr)).toBe(
      'Je suis [Éternel].\n' +
        '#Je suis [Coriace X], X étant le nombre de cartes épuisées en Réserve.#\n' +
        '#{J} Vous pouvez épuiser une carte ciblée en Réserve.#\n' +
        'Les Personnages épuisés en Réserve restent épuisés le Matin.',
    );

    // Global-key collision (4k6k43:): newly added on ALT_CYCLONE_B_AX_77_R1 stays gold; unchanged on AX_79 stays plain.
    expect(
      highlightRareEffectDiff(
        '{J} You may send to Reserve target Character with Hand Cost {2} or less.',
        '{J} You may send to Reserve target Character with Hand Cost {2} or less.\n{1}, {T} : Sacrifice me.',
      ),
    ).toBe(
      '{J} You may send to Reserve target Character with Hand Cost {2} or less.\n#{1}, {T} : Sacrifice me.#',
    );
    expect(
      highlightRareEffectDiff(
        "{J} Draw a card.\nWhen I'm sacrificed — Draw a card.\n{1}, {T} : Sacrifice me.",
        "{J} Draw a card.\nWhen I'm sacrificed — Draw a card.\n{1}, {T} : Sacrifice me.",
      ),
    ).toBe("{J} Draw a card.\nWhen I'm sacrificed — Draw a card.\n{1}, {T} : Sacrifice me.");
  });

  it.each([
    ["Return target Character to its owner's hand.", 'Send target Character to Reserve.', 'Send target Character #to Reserve.#'],
    [
      'Devuelve a la mano de su propietario un personaje objetivo.',
      'Envía a la reserva un personaje objetivo.',
      'Envía #a la reserva# un personaje objetivo.',
    ],
    [
      'Schicke einen Charakter deiner Wahl in die Hand seines Besitzers zurück.',
      'Schicke einen Charakter deiner Wahl in die Reserve.',
      'Schicke einen Charakter deiner Wahl #in die Reserve.#',
    ],
    [
      'Fai tornare un personaggio bersaglio in mano al suo proprietario.',
      'Manda un personaggio bersaglio nella Riserva.',
      'Manda un personaggio bersaglio #nella Riserva.#',
    ],
    ['Send target Character to Reserve.', 'Discard target Character.', '#Discard# target Character.'],
    ['Coût de Base {2} ou moins.', 'Coût de Base {3} ou moins.', 'Coût de Base #{3} ou moins.#'],
    ['Je coûte {1} de moins.', 'Je coûte {2} de moins.', 'Je coûte #{2} de moins.#'],
    ['Base Cost {2} or less.', 'Base Cost {3} or less.', 'Base Cost #{3} or less.#'],
    ['Un Personnage ciblé gagne 1 boost.', 'Deux Personnages ciblés gagnent 1 boost.', '#Deux Personnages# ciblés gagnent 1 boost.'],
  ])('follows the printed gold zones: %s -> %s', (common, rare, expected) => {
    expect(highlightRareEffectDiff(common, rare)).toBe(expected);
  });

  it('replaces the gold zones of the lines marked by hand', () => {
    const slot = '#{J} Piochez deux# cartes. (Un rappel.)\n{R} Je gagne #3 boosts.#';
    // Spaces and reminders do not matter; the other line keeps its automatic zones.
    expect(applyManualGold(slot, '{J} Piochez #deux\u00a0cartes#.')).toBe(
      '{J} Piochez #deux cartes#. (Un rappel.)\n{R} Je gagne #3 boosts.#',
    );
    // A line without marks has no gold, one whose text changed since is ignored.
    expect(applyManualGold(slot, '{R} Je gagne 3 boosts.')).toBe('#{J} Piochez deux# cartes. (Un rappel.)\n{R} Je gagne 3 boosts.');
    expect(applyManualGold(slot, '{R} Je gagne #4 boosts.#')).toBe(slot);
    expect(applyManualGold(slot, null)).toBe(slot);
    // An inline reminder is never gold; a zone may span two lines.
    expect(applyManualGold('Je suis [Ancré] (Je reste en jeu.) et prêt.', 'Je suis #[Ancré] et prêt.#')).toBe(
      'Je suis #[Ancré]# (Je reste en jeu.) #et prêt.#',
    );
    expect(applyManualGold('a b\nc d', 'a #b\nc# d')).toBe('a #b#\n#c# d');
  });

  it('splits a marked line into tokens and back', () => {
    const marked = "{J} L'#ennemi perd# [Ancré] ({T}) #3# boosts. (Un rappel.)";
    const tokens = goldTokens(marked);
    expect(tokens.map((t) => t.text).join('')).toBe(marked.replaceAll('#', ''));
    expect(tokens.filter((t) => t.gold).map((t) => t.text)).toEqual(['ennemi', 'perd', '3']);
    expect(tokens.filter((t) => !t.markable && t.text.trim()).map((t) => t.text).join('')).toBe('(Unrappel.)');
    expect(markGoldTokens(tokens)).toBe("{J} L'#ennemi perd# [Ancré] ({T}) #3# boosts. (Un rappel.)");
    // A zone that ends inside a word splits it.
    expect(markGoldTokens(goldTokens('#anti#jeu'))).toBe('#anti#jeu');
  });

  it('renders the hand-set gold zones on a Rare only', () => {
    const goldText = goldTextOf([{ gold: { fr_FR: 'Piochez #deux# cartes.' } }, { gold: null }, {}]);
    expect(goldText).toEqual({ fr_FR: 'Piochez #deux# cartes.' });
    expect(goldTextOf([{ gold: null }])).toBeNull();
    const goldOf = (rarity: string): string[] => {
      const { element, cleanup } = renderCardElement(
        {
          reference: 'ALT_CORE_B_AX_01_R1',
          cardType: { reference: 'SPELL' },
          cardRarity: { reference: rarity },
          mainEffect: { fr_FR: 'Piochez deux cartes.' },
          goldText,
        },
        { locale: 'fr', commonCard: { reference: 'ALT_CORE_B_AX_01_C', mainEffect: { fr_FR: 'Piochez une carte.' } } },
      );
      const out = [...element.querySelectorAll('.ac-card-effects .gold')].map((e) => e.textContent ?? '');
      cleanup();
      return out;
    };
    expect(goldOf('RARE')).toEqual(['deux']);
    expect(goldOf('COMMON')).toEqual([]);
  });

  it('normalizes null biome power to 0 for Character rare stat diffs', () => {
    const diffs = resolveRareStatDiffs(
      {
        reference: 'ALT_CORE_B_AX_01_R1',
        cardType: { reference: 'CHARACTER' },
        rarity: { reference: 'RARE' },
        forestPower: 0,
        mountainPower: 3,
        oceanPower: 2,
      },
      {
        reference: 'ALT_CORE_B_AX_01_C',
        cardType: { reference: 'CHARACTER' },
        rarity: { reference: 'COMMON' },
        mountainPower: 3,
        oceanPower: 1,
      },
    );
    expect(diffs.forest).toBe(false);
    expect(diffs.mountain).toBe(false);
    expect(diffs.ocean).toBe(true);
  });

  it('routes AX/OR exalted permanents with echo effects to rare frames and guards prototype keys', () => {
    const exaltedPermEcho = selectFrameType({
      reference: 'ALT_FUGUE_B_AX_99_E',
      faction: { code: 'AX' },
      cardType: { reference: 'LANDMARK_PERMANENT' },
      rarity: { reference: 'EXALTED' },
      mainEffect: { en: '{J} Gain 1 boost.' },
      echoEffect: { en: '{D} Draw 1.' },
    });
    expect(exaltedPermEcho).toBe('perm_r_1');

    const protoSafe = selectFrameType({
      reference: 'ALT_CORE_B_AX_01_C',
      cardType: { reference: 'CHARACTER' },
      forge: { frameType: 'constructor' as never },
    });
    expect(protoSafe).toBe('char_c_3');

    expect(frameAssetPath('NE', 'tok_recall_2')).toBe('frames/OFFICIAL/NE/ALT_NEUTRE_FRAME_TOKEN_T3.png');
    expect(
      typeLineOf({
        reference: 'ALT_CORE_B_AX_01_C',
        cardSubTypes: [{ reference: 'ROBOT', name: { en: 'Robot' } }],
      }),
    ).toBe('Robot');

    // Every declared frame layout key resolves to a real PNG asset for at least one valid faction.
    for (const frameType of Object.keys(FRAME_LAYOUTS) as (keyof typeof FRAME_LAYOUTS)[]) {
      const faction = frameType.startsWith('tok_ne') || frameType === 'tok_mana' ? 'NE' : 'AX';
      const rel = frameAssetPath(faction, frameType);
      expect(existsSync(resolve(ASSETS_ROOT, rel)), `Missing ${rel} for ${frameType}`).toBe(true);
    }
  });

  it('sanitizes official illustration segments, prioritizes CORE before COREKS frameless art, and validates logoExtension', () => {
    const uniqueCoreks = cardIllustrationSources(
      { reference: 'ALT_COREKS_B_AX_04_U_42', set: { reference: 'COREKS' } },
      'T2',
      { cdnUrl: 'https://cdn.test' },
    );
    expect(uniqueCoreks[0]).toBe('https://cdn.test/illustrations/CORE/ALT_CORE_B_AX_04_U_FRAMELESS_T2.webp');
    expect(uniqueCoreks.indexOf('https://cdn.test/illustrations/CORE/ALT_CORE_B_AX_04_U_FRAMELESS_T2.webp')).toBeLessThan(
      uniqueCoreks.indexOf('https://cdn.test/illustrations/COREKS/ALT_COREKS_B_AX_04_U_FRAMELESS_T2.webp'),
    );
    expect(uniqueCoreks).toContain('https://cdn.test/illustrations/CORE/ALT_CORE_B_AX_04_U_FRAMELESS_T1.webp');
    expect(uniqueCoreks.indexOf('https://cdn.test/illustrations/CORE/ALT_CORE_B_AX_04_U_FRAMELESS_T1.webp')).toBeLessThan(
      uniqueCoreks.indexOf('https://cdn.test/illustrations/COREKS/ALT_COREKS_B_AX_04_U_FRAMELESS_T1.webp'),
    );

    const commonCoreks = cardIllustrationSources(
      { reference: 'ALT_COREKS_B_AX_04_C', set: { reference: 'COREKS' } },
      'T3',
      { cdnUrl: 'https://cdn.test' },
    );
    expect(commonCoreks[0]).toBe('https://cdn.test/illustrations/CORE/ALT_CORE_B_AX_04_C_FRAMELESS_T3.webp');
    expect(commonCoreks.indexOf('https://cdn.test/illustrations/CORE/ALT_CORE_B_AX_04_C_FRAMELESS_T1.webp')).toBeLessThan(
      commonCoreks.indexOf('https://cdn.test/illustrations/COREKS/ALT_COREKS_B_AX_04_C_FRAMELESS_T1.webp'),
    );

    const traversed = cardIllustrationSources(
      { reference: 'ALT_CORE_B_AX_04_C', set: { reference: '../evil' } },
      'T1',
      { cdnUrl: 'https://cdn.test' },
    );
    expect(traversed.some((u) => u.includes('..'))).toBe(false);

    // Pre-Exalted official sets (CORE..CYCLONE) map _E CDN lookups to _C so phantom Exalted refs skip 404/CORS probes
    const phantomAlizeExalted = cardIllustrationSources(
      { reference: 'ALT_ALIZE_B_LY_39_E', set: { reference: 'ALIZE' } },
      'T3',
      { cdnUrl: 'https://cdn.test' },
    );
    expect(phantomAlizeExalted).toEqual([
      'https://cdn.test/illustrations/ALIZE/ALT_ALIZE_B_LY_39_C_FRAMELESS_T3.webp',
      'https://cdn.test/illustrations/ALIZE/ALT_ALIZE_B_LY_39_C_FRAMELESS_T1.webp',
      'https://cdn.test/cards/assets/ALIZE/ALT_ALIZE_B_LY_39_C.webp',
    ]);
    expect(phantomAlizeExalted.some((u) => u.includes('_39_E'))).toBe(false);

    // Pre-Exalted COREKS _E still resolves CORE _C first, while community uploads preserve the exact _E ref first
    const coreksExaltedWithCommunity = cardIllustrationSources(
      { reference: 'ALT_COREKS_B_AX_04_E', set: { reference: 'COREKS' }, hasCommunityImages: true, imageVersion: 2 },
      'T1',
      { cdnUrl: 'https://cdn.test' },
    );
    expect(coreksExaltedWithCommunity).toEqual([
      'https://cdn.test/community/cards/assets/COREKS/ALT_COREKS_B_AX_04_E.webp?v=2',
      'https://cdn.test/illustrations/CORE/ALT_CORE_B_AX_04_C_FRAMELESS_T1.webp',
      'https://cdn.test/illustrations/COREKS/ALT_COREKS_B_AX_04_C_FRAMELESS_T1.webp',
      'https://cdn.test/cards/assets/COREKS/ALT_COREKS_B_AX_04_C.webp',
    ]);

    // Genuine Exalted sets (DUSTER, EOLE, FUGUE) keep exact _E frameless art URLs untouched
    for (const [ref, setRef] of [
      ['ALT_DUSTER_B_LY_98_E', 'DUSTER'],
      ['ALT_EOLE_B_BR_122_E', 'EOLE'],
      ['ALT_FUGUE_B_YZ_147_E', 'FUGUE'],
    ] as const) {
      const sources = cardIllustrationSources({ reference: ref, set: { reference: setRef } }, 'T1', {
        cdnUrl: 'https://cdn.test',
      });
      expect(sources).toEqual([
        `https://cdn.test/illustrations/${setRef}/${ref}_FRAMELESS_T1.webp`,
        `https://cdn.test/cards/assets/${setRef}/${ref}.webp`,
      ]);
    }

    const safeLogo = communitySetLogoUrl(
      { reference: 'MYSET', hasLogo: true, logoExtension: 'svg?x=1' },
      { communityCdnUrl: 'https://cdn.test' },
    );
    expect(safeLogo).toBe('https://cdn.test/community/assets/logos/MYSET.svg');
  });

  it('clears .is-custom when a community set logo falls back to the official SVG and honors displayCosts precedence', () => {
    const handle = renderCardElement({
      reference: 'ALT_CORE_B_AX_04_R1',
      name: 'Cost Precedence',
      cardType: { reference: 'CHARACTER', name: 'Character' },
      rarity: { reference: 'RARE' },
      mainCost: 3,
      displayCosts: { main: '#4#' },
      set: { reference: 'CORE', hasLogo: true, logoExtension: 'png' },
    });

    const mainCost = handle.element.querySelector('.ac-card-cost--main');
    expect(mainCost?.textContent).toBe('4');
    expect(mainCost?.classList.contains('is-rare-diff')).toBe(true);

    const logo = handle.element.querySelector('.ac-card-set-logo') as HTMLImageElement;
    expect(logo.classList.contains('is-custom')).toBe(false);
    logo.dispatchEvent(new Event('error'));
    logo.dispatchEvent(new Event('load'));
    expect(logo.classList.contains('is-custom')).toBe(false);
    expect(logo.src).toContain('/logos/CORE.svg');
    handle.cleanup();
  });

  it('shrinks main font, hides overflowing flavor, and shrinks echo font in relayoutCardFace()', () => {
    const face = document.createElement('span');
    const effectsEl = document.createElement('span');
    const line = document.createElement('span');
    line.className = 'ac-card-line';
    effectsEl.appendChild(line);
    const flavorEl = document.createElement('span');
    flavorEl.className = 'ac-card-flavor';
    effectsEl.appendChild(flavorEl);
    const echoEl = document.createElement('span');

    relayoutCardFace({
      face,
      effectsEl,
      flavorEl,
      baseEffectPx: 30,
      mainLineCount: 1,
      isFlexEffects: true,
      echoEl,
      baseEchoPx: 24,
      measure: {
        faceWidth: () => 372,
        boxHeight: () => 100,
        scrollHeight: (el) => {
          const px = parseFloat(el.style.fontSize) * 7.44;
          if (el === echoEl) return px > 18 ? 140 : 80;
          return (px > 20 ? 150 : 80) + (flavorEl.classList.contains('is-hidden') ? 0 : 40);
        },
        offsetSpan: () => 120,
      },
    });

    expect(parseFloat(effectsEl.style.fontSize)).toBeLessThan((30 / 744) * 100);
    expect(flavorEl.classList.contains('is-hidden')).toBe(true);
    expect(parseFloat(echoEl.style.fontSize)).toBeLessThan((24 / 744) * 100);
  });

  it('handles AlteredCardElement qrcode race cancellation, clearCardFetchCache timers, and attribute no-ops', async () => {
    registerAlteredCardElement();
    const fetchMock = vi.fn(async () => ({ ok: false, status: 404 }) as Response);
    vi.stubGlobal('fetch', fetchMock);

    // clearCardFetchCache() cancels pending batch timers and resolves queued callers with null
    const pending = fetchCardBatched('ALT_CORE_B_AX_99_C', { apiUrl: 'https://test.local', locale: 'en' });
    clearCardFetchCache();
    expect(await pending).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    // qrcode mode suppresses stale ready events after switching card/mode
    const el = document.createElement('altered-card') as AlteredCardElement;
    el.setAttribute('mode', 'qrcode');
    el.card = { reference: 'ALT_CORE_B_AX_01_C', name: 'Old', cardType: { reference: 'CHARACTER' } };
    const renderedEvents: string[] = [];
    el.addEventListener('card-rendered', (e) => renderedEvents.push((e as CustomEvent).detail.reference));
    document.body.appendChild(el);
    await Promise.resolve();
    const staleImg = el.shadowRoot?.querySelector('img') as HTMLImageElement;
    el.card = { reference: 'ALT_CORE_B_AX_02_C', name: 'New', cardType: { reference: 'CHARACTER' } };
    await Promise.resolve();
    staleImg.dispatchEvent(new Event('load'));
    expect(renderedEvents).toEqual([]);
    const freshImg = el.shadowRoot?.querySelector('img') as HTMLImageElement;
    freshImg.dispatchEvent(new Event('load'));
    expect(renderedEvents).toEqual(['ALT_CORE_B_AX_02_C']);
    el.remove();
  });

  it('supports card-text delegation options in effectLines() and linesHtml()', () => {
    const parsed = effectLines('{I} Alpha — Beta', { normalizeEmDash: true });
    expect(parsed[0]?.[0]).toMatchObject({ kind: 'icon', title: 'Support ability' });
    expect(parsed[0]?.[1]).toMatchObject({ kind: 'text', text: ' Alpha - Beta' });
    expect(linesHtml(parsed, { lineTag: 'p' })).toMatch(/^<p>.*<\/p>$/);
  });

  it('exports pickCanonicalCommon accepting both C and COMMON rarity references', () => {
    expect(
      pickCanonicalCommon(
        [{ reference: 'ALT_TEST_B_AX_01_C', setReference: 'TEST', factionReference: 'AX', rarityReference: 'COMMON', productReference: 'B' }],
        { setReference: 'TEST' },
      )?.reference,
    ).toBe('ALT_TEST_B_AX_01_C');
  });
});
