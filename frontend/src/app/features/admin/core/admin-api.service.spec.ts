import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { AdminAccessApi } from './admin-access-api.service';
import { AdminApiService } from './admin-api.service';
import { AdminChromeApi } from './admin-chrome-api.service';
import { AdminCommunityApi } from './admin-community-api.service';
import { AdminContentApi } from './admin-content-api.service';
import { AdminCrudClient, createAdminItemResource } from './admin-crud.helper';
import { AdminFeatureApi } from './admin-feature-api.service';

describe('AdminApiService & domain API clients', () => {
  afterEach(() => {
    resetRuntimeConfigForTests();
    TestBed.resetTestingModule();
  });

  function setup() {
    setRuntimeConfigForTests({ baseUrl: '/sub' });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    return {
      api: TestBed.inject(AdminApiService),
      crud: TestBed.inject(AdminCrudClient),
      access: TestBed.inject(AdminAccessApi),
      content: TestBed.inject(AdminContentApi),
      community: TestBed.inject(AdminCommunityApi),
      chrome: TestBed.inject(AdminChromeApi),
      features: TestBed.inject(AdminFeatureApi),
      http: TestBed.inject(HttpTestingController),
    };
  }

  describe('AdminCrudClient & createAdminItemResource', () => {
    it('prefixes URLs with baseUrl, omits empty/null/undefined params, and preserves false/0', async () => {
      const { crud, http } = setup();
      expect(crud.url('/ping')).toBe('/sub/api/v1/admin/ping');

      const p = crud.get<{ ok: boolean }>('/items', {
        q: 'test',
        empty: '',
        nil: null,
        undef: undefined,
        page: 0,
        active: false,
      });
      const req = http.expectOne((r) => r.url === '/sub/api/v1/admin/items');
      expect(req.request.method).toBe('GET');
      expect(req.request.params.get('q')).toBe('test');
      expect(req.request.params.get('page')).toBe('0');
      expect(req.request.params.get('active')).toBe('false');
      expect(req.request.params.has('empty')).toBe(false);
      expect(req.request.params.has('nil')).toBe(false);
      expect(req.request.params.has('undef')).toBe(false);
      req.flush({ ok: true });
      await p;
      http.verify();
    });

    it('sends standard verbs and optional DELETE bodies via createAdminItemResource', async () => {
      const { crud, http } = setup();
      const res = createAdminItemResource<{ id: number }, { name: string }>(crud, '/widgets');

      const listP = res.list();
      http.expectOne('/sub/api/v1/admin/widgets').flush({ items: [] });
      await listP;

      const getP = res.get(7);
      http.expectOne('/sub/api/v1/admin/widgets/7').flush({ item: { id: 7 } });
      await getP;

      const createP = res.create({ name: 'A' });
      const createReq = http.expectOne('/sub/api/v1/admin/widgets');
      expect(createReq.request.method).toBe('POST');
      expect(createReq.request.body).toEqual({ name: 'A' });
      createReq.flush({ item: { id: 8 } });
      await createP;

      const updateP = res.update(8, { name: 'B' });
      const updateReq = http.expectOne('/sub/api/v1/admin/widgets/8');
      expect(updateReq.request.method).toBe('PUT');
      expect(updateReq.request.body).toEqual({ name: 'B' });
      updateReq.flush({ item: { id: 8 } });
      await updateP;

      const moveP = res.move(8, 'up');
      const moveReq = http.expectOne('/sub/api/v1/admin/widgets/8/move');
      expect(moveReq.request.method).toBe('POST');
      expect(moveReq.request.body).toEqual({ direction: 'up' });
      moveReq.flush({ ok: true });
      await moveP;

      const toggleDefaultP = res.toggle(8);
      const toggleDefaultReq = http.expectOne('/sub/api/v1/admin/widgets/8/toggle');
      expect(toggleDefaultReq.request.method).toBe('POST');
      toggleDefaultReq.flush({ id: 8, isVisible: false });
      await toggleDefaultP;

      const toggleCustomP = res.toggle(8, 'toggle-active');
      const toggleCustomReq = http.expectOne('/sub/api/v1/admin/widgets/8/toggle-active');
      expect(toggleCustomReq.request.method).toBe('POST');
      toggleCustomReq.flush({ id: 8, isVisible: true });
      await toggleCustomP;

      const deleteP = res.delete(8);
      const deleteReq = http.expectOne('/sub/api/v1/admin/widgets/8');
      expect(deleteReq.request.method).toBe('DELETE');
      expect(deleteReq.request.body).toBeNull();
      deleteReq.flush({ ok: true });
      await deleteP;

      const patchP = crud.patch<{ ok: boolean }>('/widgets/8', { name: 'C' });
      const patchReq = http.expectOne('/sub/api/v1/admin/widgets/8');
      expect(patchReq.request.method).toBe('PATCH');
      expect(patchReq.request.body).toEqual({ name: 'C' });
      patchReq.flush({ ok: true });
      await patchP;
      http.verify();
    });
  });

  describe('AdminAccessApi', () => {
    it('handles users, group PATCH, force-logout, and URI-encoded feature toggles', async () => {
      const { access, http } = setup();

      const listP = access.listUsers({ q: 'ali', group: '', page: 1, pageSize: 25 });
      const listReq = http.expectOne((r) => r.url === '/sub/api/v1/admin/users');
      expect(listReq.request.params.get('q')).toBe('ali');
      expect(listReq.request.params.get('pageSize')).toBe('25');
      expect(listReq.request.params.has('group')).toBe(false);
      listReq.flush({ items: [], groups: [], total: 0, page: 1, pageSize: 25, totalPages: 1 });
      await listP;

      const groupPatchP = access.setUserGroup(12, null);
      const groupPatchReq = http.expectOne('/sub/api/v1/admin/users/12/group');
      expect(groupPatchReq.request.method).toBe('PATCH');
      expect(groupPatchReq.request.body).toEqual({ groupId: null });
      groupPatchReq.flush({ id: 12, groupId: null });
      await groupPatchP;

      const logoutP = access.forceLogoutAllUsers();
      const logoutReq = http.expectOne('/sub/api/v1/admin/users/force-logout-all');
      expect(logoutReq.request.method).toBe('POST');
      logoutReq.flush({ ok: true });
      await logoutP;

      const featureP = access.setFeatureActive('card/referential', false);
      const featureReq = http.expectOne('/sub/api/v1/admin/features/card%2Freferential');
      expect(featureReq.request.method).toBe('PUT');
      expect(featureReq.request.body).toEqual({ active: false });
      featureReq.flush({ id: 'card/referential', active: false });
      await featureP;

      http.verify();
    });
  });

  describe('AdminContentApi', () => {
    it('handles news pagination, newsletter, RSS refresh, and feature-page visibility', async () => {
      const { content, http } = setup();

      const newsP = content.listNews({ q: 'altered', date: '', page: 2 });
      const newsReq = http.expectOne((r) => r.url === '/sub/api/v1/admin/news');
      expect(newsReq.request.method).toBe('GET');
      expect(newsReq.request.params.get('q')).toBe('altered');
      expect(newsReq.request.params.get('page')).toBe('2');
      expect(newsReq.request.params.has('date')).toBe(false);
      newsReq.flush({ items: [], total: 0, page: 2, pageSize: 20, totalPages: 1 });
      await newsP;

      const pinP = content.toggleNewsPin(5);
      const pinReq = http.expectOne('/sub/api/v1/admin/news/5/pin');
      expect(pinReq.request.method).toBe('POST');
      pinReq.flush({ id: 5, isPinned: true });
      await pinP;

      const nlP = content.saveNewsNewsletter(5, ['fr', 'en']);
      const nlReq = http.expectOne('/sub/api/v1/admin/news/5/newsletter');
      expect(nlReq.request.body).toEqual({ langs: ['fr', 'en'] });
      nlReq.flush({ ok: true, results: [] });
      await nlP;

      const rssP = content.refreshRssFeed(3);
      http.expectOne('/sub/api/v1/admin/rss/3/refresh').flush({ ok: true });
      await rssP;

      const fpP = content.toggleFeaturePageVisibility('events');
      const fpReq = http.expectOne('/sub/api/v1/admin/pages/feature-visibility');
      expect(fpReq.request.body).toEqual({ slug: 'events' });
      fpReq.flush({ slug: 'events', hidden: true });
      await fpP;

      http.verify();
    });

    it('sends multipart FormData for media/editor uploads and DELETE body for media deletion', async () => {
      const { content, http } = setup();
      const file = new File(['hello'], 'hero.png', { type: 'image/png' });

      const mediaP = content.uploadMediaFile('news', file);
      const mediaReq = http.expectOne('/sub/api/v1/admin/media/files');
      expect(mediaReq.request.method).toBe('POST');
      expect(mediaReq.request.body instanceof FormData).toBe(true);
      expect((mediaReq.request.body as FormData).get('folder')).toBe('news');
      mediaReq.flush({ name: 'hero.png', url: '/sub/uploads/news/hero.png', path: 'uploads/news/hero.png', size: 5 });
      await mediaP;

      expect(content.editorUploadUrl()).toBe('/sub/api/v1/admin/media/editor-upload');
      const edP = content.uploadEditorImage(file, 'hero.png');
      const edReq = http.expectOne('/sub/api/v1/admin/media/editor-upload');
      expect(edReq.request.body instanceof FormData).toBe(true);
      edReq.flush({ location: '/sub/uploads/editor/hero.png' });
      expect(await edP).toEqual({ location: '/sub/uploads/editor/hero.png' });

      const delP = content.deleteMediaFile('news', 'a.png');
      const delReq = http.expectOne('/sub/api/v1/admin/media/files');
      expect(delReq.request.method).toBe('DELETE');
      expect(delReq.request.body).toEqual({ folder: 'news', file: 'a.png' });
      delReq.flush({ ok: true });
      await delP;

      http.verify();
    });
  });

  describe('AdminCommunityApi', () => {
    it('routes project custom toggle actions, project categories, and builders', async () => {
      const { community, http } = setup();

      const visP = community.toggleProjectVisible(4);
      http.expectOne('/sub/api/v1/admin/projects/4/toggle-visible').flush({ id: 4, isVisible: true });
      await visP;

      const appP = community.toggleProjectApproved(4);
      http.expectOne('/sub/api/v1/admin/projects/4/toggle-approved').flush({ id: 4, isApproved: true, isVisible: true });
      await appP;

      const moveCatP = community.moveProjectCategory(2, 'down');
      const moveCatReq = http.expectOne('/sub/api/v1/admin/project-categories/2/move');
      expect(moveCatReq.request.body).toEqual({ direction: 'down' });
      moveCatReq.flush({ ok: true });
      await moveCatP;

      const builderVisP = community.toggleCommunityBuilderVisible(9);
      http.expectOne('/sub/api/v1/admin/community-builders/9/toggle-visible').flush({ id: 9, isVisible: false });
      await builderVisP;

      http.verify();
    });
  });

  describe('AdminChromeApi', () => {
    it('distinguishes user-menu link vs separator, footer endpoints, and URI-encodes shortcode tags', async () => {
      const { chrome, http } = setup();

      const annP = chrome.toggleAnnouncementActive(3);
      http.expectOne('/sub/api/v1/admin/announcements/3/toggle-active').flush({ id: 3, isActive: true });
      await annP;

      const linkP = chrome.createUserMenuLink({
        labelEn: 'Profile',
        labelFr: 'Profil',
        url: '/profile',
        icon: 'user',
        sortOrder: 1,
        adminOnly: false,
      });
      const linkReq = http.expectOne('/sub/api/v1/admin/user-menu');
      expect(linkReq.request.body).toMatchObject({ type: 'link', url: '/profile' });
      linkReq.flush({ item: { id: 1 } });
      await linkP;

      const sepP = chrome.addUserMenuSeparator();
      const sepReq = http.expectOne('/sub/api/v1/admin/user-menu');
      expect(sepReq.request.body).toEqual({ type: 'separator' });
      sepReq.flush({ item: { id: 2 } });
      await sepP;

      const colP = chrome.saveFooterColumnTitles([{ num: 1, titleEn: 'Links', titleFr: 'Liens' }]);
      const colReq = http.expectOne('/sub/api/v1/admin/footer/columns/titles');
      expect(colReq.request.method).toBe('PUT');
      expect(colReq.request.body).toEqual({ columns: [{ num: 1, titleEn: 'Links', titleFr: 'Liens' }] });
      colReq.flush({ ok: true });
      await colP;

      const footerMoveP = chrome.moveFooterLink(11, 'up');
      const footerMoveReq = http.expectOne('/sub/api/v1/admin/footer/links/11/move');
      expect(footerMoveReq.request.body).toEqual({ direction: 'up' });
      footerMoveReq.flush({ ok: true });
      await footerMoveP;

      const scGetP = chrome.getShortcode('my/tag');
      http.expectOne('/sub/api/v1/admin/shortcodes/my%2Ftag').flush({ item: { tag: 'my/tag' } });
      await scGetP;

      const scDelP = chrome.deleteShortcode('my/tag');
      const scDelReq = http.expectOne('/sub/api/v1/admin/shortcodes/my%2Ftag');
      expect(scDelReq.request.method).toBe('DELETE');
      scDelReq.flush({ ok: true });
      await scDelP;

      http.verify();
    });
  });

  describe('AdminFeatureApi', () => {
    it('encodes IDs and uses POST vs PUT FormData for event brands and BGA uploads', async () => {
      const { features, http } = setup();
      const file = new File(['png'], 'logo.png', { type: 'image/png' });

      expect(features.eventsBgaDownloadUrl()).toBe('/sub/api/v1/admin/features/events/bga/download');

      const bgaP = features.uploadEventsBgaJson(file);
      const bgaReq = http.expectOne('/sub/api/v1/admin/features/events/bga/upload');
      expect(bgaReq.request.body instanceof FormData).toBe(true);
      bgaReq.flush({ count: 3 });
      await bgaP;

      const brandCreateP = features.saveEventBrand(null, {
        name: 'Cup',
        matchName: 'cup',
        matchSeries: '',
        source: 'bga',
        showEveryWeekday: true,
        file,
      });
      const brandCreateReq = http.expectOne('/sub/api/v1/admin/features/events/brands');
      expect(brandCreateReq.request.method).toBe('POST');
      const createFd = brandCreateReq.request.body as FormData;
      expect(createFd.get('showEveryWeekday')).toBe('1');
      expect(createFd.get('file')).toBeInstanceOf(File);
      brandCreateReq.flush({ brand: { id: 'cup' } });
      await brandCreateP;

      const brandUpdateP = features.saveEventBrand('cup/2026', {
        name: 'Cup',
        matchName: 'cup',
        matchSeries: '',
        source: 'all',
        showEveryWeekday: false,
      });
      const brandUpdateReq = http.expectOne('/sub/api/v1/admin/features/events/brands/cup%2F2026');
      expect(brandUpdateReq.request.method).toBe('PUT');
      const updateFd = brandUpdateReq.request.body as FormData;
      expect(updateFd.get('showEveryWeekday')).toBe('0');
      expect(updateFd.get('file')).toBeNull();
      brandUpdateReq.flush({ brand: { id: 'cup/2026' } });
      await brandUpdateP;

      const rankP = features.getTournamentRanking('t/42');
      http.expectOne('/sub/api/v1/admin/features/tournaments/t%2F42/ranking').flush({});
      await rankP;

      const winP = features.saveDeckVoteWindow('2026-01-01T00:00', '2026-01-02T00:00');
      const winReq = http.expectOne('/sub/api/v1/admin/features/deck-vote/window');
      expect(winReq.request.method).toBe('PUT');
      expect(winReq.request.body).toEqual({ opensAt: '2026-01-01T00:00', closesAt: '2026-01-02T00:00' });
      winReq.flush({ state: 'open', opensAt: '2026-01-01T00:00', closesAt: '2026-01-02T00:00' });
      await winP;

      const toggleDeckP = features.toggleDeckVoteDeck('deck/1');
      const toggleDeckReq = http.expectOne('/sub/api/v1/admin/features/deck-vote/decks/deck%2F1/toggle');
      expect(toggleDeckReq.request.method).toBe('POST');
      toggleDeckReq.flush({ id: 'deck/1', active: true });
      await toggleDeckP;

      http.verify();
    });
  });

  describe('AdminApiService facade delegation', () => {
    it('delegates calls cleanly to the 5 injected domain clients', async () => {
      const { api, http } = setup();

      const sP = api.getSession();
      http.expectOne('/sub/api/v1/admin/session').flush({});
      await sP;

      const cP = api.listCategories();
      http.expectOne('/sub/api/v1/admin/categories').flush({ items: [] });
      await cP;

      const pP = api.deleteProject(10);
      http.expectOne('/sub/api/v1/admin/projects/10').flush({ ok: true });
      await pP;

      const mP = api.getMaintenance();
      http.expectOne('/sub/api/v1/admin/maintenance').flush({});
      await mP;

      const dP = api.getDeckVote();
      http.expectOne('/sub/api/v1/admin/features/deck-vote').flush({});
      await dP;

      http.verify();
    });
  });
});
