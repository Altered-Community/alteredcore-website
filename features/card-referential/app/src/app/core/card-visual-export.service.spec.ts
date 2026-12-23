import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ALTERED_CORE } from '../embed/host';
import { CardApiService } from './card-api.service';
import { CardRendererService } from './card-renderer.service';
import { CardVisualExportService } from './card-visual-export.service';
import type { CardDetailResponse } from './models';
import { ReferentialStore } from './referential.store';

function makeDetail(ref: string, rarity: string, artistNick = 'Studio'): CardDetailResponse {
  return {
    kind: 'nonUnique',
    print: {
      id: rarity === 'C' ? 1 : 2,
      reference: ref,
      cardFamilyId: 10,
      setReference: 'TEST',
      factionReference: 'AX',
      rarityReference: rarity,
      productReference: 'B',
      artistId: 7,
      collectorNumberFormatted: '01/10',
      isPublic: true,
      isOwnerless: false,
      reprintOf: 'ALT_CORE_B_AX_01_C',
      mainCost: 2,
      recallCost: 2,
      forestPower: 1,
      mountainPower: 1,
      oceanPower: 1,
      reserve: null,
      permanent: null,
      hasCommunityImages: true,
      imageVersion: 1,
      artConfig: { zoom: 110, x: 40, y: 60, flipX: false },
    },
    origin: 'FanContent',
    organization: 'FAN',
    status: { banned: false, suspended: false, errated: false, serialized: false },
    family: {
      id: 10,
      cardTypeReference: 'CHARACTER',
      name: { en_US: 'Test Card' },
      flavorText: {},
      subTypes: [],
    },
    artist: { id: 7, nickName: artistNick },
    mainEffect: {},
    echoEffect: {},
    effects: [
      {
        slot: 'MAIN_EFFECT',
        displayIndex: 0,
        trigger: null,
        condition: null,
        output: { id: 10, type: 'Output', keywordReference: null, text: { en_US: 'Draw a card.' } },
      },
    ],
  };
}

describe('CardVisualExportService', () => {
  let hostFetch: ReturnType<typeof vi.fn>;
  let apiMock: {
    sourceArtProxyUrl: ReturnType<typeof vi.fn>;
    getCard: ReturnType<typeof vi.fn>;
    getFamily: ReturnType<typeof vi.fn>;
    uploadPrintImages: ReturnType<typeof vi.fn>;
  };
  let rendererMock: {
    hasUniversalRenderer: ReturnType<typeof vi.fn>;
    toCardRenderData: ReturnType<typeof vi.fn>;
    exportAllLocales: ReturnType<typeof vi.fn>;
    buildUploadFormData: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    hostFetch = vi.fn().mockImplementation(async () =>
      new Response('img', {
        status: 200,
        headers: {
          'Content-Type': 'image/png',
          'X-Source-Color-Space': 'adobe-rgb',
        },
      }),
    );
    apiMock = {
      sourceArtProxyUrl: vi.fn((r: string) => `/api/card-referential/source-art?reference=${r}`),
      getCard: vi.fn(),
      getFamily: vi.fn(),
      uploadPrintImages: vi.fn().mockResolvedValue({}),
    };
    rendererMock = {
      hasUniversalRenderer: vi.fn().mockReturnValue(true),
      toCardRenderData: vi.fn((x) => x),
      exportAllLocales: vi.fn().mockResolvedValue({ sd: {}, hd: {}, asset: new Blob(['a']) }),
      buildUploadFormData: vi.fn().mockReturnValue(new FormData()),
    };

    TestBed.configureTestingModule({
      providers: [
        CardVisualExportService,
        {
          provide: ALTERED_CORE,
          useValue: {
            version: 1,
            baseUrl: '',
            siteName: 'AlteredCore',
            lang: 'en',
            theme: 'light',
            csrf: 'tok',
            services: {},
            page: { plugin: 'card-referential', slug: 'cardref-cards', basePath: '', subPath: '', assetsUrl: '', apiUrl: '/api/', mount: 'shadow' },
            fetch: hostFetch,
            setTitle: () => undefined,
            getMount: () => {
              throw new Error('unused');
            },
          },
        },
        { provide: CardApiService, useValue: apiMock },
        { provide: CardRendererService, useValue: rendererMock },
        {
          provide: ReferentialStore,
          useValue: {
            referentials: () => ({ keywords: [], reminders: [], fragmentReminders: [], cardTypes: [], cardSubTypes: [], sets: [] }),
            setByRef: () => null,
            setLogoUrl: () => null,
            artistName: (id: number | null) => (id ? `Artist#${id}` : ''),
          },
        },
      ],
    });
  });

  it('uses host.fetch with reprintOf, composes effects, and reports Common baseline refresh errors', async () => {
    const rare = makeDetail('FAN_TEST_B_AX_01_R1', 'R', 'Alice');
    apiMock.getCard.mockImplementation(async (ref: string) => {
      if (ref === 'FAN_TEST_B_AX_01_R1') return rare;
      throw new Error('common 500');
    });
    const onCommonRefreshError = vi.fn();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const svc = TestBed.inject(CardVisualExportService);
    const result = await svc.renderAndUploadPrint('FAN_TEST_B_AX_01_R1', {
      reprintOf: 'ALT_CORE_B_AX_01_C',
      familyPrints: [makeDetail('FAN_TEST_B_AX_01_C', 'C').print, rare.print],
      refreshCommonBaseline: true,
      onCommonRefreshError,
    });

    expect(result).toBe('uploaded');
    expect(hostFetch).toHaveBeenCalledWith(
      '/api/card-referential/source-art?reference=ALT_CORE_B_AX_01_C',
      expect.any(Object),
    );
    expect(onCommonRefreshError).toHaveBeenCalledWith('FAN_TEST_B_AX_01_C', expect.any(Error));
    expect(rendererMock.exportAllLocales).toHaveBeenCalledWith(
      expect.objectContaining({
        artistName: 'Alice',
        mainEffect: expect.objectContaining({ en_US: 'Draw a card.' }),
      }),
      expect.any(Blob),
      { adobeRgbSource: true },
    );
    expect(apiMock.uploadPrintImages).toHaveBeenCalledWith('FAN_TEST_B_AX_01_R1', expect.any(FormData));
    warnSpy.mockRestore();
  });

  it('skips FAN_ prints without source art or reprint when requireSourceArt is false', async () => {
    const svc = TestBed.inject(CardVisualExportService);
    const res = await svc.renderAndUploadPrint('FAN_TEST_B_AX_02_C', {
      printHint: { reference: 'FAN_TEST_B_AX_02_C', hasCommunityImages: false, reprintOf: null },
      requireSourceArt: false,
    });
    expect(res).toBe('skipped');
    expect(hostFetch).not.toHaveBeenCalled();
  });
});
