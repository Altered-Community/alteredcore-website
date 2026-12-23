import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { uiLocale } from '../../../core/i18n/locale.service';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';
import { AcUniqueCard } from '../../../ui/metier/unique-card/unique-card';
import { AcOverlayService } from '../../../ui/overlay';
import { openCardZoom } from '../../shared/card-zoom/card-zoom.overlay';
import { isUniqueReference } from '../../shared/domain/card-art';
import { CardCatalogService } from '../../shared/domain/card-catalog.service';
import { mergeUniqueFace } from '../../shared/domain/deck-view';
import type { Card } from '../../shared/domain/models';
import {
  OwnershipApiService,
  type HistoryEventSummary,
  type HistoryPreviewItem,
} from '../../shared/domain/ownership-api.service';
import { OwnershipSubnav } from '../ownership-subnav/ownership-subnav';
import { HistoryDetailOverlay, type HistoryDetailData, type HistoryLine } from './history-detail.overlay';
import { resolveHistoryBoosterThumbUrl, resolveHistoryCardThumbUrl } from './history-media';

@Component({
  selector: 'app-history-page',
  imports: [AcButton, AcIcon, AcUniqueCard, OwnershipSubnav],
  templateUrl: './history.page.html',
  styleUrl: './history.page.scss',
})
export class HistoryPage {
  protected readonly auth = inject(AuthService);
  private readonly ownershipApi = inject(OwnershipApiService);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly features = inject(FeatureAccess);
  private readonly catalog = inject(CardCatalogService);
  private readonly overlay = inject(AcOverlayService);
  private readonly destroyRef = inject(DestroyRef);
  private loadToken = 0;

  protected readonly isLoggedIn = this.auth.isLoggedIn;
  protected readonly ownedEnabled = computed(() => this.features.canUse('ownership', 'ownership'));
  protected readonly loading = signal(true);
  protected readonly events = signal<HistoryEventSummary[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly authExpired = signal(false);
  protected readonly detailLoadingId = signal<number | null>(null);
  protected readonly brokenBoosters = signal<ReadonlySet<string>>(new Set());
  private readonly uniqueFaces = signal<Record<string, Card>>({});
  private readonly previewCards = computed<Record<string, Card>>(() => {
    const faces = this.uniqueFaces();
    const out: Record<string, Card> = {};
    for (const evt of this.events()) {
      for (const item of evt.preview ?? []) {
        if (!out[item.reference]) {
          out[item.reference] = faces[item.reference] ?? { reference: item.reference, name: item.name };
        }
      }
    }
    return out;
  });

  constructor() {
    effect(() => {
      const enabled = this.ownedEnabled();
      const loggedIn = this.isLoggedIn();
      const user = loggedIn ? (this.auth.username?.() ?? '') : null;
      if (!enabled || !loggedIn || user === null) {
        untracked(() => {
          this.loadToken++;
          this.loading.set(false);
          this.events.set([]);
          this.error.set(null);
          this.authExpired.set(false);
          this.detailLoadingId.set(null);
          this.uniqueFaces.set({});
        });
        return;
      }
      untracked(() => {
        this.authExpired.set(false);
        void this.load();
      });
    });

    this.destroyRef.onDestroy(() => {
      this.loadToken++;
    });
  }

  private async load(): Promise<void> {
    const token = ++this.loadToken;
    this.loading.set(true);
    this.error.set(null);
    try {
      const list = await firstValueFrom(this.ownershipApi.listHistory());
      if (token !== this.loadToken || this.destroyRef.destroyed) return;
      this.events.set(list);
      void this.hydratePreviewUniques(list, token);
    } catch (err: unknown) {
      if (token !== this.loadToken || this.destroyRef.destroyed) return;
      if (err instanceof HttpErrorResponse && err.status === 401) {
        this.authExpired.set(true);
      } else {
        this.error.set($localize`:@@history.loadError:Impossible de charger votre historique.`);
      }
    } finally {
      if (token === this.loadToken && !this.destroyRef.destroyed) {
        this.loading.set(false);
      }
    }
  }

  protected formatDate(iso: string | undefined): string {
    if (!iso) return '';
    try {
      const date = new Date(iso);
      return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(uiLocale());
    } catch {
      return iso;
    }
  }

  protected visiblePreview(evt: HistoryEventSummary): HistoryPreviewItem[] {
    const items = evt.preview ?? [];
    if (evt.kind === 'BoosterOpened') {
      return items.filter((item) => !item.isBooster);
    }
    return items;
  }

  protected isBoosterOpened(evt: HistoryEventSummary): boolean {
    return evt.kind === 'BoosterOpened';
  }

  protected hasSignedDeltas(evt: HistoryEventSummary): boolean {
    return (
      (evt.cardsReceived ?? 0) > 0 ||
      (evt.boostersReceived ?? 0) > 0 ||
      (evt.cardsGiven ?? 0) > 0 ||
      (evt.boostersGiven ?? 0) > 0
    );
  }

  protected isUniqueItem(item: HistoryPreviewItem): boolean {
    return !item.isBooster && (!!item.isUnique || isUniqueReference(item.reference));
  }

  protected cardFor(item: HistoryPreviewItem): Card {
    return this.previewCards()[item.reference] ?? { reference: item.reference, name: item.name };
  }

  protected cardThumbUrl(item: HistoryPreviewItem): string {
    return resolveHistoryCardThumbUrl(item.reference, item.imagePath);
  }

  protected boosterThumbUrl(item: HistoryPreviewItem): string | null {
    return resolveHistoryBoosterThumbUrl(item.imagePath, (p) => this.bootstrap.siteUrl(p));
  }

  protected markBoosterBroken(ref: string): void {
    this.brokenBoosters.update((prev) => {
      const next = new Set(prev);
      next.add(ref);
      return next;
    });
  }

  protected cardsReceivedAria(count: number): string {
    return $localize`:@@history.cardsReceivedAria:${count}:count: carte(s) reçue(s)`;
  }

  protected boostersReceivedAria(count: number): string {
    return $localize`:@@history.boostersReceivedAria:${count}:count: booster(s) reçu(s)`;
  }

  protected cardsGivenAria(count: number): string {
    return $localize`:@@history.cardsGivenAria:${count}:count: carte(s) donnée(s)`;
  }

  protected boostersGivenAria(count: number): string {
    return $localize`:@@history.boostersGivenAria:${count}:count: booster(s) donné(s)`;
  }

  protected async openEvent(evt: HistoryEventSummary): Promise<void> {
    if (this.detailLoadingId() !== null || !this.ownershipApi.baseUrl) return;
    const token = this.loadToken;
    this.detailLoadingId.set(evt.id);
    this.error.set(null);
    try {
      const detail = await firstValueFrom(this.ownershipApi.historyDetail<HistoryDetailData>(evt.id));
      if (token !== this.loadToken || this.destroyRef.destroyed) return;
      const received = detail.received ?? [];
      const given = detail.given ?? [];
      const hasOtherBoosterLines =
        !this.isBoosterOpened(evt) &&
        (received.some((l) => l.isBooster) || given.some((l) => l.isBooster));
      if (evt.cardCount === 1 && !hasOtherBoosterLines) {
        const singleLine = this.findSingleCardLine(detail);
        if (singleLine) {
          const card = await this.resolveCardForZoom(singleLine, token);
          if (token !== this.loadToken || this.destroyRef.destroyed) return;
          openCardZoom(this.overlay, { card });
          return;
        }
      }
      this.overlay.open(HistoryDetailOverlay, {
        title: detail.name || evt.name,
        width: 560,
        data: detail,
      });
    } catch (err: unknown) {
      if (token !== this.loadToken || this.destroyRef.destroyed) return;
      if (err instanceof HttpErrorResponse && err.status === 401) {
        this.authExpired.set(true);
      } else {
        this.error.set($localize`:@@history.loadError:Impossible de charger votre historique.`);
      }
    } finally {
      if (token === this.loadToken && !this.destroyRef.destroyed) {
        this.detailLoadingId.set(null);
      }
    }
  }

  private findSingleCardLine(detail: HistoryDetailData): HistoryLine | null {
    return (detail.received ?? []).find((l) => !l.isBooster) ?? (detail.given ?? []).find((l) => !l.isBooster) ?? null;
  }

  private async resolveCardForZoom(line: HistoryLine, token = this.loadToken): Promise<Card> {
    const base: Card = this.uniqueFaces()[line.reference] ?? { reference: line.reference, name: line.name };
    if (!line.isUnique && !isUniqueReference(line.reference)) return base;
    try {
      const faces = await firstValueFrom(this.catalog.uniqueFaces([base]));
      if (token !== this.loadToken || this.destroyRef.destroyed) return base;
      const full = faces.get(line.reference);
      if (full) {
        const merged = mergeUniqueFace(base, full);
        this.uniqueFaces.update((prev) => ({ ...prev, [line.reference]: merged }));
        return merged;
      }
    } catch {
      // Fall back to base unique card rendering.
    }
    return base;
  }

  private async hydratePreviewUniques(list: readonly HistoryEventSummary[], token = this.loadToken): Promise<void> {
    const uniques: Card[] = [];
    const seen = new Set<string>();
    for (const evt of list) {
      for (const item of evt.preview ?? []) {
        if (!this.isUniqueItem(item) || seen.has(item.reference)) continue;
        seen.add(item.reference);
        uniques.push({ reference: item.reference, name: item.name });
      }
    }
    if (!uniques.length) return;
    try {
      const faces = await firstValueFrom(this.catalog.uniqueFaces(uniques));
      if (token !== this.loadToken || this.destroyRef.destroyed || !faces.size) return;
      this.uniqueFaces.update((prev) => {
        const next = { ...prev };
        for (const [ref, full] of faces) {
          next[ref] = mergeUniqueFace(next[ref] ?? { reference: ref }, full);
        }
        return next;
      });
    } catch {
      // Progressive enhancement only.
    }
  }
}
