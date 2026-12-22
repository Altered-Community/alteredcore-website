import { Component, input, output } from '@angular/core';
import { AcIcon } from '../icon/icon';

@Component({
  selector: 'ac-pagination',
  imports: [AcIcon],
  templateUrl: './pagination.html',
})
export class Pagination {
  readonly page = input.required<number>();
  readonly totalPages = input.required<number>();
  readonly ariaLabel = input($localize`:@@history.paginationAria:Pagination`);

  readonly pageChange = output<number>();

  protected go(target: number): void {
    const clamped = Math.max(1, Math.min(this.totalPages(), target));
    if (clamped !== this.page()) {
      this.pageChange.emit(clamped);
    }
  }
}
