import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminNavService, type AdminNavState } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import type { AdminContext, BanlistView, FormatsDocument, FormatsPublication } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ReleaseStatusService } from '../../../core/release-status.service';
import { ALTERED_CORE } from '../../../cardref-host.provider';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { ToastService } from '../../../ui/toast/toast.service';
import { BanlistsSection } from './banlists-section';

function makeNavState(listKey = ''): AdminNavState {
  return {
    section: 'cardref-banlists',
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
    rulings: { q: '', familyId: null, page: 1, id: null, creating: false },
    releases: { tab: 'pending', page: 1, entityType: '', mine: false },
    index: { buildId: null },
    banlists: { listKey },
  };
}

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
      lore: { access: false, canEdit: false },
      rulings: { access: false, canEdit: false },
      history: { access: true, canEdit: true },
      releases: { access: false, canEdit: false },
      index: { access: false, canEdit: false },
      formats: { access: true, canEdit },
      banlists: { access: true, canEdit },
    },
  };
}

const BASE_DOC: FormatsDocument = {
  banlistGroups: [{ code: 'constructed', label: 'Constructed', formats: ['standard'], banned: ['AX_01'], suspended: ['OR_02'] }],
  formats: [{ code: 'standard', label: 'Standard', banned: [], suspended: [] }],
};

async function flush(fixture: { detectChanges: () => void }): Promise<void> {
  for (let i = 0; i < 8; i++) await Promise.resolve();
  fixture.detectChanges();
}

describe('BanlistsSection', () => {
  const navState = signal<AdminNavState>(makeNavState('group:constructed'));
  const getFormats = vi.fn<CardApiService['getFormats']>();
  const getFormatsPublication = vi.fn<CardApiService['getFormatsPublication']>();
  const getBanlistEntries = vi.fn<CardApiService['getBanlistEntries']>();
  const saveBanlist = vi.fn<CardApiService['saveBanlist']>();
  const getHistory = vi.fn<CardApiService['getHistory']>();
  const toastShow = vi.fn<ToastService['show']>();

  beforeEach(() => {
    vi.clearAllMocks();
    navState.set(makeNavState('group:constructed'));
    getFormats.mockResolvedValue(BASE_DOC);
    getFormatsPublication.mockResolvedValue({ published: true, upToDate: false, version: 1 } as FormatsPublication);
    getBanlistEntries.mockResolvedValue([{ entry: 'AX_01', familyId: 1, name: { fr_FR: 'Carte 1' } }]);
    getHistory.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, draftCount: 0 });

    TestBed.configureTestingModule({
      imports: [BanlistsSection],
      providers: [
        { provide: ALTERED_CORE, useValue: { baseUrl: '', page: { slug: 'cardref-banlists', apiUrl: '/api/' } } },
        { provide: CardApiService, useValue: { getFormats, getFormatsPublication, getBanlistEntries, saveBanlist, getHistory } },
        {
          provide: AdminNavService,
          useValue: {
            state: navState,
            openFormatsFromLink: vi.fn(),
            openBanlistsFromLink: vi.fn(),
            openFamilyFromLink: vi.fn(),
            registerUnsavedGuard: vi.fn(() => () => undefined),
            sectionUrl: (s: string) => `/admin/cardref/${s.replace(/^cardref-/, "")}`,
          },
        },
        {
          provide: ReferentialStore,
          useValue: { context: signal(makeContext(true)), uiLang: signal<'fr' | 'en'>('fr') },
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

  it('preserves unsaved Suspended drafts when saving Banned and resets drafts when switching listKey', async () => {
    const fixture = TestBed.createComponent(BanlistsSection);
    fixture.detectChanges();
    await flush(fixture);

    const comp = fixture.componentInstance as unknown as {
      addText: () => Record<'Banned' | 'Suspended', string>;
      reasonText: () => Record<'Banned' | 'Suspended', string>;
      removeTicked: () => Record<'Banned' | 'Suspended', string[]>;
      setAdd: (k: 'Banned' | 'Suspended', v: string) => void;
      setReason: (k: 'Banned' | 'Suspended', v: string) => void;
      toggleRemove: (k: 'Banned' | 'Suspended', entry: string) => void;
      saveKind: (ev: Event, k: 'Banned' | 'Suspended') => Promise<void>;
    };

    comp.setAdd('Banned', 'LY_03');
    comp.setReason('Banned', 'Too strong');
    comp.setAdd('Suspended', 'MU_04');
    comp.setReason('Suspended', 'Watchlist');
    comp.toggleRemove('Suspended', 'OR_02');

    saveBanlist.mockResolvedValueOnce({ banned: ['AX_01', 'LY_03'], suspended: ['OR_02'] });
    getFormats.mockResolvedValueOnce({
      banlistGroups: [{ code: 'constructed', label: 'Constructed', formats: ['standard'], banned: ['AX_01', 'LY_03'], suspended: ['OR_02'] }],
      formats: [{ code: 'standard', label: 'Standard', banned: [], suspended: [] }],
    });

    await comp.saveKind(new Event('submit'), 'Banned');
    await flush(fixture);

    expect(comp.addText().Banned).toBe('');
    expect(comp.reasonText().Banned).toBe('');
    expect(comp.addText().Suspended).toBe('MU_04');
    expect(comp.reasonText().Suspended).toBe('Watchlist');
    expect(comp.removeTicked().Suspended).toEqual(['OR_02']);

    // Switching to another listKey resets both kinds
    navState.set(makeNavState('standard'));
    fixture.detectChanges();
    await flush(fixture);
    expect(comp.addText().Suspended).toBe('');
    expect(comp.removeTicked().Suspended).toEqual([]);
  });

  it('handles empty group wording, descriptive checkbox aria-label, and publication error', async () => {
    getFormatsPublication.mockRejectedValueOnce(new Error('pub 500'));
    const fixture = TestBed.createComponent(BanlistsSection);
    fixture.detectChanges();
    await flush(fixture);

    expect(fixture.nativeElement.textContent).toContain('pub 500');
    const cb = fixture.nativeElement.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(cb.getAttribute('aria-label')).toContain('AX_01');
    expect(cb.getAttribute('aria-label')).not.toBe('AX_01');

    const comp = fixture.componentInstance as unknown as {
      scopeDescription: (l: BanlistView) => string;
    };
    const emptyDesc = comp.scopeDescription({
      key: 'group:empty',
      tab: 'group:empty',
      route: '/api/admin/banlist-groups/empty/banlist',
      season: null,
      group: 'empty',
      label: 'Empty',
      formatLabel: null,
      members: [],
      banned: [],
      suspended: [],
      kinds: ['Banned', 'Suspended'],
      allowBanned: false,
      allowSuspended: false,
    });
    expect(emptyDesc).not.toContain(': .');
  });

  it('disables form controls inside <fieldset> while savingKind is active', async () => {
    let resolveSave!: (v: unknown) => void;
    saveBanlist.mockReturnValueOnce(
      new Promise((res) => {
        resolveSave = res;
      }) as never,
    );
    const fixture = TestBed.createComponent(BanlistsSection);
    fixture.detectChanges();
    await flush(fixture);

    const comp = fixture.componentInstance as unknown as {
      setAdd: (k: 'Banned' | 'Suspended', v: string) => void;
      saveKind: (ev: Event, k: 'Banned' | 'Suspended') => Promise<void>;
    };
    comp.setAdd('Banned', 'LY_03');
    const p = comp.saveKind(new Event('submit'), 'Banned');
    fixture.detectChanges();

    const fieldsets = fixture.nativeElement.querySelectorAll('fieldset') as NodeListOf<HTMLFieldSetElement>;
    expect(fieldsets.length).toBeGreaterThan(0);
    for (const fs of fieldsets) {
      expect(fs.disabled).toBe(true);
    }

    resolveSave({ banned: ['AX_01', 'LY_03'], suspended: ['OR_02'] });
    await p;
    fixture.detectChanges();
    for (const fs of fieldsets) {
      expect(fs.disabled).toBe(false);
    }
  });
});
