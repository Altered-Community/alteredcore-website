export const CARD_LOCALES = ['en_US', 'fr_FR', 'es_ES', 'de_DE', 'it_IT'] as const;
export type CardLocale = (typeof CARD_LOCALES)[number];

export const PREVIEW_LANGS = ['en', 'fr', 'es', 'de', 'it'] as const;
export type PreviewLang = (typeof PREVIEW_LANGS)[number];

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
  canDelete?: boolean;
}

/** CardApi's `DELETE /api/admin/{resource}/{key}` routes. */
export type DeletableResource = 'prints' | 'families' | 'sets' | 'artists' | 'organizations';

export interface DeletionResult {
  entityType: string;
  entityKey: string;
  dryRun: boolean;
  prints: string[];
  hasPublicPrints: boolean;
  batchId: string | null;
}

export interface DeletionDependency {
  entityType: string;
  entityKey: string;
  detail: string;
}

export interface AdminContext {
  configured: boolean;
  lang: 'en' | 'fr';
  actor: string;
  actorId: string;
  cdnUrl: string;
  communityCdnUrl: string;
  cardsDataRepoUrl?: string;
  /** @deprecated Removed from `/api/card-referential/context`; use `ALTERED_CORE.csrf` instead. */
  csrf?: string;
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

export interface SearchIndexLiveSync {
  enabled: boolean;
  requestedAt?: string | null;
  completedAt?: string | null;
  pendingSince?: string | null;
  pending?: boolean;
  attempts?: number;
  maxAttempts?: number;
  nextRetryAt?: string | null;
  lastError?: string | null;
  lastSucceededAt?: string | null;
}

export interface SearchIndexListResponse {
  archiveUrl?: string | null;
  nonUniqueArchiveUrl?: string | null;
  liveSync?: SearchIndexLiveSync | null;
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
  /** Gold zones set by hand, by locale: the line's text with `#…#` marks. A missing locale is automatic. */
  gold?: Record<string, string> | null;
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
  locale?: string | null;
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
  gold?: Record<string, string> | null;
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

/**
 * UI display lookup: prefers `fr_FR` for `fr` UI (or `en_US` for `en` UI), then `en_US`,
 * then the first available value. Do NOT use for card effect composition — use
 * `localizedDictValue()` from `./effect-text` instead.
 */
export function localizedValue(dict: Record<string, string> | undefined | null, uiLang: 'en' | 'fr'): string {
  if (!dict) return '';
  const primary = uiLang === 'fr' ? 'fr_FR' : 'en_US';
  return dict[primary] || dict['en_US'] || Object.values(dict)[0] || '';
}

/**
 * Localizes a history action/change target label using `cardFamilyName` in the active UI language,
 * preserving CardApi's entity format (`Name (#id)`, `Name · REF`, `Lore · Name`, `Ruling · Name`)
 * and falling back to `targetLabel` for non-card entities or when no localized family name is present.
 */
export function localizedTargetLabel(
  item: {
    targetLabel: string;
    primaryChangeId?: number | null;
    cardFamilyName?: Record<string, string> | null;
    cardFamilyId?: number | null;
    printReference?: string | null;
    entityType?: string;
    entityKey?: string;
    changes?: readonly { id?: number; entityType: string; entityKey: string }[];
  },
  uiLang: 'en' | 'fr',
): string {
  const name = localizedValue(item.cardFamilyName, uiLang).trim();
  if (!name) return item.targetLabel;

  const primary =
    (item.primaryChangeId != null ? item.changes?.find((c) => c.id === item.primaryChangeId) : undefined) ??
    item.changes?.find((c) => c.entityType === 'card_family') ??
    item.changes?.find((c) => c.entityType === 'print' || c.entityType === 'unique_print') ??
    item.changes?.[0];
  const entityType = item.entityType ?? primary?.entityType;
  const entityKey = item.entityKey ?? primary?.entityKey;

  if (entityType === 'card_family') {
    const id = entityKey || (item.cardFamilyId != null ? String(item.cardFamilyId) : '');
    return id ? `${name} (#${id})` : name;
  }
  if (entityType === 'lore_story') {
    return `Lore · ${name}`;
  }
  if (entityType === 'ruling') {
    return `Ruling · ${name}`;
  }
  if (item.printReference) {
    return `${name} · ${item.printReference}`;
  }
  if (
    (entityType === 'print' || entityType === 'unique_print' || entityType === 'print_effects') &&
    entityKey
  ) {
    return `${name} · ${entityKey}`;
  }
  return name;
}

export function isFanReference(reference: string | null | undefined): boolean {
  return !!reference && reference.toUpperCase().startsWith('FAN_');
}

export function isAltReference(reference: string | null | undefined): boolean {
  return !!reference && reference.toUpperCase().startsWith('ALT_');
}

function isKnownCardReference(parts: readonly string[]): boolean {
  return parts.length > 0 && /^(?:ALT|FAN)$/i.test(parts[0]);
}

export function raritySegmentOf(reference: string): string {
  const parts = reference.split('_');
  return isKnownCardReference(parts) && parts.length >= 6 ? parts[5] : '';
}

export function familyNumberOf(reference: string): string {
  const parts = reference.split('_');
  return isKnownCardReference(parts) && parts.length >= 5 ? parts[4] : '';
}

export function printShortLabel(p: Pick<CardPrint, 'setReference' | 'productReference' | 'factionReference' | 'rarityReference' | 'reference'>): string {
  const seg = raritySegmentOf(p.reference);
  return `${p.setReference} · ${p.productReference} · ${p.factionReference} · ${seg || p.rarityReference}`;
}

export {
  composeEffectTexts,
  localizedDictValue,
  resolveEffectText,
  type ComposableEffectLine,
} from './effect-text';
