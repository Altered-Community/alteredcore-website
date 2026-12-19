import { Component, computed, effect, inject, signal } from '@angular/core';
import { AdminNavService } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import { localizedValue, type CardFamily } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { AcIcon } from '../../../ui/icon/icon';
import { CardForge } from '../card-forge/card-forge';
import { CreateFamily } from '../create-family/create-family';

/**
 * Whether the newest Published search-index build is older than the newest Published CardsData release.
 * Uses max(version) on both sides (a manual rebuild of an older release must not pin the badge forever) and
 * stays false while any build is Queued/Building (e.g. the ~5 s auto-index right after a release).
 */
export function computeIndexBehind(
  releases: readonly { status: string; version: number }[],
  builds: readonly { status: string; releaseVersion: number }[],
): boolean {
  if (builds.some((b) => b.status === 'Queued' || b.status === 'Building')) return false;
  const latestRel = Math.max(0, ...releases.filter((r) => r.status === 'Published').map((r) => r.version));
  const latestIdx = Math.max(0, ...builds.filter((b) => b.status === 'Published').map((b) => b.releaseVersion));
  return latestRel > 0 && latestIdx < latestRel;
}

@Component({
  selector: 'ac-cards-section',
  imports: [AcIcon, CardForge, CreateFamily],
  templateUrl: './cards-section.html',
  styleUrl: './cards-section.scss',
})
export class CardsSection {
  private readonly api = inject(CardApiService);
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
  protected readonly pendingChanges = signal(0);
  protected readonly indexBehind = signal(false);

  private listSeq = 0;

  protected readonly canEdit = computed(() => !!this.store.context()?.sections.cards.canEdit);

  protected readonly mode = computed<'search' | 'create' | 'forge'>(() => {
    const s = this.nav.state();
    // `&new=1` only mounts the creation form for editors; read-only actors fall back to the search list.
    if (s.creating && this.canEdit()) return 'create';
    if (s.familyId || s.printRef) return 'forge';
    return 'search';
  });
  protected readonly canAccessReleases = computed(() => !!this.store.context()?.sections.releases?.access);
  protected readonly releaseBadgeCount = computed(() => {
    const pending = this.pendingChanges();
    if (pending > 0) return pending;
    const stale = this.staleCount();
    if (stale > 0) return stale;
    return this.indexBehind() ? 1 : 0;
  });
  protected readonly releasesButtonTitle = computed(() => {
    const pending = this.pendingChanges();
    const stale = this.staleCount();
    if (pending > 0 && stale > 0) {
      return $localize`:@@cards.releasesTitlePendingAndVisuals:${pending}:pending: modification(s) non exportée(s) dans CardsData et ${stale}:stale: visuel(s) à régénérer lors de la release.`;
    }
    if (pending > 0) {
      return $localize`:@@cards.releasesTitlePending:${pending}:pending: modification(s) non encore exportée(s) dans une release CardsData.`;
    }
    if (stale > 0) {
      return $localize`:@@cards.releasesTitleVisuals:${stale}:stale: visuel(s) à régénérer lors de la release.`;
    }
    if (this.indexBehind()) {
      return $localize`:@@cards.releasesTitleIndex:Instantané de l'index de recherche en retard sur la dernière release CardsData. Les éditions publiées des cartes non-uniques sont déjà synchronisées en direct ; seule la reconstruction depuis la release (Uniques comprises) reste à lancer.`;
    }
    return $localize`:@@cards.releasesTitleUpToDate:Aucune modification en attente.`;
  });
  protected readonly totalPages = computed(() => Math.max(1, Math.ceil(this.total() / Math.max(1, this.pageSize()))));

  constructor() {
    void this.store.ensureReferentialsLoaded();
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
    const [relRes, idxRes] = await Promise.all([
      this.api.getReleases().catch(() => null),
      this.api.getSearchIndex().catch(() => null),
    ]);
    if (relRes) {
      this.pendingChanges.set(relRes.pendingChanges ?? 0);
    }
    if (relRes && idxRes) {
      this.indexBehind.set(computeIndexBehind(relRes.releases ?? [], idxRes.builds ?? []));
    }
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
    this.nav.openSearch(q, this.typeFilter(), 1, true);
  }

  protected onTypeChange(type: string): void {
    this.typeFilter.set(type);
    this.nav.openSearch(this.qInput().trim(), type, 1, true);
  }

  protected goToPage(p: number): void {
    this.nav.openSearch(this.qInput().trim(), this.typeFilter(), p, true);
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

  private async fetchFamilies(q: string, type: string, page: number): Promise<void> {
    const seq = ++this.listSeq;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.searchFamilies({ q, type, page, pageSize: 50 });
      if (seq !== this.listSeq) return;
      this.items.set(res.items ?? []);
      this.total.set(res.total ?? 0);
      this.pageSize.set(res.pageSize ?? 50);
    } catch (err) {
      if (seq === this.listSeq) {
        this.error.set(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (seq === this.listSeq) this.loading.set(false);
    }
  }
}
