import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, ElementRef, computed, effect, inject, linkedSignal, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { cardLocale } from '../../../core/i18n/locale.service';
import { canRank, preferenceSlots, withRanks } from '../domain/alt-art-defaults';
import { cardImageUrl, isUniqueReference } from '../domain/card-art';
import { CardCatalogService } from '../domain/card-catalog.service';
import { cardNeedsHydration, mergeCardFace } from '../domain/deck-view';
import type { Card } from '../domain/models';
import { isFoilerReference, localizedText, type DeckHero } from '../domain/models';
import { OwnershipApiService, familyKey, formatAltArtConflict, type AltArtChoice } from '../domain/ownership-api.service';
import { ALT_ART_PICKER_OPENER, type AltArtPickerData } from '../domain/alt-art-picker.token';
import { AcButton, AcIconButton, AcStepper } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';
import { AcCardTile } from '../../../ui/metier';
import { copyPngBlobToClipboard } from '../../../ui/metier/unique-card/unique-snapshot';
import { AcOverlayRef, AcOverlayService } from '../../../ui/overlay';

export interface CardZoomData {
  card: Card;
  /**
   * Editor: copies in the deck, changed from the window (as the site's deck builder lightbox); card browser: copies in the
   * physical collection (`in: 'collection'`).
   */
  quantity?: { value: number; max: number; change: (quantity: number) => void; in?: 'deck' | 'collection' };
  /** Editor, a card with several illustrations: « Choisir les illustrations » opens its brush in place of this window. */
  illustrations?: AltArtPickerData;
  /** Editor, the deck's hero: « Changer de héros » opens the hero picker in place of this window. */
  changeHero?: () => void;
  /**
   * The cards around this one, in the order the screen shows them: « Précédente » / « Suivante » and the ← / → keys
   * walk through them. `controls` gives the editor controls (copies, brush) of the card reached.
   */
  siblings?: {
    cards: readonly Card[];
    controls?: (card: Card) => Pick<CardZoomData, 'quantity' | 'illustrations'>;
  };
}

/** A navigation arrow and its gap, in px (the largest control, touch density). */
const ARROW_WIDTH = 56;
/** Horizontal clearance for 3D tilt overshoot when no arrows flank the card (matches `--ac-space-6`). */
const TILT_PAD_X = 24;
const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

interface TiltState {
  x: string;
  y: string;
  px: string;
  py: string;
  opacity: string;
}

const REST_TILT: TiltState = {
  x: '0deg',
  y: '0deg',
  px: '50%',
  py: '50%',
  opacity: '0',
};

/** A card shown large, with a link to its sheet on the site (the site's card lightbox); in the editor, its copies. */
@Component({
  selector: 'app-card-zoom',
  imports: [RouterLink, AcCardTile, AcStepper, AcButton, AcIconButton, AcIcon],
  host: { class: 'ac-overlay-content', '(document:keydown)': 'onKey($event)' },
  templateUrl: './card-zoom.overlay.html',
  styleUrl: './card-zoom.overlay.scss',
})
export class CardZoomOverlay {
  private readonly ref = inject<AcOverlayRef<void, CardZoomData>>(AcOverlayRef);
  private readonly overlay = inject(AcOverlayService);
  private readonly doc = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly auth = inject(AuthService, { optional: true });
  private readonly ownershipApi = inject(OwnershipApiService, { optional: true });
  private readonly catalog = inject(CardCatalogService, { optional: true });
  private readonly openAltArtPicker = inject(ALT_ART_PICKER_OPENER, { optional: true });
  private readonly features = inject(FeatureAccess, { optional: true });
  protected readonly cardDetailAvailable = computed(() => this.features?.isPageVisible('card') ?? true);
  private readonly initial = this.ref.data;
  private readonly cards = this.initial.siblings?.cards ?? [];
  /** Position of the card shown among `cards`; -1 when the card is not in the list (no navigation). */
  protected readonly index = signal(this.cards.findIndex((c) => c.reference === this.initial.card.reference));
  protected readonly navigable = this.index() >= 0 && this.cards.length > 1;
  protected readonly total = this.cards.length;
  protected readonly data = computed<CardZoomData>(() => {
    const i = this.index();
    if (i < 0) return this.initial;
    const card = this.cards[i];
    const fresh = this.initial.siblings?.controls?.(card);
    if (card.reference === this.initial.card.reference) {
      return fresh ? { ...this.initial, ...fresh } : this.initial;
    }
    return { card, ...fresh };
  });
  protected readonly quantity = linkedSignal(() => this.data().quantity?.value ?? 0);
  private readonly currentCardRef = computed(() => this.data().card.reference);
  private readonly hydratedCards = signal<ReadonlyMap<string, Card>>(new Map());
  protected readonly displayedCard = computed<Card>(() => {
    const raw = this.data().card;
    const full = this.hydratedCards().get(raw.reference.trim().toUpperCase());
    return full && cardNeedsHydration(raw) ? mergeCardFace(raw, full) : raw;
  });
  private readonly hasEditorBrush = computed(() => !!this.data().illustrations);
  private readonly cardTile = viewChild(AcCardTile);
  private readonly altArtsList = viewChild<ElementRef<HTMLUListElement>>('altArtsList');
  protected readonly altArtsScroll = signal({ overflow: false, left: false, right: false });
  private lastAltArtCardRef = '';
  protected readonly copyImageBusy = signal(false);
  protected readonly copyImageStatus = signal<'idle' | 'copied' | 'error'>('idle');
  private copyStatusTimer?: ReturnType<typeof setTimeout>;
  protected readonly name = computed(() => localizedText(this.displayedCard().name, cardLocale()) || this.displayedCard().reference);
  protected readonly isUnique = computed(() => isUniqueReference(this.data().card.reference));
  protected readonly tilt = signal<TiltState>(REST_TILT);

  // Ownership default alt-art strip (shown outside the editor when signed in and the card has multiple prints).
  private readonly altArtChoice = signal<AltArtChoice | null>(null);
  private savedAltArtRanks: readonly string[] = [];
  /** Per-family queued preference saves so pending clicks finish even after sibling navigation or close. */
  private readonly altArtSaves = new Map<
    string,
    { saving: boolean; family: AltArtChoice['family']; pendingRefs: string[] | null }
  >();
  private altArtGeneration = 0;
  protected readonly altArtError = signal<string | null>(null);

  protected readonly altArtSingleSlot = computed(() => {
    const choice = this.altArtChoice();
    return !!choice && this.currentSlots(choice).length === 1;
  });

  protected readonly altArtItems = computed(() => {
    const choice = this.altArtChoice();
    if (!choice || choice.options.options.length < 2) return [];
    const activeRanks = this.currentSlots(choice);
    const singleSlot = activeRanks.length === 1;
    return choice.options.options.map((o, i) => {
      const label = printLabel(i + 1);
      return {
        reference: o.reference,
        src: cardImageUrl(o.reference, cardLocale()),
        label,
        note: o.ownedQuantity === null ? unlimitedLabel() : o.ownedQuantity === 0 ? notOwnedLabel() : ownedCountLabel(o.ownedQuantity),
        unowned: o.ownedQuantity === 0,
        keysLabel: singleSlot ? label : keysGroupLabel(label),
        keys: activeRanks.map((r, k) => {
          const pressed = r === o.reference;
          return {
            rank: k,
            num: k + 1,
            single: singleSlot,
            text: singleSlot ? (pressed ? selectedLabel() : selectLabel()) : String(k + 1),
            label: singleSlot ? (pressed ? selectedLabel() : selectLabel()) : slotAriaLabel(k + 1),
            pressed,
            disabled: !pressed && !canRank(choice, activeRanks, k, o.reference),
          };
        }),
      };
    });
  });

  protected readonly labels = {
    previous: $localize`:@@cardZoom.previous:Carte précédente`,
    next: $localize`:@@cardZoom.next:Carte suivante`,
    altArtsPrev: $localize`:@@cardZoom.altArts.previous:Illustrations précédentes`,
    altArtsNext: $localize`:@@cardZoom.altArts.next:Illustrations suivantes`,
  };
  /** The site's card sheet (`/pages/card`, feature cards). */
  protected readonly detailQuery = computed(() => ({
    ref: this.data().card.reference,
    card_lang: cardLocale(),
  }));

  private readonly prefersReducedMotion = (): boolean =>
    this.doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  constructor() {
    // Device orientation tilt on touch phones without a pointer.
    const win = this.doc.defaultView;
    let rafId: number | null = null;
    let pendingTilt: TiltState | null = null;
    const onOrientation = (event: DeviceOrientationEvent): void => {
      if (this.prefersReducedMotion() || event.beta === null || event.gamma === null) return;
      const x = clamp(event.beta - 45, -18, 18);
      const y = clamp(event.gamma, -18, 18);
      const px = ((y + 18) / 36) * 100;
      const py = ((x + 18) / 36) * 100;
      pendingTilt = {
        x: `${x}deg`,
        y: `${-y}deg`,
        px: `${px}%`,
        py: `${py}%`,
        opacity: '1',
      };
      if (rafId !== null || !win) return;
      rafId = win.requestAnimationFrame(() => {
        rafId = null;
        if (pendingTilt) {
          this.tilt.set(pendingTilt);
          pendingTilt = null;
        }
      });
    };
    win?.addEventListener('deviceorientation', onOrientation, { passive: true });
    this.destroyRef.onDestroy(() => {
      win?.removeEventListener('deviceorientation', onOrientation);
      if (rafId !== null) {
        win?.cancelAnimationFrame(rafId);
        rafId = null;
      }
      pendingTilt = null;
      this.altArtGeneration++;
      clearTimeout(this.copyStatusTimer);
    });

    // Keep accessible dialog title synchronized across sibling navigation.
    effect(() => {
      this.ref.title.set(this.name());
    });

    // Hydrate incomplete card payloads (e.g. non-uniques missing effects/metadata when opened from ownership, deck vote, or stale decks).
    effect((onCleanup) => {
      const card = this.data().card;
      const api = this.catalog;
      if (!api || (!api.baseUrl && !api.cardApiBaseUrl) || !card.reference || !cardNeedsHydration(card)) return;
      const key = card.reference.trim().toUpperCase();
      if (untracked(() => this.hydratedCards().has(key))) return;
      const sub = api.hydrateCards([card]).subscribe((map) => {
        const hit = map.get(card.reference) ?? map.get(key);
        if (!hit) return;
        this.hydratedCards.update((prev) => {
          const next = new Map(prev);
          next.set(key, hit);
          return next;
        });
      });
      onCleanup(() => sub.unsubscribe());
    });

    // Load single-family Ownership default alt arts for browse lightboxes when signed in.
    // Track primitive `currentCardRef` and `hasEditorBrush` so quantity +/- clicks do not reload the strip.
    effect((onCleanup) => {
      const cardRef = this.currentCardRef();
      const hasEditorBrush = this.hasEditorBrush();
      const loggedIn = this.auth?.isLoggedIn() ?? false;
      const ownActive = this.features?.canUse('ownership', 'ownership') ?? false;
      const api = this.ownershipApi;

      untracked(() => {
        this.altArtGeneration++;
        this.altArtChoice.set(null);
        this.savedAltArtRanks = [];
        this.altArtError.set(null);
        pendingTilt = null;
        this.tilt.set(REST_TILT);
        this.copyImageStatus.set('idle');
      });

      if (hasEditorBrush || !loggedIn || !ownActive || !api?.baseUrl || !cardRef || isUniqueReference(cardRef) || isFoilerReference(cardRef)) return;

      const gen = this.altArtGeneration;
      const sub = api.altArtChoices([cardRef]).subscribe({
        next: (map) => {
          if (gen !== this.altArtGeneration) return;
          const hit = map[cardRef];
          if (!hit || hit.options.options.length < 2) return;
          const pending = this.altArtSaves.get(familyKey(hit.family))?.pendingRefs;
          this.savedAltArtRanks = this.currentSlots(hit);
          this.altArtChoice.set(pending ? withRanks(hit, pending) : hit);
        },
        error: () => undefined,
      });
      onCleanup(() => sub.unsubscribe());
    });

    // Track horizontal overflow of the alt-art strip so fade masks and scroll buttons show only when needed.
    effect((onCleanup) => {
      const el = this.altArtsList()?.nativeElement;
      const cardRef = this.currentCardRef();
      const count = this.altArtItems().length;
      if (!el || count === 0) {
        this.altArtsScroll.set({ overflow: false, left: false, right: false });
        return;
      }
      if (cardRef !== this.lastAltArtCardRef) {
        this.lastAltArtCardRef = cardRef;
        el.scrollLeft = 0;
      }
      untracked(() => this.syncAltArtsScroll());
      const frameId = win ? win.requestAnimationFrame(() => this.syncAltArtsScroll()) : null;
      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => this.syncAltArtsScroll()) : null;
      ro?.observe(el);
      onCleanup(() => {
        if (frameId !== null) win?.cancelAnimationFrame(frameId);
        ro?.disconnect();
      });
    });
  }

  protected onStagePointerMove(event: PointerEvent): void {
    if (this.prefersReducedMotion()) return;
    const el = event.currentTarget;
    if (!(el instanceof HTMLElement)) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const px = clamp(((event.clientX - rect.left) / rect.width) * 100, 0, 100);
    const py = clamp(((event.clientY - rect.top) / rect.height) * 100, 0, 100);
    this.tilt.set({
      x: `${(py - 50) / 3.5}deg`,
      y: `${-((px - 50) / 3.5)}deg`,
      px: `${px}%`,
      py: `${py}%`,
      opacity: '1',
    });
  }

  protected onStagePointerLeave(): void {
    this.tilt.set(REST_TILT);
  }

  protected syncAltArtsScroll(): void {
    const el = this.altArtsList()?.nativeElement;
    if (!el) {
      this.altArtsScroll.set({ overflow: false, left: false, right: false });
      return;
    }
    const max = el.scrollWidth - el.clientWidth;
    const next = {
      overflow: max > 1,
      left: el.scrollLeft > 1,
      right: max > 1 && el.scrollLeft < max - 1,
    };
    const prev = this.altArtsScroll();
    if (prev.overflow !== next.overflow || prev.left !== next.left || prev.right !== next.right) {
      this.altArtsScroll.set(next);
    }
  }

  protected scrollAltArts(dir: 1 | -1): void {
    const el = this.altArtsList()?.nativeElement;
    if (!el) return;
    const step = Math.max(168, Math.round(el.clientWidth * 0.7));
    el.scrollBy({ left: dir * step, behavior: this.prefersReducedMotion() ? 'auto' : 'smooth' });
  }

  protected onAltArtsWheel(event: WheelEvent): void {
    const el = this.altArtsList()?.nativeElement;
    if (!el || el.scrollWidth <= el.clientWidth + 1) return;
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    const max = el.scrollWidth - el.clientWidth;
    if ((event.deltaY < 0 && el.scrollLeft <= 0) || (event.deltaY > 0 && el.scrollLeft >= max - 1)) return;
    event.preventDefault();
    el.scrollLeft += event.deltaY;
    this.syncAltArtsScroll();
  }

  protected chooseDefaultAltArt(reference: string, rank: number): void {
    const choice = this.altArtChoice();
    if (!choice || !this.ownershipApi) return;
    const slots = this.currentSlots(choice);
    if (slots[rank] === reference || !canRank(choice, slots, rank, reference)) return;
    const next = slots.map((r, k) => (k === rank ? reference : r));
    this.altArtError.set(null);
    this.altArtChoice.set(withRanks(choice, next));
    void this.enqueueAltArtSave(choice.family, next, this.altArtGeneration);
  }

  private currentSlots(choice: AltArtChoice): string[] {
    return preferenceSlots(choice);
  }

  private async enqueueAltArtSave(family: AltArtChoice['family'], refs: readonly string[], gen: number): Promise<void> {
    const api = this.ownershipApi;
    if (!api) return;
    const key = familyKey(family);
    const existing = this.altArtSaves.get(key);
    const state = existing ?? { saving: false, family, pendingRefs: null };
    state.family = family;
    state.pendingRefs = [...refs];
    this.altArtSaves.set(key, state);
    if (state.saving) return;
    state.saving = true;
    let lastErr: unknown = null;

    try {
      while (state.pendingRefs) {
        const toSend = state.pendingRefs;
        state.pendingRefs = null;
        try {
          await firstValueFrom(api.setAltArtPreference(state.family, toSend));
          if (gen === this.altArtGeneration) this.savedAltArtRanks = toSend;
          lastErr = null;
        } catch (err: unknown) {
          lastErr = err;
        }
      }
    } finally {
      state.saving = false;
      if (!state.pendingRefs) this.altArtSaves.delete(key);
    }

    if (lastErr !== null && gen === this.altArtGeneration) {
      const choice = this.altArtChoice();
      if (choice && this.savedAltArtRanks.length) {
        this.altArtChoice.set(withRanks(choice, this.savedAltArtRanks));
      }
      const conflict = formatAltArtConflict(lastErr);
      this.altArtError.set(conflict ? `${saveFailed()} ${conflict}` : saveFailed());
    }
  }

  protected setQuantity(n: number): void {
    this.quantity.set(n);
    this.data().quantity?.change(n);
  }

  /** Steps through the cards, wrapping around at both ends. */
  protected go(step: 1 | -1): void {
    if (!this.navigable) return;
    this.index.update((i) => (i + step + this.total) % this.total);
  }

  protected onKey(event: KeyboardEvent): void {
    if (!this.navigable || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const target = event.composedPath()[0];
    if (target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
    event.preventDefault();
    this.go(event.key === 'ArrowRight' ? 1 : -1);
  }

  /** The brush is a window of its own (the zoom has no frame for it): the zoom closes first, never two windows. */
  protected chooseIllustrations(): void {
    const data = this.data().illustrations;
    if (!data) return;
    const name = this.name();
    this.ref.close();
    this.openAltArtPicker?.(this.overlay, name, data);
  }

  /** The hero picker is a window of its own too: the zoom closes first. */
  protected changeHero(): void {
    const change = this.data().changeHero;
    if (!change) return;
    this.ref.close();
    change();
  }

  /** Renders the Unique face to a PNG and copies it to the clipboard. */
  protected async copyUniqueImage(): Promise<void> {
    if (!this.isUnique() || this.copyImageBusy()) return;
    this.copyImageBusy.set(true);
    clearTimeout(this.copyStatusTimer);
    try {
      const blob = await this.cardTile()?.captureUniqueBlob();
      if (this.destroyRef.destroyed) return;
      const ok = blob ? await copyPngBlobToClipboard(blob) : false;
      if (this.destroyRef.destroyed) return;
      this.copyImageStatus.set(ok ? 'copied' : 'error');
      this.copyStatusTimer = setTimeout(() => {
        if (!this.destroyRef.destroyed) this.copyImageStatus.set('idle');
      }, 3000);
    } finally {
      if (!this.destroyRef.destroyed) this.copyImageBusy.set(false);
    }
  }
}

const printLabel = (n: number) => $localize`:@@altArt.tile:Illustration ${n}:n:`;
const saveFailed = () => $localize`:@@altArt.saveError:Impossible d’enregistrer votre choix.`;
const unlimitedLabel = () => $localize`:@@cardZoom.altArts.unlimited:Illimitée`;
const notOwnedLabel = () => $localize`:@@cardZoom.altArts.notOwned:Non possédée`;
const ownedCountLabel = (n: number) =>
  n > 1
    ? $localize`:@@cardZoom.altArts.ownedMany:${n}:n: possédées`
    : $localize`:@@cardZoom.altArts.ownedOne:1 possédée`;
const keysGroupLabel = (label: string) => $localize`:@@cardZoom.altArts.keysGroup:Exemplaires pour ${label}:label:`;
const slotAriaLabel = (n: number) => $localize`:@@cardZoom.altArts.slot:Exemplaire ${n}:n:`;
const selectedLabel = () => $localize`:@@cardZoom.altArts.selected:Choisie`;
const selectLabel = () => $localize`:@@cardZoom.altArts.select:Choisir`;

export function openCardZoom(overlay: AcOverlayService, data: CardZoomData): AcOverlayRef<void, CardZoomData> {
  const hasNav =
    !!data.siblings &&
    data.siblings.cards.length > 1 &&
    data.siblings.cards.some((c) => c.reference === data.card.reference);
  return overlay.open<CardZoomOverlay, void, CardZoomData>(CardZoomOverlay, {
    title: localizedText(data.card.name, cardLocale()) || data.card.reference,
    data,
    // 360 px of card; with siblings, the arrows take 2 × ARROW_WIDTH; otherwise 2 × TILT_PAD_X keeps the card 360 px wide.
    width: hasNav ? 360 + 2 * ARROW_WIDTH : 360 + 2 * TILT_PAD_X,
    bare: true,
  });
}

/** The deck's hero card large (the portrait of the deck bar and of the phone app bar); `changeHero`: editable deck. */
export function openHeroZoom(overlay: AcOverlayService, hero: DeckHero, changeHero?: () => void): AcOverlayRef<void, CardZoomData> {
  const card: Card = { reference: hero.reference, name: hero.name, faction: { code: hero.faction, name: hero.faction }, cardType: { reference: 'HERO' } };
  return openCardZoom(overlay, { card, changeHero });
}
