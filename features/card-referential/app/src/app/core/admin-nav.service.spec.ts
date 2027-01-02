import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALTERED_CORE } from '../embed/host';
import { AdminNavService } from './admin-nav.service';

function setupNav(search = '', defaultSlug = 'cardref-cards'): AdminNavService {
  window.history.replaceState(null, '', `/admin/feature${search}`);
  TestBed.configureTestingModule({
    providers: [
      AdminNavService,
      {
        provide: ALTERED_CORE,
        useValue: {
          version: 1,
          baseUrl: '',
          siteName: 'AlteredCore',
          lang: 'fr',
          theme: 'dark',
          csrf: 'tok',
          services: {},
          page: {
            plugin: 'card-referential',
            slug: defaultSlug,
            basePath: '',
            subPath: '',
            assetsUrl: '',
            apiUrl: '/api/card-referential/',
            mount: 'shadow',
          },
          fetch: globalThis.fetch,
          setTitle: () => undefined,
          getMount: () => {
            throw new Error('unused');
          },
        },
      },
    ],
  });
  return TestBed.inject(AdminNavService);
}

describe('AdminNavService', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/admin/feature');
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('scopes readUrlState strictly to the active section', () => {
    const nav = setupNav('?section=cardref-lore&q=lyra&page=3&family=42&batch=not-a-uuid&type=SPELL');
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
    const nav1 = setupNav(`?section=cardref-history&batch=${validUuid}&change=99999999999999999999`);
    expect(nav1.state().history.batchId).toBe(validUuid.toLowerCase());
    expect(nav1.state().history.changeId).toBeNull();

    TestBed.resetTestingModule();
    const nav2 = setupNav('?section=cardref-history&batch=invalid-batch&change=42');
    expect(nav2.state().history.batchId).toBeNull();
    expect(nav2.state().history.changeId).toBe(42);
  });

  it('clears changeId/batchId when openHistory is called with list filters', () => {
    const nav = setupNav('?section=cardref-history&change=12');
    expect(nav.state().history.changeId).toBe(12);
    nav.openHistory({ domain: 'cards' });
    expect(nav.state().history.changeId).toBeNull();
    expect(nav.state().history.batchId).toBeNull();
    expect(nav.state().history.domain).toBe('cards');
    expect(window.location.search).toContain('domain=cards');
    expect(window.location.search).not.toContain('change=');
  });

  it('supports catalog and effects URL state', () => {
    const nav = setupNav('?section=cardref-catalog&tab=artists&ref=42&q=yoshi');
    expect(nav.state().catalog).toEqual({ tab: 'artists', ref: '42', creating: false, q: 'yoshi' });
    nav.openEffects({ q: 'draw', type: 'Output', slot: 'MAIN_EFFECT', page: 2, id: 7 });
    expect(nav.state().section).toBe('cardref-effects');
    expect(window.location.search).toBe('?section=cardref-effects&q=draw&type=Output&slot=MAIN_EFFECT&page=2&id=7');
  });

  it('blocks navigation when an unsaved guard returns false and allows runWithoutGuard', async () => {
    const nav = setupNav('?section=cardref-cards&family=1');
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
});
