import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminNavService, type AdminNavState } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import type { AdminContext, RulingItem } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ReleaseStatusService } from '../../../core/release-status.service';
import { ALTERED_CORE } from '../../../cardref-host.provider';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { ToastService } from '../../../ui/toast/toast.service';
import { RulingsSection } from './rulings-section';

function makeContext(canEdit = true): AdminContext {
  return {
    configured: true,
    lang: 'fr',
    actor: 'alice',
    actorId: 'u1',
    cdnUrl: '',
    communityCdnUrl: '',
    sections: {
      cards: { access: true, canEdit: true, canPublish: false },
      effects: { access: false, canEdit: false },
      catalog: { access: false, canEdit: false },
      lore: { access: true, canEdit },
      rulings: { access: true, canEdit },
      history: { access: true, canEdit: true },
      releases: { access: false, canEdit: false },
      index: { access: false, canEdit: false },
      formats: { access: false, canEdit: false },
      banlists: { access: false, canEdit: false },
    },
  };
}

function makeNavState(rulingsPatch: Partial<AdminNavState['rulings']> = {}): AdminNavState {
  return {
    section: 'cardref-rulings',
    familyId: null,
    printRef: null,
    creating: false,
    q: '',
    type: '',
    page: 1,
    catalog: { tab: 'sets', ref: null, creating: false, q: '' },
    effects: { q: '', type: '', slot: '', page: 1, id: null },
    history: {
      domain: '',
      level: null,
      familyId: null,
      printRef: null,
      entityType: '',
      entityKey: '',
      status: '',
      revertState: '',
      releaseVersion: null,
      category: '',
      mine: false,
      source: '',
      q: '',
      page: 1,
      changeId: null,
      batchId: null,
    },
    lore: { q: '', unresolved: false, page: 1, id: null, creating: false, familyId: null },
    rulings: { q: '', familyId: null, page: 1, id: null, creating: false, ...rulingsPatch },
    releases: { tab: 'pending', page: 1, entityType: '', mine: false },
    index: { buildId: null },
    banlists: { listKey: '' },
  };
}

function makeRuling(id: string, overrides: Partial<RulingItem> = {}): RulingItem {
  return {
    id,
    cardFamilyId: 10,
    familyName: { fr_FR: 'A Cappella', en_US: 'A Cappella' },
    date: '2026-01-10',
    source: 'FAQ',
    scope: [],
    title: { en_US: 'Timing' },
    question: { en_US: 'Q?', fr_FR: 'Q ?' },
    answer: { en_US: 'A.', fr_FR: 'R.' },
    ...overrides,
  };
}

describe('RulingsSection', () => {
  const navState = signal<AdminNavState>(makeNavState());
  const ctxSignal = signal<AdminContext | null>(makeContext(true));
  const getRuling = vi.fn<CardApiService['getRuling']>();
  const getRulingScopeChoices = vi.fn<CardApiService['getRulingScopeChoices']>();
  const getFamily = vi.fn<CardApiService['getFamily']>();
  const searchRulings = vi.fn<CardApiService['searchRulings']>();
  const updateRuling = vi.fn<CardApiService['updateRuling']>();
  const getHistory = vi.fn<CardApiService['getHistory']>();
  const toastShow = vi.fn<ToastService['show']>();

  beforeEach(() => {
    vi.clearAllMocks();
    navState.set(makeNavState());
    ctxSignal.set(makeContext(true));
    searchRulings.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 50 });
    getRulingScopeChoices.mockResolvedValue([]);
    getHistory.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, draftCount: 0 });

    TestBed.configureTestingModule({
      imports: [RulingsSection],
      providers: [
        { provide: ALTERED_CORE, useValue: { baseUrl: '', page: { slug: 'cardref-rulings', apiUrl: '/api/' } } },
        {
          provide: CardApiService,
          useValue: { getRuling, getRulingScopeChoices, getFamily, searchRulings, updateRuling, getHistory },
        },
        {
          provide: AdminNavService,
          useValue: {
            state: navState,
            openRulings: vi.fn(),
            openRulingsFromLink: vi.fn(),
            openFamilyFromLink: vi.fn(),
            registerUnsavedGuard: vi.fn(() => () => undefined),
            runWithoutGuard: <T>(fn: () => T): T => fn(),
            sectionUrl: (s: string) => `/admin/cardref/${s.replace(/^cardref-/, "")}`,
          },
        },
        {
          provide: ReferentialStore,
          useValue: {
            context: ctxSignal,
            uiLang: signal<'fr' | 'en'>('fr'),
            ensureReferentialsLoaded: vi.fn().mockResolvedValue(undefined),
            rarityName: (r: string) => r,
            factionName: (f: string) => f,
          },
        },
        {
          provide: ReleaseStatusService,
          useValue: {
            refresh: vi.fn().mockResolvedValue(undefined),
            releaseBadgeCount: signal(0),
            releasesButtonTitle: signal(''),
          },
        },
        { provide: ConfirmService, useValue: { ask: vi.fn().mockResolvedValue(true) } },
        { provide: ToastService, useValue: { show: toastShow } },
      ],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('renders ruling form including literal {J}..{D}/{1} hint without NG0702 and keeps history mounted on save', async () => {
    getRuling.mockResolvedValueOnce({
      ruling: makeRuling('01a241c6-be91-7a41-a104-964c7217189f', {
        title: { de_DE: 'Nur Titel' },
        question: { en_US: 'Q?', fr_FR: 'Q ?' },
        answer: { en_US: 'A.', fr_FR: 'R.' },
      }),
      scopeChoices: [],
    });
    updateRuling.mockResolvedValueOnce(
      makeRuling('01a241c6-be91-7a41-a104-964c7217189f', {
        question: { en_US: 'Q?', fr_FR: 'Q updated' },
      }),
    );
    navState.set(makeNavState({ id: '01a241c6-be91-7a41-a104-964c7217189f' }));
    const fixture = TestBed.createComponent(RulingsSection);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const form = fixture.nativeElement.querySelector('form') as HTMLFormElement;
    const hist = fixture.nativeElement.querySelector('ac-entity-history');
    expect(form).not.toBeNull();
    expect(hist).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('{J}, {H}, {R}, {T}, {D}');
    expect(fixture.nativeElement.textContent).toContain('{1}');

    // de_DE has only title filled -> must stay open!
    const deDetails = (fixture.nativeElement.querySelector('#cr-ruling-title-de_DE') as HTMLElement).closest('details') as HTMLDetailsElement;
    expect(deDetails.open).toBe(true);

    // Clearing question in de_DE must NOT slam <details> shut
    const frQ = fixture.nativeElement.querySelector('#cr-ruling-q-fr_FR') as HTMLTextAreaElement;
    frQ.value = 'Q updated\r\n';
    frQ.dispatchEvent(new Event('input'));
    const deQ = fixture.nativeElement.querySelector('#cr-ruling-q-de_DE') as HTMLTextAreaElement;
    deQ.value = '';
    deQ.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(deDetails.open).toBe(true);

    // Diff omits unchanged title/answer (sent as {}), sends normalized question diff
    getRuling.mockResolvedValueOnce({
      ruling: makeRuling('01a241c6-be91-7a41-a104-964c7217189f', {
        question: { en_US: 'Q?', fr_FR: 'Q updated' },
      }),
      scopeChoices: [],
    });
    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(updateRuling).toHaveBeenCalledWith(
      '01a241c6-be91-7a41-a104-964c7217189f',
      expect.objectContaining({
        title: {},
        question: { fr_FR: 'Q updated' },
        answer: {},
      }),
    );
    expect(fixture.nativeElement.querySelector('form')).toBe(form);
    expect(fixture.nativeElement.querySelector('ac-entity-history')).toBe(hist);
  });

  it('resets form signals and hides <form> when loadDetail(id) fails', async () => {
    getRuling.mockResolvedValueOnce({ ruling: makeRuling('r1', { source: 'OldSource' }), scopeChoices: [] });
    navState.set(makeNavState({ id: 'r1' }));
    const fixture = TestBed.createComponent(RulingsSection);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect((fixture.nativeElement.querySelector('#cr-ruling-source') as HTMLInputElement).value).toBe('OldSource');

    getRuling.mockRejectedValueOnce(new Error('HTTP 500'));
    navState.set(makeNavState({ id: 'r2' }));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('form')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('HTTP 500');
  });

  it('ignores stale getFamily response in initCreate when nav changes (formSeq guard)', async () => {
    let resolveFam!: (v: unknown) => void;
    getFamily.mockReturnValueOnce(
      new Promise((res) => {
        resolveFam = res;
      }) as never,
    );
    navState.set(makeNavState({ creating: true, familyId: 99 }));
    const fixture = TestBed.createComponent(RulingsSection);
    fixture.detectChanges();

    navState.set(makeNavState({ creating: true, familyId: null }));
    fixture.detectChanges();
    resolveFam({ family: { id: 99, name: { fr_FR: 'StaleFamily' } }, prints: [] });
    await fixture.whenStable();
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as { familyName: () => string };
    expect(comp.familyName()).toBe('');
  });

  it('filters empty/whitespace values out of langsSummary', () => {
    const fixture = TestBed.createComponent(RulingsSection);
    const comp = fixture.componentInstance as unknown as { langsSummary: (r: RulingItem) => string };
    const summary = comp.langsSummary(
      makeRuling('r1', { question: { en_US: 'Hello', fr_FR: '   ', de_DE: '', es_ES: 'Hola' } }),
    );
    expect(summary).toBe('EN ES');
  });
});
