import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminPagesListResponse } from '../../core/admin.models';
import { AdminPagesListPage } from './pages-list.page';

const MOCK_PAGES: AdminPagesListResponse = {
  customPages: [
    {
      id: 10,
      slug: 'about',
      type: 'content',
      titleEn: 'About',
      titleFr: 'À propos',
      isVisible: true,
      sortOrder: 10,
    },
    {
      id: 11,
      slug: 'legacy-php',
      type: 'code',
      titleEn: 'Legacy PHP',
      titleFr: 'PHP hérité',
      isVisible: true,
      sortOrder: 20,
    },
  ],
  featurePages: [
    {
      slug: 'cards',
      titleEn: 'Cards',
      titleFr: 'Cartes',
      featureId: 'cards',
      featureName: 'Altered Cards',
      featureIcon: 'layers',
      featureActive: true,
      adminOnly: false,
      hidden: false,
    },
  ],
  corePages: [
    {
      id: 1,
      slug: 'news',
      titleEn: 'News',
      titleFr: 'Actualités',
      isVisible: true,
      sortOrder: 0,
      isCoreSpa: true,
    },
  ],
};

function createSessionMock(isSuperAdmin: boolean) {
  return {
    isTrueSuperAdmin: signal(isSuperAdmin),
    canCreate: vi.fn(() => true),
    canEdit: vi.fn(() => true),
    canPublish: vi.fn(() => true),
    canDelete: vi.fn(() => true),
    hasSection: vi.fn(() => true),
    notify: vi.fn(),
  };
}

describe('AdminPagesListPage', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('never renders type="code" PHP page UI and filters out legacy code entries', async () => {
    const api = {
      listPages: vi.fn().mockResolvedValue(MOCK_PAGES),
      togglePageVisible: vi.fn().mockResolvedValue({ id: 10, isVisible: false }),
      toggleFeaturePageVisibility: vi.fn().mockResolvedValue({ slug: 'cards', hidden: true }),
      deletePage: vi.fn().mockResolvedValue({ ok: true }),
    };

    TestBed.configureTestingModule({
      imports: [AdminPagesListPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: createSessionMock(true) },
      ],
    });

    const fixture = TestBed.createComponent(AdminPagesListPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const text = el.textContent ?? '';
    const html = el.innerHTML;

    // Content page is visible, legacy PHP code page is excluded.
    expect(text).toContain('about');
    expect(text).not.toContain('legacy-php');
    expect(html).not.toContain('type=code');
    expect(html).not.toContain('allow_scripts');
    expect(html).not.toContain('.php');

    // Only one create button (new content page), no code page button.
    const createLinks = el.querySelectorAll('a[href="/admin/pages/new"]');
    expect(createLinks.length).toBe(1);

    // Feature pages & Core SPA pages render for Super Admin.
    expect(text).toContain('Altered Cards');
    expect(text).toContain('SPA');
  });

  it('hides Core SPA pages table for non-Super-Admin users', async () => {
    const api = {
      listPages: vi.fn().mockResolvedValue(MOCK_PAGES),
    };

    TestBed.configureTestingModule({
      imports: [AdminPagesListPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: createSessionMock(false) },
      ],
    });

    const fixture = TestBed.createComponent(AdminPagesListPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).not.toContain('Pages système SPA');
  });
});
