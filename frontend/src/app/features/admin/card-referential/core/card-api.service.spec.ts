import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ALTERED_CORE } from '../cardref-host.provider';
import { ApiError, CardApiService } from './card-api.service';

describe('CardApiService', () => {
  let api: CardApiService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        CardApiService,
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
              slug: 'cardref-history',
              basePath: '',
              assetsUrl: '',
              apiUrl: '/api/card-referential/',
            },
            setTitle: () => undefined,
          },
        },
      ],
    });
    api = TestBed.inject(CardApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    TestBed.resetTestingModule();
  });

  it('returns structured 409 RevertOutcomeDto on revertHistory instead of throwing', async () => {
    const promise = api.revertHistory({ kind: 'change', id: 42, dryRun: true });
    const req = httpMock.expectOne('/api/card-referential/revert');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ kind: 'change', id: 42, dryRun: true });
    req.flush(
      JSON.stringify({
        ok: false,
        statusCode: 409,
        mode: 'conflict',
        dryRun: true,
        revertedChangeIds: [],
        createdChangeIds: [],
        createdBatchId: null,
        owningDomains: ['cards'],
        requiresPublishPerm: false,
        visualsMarkedStale: 0,
        conflict: {
          errorCode: 'newer_changes_exist',
          message: 'Newer change blocks LIFO revert.',
          targetChangeId: 42,
          entityType: 'print',
          entityKey: 'ALT_CORE_B_AX_04_C',
          conflictingFields: [],
          blockingChanges: [],
          dependencies: [],
        },
      }),
      { status: 409, statusText: 'Conflict' },
    );

    const outcome = await promise;
    expect(outcome.ok).toBe(false);
    expect(outcome.statusCode).toBe(409);
    expect(outcome.conflict?.errorCode).toBe('newer_changes_exist');
  });

  it('posts multipart FormData to upload-images and throws ApiError on server error', async () => {
    const fd = new FormData();
    const uploadPromise = api.uploadPrintImages('ALT_CORE_B_AX_04_C', fd);
    const uploadReq = httpMock.expectOne('/api/card-referential/upload-images?reference=ALT_CORE_B_AX_04_C');
    expect(uploadReq.request.method).toBe('POST');
    expect(uploadReq.request.body).toBe(fd);
    uploadReq.flush(JSON.stringify({ reference: 'ALT_CORE_B_AX_04_C', imageVersion: 2 }));

    const uploaded = await uploadPromise;
    expect(uploaded.imageVersion).toBe(2);

    const patchPromise = api.patchPrint('BAD', { reason: 'x' });
    const patchReq = httpMock.expectOne((r) => r.url.includes(encodeURIComponent('/api/admin/prints/BAD')));
    expect(patchReq.request.method).toBe('PATCH');
    patchReq.flush(
      JSON.stringify({ error: 'validation_failed', detail: 'Invalid print reference.' }),
      { status: 422, statusText: 'Unprocessable Entity' },
    );
    await expect(patchPromise).rejects.toThrow(ApiError);
  });

  it('throws ApiError with code invalid_json when an ok response has malformed JSON', async () => {
    const promise = api.getReferentials();
    const req = httpMock.expectOne((r) => r.url.includes(encodeURIComponent('/api/referentials')));
    req.flush('not-json{{{');
    await expect(promise).rejects.toMatchObject({ status: 200, code: 'invalid_json' });
  });

  it('cancels requests on AbortSignal and chunks getBanlistEntries over 50 items', async () => {
    const ctrl = new AbortController();
    const searchPromise = api.searchFamilies({ q: 'lyra' }, ctrl.signal);
    const searchReq = httpMock.expectOne((r) => r.url.includes(encodeURIComponent('/api/families')));
    expect(searchReq.request.method).toBe('GET');
    ctrl.abort();
    await expect(searchPromise).rejects.toMatchObject({ name: 'AbortError' });
    expect(searchReq.cancelled).toBe(true);

    const refs = Array.from({ length: 120 }, (_, i) => `AX_${i}`);
    const entriesPromise = api.getBanlistEntries(refs);
    const chunkReqs = httpMock.match((r) => r.url.includes(encodeURIComponent('/api/admin/formats/banlist-entries')));
    expect(chunkReqs).toHaveLength(3);
    for (const r of chunkReqs) {
      r.flush(JSON.stringify([{ entry: 'AX_01' }]));
    }
    const entries = await entriesPromise;
    expect(entries).toHaveLength(3);
  });

  it('fetches source artwork blobs with X-Source-Color-Space and reports HTTP errors as ApiError', async () => {
    const blob = new Blob(['img'], { type: 'image/png' });
    const artPromise = api.fetchSourceArt('ALT_CORE_B_AX_01_C');
    const artReq = httpMock.expectOne((r) =>
      r.url.startsWith('/api/card-referential/source-art?reference=ALT_CORE_B_AX_01_C'),
    );
    expect(artReq.request.method).toBe('GET');
    expect(artReq.request.responseType).toBe('blob');
    artReq.flush(blob, { headers: { 'X-Source-Color-Space': 'adobe-rgb' } });

    const art = await artPromise;
    expect(art.colorSpace).toBe('adobe-rgb');
    expect(art.blob).toBe(blob);

    const errPromise = api.fetchSourceArt('MISSING');
    const errReq = httpMock.expectOne((r) => r.url.startsWith('/api/card-referential/source-art?reference=MISSING'));
    errReq.flush(new Blob(), { status: 404, statusText: 'Not Found' });
    await expect(errPromise).rejects.toMatchObject({ status: 404 });
  });

  it('forwards host locale query param on history list, change, and batch endpoints', async () => {
    const listPromise = api.getHistory({ page: 1 });
    const listReq = httpMock.expectOne((r) => r.url.includes(encodeURIComponent('/api/admin/history')));
    expect(listReq.request.url).toContain('locale=fr');
    listReq.flush(JSON.stringify({ total: 0, page: 1, pageSize: 30, draftCount: 0, items: [] }));
    await listPromise;

    const changePromise = api.getHistoryChange(7);
    const changeReq = httpMock.expectOne((r) => r.url.includes(encodeURIComponent('/api/admin/history/changes/7')));
    expect(changeReq.request.url).toContain('locale=fr');
    changeReq.flush(JSON.stringify({ change: {}, batch: {}, revertedTarget: null, revertedBy: [] }));
    await changePromise;

    const batchPromise = api.getHistoryBatch('01950f00-1234-7000-8000-000000000010');
    const batchReq = httpMock.expectOne((r) =>
      r.url.includes(encodeURIComponent('/api/admin/history/batches/01950f00-1234-7000-8000-000000000010')),
    );
    expect(batchReq.request.url).toContain('locale=fr');
    batchReq.flush(JSON.stringify({ batch: {}, revertedTargets: [], revertedBy: [] }));
    await batchPromise;
  });
});
