import { cardBackUrl, cardImageUrl, heroArtSources, heroPortraitUrl, setBackgroundUrl, setImageUrl } from './card-art';

describe('heroArtSources & heroPortraitUrl', () => {
  it('tries the frameless art, the art with the logo, the card, then the card back', () => {
    expect(heroArtSources('ALT_FUGUE_B_AX_130_C', 'fr')).toEqual([
      'https://cdn.alteredcore.org/illustrations/FUGUE/ALT_FUGUE_B_AX_130_C_FRAMELESS_T1.webp',
      'https://cdn.alteredcore.org/cards/assets/FUGUE/ALT_FUGUE_B_AX_130_C.webp',
      'https://cdn.alteredcore.org/cards/fr/FUGUE/ALT_FUGUE_B_AX_130_C.webp',
      cardBackUrl(),
    ]);
  });

  it('canonicalizes 7-segment serialized/promo/BISE/TOP/CB/OP Hero Portrait References', () => {
    expect(heroPortraitUrl('ALT_BISE_P_AX_01_C')).toBe('https://cdn.alteredcore.org/cards/hero/ALT_CORE_B_AX_01_C_1.webp');
    expect(heroPortraitUrl('ALT_EOLETOP_A_OR_10_C')).toBe('https://cdn.alteredcore.org/cards/hero/ALT_EOLE_B_OR_10_C_1.webp');
    expect(heroPortraitUrl('ALT_DUSTERCB_P_AX_01_C_042')).toBe('https://cdn.alteredcore.org/cards/hero/ALT_DUSTER_B_AX_01_C_1.webp');
    expect(heroPortraitUrl('ALT_DUSTEROP_P_AX_01_C')).toBe('https://cdn.alteredcore.org/cards/hero/ALT_DUSTER_B_AX_01_C_1.webp');
  });

  it('encodes URL path segments and rejects empty or dot traversal segments', () => {
    expect(setImageUrl('')).toBe('');
    expect(setImageUrl('.')).toBe('');
    expect(setImageUrl('..')).toBe('');
    expect(setBackgroundUrl('a/b')).toBe('assets/set-bg/a%2Fb.webp');
    expect(cardImageUrl('..')).toBe(cardBackUrl());
    expect(cardImageUrl('ALT_CORE_B_AX_01_C?x=1#y', 'fr')).toBe(
      'https://cdn.alteredcore.org/cards/fr/CORE/ALT_CORE_B_AX_01_C%3Fx%3D1%23y.webp',
    );
    expect(heroPortraitUrl('..')).toBe('');
  });
});
