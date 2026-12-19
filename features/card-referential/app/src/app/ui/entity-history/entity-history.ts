import { DatePipe } from '@angular/common';
import { Component, effect, inject, input, output, signal } from '@angular/core';
import { AdminNavService } from '../../core/admin-nav.service';
import { CardApiService } from '../../core/card-api.service';
import type { HistoryActionGroupDto } from '../../core/models';
import { ChangeDetail } from '../../features/history/change-detail/change-detail';
import { AcIcon } from '../icon/icon';

@Component({
  selector: 'ac-entity-history',
  imports: [AcIcon, ChangeDetail, DatePipe],
  templateUrl: './entity-history.html',
})
export class EntityHistory {
  private readonly api = inject(CardApiService);
  protected readonly nav = inject(AdminNavService);

  readonly heading = input('');
  readonly domain = input.required<string>();
  readonly entityType = input.required<string>();
  readonly entityKey = input.required<string>();
  readonly refreshToken = input<number>(0);

  readonly reverted = output<void>();

  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly items = signal<HistoryActionGroupDto[]>([]);
  protected readonly expandedId = signal<string | null>(null);

  private reqSeq = 0;

  constructor() {
    effect(() => {
      const domain = this.domain();
      const entityType = this.entityType();
      const entityKey = this.entityKey();
      void this.refreshToken();
      if (!entityKey) {
        this.items.set([]);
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
    void this.load(this.domain(), this.entityType(), this.entityKey());
  }

  private async load(domain: string, entityType: string, entityKey: string): Promise<void> {
    const seq = ++this.reqSeq;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.getHistory({
        domain,
        entityType,
        entityKey,
        page: 1,
        pageSize: 30,
      });
      if (seq !== this.reqSeq) return;
      this.items.set(res.items ?? []);
    } catch (err) {
      if (seq === this.reqSeq) {
        this.error.set(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (seq === this.reqSeq) this.loading.set(false);
    }
  }
}
