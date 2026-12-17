export const CARD_LOCALES = ['en_US', 'fr_FR', 'es_ES', 'de_DE', 'it_IT'] as const;
export type CardLocale = (typeof CARD_LOCALES)[number];

export const PREVIEW_LANGS = ['en', 'fr', 'es', 'de', 'it'] as const;
export type PreviewLang = (typeof PREVIEW_LANGS)[number];

export const LANG_TO_LOCALE: Record<PreviewLang, CardLocale> = {
  en: 'en_US',
  fr: 'fr_FR',
  es: 'es_ES',
  de: 'de_DE',
  it: 'it_IT',
};

export type AdminSectionSlug = 'cardref-cards' | 'cardref-effects' | 'cardref-catalog';

export interface SectionPerm {
  access: boolean;
  canEdit?: boolean;
  canPublish?: boolean;
}

export interface AdminContext {
  configured: boolean;
  lang: 'en' | 'fr';
  actor: string;
  actorId: string;
  cdnUrl: string;
  communityCdnUrl: string;
  csrf: string;
  sections: {
    cards: SectionPerm;
    effects: SectionPerm;
    catalog: SectionPerm;
    lore: SectionPerm;
    rulings: SectionPerm;
    releases: SectionPerm;
    index?: SectionPerm;
  };
}

export interface ReleaseSummary {
  id: number;
  version: number;
  status: string;
  error?: string | null;
}

export interface ReleasesResponse {
  pendingChanges: number;
  releases: ReleaseSummary[];
}

export interface SearchIndexBuildSummary {
  id: number;
  releaseVersion: number;
  mode?: string;
  status: string;
  error?: string | null;
}

export interface SearchIndexListResponse {
  archiveUrl?: string | null;
  nonUniqueArchiveUrl?: string | null;
  builds: SearchIndexBuildSummary[];
}

export interface RefEntry {
  reference: string;
  name?: Record<string, string>;
  color?: string;
}

export interface KeywordEntry {
  reference: string;
  displayWeb?: Record<string, string>;
  description?: Record<string, string>;
  name?: Record<string, string>;
}

export interface CardSet {
  reference: string;
  name: Record<string, string>;
  isBaseSet: boolean;
  origin: 'Official' | 'FanContent';
  organizationReference: string;
  hasLogo?: boolean;
  logoVersion?: number;
  logoExtension?: 'svg' | 'png' | null;
}

export interface OrganizationEntry {
  reference: string;
  name: string;
}

export interface Referentials {
  factions: RefEntry[];
  cardTypes: RefEntry[];
  cardSubTypes: RefEntry[];
  rarities: RefEntry[];
  products: RefEntry[];
  sets: CardSet[];
  organizations: OrganizationEntry[];
  keywords: KeywordEntry[];
}

export interface ArtistEntry {
  id: number;
  nickName: string;
}

export interface ArtistCreditMember {
  creditArtistId: number;
  memberArtistId: number;
}

export interface ArtistsResponse {
  artists: ArtistEntry[];
  creditMembers: ArtistCreditMember[];
}

export interface ArtConfig {
  zoom: number;
  x: number;
  y: number;
  flipX: boolean;
}

export interface CardFamily {
  id: number;
  cardTypeReference: string;
  name: Record<string, string>;
  flavorText: Record<string, string>;
  subTypes: string[];
}

export interface CardPrint {
  id: number;
  reference: string;
  cardFamilyId: number;
  setReference: string;
  factionReference: string;
  rarityReference: string;
  productReference: string;
  artistId: number | null;
  collectorNumberFormatted: string | null;
  isPublic: boolean;
  isOwnerless: boolean;
  reprintOf: string | null;
  mainCost: number | null;
  recallCost: number | null;
  forestPower: number | null;
  mountainPower: number | null;
  oceanPower: number | null;
  reserve: number | null;
  permanent: number | null;
  hasCommunityImages?: boolean;
  imageVersion?: number;
  artConfig?: ArtConfig | null;
  visualsStale?: boolean;
}

export interface EffectFragmentRef {
  id: number;
  type: 'Trigger' | 'Condition' | 'Output';
  keywordReference: string | null;
  text: Record<string, string>;
  slot?: 'MAIN_EFFECT' | 'ECHO_EFFECT' | null;
}

export interface CardEffectLine {
  slot: 'MAIN_EFFECT' | 'ECHO_EFFECT' | null;
  displayIndex: number;
  trigger: EffectFragmentRef | null;
  condition: EffectFragmentRef | null;
  output: EffectFragmentRef | null;
}

export interface CardStatus {
  banned: boolean;
  suspended: boolean;
  errated: boolean;
  serialized: boolean;
}

export interface FamilyDetailResponse {
  family: CardFamily;
  prints: CardPrint[];
  statuses: Record<string, CardStatus>;
  uniqueCount: number;
}

export interface CardDetailResponse {
  kind: 'nonUnique' | 'unique';
  print: CardPrint;
  origin: 'Official' | 'FanContent';
  organization: string;
  status: CardStatus;
  family: CardFamily;
  artist: ArtistEntry | null;
  mainEffect: Record<string, string>;
  echoEffect: Record<string, string>;
  effects: CardEffectLine[];
}

export interface EffectFragmentItem {
  idGd: number;
  type: 'Trigger' | 'Condition' | 'Output';
  keywordReference: string | null;
  slot: 'MAIN_EFFECT' | 'ECHO_EFFECT' | null;
  text: Record<string, string>;
  printCount?: number;
}

export interface EffectFragmentUsage {
  prints: string[];
  uniquePrints: number;
}

export interface StalePrintItem {
  reference: string;
  setReference: string;
  cardFamilyId: number;
  factionReference: string;
  rarityReference: string;
  productReference: string;
  reprintOf: string | null;
  hasCommunityImages: boolean;
  imageVersion: number;
  visualsStale: boolean;
  artConfig: ArtConfig | null;
  sourceArtUrl: string | null;
  family: CardFamily;
  set: CardSet;
}

export interface NextNumberResponse {
  setReference: string;
  factionReference: string;
  nextNumber: number;
  formatted: string;
  usedNumbers: string[];
}

export interface PagedResponse<T> {
  total: number;
  page: number;
  pageSize: number;
  items: T[];
}

export interface EffectLineInput {
  triggerId: number | null;
  conditionId: number | null;
  effectId: number | null;
}

export function localizedValue(dict: Record<string, string> | undefined | null, uiLang: 'en' | 'fr'): string {
  if (!dict) return '';
  const primary = uiLang === 'fr' ? 'fr_FR' : 'en_US';
  return dict[primary] || dict['en_US'] || Object.values(dict)[0] || '';
}

export function raritySegmentOf(reference: string): string {
  const parts = reference.split('_');
  return parts.length >= 6 ? parts[5] : '';
}

export interface ComposableEffectLine {
  slot: 'MAIN_EFFECT' | 'ECHO_EFFECT' | null;
  trigger: { text: Record<string, string> } | null;
  condition: { text: Record<string, string> } | null;
  output: { text: Record<string, string> } | null;
}

const KEYWORD_TOKEN_RE = /(\$?)\[([A-Z0-9_]+)\]/g;

function localizedDictValue(dict: Record<string, string> | undefined | null, locale: string): string {
  if (!dict) return '';
  const primary = dict[locale];
  if (primary) return primary;
  return dict['en_US'] || '';
}

/**
 * Resolve `[KEYWORD]` / `$[KEYWORD]` placeholders in one fragment for a locale,
 * mirroring `CardApi/Cards/EffectText.cs`.
 */
export function resolveEffectText(
  text: string | undefined,
  locale: string,
  keywordsByRef: ReadonlyMap<string, KeywordEntry>,
): string {
  if (!text || !text.includes('[')) return text ?? '';
  const reminders: string[] = [];
  const rendered = text.replace(KEYWORD_TOKEN_RE, (match, dollar: string, code: string) => {
    const keyword = keywordsByRef.get(code);
    if (!keyword) return match;
    if (dollar) {
      const reminder = localizedDictValue(keyword.description, locale);
      if (reminder) reminders.push(reminder);
    }
    const label = localizedDictValue(keyword.displayWeb ?? keyword.name, locale);
    return label ? `[${label}]` : '';
  });
  if (reminders.length === 0) return rendered;
  return `${rendered.trimEnd()}${reminders.map((r) => ` (${r})`).join('')}`;
}

/** Compose localized `mainEffect` and `echoEffect` maps from ability lines. */
export function composeEffectTexts(
  lines: readonly ComposableEffectLine[],
  keywords: readonly KeywordEntry[] = [],
): { mainEffect: Record<string, string>; echoEffect: Record<string, string> } {
  const kwMap = new Map(keywords.map((k) => [k.reference, k]));
  const mainEffect: Record<string, string> = {};
  const echoEffect: Record<string, string> = {};

  const joinLine = (line: ComposableEffectLine, loc: string): string =>
    [line.trigger, line.condition, line.output]
      .filter((part): part is { text: Record<string, string> } => !!part)
      .map((part) => resolveEffectText(localizedDictValue(part.text, loc), loc, kwMap))
      .filter((part) => part.trim().length > 0)
      .join(' ');

  for (const loc of CARD_LOCALES) {
    const mainLines = lines
      .filter((l) => l.slot === 'MAIN_EFFECT')
      .map((l) => joinLine(l, loc))
      .filter(Boolean);
    const echoLines = lines
      .filter((l) => l.slot === 'ECHO_EFFECT')
      .map((l) => joinLine(l, loc))
      .filter(Boolean);
    if (mainLines.length > 0) mainEffect[loc] = mainLines.join('\n');
    if (echoLines.length > 0) echoEffect[loc] = echoLines.join('\n');
  }
  return { mainEffect, echoEffect };
}

export function familyNumberOf(reference: string): string {
  const parts = reference.split('_');
  return parts.length >= 5 ? parts[4] : '';
}
