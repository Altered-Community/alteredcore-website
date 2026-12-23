import { Component, ElementRef, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { CardApiService } from '../../../core/card-api.service';
import type { ArtistEntry } from '../../../core/models';
import { EntityDeletionService } from '../../../core/entity-deletion.service';
import { ReferentialStore } from '../../../core/referential.store';
import { ReleaseStatusService } from '../../../core/release-status.service';
import { errorMessage, inputValue } from '../../../core/utils';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { EntityHistory } from '../../../ui/entity-history/entity-history';
import { AcIcon } from '@ac/ui/icon';
import { ToastService } from '../../../ui/toast/toast.service';

function sameIdSet(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort((x, y) => x - y);
  const sortedB = [...b].sort((x, y) => x - y);
  return sortedA.every((v, i) => v === sortedB[i]);
}

@Component({
  selector: 'ac-catalog-artists-tab',
  imports: [AcIcon, EntityHistory],
  templateUrl: './catalog-artists-tab.html',
  styleUrl: './catalog-artists-tab.scss',
})
export class CatalogArtistsTab {
  private readonly api = inject(CardApiService);
  protected readonly store = inject(ReferentialStore);
  private readonly releaseStatus = inject(ReleaseStatusService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);
  private readonly deletion = inject(EntityDeletionService);
  protected readonly inputValue = inputValue;

  readonly canEdit = input<boolean>(false);
  readonly canDelete = input<boolean>(false);
  readonly initialId = input<string>('');
  readonly query = input<string>('');
  readonly queryChange = output<string>();
  readonly selectedIdChange = output<string>();

  private readonly panelHeading = viewChild<ElementRef<HTMLElement>>('panelHeading');

  protected readonly editingArtist = signal<ArtistEntry | null>(null);
  protected readonly creatingArtist = signal(false);
  protected readonly artistNick = signal('');
  protected readonly artistMembers = signal<number[]>([]);
  protected readonly artistReason = signal('');
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly reloadWarning = signal<string | null>(null);
  protected readonly historyRefresh = signal(0);

  private baselineNick = '';
  private baselineMembers: number[] = [];
  private appliedInitialId = '';
  private shouldFocusPanel = false;

  protected readonly hasHistoryAccess = computed(() => !!this.store.context()?.sections?.history?.access);

  protected readonly filteredArtists = computed(() => {
    const q = this.query().trim().toLowerCase();
    const list = this.store.sortedArtists();
    if (!q) return list;
    return list.filter((a) => a.nickName.toLowerCase().includes(q) || String(a.id) === q);
  });

  readonly dirty = computed(() => {
    if (this.creatingArtist()) {
      return !!(this.artistNick().trim() || this.artistMembers().length > 0 || this.artistReason().trim());
    }
    if (!this.editingArtist()) return false;
    return (
      this.artistNick().trim() !== this.baselineNick.trim() ||
      !sameIdSet(this.artistMembers(), this.baselineMembers) ||
      this.artistReason().trim() !== ''
    );
  });

  constructor() {
    effect(() => {
      const targetId = this.initialId().trim();
      if (!targetId || !/^[1-9]\d*$/.test(targetId) || targetId === this.appliedInitialId) return;
      const numericId = Number(targetId);
      const found = this.store.sortedArtists().find((a) => a.id === numericId);
      if (found) {
        this.appliedInitialId = targetId;
        this.applyEditArtist(found, false);
      }
    });
  }

  async canLeave(): Promise<boolean> {
    if (this.saving()) return false;
    if (!this.dirty()) return true;
    return this.confirm.ask({
      title: $localize`:@@cardref.common.unsavedTitle:Modifications non enregistrées`,
      message: $localize`:@@cardref.common.unsavedMsg:Des modifications non enregistrées seront perdues. Continuer quand même ?`,
      confirmLabel: $localize`:@@cardref.common.discard:Ignorer les modifications`,
      danger: true,
    });
  }

  protected async openNewArtist(): Promise<void> {
    if (this.saving() || !this.canEdit()) return;
    if (!(await this.canLeave())) return;
    this.editingArtist.set(null);
    this.creatingArtist.set(true);
    this.artistNick.set('');
    this.artistMembers.set([]);
    this.artistReason.set('');
    this.formError.set(null);
    this.reloadWarning.set(null);
    this.baselineNick = '';
    this.baselineMembers = [];
    this.appliedInitialId = '';
    this.selectedIdChange.emit('');
    this.focusPanelSoon();
  }

  protected async openEditArtist(a: ArtistEntry): Promise<void> {
    if (this.saving()) return;
    if (this.editingArtist()?.id === a.id && !this.creatingArtist()) return;
    if (!(await this.canLeave())) return;
    this.applyEditArtist(a, true);
  }

  protected async cancelEdit(): Promise<void> {
    if (this.saving()) return;
    if (!(await this.canLeave())) return;
    this.closePanel();
  }

  protected toggleArtistMember(id: number): void {
    this.artistMembers.update((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }

  protected async saveArtist(): Promise<void> {
    if (this.saving() || !this.canEdit()) return;
    this.formError.set(null);
    this.reloadWarning.set(null);

    const isCreating = this.creatingArtist();
    const cur = this.editingArtist();
    if (!isCreating && !cur) return;

    const nickName = this.artistNick().trim();
    if (!nickName) {
      this.formError.set($localize`:@@cardref.catalog.errArtistNickRequired:Le pseudonyme de l’artiste est obligatoire.`);
      return;
    }
    const lowerNick = nickName.toLowerCase();
    const duplicate = this.store.artists().find(
      (a) => a.id !== (cur?.id ?? -1) && a.nickName.toLowerCase() === lowerNick,
    );
    if (duplicate) {
      this.formError.set($localize`:@@cardref.catalog.errArtistNickDuplicate:Un artiste nommé « ${duplicate.nickName}:name: » existe déjà (#${duplicate.id}:id:).`);
      return;
    }

    this.saving.set(true);
    let metaSaved = false;
    try {
      if (isCreating) {
        await this.api.createArtist({
          nickName,
          memberIds: this.artistMembers(),
          reason: this.artistReason().trim() || null,
        });
        metaSaved = true;
        this.toast.show($localize`:@@cardref.catalog.artistCreated:Artiste créé.`);
      } else if (cur) {
        await this.api.patchArtist(cur.id, {
          nickName,
          memberIds: this.artistMembers(),
          reason: this.artistReason().trim() || null,
        });
        metaSaved = true;
        this.toast.show($localize`:@@cardref.catalog.artistSaved:Artiste mis à jour.`);
      }
    } catch (err) {
      this.formError.set(errorMessage(err));
    } finally {
      this.saving.set(false);
    }

    if (!metaSaved) return;

    this.historyRefresh.update((v) => v + 1);
    this.closePanel();
    void this.releaseStatus.refresh();

    try {
      await this.store.reloadArtists();
    } catch (err) {
      this.reloadWarning.set(
        $localize`:@@cardref.catalog.reloadAfterSaveWarning:Modification enregistrée, mais l’actualisation de la liste a échoué : ${errorMessage(err)}:error:`,
      );
    }
  }

  protected async deleteArtist(): Promise<void> {
    const cur = this.editingArtist();
    if (!cur || this.saving() || !this.canDelete()) return;
    this.formError.set(null);
    this.reloadWarning.set(null);
    this.saving.set(true);
    try {
      const outcome = await this.deletion.run({
        resource: 'artists',
        key: cur.id,
        label: cur.nickName,
        reason: this.artistReason().trim() || null,
      });
      if (outcome.status === 'refused') this.formError.set(outcome.message);
      if (outcome.status !== 'deleted') return;
      this.toast.show($localize`:@@cardref.catalog.artistDeleted:Artiste supprimé.`);
    } finally {
      this.saving.set(false);
    }

    this.closePanel();
    void this.releaseStatus.refresh();
    try {
      await this.store.reloadArtists();
    } catch (err) {
      this.reloadWarning.set(
        $localize`:@@cardref.catalog.reloadAfterSaveWarning:Modification enregistrée, mais l’actualisation de la liste a échoué : ${errorMessage(err)}:error:`,
      );
    }
  }

  private applyEditArtist(a: ArtistEntry, focus: boolean): void {
    const members = [...(this.store.creditMembers()[a.id] ?? [])];
    this.creatingArtist.set(false);
    this.editingArtist.set(a);
    this.artistNick.set(a.nickName);
    this.artistMembers.set(members);
    this.artistReason.set('');
    this.formError.set(null);
    this.reloadWarning.set(null);
    this.baselineNick = a.nickName;
    this.baselineMembers = [...members];
    this.appliedInitialId = String(a.id);
    this.selectedIdChange.emit(String(a.id));
    if (focus) this.focusPanelSoon();
  }

  private closePanel(): void {
    this.creatingArtist.set(false);
    this.editingArtist.set(null);
    this.baselineNick = '';
    this.baselineMembers = [];
    this.formError.set(null);
    this.appliedInitialId = '';
    this.selectedIdChange.emit('');
  }

  private focusPanelSoon(): void {
    if (this.shouldFocusPanel) return;
    this.shouldFocusPanel = true;
    queueMicrotask(() => {
      this.shouldFocusPanel = false;
      this.panelHeading()?.nativeElement.focus();
    });
  }
}
