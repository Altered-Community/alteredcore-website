import { Component, DestroyRef, effect, inject, input, output, signal } from '@angular/core';
import { AdminNavService } from '../../core/admin-nav.service';
import { CardApiService } from '../../core/card-api.service';
import type { HistoryActionGroupDto } from '../../core/models';
import { errorMessage } from '../../core/utils';
import { ChangeDetail } from '../../features/history/change-detail/change-detail';
import { ActionGroupCard } from '../action-group-card/action-group-card';
import { AcIcon } from '@ac/ui/icon';

const ENTITY_HISTORY_PAGE_SIZE = 30;

@Component({
  selector: 'ac-entity-history',
  imports: [AcIcon, ActionGroupCard, ChangeDetail],
  templateUrl: './entity-history.html',
  styleUrl: './entity-history.scss',
})
export class EntityHistory {
  private readonly api = inject(CardApiService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly nav = inject(AdminNavService);

  readonly heading = input('');
  readonly domain = input.required<string>();
  readonly entityType = input.required<string>();
  readonly entityKey = input.required<string>();
  readonly refreshToken = input<number>(0);
  /**
   * When `true` (default), reloads immediately after a revert.
   * Parents that refresh and bump `refreshToken` on `(reverted)` should set `[autoReloadOnRevert]="false"`
   * to avoid double-fetching.
   */
  readonly autoReloadOnRevert = input<boolean>(true);

  readonly reverted = output<void>();

  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly items = signal<HistoryActionGroupDto[]>([]);
  protected readonly total = signal(0);
  protected readonly expandedId = signal<string | null>(null);

  private reqSeq = 0;
  private abortCtrl: AbortController | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.reqSeq++;
      this.abortCtrl?.abort();
    });
    effect(() => {
      const domain = this.domain();
      const entityType = this.entityType();
      const entityKey = this.entityKey();
      void this.refreshToken();
      if (!entityKey) {
        this.reqSeq++;
        this.abortCtrl?.abort();
        this.abortCtrl = null;
        this.loading.set(false);
        this.error.set(null);
        this.expandedId.set(null);
        this.items.set([]);
        this.total.set(0);
        return;
      }
      void this.load(domain, entityType, entityKey);
    });
  }

  protected toggle(actionId: string): void {
    this.expandedId.update((cur) => (cur === actionId ? null : actionId));
  }

  protected onReverted(): void {
    this.expandedId.set(null);
    this.reverted.emit();
    if (this.autoReloadOnRevert() && this.entityKey()) {
      void this.load(this.domain(), this.entityType(), this.entityKey());
    }
  }

  private async load(domain: string, entityType: string, entityKey: string): Promise<void> {
    const seq = ++this.reqSeq;
    this.abortCtrl?.abort();
    const ctrl = new AbortController();
    this.abortCtrl = ctrl;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.getHistory(
        {
          domain,
          entityType,
          entityKey,
          page: 1,
          pageSize: ENTITY_HISTORY_PAGE_SIZE,
        },
        ctrl.signal,
      );
      if (seq !== this.reqSeq) return;
      this.items.set(res.items ?? []);
      this.total.set(res.total ?? res.items?.length ?? 0);
    } catch (err) {
      if (ctrl.signal.aborted || seq !== this.reqSeq) return;
      this.error.set(errorMessage(err));
    } finally {
      if (seq === this.reqSeq) {
        this.loading.set(false);
        if (this.abortCtrl === ctrl) this.abortCtrl = null;
      }
    }
  }
}
