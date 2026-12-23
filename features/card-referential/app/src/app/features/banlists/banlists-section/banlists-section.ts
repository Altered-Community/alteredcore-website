import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { AdminNavService } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import {
  banEntryKind,
  banlistGroupLabel,
  buildBanlists,
  parseBanEntries,
} from '../../../core/formats-helpers';
import {
  localizedValue,
  type BanlistEntryInfo,
  type BanlistView,
  type FormatsPublication,
} from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ReleaseStatusService } from '../../../core/release-status.service';
import { errorMessage } from '../../../core/utils';
import { EntityHistory } from '../../../ui/entity-history/entity-history';
import { AcIcon } from '../../../ui/icon/icon';
import { PublicationBadge } from '../../../ui/publication-badge/publication-badge';
import { ReferentialHeaderActions } from '../../../ui/referential-header-actions/referential-header-actions';
import { ToastService } from '../../../ui/toast/toast.service';

@Component({
  selector: 'ac-banlists-section',
  imports: [AcIcon, EntityHistory, PublicationBadge, ReferentialHeaderActions],
  templateUrl: './banlists-section.html',
  styleUrl: './banlists-section.scss',
})
export class BanlistsSection {
  private readonly api = inject(CardApiService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  private readonly releaseStatus = inject(ReleaseStatusService);
  private readonly toast = inject(ToastService);

  protected readonly canEdit = computed(() => !!this.store.context()?.sections.banlists?.canEdit);
  protected readonly loading = signal(false);
  protected readonly savingKind = signal<'Banned' | 'Suspended' | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly lists = signal<BanlistView[]>([]);
  protected readonly publication = signal<FormatsPublication | null>(null);
  protected readonly publicationError = signal<string | null>(null);
  protected readonly entriesInfo = signal<Record<string, BanlistEntryInfo>>({});
  protected readonly entriesLoading = signal(false);
  protected readonly entriesError = signal<string | null>(null);

  protected readonly addText = signal<Record<'Banned' | 'Suspended', string>>({ Banned: '', Suspended: '' });
  protected readonly reasonText = signal<Record<'Banned' | 'Suspended', string>>({ Banned: '', Suspended: '' });
  protected readonly removeTicked = signal<Record<'Banned' | 'Suspended', string[]>>({ Banned: [], Suspended: [] });
  protected readonly historyRefresh = signal(0);

  protected readonly activeList = computed<BanlistView | null>(() => {
    const all = this.lists();
    if (all.length === 0) return null;
    const key = this.nav.state().banlists.listKey;
    return all.find((l) => l.key === key) ?? all[0];
  });

  protected readonly topLevelLists = computed(() => this.lists().filter((l) => l.season === null));
  protected readonly seasonLists = computed(() => {
    const active = this.activeList();
    if (!active) return [];
    return this.lists().filter((l) => l.tab === active.tab);
  });

  protected readonly headerHistoryParams = computed(() => {
    const active = this.activeList();
    return active
      ? { domain: 'formats_banlists', entityType: 'banlist', entityKey: active.key }
      : { domain: 'formats_banlists', entityType: 'banlist' };
  });

  protected readonly historyHeading = $localize`:@@banlists.historyTitle:Historique de cette liste`;

  private entrySeq = 0;
  private entriesAbort: AbortController | null = null;
  private loadSeq = 0;
  private lastActiveKey: string | null = null;
  private lastEntriesKey: string | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.entriesAbort?.abort();
    });
    void this.releaseStatus.refresh();
    void this.loadFormats();
    effect(() => {
      const active = this.activeList();
      if (!active) {
        this.lastActiveKey = null;
        this.lastEntriesKey = null;
        this.entrySeq++;
        this.entriesAbort?.abort();
        this.entriesLoading.set(false);
        this.entriesInfo.set({});
        this.entriesError.set(null);
        return;
      }
      if (active.key !== this.lastActiveKey) {
        this.lastActiveKey = active.key;
        this.addText.set({ Banned: '', Suspended: '' });
        this.reasonText.set({ Banned: '', Suspended: '' });
        this.removeTicked.set({ Banned: [], Suspended: [] });
      }
      const entriesKey = `${active.key}\0${active.banned.join(',')}\0${active.suspended.join(',')}`;
      if (entriesKey !== this.lastEntriesKey) {
        this.lastEntriesKey = entriesKey;
        void this.loadEntries(active);
      }
    });
  }

  protected scopeDescription(list: BanlistView): string {
    if (list.members.length > 0 || list.formatLabel === null) {
      if (list.members.length === 0) {
        return $localize`:@@banlists.scopeGroupEmpty:Groupe sans format associé.`;
      }
      const members = list.members.join(', ');
      return $localize`:@@banlists.scopeGroup:S'applique aux formats : ${members}:members:.`;
    }
    if (list.season === null && list.group) {
      const grp = banlistGroupLabel(this.lists(), list.group);
      return $localize`:@@banlists.scopeFormatGroup:Liste propre au format ${list.label}:label: (en plus du groupe ${grp}:group:).`;
    }
    if (list.season === null) {
      return $localize`:@@banlists.scopeFormat:Liste propre au format ${list.label}:label:.`;
    }
    return $localize`:@@banlists.scopeSeason:Liste de la saison ${list.label}:season: (${list.formatLabel}:format:).`;
  }

  protected removeEntryAriaLabel(kind: 'Banned' | 'Suspended', entry: string): string {
    const label = this.kindLabel(kind);
    return $localize`:@@banlists.removeAria:Retirer ${entry}:entry: de la liste ${label}:kind:`;
  }

  protected kindLabel(kind: 'Banned' | 'Suspended'): string {
    return kind === 'Banned'
      ? $localize`:@@banlists.banned:Bannie`
      : $localize`:@@banlists.suspended:Suspendue`;
  }

  protected entryKindLabel(entry: string): string {
    switch (banEntryKind(entry)) {
      case 'unique':
        return $localize`:@@banlists.kindUnique:Unique`;
      case 'print':
        return $localize`:@@banlists.kindPrint:Édition`;
      case 'familyRarity':
        return $localize`:@@banlists.kindFamilyRarity:Famille + rareté`;
      default:
        return $localize`:@@banlists.kindFamily:Famille`;
    }
  }

  protected entriesOf(list: BanlistView, kind: 'Banned' | 'Suspended'): string[] {
    return kind === 'Banned' ? list.banned : list.suspended;
  }

  protected cardName(entry: string): string {
    return localizedValue(this.entriesInfo()[entry]?.name, this.store.uiLang());
  }

  protected isRemoved(kind: 'Banned' | 'Suspended', entry: string): boolean {
    return this.removeTicked()[kind].includes(entry);
  }

  protected toggleRemove(kind: 'Banned' | 'Suspended', entry: string): void {
    this.removeTicked.update((cur) => {
      const arr = cur[kind];
      return {
        ...cur,
        [kind]: arr.includes(entry) ? arr.filter((x) => x !== entry) : [...arr, entry],
      };
    });
  }

  protected setAdd(kind: 'Banned' | 'Suspended', value: string): void {
    this.addText.update((cur) => ({ ...cur, [kind]: value }));
  }

  protected setReason(kind: 'Banned' | 'Suspended', value: string): void {
    this.reasonText.update((cur) => ({ ...cur, [kind]: value }));
  }

  protected async saveKind(event: Event, kind: 'Banned' | 'Suspended'): Promise<void> {
    event.preventDefault();
    const active = this.activeList();
    if (!active || this.savingKind() || !this.canEdit()) return;
    const add = parseBanEntries(this.addText()[kind]);
    const remove = this.removeTicked()[kind];
    if (add.length === 0 && remove.length === 0) {
      this.toast.show($localize`:@@forge.noChanges:Aucune modification à enregistrer.`);
      return;
    }

    this.savingKind.set(kind);
    this.error.set(null);
    try {
      const before = new Set(this.entriesOf(active, kind));
      const res = await this.api.saveBanlist(active.route, {
        kind,
        season: active.season,
        add,
        remove,
        reason: this.reasonText()[kind].trim() || null,
      });
      const afterArr = kind === 'Banned' ? (res.banned ?? []) : (res.suspended ?? []);
      const after = new Set(afterArr);
      const added = [...after].filter((x) => !before.has(x)).length;
      const removed = [...before].filter((x) => !after.has(x)).length;
      const title = active.season ? `${active.formatLabel} ${active.label}` : active.label;
      const label = this.kindLabel(kind);
      this.toast.show(
        $localize`:@@banlists.saved:${title}:title: (${label}:kind:) : +${added}:added: / -${removed}:removed:.`,
      );
      if (this.activeList()?.key === active.key) {
        this.addText.update((cur) => ({ ...cur, [kind]: '' }));
        this.reasonText.update((cur) => ({ ...cur, [kind]: '' }));
        this.removeTicked.update((cur) => ({ ...cur, [kind]: [] }));
      }
      void this.releaseStatus.refresh();
      this.historyRefresh.update((v) => v + 1);
      await this.loadFormats();
    } catch (err) {
      this.error.set(errorMessage(err));
    } finally {
      this.savingKind.set(null);
    }
  }

  protected onHistoryReverted(): void {
    void this.releaseStatus.refresh();
    void this.loadFormats();
  }

  private async loadFormats(): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.error.set(null);
    this.publicationError.set(null);
    try {
      let pubErr: string | null = null;
      const [doc, pub] = await Promise.all([
        this.api.getFormats(),
        this.api.getFormatsPublication().catch((err: unknown) => {
          pubErr = errorMessage(err);
          return null;
        }),
      ]);
      if (seq !== this.loadSeq) return;
      this.lists.set(buildBanlists(doc));
      this.publication.set(pub);
      this.publicationError.set(pubErr);
    } catch (err) {
      if (seq === this.loadSeq) this.error.set(errorMessage(err));
    } finally {
      if (seq === this.loadSeq) this.loading.set(false);
    }
  }

  private async loadEntries(list: BanlistView): Promise<void> {
    this.entriesAbort?.abort();
    const controller = new AbortController();
    this.entriesAbort = controller;
    const seq = ++this.entrySeq;
    const allEntries = [...list.banned, ...list.suspended];
    if (allEntries.length === 0) {
      this.entriesLoading.set(false);
      this.entriesInfo.set({});
      this.entriesError.set(null);
      return;
    }
    this.entriesLoading.set(true);
    this.entriesError.set(null);
    try {
      const infos = await this.api.getBanlistEntries(allEntries, controller.signal);
      if (seq !== this.entrySeq || controller.signal.aborted) return;
      const map: Record<string, BanlistEntryInfo> = {};
      for (const info of infos ?? []) {
        map[info.entry] = info;
      }
      this.entriesInfo.set(map);
    } catch (err) {
      if (seq === this.entrySeq && !controller.signal.aborted) {
        this.entriesInfo.set({});
        this.entriesError.set(errorMessage(err));
      }
    } finally {
      if (seq === this.entrySeq) this.entriesLoading.set(false);
    }
  }
}
