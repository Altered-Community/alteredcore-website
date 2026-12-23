import { Component, computed, inject, input, OnInit, output, signal, type WritableSignal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { extractApiError } from '../../../../../core/http/api-error';
import { AcButton, AcIconButton } from '../../../../../ui/buttons';
import { AcTextValue } from '../../../../../ui/fields';
import { AcIcon } from '../../../../../ui/icon';
import { AcOverlayService } from '../../../../../ui/overlay';
import { openConfirm } from '../../../../shared/confirm/confirm.overlay';
import { AdminApiService } from '../../../core/admin-api.service';
import { AdminSessionService } from '../../../core/admin-session.service';
import type {
  AdminFooterColumnData,
  AdminFooterLinkItem,
  AdminMoveDirection,
} from '../../../core/admin.models';
import { AdminIconPicker } from '../../../ui';

type ColumnNum = AdminFooterColumnData['num'];
const COLUMN_NUMBERS: ColumnNum[] = [1, 2, 3, 4];

@Component({
  selector: 'app-footer-links-tab',
  imports: [AdminIconPicker, AcButton, AcIconButton, AcIcon, AcTextValue],
  templateUrl: './footer-links-tab.html',
  styleUrl: './footer-links-tab.scss',
})
export class FooterLinksTab implements OnInit {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly overlay = inject(AcOverlayService);

  readonly initialColumns = input.required<AdminFooterColumnData[]>();
  readonly columnTitles = input.required<Record<ColumnNum, { titleEn: string; titleFr: string }>>();
  readonly canCreate = input.required<boolean>();
  readonly canEdit = input.required<boolean>();
  readonly canDelete = input.required<boolean>();
  readonly errorChange = output<string | null>();

  private readonly linkSnapshot = signal<string | null>(null);
  private readonly savingSection = signal<'link' | 'move' | 'delete' | null>(null);
  private readonly linksByCol = signal<Record<ColumnNum, AdminFooterLinkItem[]>>({
    1: [],
    2: [],
    3: [],
    4: [],
  });

  protected readonly columnNumbers = COLUMN_NUMBERS;
  protected readonly linkFormOpen = signal(false);
  protected readonly editingLinkId = signal<number | null>(null);
  protected readonly linkColumnNum = signal<ColumnNum>(1);
  protected readonly linkLabelEn = signal('');
  protected readonly linkLabelFr = signal('');
  protected readonly linkUrl = signal('');
  protected readonly linkIcon = signal('');
  protected readonly linkSortOrder = signal(0);

  protected readonly busy = computed(() => this.savingSection() !== null);
  protected readonly columns = computed(() => {
    const titles = this.columnTitles();
    const links = this.linksByCol();
    return this.columnNumbers.map((num) => ({
      num,
      titleEn: titles[num]?.titleEn ?? '',
      titleFr: titles[num]?.titleFr ?? '',
      links: links[num] ?? [],
    }));
  });

  readonly isDirty = computed(() => {
    const canSaveLink = this.editingLinkId() === null ? this.canCreate() : this.canEdit();
    const link = this.linkSnapshot();
    return canSaveLink && this.linkFormOpen() && link !== null && this.currentLinkSnapshot() !== link;
  });

  protected readonly linkUrlPlaceholder = $localize`:@@admin.footerAdmin.linkUrlPlaceholder:/pages/news ou https://…`;
  protected readonly moveUpLabel = $localize`:@@admin.common.moveUp:Monter`;
  protected readonly moveDownLabel = $localize`:@@admin.common.moveDown:Descendre`;
  protected readonly editLinkLabel = $localize`:@@admin.footerAdmin.editLinkAction:Modifier le lien`;
  protected readonly deleteLinkLabel = $localize`:@@admin.footerAdmin.deleteLinkAction:Supprimer le lien`;

  ngOnInit(): void {
    this.setLinksFromColumns(this.initialColumns());
  }

  protected columnHeading(num: ColumnNum): string {
    return $localize`:@@admin.footerAdmin.columnHeading:Colonne ${num}:num:`;
  }

  protected onTextInput(target: WritableSignal<string>, event: Event): void {
    target.set((event.target as HTMLInputElement).value);
  }

  protected openNewLink(colNum: ColumnNum): void {
    const links = this.linksByCol()[colNum] ?? [];
    const maxOrder = links.reduce((max, l) => Math.max(max, l.sortOrder), 0);
    this.editingLinkId.set(null);
    this.linkColumnNum.set(colNum);
    this.linkLabelEn.set('');
    this.linkLabelFr.set('');
    this.linkUrl.set('');
    this.linkIcon.set('');
    this.linkSortOrder.set(maxOrder + 1);
    this.linkFormOpen.set(true);
    this.linkSnapshot.set(this.currentLinkSnapshot());
    this.errorChange.emit(null);
  }

  protected openEditLink(link: AdminFooterLinkItem): void {
    this.editingLinkId.set(link.id);
    this.linkColumnNum.set(link.columnNum);
    this.linkLabelEn.set(link.labelEn ?? '');
    this.linkLabelFr.set(link.labelFr ?? '');
    this.linkUrl.set(link.url ?? '');
    this.linkIcon.set(link.icon ?? '');
    this.linkSortOrder.set(link.sortOrder ?? 0);
    this.linkFormOpen.set(true);
    this.linkSnapshot.set(this.currentLinkSnapshot());
    this.errorChange.emit(null);
  }

  protected closeLinkForm(): void {
    this.linkFormOpen.set(false);
    this.editingLinkId.set(null);
    this.linkSnapshot.set(null);
  }

  protected onLinkColumnChange(event: Event): void {
    const num = Number((event.target as HTMLSelectElement).value);
    if (num === 1 || num === 2 || num === 3 || num === 4) {
      this.linkColumnNum.set(num);
    }
  }

  protected onLinkOrderInput(event: Event): void {
    const val = Number((event.target as HTMLInputElement).value);
    this.linkSortOrder.set(Number.isFinite(val) ? Math.trunc(val) : 0);
  }

  protected async saveLink(event: Event): Promise<void> {
    event.preventDefault();
    const editingId = this.editingLinkId();
    if (editingId === null && !this.canCreate()) return;
    if (editingId !== null && !this.canEdit()) return;
    if (this.busy()) return;

    const labelEn = this.linkLabelEn().trim();
    const labelFr = this.linkLabelFr().trim();
    const url = this.linkUrl().trim();
    if (!labelEn || !labelFr || !url) {
      this.errorChange.emit(
        $localize`:@@admin.footerAdmin.linkRequired:Les libellés anglais, français et l’URL sont obligatoires.`,
      );
      return;
    }

    const payload: Omit<AdminFooterLinkItem, 'id'> = {
      labelEn,
      labelFr,
      url,
      icon: this.linkIcon().trim() || null,
      columnNum: this.linkColumnNum(),
      sortOrder: this.linkSortOrder(),
    };

    this.savingSection.set('link');
    this.errorChange.emit(null);
    try {
      if (editingId !== null) {
        await this.api.updateFooterLink(editingId, payload);
        this.session.notify($localize`:@@admin.footerAdmin.linkUpdated:Lien mis à jour.`);
      } else {
        await this.api.createFooterLink(payload);
        this.session.notify($localize`:@@admin.footerAdmin.linkCreated:Lien ajouté.`);
      }
      this.closeLinkForm();
      await this.refreshLinks();
    } catch (err: unknown) {
      this.errorChange.emit(
        extractApiError(err, $localize`:@@admin.footerAdmin.linkSaveError:Impossible d’enregistrer le lien.`),
      );
    } finally {
      this.savingSection.set(null);
    }
  }

  protected async moveLink(link: AdminFooterLinkItem, direction: AdminMoveDirection): Promise<void> {
    if (!this.canEdit() || this.busy()) return;
    this.savingSection.set('move');
    this.errorChange.emit(null);
    try {
      await this.api.moveFooterLink(link.id, direction);
      await this.refreshLinks();
    } catch (err: unknown) {
      this.errorChange.emit(
        extractApiError(err, $localize`:@@admin.footerAdmin.moveError:Impossible de réordonner le lien.`),
      );
    } finally {
      this.savingSection.set(null);
    }
  }

  protected async confirmDeleteLink(link: AdminFooterLinkItem): Promise<void> {
    if (!this.canDelete() || this.busy()) return;
    const label = link.labelFr || link.labelEn || link.url;
    const ok = await firstValueFrom(
      openConfirm(this.overlay, {
        title: $localize`:@@admin.footerAdmin.deleteLinkTitle:Supprimer le lien`,
        message: $localize`:@@admin.footerAdmin.deleteLinkMessage:Supprimer le lien « ${label}:label: » du pied de page ?`,
        confirmLabel: $localize`:@@admin.common.delete:Supprimer`,
        icon: 'trash-2',
        danger: true,
      }),
    );
    if (!ok) return;

    this.savingSection.set('delete');
    this.errorChange.emit(null);
    try {
      await this.api.deleteFooterLink(link.id);
      if (this.editingLinkId() === link.id) {
        this.closeLinkForm();
      }
      this.session.notify($localize`:@@admin.footerAdmin.linkDeleted:Lien supprimé.`);
      await this.refreshLinks();
    } catch (err: unknown) {
      this.errorChange.emit(
        extractApiError(err, $localize`:@@admin.footerAdmin.deleteError:Impossible de supprimer le lien.`),
      );
    } finally {
      this.savingSection.set(null);
    }
  }

  private currentLinkSnapshot(): string {
    return JSON.stringify([
      this.linkColumnNum(),
      this.linkLabelEn(),
      this.linkLabelFr(),
      this.linkUrl(),
      this.linkIcon(),
      this.linkSortOrder(),
    ]);
  }

  private setLinksFromColumns(cols: AdminFooterColumnData[]): void {
    const next: Record<ColumnNum, AdminFooterLinkItem[]> = { 1: [], 2: [], 3: [], 4: [] };
    for (const col of cols) {
      next[col.num] = col.links ?? [];
    }
    this.linksByCol.set(next);
  }

  private async refreshLinks(): Promise<void> {
    try {
      const data = await this.api.getFooter();
      this.setLinksFromColumns(data.columns ?? []);
    } catch (err: unknown) {
      this.errorChange.emit(
        extractApiError(err, $localize`:@@admin.footerAdmin.loadError:Impossible de charger le pied de page.`),
      );
    }
  }
}
