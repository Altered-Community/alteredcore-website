import { Component, DestroyRef, ElementRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { _getFocusedElementPierceShadowDom } from '@angular/cdk/platform';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { LocationStrategy, NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { finalize, firstValueFrom, map } from 'rxjs';
import { AuthSession } from '../../../core/host/auth-session';
import { PageTitle } from '../../../core/host/page-title';
import { factionSrc } from '../../../core/assets';
import { DeckStore } from '../../shared/domain/deck-store';
import { groupByCost } from '../../shared/domain/deck-view';
import { formatInfo } from '../../shared/domain/formats';
import { GuestDeckService } from '../../shared/domain/guest-deck.service';
import { AcButton, AcIconButton } from '../../../ui/buttons';
import { AcBadge, AcRaritySummary } from '../../../ui/chips';
import { AcCollapsible, AcSkeleton, AcToast } from '../../../ui/containers';
import { AcSegmented } from '../../../ui/fields';
import { AcIcon } from '../../../ui/icon';
import { AcBreakpointService } from '../../../ui/layout.services';
import { AcCardArt, AcDeckStats, factionName } from '../../../ui/metier';
import { AcAppBar, AcBackButton, AcBottomNav, AcTabs, type AcBottomNavItem } from '../../../ui/nav';
import { AcOverlayService } from '../../../ui/overlay';
import { DeckListView } from '../deck-list-view/deck-list-view';
import { DeckPreview } from '../deck-preview/deck-preview';
import { DecklistTable } from '../decklist-table/decklist-table';
import { DeckActionsSheet, type DeckActionsData, type DeckActionsResult } from '../deck-actions-sheet/deck-actions-sheet';
import { deckImageBusyMessage } from '../deck-image-actions';
import { confirmDeleteDeck, copyDecklist, deckImageSourceFor, toggleDeckArchived } from '../deck-actions';
import { ArchivedDeckBanner } from '../archived-deck-banner/archived-deck-banner';
import { DeckImageExport } from '../deck-image-export/deck-image-export';
import { DeckBar } from '../deck-bar/deck-bar';
import { DeckBoard } from '../deck-board/deck-board';
import { openDuplicateDeck } from '../duplicate-deck/duplicate-deck.overlay';
import { openLegalityDetails } from '../../shared/legality-details/legality-details.overlay';
import { openShareDeck } from '../share-deck/share-deck.overlay';
import { HandCalculators } from '../hand-calculators/hand-calculators';
import { HandStats } from '../hand-stats/hand-stats';
import { TestHand } from '../test-hand/test-hand';
import { deckShareUrl } from './share-url';
import { HandSkeleton } from '../../shared/hand-skeleton/hand-skeleton';

type DeckTab = 'cartes' | 'decklist' | 'description' | 'main';

/** Path of each tab under `/pages/decks/:id` (`cartes` is the deck page itself). */
const TAB_PATHS: Record<DeckTab, string | null> = { cartes: null, decklist: 'deck', description: 'description', main: 'main' };
/** Fallback route title per tab when the deck fails to load. */
const TAB_TITLES: Record<DeckTab, () => string> = {
  cartes: () => $localize`:@@title.deck:Deck`,
  decklist: () => $localize`:@@title.decklist:Deck — Decklist`,
  description: () => $localize`:@@title.deckDescription:Deck — Description`,
  main: () => $localize`:@@title.deckHand:Deck — Main de départ`,
};

/**
 * Consultation: Aperçu / Decklist / Description / Main de départ, read-only. From 768 px the deck bar (art, stats,
 * actions) sits above the tabs and « Aperçu » is the deck board; on phones, the summary and the bottom navigation.
 */
@Component({
  selector: 'app-deck-page',
  imports: [
    NgTemplateOutlet,
    AcBackButton,
    RouterLink,
    AcAppBar,
    AcBottomNav,
    AcTabs,
    AcSegmented,
    AcButton,
    AcIconButton,
    AcIcon,
    AcBadge,
    AcRaritySummary,
    AcCollapsible,
    AcDeckStats,
    AcCardArt,
    DeckPreview,
    DeckListView,
    DecklistTable,
    DeckImageExport,
    ArchivedDeckBanner,
    DeckBar,
    DeckBoard,
    TestHand,
    HandStats,
    HandCalculators,
    HandSkeleton,
    AcSkeleton,
    AcToast,
  ],
  templateUrl: './deck.page.html',
  styleUrl: './deck.page.scss',
})
export class DeckPage {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly overlay = inject(AcOverlayService);
  private readonly locationStrategy = inject(LocationStrategy);
  private readonly guestDecks = inject(GuestDeckService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly auth = inject(AuthSession);
  protected readonly deck = inject(DeckStore);
  protected readonly bp = inject(AcBreakpointService);

  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id') ?? '')), { initialValue: '' });
  protected readonly tab = toSignal(this.route.data.pipe(map((d) => (d['tab'] as DeckTab) ?? 'cartes')), {
    initialValue: 'cartes' as DeckTab,
  });
  protected readonly grouping = signal<'type' | 'cost'>('type');
  protected readonly statsOpen = signal(true);
  private readonly archivingDeckId = signal<string | null>(null);
  protected readonly archiving = computed(() => this.archivingDeckId() === this.deck.deckId());
  protected readonly toast = signal<string | null>(null);
  private toastTimer?: ReturnType<typeof setTimeout>;
  private sharing = false;
  private destroyed = false;

  protected readonly tabs = [
    { id: 'cartes', label: $localize`:@@deck.page.tabPreview:Aperçu` },
    { id: 'decklist', label: $localize`:@@deck.page.tabDecklist:Decklist` },
    { id: 'description', label: $localize`:@@deck.page.tabDescription:Description` },
    { id: 'main', label: $localize`:@@deck.page.tabHand:Main de départ` },
  ];
  protected readonly groupingOptions = [
    { value: 'type' as const, label: $localize`:@@deck.page.byType:Par type` },
    { value: 'cost' as const, label: $localize`:@@deck.page.byCost:Par coût` },
  ];
  protected readonly visibilityLabels = {
    public: $localize`:@@deck.page.public:Public`,
    private: $localize`:@@deck.page.private:Privé`,
  };
  protected readonly canArchive = computed(() => this.deck.owned() === true && !this.deck.isGuest());
  protected readonly moreLabel = computed(() => {
    if (!this.imageSource()) return $localize`:@@editor.moreActions:Plus d’actions`;
    if (this.canArchive()) return $localize`:@@deck.page.moreOwned:Plus d’actions (copier en image, copier la liste, dupliquer, archiver, supprimer)`;
    if (this.deck.owned()) return $localize`:@@deck.page.moreGuest:Plus d’actions (copier en image, copier la liste, dupliquer, supprimer)`;
    return $localize`:@@deck.page.more:Plus d’actions (copier en image, copier la liste, dupliquer)`;
  });
  protected readonly info = computed(() => formatInfo(this.deck.format()));
  protected readonly legality = this.deck.legality;
  protected readonly legal = computed(() => this.legality().state === 'legal');
  protected readonly groups = computed(() => (this.grouping() === 'type' ? this.deck.groups() : groupByCost(this.deck.lines())));
  protected readonly loadingLabel = $localize`:@@deck.page.loading:Chargement du deck…`;
  protected readonly navItems = computed<AcBottomNavItem[]>(() => {
    const id = encodeURIComponent(this.id());
    return [
      { route: `/pages/decks/${id}`, icon: 'eye', label: $localize`:@@deck.page.navPreview:Aperçu` },
      { route: `/pages/decks/${id}/deck`, icon: 'layers', label: $localize`:@@editor.deck:Deck`, badge: this.deck.opening() ? undefined : this.deck.total(), badgeTone: this.legal() ? 'success' : 'dark' },
      { route: `/pages/decks/${id}/description`, icon: 'text', label: $localize`:@@deck.page.navDescription:Infos` },
      { route: `/pages/decks/${id}/main`, icon: 'hand', label: $localize`:@@deck.page.navHand:Main` },
    ];
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      clearTimeout(this.toastTimer);
    });
    effect(() => {
      const id = this.id();
      if (id) untracked(() => this.deck.load(id));
    });
    // The deck's name as the page title (as on the site's deck page), over the route's « Deck ».
    const pageTitle = inject(PageTitle);
    effect(() => {
      const tab = this.tab();
      if (this.deck.error()) {
        pageTitle.set(TAB_TITLES[tab]());
        return;
      }
      const name = this.deck.deckId() === this.id() && !this.deck.loading() ? this.deck.name() : '';
      if (name) pageTitle.set(name);
    });
  }

  /** The deck's image (« Copier en image »). */
  protected readonly imageSource = computed(() => deckImageSourceFor(this.id(), this.guestDecks));

  protected readonly factionLogo = computed(() => factionSrc(this.deck.hero()?.faction));
  protected readonly factionLabel = computed(() => factionName(this.deck.hero()?.faction));

  protected setTab(id: string): void {
    const path = TAB_PATHS[id as DeckTab] ?? null;
    void this.router.navigate(path ? ['/pages/decks', this.id(), path] : ['/pages/decks', this.id()], { replaceUrl: true });
  }

  /** Illegal badge: failed rules and format errors. */
  protected showLegality(): void {
    openLegalityDetails(this.overlay, { format: this.info().label, legality: this.legality(), guest: this.deck.isGuest() });
  }

  /** Only shown for the user's own decks; someone else's deck can be duplicated instead. */
  protected edit(): void {
    if (this.deck.editable()) void this.router.navigate(['/pages/decks', this.id(), 'edit']);
  }

  protected async copyList(): Promise<void> {
    this.flash(await copyDecklist(this.deck));
  }

  /**
   * The share window (link, « Copier », QR code), as on the site's deck page; never the system share sheet. The user's
   * own private deck shows « Ce deck est privé » first (« Rendre public & partager »).
   */
  protected async share(): Promise<void> {
    const targetId = this.id();
    const url = GuestDeckService.isGuestId(targetId) ? '' : deckShareUrl(this.router, this.locationStrategy, targetId);
    if (!url) {
      this.flash($localize`:@@deck.page.guestShare:Deck invité : enregistré sur cet appareil uniquement. Copiez la liste pour le partager.`);
      return;
    }
    if (this.deck.editable() && (this.deck.dirty() || this.deck.saving() || this.deck.saveError())) {
      if (this.sharing) return;
      this.sharing = true;
      try {
        const ok = await firstValueFrom(this.deck.saveNow(), { defaultValue: false });
        if (this.destroyed || this.id() !== targetId) return;
        if (!ok) {
          this.flash(this.deck.saveError() || $localize`:@@deck.share.makePublicFailed:Impossible de rendre ce deck public.`);
          return;
        }
      } finally {
        this.sharing = false;
      }
    }
    const privateOwned = !this.deck.isPublic() && this.deck.owned() === true && this.deck.editable();
    openShareDeck(this.overlay, { url, privateOwned });
  }

  protected duplicate(): void {
    openDuplicateDeck(this.overlay)
      .afterClosed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((id) => {
        if (!id) return;
        // The copy is the user's: it opens in the editor, on « Aperçu ».
        void this.router.navigate(['/pages/decks', id, 'edit', 'apercu']);
      });
  }

  /** An archived deck (isDraft) is hidden in BGA only: it stays in « Mes decks » and stays shared. */
  protected toggleArchived(): void {
    const targetId = this.deck.deckId();
    if (!targetId || !this.canArchive() || this.archiving()) return;
    const focusWasInBanner = Boolean(_getFocusedElementPierceShadowDom()?.closest('app-archived-deck-banner'));
    this.archivingDeckId.set(targetId);
    toggleDeckArchived(this.deck)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          if (this.archivingDeckId() === targetId) this.archivingDeckId.set(null);
        }),
      )
      .subscribe(({ ok, archived, message }) => {
        if (this.deck.deckId() !== targetId) return;
        this.flash(message);
        if (ok && !archived && focusWasInBanner) {
          const fallback = this.el.querySelector<HTMLElement>('h1, .main');
          if (fallback) {
            if (!fallback.hasAttribute('tabindex')) fallback.setAttribute('tabindex', '-1');
            fallback.focus();
          }
        }
      });
  }

  protected remove(): void {
    confirmDeleteDeck(this.overlay, this.deck)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => {
        if (result === true) void this.router.navigateByUrl('/pages/decks');
        else if (result) this.flash(result);
      });
  }

  protected more(): void {
    const owned = this.deck.owned() === true;
    const data: DeckActionsData = {
      canDelete: owned,
      archived: this.canArchive() ? this.deck.isDraft() === true : null,
      image: this.imageSource(),
      name: this.deck.name(),
    };
    this.overlay
      .open<DeckActionsSheet, DeckActionsResult>(DeckActionsSheet, { title: $localize`:@@deck.play.actions:Actions`, width: 400, data })
      .afterClosed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((a) => {
        if (a === 'copy') void this.copyList();
        if (a === 'duplicate') this.duplicate();
        if (a === 'delete') this.remove();
        if (a === 'archive') this.toggleArchived();
        if (a !== null && typeof a === 'object') void this.imageDone(a.image);
      });
  }

  /** An image action of the sheet: « Génération… » until the image is there. */
  private async imageDone(image: Promise<string | null>): Promise<void> {
    const busy = deckImageBusyMessage();
    clearTimeout(this.toastTimer);
    this.toast.set(busy);
    const message = await image;
    if (this.destroyed) return;
    if (message) this.flash(message);
    else if (this.toast() === busy) this.toast.set(null);
  }

  protected flash(message: string): void {
    this.toast.set(message);
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toast.set(null), 3200);
  }
}
