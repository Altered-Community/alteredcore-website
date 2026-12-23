import { Service, inject } from '@angular/core';
import { AdminCrudClient, createAdminItemResource } from './admin-crud.helper';
import type {
  AdminAnnouncementItem,
  AdminAnnouncementWritePayload,
  AdminBanner,
  AdminBilingualHtml,
  AdminFooterLinkItem,
  AdminFooterResponse,
  AdminLogoState,
  AdminMaintenanceSettings,
  AdminMoveDirection,
  AdminNavItem,
  AdminNavWritePayload,
  AdminShortcodeDef,
  AdminSidebarItem,
  AdminSidebarWritePayload,
  AdminSiteSettings,
  AdminSiteSettingsWritePayload,
  AdminUserMenuItem,
  AdminUserMenuLinkPayload,
} from './admin.models';

@Service()
export class AdminChromeApi {
  private readonly crud = inject(AdminCrudClient);
  private readonly announcements = createAdminItemResource<AdminAnnouncementItem, AdminAnnouncementWritePayload>(
    this.crud,
    '/announcements',
  );
  private readonly navItems = createAdminItemResource<AdminNavItem, AdminNavWritePayload>(this.crud, '/nav');
  private readonly sidebarItems = createAdminItemResource<AdminSidebarItem, AdminSidebarWritePayload>(
    this.crud,
    '/sidebar',
  );
  private readonly userMenuItems = createAdminItemResource<AdminUserMenuItem, AdminUserMenuLinkPayload>(
    this.crud,
    '/user-menu',
  );

  /* ── Site Settings & Banner ── */
  getSettings(): Promise<AdminSiteSettings> {
    return this.crud.get<AdminSiteSettings>('/settings');
  }

  saveSettings(payload: AdminSiteSettingsWritePayload): Promise<AdminSiteSettings> {
    return this.crud.put<AdminSiteSettings>('/settings', payload);
  }

  getBanner(): Promise<AdminBanner> {
    return this.crud.get<AdminBanner>('/banner');
  }

  saveBanner(payload: AdminBanner): Promise<AdminBanner> {
    return this.crud.put<AdminBanner>('/banner', payload);
  }

  /* ── Announcements ── */
  listAnnouncements(): Promise<{ items: AdminAnnouncementItem[] }> {
    return this.announcements.list();
  }

  getAnnouncement(id: number): Promise<{ item: AdminAnnouncementItem }> {
    return this.announcements.get(id);
  }

  createAnnouncement(payload: AdminAnnouncementWritePayload): Promise<{ item: AdminAnnouncementItem }> {
    return this.announcements.create(payload);
  }

  updateAnnouncement(id: number, payload: AdminAnnouncementWritePayload): Promise<{ item: AdminAnnouncementItem }> {
    return this.announcements.update(id, payload);
  }

  toggleAnnouncementActive(id: number): Promise<{ id: number; isActive: boolean }> {
    return this.announcements.toggle<{ id: number; isActive: boolean }>(id, 'toggle-active');
  }

  deleteAnnouncement(id: number): Promise<{ ok: boolean }> {
    return this.announcements.delete(id);
  }

  /* ── Logo ── */
  getLogo(): Promise<AdminLogoState> {
    return this.crud.get<AdminLogoState>('/logo');
  }

  saveLogo(logoPath: string): Promise<AdminLogoState> {
    return this.crud.put<AdminLogoState>('/logo', { logoPath });
  }

  deleteLogo(): Promise<{ ok: boolean }> {
    return this.crud.delete<{ ok: boolean }>('/logo');
  }

  /* ── Navigation ── */
  listNavItems(): Promise<{ items: AdminNavItem[] }> {
    return this.navItems.list();
  }

  getNavItem(id: number): Promise<{ item: AdminNavItem }> {
    return this.navItems.get(id);
  }

  createNavItem(payload: AdminNavWritePayload): Promise<{ item: AdminNavItem }> {
    return this.navItems.create(payload);
  }

  updateNavItem(id: number, payload: AdminNavWritePayload): Promise<{ item: AdminNavItem }> {
    return this.navItems.update(id, payload);
  }

  toggleNavItem(id: number): Promise<{ id: number; isVisible: boolean }> {
    return this.navItems.toggle(id);
  }

  moveNavItem(id: number, direction: AdminMoveDirection): Promise<{ ok: boolean }> {
    return this.navItems.move(id, direction);
  }

  deleteNavItem(id: number): Promise<{ ok: boolean }> {
    return this.navItems.delete(id);
  }

  /* ── Sidebar ── */
  listSidebarItems(): Promise<{ items: AdminSidebarItem[] }> {
    return this.sidebarItems.list();
  }

  getSidebarItem(id: number): Promise<{ item: AdminSidebarItem }> {
    return this.sidebarItems.get(id);
  }

  createSidebarItem(payload: AdminSidebarWritePayload): Promise<{ item: AdminSidebarItem }> {
    return this.sidebarItems.create(payload);
  }

  updateSidebarItem(id: number, payload: AdminSidebarWritePayload): Promise<{ item: AdminSidebarItem }> {
    return this.sidebarItems.update(id, payload);
  }

  toggleSidebarItem(id: number): Promise<{ id: number; isVisible: boolean }> {
    return this.sidebarItems.toggle(id);
  }

  moveSidebarItem(id: number, direction: AdminMoveDirection): Promise<{ ok: boolean }> {
    return this.sidebarItems.move(id, direction);
  }

  deleteSidebarItem(id: number): Promise<{ ok: boolean }> {
    return this.sidebarItems.delete(id);
  }

  /* ── User Menu ── */
  listUserMenuItems(): Promise<{ items: AdminUserMenuItem[] }> {
    return this.userMenuItems.list();
  }

  getUserMenuItem(id: number): Promise<{ item: AdminUserMenuItem }> {
    return this.userMenuItems.get(id);
  }

  createUserMenuLink(payload: AdminUserMenuLinkPayload): Promise<{ item: AdminUserMenuItem }> {
    return this.crud.post<{ item: AdminUserMenuItem }>('/user-menu', { ...payload, type: 'link' });
  }

  addUserMenuSeparator(): Promise<{ item: AdminUserMenuItem }> {
    return this.crud.post<{ item: AdminUserMenuItem }>('/user-menu', { type: 'separator' });
  }

  updateUserMenuLink(id: number, payload: AdminUserMenuLinkPayload): Promise<{ item: AdminUserMenuItem }> {
    return this.userMenuItems.update(id, payload);
  }

  toggleUserMenuItem(id: number): Promise<{ id: number; isVisible: boolean }> {
    return this.userMenuItems.toggle(id);
  }

  moveUserMenuItem(id: number, direction: AdminMoveDirection): Promise<{ ok: boolean }> {
    return this.userMenuItems.move(id, direction);
  }

  deleteUserMenuItem(id: number): Promise<{ ok: boolean }> {
    return this.userMenuItems.delete(id);
  }

  /* ── Footer ── */
  getFooter(): Promise<AdminFooterResponse> {
    return this.crud.get<AdminFooterResponse>('/footer');
  }

  saveFooterTagline(en: string, fr: string): Promise<{ ok: boolean }> {
    return this.crud.put<{ ok: boolean }>('/footer/tagline', { en, fr });
  }

  saveFooterLegal(payload: AdminFooterResponse['legal']): Promise<{ ok: boolean }> {
    return this.crud.put<{ ok: boolean }>('/footer/legal', payload);
  }

  saveFooterColumnTitles(columns: { num: 1 | 2 | 3 | 4; titleEn: string; titleFr: string }[]): Promise<{ ok: boolean }> {
    return this.crud.put<{ ok: boolean }>('/footer/columns/titles', { columns });
  }

  saveFooterColumnContent(
    columns: { num: 1 | 2 | 3 | 4; contentEn: string; contentFr: string }[],
  ): Promise<{ ok: boolean }> {
    return this.crud.put<{ ok: boolean }>('/footer/columns/content', { columns });
  }

  createFooterLink(payload: Omit<AdminFooterLinkItem, 'id'>): Promise<{ item: AdminFooterLinkItem }> {
    return this.crud.post<{ item: AdminFooterLinkItem }>('/footer/links', payload);
  }

  updateFooterLink(id: number, payload: Omit<AdminFooterLinkItem, 'id'>): Promise<{ item: AdminFooterLinkItem }> {
    return this.crud.put<{ item: AdminFooterLinkItem }>(`/footer/links/${id}`, payload);
  }

  moveFooterLink(id: number, direction: AdminMoveDirection): Promise<{ ok: boolean }> {
    return this.crud.post<{ ok: boolean }>(`/footer/links/${id}/move`, { direction });
  }

  deleteFooterLink(id: number): Promise<{ ok: boolean }> {
    return this.crud.delete<{ ok: boolean }>(`/footer/links/${id}`);
  }

  /* ── Privacy ── */
  getPrivacy(): Promise<AdminBilingualHtml> {
    return this.crud.get<AdminBilingualHtml>('/privacy');
  }

  savePrivacy(payload: AdminBilingualHtml): Promise<AdminBilingualHtml> {
    return this.crud.put<AdminBilingualHtml>('/privacy', payload);
  }

  /* ── Shortcodes ── */
  listShortcodes(): Promise<{ shortcodes: AdminShortcodeDef[] }> {
    return this.crud.get<{ shortcodes: AdminShortcodeDef[] }>('/shortcodes');
  }

  getShortcode(tag: string): Promise<{ item: AdminShortcodeDef }> {
    return this.crud.get<{ item: AdminShortcodeDef }>(`/shortcodes/${encodeURIComponent(tag)}`);
  }

  createShortcode(payload: AdminShortcodeDef): Promise<{ item: AdminShortcodeDef }> {
    return this.crud.post<{ item: AdminShortcodeDef }>('/shortcodes', payload);
  }

  updateShortcode(tag: string, payload: AdminShortcodeDef): Promise<{ item: AdminShortcodeDef }> {
    return this.crud.put<{ item: AdminShortcodeDef }>(`/shortcodes/${encodeURIComponent(tag)}`, payload);
  }

  deleteShortcode(tag: string): Promise<{ ok: boolean }> {
    return this.crud.delete<{ ok: boolean }>(`/shortcodes/${encodeURIComponent(tag)}`);
  }

  /* ── Maintenance ── */
  getMaintenance(): Promise<AdminMaintenanceSettings> {
    return this.crud.get<AdminMaintenanceSettings>('/maintenance');
  }

  saveMaintenance(payload: AdminMaintenanceSettings): Promise<AdminMaintenanceSettings> {
    return this.crud.put<AdminMaintenanceSettings>('/maintenance', payload);
  }
}
