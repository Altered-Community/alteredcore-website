import { assetUrl } from './asset-url';

/** Static icons copied from features/cards/assets. */

export const GEM_FILE: Record<string, string> = {
  COMMON: 'C',
  RARE: 'R',
  UNIQUE: 'U',
  EXALTED: 'E',
  C: 'C',
  R: 'R',
  U: 'U',
  E: 'E',
};

export function gemSrc(rarity: string): string {
  const file = GEM_FILE[rarity.toUpperCase()] ?? 'C';
  return assetUrl(`assets/gems/${file}.png`);
}

const FACTION_CODE_RE = /^(AX|BR|LY|MU|OR|YZ)$/;

/** A faction's mark at 64 px (`assets/faction/64`, WebP, ~3 KB): for the small sizes (chips), not the 1024 px PNG. */
export function factionIconSrc(code: string): string {
  const c = code.toUpperCase();
  return FACTION_CODE_RE.test(c) ? assetUrl(`assets/faction/64/${c}.webp`) : '';
}

export function factionSrc(code: string | undefined | null): string | null {
  if (!code) return null;
  const c = code.toUpperCase();
  if (!FACTION_CODE_RE.test(c)) return null;
  return assetUrl(`assets/faction/${c}.png`);
}

export function biomeIconSrc(biome: 'F' | 'M' | 'O'): string {
  return assetUrl(`assets/biome/${biome}.webp`);
}

export function flagIconSrc(lang: string): string {
  const code = /^(en|fr|de|it|es)$/.test(lang) ? lang : 'en';
  return assetUrl(`assets/flags/${code}.svg`);
}

export const SET_ICONS: Readonly<Record<string, string>> = {
  CORE: 'fa-kit fa-ext-coreset',
  COREKS: 'fa-kit fa-ks-set-icon',
  ALIZE: 'fa-kit fa-tbf',
  BISE: 'fa-kit fa-wfm',
  CYCLONE: 'fa-kit fa-sky',
  DUSTER: 'fa-kit fa-sdu',
  EOLE: 'fa-kit fa-roc',
  FUGUE: 'fa-kit fa-nej',
  DUSTEROP: 'trophy',
  EOLEOP: 'trophy',
  EOLETOP: 'trophy',
  DUSTERTOP: 'box',
  DUSTERCB: 'layers',
  EOLECB: 'layers',
  TCS3: 'shield-half',
  WCQ25: 'fa-kit fa-alt-wchampion',
  WCS25: 'fa-kit fa-alt-wchampion',
  WCS26: 'fa-kit fa-alt-wchampion',
  WCF25: 'fa-kit fa-alt-wchampion2',
  JUDGE: 'scale',
  MUSUBI: 'network',
};

export function setIconClass(setRef: string | undefined): string | null {
  return setRef ? (SET_ICONS[setRef.toUpperCase()] ?? null) : null;
}
