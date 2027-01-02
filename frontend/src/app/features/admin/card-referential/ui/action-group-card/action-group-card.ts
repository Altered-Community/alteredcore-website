import { Component, computed, inject, input, output } from '@angular/core';
import { localizedTargetLabel, type HistoryActionGroupDto } from '../../core/models';
import { ReferentialStore } from '../../core/referential.store';
import { formatDate } from '../../core/utils';
import { AcIcon } from '@ac/ui/icon';

/**
 * Expandable card summarizing a `HistoryActionGroupDto`.
 * Expanded content is projected via `<ng-content />` to keep `ui/` free of circular imports from `features/history`.
 */
@Component({
  selector: 'ac-action-group-card',
  imports: [AcIcon],
  templateUrl: './action-group-card.html',
  styleUrl: './action-group-card.scss',
})
export class ActionGroupCard {
  protected readonly store = inject(ReferentialStore);

  readonly item = input.required<HistoryActionGroupDto>();
  readonly expanded = input(false);
  readonly showDetailButton = input(false);
  readonly idPrefix = input('cr-ag');
  readonly domainLabel = input('');
  readonly levelLabel = input('');
  readonly categoryLabel = input('');

  readonly toggleCard = output<string>();
  readonly openDetail = output<HistoryActionGroupDto>();

  protected readonly panelId = computed(() => `${this.idPrefix()}-expand-${this.item().actionId}`);
  protected readonly formattedDate = computed(() => formatDate(this.item().createdAt, this.store.uiLang()));
  protected readonly displayTargetLabel = computed(() =>
    localizedTargetLabel(this.item(), this.store.uiLang()),
  );
  protected readonly detailAriaLabel = computed(() => {
    const it = this.item();
    const target = this.displayTargetLabel();
    return $localize`:@@cardref.history.openDetailFor:Détails pour #${it.primaryChangeId}:id: — ${target}:target:`;
  });
}
