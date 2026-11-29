import { cardBackUrl, heroArtSources, heroPortraitUrl } from './card-art';

describe('heroArtSources & heroPortraitUrl', () => {
  it('tries the frameless art, the art with the logo, the card, then the card back', () => {
    expect(heroArtSources('ALT_FUGUE_B_AX_130_C', 'fr')).toEqual([
      'https://cdn.alteredcore.org/illustrations/FUGUE/ALT_FUGUE_B_AX_130_C_FRAMELESS_T1.webp',
      'https://cdn.alteredcore.org/cards/assets/FUGUE/ALT_FUGUE_B_AX_130_C.webp',
      'https://cdn.alteredcore.org/cards/fr/FUGUE/ALT_FUGUE_B_AX_130_C.webp',
      cardBackUrl(),
    ]);
  });

  it('canonicalizes serialized/promo/BISE/TOP Hero Portrait References', () => {
    expect(heroPortraitUrl('ALT_BISE_P_AX_01_C')).toBe('https://cdn.alteredcore.org/cards/hero/ALT_CORE_B_AX_01_C_1.webp');
    expect(heroPortraitUrl('ALT_EOLETOP_A_OR_10_C')).toBe('https://cdn.alteredcore.org/cards/hero/ALT_EOLE_B_OR_10_C_1.webp');
  });
});
