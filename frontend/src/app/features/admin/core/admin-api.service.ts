import { Service, inject } from '@angular/core';
import { AdminAccessApi } from './admin-access-api.service';
import { AdminChromeApi } from './admin-chrome-api.service';
import { AdminCommunityApi } from './admin-community-api.service';
import { AdminContentApi } from './admin-content-api.service';
import { AdminFeatureApi } from './admin-feature-api.service';
import type {
  AdminAnnouncementItem,
  AdminAnnouncementWritePayload,
  AdminBanner,
  AdminBgaTournamentAddPayload,
  AdminBilingualHtml,
  AdminCardsJsonResponse,
  AdminCategoryItem,
  AdminCategoryWritePayload,
  AdminCommunityBuilderItem,
  AdminCommunityBuildersListResponse,
  AdminCommunityBuilderWritePayload,
  AdminDashboardResponse,
  AdminDeckVoteResponse,
  AdminEventBrand,
  AdminEventsSettingsResponse,
  AdminFeaturesListResponse,
  AdminFooterLinkItem,
  AdminFooterResponse,
  AdminFrontierSeason,
  AdminGroupDetail,
  AdminGroupListItem,
  AdminGroupSchemaResponse,
  AdminGroupWritePayload,
  AdminLogoState,
  AdminMaintenanceSettings,
  AdminMediaFile,
  AdminMediaFolder,
  AdminMoveDirection,
  AdminNavItem,
  AdminNavWritePayload,
  AdminNewsDetail,
  AdminNewsListItem,
  AdminNewsNewsletterResponse,
  AdminNewsNewsletterSaveResponse,
  AdminNewsSaveResponse,
  AdminNewsWritePayload,
  AdminPageDetail,
  AdminPagedResponse,
  AdminPagesListResponse,
  AdminPageWritePayload,
  AdminProjectItem,
  AdminProjectsListResponse,
  AdminProjectWritePayload,
  AdminRssFeedItem,
  AdminRssFeedWritePayload,
  AdminSession,
  AdminShortcodeDef,
  AdminSidebarItem,
  AdminSidebarWritePayload,
  AdminSiteSettings,
  AdminSiteSettingsWritePayload,
  AdminTournamentRankingResponse,
  AdminTournamentSettingsResponse,
  AdminTournamentsListResponse,
  AdminUniquesFormatResponse,
  AdminUserDetailResponse,
  AdminUserMenuItem,
  AdminUserMenuLinkPayload,
  AdminUsersListResponse,
  AdminUserWritePayload,
} from './admin.models';

export { AdminAccessApi } from './admin-access-api.service';
export { AdminChromeApi } from './admin-chrome-api.service';
export { AdminCommunityApi } from './admin-community-api.service';
export { AdminContentApi } from './admin-content-api.service';
export { AdminCrudClient, createAdminItemResource } from './admin-crud.helper';
export type { AdminItemResource, AdminQueryParams } from './admin-crud.helper';
export { AdminFeatureApi } from './admin-feature-api.service';

/**
 * Backwards-compatible facade delegating to the 5 domain-scoped admin API clients:
 * `AdminAccessApi`, `AdminContentApi`, `AdminCommunityApi`, `AdminChromeApi`, `AdminFeatureApi`.
 */
@Service()
export class AdminApiService {
  readonly access = inject(AdminAccessApi);
  readonly content = inject(AdminContentApi);
  readonly community = inject(AdminCommunityApi);
  readonly chrome = inject(AdminChromeApi);
  readonly features = inject(AdminFeatureApi);

  /* ── Session, Dashboard & Preview ── */
  getSession(): Promise<AdminSession> {
    return this.access.getSession();
  }
  setPreviewGroup(groupId: number | null): Promise<AdminSession> {
    return this.access.setPreviewGroup(groupId);
  }
  getDashboard(): Promise<AdminDashboardResponse> {
    return this.access.getDashboard();
  }

  /* ── News ── */
  listNews(query: { q?: string; date?: string; page?: number; pageSize?: number }): Promise<AdminPagedResponse<AdminNewsListItem>> {
    return this.content.listNews(query);
  }
  getNews(id: number): Promise<{ item: AdminNewsDetail }> {
    return this.content.getNews(id);
  }
  createNews(payload: AdminNewsWritePayload): Promise<AdminNewsSaveResponse> {
    return this.content.createNews(payload);
  }
  updateNews(id: number, payload: AdminNewsWritePayload): Promise<AdminNewsSaveResponse> {
    return this.content.updateNews(id, payload);
  }
  toggleNewsPin(id: number): Promise<{ id: number; isPinned: boolean }> {
    return this.content.toggleNewsPin(id);
  }
  deleteNews(id: number): Promise<{ ok: boolean }> {
    return this.content.deleteNews(id);
  }
  getNewsNewsletter(id: number): Promise<AdminNewsNewsletterResponse> {
    return this.content.getNewsNewsletter(id);
  }
  saveNewsNewsletter(id: number, langs: ('fr' | 'en')[]): Promise<AdminNewsNewsletterSaveResponse> {
    return this.content.saveNewsNewsletter(id, langs);
  }
  translateHtml(content: string, source: 'en' | 'fr', target: 'en' | 'fr'): Promise<{ translated: string }> {
    return this.content.translateHtml(content, source, target);
  }

  /* ── News Categories ── */
  listCategories(): Promise<{ items: AdminCategoryItem[] }> {
    return this.content.listCategories();
  }
  getCategory(id: number): Promise<{ item: AdminCategoryItem }> {
    return this.content.getCategory(id);
  }
  createCategory(payload: AdminCategoryWritePayload): Promise<{ item: AdminCategoryItem }> {
    return this.content.createCategory(payload);
  }
  updateCategory(id: number, payload: AdminCategoryWritePayload): Promise<{ item: AdminCategoryItem }> {
    return this.content.updateCategory(id, payload);
  }
  moveCategory(id: number, direction: AdminMoveDirection): Promise<{ ok: boolean }> {
    return this.content.moveCategory(id, direction);
  }
  deleteCategory(id: number): Promise<{ ok: boolean }> {
    return this.content.deleteCategory(id);
  }

  /* ── RSS Feeds ── */
  listRssFeeds(): Promise<{ items: AdminRssFeedItem[] }> {
    return this.content.listRssFeeds();
  }
  getRssFeed(id: number): Promise<{ item: AdminRssFeedItem }> {
    return this.content.getRssFeed(id);
  }
  createRssFeed(payload: AdminRssFeedWritePayload): Promise<{ item: AdminRssFeedItem }> {
    return this.content.createRssFeed(payload);
  }
  updateRssFeed(id: number, payload: AdminRssFeedWritePayload): Promise<{ item: AdminRssFeedItem }> {
    return this.content.updateRssFeed(id, payload);
  }
  toggleRssFeed(id: number): Promise<{ id: number; isVisible: boolean }> {
    return this.content.toggleRssFeed(id);
  }
  moveRssFeed(id: number, direction: AdminMoveDirection): Promise<{ ok: boolean }> {
    return this.content.moveRssFeed(id, direction);
  }
  refreshRssFeed(id: number): Promise<{ ok: boolean; lastFetchedAt?: string }> {
    return this.content.refreshRssFeed(id);
  }
  deleteRssFeed(id: number): Promise<{ ok: boolean }> {
    return this.content.deleteRssFeed(id);
  }

  /* ── Homepage & Pages ── */
  getHomepage(): Promise<AdminBilingualHtml> {
    return this.content.getHomepage();
  }
  saveHomepage(payload: AdminBilingualHtml): Promise<AdminBilingualHtml> {
    return this.content.saveHomepage(payload);
  }
  listPages(query: { q?: string; status?: string }): Promise<AdminPagesListResponse> {
    return this.content.listPages(query);
  }
  getPage(id: number): Promise<{ item: AdminPageDetail }> {
    return this.content.getPage(id);
  }
  createPage(payload: AdminPageWritePayload): Promise<{ item: AdminPageDetail }> {
    return this.content.createPage(payload);
  }
  updatePage(id: number, payload: AdminPageWritePayload): Promise<{ item: AdminPageDetail }> {
    return this.content.updatePage(id, payload);
  }
  togglePageVisible(id: number): Promise<{ id: number; isVisible: boolean }> {
    return this.content.togglePageVisible(id);
  }
  toggleFeaturePageVisibility(slug: string): Promise<{ slug: string; hidden: boolean }> {
    return this.content.toggleFeaturePageVisibility(slug);
  }
  deletePage(id: number): Promise<{ ok: boolean }> {
    return this.content.deletePage(id);
  }

  /* ── Media Library ── */
  listMediaFolders(): Promise<{ folders: AdminMediaFolder[] }> {
    return this.content.listMediaFolders();
  }
  createMediaFolder(folder: string): Promise<{ folder: string }> {
    return this.content.createMediaFolder(folder);
  }
  listMediaFiles(folder: string): Promise<{ folder: string; images: AdminMediaFile[] }> {
    return this.content.listMediaFiles(folder);
  }
  uploadMediaFile(folder: string, file: File): Promise<AdminMediaFile> {
    return this.content.uploadMediaFile(folder, file);
  }
  deleteMediaFile(folder: string, file: string): Promise<{ ok: boolean }> {
    return this.content.deleteMediaFile(folder, file);
  }
  editorUploadUrl(): string {
    return this.content.editorUploadUrl();
  }
  uploadEditorImage(blob: Blob, filename: string): Promise<{ location: string }> {
    return this.content.uploadEditorImage(blob, filename);
  }

  /* ── Projects, Project Categories & Community Builders ── */
  listProjects(query: {
    q?: string;
    source?: string;
    status?: string;
    cat?: string;
    page?: number;
    pageSize?: number;
  }): Promise<AdminProjectsListResponse> {
    return this.community.listProjects(query);
  }
  getProject(id: number): Promise<{ item: AdminProjectItem }> {
    return this.community.getProject(id);
  }
  createProject(payload: AdminProjectWritePayload): Promise<{ item: AdminProjectItem }> {
    return this.community.createProject(payload);
  }
  updateProject(id: number, payload: AdminProjectWritePayload): Promise<{ item: AdminProjectItem }> {
    return this.community.updateProject(id, payload);
  }
  toggleProjectVisible(id: number): Promise<{ id: number; isVisible: boolean }> {
    return this.community.toggleProjectVisible(id);
  }
  toggleProjectApproved(id: number): Promise<{ id: number; isApproved: boolean; isVisible: boolean }> {
    return this.community.toggleProjectApproved(id);
  }
  moveProject(id: number, direction: AdminMoveDirection): Promise<{ ok: boolean }> {
    return this.community.moveProject(id, direction);
  }
  deleteProject(id: number): Promise<{ ok: boolean }> {
    return this.community.deleteProject(id);
  }
  listProjectCategories(): Promise<{ items: AdminCategoryItem[] }> {
    return this.community.listProjectCategories();
  }
  getProjectCategory(id: number): Promise<{ item: AdminCategoryItem }> {
    return this.community.getProjectCategory(id);
  }
  createProjectCategory(payload: AdminCategoryWritePayload): Promise<{ item: AdminCategoryItem }> {
    return this.community.createProjectCategory(payload);
  }
  updateProjectCategory(id: number, payload: AdminCategoryWritePayload): Promise<{ item: AdminCategoryItem }> {
    return this.community.updateProjectCategory(id, payload);
  }
  moveProjectCategory(id: number, direction: AdminMoveDirection): Promise<{ ok: boolean }> {
    return this.community.moveProjectCategory(id, direction);
  }
  deleteProjectCategory(id: number): Promise<{ ok: boolean }> {
    return this.community.deleteProjectCategory(id);
  }
  listCommunityBuilders(query: { q?: string; page?: number; pageSize?: number }): Promise<AdminCommunityBuildersListResponse> {
    return this.community.listCommunityBuilders(query);
  }
  getCommunityBuilder(id: number): Promise<{ item: AdminCommunityBuilderItem }> {
    return this.community.getCommunityBuilder(id);
  }
  createCommunityBuilder(payload: AdminCommunityBuilderWritePayload): Promise<{ item: AdminCommunityBuilderItem }> {
    return this.community.createCommunityBuilder(payload);
  }
  updateCommunityBuilder(id: number, payload: AdminCommunityBuilderWritePayload): Promise<{ item: AdminCommunityBuilderItem }> {
    return this.community.updateCommunityBuilder(id, payload);
  }
  toggleCommunityBuilderVisible(id: number): Promise<{ id: number; isVisible: boolean }> {
    return this.community.toggleCommunityBuilderVisible(id);
  }
  moveCommunityBuilder(id: number, direction: AdminMoveDirection): Promise<{ ok: boolean }> {
    return this.community.moveCommunityBuilder(id, direction);
  }
  deleteCommunityBuilder(id: number): Promise<{ ok: boolean }> {
    return this.community.deleteCommunityBuilder(id);
  }

  /* ── Chrome & Settings ── */
  getSettings(): Promise<AdminSiteSettings> {
    return this.chrome.getSettings();
  }
  saveSettings(payload: AdminSiteSettingsWritePayload): Promise<AdminSiteSettings> {
    return this.chrome.saveSettings(payload);
  }
  getBanner(): Promise<AdminBanner> {
    return this.chrome.getBanner();
  }
  saveBanner(payload: AdminBanner): Promise<AdminBanner> {
    return this.chrome.saveBanner(payload);
  }
  listAnnouncements(): Promise<{ items: AdminAnnouncementItem[] }> {
    return this.chrome.listAnnouncements();
  }
  getAnnouncement(id: number): Promise<{ item: AdminAnnouncementItem }> {
    return this.chrome.getAnnouncement(id);
  }
  createAnnouncement(payload: AdminAnnouncementWritePayload): Promise<{ item: AdminAnnouncementItem }> {
    return this.chrome.createAnnouncement(payload);
  }
  updateAnnouncement(id: number, payload: AdminAnnouncementWritePayload): Promise<{ item: AdminAnnouncementItem }> {
    return this.chrome.updateAnnouncement(id, payload);
  }
  toggleAnnouncementActive(id: number): Promise<{ id: number; isActive: boolean }> {
    return this.chrome.toggleAnnouncementActive(id);
  }
  deleteAnnouncement(id: number): Promise<{ ok: boolean }> {
    return this.chrome.deleteAnnouncement(id);
  }
  getLogo(): Promise<AdminLogoState> {
    return this.chrome.getLogo();
  }
  saveLogo(logoPath: string): Promise<AdminLogoState> {
    return this.chrome.saveLogo(logoPath);
  }
  deleteLogo(): Promise<{ ok: boolean }> {
    return this.chrome.deleteLogo();
  }
  listNavItems(): Promise<{ items: AdminNavItem[] }> {
    return this.chrome.listNavItems();
  }
  getNavItem(id: number): Promise<{ item: AdminNavItem }> {
    return this.chrome.getNavItem(id);
  }
  createNavItem(payload: AdminNavWritePayload): Promise<{ item: AdminNavItem }> {
    return this.chrome.createNavItem(payload);
  }
  updateNavItem(id: number, payload: AdminNavWritePayload): Promise<{ item: AdminNavItem }> {
    return this.chrome.updateNavItem(id, payload);
  }
  toggleNavItem(id: number): Promise<{ id: number; isVisible: boolean }> {
    return this.chrome.toggleNavItem(id);
  }
  moveNavItem(id: number, direction: AdminMoveDirection): Promise<{ ok: boolean }> {
    return this.chrome.moveNavItem(id, direction);
  }
  deleteNavItem(id: number): Promise<{ ok: boolean }> {
    return this.chrome.deleteNavItem(id);
  }
  listSidebarItems(): Promise<{ items: AdminSidebarItem[] }> {
    return this.chrome.listSidebarItems();
  }
  getSidebarItem(id: number): Promise<{ item: AdminSidebarItem }> {
    return this.chrome.getSidebarItem(id);
  }
  createSidebarItem(payload: AdminSidebarWritePayload): Promise<{ item: AdminSidebarItem }> {
    return this.chrome.createSidebarItem(payload);
  }
  updateSidebarItem(id: number, payload: AdminSidebarWritePayload): Promise<{ item: AdminSidebarItem }> {
    return this.chrome.updateSidebarItem(id, payload);
  }
  toggleSidebarItem(id: number): Promise<{ id: number; isVisible: boolean }> {
    return this.chrome.toggleSidebarItem(id);
  }
  moveSidebarItem(id: number, direction: AdminMoveDirection): Promise<{ ok: boolean }> {
    return this.chrome.moveSidebarItem(id, direction);
  }
  deleteSidebarItem(id: number): Promise<{ ok: boolean }> {
    return this.chrome.deleteSidebarItem(id);
  }
  listUserMenuItems(): Promise<{ items: AdminUserMenuItem[] }> {
    return this.chrome.listUserMenuItems();
  }
  getUserMenuItem(id: number): Promise<{ item: AdminUserMenuItem }> {
    return this.chrome.getUserMenuItem(id);
  }
  createUserMenuLink(payload: AdminUserMenuLinkPayload): Promise<{ item: AdminUserMenuItem }> {
    return this.chrome.createUserMenuLink(payload);
  }
  addUserMenuSeparator(): Promise<{ item: AdminUserMenuItem }> {
    return this.chrome.addUserMenuSeparator();
  }
  updateUserMenuLink(id: number, payload: AdminUserMenuLinkPayload): Promise<{ item: AdminUserMenuItem }> {
    return this.chrome.updateUserMenuLink(id, payload);
  }
  toggleUserMenuItem(id: number): Promise<{ id: number; isVisible: boolean }> {
    return this.chrome.toggleUserMenuItem(id);
  }
  moveUserMenuItem(id: number, direction: AdminMoveDirection): Promise<{ ok: boolean }> {
    return this.chrome.moveUserMenuItem(id, direction);
  }
  deleteUserMenuItem(id: number): Promise<{ ok: boolean }> {
    return this.chrome.deleteUserMenuItem(id);
  }
  getFooter(): Promise<AdminFooterResponse> {
    return this.chrome.getFooter();
  }
  saveFooterTagline(en: string, fr: string): Promise<{ ok: boolean }> {
    return this.chrome.saveFooterTagline(en, fr);
  }
  saveFooterLegal(payload: AdminFooterResponse['legal']): Promise<{ ok: boolean }> {
    return this.chrome.saveFooterLegal(payload);
  }
  saveFooterColumnTitles(columns: { num: 1 | 2 | 3 | 4; titleEn: string; titleFr: string }[]): Promise<{ ok: boolean }> {
    return this.chrome.saveFooterColumnTitles(columns);
  }
  saveFooterColumnContent(columns: { num: 1 | 2 | 3 | 4; contentEn: string; contentFr: string }[]): Promise<{ ok: boolean }> {
    return this.chrome.saveFooterColumnContent(columns);
  }
  createFooterLink(payload: Omit<AdminFooterLinkItem, 'id'>): Promise<{ item: AdminFooterLinkItem }> {
    return this.chrome.createFooterLink(payload);
  }
  updateFooterLink(id: number, payload: Omit<AdminFooterLinkItem, 'id'>): Promise<{ item: AdminFooterLinkItem }> {
    return this.chrome.updateFooterLink(id, payload);
  }
  moveFooterLink(id: number, direction: AdminMoveDirection): Promise<{ ok: boolean }> {
    return this.chrome.moveFooterLink(id, direction);
  }
  deleteFooterLink(id: number): Promise<{ ok: boolean }> {
    return this.chrome.deleteFooterLink(id);
  }
  getPrivacy(): Promise<AdminBilingualHtml> {
    return this.chrome.getPrivacy();
  }
  savePrivacy(payload: AdminBilingualHtml): Promise<AdminBilingualHtml> {
    return this.chrome.savePrivacy(payload);
  }
  listShortcodes(): Promise<{ shortcodes: AdminShortcodeDef[] }> {
    return this.chrome.listShortcodes();
  }
  getShortcode(tag: string): Promise<{ item: AdminShortcodeDef }> {
    return this.chrome.getShortcode(tag);
  }
  createShortcode(payload: AdminShortcodeDef): Promise<{ item: AdminShortcodeDef }> {
    return this.chrome.createShortcode(payload);
  }
  updateShortcode(tag: string, payload: AdminShortcodeDef): Promise<{ item: AdminShortcodeDef }> {
    return this.chrome.updateShortcode(tag, payload);
  }
  deleteShortcode(tag: string): Promise<{ ok: boolean }> {
    return this.chrome.deleteShortcode(tag);
  }
  getMaintenance(): Promise<AdminMaintenanceSettings> {
    return this.chrome.getMaintenance();
  }
  saveMaintenance(payload: AdminMaintenanceSettings): Promise<AdminMaintenanceSettings> {
    return this.chrome.saveMaintenance(payload);
  }

  /* ── Access & Features ── */
  listUsers(query: { q?: string; group?: string; page?: number; pageSize?: number }): Promise<AdminUsersListResponse> {
    return this.access.listUsers(query);
  }
  getUser(id: number): Promise<AdminUserDetailResponse> {
    return this.access.getUser(id);
  }
  createUser(payload: AdminUserWritePayload): Promise<{ id: number }> {
    return this.access.createUser(payload);
  }
  updateUser(id: number, payload: AdminUserWritePayload): Promise<{ ok: boolean }> {
    return this.access.updateUser(id, payload);
  }
  setUserGroup(id: number, groupId: number | null): Promise<{ id: number; groupId: number | null }> {
    return this.access.setUserGroup(id, groupId);
  }
  deleteUser(id: number): Promise<{ ok: boolean }> {
    return this.access.deleteUser(id);
  }
  forceLogoutAllUsers(): Promise<{ ok: boolean }> {
    return this.access.forceLogoutAllUsers();
  }
  listGroups(): Promise<{ items: AdminGroupListItem[]; isTrueSuperAdmin: boolean }> {
    return this.access.listGroups();
  }
  getGroupSchema(): Promise<AdminGroupSchemaResponse> {
    return this.access.getGroupSchema();
  }
  getGroup(id: number): Promise<{ item: AdminGroupDetail; isOwnGroup: boolean }> {
    return this.access.getGroup(id);
  }
  createGroup(payload: AdminGroupWritePayload): Promise<{ item: AdminGroupDetail }> {
    return this.access.createGroup(payload);
  }
  updateGroup(id: number, payload: AdminGroupWritePayload): Promise<{ item: AdminGroupDetail }> {
    return this.access.updateGroup(id, payload);
  }
  deleteGroup(id: number): Promise<{ ok: boolean }> {
    return this.access.deleteGroup(id);
  }
  listFeatures(query: { q?: string; status?: string }): Promise<AdminFeaturesListResponse> {
    return this.access.listFeatures(query);
  }
  setFeatureActive(featureId: string, active: boolean): Promise<{ id: string; active: boolean }> {
    return this.access.setFeatureActive(featureId, active);
  }

  /* ── Feature Admin ── */
  getCardsJson(file?: string): Promise<AdminCardsJsonResponse> {
    return this.features.getCardsJson(file);
  }
  saveCardsJson(file: string, content: string): Promise<{ file: string; sizeBytes: number; modifiedAt: string }> {
    return this.features.saveCardsJson(file, content);
  }
  getUniquesFormat(): Promise<AdminUniquesFormatResponse> {
    return this.features.getUniquesFormat();
  }
  saveUniquesFormat(
    formatId: string,
  ): Promise<{ formatId: string; deckApi: { ok: boolean; season?: string; error?: string } | null }> {
    return this.features.saveUniquesFormat(formatId);
  }
  getEventsSettings(): Promise<AdminEventsSettingsResponse> {
    return this.features.getEventsSettings();
  }
  saveEventsApiKey(payload: { apiKey?: string; clear?: boolean }): Promise<{ apiKeyConfigured: boolean }> {
    return this.features.saveEventsApiKey(payload);
  }
  testEventsApiKey(apiKey?: string): Promise<{ ok: boolean; message?: string }> {
    return this.features.testEventsApiKey(apiKey);
  }
  uploadEventsBgaJson(file: File): Promise<{ count: number; exportedAt?: string; uploadedAt?: string }> {
    return this.features.uploadEventsBgaJson(file);
  }
  eventsBgaDownloadUrl(): string {
    return this.features.eventsBgaDownloadUrl();
  }
  addEventsBgaTournament(payload: AdminBgaTournamentAddPayload): Promise<{ count: number }> {
    return this.features.addEventsBgaTournament(payload);
  }
  createFrontierSeason(payload: Omit<AdminFrontierSeason, 'id'>): Promise<{ season: AdminFrontierSeason }> {
    return this.features.createFrontierSeason(payload);
  }
  updateFrontierSeason(id: string, payload: Omit<AdminFrontierSeason, 'id'>): Promise<{ season: AdminFrontierSeason }> {
    return this.features.updateFrontierSeason(id, payload);
  }
  deleteFrontierSeason(id: string): Promise<{ ok: boolean }> {
    return this.features.deleteFrontierSeason(id);
  }
  uploadEventsFrontierLogo(file: File): Promise<{ frontierLogoUrl: string; frontierLogoCustom: boolean }> {
    return this.features.uploadEventsFrontierLogo(file);
  }
  deleteEventsFrontierLogo(): Promise<{ frontierLogoUrl: string; frontierLogoCustom: boolean }> {
    return this.features.deleteEventsFrontierLogo();
  }
  saveEventBrand(
    id: string | null,
    payload: {
      name: string;
      matchName: string;
      matchSeries: string;
      source: 'all' | 'bga' | 'physical';
      showEveryWeekday: boolean;
      file?: File | null;
    },
  ): Promise<{ brand: AdminEventBrand }> {
    return this.features.saveEventBrand(id, payload);
  }
  deleteEventBrand(id: string): Promise<{ ok: boolean }> {
    return this.features.deleteEventBrand(id);
  }
  listTournaments(query: {
    mode?: string;
    minPlayers?: number;
    page?: number;
    pageSize?: number;
  }): Promise<AdminTournamentsListResponse> {
    return this.features.listTournaments(query);
  }
  getTournamentRanking(tournamentId: string): Promise<AdminTournamentRankingResponse> {
    return this.features.getTournamentRanking(tournamentId);
  }
  submitTournamentAdjustment(
    tournamentId: string,
    payload: { bgaUserId: string; winsAdjustment: number; lossesAdjustment: number; adjustmentNote: string },
  ): Promise<{ ok: boolean; error?: string }> {
    return this.features.submitTournamentAdjustment(tournamentId, payload);
  }
  getTournamentSettings(): Promise<AdminTournamentSettingsResponse> {
    return this.features.getTournamentSettings();
  }
  saveTournamentSettings(payload: {
    apiUrl?: string;
    apiKey?: string;
    clearApiKey?: boolean;
  }): Promise<AdminTournamentSettingsResponse> {
    return this.features.saveTournamentSettings(payload);
  }
  getDeckVote(): Promise<AdminDeckVoteResponse> {
    return this.features.getDeckVote();
  }
  saveDeckVoteWindow(opensAt: string, closesAt: string): Promise<{ state: string; opensAt: string; closesAt: string }> {
    return this.features.saveDeckVoteWindow(opensAt, closesAt);
  }
  toggleDeckVoteDeck(id: string): Promise<{ id: string; active: boolean }> {
    return this.features.toggleDeckVoteDeck(id);
  }
  refreshDeckVoteDecks(): Promise<{ refreshed: number; total: number }> {
    return this.features.refreshDeckVoteDecks();
  }
}
