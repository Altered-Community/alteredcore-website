import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminNavService } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import type {
  AdminContext,
  AllowlistEntry,
  DeckfmtPlan,
  FormatEntry,
  FormatsDocument,
  FormatsPublication,
} from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ReleaseStatusService } from '../../../core/release-status.service';
import { ALTERED_CORE } from '../../../cardref-host.provider';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { FormatsSection, type SeasonViewModel } from './formats-section';

function makeContext(canEdit = true): AdminContext {
  return {
    configured: true,
    lang: 'fr',
    actor: 'alice',
    actorId: 'u1',
    cdnUrl: '',
    communityCdnUrl: '',
    sections: {
      cards: { access: false, canEdit: false, canPublish: false },
      effects: { access: false, canEdit: false },
      catalog: { access: false, canEdit: false },
      lore: { access: false, canEdit: false },
      rulings: { access: false, canEdit: false },
      history: { access: true, canEdit: true },
      releases: { access: true, canEdit: true },
      index: { access: false, canEdit: false },
      formats: { access: true, canEdit },
      banlists: { access: true, canEdit },
    },
  };
}

const FRONTIER_FORMAT: FormatEntry = {
  code: 'frontier',
  label: 'Frontier',
  currentSeason: null,
  seasons: [
    { code: 's1', label: 'Season 1', allowlistId: 'pool-1' },
    { code: 's2', label: 'Season 2', allowlistId: 'pool-2' },
    { code: 's3', label: 'Season 3', allowlistId: 'pool-3' },
  ],
};

const BASE_DOC: FormatsDocument = {
  banlistGroups: [],
  formats: [FRONTIER_FORMAT],
};

const BASE_ALLOWLISTS: AllowlistEntry[] = [
  { id: 'pool-1', publishedVersion: 1 },
  { id: 'pool-2', publishedVersion: 2 },
  { id: 'pool-3', publishedVersion: null },
];

async function flush(fixture: { detectChanges: () => void }): Promise<void> {
  for (let i = 0; i < 8; i++) await Promise.resolve();
  fixture.detectChanges();
}

describe('FormatsSection', () => {
  const ctxSignal = signal<AdminContext | null>(makeContext(true));
  const getFormats = vi.fn<CardApiService['getFormats']>();
  const getAllowlists = vi.fn<CardApiService['getAllowlists']>();
  const getDeckfmtPlan = vi.fn<CardApiService['getDeckfmtPlan']>();
  const getFormatsPublication = vi.fn<CardApiService['getFormatsPublication']>();
  const getDeckfmtPublication = vi.fn<CardApiService['getDeckfmtPublication']>();
  const publishFormats = vi.fn<CardApiService['publishFormats']>();
  const activateSeason = vi.fn<CardApiService['activateSeason']>();
  const publishDeckfmt = vi.fn<CardApiService['publishDeckfmt']>();
  const confirmAsk = vi.fn<ConfirmService['ask']>();

  beforeEach(() => {
    vi.clearAllMocks();
    ctxSignal.set(makeContext(true));
    getFormats.mockResolvedValue(BASE_DOC);
    getAllowlists.mockResolvedValue(BASE_ALLOWLISTS);
    getDeckfmtPlan.mockResolvedValue({ kind: 'none', version: 1, revision: 0 } as DeckfmtPlan);
    getFormatsPublication.mockResolvedValue({ published: true, upToDate: true, version: 1 } as FormatsPublication);
    getDeckfmtPublication.mockResolvedValue({ publishedAt: '2026-01-01T00:00:00Z', upToDate: true });
    confirmAsk.mockResolvedValue(true);

    TestBed.configureTestingModule({
      imports: [FormatsSection],
      providers: [
        { provide: ALTERED_CORE, useValue: { baseUrl: '', page: { slug: 'cardref-formats', apiUrl: '/api/' } } },
        {
          provide: CardApiService,
          useValue: {
            getFormats,
            getAllowlists,
            getDeckfmtPlan,
            getFormatsPublication,
            getDeckfmtPublication,
            publishFormats,
            activateSeason,
            publishDeckfmt,
          },
        },
        {
          provide: AdminNavService,
          useValue: {
            state: signal({}),
            openBanlistsFromLink: vi.fn(),
            sectionUrl: (s: string) => `/admin/cardref/${s.replace(/^cardref-/, "")}`,
          },
        },
        {
          provide: ReferentialStore,
          useValue: { context: ctxSignal, uiLang: signal<'fr' | 'en'>('fr') },
        },
        {
          provide: ReleaseStatusService,
          useValue: {
            refresh: vi.fn().mockResolvedValue(undefined),
            releaseBadgeCount: signal(0),
            releasesButtonTitle: signal(''),
          },
        },
        { provide: ConfirmService, useValue: { ask: confirmAsk } },
      ],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('prefers last published season and refuses to activate an unpublished season', async () => {
    const fixture = TestBed.createComponent(FormatsSection);
    fixture.detectChanges();
    await flush(fixture);

    const comp = fixture.componentInstance as unknown as {
      seasonView: (code: string) => SeasonViewModel | null;
      setSelectedSeason: (f: string, s: string) => void;
      activateSeason: (f: FormatEntry) => Promise<void>;
    };
    expect(comp.seasonView('frontier')?.selected).toBe('s2');

    // Selecting unpublished s3 disables Activate and blocks programmatic call
    comp.setSelectedSeason('frontier', 's3');
    fixture.detectChanges();
    await comp.activateSeason(FRONTIER_FORMAT);
    expect(activateSeason).not.toHaveBeenCalled();
  });

  it('blocks publishFormats in TS when unpublished pools exist and resets outcome before actions', async () => {
    const fixture = TestBed.createComponent(FormatsSection);
    fixture.detectChanges();
    await flush(fixture);

    const comp = fixture.componentInstance as unknown as {
      publishFormats: () => Promise<void>;
      publishDeckfmt: () => Promise<void>;
      outcome: { (): { text: string } | null; set: (v: { tone: 'success'; text: string } | null) => void };
    };
    await comp.publishFormats();
    expect(publishFormats).not.toHaveBeenCalled();

    comp.outcome.set({ tone: 'success', text: 'old outcome' });
    publishDeckfmt.mockRejectedValueOnce(new Error('deckfmt fail'));
    await comp.publishDeckfmt();
    expect(comp.outcome()).toBeNull();
  });

  it('surfaces publication status fetch errors instead of swallowing them', async () => {
    getFormatsPublication.mockRejectedValueOnce(new Error('fpub 503'));
    getDeckfmtPublication.mockRejectedValueOnce(new Error('dpub 503'));
    const fixture = TestBed.createComponent(FormatsSection);
    fixture.detectChanges();
    await flush(fixture);

    expect(fixture.nativeElement.textContent).toContain('fpub 503');
    expect(fixture.nativeElement.textContent).toContain('dpub 503');
  });
});
