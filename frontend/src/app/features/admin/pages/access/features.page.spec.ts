import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AcOverlayService } from '../../../../ui/overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminFeaturesListResponse } from '../../core/admin.models';
import { AdminFeaturesPage } from './features.page';

const MOCK_FEATURES: AdminFeaturesListResponse = {
  activeCount: 2,
  totalCount: 3,
  items: [
    {
      id: 'cards',
      name: 'Altered Cards',
      descriptionEn: 'Card catalog browser and playset tracker.',
      descriptionFr: 'Catalogue de cartes et suivi de playset.',
      icon: 'layers',
      core: true,
      active: true,
      pages: [
        { slug: 'cards', titleEn: 'Cards', titleFr: 'Cartes', adminOnly: false, hidden: false },
        { slug: 'bgatester', titleEn: 'Test Team', titleFr: 'Équipe de tests', adminOnly: false, hidden: true },
      ],
      apiCount: 2,
      services: [{ id: 'collection', label: 'Collection API', ok: true, optional: true }],
      adminSections: [
        {
          section: 'altered-json',
          labelEn: 'Altered JSON',
          labelFr: 'Altered JSON',
          icon: 'code',
          accessible: true,
        },
        {
          section: 'uniques-format',
          labelEn: 'Uniques format',
          labelFr: 'Format des Uniques',
          icon: 'sparkles',
          accessible: false,
        },
      ],
    },
    {
      id: 'events',
      name: 'Events',
      descriptionEn: 'Unified events calendar.',
      descriptionFr: 'Calendrier unifié des événements.',
      icon: 'calendar',
      core: false,
      active: true,
      pages: [
        { slug: 'events', titleEn: 'Events', titleFr: 'Événements', adminOnly: false, hidden: false },
        {
          slug: 're-bga-json-download',
          titleEn: 'BGA JSON download',
          titleFr: 'Téléchargement JSON BGA',
          adminOnly: true,
          hidden: false,
        },
      ],
      apiCount: 1,
      services: [{ id: 'events', label: 'GameApi', ok: false, optional: false }],
      adminSections: [
        {
          section: 'events-settings',
          labelEn: 'Events Settings',
          labelFr: 'Paramètres Événements',
          icon: 'settings',
          accessible: true,
        },
      ],
    },
    {
      id: 'card-referential',
      name: 'Card referential',
      descriptionEn: 'Card referential administration.',
      descriptionFr: 'Administration du référentiel de cartes.',
      icon: 'layers',
      core: false,
      active: false,
      pages: [],
      apiCount: 0,
      services: [],
      adminSections: [
        {
          section: 'cardref-cards',
          labelEn: 'Referential · Cards',
          labelFr: 'Référentiel · Cartes',
          icon: 'layers',
          accessible: true,
        },
      ],
    },
  ],
};

function createSessionStub() {
  return {
    canEdit: vi.fn().mockReturnValue(true),
    hasSection: vi.fn().mockReturnValue(true),
    ensureLoaded: vi.fn().mockResolvedValue(null),
    notify: vi.fn(),
  };
}

describe('AdminFeaturesPage', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('lists features with active count, page pills, service statuses, and mapped Angular admin links', async () => {
    const api = {
      listFeatures: vi.fn().mockResolvedValue(MOCK_FEATURES),
      setFeatureActive: vi.fn().mockResolvedValue({ id: 'events', active: false }),
    };
    const session = createSessionStub();
    const overlay = { open: vi.fn() };

    TestBed.configureTestingModule({
      imports: [AdminFeaturesPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: session },
        { provide: AcOverlayService, useValue: overlay },
      ],
    });

    const fixture = TestBed.createComponent(AdminFeaturesPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(api.listFeatures).toHaveBeenCalledWith({ q: undefined, status: undefined });
    expect(el.textContent).toContain('2 / 3');
    expect(el.querySelector('a[href="/admin/pages"]')).not.toBeNull();
    expect(el.querySelector('a[href="/pages/cards"]')).not.toBeNull();
    expect(el.querySelector('a[href="/pages/bgatester"]')?.textContent).toContain('masqué');
    expect(el.textContent).toContain('/re-bga-json-download · admin');
    expect(el.querySelector('a[href="/admin/features/cards/json"]')).not.toBeNull();
    expect(el.querySelector('a[href="/admin/features/cards/uniques-format"]')).toBeNull();
    expect(el.querySelector('a[href="/admin/features/events"]')).not.toBeNull();
    expect(el.querySelector('a[href="/admin/cardref/cards"]')).not.toBeNull();
  });

  it('filters features by search query and status and supports reset', async () => {
    const api = {
      listFeatures: vi.fn().mockResolvedValue(MOCK_FEATURES),
      setFeatureActive: vi.fn(),
    };
    const session = createSessionStub();
    const overlay = { open: vi.fn() };

    TestBed.configureTestingModule({
      imports: [AdminFeaturesPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: session },
        { provide: AcOverlayService, useValue: overlay },
      ],
    });

    const fixture = TestBed.createComponent(AdminFeaturesPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const searchInput = el.querySelector<HTMLInputElement>('#features-search-q');
    if (searchInput) {
      searchInput.value = 'events';
      searchInput.dispatchEvent(new Event('input'));
    }
    el.querySelector<HTMLFormElement>('form.admin-toolbar')?.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(api.listFeatures).toHaveBeenLastCalledWith({ q: 'events', status: undefined });

    const statusSelect = el.querySelector<HTMLSelectElement>('#features-filter-status');
    if (statusSelect) {
      statusSelect.value = 'inactive';
      statusSelect.dispatchEvent(new Event('change'));
    }
    await fixture.whenStable();
    fixture.detectChanges();

    expect(api.listFeatures).toHaveBeenLastCalledWith({ q: 'events', status: 'inactive' });

    const resetBtn = Array.from(el.querySelectorAll<HTMLButtonElement>('form.admin-toolbar button[type="button"]'))[0];
    resetBtn?.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(api.listFeatures).toHaveBeenLastCalledWith({ q: undefined, status: undefined });
  });

  it('toggles non-core feature directly without confirm and refreshes session', async () => {
    const api = {
      listFeatures: vi.fn().mockResolvedValue(MOCK_FEATURES),
      setFeatureActive: vi.fn().mockResolvedValue({ id: 'events', active: false }),
    };
    const session = createSessionStub();
    const overlay = { open: vi.fn() };

    TestBed.configureTestingModule({
      imports: [AdminFeaturesPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: session },
        { provide: AcOverlayService, useValue: overlay },
      ],
    });

    const fixture = TestBed.createComponent(AdminFeaturesPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const eventsBtn = el.querySelector<HTMLButtonElement>('tr[data-feature-id="events"] button[acButton]');
    eventsBtn?.click();
    await fixture.whenStable();

    expect(overlay.open).not.toHaveBeenCalled();
    expect(api.setFeatureActive).toHaveBeenCalledWith('events', false);
    expect(session.ensureLoaded).toHaveBeenCalledWith(true);
    expect(api.listFeatures).toHaveBeenCalledTimes(2);
  });

  it('prompts danger openConfirm before deactivating a core feature and refreshes session only when confirmed', async () => {
    const api = {
      listFeatures: vi.fn().mockResolvedValue(MOCK_FEATURES),
      setFeatureActive: vi.fn().mockResolvedValue({ id: 'cards', active: false }),
    };
    const session = createSessionStub();
    const overlay = {
      open: vi
        .fn()
        .mockReturnValueOnce({ afterClosed: of(false) })
        .mockReturnValueOnce({ afterClosed: of(true) }),
    };

    TestBed.configureTestingModule({
      imports: [AdminFeaturesPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: session },
        { provide: AcOverlayService, useValue: overlay },
      ],
    });

    const fixture = TestBed.createComponent(AdminFeaturesPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const cardsBtn = el.querySelector<HTMLButtonElement>('tr[data-feature-id="cards"] button[acButton]');

    // First attempt: user cancels
    cardsBtn?.click();
    await fixture.whenStable();

    expect(overlay.open).toHaveBeenCalledTimes(1);
    expect(overlay.open.mock.calls[0][1].data.danger).toBe(true);
    expect(api.setFeatureActive).not.toHaveBeenCalled();
    expect(session.ensureLoaded).not.toHaveBeenCalled();

    // Second attempt: user confirms
    cardsBtn?.click();
    await fixture.whenStable();

    expect(overlay.open).toHaveBeenCalledTimes(2);
    expect(api.setFeatureActive).toHaveBeenCalledWith('cards', false);
    expect(session.ensureLoaded).toHaveBeenCalledWith(true);
    expect(api.listFeatures).toHaveBeenCalledTimes(2);
  });

  it('reacts to queryParamMap changes and ignores stale responses', async () => {
    let resolveFirst!: (value: AdminFeaturesListResponse) => void;
    const firstPromise = new Promise<AdminFeaturesListResponse>((resolve) => {
      resolveFirst = resolve;
    });
    const secondResponse: AdminFeaturesListResponse = {
      activeCount: 1,
      totalCount: 1,
      items: [MOCK_FEATURES.items[1]],
    };
    const queryParamMap$ = new BehaviorSubject(convertToParamMap({ q: 'old' }));
    const api = {
      listFeatures: vi.fn().mockReturnValueOnce(firstPromise).mockResolvedValueOnce(secondResponse),
      setFeatureActive: vi.fn(),
    };
    const session = createSessionStub();
    const overlay = { open: vi.fn() };

    TestBed.configureTestingModule({
      imports: [AdminFeaturesPage],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: AdminSessionService, useValue: session },
        { provide: AcOverlayService, useValue: overlay },
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParamMap$.asObservable() } },
      ],
    });

    const fixture = TestBed.createComponent(AdminFeaturesPage);
    fixture.detectChanges();

    queryParamMap$.next(convertToParamMap({ q: 'events', status: 'active' }));
    await fixture.whenStable();
    fixture.detectChanges();

    resolveFirst(MOCK_FEATURES);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(api.listFeatures).toHaveBeenNthCalledWith(1, { q: 'old', status: undefined });
    expect(api.listFeatures).toHaveBeenNthCalledWith(2, { q: 'events', status: 'active' });
    expect(el.textContent).toContain('1 / 1');
    expect(el.querySelector('tr[data-feature-id="cards"]')).toBeNull();
    expect(el.querySelector('tr[data-feature-id="events"]')).not.toBeNull();
  });
});
