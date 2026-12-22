import { cardImageSources, cardImageUrl, heroArtSources, heroPortraitUrl, isUniqueReference, uniqueArtSources, uniqueCardId } from './card-art-urls';

describe('heroPortraitUrl (NUM-002)', () => {
  it('uppercases input, strips TOP/CB/OP before mapping BISE to CORE, and maps A/P to B', () => {
    expect(heroPortraitUrl('alt_biseop_p_ax_01_c')).toBe('https://cdn.alteredcore.org/cards/hero/ALT_CORE_B_AX_01_C_1.webp');
    expect(heroPortraitUrl('ALT_BISECB_P_AX_01_C_001')).toBe('https://cdn.alteredcore.org/cards/hero/ALT_CORE_B_AX_01_C_1.webp');
    expect(heroPortraitUrl('ALT_BISETOP_A_BR_02_C')).toBe('https://cdn.alteredcore.org/cards/hero/ALT_CORE_B_BR_02_C_1.webp');
    expect(heroPortraitUrl('ALT_BISE_P_AX_01_C')).toBe('https://cdn.alteredcore.org/cards/hero/ALT_CORE_B_AX_01_C_1.webp');
    expect(heroPortraitUrl('ALT_EOLETOP_A_OR_10_C')).toBe('https://cdn.alteredcore.org/cards/hero/ALT_EOLE_B_OR_10_C_1.webp');
    expect(heroPortraitUrl('ALT_DUSTEROP_P_AX_01_C')).toBe('https://cdn.alteredcore.org/cards/hero/ALT_DUSTER_B_AX_01_C_1.webp');
    expect(heroPortraitUrl('ALT_DUSTERCB_P_AX_01_C')).toBe('https://cdn.alteredcore.org/cards/hero/ALT_DUSTER_B_AX_01_C_1.webp');
  });

  it('maps 7-segment serialized DUSTERCB prints onto the DUSTER _A_ alt-art crop matching CardRef::heroPortraitRef()', () => {
    expect(heroPortraitUrl('ALT_DUSTERCB_P_AX_01_C_042')).toBe('https://cdn.alteredcore.org/cards/hero/ALT_DUSTER_A_AX_01_C_1.webp');
    expect(heroPortraitUrl('  alt_dustercb_p_or_03_c_007  ')).toBe('https://cdn.alteredcore.org/cards/hero/ALT_DUSTER_A_OR_03_C_1.webp');
  });

  it('rejects empty, traversal, and malformed non-CardRef strings', () => {
    expect(heroPortraitUrl('')).toBe('');
    expect(heroPortraitUrl('   ')).toBe('');
    expect(heroPortraitUrl('.')).toBe('');
    expect(heroPortraitUrl('..')).toBe('');
    expect(heroPortraitUrl('foo')).toBe('');
    expect(heroPortraitUrl('BAD_CORE_B_AX_01_C')).toBe('');
    expect(heroPortraitUrl('ALT_CORE_B_AX_01')).toBe('');
    expect(heroPortraitUrl('ALT_____')).toBe('');
  });

  it('routes FAN_ and community heroes to community/ preserving _A_/_P_ without official Equinox fallbacks on FAN_', () => {
    expect(heroPortraitUrl('FAN_RUA1_A_LY_102_C')).toBe('https://cdn.alteredcore.org/community/cards/hero/FAN_RUA1_A_LY_102_C_1.webp');
    expect(heroPortraitUrl('FAN_S1_P_AX_01_C', { imageVersion: 2 })).toBe(
      'https://cdn.alteredcore.org/community/cards/hero/FAN_S1_P_AX_01_C_1.webp?v=2',
    );
    expect(heroPortraitUrl('ALT_CORE_A_AX_01_C', { hasCommunityImages: true, imageVersion: 3 })).toBe(
      'https://cdn.alteredcore.org/community/cards/hero/ALT_CORE_A_AX_01_C_1.webp?v=3',
    );
    expect(heroPortraitUrl('ALT_DUSTERCB_A_AX_01_C_42', { hasCommunityImages: true, imageVersion: 1 })).toBe(
      'https://cdn.alteredcore.org/community/cards/hero/ALT_DUSTERCB_A_AX_01_C_42_1.webp?v=1',
    );
    expect(heroArtSources('FAN_RUA1_A_LY_102_C', 'fr', { imageVersion: 2 })).toEqual([
      'https://cdn.alteredcore.org/community/cards/assets/RUA1/FAN_RUA1_A_LY_102_C.webp?v=2',
      'https://cdn.alteredcore.org/community/cards/fr/RUA1/FAN_RUA1_A_LY_102_C.webp?v=2',
      expect.stringContaining('cardback.webp'),
    ]);
    expect(heroArtSources('ALT_CORE_A_AX_01_C', 'fr', { hasCommunityImages: true, imageVersion: 4 })[0]).toBe(
      'https://cdn.alteredcore.org/community/cards/assets/CORE/ALT_CORE_A_AX_01_C.webp?v=4',
    );
    expect(isUniqueReference('FAN_RUA1_B_LY_102_U_7')).toBe(true);
    expect(uniqueCardId('FAN_RUA1_B_LY_102_U_7')).toBe('FAN_RUA1_B_LY_102');
    expect(uniqueArtSources('FAN_RUA1_B_LY_102_U_7', 'T1', { imageVersion: 5 })).toEqual([
      'https://cdn.alteredcore.org/community/cards/assets/RUA1/FAN_RUA1_B_LY_102_U.webp?v=5',
      expect.stringContaining('cardback.webp'),
    ]);
    expect(uniqueArtSources('ALT_EOLE_B_OR_109_U_374', 'T2', { hasCommunityImages: true, imageVersion: 4 })).toEqual([
      'https://cdn.alteredcore.org/community/cards/assets/EOLE/ALT_EOLE_B_OR_109_U.webp?v=4',
      'https://cdn.alteredcore.org/illustrations/EOLE/ALT_EOLE_B_OR_109_U_FRAMELESS_T2.webp',
      'https://cdn.alteredcore.org/cards/assets/EOLE/ALT_EOLE_B_OR_109_U.webp',
      expect.stringContaining('cardback.webp'),
    ]);
  });

  it('prefers community CDN with stable filename and ?v={N} when hasCommunityImages is true or for FAN_ cards', () => {
    expect(cardImageUrl('ALT_ALIZE_B_LY_39_C', 'fr', { hasCommunityImages: true, imageVersion: 3 })).toBe(
      'https://cdn.alteredcore.org/community/cards/fr/ALIZE/ALT_ALIZE_B_LY_39_C.webp?v=3',
    );
    expect(cardImageSources('ALT_ALIZE_B_LY_39_C', 'fr', { hasCommunityImages: true, imageVersion: 3 })).toEqual([
      'https://cdn.alteredcore.org/community/cards/fr/ALIZE/ALT_ALIZE_B_LY_39_C.webp?v=3',
      'https://cdn.alteredcore.org/cards/fr/ALIZE/ALT_ALIZE_B_LY_39_C.webp',
      expect.stringContaining('cardback.webp'),
    ]);
    expect(cardImageUrl('FAN_RUA1_B_LY_01_C', 'en', { imageVersion: 2 })).toBe(
      'https://cdn.alteredcore.org/community/cards/en/RUA1/FAN_RUA1_B_LY_01_C.webp?v=2',
    );
  });
});
