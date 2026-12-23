import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminNavService, type AdminNavState } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import type { AdminContext, CardPrint, LoreStoryItem } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ReleaseStatusService } from '../../../core/release-status.service';
import { ALTERED_CORE } from '../../../cardref-host.provider';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { ToastService } from '../../../ui/toast/toast.service';
import { DEFAULT_LORE_AUTHOR, LoreSection, buildLoreCardOptions } from './lore-section';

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

function makeNavState(lorePatch: Partial<AdminNavState['lore']> = {}): AdminNavState {
  return {
    section: 'cardref-lore',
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
    lore: { q: '', unresolved: false, page: 1, id: null, creating: false, familyId: null, ...lorePatch },
    rulings: { q: '', familyId: null, page: 1, id: null, creating: false },
    releases: { tab: 'pending', page: 1, entityType: '', mine: false },
    index: { buildId: null },
    banlists: { listKey: '' },
  };
}

function makeLore(id: string, overrides: Partial<LoreStoryItem> = {}): LoreStoryItem {
  return {
    id,
    cardFamilyId: 42,
    familyName: { fr_FR: 'Lyra', en_US: 'Lyra' },
    name: 'Lyra',
    type: 'CHARACTER',
    cardReference: 'ALT_CORE_B_LY_01',
    unresolvedCardReference: null,
    date: '2026-01-01',
    narrator: 'Narrator',
    author: 'Yoshi',
    flavorTextEn: 'Flavor EN',
    flavorTextFr: 'Flavor FR',
    inspirationEn: '',
    inspirationFr: '',
    storyEn: 'Story EN',
    storyFr: 'Story FR',
    ...overrides,
  };
}

async function flush(fixture: { detectChanges: () => void }): Promise<void> {
  for (let i = 0; i < 8; i++) await Promise.resolve();
  fixture.detectChanges();
}

describe('buildLoreCardOptions', () => {
  it('accepts ALT_ and FAN_, deduplicates by first 5 segments, and excludes other prefixes', () => {
    const prints = [
      { reference: 'ALT_CORE_B_AX_01_C', setReference: 'CORE' },
      { reference: 'ALT_CORE_B_AX_01_R1', setReference: 'CORE' },
      { reference: 'FAN_CUSTOM_B_LY_02_C', setReference: 'CUSTOM' },
      { reference: 'PRO_CORE_B_AX_03_C', setReference: 'CORE' },
      { reference: 'ALT_SHORT', setReference: 'CORE' },
    ] as CardPrint[];
    const opts = buildLoreCardOptions(prints, (ref) => (ref === 'CORE' ? 'Beyond the Gates' : ''));
    expect(opts).toEqual([
      { key: 'ALT_CORE_B_AX_01', label: 'ALT_CORE_B_AX_01 · Beyond the Gates' },
      { key: 'FAN_CUSTOM_B_LY_02', label: 'FAN_CUSTOM_B_LY_02' },
    ]);
  });
});

describe('LoreSection', () => {
  const navState = signal<AdminNavState>(makeNavState());
  const ctxSignal = signal<AdminContext | null>(makeContext(true));
  const openLore = vi.fn();
  const getLore = vi.fn<CardApiService['getLore']>();
  const getFamily = vi.fn<CardApiService['getFamily']>();
  const searchLore = vi.fn<CardApiService['searchLore']>();
  const updateLore = vi.fn<CardApiService['updateLore']>();
  const deleteLore = vi.fn<CardApiService['deleteLore']>();
  const getHistory = vi.fn<CardApiService['getHistory']>();
  const confirmAsk = vi.fn<ConfirmService['ask']>();
  const toastShow = vi.fn<ToastService['show']>();
  const refreshStatus = vi.fn<ReleaseStatusService['refresh']>();

  beforeEach(() => {
    vi.clearAllMocks();
    navState.set(makeNavState());
    ctxSignal.set(makeContext(true));
    searchLore.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 50 });
    getFamily.mockResolvedValue({
      family: { id: 42, name: { fr_FR: 'Lyra' }, cardTypeReference: 'CHARACTER' },
      prints: [],
    } as never);
    getHistory.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20, draftCount: 0 });
    refreshStatus.mockResolvedValue();
    confirmAsk.mockResolvedValue(true);

    TestBed.configureTestingModule({
      imports: [LoreSection],
      providers: [
        { provide: ALTERED_CORE, useValue: { baseUrl: '', page: { slug: 'cardref-lore', apiUrl: '/api/' } } },
        {
          provide: CardApiService,
          useValue: { getLore, getFamily, searchLore, updateLore, deleteLore, getHistory },
        },
        {
          provide: AdminNavService,
          useValue: {
            state: navState,
            openLore,
            openLoreFromLink: vi.fn(),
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
            cardTypeName: (ref: string) => ref,
            setName: (ref: string) => ref,
          },
        },
        {
          provide: ReleaseStatusService,
          useValue: {
            refresh: refreshStatus,
            releaseBadgeCount: signal(0),
            releasesButtonTitle: signal(''),
          },
        },
        { provide: ConfirmService, useValue: { ask: confirmAsk } },
        { provide: ToastService, useValue: { show: toastShow } },
      ],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('resets stale form state and hides <form> when loadDetail(id) fails', async () => {
    getLore.mockResolvedValueOnce(makeLore('id-a', { narrator: 'Entity A' }));
    navState.set(makeNavState({ id: 'id-a' }));
    const fixture = TestBed.createComponent(LoreSection);
    fixture.detectChanges();
    await flush(fixture);
    expect(fixture.nativeElement.querySelector('form')).not.toBeNull();
    expect((fixture.nativeElement.querySelector('#cr-lore-narrator') as HTMLInputElement).value).toBe('Entity A');

    getLore.mockRejectedValueOnce(new Error('HTTP 404'));
    navState.set(makeNavState({ id: 'id-b' }));
    fixture.detectChanges();
    await flush(fixture);

    expect(fixture.nativeElement.querySelector('form')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('HTTP 404');
    const comp = fixture.componentInstance as unknown as { narrator: () => string; current: () => LoreStoryItem | null };
    expect(comp.current()).toBeNull();
    expect(comp.narrator()).toBe('');
  });

  it('uses DEFAULT_LORE_AUTHOR in create mode', async () => {
    navState.set(makeNavState({ creating: true }));
    const fixture = TestBed.createComponent(LoreSection);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect((fixture.nativeElement.querySelector('#cr-lore-author') as HTMLInputElement).value).toBe(DEFAULT_LORE_AUTHOR);
  });

  it('keeps <form> and <ac-entity-history> mounted on save update and normalizes line endings', async () => {
    getLore.mockResolvedValueOnce(makeLore('id-1'));
    updateLore.mockResolvedValueOnce(makeLore('id-1', { storyEn: 'Line1\nLine2' }));
    navState.set(makeNavState({ id: 'id-1' }));
    const fixture = TestBed.createComponent(LoreSection);
    fixture.detectChanges();
    await flush(fixture);

    const formBefore = fixture.nativeElement.querySelector('form');
    const histBefore = fixture.nativeElement.querySelector('ac-entity-history');
    const storyTa = fixture.nativeElement.querySelector('#cr-lore-storyEn') as HTMLTextAreaElement;
    storyTa.value = '  Line1\r\nLine2  ';
    storyTa.dispatchEvent(new Event('input'));
    formBefore.dispatchEvent(new Event('submit'));
    await flush(fixture);

    expect(updateLore).toHaveBeenCalledWith(
      'id-1',
      expect.objectContaining({ storyEn: 'Line1\nLine2' }),
    );
    expect(fixture.nativeElement.querySelector('form')).toBe(formBefore);
    expect(fixture.nativeElement.querySelector('ac-entity-history')).toBe(histBefore);
  });

  it('does not navigate away after delete if navState changed during await', async () => {
    getLore.mockResolvedValueOnce(makeLore('id-1'));
    let resolveDelete!: () => void;
    deleteLore.mockReturnValueOnce(
      new Promise<void>((res) => {
        resolveDelete = res;
      }),
    );
    navState.set(makeNavState({ id: 'id-1' }));
    const fixture = TestBed.createComponent(LoreSection);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as { remove: () => Promise<void> };
    const p = comp.remove();
    await Promise.resolve();
    navState.set(makeNavState({ id: 'id-2' }));
    getLore.mockResolvedValueOnce(makeLore('id-2'));
    resolveDelete();
    await p;

    expect(openLore).not.toHaveBeenCalled();
  });

  it('tracks unsaved edits and prompts via ConfirmService on canLeave', async () => {
    getLore.mockResolvedValueOnce(makeLore('id-1'));
    navState.set(makeNavState({ id: 'id-1' }));
    const fixture = TestBed.createComponent(LoreSection);
    fixture.detectChanges();
    await flush(fixture);

    const comp = fixture.componentInstance as unknown as {
      narrator: { set: (v: string) => void };
      hasUnsavedChanges: () => boolean;
      canLeave: () => Promise<boolean>;
    };
    expect(comp.hasUnsavedChanges()).toBe(false);
    expect(await comp.canLeave()).toBe(true);
    expect(confirmAsk).not.toHaveBeenCalled();

    comp.narrator.set('Changed');
    expect(comp.hasUnsavedChanges()).toBe(true);
    confirmAsk.mockResolvedValueOnce(false);
    expect(await comp.canLeave()).toBe(false);
    expect(confirmAsk).toHaveBeenCalledTimes(1);
  });
});
