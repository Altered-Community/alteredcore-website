import { Service, inject } from '@angular/core';
import { AdminCrudClient, createAdminItemResource } from './admin-crud.helper';
import type {
  AdminCategoryItem,
  AdminCategoryWritePayload,
  AdminCommunityBuilderItem,
  AdminCommunityBuildersListResponse,
  AdminCommunityBuilderWritePayload,
  AdminMoveDirection,
  AdminProjectItem,
  AdminProjectsListResponse,
  AdminProjectWritePayload,
} from './admin.models';

@Service()
export class AdminCommunityApi {
  private readonly crud = inject(AdminCrudClient);
  private readonly projects = createAdminItemResource<AdminProjectItem, AdminProjectWritePayload>(
    this.crud,
    '/projects',
  );
  private readonly projectCategories = createAdminItemResource<AdminCategoryItem, AdminCategoryWritePayload>(
    this.crud,
    '/project-categories',
  );
  private readonly builders = createAdminItemResource<AdminCommunityBuilderItem, AdminCommunityBuilderWritePayload>(
    this.crud,
    '/community-builders',
  );

  /* ── Projects ── */
  listProjects(query: {
    q?: string;
    source?: string;
    status?: string;
    cat?: string;
    page?: number;
    pageSize?: number;
  }): Promise<AdminProjectsListResponse> {
    return this.crud.get<AdminProjectsListResponse>('/projects', query);
  }

  getProject(id: number): Promise<{ item: AdminProjectItem }> {
    return this.projects.get(id);
  }

  createProject(payload: AdminProjectWritePayload): Promise<{ item: AdminProjectItem }> {
    return this.projects.create(payload);
  }

  updateProject(id: number, payload: AdminProjectWritePayload): Promise<{ item: AdminProjectItem }> {
    return this.projects.update(id, payload);
  }

  toggleProjectVisible(id: number): Promise<{ id: number; isVisible: boolean }> {
    return this.projects.toggle(id, 'toggle-visible');
  }

  toggleProjectApproved(id: number): Promise<{ id: number; isApproved: boolean; isVisible: boolean }> {
    return this.projects.toggle<{ id: number; isApproved: boolean; isVisible: boolean }>(id, 'toggle-approved');
  }

  moveProject(id: number, direction: AdminMoveDirection): Promise<{ ok: boolean }> {
    return this.projects.move(id, direction);
  }

  deleteProject(id: number): Promise<{ ok: boolean }> {
    return this.projects.delete(id);
  }

  /* ── Project Categories ── */
  listProjectCategories(): Promise<{ items: AdminCategoryItem[] }> {
    return this.projectCategories.list();
  }

  getProjectCategory(id: number): Promise<{ item: AdminCategoryItem }> {
    return this.projectCategories.get(id);
  }

  createProjectCategory(payload: AdminCategoryWritePayload): Promise<{ item: AdminCategoryItem }> {
    return this.projectCategories.create(payload);
  }

  updateProjectCategory(id: number, payload: AdminCategoryWritePayload): Promise<{ item: AdminCategoryItem }> {
    return this.projectCategories.update(id, payload);
  }

  moveProjectCategory(id: number, direction: AdminMoveDirection): Promise<{ ok: boolean }> {
    return this.projectCategories.move(id, direction);
  }

  deleteProjectCategory(id: number): Promise<{ ok: boolean }> {
    return this.projectCategories.delete(id);
  }

  /* ── Community Builders ── */
  listCommunityBuilders(query: {
    q?: string;
    page?: number;
    pageSize?: number;
  }): Promise<AdminCommunityBuildersListResponse> {
    return this.crud.get<AdminCommunityBuildersListResponse>('/community-builders', query);
  }

  getCommunityBuilder(id: number): Promise<{ item: AdminCommunityBuilderItem }> {
    return this.builders.get(id);
  }

  createCommunityBuilder(payload: AdminCommunityBuilderWritePayload): Promise<{ item: AdminCommunityBuilderItem }> {
    return this.builders.create(payload);
  }

  updateCommunityBuilder(
    id: number,
    payload: AdminCommunityBuilderWritePayload,
  ): Promise<{ item: AdminCommunityBuilderItem }> {
    return this.builders.update(id, payload);
  }

  toggleCommunityBuilderVisible(id: number): Promise<{ id: number; isVisible: boolean }> {
    return this.builders.toggle(id, 'toggle-visible');
  }

  moveCommunityBuilder(id: number, direction: AdminMoveDirection): Promise<{ ok: boolean }> {
    return this.builders.move(id, direction);
  }

  deleteCommunityBuilder(id: number): Promise<{ ok: boolean }> {
    return this.builders.delete(id);
  }
}
