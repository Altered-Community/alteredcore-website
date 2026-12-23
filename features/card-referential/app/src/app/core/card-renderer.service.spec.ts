import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { ALTERED_CORE } from '../embed/host';
import { CardRendererService, DEFAULT_ART_CONFIG } from './card-renderer.service';
import { ReferentialStore } from './referential.store';

describe('CardRendererService', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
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
            page: {
              plugin: 'card-referential',
              slug: 'cardref-cards',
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
  });

  it('builds multipart FormData with 5 locales, asset, hero, source and artConfig', () => {
    const svc = TestBed.runInInjectionContext(() => new CardRendererService());
    const blob = new Blob(['x'], { type: 'image/webp' });
    const bundle = {
      sd: { en: blob, fr: blob, es: blob, de: blob, it: blob },
      hd: { en: blob, fr: blob, es: blob, de: blob, it: blob },
      asset: blob,
      hero: blob,
    };
    const fd = svc.buildUploadFormData(bundle, {
      artConfig: { ...DEFAULT_ART_CONFIG, zoom: 150, flipX: true },
      reason: 'Initial upload',
    });

    for (const l of ['en', 'fr', 'es', 'de', 'it']) {
      expect(fd.get(`sd_${l}`)).toBeTruthy();
      expect(fd.get(`hd_${l}`)).toBeTruthy();
    }
    expect(fd.get('asset')).toBeTruthy();
    expect(fd.get('hero')).toBeTruthy();
    expect(fd.get('artConfig')).toBe(JSON.stringify({ zoom: 150, x: 50, y: 50, flipX: true }));
    expect(fd.get('isPublic')).toBeNull();
    expect(fd.get('reason')).toBe('Initial upload');

    const fdWithoutArtConfig = svc.buildUploadFormData(bundle, { reason: 'Metadata update' });
    expect(fdWithoutArtConfig.get('artConfig')).toBeNull();
    expect(fdWithoutArtConfig.get('reason')).toBe('Metadata update');
  });

  it('populates localized cardType.name and cardSubTypes[].name from referentials', () => {
    const store = TestBed.inject(ReferentialStore);
    store.referentials.set({
      factions: [],
      cardTypes: [{ reference: 'CHARACTER', name: { en_US: 'Character', fr_FR: 'Personnage' } }],
      cardSubTypes: [
        { reference: 'MAGE', name: { en_US: 'Mage', fr_FR: 'Mage' } },
        { reference: 'SCHOLAR', name: { en_US: 'Scholar', fr_FR: 'Érudit' } },
      ],
      rarities: [],
      products: [],
      sets: [],
      organizations: [],
      keywords: [],
    });

    const svc = TestBed.runInInjectionContext(() => new CardRendererService());
    const data = svc.toCardRenderData({
      reference: 'FAN_TEST_B_AX_01_C',
      cardTypeReference: 'CHARACTER',
      factionReference: 'AX',
      rarityReference: 'C',
      setReference: 'TEST',
      collectorNumberFormatted: '01/99',
      artistName: 'Test Artist',
      name: { en_US: 'Heroic Scholar' },
      mainEffect: {},
      echoEffect: {},
      subTypes: ['MAGE', 'SCHOLAR'],
      mainCost: 2,
      recallCost: 2,
      forestPower: 1,
      mountainPower: 2,
      oceanPower: 1,
      reserve: null,
      permanent: null,
      artConfig: { ...DEFAULT_ART_CONFIG },
      setLogoUrl: null,
      hasCommunityImages: true,
      imageVersion: 4,
    });

    expect(data.cardType?.name).toEqual({ en_US: 'Character', fr_FR: 'Personnage' });
    expect(data.cardSubTypes).toEqual([
      { reference: 'MAGE', name: { en_US: 'Mage', fr_FR: 'Mage' } },
      { reference: 'SCHOLAR', name: { en_US: 'Scholar', fr_FR: 'Érudit' } },
    ]);
    expect(data.hasCommunityImages).toBe(true);
    expect(data.imageVersion).toBe(4);
  });

  it('builds render input defaults via CardRendererService.toRenderInput and detects universal renderer', () => {
    const svc = TestBed.runInInjectionContext(() => new CardRendererService());
    expect(typeof svc.hasUniversalRenderer()).toBe('boolean');
    const input = CardRendererService.toRenderInput(
      { id: 1, cardTypeReference: 'SPELL', name: { en_US: 'Spark' }, flavorText: {}, subTypes: [] },
      {
        id: 2,
        reference: 'FAN_T_B_AX_01_C',
        cardFamilyId: 1,
        setReference: 'T',
        factionReference: 'AX',
        rarityReference: 'C',
        productReference: 'B',
        artistId: null,
        collectorNumberFormatted: '01/10',
        isPublic: false,
        isOwnerless: false,
        reprintOf: null,
        mainCost: 1,
        recallCost: 1,
        forestPower: null,
        mountainPower: null,
        oceanPower: null,
        reserve: null,
        permanent: null,
        artConfig: null,
      },
      { artistName: 'Yoshi', mainEffect: { en_US: 'Ping' }, echoEffect: {}, setLogoUrl: null },
    );
    expect(input.artConfig).toEqual(DEFAULT_ART_CONFIG);
    expect(input.artistName).toBe('Yoshi');
    expect(input.mainEffect).toEqual({ en_US: 'Ping' });
  });
});
