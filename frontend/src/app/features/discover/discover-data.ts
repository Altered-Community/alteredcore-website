import type { SiteLang } from '../../core/bootstrap/site-bootstrap.models';
import enTexts from './lang/en.json';
import esTexts from './lang/es.json';
import frTexts from './lang/fr.json';
import itTexts from './lang/it.json';

export type DiscoverTexts = Readonly<Record<string, string>>;

const LANG_TABLES: Partial<Record<SiteLang, DiscoverTexts>> = {
  en: enTexts,
  fr: frTexts,
  es: esTexts,
  it: itTexts,
};

/** Resolves Discover texts for `lang` with English fallback for any missing language or key. */
export function resolveDiscoverTexts(lang: SiteLang): DiscoverTexts {
  const base = enTexts as Record<string, string>;
  const overlay = lang !== 'en' ? LANG_TABLES[lang] : undefined;
  return overlay ? { ...base, ...overlay } : base;
}

export type DiscoverRichInline =
  | { kind: 'text'; text: string }
  | { kind: 'strong'; text: string };

export type DiscoverRichSegment =
  | DiscoverRichInline
  | { kind: 'link'; label: string; href: string; children?: readonly DiscoverRichInline[] };

function parseDiscoverInline(raw: string): DiscoverRichInline[] {
  const parts: DiscoverRichInline[] = [];
  const boldRe = /\*\*(.+?)\*\*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = boldRe.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ kind: 'text', text: raw.slice(lastIndex, match.index) });
    }
    parts.push({ kind: 'strong', text: match[1] });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < raw.length) {
    parts.push({ kind: 'text', text: raw.slice(lastIndex) });
  }
  return parts;
}

/**
 * Parses the two allowed Discover text markup forms (`**bold**` and `[label](https://...)`,
 * including nested `**bold**` inside link labels) into safe structured segments so templates
 * never need `innerHTML`.
 */
export function parseDiscoverRich(raw: string): DiscoverRichSegment[] {
  const segments: DiscoverRichSegment[] = [];
  const tokenRe = /\[([^\]]+)\]\((https:\/\/[^\s)"<]+)\)|\*\*(.+?)\*\*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ kind: 'text', text: raw.slice(lastIndex, match.index) });
    }
    if (match[1] !== undefined && match[2] !== undefined) {
      const inline = parseDiscoverInline(match[1]);
      if (inline.some((p) => p.kind === 'strong')) {
        segments.push({
          kind: 'link',
          label: inline.map((p) => p.text).join(''),
          href: match[2],
          children: inline,
        });
      } else {
        segments.push({ kind: 'link', label: match[1], href: match[2] });
      }
    } else if (match[3] !== undefined) {
      segments.push({ kind: 'strong', text: match[3] });
    }
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < raw.length) {
    segments.push({ kind: 'text', text: raw.slice(lastIndex) });
  }
  return segments;
}

export type DiscoverSectionId = 'world' | 'gameplay' | 'play' | 'decks' | 'project' | 'join';

export interface DiscoverSectionDef {
  id: DiscoverSectionId;
}

export const DISCOVER_SECTIONS: readonly DiscoverSectionDef[] = [
  { id: 'world' },
  { id: 'gameplay' },
  { id: 'play' },
  { id: 'decks' },
  { id: 'project' },
  { id: 'join' },
];

export interface DiscoverFaction {
  code: 'ax' | 'br' | 'ly' | 'mu' | 'or' | 'yz';
  slug: 'axiom' | 'bravos' | 'lyra' | 'muna' | 'ordis' | 'yzmir';
  marker: 'AX' | 'BR' | 'LY' | 'MU' | 'OR' | 'YZ';
}

export type DiscoverFactionTab = 'intro' | DiscoverFaction['slug'];

export const WORLD_FACTIONS: readonly DiscoverFaction[] = [
  { code: 'ax', slug: 'axiom', marker: 'AX' },
  { code: 'br', slug: 'bravos', marker: 'BR' },
  { code: 'ly', slug: 'lyra', marker: 'LY' },
  { code: 'mu', slug: 'muna', marker: 'MU' },
  { code: 'or', slug: 'ordis', marker: 'OR' },
  { code: 'yz', slug: 'yzmir', marker: 'YZ' },
];

export interface WorldSetArt {
  slug: string;
  code: string;
  en: string;
  fr: string;
}

export const WORLD_SET_ARTS: readonly WorldSetArt[] = [
  { slug: 'beyond-the-gates', code: 'CORE', en: 'Beyond the Gates', fr: 'Au-delà des portes' },
  { slug: 'trial-by-frost', code: 'ALIZE', en: 'Trial by Frost', fr: 'Épreuve du froid' },
  { slug: 'whispers-from-the-maze', code: 'BISE', en: 'Whispers from the Maze', fr: 'Murmures du Labyrinthe' },
  { slug: 'skybound-odyssey', code: 'CYCLONE', en: 'Skybound Odyssey', fr: 'Odyssée des cieux' },
  { slug: 'seeds-of-unity', code: 'DUSTER', en: 'Seeds of Unity', fr: "Les Graines de l'Unité" },
  { slug: 'roots-of-corruption', code: 'EOLE', en: 'Roots of Corruption', fr: 'Les Racines de la Corruption' },
];

export const WORLD_CURATED_CARDS: Readonly<{
  heros: Record<DiscoverFaction['marker'], readonly string[]>;
  cards: Record<DiscoverFaction['marker'], readonly string[]>;
}> = {
  heros: {
    AX: ['ALT_DUSTER_B_AX_85_C', 'ALT_CYCLONE_B_AX_65_C', 'ALT_CORE_B_AX_01_C', 'ALT_CORE_B_AX_03_C', 'ALT_CORE_B_AX_02_C'],
    BR: ['ALT_CORE_B_BR_02_C', 'ALT_CORE_B_BR_03_C', 'ALT_EOLE_B_BR_105_C', 'ALT_CORE_B_BR_01_C', 'ALT_CYCLONE_B_BR_65_C'],
    LY: ['ALT_CORE_B_LY_02_C', 'ALT_CORE_B_LY_03_C', 'ALT_CYCLONE_B_LY_65_C', 'ALT_CORE_B_LY_01_C', 'ALT_EOLE_B_LY_105_C'],
    MU: ['ALT_CORE_B_MU_02_C', 'ALT_CYCLONE_B_MU_65_C', 'ALT_CORE_B_MU_03_C', 'ALT_CORE_B_MU_01_C', 'ALT_DUSTER_B_MU_85_C'],
    OR: ['ALT_CORE_B_OR_03_C', 'ALT_DUSTER_B_OR_85_C', 'ALT_CORE_B_OR_01_C', 'ALT_CORE_B_OR_02_C', 'ALT_CYCLONE_B_OR_65_C'],
    YZ: ['ALT_CORE_B_YZ_03_C', 'ALT_CORE_B_YZ_01_C', 'ALT_CORE_B_YZ_02_C', 'ALT_CYCLONE_B_YZ_65_C', 'ALT_EOLE_B_YZ_105_C'],
  },
  cards: {
    AX: [
      'ALT_CORE_B_AX_07_C', 'ALT_CORE_B_AX_04_C', 'ALT_CORE_B_AX_16_R1', 'ALT_CORE_B_AX_17_C', 'ALT_CORE_B_AX_30_R1',
      'ALT_CORE_B_AX_29_R1', 'ALT_ALIZE_B_AX_40_C', 'ALT_ALIZE_B_AX_38_R1', 'ALT_BISE_B_AX_53_R1', 'ALT_CYCLONE_B_AX_76_C',
      'ALT_CYCLONE_B_AX_81_C', 'ALT_CYCLONE_B_AX_80_C', 'ALT_CYCLONE_B_AX_74_R1', 'ALT_DUSTER_B_AX_90_C', 'ALT_DUSTER_B_AX_98_C',
      'ALT_DUSTER_B_AX_101_R1', 'ALT_DUSTER_B_AX_95_E', 'ALT_EOLE_B_AX_107_C', 'ALT_EOLE_B_AX_116_R1', 'ALT_CYCLONE_B_AX_70_C',
      'ALT_EOLE_B_AX_117_E',
    ],
    BR: [
      'ALT_CORE_B_BR_07_C', 'ALT_CORE_B_BR_06_R1', 'ALT_CORE_B_BR_22_R1', 'ALT_CORE_B_BR_24_R1', 'ALT_CORE_B_BR_30_C',
      'ALT_ALIZE_B_BR_32_C', 'ALT_ALIZE_B_BR_45_C', 'ALT_BISE_B_BR_59_R1', 'ALT_CYCLONE_B_BR_79_C', 'ALT_CYCLONE_B_BR_67_C',
      'ALT_CYCLONE_B_BR_69_C', 'ALT_CYCLONE_B_BR_77_R1', 'ALT_CYCLONE_B_BR_80_C', 'ALT_DUSTER_B_BR_101_R1', 'ALT_DUSTER_B_BR_99_C',
      'ALT_EOLE_B_BR_106_C', 'ALT_EOLE_B_BR_114_R1', 'ALT_CYCLONE_B_BR_78_C', 'ALT_BISE_B_BR_52_C', 'ALT_EOLE_B_BR_116_E',
    ],
    LY: [
      'ALT_CORE_B_LY_06_C', 'ALT_CORE_B_LY_07_C', 'ALT_CORE_B_LY_23_C', 'ALT_CORE_B_LY_25_C', 'ALT_CORE_B_LY_29_R1',
      'ALT_CORE_B_LY_30_R1', 'ALT_ALIZE_B_LY_39_C', 'ALT_CYCLONE_B_LY_78_C', 'ALT_CYCLONE_B_LY_69_C', 'ALT_CYCLONE_B_LY_68_C',
      'ALT_CYCLONE_B_LY_76_C', 'ALT_CYCLONE_B_LY_73_R1', 'ALT_CYCLONE_B_LY_74_R1', 'ALT_CYCLONE_B_LY_75_C', 'ALT_DUSTER_B_LY_86_C',
      'ALT_DUSTER_B_LY_98_E', 'ALT_DUSTER_B_LY_100_C', 'ALT_EOLE_B_LY_115_R1', 'ALT_CORE_B_LY_11_C', 'ALT_EOLE_B_LY_117_E',
    ],
    MU: [
      'ALT_CORE_B_MU_04_C', 'ALT_CORE_B_MU_08_R1', 'ALT_CORE_B_MU_16_R1', 'ALT_CORE_B_MU_22_R1', 'ALT_CORE_B_MU_30_R1',
      'ALT_ALIZE_B_MU_33_C', 'ALT_BISE_B_MU_56_R1', 'ALT_BISE_B_MU_61_C', 'ALT_CYCLONE_B_MU_79_C', 'ALT_CYCLONE_B_MU_72_C',
      'ALT_CYCLONE_B_MU_70_R1', 'ALT_CYCLONE_B_MU_74_R1', 'ALT_CYCLONE_B_MU_80_C', 'ALT_CYCLONE_B_MU_82_R1', 'ALT_DUSTER_B_MU_88_C',
      'ALT_DUSTER_B_MU_97_C', 'ALT_DUSTER_B_MU_96_E', 'ALT_DUSTER_B_MU_98_C', 'ALT_DUSTER_B_MU_102_R1', 'ALT_EOLE_B_MU_113_C',
      'ALT_EOLE_B_MU_119_C', 'ALT_EOLE_B_MU_117_R1', 'ALT_EOLE_B_MU_115_E',
    ],
    OR: [
      'ALT_CORE_B_OR_05_R1', 'ALT_CORE_B_OR_23_C', 'ALT_CORE_B_OR_24_C', 'ALT_CORE_B_OR_27_C', 'ALT_CORE_B_OR_28_C',
      'ALT_ALIZE_B_OR_38_C', 'ALT_ALIZE_B_OR_43_C', 'ALT_BISE_B_OR_59_C', 'ALT_CYCLONE_B_OR_78_C', 'ALT_CYCLONE_B_OR_67_C',
      'ALT_CYCLONE_B_OR_74_R1', 'ALT_DUSTER_B_OR_97_E', 'ALT_DUSTER_B_OR_98_C', 'ALT_DUSTER_B_OR_102_C', 'ALT_DUSTER_B_OR_101_R1',
      'ALT_EOLE_B_OR_116_R1', 'ALT_CORE_B_OR_16_R1', 'ALT_EOLE_B_OR_117_E',
    ],
    YZ: [
      'ALT_CORE_B_YZ_05_R1', 'ALT_CORE_B_YZ_11_C', 'ALT_CORE_B_YZ_14_C', 'ALT_CORE_B_YZ_17_C', 'ALT_CORE_B_YZ_18_C',
      'ALT_CORE_B_YZ_19_C', 'ALT_CORE_B_YZ_21_C', 'ALT_CORE_B_YZ_30_C', 'ALT_ALIZE_B_YZ_37_R1', 'ALT_ALIZE_B_YZ_44_R1',
      'ALT_ALIZE_B_YZ_45_R1', 'ALT_BISE_B_YZ_56_R1', 'ALT_CYCLONE_B_YZ_76_C', 'ALT_CYCLONE_B_YZ_72_C', 'ALT_CYCLONE_B_YZ_73_R1',
      'ALT_CYCLONE_B_YZ_79_R1', 'ALT_DUSTER_B_YZ_94_E', 'ALT_DUSTER_B_YZ_97_C', 'ALT_EOLE_B_YZ_107_R1', 'ALT_EOLE_B_YZ_115_R1',
      'ALT_EOLE_B_YZ_116_E',
    ],
  },
};

export const GAMEPLAY_PHASES: readonly { key: string; cues: readonly number[] }[] = [
  { key: 'dawn', cues: [] },
  { key: 'noon', cues: [] },
  { key: 'afternoon', cues: [1, 2, 3] },
  { key: 'dusk', cues: [4] },
  { key: 'night', cues: [5, 6] },
];

export const GAMEPLAY_VIDEO_PHASES: readonly { key: string; at: number }[] = [
  { key: 'afternoon', at: 0 },
  { key: 'dusk', at: 12 },
  { key: 'night', at: 18 },
];

export const GAMEPLAY_VIDEO_CUES: readonly number[] = [0, 2, 10, 12, 18, 21];

export const PLAY_ART_RARITIES: readonly string[] = ['C', 'R', 'U'];

export interface DiscoverPlayTrack {
  id: 't1' | 't2';
  primary: boolean;
}

export const PLAY_TRACKS: readonly DiscoverPlayTrack[] = [
  { id: 't1', primary: true },
  { id: 't2', primary: false },
];

export type DiscoverFormatSlug = 'standard' | 'nuc' | 'singleton_nuc' | 'frontier' | 'draft';

export const DECK_FORMATS: readonly { slug: DiscoverFormatSlug; deck: string }[] = [
  { slug: 'standard', deck: 'standard' },
  { slug: 'nuc', deck: 'nuc' },
  { slug: 'singleton_nuc', deck: 'singleton_nuc' },
  { slug: 'frontier', deck: 'frontier' },
  { slug: 'draft', deck: '' },
];

export const DECK_FORMAT_ROWS: readonly string[] = ['size', 'copies', 'unique', 'pool', 'bga'];
export const DECK_FIGURES: readonly string[] = ['cards', 'sets', 'formats', 'decks'];

export const DECK_ASIDE_ARTS: readonly { path: string; artist: string }[] = [
  { path: 'FUGUE/ALT_FUGUE_B_AX_140_U_FRAMELESS_T1', artist: 'Jefrey Yonathan' },
  { path: 'BISE/ALT_BISE_B_BR_55_U_FRAMELESS_T1', artist: 'Nestor Papatriantafyllou' },
  { path: 'DUSTER/ALT_DUSTER_B_LY_89_U_FRAMELESS_T4', artist: 'Zero Wen' },
  { path: 'DUSTER/ALT_DUSTER_B_MU_88_R_FRAMELESS_T1', artist: 'Matteo Spirito' },
  { path: 'ALIZE/ALT_ALIZE_B_OR_36_U_FRAMELESS_T1', artist: 'Nestor Papatriantafyllou' },
  { path: 'FUGUE/ALT_FUGUE_B_YZ_133_U_FRAMELESS_T1', artist: 'Eilene Cherie' },
];

export const PROJECT_SHIPPED_UPDATED = '2026-10-16';
export const PROJECT_SHIPPED_ITEMS = [1, 2, 3, 4, 5, 6] as const;
export const PROJECT_WIP_ITEMS = [1, 2, 3, 4] as const;

export interface DiscoverJoinCard {
  key: 'discord' | 'roles' | 'support';
  art: readonly string[];
  buttons: readonly { key: string; href: string; secondary: boolean; external: boolean }[];
}

export const JOIN_CARDS: readonly DiscoverJoinCard[] = [
  {
    key: 'discord',
    art: [
      'BISE/ALT_BISE_B_BR_60_R_FRAMELESS_T1',
      'BISE/ALT_BISE_B_BR_63_R_FRAMELESS_T3',
      'BISE/ALT_BISE_B_LY_63_R_FRAMELESS_T1',
      'BISE/ALT_BISE_B_OR_63_R_FRAMELESS_T3',
      'CORE/ALT_CORE_B_LY_29_C_FRAMELESS_T3',
    ],
    buttons: [{ key: 'discord', href: 'https://discord.gg/pSA9HxB7Ky', secondary: false, external: true }],
  },
  {
    key: 'roles',
    art: [
      'EOLE/ALT_EOLE_B_BR_118_R_FRAMELESS_T1',
      'DUSTER/ALT_DUSTER_B_OR_101_C_FRAMELESS_T3',
      'CORE/ALT_CORE_B_OR_12_R_FRAMELESS_T1',
      'CORE/ALT_CORE_B_OR_24_R_FRAMELESS_T3',
    ],
    buttons: [
      { key: 'team', href: '/pages/team-roles', secondary: true, external: false },
      { key: 'roles', href: '/pages/current-open-roles', secondary: false, external: false },
    ],
  },
  {
    key: 'support',
    art: [
      'BISE/ALT_BISE_B_MU_53_R_FRAMELESS_T1',
      'BISE/ALT_BISE_B_OR_60_R_FRAMELESS_T1',
      'ALIZE/ALT_ALIZE_B_LY_36_R_FRAMELESS_T3',
      'CORE/ALT_CORE_B_BR_25_R_FRAMELESS_T1',
      'CORE/ALT_CORE_B_YZ_06_U_FRAMELESS_T3',
    ],
    buttons: [
      {
        key: 'support',
        href: 'https://www.helloasso.com/associations/altered-re-union/formulaires/1',
        secondary: false,
        external: true,
      },
    ],
  },
];

export function nextDiscoverTabIndex(event: KeyboardEvent, currentIndex: number, length: number): number | null {
  let next: number | null = null;
  if (event.key === 'ArrowRight') next = (currentIndex + 1) % length;
  else if (event.key === 'ArrowLeft') next = (currentIndex - 1 + length) % length;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = length - 1;
  if (next === null) return null;
  event.preventDefault();
  return next;
}

export function pickRandom<T>(list: readonly T[]): T {
  return list[Math.floor(Math.random() * list.length)];
}

export interface ShuffleQueue<T> {
  next(): T;
}

/** Shuffles `list` once and walks it in a loop so no entry repeats before every other entry is shown. */
export function createShuffleQueue<T>(list: readonly T[]): ShuffleQueue<T> {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  let idx = 0;
  return {
    next(): T {
      const value = copy[idx % copy.length];
      idx++;
      return value;
    },
  };
}
