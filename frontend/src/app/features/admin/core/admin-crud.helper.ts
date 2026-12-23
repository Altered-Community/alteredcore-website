import { HttpClient, HttpParams } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import type { AdminMoveDirection } from './admin.models';

export type AdminQueryParams = Record<string, string | number | boolean | null | undefined>;

@Service()
export class AdminCrudClient {
  private readonly http = inject(HttpClient);
  private readonly bootstrap = inject(SiteBootstrapService);

  url(path: string): string {
    return this.bootstrap.siteUrl(`/api/v1/admin${path}`);
  }

  params(raw: AdminQueryParams): HttpParams {
    let p = new HttpParams();
    for (const [k, v] of Object.entries(raw)) {
      if (v !== undefined && v !== null && v !== '') {
        p = p.set(k, String(v));
      }
    }
    return p;
  }

  get<T>(path: string, query?: AdminQueryParams): Promise<T> {
    const options = query ? { params: this.params(query) } : undefined;
    return firstValueFrom(this.http.get<T>(this.url(path), options));
  }

  post<T>(path: string, body: unknown = {}): Promise<T> {
    return firstValueFrom(this.http.post<T>(this.url(path), body));
  }

  put<T>(path: string, body: unknown): Promise<T> {
    return firstValueFrom(this.http.put<T>(this.url(path), body));
  }

  patch<T>(path: string, body: unknown): Promise<T> {
    return firstValueFrom(this.http.patch<T>(this.url(path), body));
  }

  delete<T>(path: string, body?: unknown): Promise<T> {
    const options = body !== undefined ? { body } : undefined;
    return firstValueFrom(this.http.delete<T>(this.url(path), options));
  }
}

export interface AdminItemResource<TItem, TWrite> {
  list(): Promise<{ items: TItem[] }>;
  get(id: number): Promise<{ item: TItem }>;
  create(payload: TWrite): Promise<{ item: TItem }>;
  update(id: number, payload: TWrite): Promise<{ item: TItem }>;
  move(id: number, direction: AdminMoveDirection): Promise<{ ok: boolean }>;
  toggle<T = { id: number; isVisible: boolean }>(id: number, action?: string): Promise<T>;
  delete(id: number): Promise<{ ok: boolean }>;
}

/** Shared CRUD helper for ordered admin resources under `/api/v1/admin/<basePath>`. */
export function createAdminItemResource<TItem, TWrite>(
  client: AdminCrudClient,
  basePath: string,
): AdminItemResource<TItem, TWrite> {
  return {
    list: () => client.get<{ items: TItem[] }>(basePath),
    get: (id) => client.get<{ item: TItem }>(`${basePath}/${id}`),
    create: (payload) => client.post<{ item: TItem }>(basePath, payload),
    update: (id, payload) => client.put<{ item: TItem }>(`${basePath}/${id}`, payload),
    move: (id, direction) => client.post<{ ok: boolean }>(`${basePath}/${id}/move`, { direction }),
    toggle: <T = { id: number; isVisible: boolean }>(id: number, action = 'toggle') =>
      client.post<T>(`${basePath}/${id}/${action}`, {}),
    delete: (id) => client.delete<{ ok: boolean }>(`${basePath}/${id}`),
  };
}
