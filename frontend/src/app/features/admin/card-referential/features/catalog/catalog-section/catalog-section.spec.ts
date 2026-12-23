import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminNavService } from '../../../core/admin-nav.service';
import { ApiError, CardApiService } from '../../../core/card-api.service';
import type { AdminContext, ArtistEntry, CardSet, OrganizationEntry } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ALTERED_CORE } from '../../../cardref-host.provider';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { ToastService } from '../../../ui/toast/toast.service';
import { CatalogSection } from './catalog-section';

const CORE_SET: CardSet = {
  reference: 'CORE',
  name: { en_US: 'Beyond the Gates', fr_FR: 'Au-delà des Portes' },
  isBaseSet: true,
  origin: 'Official',
  organizationReference: 'EQUINOX',
};

const FAN_SET: CardSet = {
  reference: 'FANA1',
  name: { en_US: 'Fan Alpha' },
  isBaseSet: false,
  origin: 'FanContent',
  organizationReference: 'REUNION',
};

const ORGS: OrganizationEntry[] = [
  { reference: 'EQUINOX', name: 'Equinox' },
  { reference: 'REUNION', name: 'Re:Union' },
];

const ARTISTS: ArtistEntry[] = [
  { id: 1, nickName: 'Alice' },
  { id: 2, nickName: 'Bob' },
];

function buildContext(canEdit = true, historyAccess = true): AdminContext {
  return {
    configured: true,
    lang: 'fr',
    actor: 'alice',
    actorId: 'u1',
    cdnUrl: '',
    communityCdnUrl: '',
    csrf: 'tok',
    sections: {
      cards: { access: true, canEdit: true, canPublish: true },
      effects: { access: false, canEdit: false, canPublish: false },
      catalog: { access: true, canEdit, canPublish: false, canDelete: canEdit },
      lore: { access: false, canEdit: false },
      rulings: { access: false, canEdit: false },
      history: { access: historyAccess, canEdit: false },
      releases: { access: false, canEdit: false },
      index: { access: false, canEdit: false },
      formats: { access: false, canEdit: false },
      banlists: { access: false, canEdit: false },
    },
  };
}

async function flush(): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
}

describe('CatalogSection', () => {
  const getReferentials = vi.fn<CardApiService['getReferentials']>();
  const getArtists = vi.fn<CardApiService['getArtists']>();
  const createSet = vi.fn<CardApiService['createSet']>();
  const patchSet = vi.fn<CardApiService['patchSet']>();
  const uploadSetLogo = vi.fn<CardApiService['uploadSetLogo']>();
  const createOrganization = vi.fn<CardApiService['createOrganization']>();
  const patchOrganization = vi.fn<CardApiService['patchOrganization']>();
  const createArtist = vi.fn<CardApiService['createArtist']>();
  const patchArtist = vi.fn<CardApiService['patchArtist']>();
  const deleteEntity = vi.fn<CardApiService['deleteEntity']>();
  const getHistory = vi.fn<CardApiService['getHistory']>();
  const confirmAsk = vi.fn<ConfirmService['ask']>();

  beforeEach(() => {
    window.history.replaceState(null, '', '/admin/cardref/catalog');

    getReferentials.mockReset();
    getArtists.mockReset();
    createSet.mockReset();
    patchSet.mockReset();
    uploadSetLogo.mockReset();
    createOrganization.mockReset();
    patchOrganization.mockReset();
    createArtist.mockReset();
    patchArtist.mockReset();
    deleteEntity.mockReset();
    getHistory.mockReset();
    confirmAsk.mockReset();

    getReferentials.mockResolvedValue({
      factions: [],
      cardTypes: [],
      cardSubTypes: [],
      rarities: [],
      products: [],
      sets: [CORE_SET, FAN_SET],
      organizations: ORGS,
      keywords: [],
    });
    getArtists.mockResolvedValue({ artists: ARTISTS, creditMembers: [] });
    createSet.mockResolvedValue({});
    patchSet.mockResolvedValue({});
    uploadSetLogo.mockResolvedValue({});
    createOrganization.mockResolvedValue({});
    patchOrganization.mockResolvedValue({});
    createArtist.mockResolvedValue({});
    patchArtist.mockResolvedValue({});
    getHistory.mockResolvedValue({ total: 0, page: 1, pageSize: 30, draftCount: 0, items: [] });
    confirmAsk.mockResolvedValue(true);

    TestBed.configureTestingModule({
      imports: [CatalogSection],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: ALTERED_CORE,
          useValue: {
            baseUrl: '',
            siteName: 'AlteredCore',
            lang: 'fr',
            theme: 'dark',
            csrf: 'tok',
            services: {},
            page: {
              slug: 'cardref-catalog',
              basePath: '',
              assetsUrl: '',
              apiUrl: '/api/card-referential/',
            },
            setTitle: () => undefined,
          },
        },
        {
          provide: CardApiService,
          useValue: {
            getReferentials,
            getArtists,
            createSet,
            patchSet,
            uploadSetLogo,
            createOrganization,
            patchOrganization,
            createArtist,
            patchArtist,
            deleteEntity,
            getHistory,
            getReleases: vi.fn().mockResolvedValue({ pendingChanges: 0, releases: [] }),
            getStalePrints: vi.fn().mockResolvedValue({ total: 0, items: [] }),
            getSearchIndex: vi.fn().mockResolvedValue({ builds: [] }),
          },
        },
        { provide: ConfirmService, useValue: { ask: confirmAsk } },
      ],
    });

    const store = TestBed.inject(ReferentialStore);
    store.context.set(buildContext(true, true));
  });

  it('validates set reference (uppercase no _), origin/org mismatch, and en_US name inline', async () => {
    const fixture = TestBed.createComponent(CatalogSection);
    fixture.detectChanges();
    await flush();
    fixture.detectChanges();

    const newBtn = [...fixture.nativeElement.querySelectorAll('button')].find((b: HTMLButtonElement) =>
      b.textContent?.includes('Nouvelle extension'),
    ) as HTMLButtonElement;
    newBtn.click();
    await flush();
    fixture.detectChanges();

    const refInput = fixture.nativeElement.querySelector('#cr-set-ref') as HTMLInputElement;
    const enInput = fixture.nativeElement.querySelector('#cr-set-name-en_US') as HTMLInputElement;
    const saveBtn = [...fixture.nativeElement.querySelectorAll('button')].find((b: HTMLButtonElement) =>
      b.textContent?.includes('Enregistrer'),
    ) as HTMLButtonElement;

    refInput.value = 'BAD_REF';
    refInput.dispatchEvent(new Event('input'));
    enInput.value = 'My Set';
    enInput.dispatchEvent(new Event('input'));
    saveBtn.click();
    await flush();
    fixture.detectChanges();

    expect(createSet).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain('underscore');

    // Valid code, duplicate of CORE
    refInput.value = 'core';
    refInput.dispatchEvent(new Event('input'));
    saveBtn.click();
    await flush();
    fixture.detectChanges();
    expect(createSet).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain('CORE');

    // Valid new code, missing en_US
    refInput.value = 'FANB2';
    refInput.dispatchEvent(new Event('input'));
    enInput.value = '   ';
    enInput.dispatchEvent(new Event('input'));
    saveBtn.click();
    await flush();
    fixture.detectChanges();
    expect(createSet).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain('en_US');
  });

  it('closes creatingSet panel even if reloadReferentials fails after successful createSet (no double POST)', async () => {
    getReferentials
      .mockResolvedValueOnce({
        factions: [],
        cardTypes: [],
        cardSubTypes: [],
        rarities: [],
        products: [],
        sets: [CORE_SET],
        organizations: ORGS,
        keywords: [],
      })
      .mockRejectedValueOnce(new Error('Reload failed'));

    const toast = TestBed.inject(ToastService);
    const fixture = TestBed.createComponent(CatalogSection);
    fixture.detectChanges();
    await flush();
    fixture.detectChanges();

    const newBtn = [...fixture.nativeElement.querySelectorAll('button')].find((b: HTMLButtonElement) =>
      b.textContent?.includes('Nouvelle extension'),
    ) as HTMLButtonElement;
    newBtn.click();
    await flush();
    fixture.detectChanges();

    const refInput = fixture.nativeElement.querySelector('#cr-set-ref') as HTMLInputElement;
    const enInput = fixture.nativeElement.querySelector('#cr-set-name-en_US') as HTMLInputElement;
    refInput.value = 'FANB9';
    refInput.dispatchEvent(new Event('input'));
    enInput.value = 'Fan Nine';
    enInput.dispatchEvent(new Event('input'));

    const saveBtn = [...fixture.nativeElement.querySelectorAll('button')].find((b: HTMLButtonElement) =>
      b.textContent?.includes('Enregistrer'),
    ) as HTMLButtonElement;
    saveBtn.click();
    await flush();
    fixture.detectChanges();

    expect(createSet).toHaveBeenCalledTimes(1);
    expect(toast.current()?.tone).not.toBe('danger');
    expect(fixture.nativeElement.querySelector('#cr-set-ref')).toBeNull();
    expect(fixture.nativeElement.querySelector('.ac-notice--warning')?.textContent).toContain('Reload failed');
  });

  it('resets file input value on logo upload and disables Save/Cancel while uploading', async () => {
    let resolveUpload!: () => void;
    uploadSetLogo.mockImplementationOnce(
      () => new Promise<Record<string, unknown>>((resolve) => {
        resolveUpload = () => resolve({});
      }),
    );

    const fixture = TestBed.createComponent(CatalogSection);
    fixture.detectChanges();
    await flush();
    fixture.detectChanges();

    const coreBtn = [...fixture.nativeElement.querySelectorAll('button.cr-link-btn')].find((b: HTMLButtonElement) =>
      b.textContent?.includes('CORE'),
    ) as HTMLButtonElement;
    coreBtn.click();
    await flush();
    fixture.detectChanges();

    // Embedded entity history loads for catalog set
    expect(getHistory).toHaveBeenCalledWith(
      expect.objectContaining({ domain: 'catalog', entityType: 'set', entityKey: 'CORE' }),
      expect.any(AbortSignal),
    );

    const fileInput = fixture.nativeElement.querySelector('#cr-set-logo-input') as HTMLInputElement;
    const fakeFile = new File(['<svg></svg>'], 'logo.svg', { type: 'image/svg+xml' });
    Object.defineProperty(fileInput, 'files', { value: [fakeFile], configurable: true });
    const valueSetter = vi.spyOn(fileInput, 'value', 'set');

    fileInput.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(valueSetter).toHaveBeenCalledWith('');
    const saveBtn = [...fixture.nativeElement.querySelectorAll('button')].find((b: HTMLButtonElement) =>
      b.textContent?.includes('Enregistrer'),
    ) as HTMLButtonElement;
    const cancelBtn = [...fixture.nativeElement.querySelectorAll('button')].find((b: HTMLButtonElement) =>
      b.textContent?.includes('Annuler'),
    ) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);
    expect(cancelBtn.disabled).toBe(true);

    resolveUpload();
    await flush();
    fixture.detectChanges();
    expect(uploadSetLogo).toHaveBeenCalledWith('CORE', fakeFile, undefined);
    expect(saveBtn.disabled).toBe(false);
    expect(cancelBtn.disabled).toBe(false);
  });

  it('guards tab switching when form has unsaved changes and validates org/artist inputs', async () => {
    confirmAsk.mockResolvedValueOnce(false);
    const fixture = TestBed.createComponent(CatalogSection);
    fixture.detectChanges();
    await flush();
    fixture.detectChanges();

    const newSetBtn = [...fixture.nativeElement.querySelectorAll('button')].find((b: HTMLButtonElement) =>
      b.textContent?.includes('Nouvelle extension'),
    ) as HTMLButtonElement;
    newSetBtn.click();
    await flush();
    fixture.detectChanges();

    const refInput = fixture.nativeElement.querySelector('#cr-set-ref') as HTMLInputElement;
    refInput.value = 'DIRTY1';
    refInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const tabButtons = fixture.nativeElement.querySelectorAll('nav.ac-tabs button') as NodeListOf<HTMLButtonElement>;
    tabButtons[1].click(); // Organizations
    await flush();
    fixture.detectChanges();

    expect(confirmAsk).toHaveBeenCalledTimes(1);
    expect(tabButtons[0].getAttribute('aria-current')).toBe('page');

    // Allow leaving now
    confirmAsk.mockResolvedValueOnce(true);
    tabButtons[1].click();
    await flush();
    fixture.detectChanges();
    expect(tabButtons[1].getAttribute('aria-current')).toBe('page');
    expect(TestBed.inject(AdminNavService).state().catalog.tab).toBe('orgs');

    // Organization validation
    const newOrgBtn = [...fixture.nativeElement.querySelectorAll('button')].find((b: HTMLButtonElement) =>
      b.textContent?.includes('Nouvelle organisation'),
    ) as HTMLButtonElement;
    newOrgBtn.click();
    await flush();
    fixture.detectChanges();

    const saveOrgBtn = [...fixture.nativeElement.querySelectorAll('button')].find((b: HTMLButtonElement) =>
      b.textContent?.includes('Enregistrer'),
    ) as HTMLButtonElement;
    saveOrgBtn.click();
    await flush();
    fixture.detectChanges();
    expect(createOrganization).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('[role="alert"]')).not.toBeNull();

    // Switch to Artists (cancel dirty org prompt accepted)
    tabButtons[2].click();
    await flush();
    fixture.detectChanges();
    expect(tabButtons[2].getAttribute('aria-current')).toBe('page');
    expect(fixture.nativeElement.querySelector('label[for="cr-artist-search"]')).not.toBeNull();

    // Artist validation (empty & duplicate)
    const newArtBtn = [...fixture.nativeElement.querySelectorAll('button')].find((b: HTMLButtonElement) =>
      b.textContent?.includes('Nouvel artiste'),
    ) as HTMLButtonElement;
    newArtBtn.click();
    await flush();
    fixture.detectChanges();

    const artNick = fixture.nativeElement.querySelector('#cr-art-nick') as HTMLInputElement;
    artNick.value = 'alice';
    artNick.dispatchEvent(new Event('input'));
    const saveArtBtn = [...fixture.nativeElement.querySelectorAll('button')].find((b: HTMLButtonElement) =>
      b.textContent?.includes('Enregistrer'),
    ) as HTMLButtonElement;
    saveArtBtn.click();
    await flush();
    fixture.detectChanges();
    expect(createArtist).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain('Alice');
  });

  it('persists active tab and item selection from URL on init', async () => {
    window.history.replaceState(null, '', '/admin/cardref/catalog?tab=artists&q=bo&ref=2');
    const fixture = TestBed.createComponent(CatalogSection);
    fixture.detectChanges();
    await flush();
    fixture.detectChanges();

    const searchInput = fixture.nativeElement.querySelector('#cr-artist-search') as HTMLInputElement;
    expect(searchInput.value).toBe('bo');
    const rows = fixture.nativeElement.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain('Bob');
    expect((fixture.nativeElement.querySelector('#cr-art-nick') as HTMLInputElement).value).toBe('Bob');
  });

  it.each([
    { tab: 'sets', item: 'FANA1', args: ['sets', 'FANA1'], reload: getReferentials },
    { tab: 'orgs', item: 'REUNION', args: ['organizations', 'REUNION'], reload: getReferentials },
    { tab: 'artists', item: '2', args: ['artists', 2], reload: getArtists },
  ] as const)('deletes from the $tab tab, or says what still uses it', async ({ tab, item, args, reload }) => {
    window.history.replaceState(null, '', `/admin/cardref/catalog?tab=${tab}&ref=${item}`);
    const fixture = TestBed.createComponent(CatalogSection);
    const root = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await flush();
      fixture.detectChanges();
    };
    const button = () => [...root.querySelectorAll('button')].find((b) => b.textContent?.includes('Supprimer'));
    await settle();

    deleteEntity.mockRejectedValueOnce(
      new ApiError(409, 'detail', 'has_dependencies', { dependencies: [{ entityType: 'print', entityKey: 'FAN_FANA1_B_AX_01_C', detail: '' }] }),
    );
    button()!.click();
    await settle();
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('FAN_FANA1_B_AX_01_C');
    expect(confirmAsk).not.toHaveBeenCalled();

    deleteEntity.mockResolvedValue({ entityType: '', entityKey: item, dryRun: true, prints: [], hasPublicPrints: false, batchId: null });
    reload.mockClear();
    button()!.click();
    await settle();
    expect(deleteEntity).toHaveBeenLastCalledWith(...args, { reason: null });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(button()).toBeUndefined();
  });
});
