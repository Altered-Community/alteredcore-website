import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, type ParamMap, provideRouter, Router } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SiteBootstrapService } from '../../../../core/bootstrap/site-bootstrap.service';
import { AcOverlayService } from '../../../../ui/overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminCategoryItem, AdminNewsDetail } from '../../core/admin.models';
import { AdminShortcodeRegistry } from '../../ui';
import { AdminNewsEditPage } from './news-edit.page';

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(reason?: unknown): void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const CATEGORIES: AdminCategoryItem[] = [
  { id: 1, nameEn: 'Announcements', nameFr: 'Annonces', slug: 'announcements', isHidden: false, sortOrder: 1 },
  { id: 7, nameEn: 'Tournaments', nameFr: 'Tournois', slug: 'tournaments', isHidden: false, sortOrder: 2 },
];

const NEWS_TEN: AdminNewsDetail = {
  id: 10,
  categoryId: 7,
  slug: 'spring-open',
  titleEn: 'Spring Open',
  titleFr: 'Open de Printemps',
  excerptEn: 'English excerpt',
  excerptFr: 'Extrait français',
  contentEn: '<p>EN body</p>',
  contentFr: '<p>FR body</p>',
  image: '/uploads/news/open.webp',
  youtubeUrl: 'https://www.youtube.com/watch?v=abc123',
  authors: 'Alice',
  translators: 'Bob',
  publishedAt: '2026-05-01T14:30:00Z',
  isPublished: true,
  isPinned: false,
};

const NEWS_TWENTY: AdminNewsDetail = {
  ...NEWS_TEN,
  id: 20,
  categoryId: 1,
  titleEn: 'Summer Patch',
  titleFr: 'Patch d’Été',
  contentEn: '<p>Patch EN</p>',
  contentFr: '<p>Patch FR</p>',
  youtubeUrl: null,
};

function createSessionStub(
  opts: Partial<{ canCreate: boolean; canEdit: boolean; canPublish: boolean; canDelete: boolean }> = {},
) {
  return {
    canCreate: vi.fn(() => opts.canCreate ?? true),
    canEdit: vi.fn(() => opts.canEdit ?? true),
    canPublish: vi.fn(() => opts.canPublish ?? true),
    canDelete: vi.fn(() => opts.canDelete ?? true),
    flags: signal({
      maintenanceEnabled: false,
      translateEnabled: false,
      listmonkEnabled: false,
      listmonkUrl: '',
      cardApiDrivesFrontier: false,
      storeKcUserData: false,
    }),
    notify: vi.fn(),
  };
}

function setField(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('input'));
}

async function flush(fixture: ReturnType<typeof TestBed.createComponent<AdminNewsEditPage>>): Promise<void> {
  fixture.detectChanges();
  await Promise.resolve();
  await Promise.resolve();
  await fixture.whenStable();
  fixture.detectChanges();
}

describe('AdminNewsEditPage', () => {
  afterEach(() => {
    document.querySelectorAll('script[data-ac-tinymce]').forEach((s) => s.remove());
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('binds category [selected] option correctly after async load of categories and detail', async () => {
    const deferredCats = createDeferred<{ items: AdminCategoryItem[] }>();
    const deferredNews = createDeferred<{ item: AdminNewsDetail }>();
    const api = {
      listCategories: vi.fn().mockReturnValue(deferredCats.promise),
      getNews: vi.fn().mockReturnValue(deferredNews.promise),
      createNews: vi.fn(),
      updateNews: vi.fn(),
      listShortcodes: vi.fn().mockResolvedValue({ shortcodes: [] }),
    };

    TestBed.configureTestingModule({
      imports: [AdminNewsEditPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: createSessionStub() },
        { provide: SiteBootstrapService, useValue: { siteUrl: (p: string) => p } },
        { provide: AdminShortcodeRegistry, useValue: { getShortcodes: vi.fn().mockResolvedValue([]) } },
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: '10' })) } },
      ],
    });

    const fixture = TestBed.createComponent(AdminNewsEditPage);
    fixture.detectChanges();

    // Resolve news detail before categories arrive.
    deferredNews.resolve({ item: NEWS_TEN });
    await flush(fixture);
    deferredCats.resolve({ items: CATEGORIES });
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const categorySelect = el.querySelector<HTMLSelectElement>('#news-category')!;
    const selectedOption = categorySelect.querySelector<HTMLOptionElement>('option[value="7"]');
    expect(selectedOption?.selected).toBe(true);
    expect(categorySelect.value).toBe('7');
    expect(el.querySelector<HTMLInputElement>('#news-title-en')?.value).toBe('Spring Open');
    expect(el.querySelector<HTMLInputElement>('#news-title-fr')?.value).toBe('Open de Printemps');
  });

  it('validates YouTube URL with safeHttpUrl (rejects unsafe schemes/credentials, accepts http/https)', async () => {
    const api = {
      listCategories: vi.fn().mockResolvedValue({ items: CATEGORIES }),
      getNews: vi.fn(),
      createNews: vi.fn().mockResolvedValue({ item: NEWS_TEN, failedImages: 0 }),
      updateNews: vi.fn(),
      listShortcodes: vi.fn().mockResolvedValue({ shortcodes: [] }),
    };

    TestBed.configureTestingModule({
      imports: [AdminNewsEditPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: createSessionStub() },
        { provide: SiteBootstrapService, useValue: { siteUrl: (p: string) => p } },
        { provide: AdminShortcodeRegistry, useValue: { getShortcodes: vi.fn().mockResolvedValue([]) } },
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({})) } },
      ],
    });

    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const fixture = TestBed.createComponent(AdminNewsEditPage);
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    setField(el.querySelector<HTMLInputElement>('#news-title-en')!, 'Video News');
    setField(el.querySelector<HTMLInputElement>('#news-title-fr')!, 'Actu Vidéo');
    setField(el.querySelector<HTMLTextAreaElement>('#news-content-en')!, '<p>Body EN</p>');
    setField(el.querySelector<HTMLTextAreaElement>('#news-content-fr')!, '<p>Body FR</p>');

    const youtubeInput = el.querySelector<HTMLInputElement>('#news-youtube')!;
    const form = el.querySelector<HTMLFormElement>('form')!;

    for (const unsafeUrl of [
      'javascript:alert(1)',
      'data:text/html,<script>x</script>',
      '//evil.example/video',
      'https://user:pass@youtube.com/watch?v=1',
    ]) {
      setField(youtubeInput, unsafeUrl);
      fixture.detectChanges();
      form.dispatchEvent(new Event('submit'));
      await flush(fixture);

      expect(api.createNews).not.toHaveBeenCalled();
      expect(el.querySelector('.news-errors-list')?.textContent).toContain('http(s)');
    }

    const validUrl = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
    setField(youtubeInput, validUrl);
    fixture.detectChanges();
    form.dispatchEvent(new Event('submit'));
    await flush(fixture);

    expect(api.createNews).toHaveBeenCalledWith(
      expect.objectContaining({
        titleEn: 'Video News',
        titleFr: 'Actu Vidéo',
        youtubeUrl: validUrl,
      }),
    );
  });

  it('switches reactively on paramMap changes, discards stale detail, and resets on create mode', async () => {
    const staleTen = createDeferred<{ item: AdminNewsDetail }>();
    const paramMap$ = new BehaviorSubject<ParamMap>(convertToParamMap({ id: '10' }));
    const api = {
      listCategories: vi.fn().mockResolvedValue({ items: CATEGORIES }),
      getNews: vi.fn().mockReturnValueOnce(staleTen.promise).mockResolvedValueOnce({ item: NEWS_TWENTY }),
      createNews: vi.fn(),
      updateNews: vi.fn(),
      listShortcodes: vi.fn().mockResolvedValue({ shortcodes: [] }),
    };

    TestBed.configureTestingModule({
      imports: [AdminNewsEditPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: createSessionStub() },
        { provide: SiteBootstrapService, useValue: { siteUrl: (p: string) => p } },
        { provide: AdminShortcodeRegistry, useValue: { getShortcodes: vi.fn().mockResolvedValue([]) } },
        { provide: ActivatedRoute, useValue: { paramMap: paramMap$.asObservable() } },
      ],
    });

    const fixture = TestBed.createComponent(AdminNewsEditPage);
    fixture.detectChanges();

    // Navigate to news 20 before news 10 resolves.
    paramMap$.next(convertToParamMap({ id: '20' }));
    await flush(fixture);

    // Late resolution of news 10 must be discarded.
    staleTen.resolve({ item: NEWS_TEN });
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    expect(api.getNews).toHaveBeenNthCalledWith(1, 10);
    expect(api.getNews).toHaveBeenNthCalledWith(2, 20);
    expect(el.querySelector<HTMLInputElement>('#news-title-en')?.value).toBe('Summer Patch');
    expect(el.querySelector<HTMLSelectElement>('#news-category')?.value).toBe('1');

    // Switch to create mode.
    paramMap$.next(convertToParamMap({}));
    await flush(fixture);

    expect(el.querySelector<HTMLInputElement>('#news-title-en')?.value).toBe('');
    expect(el.querySelector<HTMLSelectElement>('#news-category')?.value).toBe('');
    expect(el.textContent).toContain('Ajouter une actualité');
  });

  it('guards unsaved changes via canDeactivate and runs post-save navigation through runWithoutPrompt', async () => {
    const api = {
      listCategories: vi.fn().mockResolvedValue({ items: CATEGORIES }),
      getNews: vi.fn().mockResolvedValue({ item: NEWS_TEN }),
      createNews: vi.fn(),
      updateNews: vi.fn().mockResolvedValue({ item: NEWS_TEN, failedImages: 1 }),
      listShortcodes: vi.fn().mockResolvedValue({ shortcodes: [] }),
    };
    const session = createSessionStub();
    const overlay = {
      open: vi
        .fn()
        .mockReturnValueOnce({ afterClosed: of(false) })
        .mockReturnValueOnce({ afterClosed: of(true) }),
    };

    TestBed.configureTestingModule({
      imports: [AdminNewsEditPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: session },
        { provide: AcOverlayService, useValue: overlay },
        { provide: SiteBootstrapService, useValue: { siteUrl: (p: string) => p } },
        { provide: AdminShortcodeRegistry, useValue: { getShortcodes: vi.fn().mockResolvedValue([]) } },
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: '10' })) } },
      ],
    });

    const fixture = TestBed.createComponent(AdminNewsEditPage);
    await flush(fixture);

    const cmp = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;

    // Clean form does not prompt.
    expect(await cmp.canDeactivate()).toBe(true);
    expect(overlay.open).not.toHaveBeenCalled();

    // Editing makes form dirty and triggers confirm modal.
    setField(el.querySelector<HTMLInputElement>('#news-title-en')!, 'Spring Open Updated');
    fixture.detectChanges();

    expect(await cmp.canDeactivate()).toBe(false);
    expect(await cmp.canDeactivate()).toBe(true);
    expect(overlay.open).toHaveBeenCalledTimes(2);

    // Save navigates via runWithoutPrompt with no additional confirm prompt.
    const router = TestBed.inject(Router);
    let canLeaveDuringNav: boolean | null = null;
    vi.spyOn(router, 'navigate').mockImplementation(async () => {
      canLeaveDuringNav = await cmp.canDeactivate();
      return true;
    });

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await flush(fixture);

    expect(api.updateNews).toHaveBeenCalledWith(10, expect.objectContaining({ titleEn: 'Spring Open Updated' }));
    expect(session.notify).toHaveBeenCalledWith(expect.stringContaining('1'), 'warning');
    expect(router.navigate).toHaveBeenCalledWith(['/admin/news']);
    expect(canLeaveDuringNav).toBe(true);
    expect(overlay.open).toHaveBeenCalledTimes(2);
  });

  it('sets maxlength=255 on titles and scrolls the error alert into view on validation and save failures', async () => {
    const origScrollIntoView = Element.prototype.scrollIntoView;
    const scrollIntoViewSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewSpy;

    const api = {
      listCategories: vi.fn().mockResolvedValue({ items: CATEGORIES }),
      getNews: vi.fn().mockResolvedValue({ item: NEWS_TEN }),
      createNews: vi.fn().mockRejectedValue({ error: { error: 'Selected category does not exist.' } }),
      updateNews: vi.fn(),
      listShortcodes: vi.fn().mockResolvedValue({ shortcodes: [] }),
    };

    TestBed.configureTestingModule({
      imports: [AdminNewsEditPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: createSessionStub() },
        { provide: AcOverlayService, useValue: { open: vi.fn() } },
        { provide: SiteBootstrapService, useValue: { siteUrl: (p: string) => p } },
        { provide: AdminShortcodeRegistry, useValue: { getShortcodes: vi.fn().mockResolvedValue([]) } },
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({})) } },
      ],
    });

    const fixture = TestBed.createComponent(AdminNewsEditPage);
    try {
      await flush(fixture);
      const el = fixture.nativeElement as HTMLElement;
      const titleEn = el.querySelector<HTMLInputElement>('#news-title-en')!;
      const titleFr = el.querySelector<HTMLInputElement>('#news-title-fr')!;
      expect(titleEn.getAttribute('maxlength')).toBe('255');
      expect(titleFr.getAttribute('maxlength')).toBe('255');

      // Overlong title triggers client validation and scrolls error alert into view
      setField(titleEn, 'A'.repeat(260));
      setField(titleFr, 'Titre FR');
      el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
      await flush(fixture);

      expect(api.createNews).not.toHaveBeenCalled();
      expect(el.querySelector('[role="alert"]')?.textContent).toContain('255');
      expect(scrollIntoViewSpy).toHaveBeenCalled();

      // Server failure also scrolls error alert into view
      scrollIntoViewSpy.mockClear();
      setField(titleEn, 'Valid Title');
      const cmp = fixture.componentInstance as unknown as { contentEn: { set(v: string): void }; contentFr: { set(v: string): void } };
      cmp.contentEn.set('<p>Body EN</p>');
      cmp.contentFr.set('<p>Body FR</p>');
      el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
      await flush(fixture);

      expect(api.createNews).toHaveBeenCalledTimes(1);
      expect(el.querySelector('[role="alert"]')?.textContent).toContain('Selected category does not exist.');
      expect(scrollIntoViewSpy).toHaveBeenCalled();
    } finally {
      fixture.destroy();
      Element.prototype.scrollIntoView = origScrollIntoView;
    }
  });
});
