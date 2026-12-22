import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CardApiService } from '../../../core/card-api.service';
import type { AdminContext, EffectFragmentItem } from '../../../core/models';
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

    // No-op save without edits -> short-circuits before confirm dialog and PATCH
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

  it('allows forceTrue errataMode save without text edits (I9) and falls back to printCount when usage fails', async () => {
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
      saveFragment: () => Promise<void>;
    };

    await comp.selectFragment(makeFragment({ printCount: 4 }));
    expect(comp.usage()).toBeNull();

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
});
