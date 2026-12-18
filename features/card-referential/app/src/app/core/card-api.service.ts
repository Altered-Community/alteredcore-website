import { Service, inject } from '@angular/core';
import { ALTERED_CORE } from '../embed/host';
import type {
  AdminContext,
  ArtistsResponse,
  BatchDetailResponse,
  CardDetailResponse,
  CardFamily,
  CardPrint,
  ChangeDetailResponse,
  EffectFragmentItem,
  EffectFragmentUsage,
  EffectLineInput,
  FamilyDetailResponse,
  HistoryListResponse,
  HistoryQueryParams,
  NextNumberResponse,
  PagedResponse,
  Referentials,
  ReleaseSummary,
  ReleasesResponse,
  RevertOutcomeDto,
  SearchIndexBuildSummary,
  SearchIndexListResponse,
  StalePrintItem,
} from './models';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

export interface BatchAwareResult<T> {
  data: T;
  batchId: string | null;
}

@Service()
export class CardApiService {
  private readonly host = inject(ALTERED_CORE);
  private readonly apiBase = this.host.page.apiUrl;

  getContext(): Promise<AdminContext> {
    return this.json<AdminContext>(`${this.apiBase}context`);
  }

  getReferentials(): Promise<Referentials> {
    return this.proxy<Referentials>('GET', '/api/referentials');
  }

  getArtists(): Promise<ArtistsResponse> {
    return this.proxy<ArtistsResponse>('GET', '/api/artists');
  }

  searchFamilies(params: { q?: string; type?: string; page?: number; pageSize?: number }): Promise<PagedResponse<CardFamily>> {
    return this.proxy<PagedResponse<CardFamily>>('GET', '/api/families', params);
  }

  getFamily(id: number): Promise<FamilyDetailResponse> {
    return this.proxy<FamilyDetailResponse>('GET', `/api/families/${id}`);
  }

  getCard(reference: string): Promise<CardDetailResponse> {
    return this.proxy<CardDetailResponse>('GET', `/api/cards/${encodeURIComponent(reference)}`);
  }

  getNextNumber(setRef: string, factionRef: string): Promise<NextNumberResponse> {
    return this.proxy<NextNumberResponse>('GET', `/api/admin/sets/${encodeURIComponent(setRef)}/next-number`, { faction: factionRef });
  }

  createFamily(body: Record<string, unknown>): Promise<{ family: CardFamily; print?: CardPrint }> {
    return this.proxy<{ family: CardFamily; print?: CardPrint }>('POST', '/api/admin/families', undefined, body);
  }

  patchFamily(id: number, body: Record<string, unknown>): Promise<CardFamily> {
    return this.proxy<CardFamily>('PATCH', `/api/admin/families/${id}`, undefined, body);
  }

  patchFamilyWithBatch(id: number, body: Record<string, unknown>): Promise<BatchAwareResult<CardFamily>> {
    return this.proxyWithBatch<CardFamily>('PATCH', `/api/admin/families/${id}`, undefined, body);
  }

  createVariant(familyId: number, body: Record<string, unknown>): Promise<CardPrint> {
    return this.proxy<CardPrint>('POST', `/api/admin/families/${familyId}/variants`, undefined, body);
  }

  updateVariant(
    familyId: number,
    raritySegment: string,
    body: {
      stats?: Record<string, number | null>;
      lines?: EffectLineInput[];
      alsoApplyTo?: string[];
      reason?: string | null;
      category?: string | null;
      errataMode?: string | null;
    },
  ): Promise<{ updated: string[] }> {
    return this.proxy<{ updated: string[] }>('PUT', `/api/admin/families/${familyId}/variants/${encodeURIComponent(raritySegment)}`, undefined, body);
  }

  updateVariantWithBatch(
    familyId: number,
    raritySegment: string,
    body: {
      stats?: Record<string, number | null>;
      lines?: EffectLineInput[];
      alsoApplyTo?: string[];
      reason?: string | null;
      category?: string | null;
      errataMode?: string | null;
    },
  ): Promise<BatchAwareResult<{ updated: string[] }>> {
    return this.proxyWithBatch<{ updated: string[] }>('PUT', `/api/admin/families/${familyId}/variants/${encodeURIComponent(raritySegment)}`, undefined, body);
  }

  createAltArt(body: Record<string, unknown>): Promise<CardPrint> {
    return this.proxy<CardPrint>('POST', '/api/admin/prints', undefined, body);
  }

  patchPrint(reference: string, body: Record<string, unknown>): Promise<CardPrint> {
    return this.proxy<CardPrint>('PATCH', `/api/admin/prints/${encodeURIComponent(reference)}`, undefined, body);
  }

  patchPrintWithBatch(reference: string, body: Record<string, unknown>): Promise<BatchAwareResult<CardPrint>> {
    return this.proxyWithBatch<CardPrint>('PATCH', `/api/admin/prints/${encodeURIComponent(reference)}`, undefined, body);
  }

  getStalePrints(): Promise<{ total: number; items: StalePrintItem[] }> {
    return this.proxy<{ total: number; items: StalePrintItem[] }>('GET', '/api/admin/prints/stale');
  }

  sourceArtProxyUrl(reference: string): string {
    return `${this.apiBase}source-art?reference=${encodeURIComponent(reference)}&_t=${Date.now()}`;
  }

  async uploadPrintImages(reference: string, formData: FormData, batchId?: string | null): Promise<CardPrint> {
    const url = `${this.apiBase}upload-images?reference=${encodeURIComponent(reference)}`;
    const headers: Record<string, string> = {};
    if (batchId) headers['X-Batch-Id'] = batchId;
    const res = await this.host.fetch(url, { method: 'POST', headers, body: formData });
    return this.parseResponse<CardPrint>(res);
  }

  async uploadSetLogo(setReference: string, file: File, reason?: string): Promise<Record<string, unknown>> {
    const fd = new FormData();
    fd.append('file', file, file.name);
    if (reason) fd.append('reason', reason);
    const url = `${this.apiBase}upload-logo?reference=${encodeURIComponent(setReference)}`;
    const res = await this.host.fetch(url, { method: 'POST', body: fd });
    return this.parseResponse<Record<string, unknown>>(res);
  }

  searchEffectFragments(params: {
    q?: string;
    type?: string;
    slot?: string;
    page?: number;
    pageSize?: number;
  }): Promise<PagedResponse<EffectFragmentItem>> {
    return this.proxy<PagedResponse<EffectFragmentItem>>('GET', '/api/admin/effect-fragments', params);
  }

  getEffectFragmentUsage(idGd: number): Promise<EffectFragmentUsage> {
    return this.proxy<EffectFragmentUsage>('GET', `/api/admin/effect-fragments/${idGd}/usage`);
  }

  patchEffectFragment(idGd: number, body: Record<string, unknown>): Promise<EffectFragmentItem> {
    return this.proxy<EffectFragmentItem>('PATCH', `/api/admin/effect-fragments/${idGd}`, undefined, body);
  }

  createOrganization(body: { reference: string; name: string; reason?: string | null }): Promise<Record<string, unknown>> {
    return this.proxy('POST', '/api/admin/organizations', undefined, body);
  }

  patchOrganization(reference: string, body: { name: string; reason?: string | null }): Promise<Record<string, unknown>> {
    return this.proxy('PATCH', `/api/admin/organizations/${encodeURIComponent(reference)}`, undefined, body);
  }

  createSet(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.proxy('POST', '/api/admin/sets', undefined, body);
  }

  patchSet(reference: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.proxy('PATCH', `/api/admin/sets/${encodeURIComponent(reference)}`, undefined, body);
  }

  createArtist(body: { nickName: string; memberIds?: number[]; reason?: string | null }): Promise<Record<string, unknown>> {
    return this.proxy('POST', '/api/admin/artists', undefined, body);
  }

  patchArtist(id: number, body: { nickName?: string; memberIds?: number[]; reason?: string | null }): Promise<Record<string, unknown>> {
    return this.proxy('PATCH', `/api/admin/artists/${id}`, undefined, body);
  }

  getReleases(): Promise<ReleasesResponse> {
    return this.proxy<ReleasesResponse>('GET', '/api/admin/releases');
  }

  getRelease(version: number): Promise<ReleaseSummary> {
    return this.proxy<ReleaseSummary>('GET', `/api/admin/releases/${version}`);
  }

  createRelease(body: { notes?: string | null; autoIndex?: boolean }): Promise<ReleaseSummary> {
    return this.proxy<ReleaseSummary>('POST', '/api/admin/releases', undefined, body);
  }

  getSearchIndex(): Promise<SearchIndexListResponse> {
    return this.proxy<SearchIndexListResponse>('GET', '/api/admin/search-index');
  }

  getSearchIndexBuild(id: number): Promise<SearchIndexBuildSummary> {
    return this.proxy<SearchIndexBuildSummary>('GET', `/api/admin/search-index/${id}`);
  }

  createSearchIndexBuild(body: { releaseVersion?: number; mode?: 'full' | 'nonunique' }): Promise<SearchIndexBuildSummary> {
    return this.proxy<SearchIndexBuildSummary>('POST', '/api/admin/search-index', undefined, body);
  }

  getHistory(params: HistoryQueryParams, signal?: AbortSignal): Promise<HistoryListResponse> {
    return this.proxy<HistoryListResponse>('GET', '/api/admin/history', params, undefined, signal);
  }

  getHistoryChange(id: number): Promise<ChangeDetailResponse> {
    return this.proxy<ChangeDetailResponse>('GET', `/api/admin/history/changes/${id}`);
  }

  getHistoryBatch(batchId: string): Promise<BatchDetailResponse> {
    return this.proxy<BatchDetailResponse>('GET', `/api/admin/history/batches/${encodeURIComponent(batchId)}`);
  }

  async revertHistory(body: {
    kind: 'change' | 'batch';
    id: number | string;
    reason?: string | null;
    dryRun?: boolean;
    expectedMode?: string | null;
    allowAsync?: boolean;
  }): Promise<RevertOutcomeDto> {
    const res = await this.host.fetch(`${this.apiBase}revert`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const outcome = await this.parseResponse<RevertOutcomeDto | null>(res, [403, 404, 409, 422]);
    if (!outcome || typeof outcome.ok !== 'boolean') {
      throw new ApiError(res.status, 'Invalid empty revert response.');
    }
    return outcome;
  }

  async discardAllDrafts(dryRun: boolean, reason?: string | null): Promise<RevertOutcomeDto> {
    const res = await this.host.fetch(`${this.apiBase}history-bulk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'discard_all', dryRun, reason: reason ?? null }),
    });
    const outcome = await this.parseResponse<RevertOutcomeDto | null>(res, [403, 404, 409, 422]);
    if (!outcome || typeof outcome.ok !== 'boolean') {
      throw new ApiError(res.status, 'Invalid empty bulk discard response.');
    }
    return outcome;
  }

  async reclassifyDrafts(changeIds: number[], category: string, reason?: string | null): Promise<{ updated: number; category: string }> {
    const res = await this.host.fetch(`${this.apiBase}history-bulk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'reclassify', changeIds, category, ...(reason !== undefined ? { reason } : {}) }),
    });
    return this.parseResponse<{ updated: number; category: string }>(res);
  }

  private async proxy<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    query?: Record<string, string | number | boolean | undefined | null> | HistoryQueryParams,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
    const result = await this.proxyWithBatch<T>(method, path, query, body, signal);
    return result.data;
  }

  private async proxyWithBatch<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    query?: Record<string, string | number | boolean | undefined | null> | HistoryQueryParams,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<BatchAwareResult<T>> {
    const usp = new URLSearchParams();
    usp.set('path', path);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && v !== '') usp.set(k, String(v));
      }
    }
    const url = `${this.apiBase}cardapi?${usp.toString()}`;
    const init: RequestInit = { method, signal };
    if (body !== undefined) {
      init.headers = { 'Content-Type': 'application/json' };
      init.body = JSON.stringify(body);
    }
    const res = await this.host.fetch(url, init);
    return this.parseResponseWithBatch<T>(res);
  }

  private async json<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await this.host.fetch(url, init);
    return this.parseResponse<T>(res);
  }

  private async parseResponse<T>(res: Response, structuredErrorStatuses: readonly number[] = []): Promise<T> {
    const { data } = await this.parseResponseWithBatch<T>(res, structuredErrorStatuses);
    return data;
  }

  private async parseResponseWithBatch<T>(
    res: Response,
    structuredErrorStatuses: readonly number[] = [],
  ): Promise<BatchAwareResult<T>> {
    const headerBatch = res.headers?.get?.('X-Batch-Id')?.trim() || null;
    const text = await res.text();
    let data: Record<string, unknown> | null = null;
    if (text) {
      try {
        data = JSON.parse(text) as Record<string, unknown>;
      } catch {
        data = null;
      }
    }
    if (structuredErrorStatuses.includes(res.status) && data && typeof data['statusCode'] === 'number') {
      return { data: data as T, batchId: headerBatch };
    }
    if (!res.ok) {
      const msg =
        (data && typeof data['detail'] === 'string' && data['detail']) ||
        (data && typeof data['title'] === 'string' && data['title']) ||
        (data && typeof data['error'] === 'string' && data['error']) ||
        `HTTP ${res.status}`;
      const code = data && typeof data['error'] === 'string' ? data['error'] : undefined;
      throw new ApiError(res.status, msg, code);
    }
    return { data: data as T, batchId: headerBatch };
  }
}
