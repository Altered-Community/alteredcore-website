import { DestroyRef, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AcOverlayService } from '../../../ui/overlay';
import { openConfirm } from '../../shared/confirm/confirm.overlay';

export interface UnsavedChangesOptions {
  title?: string;
  message?: string;
  confirmLabel?: string;
}

export interface UnsavedChangesHandle {
  /** Prompts the user when `isDirty()` is true; resolves `true` when navigation may proceed. */
  canDeactivate(): Promise<boolean>;
  /** Runs a post-save programmatic navigation without triggering the unsaved-changes prompt. */
  runWithoutPrompt<T>(fn: () => T | Promise<T>): Promise<T>;
}

/** Registers a `beforeunload` warning listener whenever `isDirty()` returns `true`, cleaned up on destroy. */
export function registerBeforeUnloadGuard(isDirty: () => boolean, destroyRef: DestroyRef = inject(DestroyRef)): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = (event: BeforeUnloadEvent): void => {
    if (!isDirty()) return;
    event.preventDefault();
    event.returnValue = '';
  };
  window.addEventListener('beforeunload', handler);
  const cleanup = () => window.removeEventListener('beforeunload', handler);
  destroyRef.onDestroy(cleanup);
  return cleanup;
}

/**
 * Shared helper for admin edit/settings pages implementing `CanComponentDeactivate`:
 * wires both an in-app confirmation modal on Angular route changes and a browser `beforeunload` warning.
 */
export function useUnsavedChangesGuard(
  isDirty: () => boolean,
  options?: UnsavedChangesOptions,
): UnsavedChangesHandle {
  const overlay = inject(AcOverlayService);
  const destroyRef = inject(DestroyRef);
  let bypassDepth = 0;

  registerBeforeUnloadGuard(() => bypassDepth === 0 && isDirty(), destroyRef);

  return {
    async canDeactivate(): Promise<boolean> {
      if (bypassDepth > 0 || !isDirty()) return true;
      return firstValueFrom(
        openConfirm(overlay, {
          title: options?.title ?? $localize`:@@admin.unsaved.title:Modifications non enregistrées`,
          message:
            options?.message ??
            $localize`:@@admin.unsaved.message:Vous avez des modifications non enregistrées. Quitter cette page et les perdre ?`,
          confirmLabel: options?.confirmLabel ?? $localize`:@@admin.unsaved.confirm:Quitter sans enregistrer`,
          icon: 'triangle-alert',
          danger: true,
        }),
      );
    },
    async runWithoutPrompt<T>(fn: () => T | Promise<T>): Promise<T> {
      bypassDepth++;
      try {
        return await fn();
      } finally {
        bypassDepth--;
      }
    },
  };
}
