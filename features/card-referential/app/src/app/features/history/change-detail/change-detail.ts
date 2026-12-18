import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { AdminNavService } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import { CardRendererService, type CardRenderInput } from '../../../core/card-renderer.service';
import type {
  CardFamily,
  CardPrint,
  ChangeHistoryItemDto,
  FieldDiffDto,
  HistoryActionGroupDto,
  PreviewLang,
  RevertOutcomeDto,
} from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { AcIcon } from '../../../ui/icon/icon';
import { ToastService } from '../../../ui/toast/toast.service';
import { CardPreview } from '../../cards/card-preview/card-preview';
import { categoryLabel, domainSectionLabel, hasDomainEditPerm, levelLabel, operationLabel } from '../history-labels';

let nextChangeDetailInstanceId = 1;

@Component({
  selector: 'ac-change-detail',
  imports: [AcIcon, CardPreview, DatePipe],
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

  protected readonly instanceId = `cr-cd-${nextChangeDetailInstanceId++}`;
  protected readonly revertReasonInputId = `${this.instanceId}-revert-reason`;

  protected readonly showTechnical = signal(false);
  protected readonly showRawJson = signal(false);
  protected readonly showVisualDiff = signal(false);
  protected readonly loadingVisualDiff = signal(false);
  protected readonly visualDiffError = signal<string | null>(null);
  protected readonly visualDiffLang = signal<PreviewLang>(this.store.uiLang() === 'fr' ? 'fr' : 'en');
  protected readonly visualDiffPair = signal<{
    before: CardRenderInput;
    after: CardRenderInput;
    beforeArtUrl: string | null;
    afterArtUrl: string | null;
  } | null>(null);
  protected readonly loadingRaw = signal(false);
  protected readonly rawLoadError = signal<string | null>(null);
  protected readonly loadedRawById = signal<Record<number, { before: string | null; after: string | null }>>({});
  protected readonly revertTarget = signal<{ kind: 'change' | 'batch'; id: number | string; label: string } | null>(null);
  protected readonly checkingRevert = signal(false);
  protected readonly executingRevert = signal(false);
  protected readonly dryRunOutcome = signal<RevertOutcomeDto | null>(null);
  protected readonly revertError = signal<string | null>(null);
  protected readonly revertReason = signal('');

  private revertSeq = 0;
  private rawSeq = 0;
  private visualSeq = 0;
  private lastActionId: string | null = null;

  protected readonly categoryLabel = categoryLabel;
  protected readonly operationLabel = operationLabel;
  protected readonly levelLabel = levelLabel;
  protected readonly domainSectionLabel = domainSectionLabel;

  constructor() {
    // Reset transient UI state and raw JSON cache whenever the bound action changes in place.
    effect(() => {
      const actionId = this.batch().actionId;
      if (this.lastActionId !== null && this.lastActionId !== actionId) {
        this.resetTransientState();
      }
      this.lastActionId = actionId;
    });
  }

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

  protected readonly canShowVisualDiff = computed(() => {
    const b = this.batch();
    return !!b.printReference && b.changes.some((c) => c.operation === 'update' && (c.entityType === 'cardFamily' || c.entityType === 'print'));
  });

  protected canEditDomains(domains: readonly string[]): boolean {
    const ctx = this.store.context();
    if (!ctx) return false;
    return domains.length > 0 && domains.every((dom) => hasDomainEditPerm(ctx.sections, dom));
  }

  protected hasEditPerm(domain: string): boolean {
    return hasDomainEditPerm(this.store.context()?.sections, domain);
  }

  protected formatMissingDomains(domains: readonly string[] | null | undefined): string {
    if (!domains || domains.length === 0) return '';
    return domains.map((d) => domainSectionLabel(d)).join(', ');
  }

  protected conflictHeadline(errorCode: string): string {
    switch (errorCode) {
      case 'mode_changed':
        return $localize`:@@history.conflictModeChanged:Le cycle de vie a changé entre-temps (brouillon ↔ publiée)`;
      case 'release_in_progress':
        return $localize`:@@history.conflictReleaseInProgress:Publication d’une release en cours`;
      case 'already_published':
        return $localize`:@@history.conflictAlreadyPublished:Ce brouillon vient d’être publié`;
      default:
        return $localize`:@@history.conflictTitle:Annulation bloquée par des modifications plus récentes`;
    }
  }

  protected visibleDiffs(item: ChangeHistoryItemDto): FieldDiffDto[] {
    const all = item.diffs ?? [];
    if (this.showTechnical()) return all;
    const nonTech = all.filter((d) => !d.isTechnical);
    return nonTech.length > 0 ? nonTech : all;
  }

  protected cardForgeUrl(familyId: number, printRef: string | null): string {
    return this.nav.phpSectionUrl('cardref-cards', { family: familyId, print: printRef });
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

  protected rawBefore(item: ChangeHistoryItemDto): string | null {
    return item.before !== null ? item.before : (this.loadedRawById()[item.id]?.before ?? null);
  }

  protected rawAfter(item: ChangeHistoryItemDto): string | null {
    return item.after !== null ? item.after : (this.loadedRawById()[item.id]?.after ?? null);
  }

  protected hasRawJson(item: ChangeHistoryItemDto): boolean {
    return this.rawBefore(item) !== null || this.rawAfter(item) !== null;
  }

  protected async toggleRawJson(checked: boolean): Promise<void> {
    this.showRawJson.set(checked);
    this.rawLoadError.set(null);
    if (!checked) {
      this.rawSeq++;
      this.loadingRaw.set(false);
      return;
    }

    const b = this.batch();
    const cached = this.loadedRawById();
    const needsFetch = b.changes.some((c) => c.before === null && c.after === null && !(c.id in cached));
    if (!needsFetch) return;

    const seq = ++this.rawSeq;
    this.loadingRaw.set(true);
    try {
      const items =
        b.batchId && b.changes.length > 1
          ? (await this.api.getHistoryBatch(b.batchId)).batch.changes
          : (await this.api.getHistoryChange(b.primaryChangeId)).batch.changes;
      if (seq !== this.rawSeq) return;
      this.loadedRawById.update((prev) => {
        const next = { ...prev };
        for (const c of items) {
          next[c.id] = { before: c.before, after: c.after };
        }
        return next;
      });
    } catch (err) {
      if (seq === this.rawSeq) {
        this.rawLoadError.set(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (seq === this.rawSeq) this.loadingRaw.set(false);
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
    if (this.executingRevert()) return;
    const seq = ++this.revertSeq;
    this.revertTarget.set({ kind, id, label });
    this.dryRunOutcome.set(null);
    this.revertError.set(null);
    this.revertReason.set('');
    this.checkingRevert.set(true);
    try {
      const outcome = await this.api.revertHistory({ kind, id, dryRun: true });
      if (seq !== this.revertSeq) return;
      this.dryRunOutcome.set(outcome);
    } catch (err) {
      if (seq === this.revertSeq) {
        this.revertError.set(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (seq === this.revertSeq) this.checkingRevert.set(false);
    }
  }

  protected cancelRevertPanel(): void {
    this.revertSeq++;
    this.checkingRevert.set(false);
    this.revertTarget.set(null);
    this.dryRunOutcome.set(null);
    this.revertError.set(null);
    this.revertReason.set('');
  }

  protected async confirmRevert(): Promise<void> {
    const target = this.revertTarget();
    if (!target || this.executingRevert()) return;
    const seq = ++this.revertSeq;
    this.executingRevert.set(true);
    this.revertError.set(null);
    try {
      const outcome = await this.api.revertHistory({
        kind: target.kind,
        id: target.id,
        reason: this.revertReason().trim() || null,
        dryRun: false,
        expectedMode: this.dryRunOutcome()?.mode ?? null,
        allowAsync: target.kind === 'change',
      });
      if (seq !== this.revertSeq) return;
      if (!outcome.ok) {
        this.dryRunOutcome.set(outcome);
        return;
      }
      this.executingRevert.set(false);
      this.cancelRevertPanel();
      if (outcome.asyncRevert) {
        const jobId = outcome.jobId ?? 0;
        this.toast.show($localize`:@@history.revertAsyncQueued:Annulation lourde lancée en tâche de fond (#${jobId}:id:).`);
      } else if (outcome.mode === 'discard_draft') {
        this.toast.show($localize`:@@history.revertDraftSuccess:Brouillon annulé et retiré de la file d’attente.`);
      } else {
        this.toast.show($localize`:@@history.revertPublishedSuccess:Modification annulée : un brouillon d’annulation a été créé pour la prochaine release.`);
      }
      this.reverted.emit(outcome);
    } catch (err) {
      if (seq === this.revertSeq) {
        this.revertError.set(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (seq === this.revertSeq) this.executingRevert.set(false);
    }
  }

  protected async toggleVisualDiff(checked: boolean): Promise<void> {
    this.showVisualDiff.set(checked);
    this.visualDiffError.set(null);
    if (!checked) {
      this.visualSeq++;
      this.loadingVisualDiff.set(false);
      return;
    }
    if (this.visualDiffPair()) return;

    const b = this.batch();
    const printRef = b.printReference;
    if (!printRef) return;

    const seq = ++this.visualSeq;
    this.loadingVisualDiff.set(true);
    try {
      await this.store.ensureReferentialsLoaded();
      if (seq !== this.visualSeq) return;

      const [detail, rawItems] = await Promise.all([
        this.api.getCard(printRef),
        b.changes.some((c) => c.before === null && c.after === null)
          ? b.batchId && b.changes.length > 1
            ? this.api.getHistoryBatch(b.batchId).then((r) => r.batch.changes)
            : this.api.getHistoryChange(b.primaryChangeId).then((r) => r.batch.changes)
          : Promise.resolve(b.changes),
      ]);
      if (seq !== this.visualSeq) return;

      const baseSubTypes = [...(detail.family.subTypes ?? [])];
      const beforeFam: CardFamily = { ...detail.family, name: { ...detail.family.name }, flavorText: { ...detail.family.flavorText }, subTypes: [...baseSubTypes] };
      const afterFam: CardFamily = { ...detail.family, name: { ...detail.family.name }, flavorText: { ...detail.family.flavorText }, subTypes: [...baseSubTypes] };
      const beforePrint: CardPrint = { ...detail.print };
      const afterPrint: CardPrint = { ...detail.print };

      const applySnap = (entityType: string, raw: string | null, fam: CardFamily, pr: CardPrint): void => {
        if (!raw) return;
        let obj: Record<string, unknown>;
        try {
          obj = JSON.parse(raw) as Record<string, unknown>;
        } catch {
          return;
        }
        if (entityType === 'cardFamily') {
          if (typeof obj['cardTypeReference'] === 'string') fam.cardTypeReference = obj['cardTypeReference'];
          if (obj['name'] && typeof obj['name'] === 'object') fam.name = { ...(obj['name'] as Record<string, string>) };
          if (obj['flavorText'] && typeof obj['flavorText'] === 'object') fam.flavorText = { ...(obj['flavorText'] as Record<string, string>) };
          if (Array.isArray(obj['subTypes'])) {
            fam.subTypes = obj['subTypes'].map((s) =>
              typeof s === 'string' ? s : String((s as Record<string, unknown>)['cardSubTypeReference'] ?? ''),
            ).filter(Boolean);
          }
        } else if (entityType === 'print') {
          for (const key of ['mainCost', 'recallCost', 'forestPower', 'mountainPower', 'oceanPower', 'reserve', 'permanent', 'artistId'] as const) {
            if (key in obj) pr[key] = (obj[key] as number | null) ?? null;
          }
          if ('collectorNumberFormatted' in obj) pr.collectorNumberFormatted = (obj['collectorNumberFormatted'] as string | null) ?? null;
          if ('reprintOf' in obj) pr.reprintOf = (obj['reprintOf'] as string | null) ?? null;
          if ('artConfig' in obj) pr.artConfig = (obj['artConfig'] as CardPrint['artConfig']) ?? null;
        }
      };

      // Process chronologically (id ASC): apply `before` only once per entity (earliest state before the batch)
      // and `after` on every row (ending at the latest state after the batch).
      const sorted = [...rawItems].sort((a, z) => a.id - z.id);
      const seenBefore = new Set<string>();
      for (const c of sorted) {
        if (c.operation !== 'update') continue;
        if (c.entityType === 'cardFamily' || (c.entityType === 'print' && c.entityKey === printRef)) {
          const entityId = `${c.entityType}:${c.entityKey}`;
          if (!seenBefore.has(entityId)) {
            seenBefore.add(entityId);
            applySnap(c.entityType, c.before, beforeFam, beforePrint);
          }
          applySnap(c.entityType, c.after, afterFam, afterPrint);
        }
      }

      const opts = (pr: CardPrint) => {
        const setMeta = this.store.setByRef(pr.setReference);
        const knownArtist =
          pr.artistId != null ? (this.store.artists().find((a) => a.id === pr.artistId)?.nickName ?? '') : '';
        const fallbackArtist =
          pr.artistId != null && pr.artistId === detail.print.artistId ? (detail.artist?.nickName ?? '') : '';
        return {
          artistName: knownArtist || fallbackArtist || this.store.artistName(pr.artistId),
          mainEffect: detail.mainEffect,
          echoEffect: detail.echoEffect,
          setMeta,
          setLogoUrl: this.store.setLogoUrl(setMeta),
        };
      };
      const beforeArtRef = beforePrint.reprintOf || printRef;
      const afterArtRef = afterPrint.reprintOf || printRef;
      const beforeArtUrl = this.api.sourceArtProxyUrl(beforeArtRef);
      const afterArtUrl = afterArtRef === beforeArtRef ? beforeArtUrl : this.api.sourceArtProxyUrl(afterArtRef);
      this.visualDiffPair.set({
        before: CardRendererService.toRenderInput(beforeFam, beforePrint, opts(beforePrint)),
        after: CardRendererService.toRenderInput(afterFam, afterPrint, opts(afterPrint)),
        beforeArtUrl,
        afterArtUrl,
      });
    } catch (err) {
      if (seq === this.visualSeq) {
        this.visualDiffError.set(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (seq === this.visualSeq) this.loadingVisualDiff.set(false);
    }
  }

  private resetTransientState(): void {
    this.revertSeq++;
    this.rawSeq++;
    this.visualSeq++;
    this.showTechnical.set(false);
    this.showRawJson.set(false);
    this.showVisualDiff.set(false);
    this.loadingVisualDiff.set(false);
    this.visualDiffError.set(null);
    this.visualDiffPair.set(null);
    this.loadingRaw.set(false);
    this.rawLoadError.set(null);
    this.loadedRawById.set({});
    this.checkingRevert.set(false);
    this.executingRevert.set(false);
    this.revertTarget.set(null);
    this.dryRunOutcome.set(null);
    this.revertError.set(null);
    this.revertReason.set('');
  }
}
