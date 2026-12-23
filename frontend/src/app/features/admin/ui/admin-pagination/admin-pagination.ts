import { Component, computed, input, output } from '@angular/core';
import { AcButton, AcIconButton } from '../../../../ui/buttons';

@Component({
  selector: 'app-admin-pagination',
  imports: [AcButton, AcIconButton],
  templateUrl: './admin-pagination.html',
  styleUrl: './admin-pagination.scss',
})
export class AdminPagination {
  readonly page = input.required<number>();
  readonly totalPages = input.required<number>();
  readonly total = input<number | null>(null);
  readonly ariaLabel = input($localize`:@@admin.pagination.nav:Pagination`);
  readonly pageChange = output<number>();

  protected readonly prevLabel = $localize`:@@admin.pagination.prev:Page précédente`;
  protected readonly nextLabel = $localize`:@@admin.pagination.next:Page suivante`;

  protected readonly pages = computed<(number | 'ellipsis')[]>(() => {
    const cur = this.page();
    const total = this.totalPages();
    if (total <= 7) {
      return Array.from({ length: total }, (_, i) => i + 1);
    }
    const out: (number | 'ellipsis')[] = [1];
    const start = Math.max(2, cur - 1);
    const end = Math.min(total - 1, cur + 1);
    if (start > 2) out.push('ellipsis');
    for (let p = start; p <= end; p++) out.push(p);
    if (end < total - 1) out.push('ellipsis');
    out.push(total);
    return out;
  });

  protected go(target: number): void {
    const max = this.totalPages();
    if (target < 1 || target > max || target === this.page()) return;
    this.pageChange.emit(target);
  }
}
