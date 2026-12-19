import { Service, inject } from '@angular/core';
import { ALTERED_CORE } from '../embed/host';
import type {
  AdminContext,
  AllowlistEntry,
  ArtistsResponse,
  BanlistEntryInfo,
  BanlistSaveResult,
  BatchDetailResponse,
  CardDetailResponse,
  CardFamily,
  CardPrint,
  ChangeDetailResponse,
  DeckfmtPlan,
  DeckfmtPublication,
  DeckfmtPublishResult,
  EffectFragmentItem,
  EffectFragmentUsage,
  EffectLineInput,
  FamilyDetailResponse,
  FormatsDocument,
  FormatsPublication,
  FormatsPublishResult,
  HistoryListResponse,
  HistoryQueryParams,
  LoreStoryItem,
  NextNumberResponse,
  PagedResponse,
  Referentials,
  ReleaseSummary,
  ReleasesResponse,
  RevertOutcomeDto,
  RulingDetailResponse,
  RulingScopeChoice,
  RulingItem,
  SearchIndexBuildSummary,
  SearchIndexListResponse,
  SeasonActivateResult,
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

@Service()
export class CardApiService {
  private readonly host = inject(ALTERED_CORE);
  private readonly apiBase = this.host.page.apiUrl;

  getContext(): Promise<AdminContext> {
    return this.json<AdminContext>(`${this.apiBase}context`);
  }

  getReferentials(signal?: AbortSignal): Promise<Referentials> {
    return this.proxy<Referentials>('GET', '/api/referentials', undefined, undefined, signal);
  }

  getArtists(signal?: AbortSignal): Promise<ArtistsResponse> {
    return this.proxy<ArtistsResponse>('GET', '/api/artists', undefined, undefined, signal);
  }

  searchFamilies(
    params: { q?: string; type?: string; page?: number; pageSize?: number },
    signal?: AbortSignal,
  ): Promise<PagedResponse<CardFamily>> {
    return this.proxy<PagedResponse<CardFamily>>('GET', '/api/families', params, undefined, signal);
  }

  getFamily(id: number, signal?: AbortSignal): Promise<FamilyDetailResponse> {
    return this.proxy<FamilyDetailResponse>('GET', `/api/families/${id}`, undefined, undefined, signal);
  }

  getCard(reference: string, signal?: AbortSignal): Promise<CardDetailResponse> {
    return this.proxy<CardDetailResponse>('GET', `/api/cards/${encodeURIComponent(reference)}`, undefined, undefined, signal);
  }

  getNextNumber(setRef: string, factionRef: string, signal?: AbortSignal): Promise<NextNumberResponse> {
    return this.proxy<NextNumberResponse>(
      'GET',
      `/api/admin/sets/${encodeURIComponent(setRef)}/next-number`,
      { faction: factionRef },
      undefined,
      signal,
    );
  }

  createFamily(body: Record<string, unknown>): Promise<{ family: CardFamily; print?: CardPrint }> {
    return this.proxy<{ family: CardFamily; print?: CardPrint }>('POST', '/api/admin/families', undefined, body);
  }

  patchFamily(id: number, body: Record<string, unknown>): Promise<CardFamily> {
    return this.proxy<CardFamily>('PATCH', `/api/admin/families/${id}`, undefined, body);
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

  createAltArt(body: Record<string, unknown>): Promise<CardPrint> {
    return this.proxy<CardPrint>('POST', '/api/admin/prints', undefined, body);
  }

  patchPrint(reference: string, body: Record<string, unknown>): Promise<CardPrint> {
    return this.proxy<CardPrint>('PATCH', `/api/admin/prints/${encodeURIComponent(reference)}`, undefined, body);
  }

  getStalePrints(): Promise<{ total: number; items: StalePrintItem[] }> {
    return this.proxy<{ total: number; items: StalePrintItem[] }>('GET', '/api/admin/prints/stale');
  }

  /** Appends `_t` timestamp to bypass browser/CDN caching after an artwork upload or crop change. */
  sourceArtProxyUrl(reference: string): string {
    return `${this.apiBase}source-art?reference=${encodeURIComponent(reference)}&_t=${Date.now()}`;
  }

  async uploadPrintImages(reference: string, formData: FormData): Promise<CardPrint> {
    const url = `${this.apiBase}upload-images?reference=${encodeURIComponent(reference)}`;
    const res = await this.host.fetch(url, { method: 'POST', body: formData });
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

  searchEffectFragments(
    params: {
      q?: string;
      type?: string;
      slot?: string;
      page?: number;
      pageSize?: number;
    },
    signal?: AbortSignal,
  ): Promise<PagedResponse<EffectFragmentItem>> {
    return this.proxy<PagedResponse<EffectFragmentItem>>('GET', '/api/admin/effect-fragments', params, undefined, signal);
  }

  getEffectFragmentUsage(idGd: number, signal?: AbortSignal): Promise<EffectFragmentUsage> {
    return this.proxy<EffectFragmentUsage>('GET', `/api/admin/effect-fragments/${idGd}/usage`, undefined, undefined, signal);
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

  createRelease(body: { notes: string | null; autoIndex: true; allowStaleVisuals: boolean }): Promise<ReleaseSummary> {
    return this.proxy<ReleaseSummary>('POST', '/api/admin/releases', undefined, body);
  }

  getSearchIndex(): Promise<SearchIndexListResponse> {
    return this.proxy<SearchIndexListResponse>('GET', '/api/admin/search-index');
  }

  getSearchIndexBuild(id: number): Promise<SearchIndexBuildSummary> {
    return this.proxy<SearchIndexBuildSummary>('GET', `/api/admin/search-index/${id}`);
  }

  createSearchIndexBuild(body: { mode: 'nonunique' | 'full'; releaseVersion?: number }): Promise<SearchIndexBuildSummary> {
    return this.proxy<SearchIndexBuildSummary>('POST', '/api/admin/search-index', undefined, body);
  }

  searchLore(
    params: { q?: string; unresolved?: boolean; page?: number; pageSize?: number },
    signal?: AbortSignal,
  ): Promise<PagedResponse<LoreStoryItem>> {
    return this.proxy<PagedResponse<LoreStoryItem>>(
      'GET',
      '/api/admin/lore',
      {
        q: params.q,
        unresolved: params.unresolved ? 'true' : undefined,
        page: params.page,
        pageSize: params.pageSize,
      },
      undefined,
      signal,
    );
  }

  getLore(id: string, signal?: AbortSignal): Promise<LoreStoryItem> {
    return this.proxy<LoreStoryItem>('GET', `/api/admin/lore/${encodeURIComponent(id)}`, undefined, undefined, signal);
  }

  createLore(body: Record<string, unknown>): Promise<LoreStoryItem> {
    return this.proxy<LoreStoryItem>('POST', '/api/admin/lore', undefined, body);
  }

  updateLore(id: string, body: Record<string, unknown>): Promise<LoreStoryItem> {
    return this.proxy<LoreStoryItem>('PUT', `/api/admin/lore/${encodeURIComponent(id)}`, undefined, body);
  }

  deleteLore(id: string, reason?: string | null): Promise<void> {
    return this.proxy<void>('DELETE', `/api/admin/lore/${encodeURIComponent(id)}`, reason ? { reason } : undefined);
  }

  searchRulings(
    params: { q?: string; familyId?: number | null; page?: number; pageSize?: number },
    signal?: AbortSignal,
  ): Promise<PagedResponse<RulingItem>> {
    return this.proxy<PagedResponse<RulingItem>>(
      'GET',
      '/api/admin/rulings',
      {
        q: params.q,
        familyId: params.familyId ?? undefined,
        page: params.page,
        pageSize: params.pageSize,
      },
      undefined,
      signal,
    );
  }

  getRuling(id: string, signal?: AbortSignal): Promise<RulingDetailResponse> {
    return this.proxy<RulingDetailResponse>('GET', `/api/admin/rulings/${encodeURIComponent(id)}`, undefined, undefined, signal);
  }

  getRulingScopeChoices(familyId: number, signal?: AbortSignal): Promise<RulingScopeChoice[]> {
    return this.proxy<RulingScopeChoice[]>('GET', '/api/admin/rulings/scope-choices', { familyId }, undefined, signal);
  }

  createRuling(body: Record<string, unknown>): Promise<RulingItem> {
    return this.proxy<RulingItem>('POST', '/api/admin/rulings', undefined, body);
  }

  updateRuling(id: string, body: Record<string, unknown>): Promise<RulingItem> {
    return this.proxy<RulingItem>('PUT', `/api/admin/rulings/${encodeURIComponent(id)}`, undefined, body);
  }

  deleteRuling(id: string, reason?: string | null): Promise<void> {
    return this.proxy<void>('DELETE', `/api/admin/rulings/${encodeURIComponent(id)}`, reason ? { reason } : undefined);
  }

  getFormats(): Promise<FormatsDocument> {
    return this.proxy<FormatsDocument>('GET', '/api/formats');
  }

  getAllowlists(): Promise<AllowlistEntry[]> {
    return this.proxy<AllowlistEntry[]>('GET', '/api/admin/allowlists');
  }

  getDeckfmtPlan(): Promise<DeckfmtPlan> {
    return this.proxy<DeckfmtPlan>('GET', '/api/admin/deckfmt/plan');
  }

  getFormatsPublication(): Promise<FormatsPublication> {
    return this.proxy<FormatsPublication>('GET', '/api/admin/formats/publication');
  }

  getDeckfmtPublication(): Promise<DeckfmtPublication> {
    return this.proxy<DeckfmtPublication>('GET', '/api/admin/deckfmt/publication');
  }

  publishFormats(): Promise<FormatsPublishResult> {
    return this.proxy<FormatsPublishResult>('POST', '/api/admin/formats/publish', undefined, {});
  }

  publishDeckfmt(): Promise<DeckfmtPublishResult> {
    return this.proxy<DeckfmtPublishResult>('POST', '/api/admin/deckfmt/publish', undefined, {});
  }

  activateSeason(format: string, season: string): Promise<SeasonActivateResult> {
    return this.proxy<SeasonActivateResult>(
      'POST',
      `/api/admin/formats/${encodeURIComponent(format)}/seasons/${encodeURIComponent(season)}/activate`,
      undefined,
      {},
    );
  }

  /**
   * Resolves display metadata for banlist entries. Chunks large lists to keep query URLs
   * well under proxy/server URL length limits (~2 KB per request).
   */
  async getBanlistEntries(entries: readonly string[], signal?: AbortSignal): Promise<BanlistEntryInfo[]> {
    if (entries.length === 0) return [];
    const CHUNK_SIZE = 50;
    if (entries.length <= CHUNK_SIZE) {
      return this.proxy<BanlistEntryInfo[]>(
        'GET',
        '/api/admin/formats/banlist-entries',
        { entries: entries.join(',') },
        undefined,
        signal,
      );
    }
    const chunks: string[][] = [];
    for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
      chunks.push(entries.slice(i, i + CHUNK_SIZE));
    }
    const results = await Promise.all(
      chunks.map((chunk) =>
        this.proxy<BanlistEntryInfo[]>(
          'GET',
          '/api/admin/formats/banlist-entries',
          { entries: chunk.join(',') },
          undefined,
          signal,
        ),
      ),
    );
    return results.flat();
  }

  saveBanlist(
    route: string,
    body: { kind: 'Banned' | 'Suspended'; season: string | null; add: string[]; remove: string[]; reason: string | null },
  ): Promise<BanlistSaveResult> {
    return this.proxy<BanlistSaveResult>('POST', route, undefined, body);
  }

  getHistory(params: HistoryQueryParams, signal?: AbortSignal): Promise<HistoryListResponse> {
    return this.proxy<HistoryListResponse>('GET', '/api/admin/history', params, undefined, signal);
  }

  getHistoryChange(id: number, signal?: AbortSignal): Promise<ChangeDetailResponse> {
    return this.proxy<ChangeDetailResponse>('GET', `/api/admin/history/changes/${id}`, undefined, undefined, signal);
  }

  getHistoryBatch(batchId: string, signal?: AbortSignal): Promise<BatchDetailResponse> {
    return this.proxy<BatchDetailResponse>(
      'GET',
      `/api/admin/history/batches/${encodeURIComponent(batchId)}`,
      undefined,
      undefined,
      signal,
    );
  }

  async revertHistory(body: {
    kind: 'change' | 'batch';
    id: number | string;
    reason?: string | null;
    dryRun?: boolean;
    expectedMode?: string | null;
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

  private async proxy<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    query?: Record<string, string | number | boolean | undefined | null> | HistoryQueryParams,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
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
    return this.parseResponse<T>(res);
  }

  private async json<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await this.host.fetch(url, init);
    return this.parseResponse<T>(res);
  }

  private async parseResponse<T>(res: Response, structuredErrorStatuses: readonly number[] = []): Promise<T> {
    const text = await res.text();
    let data: Record<string, unknown> | null = null;
    let invalidJson = false;
    if (text.trim() !== '') {
      try {
        data = JSON.parse(text) as Record<string, unknown>;
      } catch {
        data = null;
        invalidJson = true;
      }
    }
    if (structuredErrorStatuses.includes(res.status) && data && typeof data['statusCode'] === 'number') {
      return data as T;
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
    if (invalidJson) {
      throw new ApiError(res.status, 'Invalid JSON response.', 'invalid_json');
    }
    return data as T;
  }
}
