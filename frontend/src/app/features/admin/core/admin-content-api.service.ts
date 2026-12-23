import { Service, inject } from '@angular/core';
import { AdminCrudClient, createAdminItemResource } from './admin-crud.helper';
import type {
  AdminBilingualHtml,
  AdminCategoryItem,
  AdminCategoryWritePayload,
  AdminMediaFile,
  AdminMediaFolder,
  AdminMoveDirection,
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
  AdminRssFeedItem,
  AdminRssFeedWritePayload,
} from './admin.models';

@Service()
export class AdminContentApi {
  private readonly crud = inject(AdminCrudClient);
  private readonly categories = createAdminItemResource<AdminCategoryItem, AdminCategoryWritePayload>(
    this.crud,
    '/categories',
  );
  private readonly rssFeeds = createAdminItemResource<AdminRssFeedItem, AdminRssFeedWritePayload>(this.crud, '/rss');

  /* ── News ── */
  listNews(query: {
    q?: string;
    date?: string;
    page?: number;
    pageSize?: number;
  }): Promise<AdminPagedResponse<AdminNewsListItem>> {
    return this.crud.get<AdminPagedResponse<AdminNewsListItem>>('/news', query);
  }

  getNews(id: number): Promise<{ item: AdminNewsDetail }> {
    return this.crud.get<{ item: AdminNewsDetail }>(`/news/${id}`);
  }

  createNews(payload: AdminNewsWritePayload): Promise<AdminNewsSaveResponse> {
    return this.crud.post<AdminNewsSaveResponse>('/news', payload);
  }

  updateNews(id: number, payload: AdminNewsWritePayload): Promise<AdminNewsSaveResponse> {
    return this.crud.put<AdminNewsSaveResponse>(`/news/${id}`, payload);
  }

  toggleNewsPin(id: number): Promise<{ id: number; isPinned: boolean }> {
    return this.crud.post<{ id: number; isPinned: boolean }>(`/news/${id}/pin`);
  }

  deleteNews(id: number): Promise<{ ok: boolean }> {
    return this.crud.delete<{ ok: boolean }>(`/news/${id}`);
  }

  getNewsNewsletter(id: number): Promise<AdminNewsNewsletterResponse> {
    return this.crud.get<AdminNewsNewsletterResponse>(`/news/${id}/newsletter`);
  }

  saveNewsNewsletter(id: number, langs: ('fr' | 'en')[]): Promise<AdminNewsNewsletterSaveResponse> {
    return this.crud.post<AdminNewsNewsletterSaveResponse>(`/news/${id}/newsletter`, { langs });
  }

  translateHtml(content: string, source: 'en' | 'fr', target: 'en' | 'fr'): Promise<{ translated: string }> {
    return this.crud.post<{ translated: string }>('/translate', { content, source, target });
  }

  /* ── News Categories ── */
  listCategories(): Promise<{ items: AdminCategoryItem[] }> {
    return this.categories.list();
  }

  getCategory(id: number): Promise<{ item: AdminCategoryItem }> {
    return this.categories.get(id);
  }

  createCategory(payload: AdminCategoryWritePayload): Promise<{ item: AdminCategoryItem }> {
    return this.categories.create(payload);
  }

  updateCategory(id: number, payload: AdminCategoryWritePayload): Promise<{ item: AdminCategoryItem }> {
    return this.categories.update(id, payload);
  }

  moveCategory(id: number, direction: AdminMoveDirection): Promise<{ ok: boolean }> {
    return this.categories.move(id, direction);
  }

  deleteCategory(id: number): Promise<{ ok: boolean }> {
    return this.categories.delete(id);
  }

  /* ── RSS Feeds ── */
  listRssFeeds(): Promise<{ items: AdminRssFeedItem[] }> {
    return this.rssFeeds.list();
  }

  getRssFeed(id: number): Promise<{ item: AdminRssFeedItem }> {
    return this.rssFeeds.get(id);
  }

  createRssFeed(payload: AdminRssFeedWritePayload): Promise<{ item: AdminRssFeedItem }> {
    return this.rssFeeds.create(payload);
  }

  updateRssFeed(id: number, payload: AdminRssFeedWritePayload): Promise<{ item: AdminRssFeedItem }> {
    return this.rssFeeds.update(id, payload);
  }

  toggleRssFeed(id: number): Promise<{ id: number; isVisible: boolean }> {
    return this.rssFeeds.toggle(id);
  }

  moveRssFeed(id: number, direction: AdminMoveDirection): Promise<{ ok: boolean }> {
    return this.rssFeeds.move(id, direction);
  }

  refreshRssFeed(id: number): Promise<{ ok: boolean; lastFetchedAt?: string }> {
    return this.crud.post<{ ok: boolean; lastFetchedAt?: string }>(`/rss/${id}/refresh`);
  }

  deleteRssFeed(id: number): Promise<{ ok: boolean }> {
    return this.rssFeeds.delete(id);
  }

  /* ── Homepage ── */
  getHomepage(): Promise<AdminBilingualHtml> {
    return this.crud.get<AdminBilingualHtml>('/homepage');
  }

  saveHomepage(payload: AdminBilingualHtml): Promise<AdminBilingualHtml> {
    return this.crud.put<AdminBilingualHtml>('/homepage', payload);
  }

  /* ── Pages ── */
  listPages(query: { q?: string; status?: string }): Promise<AdminPagesListResponse> {
    return this.crud.get<AdminPagesListResponse>('/pages', query);
  }

  getPage(id: number): Promise<{ item: AdminPageDetail }> {
    return this.crud.get<{ item: AdminPageDetail }>(`/pages/${id}`);
  }

  createPage(payload: AdminPageWritePayload): Promise<{ item: AdminPageDetail }> {
    return this.crud.post<{ item: AdminPageDetail }>('/pages', payload);
  }

  updatePage(id: number, payload: AdminPageWritePayload): Promise<{ item: AdminPageDetail }> {
    return this.crud.put<{ item: AdminPageDetail }>(`/pages/${id}`, payload);
  }

  togglePageVisible(id: number): Promise<{ id: number; isVisible: boolean }> {
    return this.crud.post<{ id: number; isVisible: boolean }>(`/pages/${id}/toggle`);
  }

  toggleFeaturePageVisibility(slug: string): Promise<{ slug: string; hidden: boolean }> {
    return this.crud.post<{ slug: string; hidden: boolean }>('/pages/feature-visibility', { slug });
  }

  deletePage(id: number): Promise<{ ok: boolean }> {
    return this.crud.delete<{ ok: boolean }>(`/pages/${id}`);
  }

  /* ── Media Library ── */
  listMediaFolders(): Promise<{ folders: AdminMediaFolder[] }> {
    return this.crud.get<{ folders: AdminMediaFolder[] }>('/media/folders');
  }

  createMediaFolder(folder: string): Promise<{ folder: string }> {
    return this.crud.post<{ folder: string }>('/media/folders', { folder });
  }

  listMediaFiles(folder: string): Promise<{ folder: string; images: AdminMediaFile[] }> {
    return this.crud.get<{ folder: string; images: AdminMediaFile[] }>('/media/files', { folder });
  }

  uploadMediaFile(folder: string, file: File): Promise<AdminMediaFile> {
    const fd = new FormData();
    fd.append('folder', folder);
    fd.append('file', file, file.name);
    return this.crud.post<AdminMediaFile>('/media/files', fd);
  }

  deleteMediaFile(folder: string, file: string): Promise<{ ok: boolean }> {
    return this.crud.delete<{ ok: boolean }>('/media/files', { folder, file });
  }

  editorUploadUrl(): string {
    return this.crud.url('/media/editor-upload');
  }

  uploadEditorImage(blob: Blob, filename: string): Promise<{ location: string }> {
    const fd = new FormData();
    fd.append('file', blob, filename);
    return this.crud.post<{ location: string }>('/media/editor-upload', fd);
  }
}
