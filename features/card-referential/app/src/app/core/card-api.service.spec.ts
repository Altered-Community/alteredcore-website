import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { ALTERED_CORE } from '../embed/host';
import { CardApiService } from './card-api.service';

describe('CardApiService batch header scoping', () => {
  it('returns per-response batchId without leaking stale batchId across sequential requests', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ reference: 'ALT_CORE_B_AX_04_C' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'X-Batch-Id': '01950f00-1234-7000-8000-000000000001' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ reference: 'ALT_CORE_B_AX_04_C' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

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
              slug: 'cardref-cards',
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

    const api = TestBed.inject(CardApiService);
    const first = await api.patchPrintWithBatch('ALT_CORE_B_AX_04_C', { reason: 'edit 1' });
    const second = await api.patchPrintWithBatch('ALT_CORE_B_AX_04_C', { reason: 'no-op edit 2' });

    expect(first.batchId).toBe('01950f00-1234-7000-8000-000000000001');
    expect(second.batchId).toBeNull();
  });

  it('returns structured 404 RevertOutcomeDto on discardAllDrafts instead of throwing', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ok: false,
          statusCode: 404,
          mode: 'error',
          error: 'No pending draft changes found.',
        }),
        { status: 404, headers: { 'Content-Type': 'application/json' } },
      ),
    );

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

    const api = TestBed.inject(CardApiService);
    const outcome = await api.discardAllDrafts(false, 'cleanup');
    expect(outcome.ok).toBe(false);
    expect(outcome.statusCode).toBe(404);
    expect(outcome.error).toContain('No pending draft');
  });
});
