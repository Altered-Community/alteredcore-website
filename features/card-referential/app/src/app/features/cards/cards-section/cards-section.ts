import { Component, computed, effect, inject, signal } from '@angular/core';
import { AdminNavService } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import { localizedValue, type CardFamily } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { AcIcon } from '../../../ui/icon/icon';
import { ToastService } from '../../../ui/toast/toast.service';
import { CardForge } from '../card-forge/card-forge';
import { CreateFamily } from '../create-family/create-family';
import { StaleQueue } from '../stale-queue/stale-queue';

@Component({
  selector: 'ac-cards-section',
  imports: [AcIcon, CardForge, CreateFamily, StaleQueue],
  templateUrl: './cards-section.html',
  styleUrl: './cards-section.scss',
})
export class CardsSection {
  private readonly api = inject(CardApiService);
  private readonly toast = inject(ToastService);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);

  protected readonly qInput = signal(this.nav.state().q);
  protected readonly typeFilter = signal(this.nav.state().type);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly items = signal<CardFamily[]>([]);
  protected readonly total = signal(0);
  protected readonly pageSize = signal(50);
  protected readonly staleCount = signal(0);
  protected readonly showStaleModal = signal(false);
  protected readonly pendingChanges = signal(0);
  protected readonly indexBehind = signal(false);
  protected readonly syncingSearch = signal(false);

  protected readonly mode = computed<'search' | 'create' | 'forge'>(() => {
    const s = this.nav.state();
    if (s.creating) return 'create';
    if (s.familyId || s.printRef) return 'forge';
    return 'search';
  });

  protected readonly canEdit = computed(() => !!this.store.context()?.sections.cards.canEdit);
  protected readonly canPublishRelease = computed(() => !!this.store.context()?.sections.releases?.canEdit);
  protected readonly canBuildIndex = computed(() => !!this.store.context()?.sections.index?.canEdit);
  protected readonly showSyncButton = computed(
    () =>
      (this.pendingChanges() > 0 && this.canPublishRelease()) ||
      (this.indexBehind() && this.canBuildIndex()),
  );
  protected readonly totalPages = computed(() => Math.max(1, Math.ceil(this.total() / Math.max(1, this.pageSize()))));

  constructor() {
    effect(() => {
      const s = this.nav.state();
      if (s.section === 'cardref-cards' && !s.creating && !s.familyId && !s.printRef) {
        this.qInput.set(s.q);
        this.typeFilter.set(s.type);
        void this.fetchFamilies(s.q, s.type, s.page);
      }
    });
    void this.refreshStatusCounts();
  }

  protected async refreshStatusCounts(): Promise<void> {
    await Promise.all([this.refreshStaleCount(), this.refreshSyncStatus()]);
  }

  protected async refreshStaleCount(): Promise<void> {
    try {
      const res = await this.api.getStalePrints();
      this.staleCount.set(res.total ?? res.items?.length ?? 0);
    } catch {
      // ignore background count failure
    }
  }

  protected async refreshSyncStatus(): Promise<void> {
    try {
      const [relRes, idxRes] = await Promise.all([this.api.getReleases(), this.api.getSearchIndex()]);
      this.pendingChanges.set(relRes.pendingChanges ?? 0);
      const latestRel = (relRes.releases ?? []).find((r) => r.status === 'Published')?.version ?? 0;
      const latestIdx = (idxRes.builds ?? []).find((b) => b.status === 'Published')?.releaseVersion ?? 0;
      this.indexBehind.set(latestRel > 0 && latestIdx < latestRel);
    } catch {
      // ignore background sync status failure
    }
  }

  protected async publishAndIndex(): Promise<void> {
    if (this.syncingSearch()) return;
    this.syncingSearch.set(true);
    try {
      let targetVersion = 0;
      if (this.pendingChanges() > 0 && this.canPublishRelease()) {
        const rel = await this.api.createRelease({ notes: null, autoIndex: true });
        targetVersion = rel.version;
        await this.waitForRelease(rel.version);
        await this.waitForIndexBuild(targetVersion);
        this.toast.show(
          $localize`:@@cards.syncReleaseDone:Release v${targetVersion}:version: publiée et recherche mise à jour.`,
        );
      } else if (this.canBuildIndex()) {
        const build = await this.api.createSearchIndexBuild({ mode: 'nonunique' });
        await this.waitForBuildById(build.id);
        this.toast.show($localize`:@@cards.syncIndexDone:Index de recherche mis à jour.`);
      }
      await this.refreshStatusCounts();
    } catch (err) {
      this.toast.show(err instanceof Error ? err.message : String(err), 'danger');
    } finally {
      this.syncingSearch.set(false);
    }
  }

  private async waitForRelease(version: number): Promise<void> {
    const deadline = Date.now() + 180_000;
    while (Date.now() < deadline) {
      const r = await this.api.getRelease(version);
      if (r.status === 'Published') return;
      if (r.status === 'Failed') throw new Error(r.error || `Release v${version} failed`);
      await this.delay(1000);
    }
    throw new Error(`Release v${version} timed out`);
  }

  private async waitForIndexBuild(releaseVersion: number): Promise<void> {
    const deadline = Date.now() + 180_000;
    while (Date.now() < deadline) {
      const list = await this.api.getSearchIndex();
      const match = (list.builds ?? []).find((b) => b.releaseVersion === releaseVersion);
      if (match?.status === 'Published') return;
      if (match?.status === 'Failed') throw new Error(match.error || `Index build #${match.id} failed`);
      await this.delay(1000);
    }
    throw new Error(`Index build for v${releaseVersion} timed out`);
  }

  private async waitForBuildById(id: number): Promise<void> {
    const deadline = Date.now() + 180_000;
    while (Date.now() < deadline) {
      const b = await this.api.getSearchIndexBuild(id);
      if (b.status === 'Published') return;
      if (b.status === 'Failed') throw new Error(b.error || `Index build #${id} failed`);
      await this.delay(1000);
    }
    throw new Error(`Index build #${id} timed out`);
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  protected async onSearchSubmit(event: Event): Promise<void> {
    event.preventDefault();
    const q = this.qInput().trim();
    if (q && /^[A-Za-z0-9]+(_[A-Za-z0-9]+){2,}$/.test(q)) {
      try {
        const card = await this.api.getCard(q.toUpperCase());
        this.nav.openPrint(card.print.reference, card.family.id);
        return;
      } catch {
        // fall through to family search
      }
    }
    this.nav.openSearch(q, this.typeFilter(), 1);
  }

  protected onTypeChange(type: string): void {
    this.typeFilter.set(type);
    this.nav.openSearch(this.qInput().trim(), type, 1);
  }

  protected goToPage(p: number): void {
    this.nav.openSearch(this.qInput().trim(), this.typeFilter(), p);
  }

  protected familyName(f: CardFamily): string {
    return localizedValue(f.name, this.store.uiLang()) || `#${f.id}`;
  }

  protected subTypesText(f: CardFamily): string {
    return (f.subTypes ?? []).map((s) => this.store.subTypeName(s)).join(', ');
  }

  protected refLabel(entry: { reference: string; name?: Record<string, string> }): string {
    return localizedValue(entry.name, this.store.uiLang()) || entry.reference;
  }

  protected onStaleClosed(changed: boolean): void {
    this.showStaleModal.set(false);
    if (changed) void this.refreshStatusCounts();
  }

  private async fetchFamilies(q: string, type: string, page: number): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.searchFamilies({ q, type, page, pageSize: 50 });
      this.items.set(res.items ?? []);
      this.total.set(res.total ?? 0);
      this.pageSize.set(res.pageSize ?? 50);
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.loading.set(false);
    }
  }
}
