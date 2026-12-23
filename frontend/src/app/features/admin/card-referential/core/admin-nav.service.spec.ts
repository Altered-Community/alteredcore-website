import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALTERED_CORE } from '../cardref-host.provider';
import { AdminNavService, cardRefUnsavedGuard } from './admin-nav.service';

@Component({
  selector: 'app-cardref-nav-test-stub',
  template: '',
})
class TestSectionStub {}

function mockHost(defaultSlug = 'cardref-cards') {
  return {
    baseUrl: '',
    siteName: 'AlteredCore',
    lang: 'fr' as const,
    theme: 'dark' as const,
    csrf: 'tok',
    services: {},
    page: {
      slug: defaultSlug,
      basePath: '/admin/cardref',
      assetsUrl: '/assets/card-renderer',
      apiUrl: '/api/card-referential/',
    },
    setTitle: () => undefined,
  };
}

function setupNav(pathAndQuery = '/admin/cardref/cards', defaultSlug = 'cardref-cards'): AdminNavService {
  window.history.replaceState(null, '', pathAndQuery);
  TestBed.configureTestingModule({
    providers: [
      AdminNavService,
      { provide: ALTERED_CORE, useValue: mockHost(defaultSlug) },
    ],
  });
  return TestBed.inject(AdminNavService);
}

describe('AdminNavService', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/admin/cardref/cards');
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('scopes readUrlState strictly to the active section', () => {
    const nav = setupNav('/admin/cardref/lore?q=lyra&page=3&family=42&batch=not-a-uuid&type=SPELL');
    const st = nav.state();
    expect(st.section).toBe('cardref-lore');
    expect(st.lore.q).toBe('lyra');
    expect(st.lore.page).toBe(3);
    expect(st.lore.familyId).toBe(42);
    // Cross-section state must stay defaulted
    expect(st.q).toBe('');
    expect(st.page).toBe(1);
    expect(st.familyId).toBeNull();
    expect(st.type).toBe('');
    expect(st.history.q).toBe('');
    expect(st.history.batchId).toBeNull();
    expect(st.rulings.q).toBe('');
  });

  it('validates batchId as UUID and rejects unsafe integers', () => {
    const validUuid = '01A241C6-BE91-7A41-A104-964C7217189F';
    const nav1 = setupNav(`/admin/cardref/history?batch=${validUuid}&change=99999999999999999999`);
    expect(nav1.state().history.batchId).toBe(validUuid.toLowerCase());
    expect(nav1.state().history.changeId).toBeNull();

    TestBed.resetTestingModule();
    const nav2 = setupNav('/admin/cardref/history?batch=invalid-batch&change=42');
    expect(nav2.state().history.batchId).toBeNull();
    expect(nav2.state().history.changeId).toBe(42);
  });

  it('clears changeId/batchId when openHistory is called with list filters', async () => {
    TestBed.configureTestingModule({
      providers: [
        AdminNavService,
        { provide: ALTERED_CORE, useValue: mockHost('cardref-history') },
        provideRouter([
          {
            path: 'admin/cardref',
            children: [{ path: 'history', component: TestSectionStub }],
          },
        ]),
      ],
    });
    const router = TestBed.inject(Router);
    const nav = TestBed.inject(AdminNavService);

    await router.navigateByUrl('/admin/cardref/history?change=12');
    expect(nav.state().history.changeId).toBe(12);
    nav.openHistory({ domain: 'cards' });
    await new Promise((r) => setTimeout(r, 0));
    expect(nav.state().history.changeId).toBeNull();
    expect(nav.state().history.batchId).toBeNull();
    expect(nav.state().history.domain).toBe('cards');
    expect(router.url).toBe('/admin/cardref/history?domain=cards');
  });

  it('supports catalog and effects URL state and canonical /admin/cardref/* paths', async () => {
    TestBed.configureTestingModule({
      providers: [
        AdminNavService,
        { provide: ALTERED_CORE, useValue: mockHost() },
        provideRouter([
          {
            path: 'admin/cardref',
            children: [
              { path: 'catalog', component: TestSectionStub },
              { path: 'effects', component: TestSectionStub },
            ],
          },
        ]),
      ],
    });
    const router = TestBed.inject(Router);
    const nav = TestBed.inject(AdminNavService);

    await router.navigateByUrl('/admin/cardref/catalog?tab=artists&ref=42&q=yoshi');
    expect(nav.state().catalog).toEqual({ tab: 'artists', ref: '42', creating: false, q: 'yoshi' });
    nav.openEffects({ q: 'draw', type: 'Output', slot: 'MAIN_EFFECT', page: 2, id: 7 });
    await new Promise((r) => setTimeout(r, 0));
    expect(nav.state().section).toBe('cardref-effects');
    expect(router.url).toBe('/admin/cardref/effects?q=draw&type=Output&slot=MAIN_EFFECT&page=2&id=7');
    expect(nav.sectionUrl('cardref-cards', { family: 5, print: 'ALT_CORE_B_AX_01_C' })).toBe(
      '/admin/cardref/cards?family=5&print=ALT_CORE_B_AX_01_C',
    );
  });

  it('blocks navigation when an unsaved guard returns false and allows runWithoutGuard', async () => {
    const nav = setupNav('/admin/cardref/cards?family=1');
    const guard = vi.fn().mockResolvedValue(false);
    const unregister = nav.registerUnsavedGuard(guard);

    nav.openHistory({ domain: 'cards' });
    await Promise.resolve();
    await Promise.resolve();
    expect(guard).toHaveBeenCalledTimes(1);
    expect(nav.state().section).toBe('cardref-cards');

    nav.runWithoutGuard(() => nav.openHistory({ domain: 'cards' }));
    expect(nav.state().section).toBe('cardref-history');

    unregister();
    guard.mockClear();
    nav.openFormats();
    expect(guard).not.toHaveBeenCalled();
    expect(nav.state().section).toBe('cardref-formats');
  });

  it('syncs with Angular Router paths and query params without full page reloads', async () => {
    TestBed.configureTestingModule({
      providers: [
        AdminNavService,
        { provide: ALTERED_CORE, useValue: mockHost() },
        provideRouter([
          {
            path: 'admin/cardref',
            children: [
              { path: 'cards', component: TestSectionStub, canDeactivate: [cardRefUnsavedGuard] },
              { path: 'history', component: TestSectionStub, canDeactivate: [cardRefUnsavedGuard] },
              { path: 'lore', component: TestSectionStub, canDeactivate: [cardRefUnsavedGuard] },
            ],
          },
        ]),
      ],
    });
    const router = TestBed.inject(Router);
    const nav = TestBed.inject(AdminNavService);

    await router.navigateByUrl('/admin/cardref/cards?family=17&print=ALT_CORE_B_AX_01_C');
    expect(nav.state().section).toBe('cardref-cards');
    expect(nav.state().familyId).toBe(17);
    expect(nav.state().printRef).toBe('ALT_CORE_B_AX_01_C');

    nav.openHistory({ domain: 'cards', familyId: 17 });
    await new Promise((r) => setTimeout(r, 0));
    expect(router.url).toBe('/admin/cardref/history?domain=cards&family=17');
    expect(nav.state().section).toBe('cardref-history');

    // Unsaved guard blocks direct Router sidebar navigation too
    const guard = vi.fn().mockReturnValue(false);
    const unregister = nav.registerUnsavedGuard(guard);
    const moved = await router.navigateByUrl('/admin/cardref/lore');
    expect(moved).toBe(false);
    expect(guard).toHaveBeenCalledTimes(1);
    expect(router.url).toBe('/admin/cardref/history?domain=cards&family=17');

    unregister();
    const movedAfter = await router.navigateByUrl('/admin/cardref/lore?q=axiom');
    expect(movedAfter).toBe(true);
    expect(nav.state().section).toBe('cardref-lore');
    expect(nav.state().lore.q).toBe('axiom');
  });

  it('does not update state when router.navigate resolves to false', async () => {
    TestBed.configureTestingModule({
      providers: [
        AdminNavService,
        { provide: ALTERED_CORE, useValue: mockHost() },
        provideRouter([
          {
            path: 'admin/cardref',
            children: [
              { path: 'cards', component: TestSectionStub, canDeactivate: [cardRefUnsavedGuard] },
              { path: 'history', component: TestSectionStub, canDeactivate: [cardRefUnsavedGuard] },
            ],
          },
        ]),
      ],
    });
    const router = TestBed.inject(Router);
    const nav = TestBed.inject(AdminNavService);

    await router.navigateByUrl('/admin/cardref/cards?family=17');
    expect(nav.state().section).toBe('cardref-cards');

    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(false);
    nav.openHistory({ domain: 'cards' });
    await new Promise((r) => setTimeout(r, 0));

    expect(navigateSpy).toHaveBeenCalledTimes(1);
    expect(nav.state().section).toBe('cardref-cards');
    expect(nav.state().familyId).toBe(17);
  });
});
