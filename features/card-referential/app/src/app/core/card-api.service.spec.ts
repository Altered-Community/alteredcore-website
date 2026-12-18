import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { ALTERED_CORE } from '../embed/host';
import { ApiError, CardApiService } from './card-api.service';

function setupApi(fetchMock: typeof fetch): CardApiService {
  TestBed.configureTestingModule({
    providers: [
      CardApiService,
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
            slug: 'cardref-history',
            basePath: '',
            subPath: '',
            assetsUrl: '',
            apiUrl: '/api/card-referential/',
            mount: 'shadow',
          },
          fetch: fetchMock,
          setTitle: () => undefined,
          getMount: () => {
            throw new Error('unused');
          },
        },
      },
    ],
  });
  return TestBed.inject(CardApiService);
}

describe('CardApiService', () => {
  it('returns structured 409 RevertOutcomeDto on revertHistory instead of throwing', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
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
            errorCode: 'newer_change_exists',
            message: 'Newer change blocks LIFO revert.',
            targetChangeId: 42,
            entityType: 'print',
            entityKey: 'ALT_CORE_B_AX_04_C',
            conflictingFields: [],
            blockingChanges: [],
            dependencies: [],
          },
        }),
        { status: 409, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const api = setupApi(fetchMock);
    const outcome = await api.revertHistory({ kind: 'change', id: 42, dryRun: true });
    expect(outcome.ok).toBe(false);
    expect(outcome.statusCode).toBe(409);
    expect(outcome.conflict?.errorCode).toBe('newer_change_exists');
  });

  it('posts multipart FormData to upload-images and throws ApiError on server error', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ reference: 'ALT_CORE_B_AX_04_C', imageVersion: 2 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'validation_failed', detail: 'Invalid print reference.' }), {
          status: 422,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const api = setupApi(fetchMock);
    const fd = new FormData();
    const uploaded = await api.uploadPrintImages('ALT_CORE_B_AX_04_C', fd);
    expect(uploaded.imageVersion).toBe(2);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/card-referential/upload-images?reference=ALT_CORE_B_AX_04_C',
      { method: 'POST', body: fd },
    );

    await expect(api.patchPrint('BAD', { reason: 'x' })).rejects.toThrow(ApiError);
  });
});
