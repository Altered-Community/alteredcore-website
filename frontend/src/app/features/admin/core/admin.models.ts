export type AdminMoveDirection = 'up' | 'down';

export interface AdminUserInfo {
  id: number;
  username: string;
  email: string | null;
  isSuperAdmin: boolean;
}

export interface AdminGroupSummary {
  id: number;
  name: string;
  slug?: string;
  color: string;
  icon: string;
}

export interface AdminEffectiveCapabilities {
  canAccessAdmin: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canPublish: boolean;
  canDelete: boolean;
  canReadonlyAll: boolean;
  canPreview: boolean;
  sections: string[];
}

export interface AdminFeatureSectionMeta {
  section: string;
  featureId: string;
  featureName: string;
  featureActive: boolean;
  labelEn: string;
  labelFr: string;
  icon: string;
  hideInNav: boolean;
}

export interface AdminSession {
  user: AdminUserInfo;
  isTrueSuperAdmin: boolean;
  realGroup: AdminGroupSummary | null;
  effective: AdminEffectiveCapabilities;
  preview: {
    enabled: boolean;
    activeGroupId: number | null;
    activeGroupName: string | null;
    groups: AdminGroupSummary[];
  };
  flags: {
    maintenanceEnabled: boolean;
    translateEnabled: boolean;
    listmonkEnabled: boolean;
    listmonkUrl: string;
    cardApiDrivesFrontier: boolean;
    storeKcUserData: boolean;
  };
  activeFeatures: string[];
  featureAdminSections: AdminFeatureSectionMeta[];
}

export interface AdminPagedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/* ── Dashboard ── */
export interface AdminDashboardPendingNews {
  id: number;
  title: string;
  category: string | null;
  createdAt: string;
}

export interface AdminDashboardPendingProject {
  id: number;
  title: string;
  category: string | null;
  submittedBy: string | null;
  createdAt: string;
}

export interface AdminDashboardPendingBuilder {
  id: number;
  title: string;
  createdAt: string;
}

export interface AdminDashboardResponse {
  canViewDashboard: boolean;
  counts: {
    totalNews: number;
    publishedNews: number;
    newsCategories: number;
    totalUsers: number;
    kcUsers: number;
    adminUsers: number;
  };
  visits: {
    viewsToday: number;
    views7d: number;
    views30d: number;
    uniqueToday: number;
    unique7d: number;
    unique30d: number;
  };
  topPages: { page: string; total: number }[];
  chart: { date: string; label: string; views: number; uniques: number }[];
  pending: {
    news: AdminDashboardPendingNews[];
    projects: AdminDashboardPendingProject[];
    builders: AdminDashboardPendingBuilder[];
  };
}

/* ── News & Categories ── */
export interface AdminNewsListItem {
  id: number;
  slug: string | null;
  titleEn: string;
  titleFr: string;
  categoryId: number | null;
  categoryNameEn: string | null;
  isPublished: boolean;
  isPinned: boolean;
  publishedAt: string | null;
  createdAt: string;
}

export interface AdminNewsDetail {
  id: number;
  categoryId: number | null;
  slug: string | null;
  titleEn: string;
  titleFr: string;
  excerptEn: string | null;
  excerptFr: string | null;
  contentEn: string;
  contentFr: string;
  image: string | null;
  youtubeUrl: string | null;
  authors: string | null;
  translators: string | null;
  publishedAt: string;
  isPublished: boolean;
  isPinned: boolean;
}

export interface AdminNewsWritePayload {
  categoryId: number | null;
  titleEn: string;
  titleFr: string;
  excerptEn: string | null;
  excerptFr: string | null;
  contentEn: string;
  contentFr: string;
  image: string | null;
  youtubeUrl: string | null;
  authors: string | null;
  translators: string | null;
  publishedAt: string;
  isPublished: boolean;
}

export interface AdminNewsSaveResponse {
  item: AdminNewsDetail;
  failedImages: number;
}

export interface AdminNewsNewsletterResponse {
  news: { id: number; titleEn: string; titleFr: string; isPublished: boolean };
  canSave: boolean;
  listmonkEnabled: boolean;
  listmonkUrl: string;
  lists: { fr: number; en: number };
  previews: { fr: string; en: string };
}

export interface AdminNewsNewsletterSaveResponse {
  saved: { lang: 'fr' | 'en'; number: number; updated: boolean }[];
  errors: { lang: 'fr' | 'en'; error: string }[];
}

export interface AdminCategoryItem {
  id: number;
  nameEn: string;
  nameFr: string;
  slug: string;
  isHidden: boolean;
  sortOrder: number;
  newsCount?: number;
  projectCount?: number;
}

export interface AdminCategoryWritePayload {
  nameEn: string;
  nameFr: string;
  slug: string;
  isHidden: boolean;
}

/* ── RSS Feeds ── */
export interface AdminRssFeedItem {
  id: number;
  name: string;
  url: string;
  urlFr: string | null;
  categoryId: number | null;
  categoryName?: string | null;
  refreshMinutes: number;
  mapTitle: string;
  mapLink: string;
  mapDescription: string;
  mapImage: string;
  mapDate: string;
  isVisible: boolean;
  sortOrder: number;
  lastFetchedAt: string | null;
}

export interface AdminRssFeedWritePayload {
  name: string;
  url: string;
  urlFr: string | null;
  categoryId: number | null;
  refreshMinutes: number;
  mapTitle: string;
  mapLink: string;
  mapDescription: string;
  mapImage: string;
  mapDate: string;
  isVisible: boolean;
  sortOrder: number;
}

/* ── Homepage & Privacy ── */
export interface AdminBilingualHtml {
  contentEn: string;
  contentFr: string;
}

/* ── Pages (content-only, NO type='code') ── */
export interface AdminCustomPageItem {
  id: number;
  slug: string;
  type: 'content' | 'code';
  titleEn: string;
  titleFr: string;
  isVisible: boolean;
  sortOrder: number;
  updatedAt?: string;
}

export interface AdminFeaturePageItem {
  slug: string;
  titleEn: string;
  titleFr: string;
  featureId: string;
  featureName: string;
  featureIcon: string;
  featureActive: boolean;
  adminOnly: boolean;
  hidden: boolean;
}

export interface AdminCorePageItem {
  id: number;
  slug: string;
  titleEn: string;
  titleFr: string;
  isVisible: boolean;
  sortOrder: number;
  isCoreSpa: boolean;
}

export interface AdminPagesListResponse {
  customPages: AdminCustomPageItem[];
  featurePages: AdminFeaturePageItem[];
  corePages: AdminCorePageItem[];
}

export interface AdminPageDetail {
  id: number;
  slug: string;
  type: 'content' | 'code';
  titleEn: string;
  titleFr: string;
  contentEn: string;
  contentFr: string;
  isVisible: boolean;
  sortOrder: number;
  isCoreSpa: boolean;
}

export interface AdminPageWritePayload {
  slug: string;
  titleEn: string;
  titleFr: string;
  contentEn: string;
  contentFr: string;
  isVisible: boolean;
  sortOrder: number;
}

/* ── Media Library ── */
export interface AdminMediaFolder {
  name: string;
  count: number;
}

export interface AdminMediaFile {
  path: string;
  url: string;
  name: string;
  size: number;
}

/* ── Projects & Community Builders ── */
export interface AdminProjectItem {
  id: number;
  categoryId: number | null;
  categoryName?: string | null;
  title: string;
  description?: string | null;
  url: string;
  image: string | null;
  submittedBy: string | null;
  source: 'admin' | 'user';
  isApproved: boolean;
  isVisible: boolean;
  sortOrder: number;
  createdAt?: string;
}

export interface AdminProjectsListResponse extends AdminPagedResponse<AdminProjectItem> {
  pendingCount: number;
}

export interface AdminProjectWritePayload {
  categoryId: number | null;
  title: string;
  description: string | null;
  url: string;
  image: string | null;
  submittedBy: string | null;
  source: 'admin' | 'user';
  isApproved: boolean;
  isVisible: boolean;
  sortOrder: number;
}

export interface AdminCommunityBuilderItem {
  id: number;
  title: string;
  descEn?: string | null;
  descFr?: string | null;
  url: string;
  image: string | null;
  deckbuilderUrl?: string | null;
  deckbuilderLogo?: string | null;
  deckbuilderEnabled?: boolean;
  isVisible: boolean;
  sortOrder: number;
  createdAt?: string;
}

export interface AdminCommunityBuildersListResponse extends AdminPagedResponse<AdminCommunityBuilderItem> {
  featureActive: boolean;
}

export interface AdminCommunityBuilderWritePayload {
  title: string;
  descEn: string | null;
  descFr: string | null;
  url: string;
  image: string | null;
  deckbuilderUrl: string | null;
  deckbuilderLogo: string | null;
  deckbuilderEnabled: boolean;
  isVisible: boolean;
  sortOrder: number;
}

/* ── Chrome & Settings ── */
export interface AdminSiteSettings {
  siteName: string;
  defaultSiteName: string;
  cookieConsentEn: string;
  cookieConsentFr: string;
  metaDescriptionEn: string;
  metaDescriptionFr: string;
  defaultMetaDescriptionEn: string;
  defaultMetaDescriptionFr: string;
  ogImage: string;
  twitterHandle: string;
}

export interface AdminSiteSettingsWritePayload {
  siteName: string;
  cookieConsentEn: string;
  cookieConsentFr: string;
  metaDescriptionEn: string;
  metaDescriptionFr: string;
  ogImage: string;
  twitterHandle: string;
}

export interface AdminBanner {
  titleEn: string;
  titleFr: string;
  subtitleEn: string;
  subtitleFr: string;
  btnLabelEn: string;
  btnLabelFr: string;
  btnUrl: string;
  bgImage: string | null;
}

export type AdminAnnouncementColor =
  | 'primary'
  | 'secondary'
  | 'success'
  | 'danger'
  | 'warning'
  | 'info'
  | 'light'
  | 'dark';

export interface AdminAnnouncementItem {
  id: number;
  titleEn: string;
  titleFr: string;
  textEn: string;
  textFr: string;
  color: AdminAnnouncementColor;
  icon: string;
  linkUrl: string | null;
  linkTarget: '_self' | '_blank';
  linkLabelEn: string | null;
  linkLabelFr: string | null;
  isActive: boolean;
  sortOrder: number;
  createdAt?: string;
}

export interface AdminAnnouncementWritePayload {
  titleEn: string;
  titleFr: string;
  textEn: string;
  textFr: string;
  color: AdminAnnouncementColor;
  icon: string;
  sortOrder: number;
  linkUrl: string | null;
  linkTarget: '_self' | '_blank';
  linkLabelEn: string | null;
  linkLabelFr: string | null;
}

export interface AdminLogoState {
  logoPath: string | null;
  logoUrl: string | null;
}

export type AdminMenuItemType = 'link' | 'separator' | 'section_header';

export interface AdminNavItem {
  id: number;
  parentId: number | null;
  itemType: AdminMenuItemType;
  labelEn: string;
  labelFr: string;
  descriptionEn: string;
  descriptionFr: string;
  url: string;
  icon: string;
  sortOrder: number;
  isVisible: boolean;
  isIframe: boolean;
  isBlank: boolean;
  isFullwidth: boolean;
  hideLabel: boolean;
  isSidebarToggle: boolean;
  isSeparator: boolean;
  isSectionHeader: boolean;
  depth?: number;
}

export interface AdminNavWritePayload {
  parentId: number | null;
  itemType: AdminMenuItemType;
  labelEn: string;
  labelFr: string;
  descriptionEn: string;
  descriptionFr: string;
  url: string;
  icon: string;
  sortOrder: number;
  isVisible: boolean;
  isIframe: boolean;
  isBlank: boolean;
  isFullwidth: boolean;
  hideLabel: boolean;
}

export interface AdminSidebarItem {
  id: number;
  itemType: AdminMenuItemType;
  labelEn: string;
  labelFr: string;
  url: string;
  icon: string;
  sortOrder: number;
  isVisible: boolean;
  isSeparator: boolean;
  isSectionHeader: boolean;
  isBlank: boolean;
}

export interface AdminSidebarWritePayload {
  itemType: AdminMenuItemType;
  labelEn: string;
  labelFr: string;
  url: string;
  icon: string;
  sortOrder: number;
  isVisible: boolean;
  isBlank: boolean;
}

export interface AdminUserMenuItem {
  id: number;
  type: 'system' | 'link' | 'separator';
  systemKey: string | null;
  labelEn: string | null;
  labelFr: string | null;
  url: string | null;
  icon: string | null;
  sortOrder: number;
  isVisible: boolean;
  adminOnly: boolean;
}

export interface AdminUserMenuLinkPayload {
  type?: 'link' | 'separator';
  labelEn: string;
  labelFr: string;
  url: string;
  icon: string;
  sortOrder: number;
  adminOnly: boolean;
}

export interface AdminFooterLinkItem {
  id: number;
  labelEn: string;
  labelFr: string;
  url: string;
  icon: string | null;
  columnNum: 1 | 2 | 3 | 4;
  sortOrder: number;
}

export interface AdminFooterColumnData {
  num: 1 | 2 | 3 | 4;
  titleEn: string;
  titleFr: string;
  contentEn: string;
  contentFr: string;
  links: AdminFooterLinkItem[];
}

export interface AdminFooterResponse {
  tagline: { en: string; fr: string };
  legal: {
    rightsEn: string;
    rightsFr: string;
    fanLabelEn: string;
    fanLabelFr: string;
    unofficialEn: string;
    unofficialFr: string;
  };
  columns: AdminFooterColumnData[];
}

export interface AdminShortcodeParam {
  name: string;
  type: 'input' | 'selectbox' | 'checkbox';
  label: string;
  required?: boolean;
  default?: string | boolean;
  placeholder?: string;
  items?: { value: string; text: string }[];
}

export interface AdminShortcodeDef {
  tag: string;
  buttonId: string;
  label: string;
  description: string;
  mceIcon: string;
  params: AdminShortcodeParam[];
}

export interface AdminMaintenanceSettings {
  enabled: boolean;
  titleEn: string;
  titleFr: string;
  textEn: string;
  textFr: string;
}

/* ── Access & Features ── */
export interface AdminUserListItem {
  id: number;
  kcSub: string | null;
  email: string | null;
  username: string | null;
  isAdmin: boolean;
  adminUsername: string | null;
  langPref: string | null;
  groupId: number | null;
  groupName: string | null;
  groupColor: string | null;
  createdAt: string | null;
  isSelf: boolean;
  canEdit: boolean;
  canSetGroup: boolean;
  canDelete: boolean;
}

export interface AdminUsersListResponse extends AdminPagedResponse<AdminUserListItem> {
  groups: { id: number; name: string; color: string }[];
  assignableGroups: { id: number; name: string; color: string }[];
  isTrueSuperAdmin: boolean;
  storeKcUserData: boolean;
}

export interface AdminUserDetailResponse {
  item: {
    id: number;
    kcSub: string | null;
    email: string | null;
    username: string | null;
    isAdmin: boolean;
    adminUsername: string | null;
    langPref: string;
    groupId: number | null;
  };
  kcDataLocked: boolean;
  showAdminCreds: boolean;
  isSelf: boolean;
  assignableGroups: { id: number; name: string; color: string }[];
}

export interface AdminUserWritePayload {
  username?: string;
  email?: string;
  langPref: string;
  isAdmin?: boolean;
  groupId: number | null;
  adminUsername?: string;
  password?: string;
  confirmPassword?: string;
}

export interface AdminGroupListItem {
  id: number;
  name: string;
  slug: string;
  color: string;
  icon: string;
  canAccessAdmin: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canPublish: boolean;
  canDelete: boolean;
  canReadonlyAll: boolean;
  canPreview: boolean;
  sectionCount: number;
  userCount: number;
  canManage: boolean;
}

export interface AdminGroupSchemaResponse {
  coreSections: { key: string; label: string; grantable: boolean }[];
  featureGroups: {
    featureId: string;
    name: string;
    icon: string;
    active: boolean;
    sections: { key: string; labelEn: string; labelFr: string; grantable: boolean }[];
  }[];
  grantableCapabilities: {
    canAccessAdmin: boolean;
    canCreate: boolean;
    canEdit: boolean;
    canPublish: boolean;
    canDelete: boolean;
    canReadonlyAll: boolean;
    canPreview: boolean;
  };
}

export interface AdminGroupDetail {
  id: number;
  name: string;
  slug: string;
  color: string;
  icon: string;
  canAccessAdmin: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canPublish: boolean;
  canDelete: boolean;
  canReadonlyAll: boolean;
  canPreview: boolean;
  sections: string[];
}

export interface AdminGroupWritePayload {
  name: string;
  color: string;
  icon: string;
  canAccessAdmin: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canPublish: boolean;
  canDelete: boolean;
  canReadonlyAll: boolean;
  canPreview: boolean;
  sections: string[];
}

export interface AdminFeatureListItem {
  id: string;
  name: string;
  descriptionEn: string;
  descriptionFr: string;
  icon: string;
  core: boolean;
  active: boolean;
  pages: { slug: string; titleEn: string; titleFr: string; adminOnly: boolean; hidden: boolean }[];
  apiCount: number;
  services: { id: string; label: string; ok: boolean; optional: boolean }[];
  adminSections: { section: string; labelEn: string; labelFr: string; icon: string; accessible: boolean }[];
}

export interface AdminFeaturesListResponse {
  activeCount: number;
  totalCount: number;
  items: AdminFeatureListItem[];
}

/* ── Feature Admin ── */
export interface AdminCardsJsonResponse {
  availableFiles: string[];
  selectedFile: string;
  content: string;
  sizeBytes: number;
  modifiedAt: string | null;
  featureActive: boolean;
}

export interface AdminUniquesFormatResponse {
  current: string;
  isDefault: boolean;
  cardApiDrives: boolean;
  deckApiMaintenanceConfigured: boolean;
  manifestUrl: string | null;
  manifest: { id: string; name: string; version: number | null }[] | null;
  inManifest: boolean;
  featureActive: boolean;
}

export interface AdminFrontierSeason {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  color: string;
}

export interface AdminEventBrand {
  id: string;
  name: string;
  matchName: string;
  matchSeries: string;
  source: 'all' | 'bga' | 'physical';
  showEveryWeekday: boolean;
  logoUrl: string;
}

export interface AdminEventsSettingsResponse {
  featureActive: boolean;
  apiKeyConfigured: boolean;
  bga: {
    count: number;
    exportedAt: string | null;
    uploadedAt: string | null;
    formatOptions: string[];
    deckOptions: string[];
    paceOptions: string[];
  };
  frontierSeasons: AdminFrontierSeason[];
  frontierLogoUrl: string;
  frontierLogoCustom: boolean;
  eventBrands: AdminEventBrand[];
}

export interface AdminBgaTournamentAddPayload {
  id: string;
  name: string;
  series: string;
  startDate: string;
  startTime: string;
  tournamentFormat: string;
  deckFormat: string;
  gameMode: string;
  gamePace: string;
  allowUndo: '' | '1' | '0';
  playersMax: number | null;
  url: string;
}

export interface AdminTournamentModeBadge {
  key: string;
  label: string;
  color: string;
}

export interface AdminTournamentListItem {
  tournamentId: string;
  tournamentName: string;
  totalGames: number;
  mode: AdminTournamentModeBadge;
  lastGameAt: string | null;
}

export interface AdminTournamentsListResponse {
  configured: boolean;
  featureActive: boolean;
  error?: string | null;
  modes: AdminTournamentModeBadge[];
  items: AdminTournamentListItem[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface AdminTournamentStanding {
  id: string;
  name: string;
  hero: string | null;
  faction: string | null;
  wins: number;
  losses: number;
  gamesPlayed: number;
  adminWinsAdjustment: number;
  adminLossesAdjustment: number;
  adminAdjustmentNote: string | null;
}

export interface AdminTournamentRankingResponse {
  tournamentId: string;
  tournamentName: string;
  featureActive: boolean;
  standings: AdminTournamentStanding[];
}

export interface AdminTournamentSettingsResponse {
  apiUrl: string;
  apiUrlManagedByConfig: boolean;
  apiKeyConfigured: boolean;
  apiKeyManagedByConfig: boolean;
  featureActive: boolean;
}

export interface AdminDeckVoteDeck {
  id: string;
  faction: string;
  hero: string;
  author: string;
  difficulty: string;
  archetype: string;
  url: string;
  active: boolean;
  placed: number;
  points: number;
  mean: number | null;
  frustrating: number;
  share: number | null;
}

export interface AdminDeckVoteResponse {
  featureActive: boolean;
  state: 'before' | 'open' | 'closed' | string;
  opensAt: string;
  closesAt: string;
  voters: number;
  factions: { faction: string; decks: AdminDeckVoteDeck[] }[];
}
