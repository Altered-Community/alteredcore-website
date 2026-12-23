import { Component, ElementRef, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { CardApiService } from '../../../core/card-api.service';
import type { OrganizationEntry } from '../../../core/models';
import { EntityDeletionService } from '../../../core/entity-deletion.service';
import { ReferentialStore } from '../../../core/referential.store';
import { ReleaseStatusService } from '../../../core/release-status.service';
import { errorMessage, inputValue } from '../../../core/utils';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { EntityHistory } from '../../../ui/entity-history/entity-history';
import { AcIcon } from '@ac/ui/icon';
import { ToastService } from '../../../ui/toast/toast.service';

const ORG_REF_RE = /^[A-Z][A-Z0-9_]{1,31}$/;

@Component({
  selector: 'ac-catalog-orgs-tab',
  imports: [AcIcon, EntityHistory],
  templateUrl: './catalog-orgs-tab.html',
  styleUrl: './catalog-orgs-tab.scss',
})
export class CatalogOrgsTab {
  private readonly api = inject(CardApiService);
  protected readonly store = inject(ReferentialStore);
  private readonly releaseStatus = inject(ReleaseStatusService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);
  private readonly deletion = inject(EntityDeletionService);
  protected readonly inputValue = inputValue;

  readonly canEdit = input<boolean>(false);
  readonly canDelete = input<boolean>(false);
  readonly initialRef = input<string>('');
  readonly selectedRefChange = output<string>();

  private readonly panelHeading = viewChild<ElementRef<HTMLElement>>('panelHeading');

  protected readonly editingOrg = signal<OrganizationEntry | null>(null);
  protected readonly creatingOrg = signal(false);
  protected readonly orgRef = signal('');
  protected readonly orgName = signal('');
  protected readonly orgReason = signal('');
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly reloadWarning = signal<string | null>(null);
  protected readonly historyRefresh = signal(0);

  private baselineName = '';
  private appliedInitialRef = '';
  private shouldFocusPanel = false;

  protected readonly hasHistoryAccess = computed(() => !!this.store.context()?.sections?.history?.access);

  readonly dirty = computed(() => {
    if (this.creatingOrg()) {
      return !!(this.orgRef().trim() || this.orgName().trim() || this.orgReason().trim());
    }
    if (!this.editingOrg()) return false;
    return this.orgName().trim() !== this.baselineName.trim() || this.orgReason().trim() !== '';
  });

  constructor() {
    effect(() => {
      const targetRef = this.initialRef().trim().toUpperCase();
      if (!targetRef || targetRef === this.appliedInitialRef) return;
      const found = this.store.sortedOrganizations().find((o) => o.reference === targetRef);
      if (found) {
        this.appliedInitialRef = targetRef;
        this.applyEditOrg(found, false);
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

  protected async openNewOrg(): Promise<void> {
    if (this.saving() || !this.canEdit()) return;
    if (!(await this.canLeave())) return;
    this.editingOrg.set(null);
    this.creatingOrg.set(true);
    this.orgRef.set('');
    this.orgName.set('');
    this.orgReason.set('');
    this.formError.set(null);
    this.reloadWarning.set(null);
    this.baselineName = '';
    this.appliedInitialRef = '';
    this.selectedRefChange.emit('');
    this.focusPanelSoon();
  }

  protected async openEditOrg(o: OrganizationEntry): Promise<void> {
    if (this.saving()) return;
    if (this.editingOrg()?.reference === o.reference && !this.creatingOrg()) return;
    if (!(await this.canLeave())) return;
    this.applyEditOrg(o, true);
  }

  protected async cancelEdit(): Promise<void> {
    if (this.saving()) return;
    if (!(await this.canLeave())) return;
    this.closePanel();
  }

  protected async saveOrg(): Promise<void> {
    if (this.saving() || !this.canEdit()) return;
    this.formError.set(null);
    this.reloadWarning.set(null);

    const isCreating = this.creatingOrg();
    const cur = this.editingOrg();
    if (!isCreating && !cur) return;

    const normalizedRef = this.orgRef().trim().toUpperCase();
    if (isCreating) {
      if (!ORG_REF_RE.test(normalizedRef)) {
        this.formError.set(
          $localize`:@@cardref.catalog.errOrgRefFormat:Le code d’organisation doit comporter 2 à 32 lettres majuscules, chiffres ou _, et commencer par une lettre.`,
        );
        return;
      }
      if (this.store.sortedOrganizations().some((o) => o.reference === normalizedRef)) {
        this.formError.set($localize`:@@cardref.catalog.errOrgRefDuplicate:L’organisation ${normalizedRef}:ref: existe déjà.`);
        return;
      }
    }

    const name = this.orgName().trim();
    if (!name) {
      this.formError.set($localize`:@@cardref.catalog.errOrgNameRequired:Le nom de l’organisation est obligatoire.`);
      return;
    }

    this.saving.set(true);
    let metaSaved = false;
    try {
      if (isCreating) {
        await this.api.createOrganization({
          reference: normalizedRef,
          name,
          reason: this.orgReason().trim() || null,
        });
        metaSaved = true;
        this.toast.show($localize`:@@cardref.catalog.orgCreated:Organisation créée.`);
      } else if (cur) {
        await this.api.patchOrganization(cur.reference, {
          name,
          reason: this.orgReason().trim() || null,
        });
        metaSaved = true;
        this.toast.show($localize`:@@cardref.catalog.orgSaved:Organisation mise à jour.`);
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
      await this.store.reloadReferentials();
    } catch (err) {
      this.reloadWarning.set(
        $localize`:@@cardref.catalog.reloadAfterSaveWarning:Modification enregistrée, mais l’actualisation de la liste a échoué : ${errorMessage(err)}:error:`,
      );
    }
  }

  protected async deleteOrg(): Promise<void> {
    const cur = this.editingOrg();
    if (!cur || this.saving() || !this.canDelete()) return;
    this.formError.set(null);
    this.reloadWarning.set(null);
    this.saving.set(true);
    try {
      const outcome = await this.deletion.run({
        resource: 'organizations',
        key: cur.reference,
        label: cur.name,
        reason: this.orgReason().trim() || null,
      });
      if (outcome.status === 'refused') this.formError.set(outcome.message);
      if (outcome.status !== 'deleted') return;
      this.toast.show($localize`:@@cardref.catalog.orgDeleted:Organisation supprimée.`);
    } finally {
      this.saving.set(false);
    }

    this.closePanel();
    void this.releaseStatus.refresh();
    try {
      await this.store.reloadReferentials();
    } catch (err) {
      this.reloadWarning.set(
        $localize`:@@cardref.catalog.reloadAfterSaveWarning:Modification enregistrée, mais l’actualisation de la liste a échoué : ${errorMessage(err)}:error:`,
      );
    }
  }

  private applyEditOrg(o: OrganizationEntry, focus: boolean): void {
    this.creatingOrg.set(false);
    this.editingOrg.set(o);
    this.orgRef.set(o.reference);
    this.orgName.set(o.name);
    this.orgReason.set('');
    this.formError.set(null);
    this.reloadWarning.set(null);
    this.baselineName = o.name;
    this.appliedInitialRef = o.reference;
    this.selectedRefChange.emit(o.reference);
    if (focus) this.focusPanelSoon();
  }

  private closePanel(): void {
    this.creatingOrg.set(false);
    this.editingOrg.set(null);
    this.baselineName = '';
    this.formError.set(null);
    this.appliedInitialRef = '';
    this.selectedRefChange.emit('');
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
