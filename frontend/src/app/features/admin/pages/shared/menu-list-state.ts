import { computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { extractApiError } from '../../../../core/http/api-error';
import { AcOverlayService } from '../../../../ui/overlay';
import { openConfirm } from '../../../shared/confirm/confirm.overlay';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminMoveDirection } from '../../core/admin.models';

export interface MenuListStateConfig<T extends { id: number; isVisible: boolean }> {
  section: string;
  listItems: () => Promise<{ items?: T[] }>;
  toggleItem: (id: number) => Promise<{ isVisible: boolean }>;
  moveItem: (id: number, direction: AdminMoveDirection) => Promise<unknown>;
  deleteItem: (id: number) => Promise<unknown>;
  errors: {
    load: string;
    toggle: string;
    move: string;
    delete: string;
  };
  deletedMessage: string;
  deleteConfirm: {
    title: string;
    message: (item: T) => string;
    confirmLabel: string;
  };
  canToggle?: (item: T) => boolean;
  canDeleteItem?: (item: T) => boolean;
}

/**
 * Shared state and CRUD actions for ordered admin chrome menu lists (`nav`, `sidebar`, `user-menu`).
 * Must be called inside an Angular injection context.
 */
export function createMenuListState<T extends { id: number; isVisible: boolean }>(config: MenuListStateConfig<T>) {
  const session = inject(AdminSessionService);
  const overlay = inject(AcOverlayService);

  const loading = signal(true);
  const busyId = signal<number | null>(null);
  const isBusy = computed(() => busyId() !== null);
  const error = signal<string | null>(null);
  const items = signal<T[]>([]);

  const canCreate = computed(() => session.canCreate(config.section));
  const canEdit = computed(() => session.canEdit(config.section));
  const canPublish = computed(() => session.canPublish(config.section));
  const canDelete = computed(() => session.canDelete(config.section));

  async function load(): Promise<void> {
    loading.set(true);
    error.set(null);
    try {
      const res = await config.listItems();
      items.set(res.items ?? []);
    } catch (err: unknown) {
      error.set(extractApiError(err, config.errors.load));
    } finally {
      loading.set(false);
    }
  }

  async function toggleVisible(item: T): Promise<void> {
    if (!canPublish() || (config.canToggle && !config.canToggle(item)) || isBusy()) return;
    busyId.set(item.id);
    error.set(null);
    try {
      const res = await config.toggleItem(item.id);
      items.update((list) => list.map((row) => (row.id === item.id ? { ...row, isVisible: res.isVisible } : row)));
    } catch (err: unknown) {
      error.set(extractApiError(err, config.errors.toggle));
    } finally {
      busyId.set(null);
    }
  }

  async function move(item: T, direction: AdminMoveDirection): Promise<void> {
    if (!canEdit() || isBusy()) return;
    busyId.set(item.id);
    error.set(null);
    try {
      await config.moveItem(item.id, direction);
      const res = await config.listItems();
      items.set(res.items ?? []);
    } catch (err: unknown) {
      error.set(extractApiError(err, config.errors.move));
    } finally {
      busyId.set(null);
    }
  }

  async function confirmDelete(item: T): Promise<void> {
    if (!canDelete() || (config.canDeleteItem && !config.canDeleteItem(item)) || isBusy()) return;
    const ok = await firstValueFrom(
      openConfirm(overlay, {
        title: config.deleteConfirm.title,
        message: config.deleteConfirm.message(item),
        confirmLabel: config.deleteConfirm.confirmLabel,
        icon: 'trash-2',
        danger: true,
      }),
    );
    if (!ok) return;

    busyId.set(item.id);
    error.set(null);
    try {
      await config.deleteItem(item.id);
      items.update((list) => list.filter((row) => row.id !== item.id));
      session.notify(config.deletedMessage);
    } catch (err: unknown) {
      error.set(extractApiError(err, config.errors.delete));
    } finally {
      busyId.set(null);
    }
  }

  return {
    session,
    loading,
    busyId,
    isBusy,
    error,
    items,
    canCreate,
    canEdit,
    canPublish,
    canDelete,
    load,
    toggleVisible,
    move,
    confirmDelete,
  };
}
