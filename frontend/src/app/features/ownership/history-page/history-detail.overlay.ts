import { Component, inject } from '@angular/core';
import { cardImageUrl } from '../../shared/domain/card-art';
import { cardLocale } from '../../../core/i18n/locale.service';
import { AcButton } from '../../../ui/buttons';
import { AcFeatureLink } from '../../../ui/feature-link/feature-link';
import { AcOverlayRef } from '../../../ui/overlay';

export interface HistoryLine {
  reference: string;
  name?: string;
  quantity: number;
  imagePath?: string;
  isUnique?: boolean;
  isBooster?: boolean;
}

export interface HistoryDetailData {
  id: number;
  name: string;
  occurredAt?: string;
  received: HistoryLine[];
  given: HistoryLine[];
}

@Component({
  selector: 'app-history-detail-overlay',
  imports: [AcButton, AcFeatureLink],
  host: { class: 'ac-overlay-content' },
  templateUrl: './history-detail.overlay.html',
  styleUrl: './history-detail.overlay.scss',
})
export class HistoryDetailOverlay {
  private readonly ref = inject<AcOverlayRef<void, HistoryDetailData>>(AcOverlayRef);
  protected readonly data = this.ref.data;

  protected close(): void {
    this.ref.close();
  }

  protected thumb(line: HistoryLine): string {
    return line.imagePath || cardImageUrl(line.reference, cardLocale());
  }
}
