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

export type AdminSectionSlug =
  | 'cardref-cards'
  | 'cardref-effects'
  | 'cardref-catalog'
  | 'cardref-lore'
  | 'cardref-rulings'
  | 'cardref-history'
  | 'cardref-releases'
  | 'cardref-index'
  | 'cardref-formats'
  | 'cardref-banlists';

export type ChangeCategory = 'form' | 'rewording' | 'correction' | 'balancing';
export type ErrataMode = 'auto' | 'forceTrue' | 'forceFalse';
export type HistoryDomain = 'cards' | 'effects' | 'catalog' | 'lore_rulings' | 'formats_banlists';
export type HistoryStatusFilter = '' | 'draft' | 'published' | 'reverted';
export type HistoryLifecycleFilter = '' | 'draft' | 'published';
export type HistoryRevertStateFilter = '' | 'active' | 'reverted' | 'revert_action';
export type HistorySourceFilter = '' | 'admin' | 'import';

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
  cardsDataRepoUrl?: string;
  csrf: string;
  sections: {
    cards: SectionPerm;
    effects: SectionPerm;
    catalog: SectionPerm;
    lore: SectionPerm;
    rulings: SectionPerm;
    history?: SectionPerm;
    releases: SectionPerm;
    index?: SectionPerm;
    formats?: SectionPerm;
    banlists?: SectionPerm;
  };
}

export interface ReleaseSummary {
  id: number;
  version: number;
  status: string;
  notes?: string | null;
  actor?: string | null;
  createdAt?: string | null;
  publishedAt?: string | null;
  changeCount?: number | null;
  commitSha?: string | null;
  attempts?: number | null;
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
  actor?: string | null;
  createdAt?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
  archiveBytes?: number | null;
  indexVersion?: string | null;
  uniqueSets?: string[] | null;
  sha256?: string | null;
  log?: string | null;
  error?: string | null;
}

export interface SearchIndexListResponse {
  archiveUrl?: string | null;
  nonUniqueArchiveUrl?: string | null;
  builds: SearchIndexBuildSummary[];
}

export interface LoreStoryItem {
  id: string;
  cardFamilyId: number | null;
  familyName?: Record<string, string> | null;
  name?: string | null;
  type?: string | null;
  cardReference?: string | null;
  unresolvedCardReference?: string | null;
  date?: string | null;
  narrator?: string | null;
  author?: string | null;
  flavorTextEn?: string | null;
  flavorTextFr?: string | null;
  inspirationEn?: string | null;
  inspirationFr?: string | null;
  storyEn?: string | null;
  storyFr?: string | null;
}

export interface RulingItem {
  id: string;
  cardFamilyId: number;
  familyName?: Record<string, string> | null;
  scope?: string[] | null;
  date?: string | null;
  source?: string | null;
  title?: Record<string, string> | null;
  question?: Record<string, string> | null;
  answer?: Record<string, string> | null;
}

export interface RulingScopeChoice {
  entry: string;
  rarity: string;
  faction: string | null;
  prints?: string[];
}

export interface RulingDetailResponse {
  ruling: RulingItem;
  scopeChoices: RulingScopeChoice[];
}

export interface FormatSeasonEntry {
  code: string;
  label?: string | null;
  allowlistId?: string | null;
  banned?: string[];
  suspended?: string[];
}

export interface FormatEntry {
  code: string;
  label?: string | null;
  hidden?: boolean;
  aliases?: string[];
  banlistGroup?: string | null;
  allowBanned?: boolean;
  allowSuspended?: boolean;
  banned?: string[];
  suspended?: string[];
  currentSeason?: string | null;
  seasons?: FormatSeasonEntry[];
}

export interface BanlistGroupEntry {
  code: string;
  label?: string | null;
  formats?: string[];
  banned?: string[];
  suspended?: string[];
}

export interface FormatsDocument {
  formats?: FormatEntry[];
  banlistGroups?: BanlistGroupEntry[];
}

export interface AllowlistEntry {
  id: string;
  publishedVersion?: number | null;
}

export interface FormatsPublication {
  published?: boolean;
  upToDate?: boolean;
  version?: number;
  publishedAt?: string | null;
  publishedBy?: string | null;
  url?: string | null;
}

export interface DeckfmtPublication {
  publishedAt?: string | null;
  upToDate?: boolean;
  manifestUrl?: string | null;
  unpublished?: string[];
}

export interface DeckfmtPlan {
  kind?: 'none' | 'revision' | 'version' | string;
  version?: number;
  revision?: number;
  addedSets?: string[];
  widenedSets?: string[];
  errors?: string[];
}

export interface DeckApiNotifyResult {
  sent?: boolean;
  status?: number | null;
  message?: string | null;
}

export interface FormatsPublishResult {
  version?: number;
  changed?: boolean;
  deckApi?: DeckApiNotifyResult;
}

export interface SeasonActivateResult {
  season?: string;
  allowlistId?: string;
  deckApi?: DeckApiNotifyResult;
}

export interface DeckfmtPublishResult {
  kind?: string;
  created?: string | null;
  manifestUrl?: string | null;
  manifest?: { latest?: number; versions?: unknown[] };
}

export interface BanlistView {
  key: string;
  tab: string;
  route: string;
  season: string | null;
  group: string | null;
  label: string;
  formatLabel: string | null;
  members: string[];
  banned: string[];
  suspended: string[];
  kinds: ('Banned' | 'Suspended')[];
  allowBanned: boolean;
  allowSuspended: boolean;
}

export interface BanlistEntryInfo {
  entry: string;
  familyId?: number | null;
  name?: Record<string, string> | null;
}

export interface BanlistSaveResult {
  banned?: string[];
  suspended?: string[];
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

export type ReminderMode = 'printed' | 'beginner' | 'expert';

export interface ReminderEntry {
  id: string;
  concept?: string | null;
  form?: string | null;
  kind: 'generic' | 'card' | string;
  position: 'end' | 'inline' | string;
  text: Record<string, string>;
}

export interface FragmentReminderEntry {
  fragmentId: number;
  reminderId: string;
  order: number;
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
  reminders?: ReminderEntry[];
  fragmentReminders?: FragmentReminderEntry[];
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
  isErrated?: boolean;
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
  reminders?: string[] | null;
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

export interface FieldDiffDto {
  field: string;
  before: string | null;
  after: string | null;
  isTechnical: boolean;
}

export interface ChangeHistoryItemDto {
  id: number;
  createdAt: string;
  actor: string;
  actorId: string | null;
  reason: string | null;
  entityType: string;
  entityKey: string;
  operation: 'create' | 'update' | 'delete' | string;
  category: ChangeCategory | null;
  batchId: string | null;
  revertedChangeId: number | null;
  revertedByChangeId: number | null;
  isReverted: boolean;
  releaseId: number | null;
  releaseVersion: number | null;
  domain: HistoryDomain;
  cardLevel: 1 | 2 | 3 | null;
  owningDomain: string;
  reversible: boolean;
  revertDisabledReason: string | null;
  cardFamilyId: number | null;
  cardFamilyName: Record<string, string> | null;
  printReference: string | null;
  targetLabel: string;
  summary: string;
  diffs: FieldDiffDto[] | null;
  before: string | null;
  after: string | null;
  schemaVersion?: number;
}

export interface HistoryActionGroupDto {
  actionId: string;
  batchId: string | null;
  primaryChangeId: number;
  createdAt: string;
  actor: string;
  actorId: string | null;
  reason: string | null;
  category: ChangeCategory | null;
  releaseId: number | null;
  releaseVersion: number | null;
  domain: HistoryDomain;
  cardLevel: 1 | 2 | 3 | null;
  owningDomains: string[];
  isDraft: boolean;
  isReverted: boolean;
  isRevertAction: boolean;
  reversible: boolean;
  revertDisabledReason: string | null;
  cardFamilyId: number | null;
  cardFamilyName: Record<string, string> | null;
  printReference: string | null;
  targetLabel: string;
  summary: string;
  changeCount: number;
  changes: ChangeHistoryItemDto[];
}

export interface HistoryListResponse {
  total: number;
  page: number;
  pageSize: number;
  draftCount: number;
  items: HistoryActionGroupDto[];
}

export interface HistoryQueryParams {
  domain?: string | null;
  level?: number | null;
  familyId?: number | null;
  printReference?: string | null;
  entityType?: string | null;
  entityKey?: string | null;
  status?: string | null;
  revertState?: string | null;
  releaseVersion?: number | null;
  category?: string | null;
  actorId?: string | null;
  source?: string | null;
  q?: string | null;
  page?: number;
  pageSize?: number;
}

export interface ChangeDetailResponse {
  change: ChangeHistoryItemDto;
  batch: HistoryActionGroupDto;
  revertedTarget: ChangeHistoryItemDto | null;
  revertedBy: ChangeHistoryItemDto[];
}

export interface BatchDetailResponse {
  batch: HistoryActionGroupDto;
  revertedTargets: ChangeHistoryItemDto[];
  revertedBy: ChangeHistoryItemDto[];
}

export interface RevertBlockingChangeDto {
  id: number;
  batchId: string | null;
  createdAt: string;
  actor: string;
  entityType: string;
  entityKey: string;
  operation: string;
  reason: string | null;
  category: string | null;
  releaseVersion: number | null;
  conflictingFields: string[];
}

export interface RevertDependencyDto {
  entityType: string;
  entityKey: string;
  detail: string;
}

export interface RevertConflictDto {
  errorCode: string;
  message: string;
  targetChangeId: number;
  entityType: string;
  entityKey: string;
  conflictingFields: string[];
  blockingChanges: RevertBlockingChangeDto[];
  dependencies: RevertDependencyDto[];
}

export interface RevertOutcomeDto {
  ok: boolean;
  statusCode: number;
  mode: 'discard_draft' | 'create_revert_draft' | 'error' | string;
  dryRun: boolean;
  revertedChangeIds: number[];
  createdChangeIds: number[];
  createdBatchId: string | null;
  owningDomains: string[];
  requiresPublishPerm: boolean;
  visualsMarkedStale: number;
  conflict?: RevertConflictDto | null;
  error?: string | null;
  missingDomains?: string[] | null;
}

export interface EffectLineInput {
  triggerId: number | null;
  conditionId: number | null;
  effectId: number | null;
  reminders?: string[] | null;
  slot?: 'MAIN_EFFECT' | 'ECHO_EFFECT';
}

export function isValidEchoLine(line: {
  trigger?: { slot?: string | null; text?: Record<string, string> } | null;
  condition?: { text?: Record<string, string> } | null;
  output?: { text?: Record<string, string> } | null;
}): boolean {
  if (line.trigger?.slot === 'ECHO_EFFECT') return true;
  if (line.trigger?.slot) return false;
  for (const part of [line.trigger, line.condition, line.output]) {
    const en = (part?.text?.['en_US'] ?? '').trimStart();
    if (en.startsWith('{D}') || en.startsWith('#{D}') || en.startsWith('{I}') || en.startsWith('#{I}')) {
      return true;
    }
  }
  return false;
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
  trigger: { id?: number; text: Record<string, string>; type?: 'Trigger' | 'Condition' | 'Output' } | null;
  condition: { id?: number; text: Record<string, string>; type?: 'Trigger' | 'Condition' | 'Output' } | null;
  output: { id?: number; text: Record<string, string>; type?: 'Trigger' | 'Condition' | 'Output' } | null;
  reminders?: readonly string[] | null;
}

const KEYWORD_TOKEN_RE = /(\$?)\[([A-Z0-9_]+)\]/g;
const TOUGH_KEYWORD_VALUE_RE = /\[TOUGH(?:_[A-Z]+)*_(\d+)\]/;
const BRACE_NUMBER_RE = /\{(\d+)\}/;

function isEmptySentinel(text: string | undefined): boolean {
  return text !== undefined && text.trim() === '[]';
}

function localizedDictValue(dict: Record<string, string> | undefined | null, locale: string): string {
  if (!dict) return '';
  const primary = dict[locale];
  if (primary) return primary;
  return dict['en_US'] || '';
}

function conceptMatchesKeyword(concept: string, keywordRef: string): boolean {
  if (keywordRef === concept) return true;
  if (keywordRef.startsWith(`${concept}_`)) return true;
  if (concept === 'ASCEND' && keywordRef.includes('ASCEN')) return true;
  return false;
}

function extractPlaceholderNumber(rawTexts: readonly string[]): string | null {
  for (const raw of rawTexts) {
    const m = TOUGH_KEYWORD_VALUE_RE.exec(raw);
    if (m) return m[1];
  }
  for (const raw of rawTexts) {
    const m = BRACE_NUMBER_RE.exec(raw);
    if (m) return m[1];
  }
  return null;
}

function substitutePlaceholder(text: string, value: string | null): string {
  return value !== null && text.includes('{X}') ? text.replaceAll('{X}', `{${value}}`) : text;
}

/**
 * Resolve `[KEYWORD]` / `$[KEYWORD]` placeholders in one fragment for a locale,
 * mirroring `CardApi/Cards/EffectText.cs`.
 */
export function resolveEffectText(
  text: string | undefined,
  locale: string,
  keywordsByRef: ReadonlyMap<string, KeywordEntry>,
  includeLegacyDollarReminders = true,
): string {
  if (!text || !text.includes('[')) return text ?? '';
  const reminders: string[] = [];
  const rendered = text.replace(KEYWORD_TOKEN_RE, (match, dollar: string, code: string) => {
    const keyword = keywordsByRef.get(code);
    if (!keyword) return match;
    if (includeLegacyDollarReminders && dollar) {
      const reminder = localizedDictValue(keyword.description, locale);
      if (reminder) reminders.push(reminder);
    }
    const label = localizedDictValue(keyword.displayWeb ?? keyword.name, locale);
    return label ? `[${label}]` : '';
  });
  if (reminders.length === 0) return rendered;
  return `${rendered.trimEnd()}${reminders.map((r) => ` (${r})`).join('')}`;
}

interface RenderedPart {
  isTrigger: boolean;
  raw: string;
  rendered: string;
}

function tryInsertInline(
  parts: readonly RenderedPart[],
  mutableRendered: string[],
  reminder: ReminderEntry,
  resolvedText: string,
  locale: string,
  kwMap: ReadonlyMap<string, KeywordEntry>,
): boolean {
  const insertion = ` (${resolvedText.trim()})`;
  if (reminder.concept) {
    for (let i = 0; i < parts.length; i++) {
      const raw = parts[i].raw;
      KEYWORD_TOKEN_RE.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = KEYWORD_TOKEN_RE.exec(raw)) !== null) {
        const tokenRef = match[2];
        if (!conceptMatchesKeyword(reminder.concept, tokenRef)) continue;
        const kw = kwMap.get(tokenRef);
        if (!kw) continue;
        const display = localizedDictValue(kw.displayWeb ?? kw.name, locale);
        if (!display) continue;
        const renderedToken = `[${display}]`;
        const idx = mutableRendered[i].indexOf(renderedToken);
        if (idx < 0) continue;
        const afterToken = idx + renderedToken.length;
        const remainder = mutableRendered[i].slice(afterToken).replace(/^[.,:;\s\u00a0]+/, '');
        const hasMoreParts = i < parts.length - 1;
        if (!parts[i].isTrigger && remainder.length === 0 && !hasMoreParts) continue;
        mutableRendered[i] = `${mutableRendered[i].slice(0, afterToken)}${insertion}${mutableRendered[i].slice(afterToken)}`;
        return true;
      }
    }
  }
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i].isTrigger) continue;
    const dashIdx = mutableRendered[i].lastIndexOf('—');
    if (dashIdx <= 0) continue;
    let insertAt = dashIdx;
    while (insertAt > 0 && /\s/.test(mutableRendered[i][insertAt - 1])) insertAt--;
    mutableRendered[i] = `${mutableRendered[i].slice(0, insertAt)}${insertion}${mutableRendered[i].slice(insertAt)}`;
    return true;
  }
  return false;
}

/**
 * Compose localized `mainEffect` and `echoEffect` maps from ability lines, mirroring
 * `CardApi/Cards/EffectText.cs` across `printed`, `beginner`, and `expert` reminder modes.
 */
export function composeEffectTexts(
  lines: readonly ComposableEffectLine[],
  keywords: readonly KeywordEntry[] = [],
  remindersCatalog: readonly ReminderEntry[] = [],
  mode: ReminderMode = 'printed',
  fragmentReminders: readonly FragmentReminderEntry[] = [],
): { mainEffect: Record<string, string>; echoEffect: Record<string, string> } {
  const kwMap = new Map(keywords.map((k) => [k.reference, k]));
  const remMap = new Map(remindersCatalog.map((r) => [r.id, r]));
  const fragRemMap = new Map<number, FragmentReminderEntry[]>();
  if (mode === 'beginner' && fragmentReminders.length > 0) {
    for (const link of fragmentReminders) {
      const list = fragRemMap.get(link.fragmentId);
      if (list) list.push(link);
      else fragRemMap.set(link.fragmentId, [link]);
    }
    for (const list of fragRemMap.values()) {
      list.sort((a, b) => a.order - b.order || a.reminderId.localeCompare(b.reminderId));
    }
  }

  const seenCardReminderIds = new Set<string>();
  const seenCardConcepts = new Set<string>();
  const selectLineReminders = (line: ComposableEffectLine): ReminderEntry[] => {
    if (mode === 'expert' || remMap.size === 0) return [];
    if (mode === 'printed') {
      return (line.reminders ?? [])
        .map((id) => remMap.get(id))
        .filter((r): r is ReminderEntry => !!r);
    }
    const partIds = [line.trigger?.id, line.condition?.id, line.output?.id].filter(
      (id): id is number => typeof id === 'number',
    );
    const out: ReminderEntry[] = [];
    for (const fid of partIds) {
      for (const link of fragRemMap.get(fid) ?? []) {
        const rem = remMap.get(link.reminderId);
        if (!rem || seenCardReminderIds.has(rem.id)) continue;
        seenCardReminderIds.add(rem.id);
        const concept = rem.concept ?? '';
        if (concept && concept !== 'TOUGH') {
          if (seenCardConcepts.has(concept)) continue;
          seenCardConcepts.add(concept);
        }
        out.push(rem);
      }
    }
    return out;
  };

  const includeLegacyDollar = mode === 'printed';
  const preparedLines = lines.map((line) => ({
    line,
    reminders: selectLineReminders(line),
  }));

  const joinLine = (line: ComposableEffectLine, lineReminders: readonly ReminderEntry[], loc: string): string => {
    const rawEntries: { isTrigger: boolean; raw: string }[] = [];
    const slots: { isTrigger: boolean; part: { text: Record<string, string> } | null }[] = [
      { isTrigger: true, part: line.trigger },
      { isTrigger: false, part: line.condition },
      { isTrigger: false, part: line.output },
    ];
    for (const s of slots) {
      if (!s.part) continue;
      const raw = localizedDictValue(s.part.text, loc);
      if (!isEmptySentinel(raw) && raw.trim().length > 0) {
        rawEntries.push({ isTrigger: s.isTrigger, raw });
      }
    }

    if (rawEntries.length === 0 && lineReminders.length === 0) return '';

    const renderedParts: RenderedPart[] = [];
    for (const entry of rawEntries) {
      const rendered = resolveEffectText(entry.raw, loc, kwMap, includeLegacyDollar);
      if (rendered.trim().length > 0) {
        renderedParts.push({ isTrigger: entry.isTrigger, raw: entry.raw, rendered });
      }
    }
    if (renderedParts.length === 0 && lineReminders.length === 0) return '';
    if (lineReminders.length === 0) {
      return renderedParts.map((p) => p.rendered).join(' ');
    }

    const placeholderVal = extractPlaceholderNumber(rawEntries.map((r) => r.raw));
    const mutableRendered = renderedParts.map((p) => p.rendered);
    const endTexts: string[] = [];

    for (const reminder of lineReminders) {
      const rawRem = localizedDictValue(reminder.text, loc);
      if (!rawRem.trim()) continue;
      const resolved = substitutePlaceholder(rawRem, placeholderVal);
      if (reminder.position === 'inline' && tryInsertInline(renderedParts, mutableRendered, reminder, resolved, loc, kwMap)) {
        continue;
      }
      endTexts.push(resolved.trim());
    }

    const lineText = mutableRendered.join(' ').trimEnd();
    if (endTexts.length === 0) return lineText;
    return lineText ? `${lineText} (${endTexts.join(' ')})` : `(${endTexts.join(' ')})`;
  };

  const mainEffect: Record<string, string> = {};
  const echoEffect: Record<string, string> = {};
  for (const loc of CARD_LOCALES) {
    const mainLines = preparedLines
      .filter((p) => p.line.slot === 'MAIN_EFFECT')
      .map((p) => joinLine(p.line, p.reminders, loc))
      .filter(Boolean);
    const echoLines = preparedLines
      .filter((p) => p.line.slot === 'ECHO_EFFECT')
      .map((p) => joinLine(p.line, p.reminders, loc))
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
