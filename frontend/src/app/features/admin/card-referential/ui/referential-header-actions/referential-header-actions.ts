import { Component, computed, inject, input } from '@angular/core';
import { AdminNavService, type HistoryNavFilters } from '../../core/admin-nav.service';
import { ReferentialStore } from '../../core/referential.store';
import { ReleaseStatusService } from '../../core/release-status.service';
import { AcIcon } from '@ac/ui/icon';

@Component({
  selector: 'ac-referential-header-actions',
  imports: [AcIcon],
  templateUrl: './referential-header-actions.html',
  styleUrl: './referential-header-actions.scss',
  host: { style: 'display: contents' },
})
export class ReferentialHeaderActions {
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  protected readonly releaseStatus = inject(ReleaseStatusService);

  /** Parameters for the History link, or `null` to omit History (e.g. on History / Search index pages). */
  readonly historyParams = input<Partial<HistoryNavFilters> | null>(null);
  readonly historyBadgeCount = input<number>(0);
  readonly historyTitle = input<string>('');
  readonly showReleases = input<boolean>(true);

  protected readonly showHistoryLink = computed(
    () => this.historyParams() !== null && !!this.store.context()?.sections?.history?.access,
  );
  protected readonly showReleasesLink = computed(
    () => this.showReleases() && !!this.store.context()?.sections?.releases?.access,
  );

  protected readonly historyHref = computed(() => {
    const params = this.historyParams();
    if (!params) return '';
    return this.nav.sectionUrl('cardref-history', {
      domain: params.domain,
      level: params.level,
      family: params.familyId,
      print: params.printRef,
      entityType: params.entityType,
      entityKey: params.entityKey,
      status: params.status,
      release: params.releaseVersion,
    });
  });

  protected onHistoryClick(event: MouseEvent): void {
    const params = this.historyParams();
    if (!params) return;
    this.nav.openHistoryFromLink(event, params);
  }

  protected onReleasesClick(event: MouseEvent): void {
    this.nav.openReleasesFromLink(event);
  }
}
