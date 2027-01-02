import { Service, inject } from '@angular/core';
import { AdminCrudClient } from './admin-crud.helper';
import type {
  AdminDashboardResponse,
  AdminFeaturesListResponse,
  AdminGroupDetail,
  AdminGroupListItem,
  AdminGroupSchemaResponse,
  AdminGroupWritePayload,
  AdminSession,
  AdminUserDetailResponse,
  AdminUsersListResponse,
  AdminUserWritePayload,
} from './admin.models';

@Service()
export class AdminAccessApi {
  private readonly crud = inject(AdminCrudClient);

  /* ── Session & Preview ── */
  getSession(): Promise<AdminSession> {
    return this.crud.get<AdminSession>('/session');
  }

  setPreviewGroup(groupId: number | null): Promise<AdminSession> {
    return this.crud.post<AdminSession>('/session/preview', { groupId });
  }

  /* ── Dashboard ── */
  getDashboard(): Promise<AdminDashboardResponse> {
    return this.crud.get<AdminDashboardResponse>('/dashboard');
  }

  /* ── Users ── */
  listUsers(query: { q?: string; group?: string; page?: number; pageSize?: number }): Promise<AdminUsersListResponse> {
    return this.crud.get<AdminUsersListResponse>('/users', query);
  }

  getUser(id: number): Promise<AdminUserDetailResponse> {
    return this.crud.get<AdminUserDetailResponse>(`/users/${id}`);
  }

  createUser(payload: AdminUserWritePayload): Promise<{ id: number }> {
    return this.crud.post<{ id: number }>('/users', payload);
  }

  updateUser(id: number, payload: AdminUserWritePayload): Promise<{ ok: boolean }> {
    return this.crud.put<{ ok: boolean }>(`/users/${id}`, payload);
  }

  setUserGroup(id: number, groupId: number | null): Promise<{ id: number; groupId: number | null }> {
    return this.crud.patch<{ id: number; groupId: number | null }>(`/users/${id}/group`, { groupId });
  }

  deleteUser(id: number): Promise<{ ok: boolean }> {
    return this.crud.delete<{ ok: boolean }>(`/users/${id}`);
  }

  forceLogoutAllUsers(): Promise<{ ok: boolean }> {
    return this.crud.post<{ ok: boolean }>('/users/force-logout-all');
  }

  /* ── Groups ── */
  listGroups(): Promise<{ items: AdminGroupListItem[]; isTrueSuperAdmin: boolean }> {
    return this.crud.get<{ items: AdminGroupListItem[]; isTrueSuperAdmin: boolean }>('/groups');
  }

  getGroupSchema(): Promise<AdminGroupSchemaResponse> {
    return this.crud.get<AdminGroupSchemaResponse>('/groups/schema');
  }

  getGroup(id: number): Promise<{ item: AdminGroupDetail; isOwnGroup: boolean }> {
    return this.crud.get<{ item: AdminGroupDetail; isOwnGroup: boolean }>(`/groups/${id}`);
  }

  createGroup(payload: AdminGroupWritePayload): Promise<{ item: AdminGroupDetail }> {
    return this.crud.post<{ item: AdminGroupDetail }>('/groups', payload);
  }

  updateGroup(id: number, payload: AdminGroupWritePayload): Promise<{ item: AdminGroupDetail }> {
    return this.crud.put<{ item: AdminGroupDetail }>(`/groups/${id}`, payload);
  }

  deleteGroup(id: number): Promise<{ ok: boolean }> {
    return this.crud.delete<{ ok: boolean }>(`/groups/${id}`);
  }

  /* ── Features ── */
  listFeatures(query: { q?: string; status?: string }): Promise<AdminFeaturesListResponse> {
    return this.crud.get<AdminFeaturesListResponse>('/features', query);
  }

  setFeatureActive(featureId: string, active: boolean): Promise<{ id: string; active: boolean }> {
    return this.crud.put<{ id: string; active: boolean }>(`/features/${encodeURIComponent(featureId)}`, { active });
  }
}
