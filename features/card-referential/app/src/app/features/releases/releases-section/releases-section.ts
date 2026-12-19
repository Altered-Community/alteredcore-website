import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { AdminNavService, type ReleasesNavState } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import { CardRendererService, pickCanonicalCommon } from '../../../core/card-renderer.service';
import { CR_RELEASE_ENTITY_TYPES, releaseConfirmTexts, safeHttpUrl } from '../../../core/formats-helpers';
import type {
  CardDetailResponse,
  FamilyDetailResponse,
  HistoryActionGroupDto,
  StalePrintItem,
} from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ReleaseStatusService } from '../../../core/release-status.service';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { AcIcon } from '../../../ui/icon/icon';
import { ReferentialHeaderActions } from '../../../ui/referential-header-actions/referential-header-actions';
import { ToastService } from '../../../ui/toast/toast.service';
import { ChangeDetail } from '../../history/change-detail/change-detail';

@Component({
  selector: 'ac-releases-section',
  imports: [AcIcon, ChangeDetail, DatePipe, ReferentialHeaderActions],
  templateUrl: './releases-section.html',
  styleUrl: './releases-section.scss',
})
export class ReleasesSection {
  private readonly api = inject(CardApiService);
  private readonly renderer = inject(CardRendererService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  protected readonly releaseStatus = inject(ReleaseStatusService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);

  protected readonly entityTypes = CR_RELEASE_ENTITY_TYPES;
  protected readonly navState = computed<ReleasesNavState>(() => this.nav.state().releases);
  protected readonly canEdit = computed(() => !!this.store.context()?.sections.releases.canEdit);
  protected readonly canEditIndex = computed(() => !!this.store.context()?.sections.index?.canEdit);
  protected readonly repoUrl = computed(() =>
    (this.store.context()?.cardsDataRepoUrl || 'https://github.com/Altered-Re-Union/CardsData').replace(/\/+$/, ''),
  );

  protected readonly loadingOverview = signal(false);
  protected readonly overviewError = signal<string | null>(null);
  protected readonly staleItems = signal<StalePrintItem[]>([]);
  protected readonly notes = signal('');
  protected readonly allowStaleVisuals = signal(false);
  protected readonly publishing = signal(false);
  protected readonly reindexing = signal(false);
  protected readonly progressTone = signal<'' | 'danger'>('');
  protected readonly progressMessage = signal<string | null>(null);

  // Pending tab (uses unified history draft view)
  protected readonly pendingLoading = signal(false);
  protected readonly pendingError = signal<string | null>(null);
  protected readonly pendingItems = signal<HistoryActionGroupDto[]>([]);
  protected readonly pendingTotal = signal(0);
  protected readonly pendingPageSize = signal(30);
  protected readonly expandedActionId = signal<string | null>(null);
  protected readonly pendingTotalPages = computed(() =>
    Math.max(1, Math.ceil(this.pendingTotal() / Math.max(1, this.pendingPageSize()))),
  );

  protected readonly releases = this.releaseStatus.releases;
  protected readonly pendingCount = this.releaseStatus.pendingChanges;
  protected readonly staleCount = computed(() => this.staleItems().length || this.releaseStatus.staleCount());
  protected readonly runningRelease = computed(
    () => this.releases().find((r) => r.status === 'Queued' || r.status === 'Publishing') ?? null,
  );
  protected readonly runningIndex = computed(
    () => this.releaseStatus.indexBuilds().find((b) => b.status === 'Queued' || b.status === 'Building') ?? null,
  );
  protected readonly latestRel = computed(() =>
    Math.max(0, ...this.releases().filter((r) => r.status === 'Published').map((r) => r.version)),
  );
  protected readonly nextVersion = computed(() => 1 + this.latestRel());
  protected readonly latestIdx = computed(() =>
    Math.max(0, ...this.releaseStatus.indexBuilds().filter((b) => b.status === 'Published').map((b) => b.releaseVersion)),
  );
  protected readonly indexBehind = computed(() => this.latestRel() > 0 && this.latestIdx() < this.latestRel());

  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private pendingSeq = 0;

  constructor() {
    this.destroyRef.onDestroy(() => this.stopPolling());
    void this.store.ensureReferentialsLoaded();
    void this.refreshOverview();
    effect(() => {
      const s = this.navState();
      if (s.tab === 'pending') {
        void this.loadPending(s.entityType, s.mine, s.page);
      }
    });
    effect(() => {
      if (this.runningRelease() || this.runningIndex()) {
        this.startPolling();
      } else {
        this.stopPolling();
      }
    });
  }

  protected safeUrl(url: string | null | undefined): string | null {
    return safeHttpUrl(url);
  }

  protected statusBadgeTone(status: string): string {
    switch (status) {
      case 'Published':
        return 'ac-badge ac-badge--green';
      case 'Failed':
        return 'ac-badge ac-badge--red';
      case 'Queued':
      case 'Publishing':
      case 'Building':
        return 'ac-badge ac-badge--orange';
      default:
        return 'ac-badge';
    }
  }

  protected statusLabel(status: string): string {
    switch (status) {
      case 'Published':
        return $localize`:@@status.published:Publié`;
      case 'Failed':
        return $localize`:@@status.failed:Échec`;
      case 'Queued':
        return $localize`:@@status.queued:En file`;
      case 'Publishing':
        return $localize`:@@status.publishing:Publication…`;
      case 'Building':
        return $localize`:@@status.building:Construction…`;
      default:
        return status;
    }
  }

  protected entityLabel(entityType: string): string {
    switch (entityType) {
      case 'cardFamily':
        return $localize`:@@entity.cardFamily:Famille`;
      case 'print':
        return $localize`:@@entity.print:Carte`;
      case 'uniquePrint':
        return $localize`:@@entity.uniquePrint:Unique`;
      case 'printEffects':
        return $localize`:@@entity.printEffects:Capacités`;
      case 'effectFragment':
        return $localize`:@@entity.effectFragment:Fragment d'effet`;
      case 'keyword':
        return $localize`:@@entity.keyword:Mot-clé`;
      case 'reminder':
        return $localize`:@@entity.reminder:Rappel`;
      case 'fragmentReminder':
        return $localize`:@@entity.fragmentReminder:Lien rappel/fragment`;
      case 'effectDecomposition':
        return $localize`:@@entity.effectDecomposition:Décomposition d'effet`;
      case 'organization':
        return $localize`:@@entity.organization:Organisation`;
      case 'set':
        return $localize`:@@entity.set:Extension`;
      case 'artist':
        return $localize`:@@entity.artist:Artiste`;
      case 'loreStory':
        return $localize`:@@entity.loreStory:Histoire de lore`;
      case 'ruling':
        return $localize`:@@entity.ruling:Q&R de règle`;
      case 'format':
        return $localize`:@@entity.format:Format`;
      case 'banlist':
        return $localize`:@@entity.banlist:Banlist`;
      case 'banlistGroup':
        return $localize`:@@entity.banlistGroup:Groupe de banlist`;
      case 'formatSeason':
        return $localize`:@@entity.formatSeason:Saison`;
      case 'uniqueAllowlist':
        return $localize`:@@entity.uniqueAllowlist:Pool d'uniques`;
      case 'erratum':
        return $localize`:@@entity.erratum:Erratum`;
      default:
        return entityType;
    }
  }

  protected setEntityFilter(entityType: string): void {
    this.nav.openReleases({ tab: 'pending', entityType, page: 1 }, true);
  }

  protected setMineFilter(mine: boolean): void {
    this.nav.openReleases({ tab: 'pending', mine, page: 1 }, true);
  }

  protected goToPendingPage(page: number): void {
    this.nav.openReleases({ tab: 'pending', page: Math.max(1, page) }, true);
  }

  protected toggleExpand(actionId: string): void {
    this.expandedActionId.update((cur) => (cur === actionId ? null : actionId));
  }

  protected onPendingReverted(): void {
    this.expandedActionId.set(null);
    void this.refreshOverview();
    const s = this.navState();
    void this.loadPending(s.entityType, s.mine, s.page);
  }

  protected async publishRelease(): Promise<void> {
    if (this.publishing() || !this.canEdit()) return;
    const next = this.nextVersion();
    const texts = releaseConfirmTexts(this.pendingCount(), this.staleCount(), next);
    const skipVisuals = this.allowStaleVisuals();
    const ok = await this.confirm.ask({
      title: $localize`:@@releases.confirmTitle:Publier la release v${next}:next: ?`,
      message: !skipVisuals && this.staleCount() > 0 ? texts.visuals : texts.skip,
      confirmLabel: $localize`:@@releases.publishBtnConfirm:Publier la v${next}:next:`,
    });
    if (!ok) return;

    this.publishing.set(true);
    this.progressTone.set('');
    this.progressMessage.set(null);
    try {
      if (!skipVisuals) {
        await this.regenerateLiveStaleQueue();
      }
      this.progressMessage.set($localize`:@@releases.jsSubmitting:Lancement de la release…`);
      const created = await this.api.createRelease({
        notes: this.notes().trim() || null,
        autoIndex: true,
        allowStaleVisuals: skipVisuals,
      });
      this.toast.show($localize`:@@releases.queued:Release v${created.version}:version: en file : elle est publiée en arrière-plan.`);
      this.notes.set('');
      this.allowStaleVisuals.set(false);
      this.progressMessage.set(null);
      await this.refreshOverview();
      this.nav.openReleases({ tab: 'releases', page: 1 });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.progressTone.set('danger');
      this.progressMessage.set($localize`:@@releases.jsRegenError:Échec de la régénération des visuels : ${msg}:error:`);
    } finally {
      this.publishing.set(false);
    }
  }

  protected async syncSearchIndex(): Promise<void> {
    if (this.reindexing() || !this.canEditIndex()) return;
    this.reindexing.set(true);
    try {
      const created = await this.api.createSearchIndexBuild({ mode: 'nonunique' });
      this.toast.show(
        $localize`:@@index.queued:Construction de l'index n°${created.id}:id: (release v${created.releaseVersion}:version:) en file.`,
      );
      await this.refreshOverview();
      this.nav.openReleases({ tab: 'releases', page: 1 });
    } catch (err) {
      this.toast.show(err instanceof Error ? err.message : String(err), 'danger');
    } finally {
      this.reindexing.set(false);
    }
  }

  private async regenerateLiveStaleQueue(): Promise<void> {
    this.progressMessage.set($localize`:@@releases.jsLoadingRefs:Chargement des référentiels…`);
    const staleRes = await this.api.getStalePrints();
    const pendingItems = (staleRes.items ?? []).filter((item) => !!item.reference);
    if (pendingItems.length === 0) return;
    if (!this.renderer.hasUniversalRenderer()) {
      throw new Error($localize`:@@releases.jsRendererMissing:Le moteur de rendu universel n'est pas chargé.`);
    }

    await this.store.ensureReferentialsLoaded();
    const familyCache = new Map<number, FamilyDetailResponse | null>();
    const commonCache = new Map<string, CardDetailResponse | null>();

    for (let i = 0; i < pendingItems.length; i++) {
      const item = pendingItems[i];
      const done = i + 1;
      const total = pendingItems.length;
      const ref = item.reference;
      this.progressMessage.set(
        $localize`:@@releases.jsRegenStep:Régénération des visuels ${done}:done:/${total}:total: (${ref}:ref:)…`,
      );
      try {
        await this.regenerateOne(item, familyCache, commonCache);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new Error(`${ref}: ${msg}`, { cause: err });
      }
    }
  }

  private async regenerateOne(
    item: StalePrintItem,
    familyCache: Map<number, FamilyDetailResponse | null>,
    commonCache: Map<string, CardDetailResponse | null>,
  ): Promise<void> {
    const ref = item.reference;
    const card = await this.api.getCard(ref);
    let commonCardData = null;

    if (card.print.rarityReference === 'R' && card.print.cardFamilyId) {
      let fam = familyCache.get(card.print.cardFamilyId);
      if (fam === undefined) {
        fam = await this.api.getFamily(card.print.cardFamilyId).catch(() => null);
        familyCache.set(card.print.cardFamilyId, fam);
      }
      const commonPrint = fam ? pickCanonicalCommon(fam.prints, card.print) : null;
      if (commonPrint) {
        let commonDetail = commonCache.get(commonPrint.reference);
        if (commonDetail === undefined) {
          commonDetail = await this.api.getCard(commonPrint.reference).catch(() => null);
          commonCache.set(commonPrint.reference, commonDetail);
        }
        if (commonDetail) {
          const cSet = this.store.setByRef(commonDetail.print.setReference);
          commonCardData = this.renderer.toCardRenderData(
            CardRendererService.toRenderInput(commonDetail.family, commonDetail.print, {
              artistName: commonDetail.artist?.nickName ?? '',
              mainEffect: commonDetail.mainEffect ?? {},
              echoEffect: commonDetail.echoEffect ?? {},
              setLogoUrl: this.store.setLogoUrl(cSet),
              setMeta: cSet,
            }),
          );
        }
      }
    }

    const artRes = await fetch(this.api.sourceArtProxyUrl(ref), { credentials: 'same-origin' });
    if (!artRes.ok) {
      throw new Error(`Source art HTTP ${artRes.status}`);
    }
    const colorSpace = (artRes.headers.get('X-Source-Color-Space') ?? '').trim().toLowerCase();
    const sourceBlob = await artRes.blob();

    const setMeta = this.store.setByRef(card.print.setReference) ?? item.set ?? null;
    const renderInput = CardRendererService.toRenderInput(card.family, card.print, {
      artistName: card.artist?.nickName ?? '',
      mainEffect: card.mainEffect ?? {},
      echoEffect: card.echoEffect ?? {},
      setLogoUrl: this.store.setLogoUrl(setMeta),
      setMeta,
    });
    if (commonCardData) {
      renderInput.commonCard = commonCardData;
    }

    const bundle = await this.renderer.exportAllLocales(
      renderInput,
      sourceBlob,
      colorSpace === 'adobe-rgb' || colorSpace === 'srgb' ? { adobeRgbSource: colorSpace === 'adobe-rgb' } : undefined,
    );
    const fd = this.renderer.buildUploadFormData(bundle, {
      reason: 'Auto-regenerate stale visuals on release',
    });
    await this.api.uploadPrintImages(ref, fd);
  }

  private async refreshOverview(): Promise<void> {
    this.loadingOverview.set(true);
    this.overviewError.set(null);
    try {
      await this.releaseStatus.refresh();
      if (this.store.context()?.sections?.releases?.access || this.store.context()?.sections?.cards?.access) {
        const stale = await this.api.getStalePrints().catch(() => null);
        if (stale) this.staleItems.set(stale.items ?? []);
      }
    } catch (err) {
      this.overviewError.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.loadingOverview.set(false);
    }
  }

  private async loadPending(entityType: string, mine: boolean, page: number): Promise<void> {
    const seq = ++this.pendingSeq;
    this.pendingLoading.set(true);
    this.pendingError.set(null);
    const actorId = mine ? this.store.context()?.actorId || null : null;
    try {
      const res = await this.api.getHistory({
        status: 'draft',
        entityType: entityType || null,
        actorId,
        page,
        pageSize: 30,
      });
      if (seq !== this.pendingSeq) return;
      this.pendingItems.set(res.items ?? []);
      this.pendingTotal.set(res.total ?? 0);
      this.pendingPageSize.set(res.pageSize ?? 30);
    } catch (err) {
      if (seq === this.pendingSeq) this.pendingError.set(err instanceof Error ? err.message : String(err));
    } finally {
      if (seq === this.pendingSeq) this.pendingLoading.set(false);
    }
  }

  private startPolling(): void {
    if (this.pollTimer) return;
    this.pollTimer = setInterval(() => {
      void this.refreshOverview();
    }, 3000);
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }
}
