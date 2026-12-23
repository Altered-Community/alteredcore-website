import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CardApiService } from '../../../core/card-api.service';
import type { AdminContext, EffectFragmentItem, EffectFragmentUsage, PagedResponse } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ALTERED_CORE } from '../../../embed/host';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { ToastService } from '../../../ui/toast/toast.service';
import { EffectsSection } from './effects-section';

function makeFragment(overrides: Partial<EffectFragmentItem> = {}): EffectFragmentItem {
  return {
    idGd: 101,
    type: 'Output',
    keywordReference: null,
    slot: null,
    text: { en_US: 'Draw a card.', fr_FR: 'Piochez une carte.' },
    printCount: 3,
    ...overrides,
  };
}

describe('EffectsSection & ReferentialStore resilience (I2, I9)', () => {
  const getReferentials = vi.fn<CardApiService['getReferentials']>();
  const getArtists = vi.fn<CardApiService['getArtists']>();
  const searchEffectFragments = vi.fn<CardApiService['searchEffectFragments']>();
  const getEffectFragmentUsage = vi.fn<CardApiService['getEffectFragmentUsage']>();
  const patchEffectFragment = vi.fn<CardApiService['patchEffectFragment']>();
  const confirmAsk = vi.fn<ConfirmService['ask']>();

  beforeEach(() => {
    window.history.replaceState(null, '', '/admin/feature?section=cardref-effects');

    getReferentials.mockReset();
    getArtists.mockReset();
    searchEffectFragments.mockReset();
    getEffectFragmentUsage.mockReset();
    patchEffectFragment.mockReset();
    confirmAsk.mockReset();

    getReferentials.mockResolvedValue({
      factions: [],
      cardTypes: [],
      cardSubTypes: [],
      rarities: [],
      products: [],
      sets: [],
      organizations: [],
      keywords: [],
    });
    // Simulate artists endpoint failure for effects-only admin (I2 resilience)
    getArtists.mockRejectedValue(new Error('HTTP 403'));
    searchEffectFragments.mockResolvedValue({
      total: 1,
      page: 1,
      pageSize: 50,
      items: [makeFragment()],
    });
    getEffectFragmentUsage.mockResolvedValue({ prints: ['ALT_CORE_B_AX_01_C'], uniquePrints: 2 });
    confirmAsk.mockResolvedValue(true);

    TestBed.configureTestingModule({
      imports: [EffectsSection],
      providers: [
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
              slug: 'cardref-effects',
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
        {
          provide: CardApiService,
          useValue: {
            getReferentials,
            getArtists,
            searchEffectFragments,
            getEffectFragmentUsage,
            patchEffectFragment,
          },
        },
        {
          provide: ConfirmService,
          useValue: { ask: confirmAsk },
        },
      ],
    });

    const store = TestBed.inject(ReferentialStore);
    store.context.set({
      configured: true,
      lang: 'fr',
      actor: 'alice',
      actorId: 'u1',
      cdnUrl: '',
      communityCdnUrl: '',
      csrf: 'tok',
      sections: {
        cards: { access: false, canEdit: false, canPublish: false },
        effects: { access: true, canEdit: true },
        catalog: { access: false, canEdit: false },
        lore: { access: false, canEdit: false },
        rulings: { access: false, canEdit: false },
        releases: { access: false, canEdit: false },
      },
    } as AdminContext);
  });

  it('loads referentials even when getArtists fails, skips no-op fragment save, and re-syncs draft from server response', async () => {
    const store = TestBed.inject(ReferentialStore);
    const toast = TestBed.inject(ToastService);
    const fixture = TestBed.createComponent(EffectsSection);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(store.referentialsLoaded()).toBe(true);
    expect(store.artists()).toEqual([]);

    const comp = fixture.componentInstance as unknown as {
      selectFragment: (f: EffectFragmentItem) => Promise<void>;
      setLocaleText: (loc: 'en_US', val: string) => void;
      draftText: () => Record<string, string>;
      saveFragment: () => Promise<void>;
    };

    const frag = makeFragment();
    await comp.selectFragment(frag);

    // No-op save without edits (including CRLF / whitespace normalization) -> short-circuits before confirm dialog and PATCH
    comp.setLocaleText('en_US', '  Draw a card.\r\n');
    await comp.saveFragment();
    expect(confirmAsk).not.toHaveBeenCalled();
    expect(patchEffectFragment).not.toHaveBeenCalled();
    expect(toast.current()?.text).toContain('Aucune modification');

    // Real edit -> confirms, patches, and re-syncs draftText from normalized server response
    patchEffectFragment.mockResolvedValueOnce(
      makeFragment({ text: { en_US: 'Draw two cards.', fr_FR: 'Piochez une carte.' } }),
    );
    comp.setLocaleText('en_US', '  Draw two cards.  ');
    await comp.saveFragment();

    expect(confirmAsk).toHaveBeenCalledTimes(1);
    expect(patchEffectFragment).toHaveBeenCalledTimes(1);
    expect(comp.draftText()['en_US']).toBe('Draw two cards.');
  });

  it('allows forceTrue errataMode save without text edits (I9) and surfaces usage errors while falling back to printCount', async () => {
    getEffectFragmentUsage.mockRejectedValueOnce(new Error('HTTP 500'));
    patchEffectFragment.mockResolvedValueOnce(makeFragment());

    const fixture = TestBed.createComponent(EffectsSection);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      selectFragment: (f: EffectFragmentItem) => Promise<void>;
      errataMode: { set: (v: 'auto' | 'forceTrue' | 'forceFalse') => void };
      usage: () => unknown;
      usageError: () => string | null;
      saveFragment: () => Promise<void>;
    };

    await comp.selectFragment(makeFragment({ printCount: 4 }));
    fixture.detectChanges();
    expect(comp.usage()).toBeNull();
    expect(comp.usageError()).toContain('HTTP 500');
    expect(fixture.nativeElement.querySelector('.ac-notice--warning')?.textContent).toContain('HTTP 500');

    comp.errataMode.set('forceTrue');
    await comp.saveFragment();

    expect(confirmAsk).toHaveBeenCalledTimes(1);
    expect(confirmAsk.mock.calls[0][0].message).toContain('4');
    expect(patchEffectFragment).toHaveBeenCalledTimes(1);
    expect(patchEffectFragment.mock.calls[0][1]['errataMode']).toBe('forceTrue');
    expect(patchEffectFragment.mock.calls[0][1]).not.toHaveProperty('text');
  });

  it('preserves selected printCount after saveFragment when PATCH omits printCount so consecutive saves keep the confirmation guard', async () => {
    getEffectFragmentUsage.mockRejectedValueOnce(new Error('HTTP 500'));
    const rawPatchResponse = (enText: string): EffectFragmentItem => {
      const { printCount: _omitted, ...raw } = makeFragment({
        text: { en_US: enText, fr_FR: 'Piochez une carte.' },
      });
      void _omitted;
      return raw;
    };
    patchEffectFragment
      .mockResolvedValueOnce(rawPatchResponse('Draw two cards.'))
      .mockResolvedValueOnce(rawPatchResponse('Draw three cards.'));

    const fixture = TestBed.createComponent(EffectsSection);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      selectFragment: (f: EffectFragmentItem) => Promise<void>;
      selected: () => EffectFragmentItem | null;
      setLocaleText: (loc: 'en_US', val: string) => void;
      saveFragment: () => Promise<void>;
    };

    await comp.selectFragment(makeFragment({ printCount: 5 }));

    comp.setLocaleText('en_US', 'Draw two cards.');
    await comp.saveFragment();

    expect(comp.selected()?.printCount).toBe(5);
    expect(confirmAsk).toHaveBeenCalledTimes(1);
    expect(confirmAsk.mock.calls[0][0].message).toContain('5');

    // Consecutive save with usage still null must still prompt using the preserved printCount
    comp.setLocaleText('en_US', 'Draw three cards.');
    await comp.saveFragment();

    expect(comp.selected()?.printCount).toBe(5);
    expect(confirmAsk).toHaveBeenCalledTimes(2);
    expect(confirmAsk.mock.calls[1][0].message).toContain('5');
    expect(patchEffectFragment).toHaveBeenCalledTimes(2);
  });

  it('inserts Altered markup token at the textarea cursor position', async () => {
    const fixture = TestBed.createComponent(EffectsSection);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      selectFragment: (f: EffectFragmentItem) => Promise<void>;
      insertToken: (token: string) => void;
      draftText: () => Record<string, string>;
    };

    await comp.selectFragment(makeFragment({ text: { en_US: 'Pay then draw.' } }));
    fixture.detectChanges();

    const ta = fixture.nativeElement.querySelector('#cr-frag-en_US') as HTMLTextAreaElement;
    ta.focus();
    ta.setSelectionRange(4, 4);
    comp.insertToken('{R}');
    await Promise.resolve();
    fixture.detectChanges();

    expect(comp.draftText()['en_US']).toBe('Pay {R}then draw.');
    expect(ta.selectionStart).toBe(7);
    expect(ta.selectionEnd).toBe(7);
  });

  it('aborts save on confirm cancel, blocks switching fragment during confirm, and shows inline alert on PATCH error', async () => {
    let resolveConfirm!: (ok: boolean) => void;
    confirmAsk.mockImplementationOnce(() => new Promise<boolean>((r) => { resolveConfirm = r; }));

    const fixture = TestBed.createComponent(EffectsSection);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      selectFragment: (f: EffectFragmentItem) => Promise<void>;
      selected: () => EffectFragmentItem | null;
      setLocaleText: (loc: 'en_US', val: string) => void;
      saveFragment: () => Promise<void>;
      saveError: () => string | null;
    };

    await comp.selectFragment(makeFragment({ idGd: 101 }));
    comp.setLocaleText('en_US', 'Changed text.');

    const savePromise = comp.saveFragment();
    // Attempt to switch fragment while confirm dialog is open -> ignored
    await comp.selectFragment(makeFragment({ idGd: 202 }));
    expect(comp.selected()?.idGd).toBe(101);

    resolveConfirm(false);
    await savePromise;
    expect(patchEffectFragment).not.toHaveBeenCalled();

    // Confirmed save returning HTTP 500 shows persistent inline role="alert" notice
    confirmAsk.mockResolvedValueOnce(true);
    patchEffectFragment.mockRejectedValueOnce(new Error('Server boom'));
    await comp.saveFragment();
    fixture.detectChanges();
    expect(comp.saveError()).toBe('Server boom');
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain('Server boom');
  });

  it('keeps green toast when reload fails after successful save and guards listSeq / usageSeq races', async () => {
    let resolveFirstList!: (res: PagedResponse<EffectFragmentItem>) => void;
    let resolveSecondList!: (res: PagedResponse<EffectFragmentItem>) => void;
    searchEffectFragments
      .mockImplementationOnce(() => new Promise((r) => { resolveFirstList = r; }))
      .mockImplementationOnce(() => new Promise((r) => { resolveSecondList = r; }));

    const fixture = TestBed.createComponent(EffectsSection);
    const comp = fixture.componentInstance as unknown as {
      loadList: () => Promise<boolean>;
      items: () => EffectFragmentItem[];
      selectFragment: (f: EffectFragmentItem) => Promise<void>;
      usage: () => EffectFragmentUsage | null;
      setLocaleText: (loc: 'en_US', val: string) => void;
      saveFragment: () => Promise<void>;
      reloadWarning: () => string | null;
    };

    const secondList = comp.loadList();
    resolveSecondList({ total: 1, page: 1, pageSize: 50, items: [makeFragment({ idGd: 2 })] });
    resolveFirstList({ total: 1, page: 1, pageSize: 50, items: [makeFragment({ idGd: 1 })] });
    await secondList;
    expect(comp.items()[0].idGd).toBe(2);

    // usageSeq race: slower first response must not overwrite newer selection
    let resolveUsage1!: (u: EffectFragmentUsage) => void;
    let resolveUsage2!: (u: EffectFragmentUsage) => void;
    getEffectFragmentUsage
      .mockImplementationOnce(() => new Promise((r) => { resolveUsage1 = r; }))
      .mockImplementationOnce(() => new Promise((r) => { resolveUsage2 = r; }));

    const s1 = comp.selectFragment(makeFragment({ idGd: 10 }));
    const s2 = comp.selectFragment(makeFragment({ idGd: 20 }));
    resolveUsage2({ prints: ['NEW'], uniquePrints: 1 });
    resolveUsage1({ prints: ['OLD'], uniquePrints: 99 });
    await Promise.all([s1, s2]);
    expect(comp.usage()).toEqual({ prints: ['NEW'], uniquePrints: 1 });

    // Save succeeds while reload fails -> green toast + warning notice (not danger toast)
    const toast = TestBed.inject(ToastService);
    patchEffectFragment.mockResolvedValueOnce(makeFragment({ idGd: 20, text: { en_US: 'Updated.' } }));
    searchEffectFragments.mockRejectedValueOnce(new Error('Reload timeout'));
    comp.setLocaleText('en_US', 'Updated.');
    await comp.saveFragment();
    fixture.detectChanges();

    expect(toast.current()?.tone).not.toBe('danger');
    expect(comp.reloadWarning()).toContain('Reload timeout');
  });
});
