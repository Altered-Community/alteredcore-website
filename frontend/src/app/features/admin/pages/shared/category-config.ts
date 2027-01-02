import type { AdminCategoryItem } from '../../core/admin.models';

export type AdminCategoryKind = 'news' | 'project';

export interface AdminCategoryMeta {
  kind: AdminCategoryKind;
  section: 'categories' | 'project-categories';
  basePath: '/admin/categories' | '/admin/project-categories';
  icon: 'tag' | 'tags';
  idPrefix: 'cat' | 'proj-cat';
  countOf: (item: AdminCategoryItem) => number;
}

export const ADMIN_CATEGORY_META: Record<AdminCategoryKind, AdminCategoryMeta> = {
  news: {
    kind: 'news',
    section: 'categories',
    basePath: '/admin/categories',
    icon: 'tag',
    idPrefix: 'cat',
    countOf: (item) => item.newsCount ?? 0,
  },
  project: {
    kind: 'project',
    section: 'project-categories',
    basePath: '/admin/project-categories',
    icon: 'tags',
    idPrefix: 'proj-cat',
    countOf: (item) => item.projectCount ?? 0,
  },
};

export function resolveCategoryKind(raw: unknown): AdminCategoryKind {
  return raw === 'project' ? 'project' : 'news';
}
