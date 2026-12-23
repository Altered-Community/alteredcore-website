import { Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { extractApiError } from '../../../../../core/http/api-error';
import { AcButton } from '../../../../../ui/buttons';
import { AcTextValue } from '../../../../../ui/fields';
import { AdminApiService } from '../../../core/admin-api.service';
import { AdminSessionService } from '../../../core/admin-session.service';
import type { AdminFooterColumnData } from '../../../core/admin.models';
import { AdminTinymceEditor } from '../../../ui';

type ColumnNum = AdminFooterColumnData['num'];
type FooterColumnDraft = Omit<AdminFooterColumnData, 'links'>;

@Component({
  selector: 'app-footer-columns-tab',
  imports: [AdminTinymceEditor, AcButton, AcTextValue],
  templateUrl: './footer-columns-tab.html',
  styleUrl: './footer-columns-tab.scss',
})
export class FooterColumnsTab implements OnInit {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);

  readonly initialColumns = input.required<AdminFooterColumnData[]>();
  readonly canEdit = input.required<boolean>();
  readonly errorChange = output<string | null>();
  readonly titlesSaved = output<{ num: ColumnNum; titleEn: string; titleFr: string }[]>();

  private readonly titlesSnapshot = signal<string | null>(null);
  private readonly contentSnapshot = signal<string | null>(null);
  private readonly savingSection = signal<'titles' | 'content' | null>(null);

  protected readonly columns = signal<FooterColumnDraft[]>([]);
  protected readonly busy = computed(() => this.savingSection() !== null);
  protected readonly noHeadingPlaceholder = $localize`:@@admin.footerAdmin.noHeadingPlaceholder:Aucun titre`;

  readonly isDirty = computed(() => {
    if (!this.canEdit()) return false;
    const titles = this.titlesSnapshot();
    const content = this.contentSnapshot();
    if (titles !== null && this.currentTitlesSnapshot() !== titles) return true;
    if (content !== null && this.currentContentSnapshot() !== content) return true;
    return false;
  });

  ngOnInit(): void {
    this.columns.set(
      this.initialColumns().map(({ num, titleEn, titleFr, contentEn, contentFr }) => ({
        num,
        titleEn,
        titleFr,
        contentEn,
        contentFr,
      })),
    );
    this.titlesSnapshot.set(this.currentTitlesSnapshot());
    this.contentSnapshot.set(this.currentContentSnapshot());
  }

  protected columnHeading(num: ColumnNum): string {
    return $localize`:@@admin.footerAdmin.columnHeading:Colonne ${num}:num:`;
  }

  protected editorAriaEn(num: ColumnNum): string {
    return $localize`:@@admin.footerAdmin.editorAriaEn:Contenu anglais de la colonne ${num}:num:`;
  }

  protected editorAriaFr(num: ColumnNum): string {
    return $localize`:@@admin.footerAdmin.editorAriaFr:Contenu français de la colonne ${num}:num:`;
  }

  protected updateColumnField(
    num: ColumnNum,
    field: 'titleEn' | 'titleFr' | 'contentEn' | 'contentFr',
    value: string,
  ): void {
    this.columns.update((cols) => cols.map((col) => (col.num === num ? { ...col, [field]: value } : col)));
  }

  protected onColumnInput(num: ColumnNum, field: 'titleEn' | 'titleFr', event: Event): void {
    this.updateColumnField(num, field, (event.target as HTMLInputElement).value);
  }

  protected async saveColumnTitles(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canEdit() || this.busy()) return;
    this.savingSection.set('titles');
    this.errorChange.emit(null);
    try {
      const payload = this.columns().map((c) => ({
        num: c.num,
        titleEn: c.titleEn.trim(),
        titleFr: c.titleFr.trim(),
      }));
      await this.api.saveFooterColumnTitles(payload);
      this.titlesSnapshot.set(this.currentTitlesSnapshot());
      this.titlesSaved.emit(payload);
      this.session.notify($localize`:@@admin.footerAdmin.titlesSaved:Titres des colonnes enregistrés.`);
    } catch (err: unknown) {
      this.errorChange.emit(
        extractApiError(err, $localize`:@@admin.footerAdmin.titlesError:Impossible d’enregistrer les titres des colonnes.`),
      );
    } finally {
      this.savingSection.set(null);
    }
  }

  protected async saveColumnContent(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canEdit() || this.busy()) return;
    this.savingSection.set('content');
    this.errorChange.emit(null);
    try {
      await this.api.saveFooterColumnContent(
        this.columns().map((c) => ({
          num: c.num,
          contentEn: c.contentEn,
          contentFr: c.contentFr,
        })),
      );
      this.contentSnapshot.set(this.currentContentSnapshot());
      this.session.notify($localize`:@@admin.footerAdmin.contentSaved:Contenu des colonnes enregistré.`);
    } catch (err: unknown) {
      this.errorChange.emit(
        extractApiError(err, $localize`:@@admin.footerAdmin.contentError:Impossible d’enregistrer le contenu des colonnes.`),
      );
    } finally {
      this.savingSection.set(null);
    }
  }

  private currentTitlesSnapshot(): string {
    return JSON.stringify(this.columns().map((c) => [c.num, c.titleEn, c.titleFr]));
  }

  private currentContentSnapshot(): string {
    return JSON.stringify(this.columns().map((c) => [c.num, c.contentEn, c.contentFr]));
  }
}
