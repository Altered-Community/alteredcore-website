import { DestroyRef, computed, inject, signal, type WritableSignal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { extractApiError } from '../../../../core/http/api-error';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminMenuItemType } from '../../core/admin.models';
import { useUnsavedChangesGuard } from '../../core/unsaved-changes';

export interface MenuEditStateConfig {
  section: string;
  backLink: string;
  snapshot: () => string;
}

/** Resolves the normalized menu item type from legacy boolean flags and `itemType`. */
export function resolveMenuItemType(item: {
  isSeparator?: boolean;
  isSectionHeader?: boolean;
  itemType?: AdminMenuItemType;
}): AdminMenuItemType {
  if (item.isSeparator) return 'separator';
  if (item.isSectionHeader) return 'section_header';
  return item.itemType || 'link';
}

/**
 * Shared edit-form lifecycle, RBAC, dirty-guard, route param parsing, and `loadSeq`
 * helper for admin chrome menu item editors (`nav`, `sidebar`, `user-menu`).
 * Must be called inside an Angular injection context.
 */
export function createMenuEditState(config: MenuEditStateConfig) {
  const session = inject(AdminSessionService);
  const route = inject(ActivatedRoute);
  const router = inject(Router);
  const destroyRef = inject(DestroyRef);

  const editingId = signal<number | null>(null);
  const loading = signal(false);
  const saving = signal(false);
  const error = signal<string | null>(null);
  const initialSnapshot = signal<string | null>(null);
  let loadSeq = 0;

  const isNew = computed(() => editingId() === null);
  const canSave = computed(() => (isNew() ? session.canCreate(config.section) : session.canEdit(config.section)));
  const canPublish = computed(() => session.canPublish(config.section));
  const isDirty = computed(
    () =>
      !loading() && canSave() && initialSnapshot() !== null && config.snapshot() !== initialSnapshot(),
  );

  const unsaved = useUnsavedChangesGuard(() => isDirty());

  function markClean(): void {
    initialSnapshot.set(config.snapshot());
  }

  function nextLoadSeq(): number {
    return ++loadSeq;
  }

  function isCurrentSeq(seq: number): boolean {
    return seq === loadSeq;
  }

  function observeRouteId(handler: (editId: number | null, seq: number) => void): void {
    route.paramMap.pipe(takeUntilDestroyed(destroyRef)).subscribe((pm) => {
      const rawId = pm.get('id');
      const parsed = rawId ? Number(rawId) : NaN;
      const editId = Number.isInteger(parsed) && parsed > 0 ? parsed : null;
      const seq = nextLoadSeq();
      editingId.set(editId);
      saving.set(false);
      error.set(null);
      handler(editId, seq);
    });
  }

  async function applyDefaultSortOrder<T extends { sortOrder: number }>(
    seq: number,
    listItems: () => Promise<{ items?: T[] }>,
    increment: number,
    setOrder: (order: number) => void,
  ): Promise<void> {
    const before = config.snapshot();
    try {
      const res = await listItems();
      if (!isCurrentSeq(seq)) return;
      const maxOrder = (res.items ?? []).reduce((max, row) => Math.max(max, row.sortOrder), 0);
      if (config.snapshot() === before) {
        setOrder(maxOrder + increment);
        markClean();
      }
    } catch {
      // Non-blocking default order hint.
    }
  }

  async function runSave(
    operation: () => Promise<void>,
    successMessage: string,
    fallbackError: string,
  ): Promise<void> {
    saving.set(true);
    error.set(null);
    try {
      await operation();
      session.notify(successMessage);
      markClean();
      await unsaved.runWithoutPrompt(() => router.navigateByUrl(config.backLink));
    } catch (err: unknown) {
      error.set(extractApiError(err, fallbackError));
    } finally {
      saving.set(false);
    }
  }

  function onTextInput(target: WritableSignal<string>, event: Event): void {
    target.set((event.target as HTMLInputElement).value);
  }

  function onOrderInput(target: WritableSignal<number>, event: Event): void {
    const val = Number((event.target as HTMLInputElement).value);
    target.set(Number.isFinite(val) ? Math.trunc(val) : 0);
  }

  function onCheckbox(target: WritableSignal<boolean>, event: Event): void {
    target.set((event.target as HTMLInputElement).checked);
  }

  return {
    editingId,
    isNew,
    loading,
    saving,
    error,
    canSave,
    canPublish,
    canDeactivate: () => unsaved.canDeactivate(),
    markClean,
    isCurrentSeq,
    observeRouteId,
    applyDefaultSortOrder,
    runSave,
    onTextInput,
    onOrderInput,
    onCheckbox,
  };
}
