import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CardApiService } from './card-api.service';
import type { AdminContext, Referentials } from './models';
import { ReferentialStore } from './referential.store';

const MOCK_CTX: AdminContext = {
  configured: true,
  lang: 'fr',
  actor: 'alice',
  actorId: 'u1',
  cdnUrl: 'https://cdn.example',
  communityCdnUrl: 'https://comm.example',
  sections: {
    cards: { access: true, canEdit: true },
    effects: { access: true },
    catalog: { access: true },
    lore: { access: true },
    rulings: { access: true },
    releases: { access: true },
  },
};

const MOCK_REFS: Referentials = {
  factions: [{ reference: 'AX', name: { en_US: 'Axiom', fr_FR: 'Axiom' } }],
  cardTypes: [{ reference: 'CHARACTER', name: { en_US: 'Character', fr_FR: 'Personnage' } }],
  cardSubTypes: [],
  rarities: [],
  products: [],
  sets: [{ reference: 'CORE', name: { en_US: 'Beyond the Gates' }, isBaseSet: true, origin: 'Official', organizationReference: 'EQUINOX' }],
  organizations: [],
  keywords: [],
};

describe('ReferentialStore', () => {
  let apiMock: {
    getContext: ReturnType<typeof vi.fn>;
    getReferentials: ReturnType<typeof vi.fn>;
    getArtists: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    apiMock = {
      getContext: vi.fn().mockResolvedValue(MOCK_CTX),
      getReferentials: vi.fn().mockResolvedValue(MOCK_REFS),
      getArtists: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [ReferentialStore, { provide: CardApiService, useValue: apiMock }],
    });
  });

  it('tracks artist load failures separately and retries artists on next ensureReferentialsLoaded', async () => {
    apiMock.getArtists
      .mockRejectedValueOnce(new Error('artists offline'))
      .mockResolvedValueOnce({ artists: [{ id: 1, nickName: 'Yoshi' }], creditMembers: [] });

    const store = TestBed.inject(ReferentialStore);
    await store.init();
    await store.ensureReferentialsLoaded();

    expect(store.referentialsLoaded()).toBe(true);
    expect(store.artistsLoaded()).toBe(false);
    expect(store.artistsError()).toBe('artists offline');

    // Retry should only re-fetch artists, not referentials
    await store.ensureReferentialsLoaded();
    expect(apiMock.getReferentials).toHaveBeenCalledTimes(1);
    expect(apiMock.getArtists).toHaveBeenCalledTimes(2);
    expect(store.artistsLoaded()).toBe(true);
    expect(store.artistsError()).toBeNull();
    expect(store.artistName(1)).toBe('Yoshi');
  });

  it('surfaces error status when init fails and resolves labels via refLabel', async () => {
    apiMock.getContext.mockRejectedValueOnce(new Error('boom'));
    const store = TestBed.inject(ReferentialStore);
    await store.init();
    expect(store.status()).toBe('error');
    expect(store.error()).toBe('boom');

    store.context.set(MOCK_CTX);
    store.referentials.set(MOCK_REFS);
    expect(store.cardTypeName('CHARACTER')).toBe('Personnage');
    expect(store.factionName('UNKNOWN')).toBe('UNKNOWN');
    expect(store.refLabel(MOCK_REFS.sets, '')).toBe('');
  });
});
