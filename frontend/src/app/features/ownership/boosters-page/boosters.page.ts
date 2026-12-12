import { CdkTrapFocus } from '@angular/cdk/a11y';
import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { extractApiError } from '../../../core/http/api-error';
import { cardLocale } from '../../../core/i18n/locale.service';
import { AcButton, AcIconButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';
import { AcUniqueCard } from '../../../ui/metier/unique-card/unique-card';
import { AcOverlayService } from '../../../ui/overlay';
import { openCardZoom } from '../../shared/card-zoom/card-zoom.overlay';
import { cardImageUrl, isUniqueReference } from '../../shared/domain/card-art';
import { CardCatalogService } from '../../shared/domain/card-catalog.service';
import { mergeUniqueFace } from '../../shared/domain/deck-view';
import type { Card } from '../../shared/domain/models';
import { OwnershipApiService, type BoosterItem, type OpenedCard } from '../../shared/domain/ownership-api.service';
import { OwnershipSubnav } from '../ownership-subnav/ownership-subnav';

@Component({
  selector: 'app-boosters-page',
  imports: [CdkTrapFocus, AcButton, AcIconButton, AcIcon, AcUniqueCard, OwnershipSubnav],
  host: { '(document:keydown)': 'onKeydown($event)' },
  templateUrl: './boosters.page.html',
  styleUrl: './boosters.page.scss',
})
export class BoostersPage {
  protected readonly auth = inject(AuthService);
  private readonly ownershipApi = inject(OwnershipApiService);
  private readonly features = inject(FeatureAccess);
  private readonly catalog = inject(CardCatalogService);
  private readonly overlay = inject(AcOverlayService);
  private readonly doc = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly stageDialog = viewChild<ElementRef<HTMLElement>>('stageDialog');
  private triggerBeforeStage: HTMLElement | null = null;
  private savedBodyOverflow: string | null = null;
  private loadToken = 0;

  protected readonly isLoggedIn = this.auth.isLoggedIn;
  protected readonly ownedEnabled = computed(() => this.features.canUse('ownership', 'ownership'));
  protected readonly loading = signal(true);
  protected readonly boosters = signal<BoosterItem[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly authExpired = signal(false);
  protected readonly brokenImages = signal<ReadonlySet<string>>(new Set());

  protected readonly stageIndex = signal<number | null>(null);
  protected readonly stageOpening = signal(false);
  protected readonly stageRevealed = signal<OpenedCard[] | null>(null);
  private readonly hydratedCards = signal<Record<string, Card>>({});

  protected readonly totalCount = computed(() => this.boosters().reduce((sum, b) => sum + (b.quantity ?? 0), 0));
  protected readonly stageBooster = computed<BoosterItem | null>(() => {
    const idx = this.stageIndex();
    const list = this.boosters();
    return idx !== null && idx >= 0 && idx < list.length ? list[idx] : null;
  });
  protected readonly canPrevStage = computed(() => !this.stageOpening() && (this.stageIndex() ?? 0) > 0);
  protected readonly canNextStage = computed(
    () => !this.stageOpening() && this.stageIndex() !== null && this.stageIndex()! < this.boosters().length - 1,
  );

  protected readonly closeLabel = $localize`:@@common.close:Fermer`;
  protected readonly loadingLabel = $localize`:@@common.loading:Chargement…`;
  protected readonly prevBoosterLabel = $localize`:@@boosters.previousBooster:Booster précédent`;
  protected readonly nextBoosterLabel = $localize`:@@boosters.nextBooster:Booster suivant`;
  protected readonly stageAriaLabel = $localize`:@@boosters.stageAria:Ouverture de booster`;

  constructor() {
    effect(() => {
      const enabled = this.ownedEnabled();
      const loggedIn = this.isLoggedIn();
      const user = loggedIn ? (this.auth.username?.() ?? '') : null;
      if (!enabled || !loggedIn || user === null) {
        this.loadToken++;
        this.loading.set(false);
        this.stageOpening.set(false);
        this.boosters.set([]);
        this.hydratedCards.set({});
        this.error.set(null);
        this.authExpired.set(false);
        this.stageIndex.set(null);
        this.stageRevealed.set(null);
        this.unlockBodyScroll();
        return;
      }
      untracked(() => {
        this.authExpired.set(false);
        void this.load();
      });
    });
    effect(() => {
      if (this.stageBooster() !== null) {
        this.lockBodyScroll();
      } else {
        this.unlockBodyScroll();
      }
    });
    this.destroyRef.onDestroy(() => {
      this.loadToken++;
      this.unlockBodyScroll();
    });
  }

  private lockBodyScroll(): void {
    const body = this.doc.body;
    if (!body || this.savedBodyOverflow !== null) return;
    this.savedBodyOverflow = body.style.overflow;
    body.style.overflow = 'hidden';
  }

  private unlockBodyScroll(): void {
    if (this.savedBodyOverflow === null) return;
    const body = this.doc.body;
    if (body) body.style.overflow = this.savedBodyOverflow;
    this.savedBodyOverflow = null;
  }

  protected markImageBroken(key: string): void {
    this.brokenImages.update((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  }

  private async load(preserveError = false): Promise<void> {
    const token = ++this.loadToken;
    if (!preserveError) {
      this.loading.set(true);
      this.error.set(null);
    }
    try {
      const list = await firstValueFrom(this.ownershipApi.listBoosters());
      if (token !== this.loadToken || this.destroyRef.destroyed) return;
      this.boosters.set(list.filter((b) => (b.quantity ?? 0) > 0));
    } catch (err: unknown) {
      if (token !== this.loadToken || this.destroyRef.destroyed) return;
      if (err instanceof HttpErrorResponse && err.status === 401) {
        this.authExpired.set(true);
      } else {
        this.error.set(this.extractErrorMessage(err, $localize`:@@boosters.loadError:Impossible de charger vos boosters.`));
      }
    } finally {
      if (token === this.loadToken && !this.destroyRef.destroyed) {
        this.loading.set(false);
      }
    }
  }

  protected openStage(index: number): void {
    const list = this.boosters();
    if (!list.length) return;
    const active = this.doc.activeElement;
    this.triggerBeforeStage = active instanceof HTMLElement ? active : null;
    this.error.set(null);
    this.stageRevealed.set(null);
    this.stageIndex.set(Math.max(0, Math.min(index, list.length - 1)));
    queueMicrotask(() => this.stageDialog()?.nativeElement.focus());
  }

  protected closeStage(): void {
    if (this.stageOpening()) return;
    this.stageIndex.set(null);
    this.stageRevealed.set(null);
    this.pruneEmptiedBoosters();
    const trigger = this.triggerBeforeStage;
    this.triggerBeforeStage = null;
    if (trigger?.isConnected) {
      queueMicrotask(() => trigger.focus());
    }
  }

  protected stepStage(delta: -1 | 1): void {
    const idx = this.stageIndex();
    const list = this.boosters();
    if (idx === null || this.stageOpening()) return;
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= list.length) return;
    const targetKey = list[nextIdx].boosterTypeKey;
    const remaining = list.filter((b) => b.quantity > 0);
    this.boosters.set(remaining);
    const resolvedIdx = remaining.findIndex((b) => b.boosterTypeKey === targetKey);
    this.stageRevealed.set(null);
    this.stageIndex.set(resolvedIdx >= 0 ? resolvedIdx : remaining.length ? Math.min(nextIdx, remaining.length - 1) : null);
  }

  protected onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.closeStage();
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (this.stageIndex() === null || this.overlay.openCount > 0 || this.stageOpening()) return;
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.closeStage();
    } else if (event.key === 'ArrowLeft' && this.canPrevStage()) {
      event.preventDefault();
      this.stepStage(-1);
    } else if (event.key === 'ArrowRight' && this.canNextStage()) {
      event.preventDefault();
      this.stepStage(1);
    }
  }

  protected async revealStagedBooster(): Promise<void> {
    const booster = this.stageBooster();
    if (!booster || booster.quantity <= 0 || this.stageOpening() || !this.ownershipApi.baseUrl) return;
    const token = this.loadToken;
    this.stageOpening.set(true);
    this.stageRevealed.set(null);
    this.error.set(null);
    try {
      const rawCards = await firstValueFrom(this.ownershipApi.openBooster(booster.boosterTypeKey, 1));
      if (token !== this.loadToken || this.destroyRef.destroyed) return;
      const cards = rawCards.map((c) => ({ ...c, reference: this.cardRef(c) }));
      this.seedCards(cards);
      this.stageRevealed.set(cards);
      this.boosters.update((prev) =>
        prev.map((b) =>
          b.boosterTypeKey === booster.boosterTypeKey ? { ...b, quantity: Math.max(0, b.quantity - 1) } : b,
        ),
      );
      void this.hydrateUniqueCards(cards, token);
    } catch (err: unknown) {
      if (token !== this.loadToken || this.destroyRef.destroyed) return;
      this.stageOpening.set(false);
      if (err instanceof HttpErrorResponse && err.status === 401) {
        this.closeStage();
        this.authExpired.set(true);
      } else if (err instanceof HttpErrorResponse && err.status === 409) {
        this.error.set(this.extractErrorMessage(err, $localize`:@@boosters.openError:Impossible d'ouvrir ce booster.`));
        this.closeStage();
        void this.load(true);
      } else {
        this.error.set(this.extractErrorMessage(err, $localize`:@@boosters.openError:Impossible d'ouvrir ce booster.`));
        this.closeStage();
      }
      return;
    }
    if (token === this.loadToken && !this.destroyRef.destroyed) {
      this.stageOpening.set(false);
    }
  }

  protected cardRef(card: OpenedCard): string {
    return card.reference || card.cardReference || '';
  }

  protected isUnique(card: OpenedCard): boolean {
    return isUniqueReference(this.cardRef(card));
  }

  protected cardImg(card: OpenedCard): string {
    return cardImageUrl(this.cardRef(card), cardLocale());
  }

  protected cardOf(card: OpenedCard): Card {
    const ref = this.cardRef(card);
    return this.hydratedCards()[ref] ?? { reference: ref, name: card.name };
  }

  protected cardZoomLabel(card: OpenedCard): string {
    const name = card.name || this.cardRef(card);
    return $localize`:@@ui.cardTile.zoom:Agrandir ${name}:name:`;
  }

  protected zoomPulledCard(card: OpenedCard, all: readonly OpenedCard[]): void {
    const target = this.cardOf(card);
    const siblings = all.length > 1 ? { cards: all.map((c) => this.cardOf(c)) } : undefined;
    openCardZoom(this.overlay, { card: target, siblings });
  }

  private pruneEmptiedBoosters(): void {
    this.boosters.update((prev) => prev.filter((b) => b.quantity > 0));
  }

  private seedCards(cards: readonly OpenedCard[]): void {
    this.hydratedCards.update((prev) => {
      const next = { ...prev };
      for (const c of cards) {
        const ref = this.cardRef(c);
        if (ref && !next[ref]) next[ref] = { reference: ref, name: c.name };
      }
      return next;
    });
  }

  private async hydrateUniqueCards(cards: readonly OpenedCard[], token = this.loadToken): Promise<void> {
    const uniqueBase = cards
      .filter((c) => this.isUnique(c))
      .map((c) => this.cardOf(c));
    if (!uniqueBase.length) return;
    try {
      const faces = await firstValueFrom(this.catalog.uniqueFaces(uniqueBase));
      if (token !== this.loadToken || this.destroyRef.destroyed || !faces.size) return;
      this.hydratedCards.update((prev) => {
        const next = { ...prev };
        for (const [ref, full] of faces) {
          next[ref] = mergeUniqueFace(next[ref] ?? { reference: ref }, full);
        }
        return next;
      });
    } catch {
      // Unique face hydration is progressive; minimal unique illustration already renders.
    }
  }

  private extractErrorMessage(err: unknown, fallback: string): string {
    const extracted = extractApiError(err, '');
    if (extracted) return extracted;
    if (err instanceof HttpErrorResponse && err.error && typeof err.error === 'object') {
      const obj = err.error as Record<string, unknown>;
      for (const key of ['message', 'detail', 'title']) {
        const val = obj[key];
        if (typeof val === 'string' && val.trim()) return val.trim();
      }
    }
    return fallback;
  }
}
