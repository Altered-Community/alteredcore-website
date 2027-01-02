import { Service, inject } from '@angular/core';
import { AdminCrudClient } from './admin-crud.helper';
import type {
  AdminBgaTournamentAddPayload,
  AdminCardsJsonResponse,
  AdminDeckVoteResponse,
  AdminEventBrand,
  AdminEventsSettingsResponse,
  AdminFrontierSeason,
  AdminTournamentRankingResponse,
  AdminTournamentSettingsResponse,
  AdminTournamentsListResponse,
  AdminUniquesFormatResponse,
} from './admin.models';

@Service()
export class AdminFeatureApi {
  private readonly crud = inject(AdminCrudClient);

  /* ── Cards JSON ── */
  getCardsJson(file?: string): Promise<AdminCardsJsonResponse> {
    return this.crud.get<AdminCardsJsonResponse>('/features/cards/json', { file });
  }

  saveCardsJson(file: string, content: string): Promise<{ file: string; sizeBytes: number; modifiedAt: string }> {
    return this.crud.put<{ file: string; sizeBytes: number; modifiedAt: string }>('/features/cards/json', {
      file,
      content,
    });
  }

  /* ── Uniques Format ── */
  getUniquesFormat(): Promise<AdminUniquesFormatResponse> {
    return this.crud.get<AdminUniquesFormatResponse>('/features/cards/uniques-format');
  }

  saveUniquesFormat(
    formatId: string,
  ): Promise<{ formatId: string; deckApi: { ok: boolean; season?: string; error?: string } | null }> {
    return this.crud.put<{ formatId: string; deckApi: { ok: boolean; season?: string; error?: string } | null }>(
      '/features/cards/uniques-format',
      { formatId },
    );
  }

  /* ── Events Settings ── */
  getEventsSettings(): Promise<AdminEventsSettingsResponse> {
    return this.crud.get<AdminEventsSettingsResponse>('/features/events');
  }

  saveEventsApiKey(payload: { apiKey?: string; clear?: boolean }): Promise<{ apiKeyConfigured: boolean }> {
    return this.crud.put<{ apiKeyConfigured: boolean }>('/features/events/api-key', payload);
  }

  testEventsApiKey(apiKey?: string): Promise<{ ok: boolean; message?: string }> {
    return this.crud.post<{ ok: boolean; message?: string }>('/features/events/api-key/test', { apiKey });
  }

  uploadEventsBgaJson(file: File): Promise<{ count: number; exportedAt?: string; uploadedAt?: string }> {
    const fd = new FormData();
    fd.append('file', file, file.name);
    return this.crud.post<{ count: number; exportedAt?: string; uploadedAt?: string }>('/features/events/bga/upload', fd);
  }

  eventsBgaDownloadUrl(): string {
    return this.crud.url('/features/events/bga/download');
  }

  addEventsBgaTournament(payload: AdminBgaTournamentAddPayload): Promise<{ count: number }> {
    return this.crud.post<{ count: number }>('/features/events/bga/tournaments', payload);
  }

  createFrontierSeason(payload: Omit<AdminFrontierSeason, 'id'>): Promise<{ season: AdminFrontierSeason }> {
    return this.crud.post<{ season: AdminFrontierSeason }>('/features/events/frontier-seasons', payload);
  }

  updateFrontierSeason(id: string, payload: Omit<AdminFrontierSeason, 'id'>): Promise<{ season: AdminFrontierSeason }> {
    return this.crud.put<{ season: AdminFrontierSeason }>(
      `/features/events/frontier-seasons/${encodeURIComponent(id)}`,
      payload,
    );
  }

  deleteFrontierSeason(id: string): Promise<{ ok: boolean }> {
    return this.crud.delete<{ ok: boolean }>(`/features/events/frontier-seasons/${encodeURIComponent(id)}`);
  }

  uploadEventsFrontierLogo(file: File): Promise<{ frontierLogoUrl: string; frontierLogoCustom: boolean }> {
    const fd = new FormData();
    fd.append('file', file, file.name);
    return this.crud.post<{ frontierLogoUrl: string; frontierLogoCustom: boolean }>(
      '/features/events/frontier-logo',
      fd,
    );
  }

  deleteEventsFrontierLogo(): Promise<{ frontierLogoUrl: string; frontierLogoCustom: boolean }> {
    return this.crud.delete<{ frontierLogoUrl: string; frontierLogoCustom: boolean }>('/features/events/frontier-logo');
  }

  saveEventBrand(
    id: string | null,
    payload: {
      name: string;
      matchName: string;
      matchSeries: string;
      source: 'all' | 'bga' | 'physical';
      showEveryWeekday: boolean;
      file?: File | null;
    },
  ): Promise<{ brand: AdminEventBrand }> {
    const fd = new FormData();
    fd.append('name', payload.name);
    fd.append('matchName', payload.matchName);
    fd.append('matchSeries', payload.matchSeries);
    fd.append('source', payload.source);
    fd.append('showEveryWeekday', payload.showEveryWeekday ? '1' : '0');
    if (payload.file) {
      fd.append('file', payload.file, payload.file.name);
    }
    if (id) {
      return this.crud.put<{ brand: AdminEventBrand }>(`/features/events/brands/${encodeURIComponent(id)}`, fd);
    }
    return this.crud.post<{ brand: AdminEventBrand }>('/features/events/brands', fd);
  }

  deleteEventBrand(id: string): Promise<{ ok: boolean }> {
    return this.crud.delete<{ ok: boolean }>(`/features/events/brands/${encodeURIComponent(id)}`);
  }

  /* ── Tournaments ── */
  listTournaments(query: {
    mode?: string;
    minPlayers?: number;
    page?: number;
    pageSize?: number;
  }): Promise<AdminTournamentsListResponse> {
    return this.crud.get<AdminTournamentsListResponse>('/features/tournaments', query);
  }

  getTournamentRanking(tournamentId: string): Promise<AdminTournamentRankingResponse> {
    return this.crud.get<AdminTournamentRankingResponse>(
      `/features/tournaments/${encodeURIComponent(tournamentId)}/ranking`,
    );
  }

  submitTournamentAdjustment(
    tournamentId: string,
    payload: { bgaUserId: string; winsAdjustment: number; lossesAdjustment: number; adjustmentNote: string },
  ): Promise<{ ok: boolean; error?: string }> {
    return this.crud.post<{ ok: boolean; error?: string }>(
      `/features/tournaments/${encodeURIComponent(tournamentId)}/ranking/adjustments`,
      payload,
    );
  }

  getTournamentSettings(): Promise<AdminTournamentSettingsResponse> {
    return this.crud.get<AdminTournamentSettingsResponse>('/features/tournaments/settings');
  }

  saveTournamentSettings(payload: {
    apiUrl?: string;
    apiKey?: string;
    clearApiKey?: boolean;
  }): Promise<AdminTournamentSettingsResponse> {
    return this.crud.put<AdminTournamentSettingsResponse>('/features/tournaments/settings', payload);
  }

  /* ── Deck Vote ── */
  getDeckVote(): Promise<AdminDeckVoteResponse> {
    return this.crud.get<AdminDeckVoteResponse>('/features/deck-vote');
  }

  saveDeckVoteWindow(
    opensAt: string,
    closesAt: string,
  ): Promise<{ state: string; opensAt: string; closesAt: string }> {
    return this.crud.put<{ state: string; opensAt: string; closesAt: string }>('/features/deck-vote/window', {
      opensAt,
      closesAt,
    });
  }

  toggleDeckVoteDeck(id: string): Promise<{ id: string; active: boolean }> {
    return this.crud.post<{ id: string; active: boolean }>(`/features/deck-vote/decks/${encodeURIComponent(id)}/toggle`);
  }

  refreshDeckVoteDecks(): Promise<{ refreshed: number; total: number }> {
    return this.crud.post<{ refreshed: number; total: number }>('/features/deck-vote/refresh');
  }
}
