import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { AdminNavService } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import type {
  ChangeHistoryItemDto,
  FieldDiffDto,
  HistoryActionGroupDto,
  RevertOutcomeDto,
} from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { AcIcon } from '../../../ui/icon/icon';
import { ToastService } from '../../../ui/toast/toast.service';

@Component({
  selector: 'ac-change-detail',
  imports: [AcIcon, DatePipe],
  templateUrl: './change-detail.html',
  styleUrl: './change-detail.scss',
})
export class ChangeDetail {
  private readonly api = inject(CardApiService);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  private readonly toast = inject(ToastService);

  readonly batch = input.required<HistoryActionGroupDto>();
  readonly focusChangeId = input<number | null>(null);
  readonly revertedTarget = input<ChangeHistoryItemDto | null>(null);
  readonly revertedTargets = input<ChangeHistoryItemDto[]>([]);
  readonly revertedBy = input<ChangeHistoryItemDto[]>([]);
  readonly compact = input<boolean>(false);

  readonly reverted = output<RevertOutcomeDto>();
  readonly openChange = output<number>();
  readonly openBatch = output<string>();

  protected readonly showTechnical = signal(false);
  protected readonly showRawJson = signal(false);
  protected readonly revertTarget = signal<{ kind: 'change' | 'batch'; id: number | string; label: string } | null>(null);
  protected readonly checkingRevert = signal(false);
  protected readonly executingRevert = signal(false);
  protected readonly dryRunOutcome = signal<RevertOutcomeDto | null>(null);
  protected readonly revertError = signal<string | null>(null);
  protected readonly revertReason = signal('');

  protected readonly displayedChanges = computed<ChangeHistoryItemDto[]>(() => {
    const b = this.batch();
    const fid = this.focusChangeId();
    if (!fid || b.changes.length <= 1) return b.changes;
    const focused = b.changes.find((c) => c.id === fid);
    if (!focused) return b.changes;
    return [focused, ...b.changes.filter((c) => c.id !== fid)];
  });

  protected readonly allRevertedTargets = computed<ChangeHistoryItemDto[]>(() => {
    const single = this.revertedTarget();
    const many = this.revertedTargets();
    if (many.length > 0) return many;
    return single ? [single] : [];
  });

  protected canEditSections(sections: readonly string[]): boolean {
    const ctx = this.store.context();
    if (!ctx) return false;
    return sections.length > 0 && sections.every((sec) => this.hasEditPerm(sec));
  }

  protected hasEditPerm(sectionSlug: string): boolean {
    const s = this.store.context()?.sections;
    if (!s) return false;
    switch (sectionSlug) {
      case 'cardref-cards':
        return !!s.cards?.canEdit;
      case 'cardref-effects':
        return !!s.effects?.canEdit;
      case 'cardref-catalog':
        return !!s.catalog?.canEdit;
      case 'cardref-lore':
        return !!s.lore?.canEdit;
      case 'cardref-rulings':
        return !!s.rulings?.canEdit;
      case 'cardref-banlists':
        return !!s.banlists?.canEdit;
      case 'cardref-formats':
        return !!s.formats?.canEdit;
      default:
        return false;
    }
  }

  protected visibleDiffs(item: ChangeHistoryItemDto): FieldDiffDto[] {
    const all = item.diffs ?? [];
    if (this.showTechnical()) return all;
    const nonTech = all.filter((d) => !d.isTechnical);
    return nonTech.length > 0 ? nonTech : all;
  }

  protected hasTechnicalDiffs(item: ChangeHistoryItemDto): boolean {
    return (item.diffs ?? []).some((d) => d.isTechnical);
  }

  protected cardForgeUrl(familyId: number, printRef: string | null): string {
    return this.nav.phpSectionUrl('cardref-cards', { family: familyId, print: printRef });
  }

  protected categoryLabel(cat: string | null): string {
    switch (cat) {
      case 'form':
        return $localize`:@@category.form:Forme`;
      case 'rewording':
        return $localize`:@@category.rewording:Reformulation`;
      case 'correction':
        return $localize`:@@category.correction:Correction`;
      case 'balancing':
        return $localize`:@@category.balancing:Équilibrage`;
      default:
        return '';
    }
  }

  protected operationLabel(op: string): string {
    switch (op) {
      case 'create':
        return $localize`:@@history.opCreate:Création`;
      case 'delete':
        return $localize`:@@history.opDelete:Suppression`;
      default:
        return $localize`:@@history.opUpdate:Modification`;
    }
  }

  protected levelLabel(level: 1 | 2 | 3 | null): string {
    switch (level) {
      case 1:
        return $localize`:@@history.level1Short:Niv. 1 · Famille`;
      case 2:
        return $localize`:@@history.level2Short:Niv. 2 · Variante`;
      case 3:
        return $localize`:@@history.level3Short:Niv. 3 · Édition`;
      default:
        return '';
    }
  }

  protected disabledReasonLabel(reason: string | null): string {
    switch (reason) {
      case 'published_create_protected':
        return $localize`:@@history.disabledPublishedCreate:Entité déjà publiée : non supprimable par revert (passez isPublic à faux à la place).`;
      case 'system_entry':
        return $localize`:@@history.disabledSystem:Entrée système en lecture seule.`;
      case 'already_reverted':
        return $localize`:@@history.disabledAlreadyReverted:Déjà annulée par une modification plus récente.`;
      default:
        return $localize`:@@history.disabledGeneric:Non annulable.`;
    }
  }

  protected formatJson(raw: string | null): string {
    if (!raw) return 'null';
    try {
      return JSON.stringify(JSON.parse(raw), null, 2);
    } catch {
      return raw;
    }
  }

  protected async startRevert(kind: 'change' | 'batch', id: number | string, label: string): Promise<void> {
    this.revertTarget.set({ kind, id, label });
    this.dryRunOutcome.set(null);
    this.revertError.set(null);
    this.revertReason.set('');
    this.checkingRevert.set(true);
    try {
      const outcome = await this.api.revertHistory({ kind, id, dryRun: true });
      this.dryRunOutcome.set(outcome);
    } catch (err) {
      this.revertError.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.checkingRevert.set(false);
    }
  }

  protected cancelRevertPanel(): void {
    this.revertTarget.set(null);
    this.dryRunOutcome.set(null);
    this.revertError.set(null);
    this.revertReason.set('');
  }

  protected async confirmRevert(): Promise<void> {
    const target = this.revertTarget();
    if (!target || this.executingRevert()) return;
    this.executingRevert.set(true);
    this.revertError.set(null);
    try {
      const outcome = await this.api.revertHistory({
        kind: target.kind,
        id: target.id,
        reason: this.revertReason().trim() || null,
        dryRun: false,
      });
      if (!outcome.ok) {
        this.dryRunOutcome.set(outcome);
        return;
      }
      this.cancelRevertPanel();
      if (outcome.mode === 'discard_draft') {
        this.toast.show($localize`:@@history.revertDraftSuccess:Brouillon annulé et retiré de la file d’attente.`);
      } else {
        this.toast.show($localize`:@@history.revertPublishedSuccess:Modification annulée : un brouillon d’annulation a été créé pour la prochaine release.`);
      }
      this.reverted.emit(outcome);
    } catch (err) {
      this.revertError.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.executingRevert.set(false);
    }
  }
}
