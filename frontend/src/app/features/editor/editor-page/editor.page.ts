import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, signal, untracked } from '@angular/core';
import { _getFocusedElementPierceShadowDom } from '@angular/cdk/platform';
import { LocationStrategy } from '@angular/common';
import { CdkMenu, CdkMenuItem, CdkMenuTrigger } from '@angular/cdk/menu';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink, type RouterStateSnapshot } from '@angular/router';
import { finalize, firstValueFrom, map } from 'rxjs';
import { AuthSession } from '../../../core/host/auth-session';
import { PageTitle } from '../../../core/host/page-title';
import type { DeckImageSource } from '../../shared/domain/deck-image';
import { printKey } from '../../shared/domain/deck-prints';
import { DeckStore, displayName } from '../../shared/domain/deck-store';
import { GuestDeckService } from '../../shared/domain/guest-deck.service';
import { formatInfo } from '../../shared/domain/formats';
import { cardCount } from '../../shared/domain/format-rules';
import { AcButton, AcIconButton, MENU_POSITIONS } from '../../../ui/buttons';
import { AcSegmented, AcSwitch } from '../../../ui/fields';
import { AcIcon } from '../../../ui/icon';
import { AcDrawerHandle, AcDrawerState, AcDrawerTab, AcSkeleton, AcToast } from '../../../ui/containers';
import { storedFlag } from '../../../core/stored-flag';
import type { Card } from '../../shared/domain/models';
import { AcCardArt, AcRarityLimits, AcSaveStatus, rarityBadgeItems } from '../../../ui/metier';
import { AcBreakpointService } from '../../../ui/layout.services';
import { AcAppBar, AcBackButton, AcBottomNav, type AcBottomNavItem } from '../../../ui/nav';
import { AcOverlayService } from '../../../ui/overlay';
import { openConfirm } from '../../shared/confirm/confirm.overlay';
import { openDeckSettings } from '../../shared/deck-settings/deck-settings.overlay';
import { openHeroPicker } from '../../shared/hero-picker/hero-picker.overlay';
import { openHeroZoom } from '../../shared/card-zoom/card-zoom.overlay';
import { openDeckOverview } from '../deck-overview/deck-overview.overlay';
import { EditorAltArts, confirmAltArtDefaults } from '../editor-alt-arts';
import { CardSearchStore } from '../../search/card-search.store';
import { CardSearch } from '../../search/card-search/card-search';
import { DECK_ALT_ARTS } from '../../deck/deck-alt-arts';
import { DeckListView } from '../../deck/deck-list-view/deck-list-view';
import { DeckPanel } from '../deck-panel/deck-panel';
import { DeckPreview } from '../../deck/deck-preview/deck-preview';
import { HandSkeleton } from '../../shared/hand-skeleton/hand-skeleton';
import { TestHand } from '../../deck/test-hand/test-hand';
import { HandStats } from '../../deck/hand-stats/hand-stats';
import { HandCalculators } from '../../deck/hand-calculators/hand-calculators';
import { editorLegality, openEditorLegality } from '../../deck/deck-legality';
import { DeckBar } from '../../deck/deck-bar/deck-bar';
import { DeckBoard } from '../../deck/deck-board/deck-board';
import { deckImageBusyMessage, runDeckImageAction, type DeckImageAction } from '../../deck/deck-image-actions';
import { confirmDeleteDeck, copyDecklist, deckImageSourceFor, toggleDeckArchived } from '../../deck/deck-actions';
import { ArchivedDeckBanner } from '../../deck/archived-deck-banner/archived-deck-banner';
import { openDuplicateDeck } from '../../deck/duplicate-deck/duplicate-deck.overlay';
import { openTokenArts } from '../token-arts/token-arts.overlay';
import { openShareDeck } from '../../deck/share-deck/share-deck.overlay';
import { deckShareUrl } from '../../deck/deck-page/share-url';
import { openSignInToShare } from '../sign-in-to-share/sign-in-to-share.overlay';
import { rememberShareAfterSignIn, takeShareAfterSignIn } from '../share-after-sign-in';

export type EditorView = 'search' | 'apercu' | 'deck' | 'main';
/** « Partager » saves the deck first, so the link shows the latest changes. */
export type EditorAction = 'share';

/** Fallback route titles per editor view when the deck fails to load. */
const VIEW_TITLES: Record<EditorView, () => string> = {
  search: () => $localize`:@@title.editor:Modifier le deck`,
  apercu: () => $localize`:@@title.preview:Aperçu du deck`,
  deck: () => $localize`:@@title.myDeck:Mon deck`,
  main: () => $localize`:@@title.editorHand:Main de départ`,
};

/** Backward-compatible view of `DeckStore.lastChange` including optional WND-032 fields. */
interface LastChangeDetail {
  card: Card;
  quantity: number;
  delta: number;
  familyDelta?: number;
  previousPins?: readonly string[];
}

/** Post-duplicate notice handoff across sibling-route teardown (e.g. `/edit` → `/edit/apercu`) and same-route reuse. */
let pendingEditorNotice: { deckId: string; message: string } | null = null;

@Component({
  selector: 'app-editor-page',
  providers: [CardSearchStore, EditorAltArts, { provide: DECK_ALT_ARTS, useExisting: EditorAltArts }],
  imports: [
    AcSwitch,
    AcToast,
    AcDrawerHandle,
    AcDrawerTab,
    RouterLink,
    AcAppBar,
    AcBackButton,
    AcBottomNav,
    ArchivedDeckBanner,
    CdkMenu,
    CdkMenuItem,
    CdkMenuTrigger,
    DeckBar,
    DeckBoard,
    AcSegmented,
    AcButton,
    AcIconButton,
    AcIcon,
    AcSaveStatus,
    AcCardArt,
    AcRarityLimits,
    CardSearch,
    DeckPanel,
    DeckPreview,
    TestHand,
    HandStats,
    HandCalculators,
    DeckListView,
    HandSkeleton,
    AcSkeleton,
  ],
  host: {
    '(window:beforeunload)': 'beforeUnload($event)',
    '(window:pagehide)': 'pageHidden()',
    '(document:visibilitychange)': 'visibilityChange()',
  },
  templateUrl: './editor.page.html',
  styleUrl: './editor.page.scss',
})
export class EditorPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly overlay = inject(AcOverlayService);
  private readonly locationStrategy = inject(LocationStrategy);
  protected readonly auth = inject(AuthSession);
  private readonly guestDecks = inject(GuestDeckService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly bp = inject(AcBreakpointService);
  protected readonly deck = inject(DeckStore);
  protected readonly altArts = inject(EditorAltArts);
  private readonly injector = inject(Injector);
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id') ?? '')), { initialValue: '' });
  protected readonly view = toSignal(this.route.data.pipe(map((d) => (d['view'] as EditorView) ?? 'search')), {
    initialValue: 'search' as EditorView,
  });
  protected readonly labels = {
    deck: $localize`:@@editor.deck:Deck`,
    myDeck: $localize`:@@title.myDeck:Mon deck`,
    public: $localize`:@@editor.public:Public`,
    private: $localize`:@@editor.private:Privé`,
    share: $localize`:@@editor.share:Partager`,
    saving: $localize`:@@editor.savingFirst:Enregistrement…`,
    saved: $localize`:@@editor.share.saved:Deck enregistré : le lien affiche la dernière version.`,
    savedToAccount: $localize`:@@editor.share.savedToAccount:Deck enregistré sur votre compte : vous pouvez le partager.`,
    more: $localize`:@@editor.moreActions:Plus d’actions`,
    imageBusy: deckImageBusyMessage(),
    loading: $localize`:@@deck.page.loading:Chargement du deck…`,
  };
  /** The « ⋯ » menu: placed as the split buttons' menus. */
  protected readonly menuPositions = MENU_POSITIONS;
  protected readonly modeOptions = [
    { value: 'search' as const, label: $localize`:@@editor.search:Recherche`, icon: 'search' as const },
    { value: 'apercu' as const, label: $localize`:@@editor.preview:Aperçu`, icon: 'eye' as const },
    { value: 'main' as const, label: $localize`:@@editor.hand:Main de départ`, icon: 'hand' as const },
  ];
  protected readonly formatLabel = computed(() => formatInfo(this.deck.format()).label);
  /** From 768 px: the deck panel can be hidden (a tab on the page edge brings it back), remembered in this browser. */
  protected readonly deckOpen = storedFlag('rebuilder.editor.deckOpen', true);
  protected readonly legality = computed(() => editorLegality(this.deck));
  protected readonly legal = computed(() => this.legality().state === 'legal');
  /** Mini curve of the reduced bar: the cost of the last card added. */
  protected readonly highlight = computed(() => {
    const change = this.deck.lastChange();
    return change && change.delta > 0 ? Math.min(6, Math.max(0, (change.card.mainCost ?? 1) - 1)) : null;
  });
  /** The deck's image (« Copier en image »), once the deck is loaded. */
  protected readonly imageSource = computed(() => {
    const id = this.deck.deckId();
    return id && !this.deck.loading() ? deckImageSourceFor(id, this.guestDecks) : null;
  });
  /** Flushes pending guest edits synchronously before building the `DeckImageSource` payload. */
  protected readonly resolveImageSource = (): DeckImageSource | null => {
    const id = this.deck.deckId();
    if (!id || this.deck.loading()) return null;
    if (this.deck.isGuest()) this.deck.flush();
    return deckImageSourceFor(id, this.guestDecks);
  };
  /** Returns a save promise for dirty/saving server decks so `runDeckImageAction` chains it without losing Safari's user gesture. */
  protected readonly prepareImageSave = (): Promise<boolean> | null => {
    if (this.deck.isGuest() || !this.deck.editable()) return null;
    if (!this.deck.dirty() && !this.deck.saving() && !this.deck.saveError()) return null;
    return firstValueFrom(this.deck.saveNow(), { defaultValue: false });
  };
  protected readonly imageBusy = signal(false);
  protected readonly deckTabLabel = computed(() => {
    const count = this.deck.total();
    if (this.legal()) {
      if (count === 0) return $localize`:@@editor.showDeckLegalZero:Afficher le deck : 0 carte, valide`;
      return count === 1
        ? $localize`:@@editor.showDeckLegalOne:Afficher le deck : 1 carte, valide`
        : $localize`:@@editor.showDeckLegal:Afficher le deck : ${count}:count: cartes, valide`;
    }
    if (count === 0) return $localize`:@@editor.showDeckIssuesZero:Afficher le deck : 0 carte, à corriger`;
    return count === 1
      ? $localize`:@@editor.showDeckIssuesOne:Afficher le deck : 1 carte, à corriger`
      : $localize`:@@editor.showDeckIssues:Afficher le deck : ${count}:count: cartes, à corriger`;
  });
  /** Hides or shows the deck panel, with its motion; the focus moves to the control that undoes it. */
  private readonly drawerFocus = (open: boolean) =>
    afterNextRender(() => this.el.querySelector<HTMLElement>(open ? '.panel > .ac-drawer-handle' : '.deck-tab')?.focus(), {
      injector: this.injector,
    });
  private readonly searchDrawer = new AcDrawerState(this.deckOpen, 'end', this.drawerFocus, this.destroyRef);
  /** « Aperçu » shows the whole deck already: the panel starts hidden there, behind its tab. */
  private readonly apercuDrawer = new AcDrawerState(signal(false), 'end', this.drawerFocus, this.destroyRef);
  protected readonly deckDrawer = computed(() => (this.effectiveView() === 'apercu' ? this.apercuDrawer : this.searchDrawer));
  protected readonly subtitle = computed(() => `${this.formatLabel()} · ${this.deck.isPublic() ? this.labels.public : this.labels.private}`);
  /**
   * Phones, search and « Aperçu » views of an editable deck: the app bar takes the hero (« Choisir un héros ») and, as its title, the deck
   * name over the rarities against the format's caps (« Résumé du deck »), what the deck bar shows from 768 px.
   */
  protected readonly deckAppBar = computed(() => this.deckTitleView() && this.deck.editable() && !this.deck.loadError());
  protected readonly heroButtonLabel = computed(() => {
    const name = this.deck.hero()?.name;
    return name ? $localize`:@@editor.changeHeroOf:Changer de héros (${name}:name:)` : $localize`:@@ui.deckSummary.changeHero:Changer de héros`;
  });
  protected readonly heroZoomLabel = computed(() => {
    const name = this.deck.hero()?.name;
    return name ? $localize`:@@ui.cardTile.zoom:Agrandir ${name}:name:` : this.heroButtonLabel();
  });
  /** Phones, search and « Aperçu » views: the app bar shows the deck title (`deckAppBar`) once the deck is the user's. */
  protected readonly deckTitleView = computed(() => this.bp.compact() && (this.view() === 'search' || this.view() === 'apercu'));
  /**
   * Phones: the app bar's title is not known yet (the deck opens; search and « Aperçu »: until its owner is known, which
   * picks the deck title or the plain one). Its skeleton meanwhile, in the final layout, not a « Chargement du deck… »
   * title then another layout.
   */
  protected readonly appBarPending = computed(
    () => !this.deck.loadError() && this.view() !== 'deck' && (this.deckTitleView() ? this.deck.owned() === null : this.deck.opening()),
  );
  /** The button's name replaces its content: it carries the rarities too, as the badges' labels. */
  /** With the deck title (`deckAppBar`) or its skeleton, the app bar's own title and subtitle are left empty. */
  protected readonly appBarTitle = computed(() => {
    if (this.deckAppBar() || this.appBarPending()) return '';
    return this.view() === 'deck' ? this.labels.myDeck : this.deck.name() || this.labels.deck;
  });
  protected readonly appBarSubtitle = computed(() => (this.deckAppBar() || this.appBarPending() || this.view() === 'deck' ? '' : this.subtitle()));
  protected readonly overviewLabel = computed(() =>
    [
      $localize`:@@editor.overviewOf:Résumé du deck ${this.deck.name()}:name:`,
      ...rarityBadgeItems(this.deck.rarityLimits(), this.deck.stats().rarity).map((r) => r.label),
    ].join(', '),
  );
  protected readonly effectiveView = computed<EditorView>(() => (this.view() === 'deck' && !this.bp.compact() ? 'search' : this.view()));
  protected readonly base = computed(() => `/pages/decks/${encodeURIComponent(this.id())}/edit`);
  /** The Deck tab's bubble: the total over the format's minimum (its maximum once over it), red outside them. */
  private readonly totalBadge = computed(() => {
    const { total, bound, outside } = cardCount(this.deck.total(), this.deck.rules());
    return { value: bound === null ? total : `${total}/${bound}`, outside };
  });
  protected readonly navItems = computed<AcBottomNavItem[]>(() => [
    { route: this.base(), icon: 'search', label: $localize`:@@editor.search:Recherche` },
    { route: `${this.base()}/apercu`, icon: 'eye', label: $localize`:@@editor.preview:Aperçu` },
    {
      route: `${this.base()}/deck`,
      icon: 'layers',
      label: $localize`:@@editor.deck:Deck`,
      badge: this.deck.opening() ? undefined : this.totalBadge().value,
      badgeTone: this.totalBadge().outside ? 'danger' : editorLegality(this.deck).state === 'legal' ? 'success' : 'dark',
    },
    { route: `${this.base()}/main`, icon: 'hand', label: $localize`:@@editor.handShort:Main` },
  ]);
  /** The action waiting for the deck to be saved: its button shows the wait, both are disabled. */
  protected readonly waiting = signal<EditorAction | null>(null);
  /** True while migrating a guest deck to the signed-in account (`moveToAccount`) or saving before share: locks edits. */
  protected readonly migrating = computed(() => this.waiting() === 'share');
  /** Effective edit permission for editor controls (`DeckStore.editable()` gated on `!migrating()`). */
  protected readonly canEdit = computed(() => this.deck.editable() && !this.migrating());
  /** The action a failed save stopped: the error banner says « Réessayer » carries it on. */
  protected readonly stopped = signal<EditorAction | null>(null);
  protected readonly readonlyServerDeck = computed(() => !this.deck.loading() && !this.deck.loadError() && this.deck.owned() === false);
  private readonly archivingDeckId = signal<string | null>(null);
  protected readonly archiving = computed(() => this.archivingDeckId() === this.deck.deckId());
  protected readonly canArchive = computed(() => this.deck.owned() === true && !this.deck.isGuest());

  /** « Nom ×n » after a copy is added or removed, with « Annuler » restoring the previous count and pin state. */
  protected readonly toast = signal<{
    deckId: string | null;
    card: Card;
    name: string;
    quantity: number;
    delta: number;
    familyDelta?: number;
    prevPins: readonly string[];
  } | null>(null);
  protected readonly undoLabel = $localize`:@@editor.toast.undo:Annuler`;
  private toastTimer?: ReturnType<typeof setTimeout>;
  /** A message of the deck bar's actions (copied, image unavailable…), over the card toast. */
  protected readonly notice = signal<string | null>(null);
  private noticeTimer?: ReturnType<typeof setTimeout>;
  /** The change « Annuler » makes is not announced again. */
  private undone: unknown = null;
  private lastHandledChange: unknown = null;
  private lastPins: ReadonlyMap<string, readonly string[]> = new Map();
  private lastLoadedId: string | null = null;
  private destroyed = false;

  protected undo(card: Card, previous: number): void {
    clearTimeout(this.toastTimer);
    this.toastTimer = undefined;
    const current = this.toast();
    this.toast.set(null);
    if (!this.canEdit() || !current || this.deck.deckId() !== current.deckId) return;
    if (current.familyDelta !== undefined && Math.abs(current.familyDelta) > 1 && this.altArts.choiceFor(card.reference)) {
      this.altArts.setFamilyQuantity(card, Math.max(0, this.altArts.familyQuantity(card) - current.familyDelta));
    } else {
      this.deck.setQuantity(card, previous);
    }
    this.undone = this.deck.lastChange();
    this.lastHandledChange = this.undone;
    const nowPins = this.deck.pinsOf(card);
    const wantedPins = current.prevPins;
    if (nowPins.length !== wantedPins.length || nowPins.some((r, i) => r !== wantedPins[i])) {
      const choice = this.altArts.choiceFor(card.reference);
      const members = choice ? this.altArts.members(choice) : new Set([card.reference]);
      this.deck.pinPrints(card, choice, members, wantedPins);
    }
    this.lastPins = this.deck.pins();
  }

  constructor() {
    // A change made before this page (another deck) is not announced.
    this.deck.lastChange.set(null);
    this.lastPins = this.deck.pins();
    effect(() => {
      this.altArts.locked.set(this.migrating());
    });
    effect(() => {
      const change = this.deck.lastChange();
      const currentPins = this.deck.pins();
      untracked(() => {
        const prevPinsMap = this.lastPins;
        this.lastPins = currentPins;
        if (!change || change === this.undone || change === this.lastHandledChange) return;
        this.lastHandledChange = change;
        const detail: LastChangeDetail = change;
        const prevPins = [...(detail.previousPins ?? prevPinsMap.get(printKey(change.card.reference)) ?? [])];
        this.toast.set({
          ...change,
          familyDelta: detail.familyDelta,
          deckId: this.deck.deckId(),
          name: displayName(change.card),
          prevPins,
        });
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => this.toast.set(null), 2600);
      });
    });
    effect(() => {
      const id = this.id();
      if (!id) return;
      untracked(() => {
        if (this.lastLoadedId !== null && this.lastLoadedId !== id) {
          clearTimeout(this.toastTimer);
          this.toastTimer = undefined;
          this.toast.set(null);
          clearTimeout(this.noticeTimer);
          this.noticeTimer = undefined;
          this.notice.set(null);
          this.waiting.set(null);
          this.stopped.set(null);
          this.imageBusy.set(false);
          this.undone = null;
          this.lastHandledChange = null;
          this.deck.lastChange.set(null);
        }
        this.lastLoadedId = id;
        this.deck.load(id);
        this.lastPins = this.deck.pins();
        if (pendingEditorNotice?.deckId === id) {
          const msg = pendingEditorNotice.message;
          pendingEditorNotice = null;
          this.flash(msg);
        }
      });
    });
    // Mirror the deck's name as the document title, resetting to the route fallback on load error.
    const pageTitle = inject(PageTitle);
    effect(() => {
      const view = this.view();
      if (this.deck.loadError()) {
        pageTitle.set(VIEW_TITLES[view]());
        return;
      }
      const name = this.deck.deckId() === this.id() && !this.deck.loading() ? this.deck.name() : '';
      if (name) pageTitle.set(name);
    });
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      clearTimeout(this.toastTimer);
      clearTimeout(this.noticeTimer);
      this.deck.flush();
    });
    // Saved meanwhile (the next autosave): nothing is stopped any more.
    effect(() => {
      if (!this.deck.saveError()) untracked(() => this.stopped.set(null));
    });
    // Back from the site's login after « Partager » on a guest deck: the deck goes to the account, then the share window opens.
    effect(() => {
      const id = this.id();
      if (!GuestDeckService.isGuestId(id) || this.deck.deckId() !== id || this.deck.loadError()) return;
      if (!this.auth.isLoggedIn()) return;
      untracked(() => {
        if (takeShareAfterSignIn(id)) this.shareGuest();
      });
    });
  }

  /**
   * SPA route deactivation hook (invoked by the editor route guard with `nextState`).
   * Allows intra-editor transitions for the same `:id`; otherwise saves pending changes or prompts on failure.
   */
  canDeactivate(nextState?: RouterStateSnapshot): boolean | Promise<boolean> {
    const currentId = this.id();
    if (nextState && currentId && this.isSameDeckEditor(nextState.url, currentId)) return true;
    if (this.deck.loadError()) return true;
    if (this.waiting() === 'share' || this.deck.migrating()) return this.confirmLeave();
    if (!this.deck.editable()) return true;
    if (this.deck.isGuest()) {
      if (this.deck.dirty()) this.deck.flush();
      if (!this.deck.saveError() && !this.deck.dirty()) return true;
    }
    if (!this.deck.saveError() && !this.deck.dirty() && !this.deck.saving()) return true;
    return this.flushOrConfirmLeave();
  }

  private isSameDeckEditor(url: string, currentId: string): boolean {
    try {
      const tree = this.router.parseUrl(url);
      const segments = tree.root.children['primary']?.segments.map((s) => s.path) ?? [];
      return segments.length >= 4 && segments[0] === 'pages' && segments[1] === 'decks' && segments[2] === currentId && segments[3] === 'edit';
    } catch {
      return false;
    }
  }

  private async flushOrConfirmLeave(): Promise<boolean> {
    if (!this.deck.saveError() && (this.deck.dirty() || this.deck.saving())) {
      const saved = await firstValueFrom(this.deck.saveNow(), { defaultValue: false });
      if (saved) return true;
    }
    return this.confirmLeave();
  }

  private confirmLeave(): Promise<boolean> {
    return firstValueFrom(
      openConfirm(this.overlay, {
        title: $localize`:@@editor.leave.title:Quitter sans enregistrer ?`,
        message: $localize`:@@editor.leave.message:Vos dernières modifications n’ont pas été enregistrées et seront perdues.`,
        confirmLabel: $localize`:@@editor.leave.confirm:Quitter`,
        icon: 'circle-alert',
        danger: true,
      }),
      { defaultValue: false },
    );
  }

  /** « Partager »: saves the deck, then opens the share window. */
  protected act(action: EditorAction): void {
    // Before the deck is loaded, the share window would show the store's defaults (a public deck as private).
    if (this.waiting() || this.deck.loading()) return;
    if (action === 'share' && this.deck.isGuest()) {
      this.shareGuest();
      return;
    }
    if (action === 'share' && !this.deck.editable()) {
      this.openShare();
      return;
    }
    const targetId = this.deck.deckId();
    if (!targetId) return;
    this.stopped.set(null);
    this.waiting.set(action);
    // Left meanwhile: no navigation or share window on another deck/page.
    this.deck.saveNow().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((ok) => {
      if (this.deck.deckId() !== targetId) return;
      this.waiting.set(null);
      if (!ok) {
        this.stopped.set(action);
        return;
      }
      this.openShare(this.labels.saved);
    });
  }

  /** « Réessayer » of the error banner: the save again, then the action it stopped. */
  protected retry(): void {
    const action = this.stopped();
    if (action) this.act(action);
    else this.deck.retrySave();
  }

  /**
   * A guest deck has no link: signed out, « Connectez-vous pour partager » (then the site's login, back here); signed in,
   * the deck moves to the account (and leaves this device), then the share window opens on the account deck.
   */
  private shareGuest(): void {
    const id = this.deck.deckId();
    if (!id) return;
    if (!this.auth.isLoggedIn()) {
      openSignInToShare(this.overlay)
        .afterClosed.pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((signIn) => {
          if (!signIn) return;
          rememberShareAfterSignIn(id);
          this.auth.login();
        });
      return;
    }
    this.stopped.set(null);
    this.waiting.set('share');
    this.deck.moveToAccount().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((created) => {
      if (!created) {
        if (this.deck.deckId() !== id) return;
        this.waiting.set(null);
        this.stopped.set('share');
        return;
      }
      // User switched decks while moveToAccount() was in flight: do not reset waiting or hijack navigation.
      if (this.deck.deckId() !== created) return;
      const finishShare = () => {
        if (this.destroyed || this.deck.deckId() !== created) return;
        this.waiting.set(null);
        // Same view of the editor, on the account deck (explicit route array avoids raw substring replace).
        const view = this.view();
        const commands = view === 'search' ? ['/pages/decks', created, 'edit'] : ['/pages/decks', created, 'edit', view];
        void this.router.navigate(commands, { replaceUrl: true, queryParamsHandling: 'preserve' }).then((ok) => {
          if (!ok || this.destroyed || this.deck.deckId() !== created) return;
          if (this.deck.saveError()) {
            this.stopped.set('share');
            return;
          }
          this.openShare(this.labels.savedToAccount);
        });
      };
      if ((this.deck.dirty() || this.deck.saving()) && !this.deck.saveError()) {
        this.deck
          .saveNow()
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe((ok) => {
            if (this.deck.deckId() !== created) return;
            if (!ok) {
              this.waiting.set(null);
              this.stopped.set('share');
              return;
            }
            finishShare();
          });
        return;
      }
      finishShare();
    });
  }

  private openShare(saved?: string): void {
    const id = this.deck.deckId();
    if (!id) return;
    openShareDeck(this.overlay, {
      url: deckShareUrl(this.router, this.locationStrategy, id),
      privateOwned: this.deck.editable() && !this.deck.isPublic(),
      saved,
    });
  }

  protected setMode(mode: string | undefined): void {
    const commands = mode === 'apercu' || mode === 'main' ? ['/pages/decks', this.id(), 'edit', mode] : ['/pages/decks', this.id(), 'edit'];
    void this.router.navigate(commands);
  }

  protected flash(message: string): void {
    this.notice.set(message);
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => this.notice.set(null), 3200);
  }

  protected showLegality(): void {
    openEditorLegality(this.overlay, this.deck);
  }

  protected chooseTokenArts(): void {
    if (!this.canEdit()) return;
    openTokenArts(this.overlay);
  }

  protected applyAltArtDefaults(): void {
    if (!this.canEdit()) return;
    confirmAltArtDefaults(this.overlay, this.altArts)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((message) => {
        if (message) this.flash(message);
      });
  }

  /** The deck's image: copied, saved or opened (reduced bar: the button and its « ⋯ » menu). */
  protected async image(action: DeckImageAction): Promise<void> {
    if (this.imageBusy()) return;
    const source = this.resolveImageSource();
    if (!source) return;
    const pending = this.prepareImageSave();
    const busy = this.labels.imageBusy;
    this.imageBusy.set(true);
    clearTimeout(this.noticeTimer);
    this.notice.set(busy);
    const message = await runDeckImageAction(
      action,
      source,
      this.deck.name(),
      pending ? () => pending : undefined,
    );
    this.imageBusy.set(false);
    if (this.destroyed) return;
    if (message) this.flash(message);
    else if (this.notice() === busy) this.notice.set(null);
  }

  protected async copyList(): Promise<void> {
    this.flash(await copyDecklist(this.deck));
  }

  /** The copy is the user's: it opens in the editor. */
  protected duplicate(): void {
    openDuplicateDeck(this.overlay)
      .afterClosed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((id) => {
        if (!id) return;
        pendingEditorNotice = { deckId: id, message: $localize`:@@deck.page.duplicated:Deck dupliqué.` };
        void this.router.navigate(['/pages/decks', id, 'edit', 'apercu']).then(
          (ok) => {
            if (!ok && pendingEditorNotice?.deckId === id) pendingEditorNotice = null;
          },
          () => {
            if (pendingEditorNotice?.deckId === id) pendingEditorNotice = null;
          },
        );
      });
  }

  /** An archived deck (isDraft) is hidden in BGA only: it stays in « Mes decks » and stays shared. */
  protected toggleArchived(): void {
    const targetId = this.deck.deckId();
    if (!targetId || !this.canArchive() || this.archiving() || this.migrating()) return;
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
    if (!this.canEdit()) return;
    confirmDeleteDeck(this.overlay, this.deck)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => {
        if (result === true) void this.router.navigateByUrl('/pages/decks');
        else if (result) this.flash(result);
      });
  }

  protected openSettings(): void {
    if (!this.canEdit()) return;
    const targetId = this.deck.deckId();
    openDeckSettings(this.overlay, {
      name: this.deck.name(),
      description: this.deck.description(),
      hero: this.deck.hero(),
      format: this.deck.format(),
      isPublic: this.deck.isPublic(),
    })
      .afterClosed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((s) => {
        if (!s || !this.canEdit() || this.deck.deckId() !== targetId) return;
        this.deck.updateSettings({
          name: s.name,
          description: s.description,
          ...(s.heroChanged && s.hero ? { hero: s.hero } : {}),
          format: s.format,
          isPublic: s.isPublic,
        });
      });
  }

  /** The hero portrait: its card large, with « Changer de héros »; no hero yet, the hero picker straight away. */
  protected zoomHero(): void {
    const hero = this.deck.hero();
    if (hero) openHeroZoom(this.overlay, hero, this.canEdit() ? () => this.changeHero() : undefined);
    else if (this.canEdit()) this.changeHero();
  }

  /** The chip on the hero portrait: « Choisir un héros » alone, the other settings stay behind the settings button. */
  protected changeHero(): void {
    if (!this.canEdit()) return;
    openHeroPicker(this.overlay, this.deck.hero())
      .afterClosed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((hero) => {
        if (hero && this.canEdit()) this.deck.updateSettings({ hero });
      });
  }

  /** « Résumé du deck » (phones, from the app bar's title): it closes on the hero picker, the legality or the « Deck » view. */
  protected openOverview(): void {
    openDeckOverview(this.overlay)
      .afterClosed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((action) => {
        if (action === 'hero') this.changeHero();
        else if (action === 'legality') this.showLegality();
        else if (action === 'deck') void this.router.navigate(['/pages/decks', this.id(), 'edit', 'deck']);
      });
  }

  /**
   * Tab closed, reloaded, or a site link followed: pending changes go out as a `keepalive` request
   * (it outlives the page); the browser asks for confirmation only when they may still be lost.
   */
  protected beforeUnload(event: BeforeUnloadEvent): void {
    const isMigrating = this.migrating() || this.deck.migrating();
    if (!isMigrating && (!this.deck.editable() || !this.deck.leavePage())) return;
    event.preventDefault();
    // Older browsers show the dialog only when returnValue is set.
    event.returnValue = '';
  }

  /** Mobile browsers may skip `beforeunload`: `pagehide` and hiding the tab flush too. */
  protected pageHidden(): void {
    this.deck.flush({ keepalive: true });
  }

  protected visibilityChange(): void {
    if (document.visibilityState === 'hidden') this.deck.flush({ keepalive: true });
  }

  protected duplicateToGuest(): void {
    const id = this.deck.duplicateToGuest(this.deck.name());
    void this.router.navigate(['/pages/decks', id, 'edit', 'apercu']);
  }
}
