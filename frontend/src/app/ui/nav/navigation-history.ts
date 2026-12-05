import { DestroyRef, Service, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';

interface PendingNav {
  kind: 'push' | 'replace' | 'skip' | 'pop';
  restoredId: number | null;
}

/**
 * Tracks visited history entries since boot so that « Retour » can go back within the app,
 * or fall back to a parent route on a deep link. Injected at startup (`SiteShell`).
 */
@Service()
export class AcNavigationHistory {
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly entries: number[] = [];
  private index = -1;
  private pending: PendingNav | null = null;

  constructor() {
    this.router.events.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((e) => {
      if (e instanceof NavigationStart) {
        if (e.navigationTrigger === 'popstate') {
          this.pending = { kind: 'pop', restoredId: e.restoredState?.navigationId ?? null };
        } else {
          const extras = this.router.currentNavigation()?.extras;
          // replaceUrl updates the current entry (query change, overlay handoff): not a new step.
          const kind = extras?.skipLocationChange ? 'skip' : extras?.replaceUrl ? 'replace' : 'push';
          this.pending = { kind, restoredId: null };
        }
      } else if (e instanceof NavigationEnd) {
        const p = this.pending;
        this.pending = null;
        if (this.index === -1) {
          this.entries.push(e.id);
          this.index = 0;
        } else if (!p || p.kind === 'skip') {
          return;
        } else if (p.kind === 'replace') {
          this.entries[this.index] = e.id;
        } else if (p.kind === 'push') {
          this.entries.length = this.index + 1;
          this.entries.push(e.id);
          this.index++;
        } else if (p.restoredId !== null) {
          const found = this.entries.indexOf(p.restoredId);
          if (found !== -1) {
            this.index = found;
          } else {
            this.index = p.restoredId < this.entries[0] ? 0 : Math.max(0, this.index - 1);
          }
        } else {
          this.index = Math.max(0, this.index - 1);
        }
      }
    });
  }

  get canGoBack(): boolean {
    return this.index > 0;
  }
}
