import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { computed, signal } from '@angular/core';
import { DeferBlockBehavior, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter, type Data, type ParamMap, type RouterStateSnapshot } from '@angular/router';
import { BehaviorSubject, Subject, of } from 'rxjs';
import { AuthSession } from '../../../core/auth/auth.service';
import { PageTitle } from '../../../core/router/ac-title.strategy';
import { rarityLimits as computeRarityLimits } from '../../shared/domain/format-rules';
import { UNKNOWN_LEGALITY, type DeckLegality } from '../../shared/domain/deck-legality';
import { printKey } from '../../shared/domain/deck-prints';
import { DeckStore, type DeckLoadError, type DeckSaveState } from '../../shared/domain/deck-store';
import { deckStats, groupLines } from '../../shared/domain/deck-view';
import type { Card, DeckFormat, DeckHero, HydratedLine } from '../../shared/domain/models';
import { OwnershipApiService } from '../../shared/domain/ownership-api.service';
import { AcBreakpointService } from '../../../ui/layout.services';
import { AcOverlayService } from '../../../ui/overlay';
import { DECK_ALT_ARTS } from '../../deck/deck-alt-arts';
import type { ShareDeckData } from '../../deck/share-deck/share-deck.overlay';
import { EditorAltArts } from '../editor-alt-arts';
import { EditorPage } from './editor.page';

const ALT_CARD: Card = { reference: 'ALT_CORE_A_AX_04_C', name: 'Kelon', cardType: { reference: 'CHARACTER' }, mainCost: 2 };

interface Harness {
  toast: ReturnType<typeof signal<{ deckId: string | null; card: Card; name: string; quantity: number; delta: number; prevPins: readonly string[] } | null>>;
  notice: ReturnType<typeof signal<string | null>>;
  waiting: ReturnType<typeof signal<'share' | null>>;
  stopped: ReturnType<typeof signal<'share' | null>>;
  canEdit(): boolean;
  heroZoomLabel(): string;
  deckTabLabel(): string;
  base(): string;
  undo(card: Card, previous: number): void;
  act(action: 'share'): void;
  duplicate(): void;
  openSettings(): void;
  beforeUnload(event: BeforeUnloadEvent): void;
}

describe('EditorPage', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function setup(opts: {
    id?: string;
    view?: 'search' | 'apercu' | 'deck' | 'main';
    loggedIn?: boolean;
    owned?: boolean | null;
    isPublic?: boolean;
    isGuest?: boolean;
    isDraft?: boolean | null;
    format?: DeckFormat;
    compact?: boolean;
    dirty?: boolean;
    migrating?: boolean;
    saveError?: string | null;
    hero?: DeckHero | null;
    saveNow$?: Subject<boolean>;
    moveToAccount$?: Subject<string | null>;
    setArchived$?: Subject<boolean>;
  } = {}) {
    const paramMap$ = new BehaviorSubject<ParamMap>(convertToParamMap({ id: opts.id ?? 'deck-a' }));
    const data$ = new BehaviorSubject<Data>({ view: opts.view ?? 'apercu' });
    const deckId = signal<string | null>(opts.id ?? 'deck-a');
    const name = signal('Deck Alpha');
    const lines = signal<HydratedLine[]>([]);
    const pins = signal<ReadonlyMap<string, readonly string[]>>(new Map());
    const owned = signal<boolean | null>(opts.owned === undefined ? true : opts.owned);
    const isGuest = signal(opts.isGuest ?? false);
    const dirty = signal(opts.dirty ?? false);
    const saving = signal(false);
    const saveError = signal<string | null>(opts.saveError ?? null);
    const loadError = signal<DeckLoadError | null>(null);
    const error = signal<string | null>(null);
    const hero = signal<DeckHero | null>(opts.hero === undefined ? { reference: 'ALT_CORE_B_AX_01_C', name: 'Sierra', faction: 'AX' } : opts.hero);
    const lastChange = signal<{
      card: Card;
      quantity: number;
      delta: number;
      familyDelta?: number;
      previousPins?: readonly string[];
    } | null>(null);
    const isLoggedIn = signal(opts.loggedIn ?? true);
    const login = vi.fn();
    const pageTitleSet = vi.fn();
    const overlayClosed$ = new Subject<unknown>();
    const overlayOpen = vi.fn<(...args: unknown[]) => { afterClosed: ReturnType<typeof overlayClosed$.asObservable> }>(() => ({
      afterClosed: overlayClosed$.asObservable(),
    }));

    const setQuantity = vi.fn((card: Card, qty: number) => {
      // Simulate DeckPrintModel.repin pinning a non-canonical print when restored from 0 -> 1.
      if (qty > 0 && card.reference.includes('_A_')) {
        pins.set(new Map([[printKey(card.reference), [card.reference]]]));
      }
      lastChange.set({ card, quantity: qty, delta: qty });
    });
    const pinPrints = vi.fn((card: Card, _choice: unknown, _members: ReadonlySet<string>, wanted: readonly string[]) => {
      const next = new Map(pins());
      if (wanted.length) next.set(printKey(card.reference), wanted);
      else next.delete(printKey(card.reference));
      pins.set(next);
    });
    const flush = vi.fn(() => {
      if (isGuest()) dirty.set(false);
    });
    const saveNow = vi.fn(() => (opts.saveNow$ ? opts.saveNow$.asObservable() : of(true)));
    const setArchived = vi.fn(() => (opts.setArchived$ ? opts.setArchived$.asObservable() : of(true)));
    const moveToAccount = vi.fn(() => (opts.moveToAccount$ ? opts.moveToAccount$.asObservable() : of('server-99')));
    const load = vi.fn((id: string) => deckId.set(id));

    TestBed.configureTestingModule({
      deferBlockBehavior: DeferBlockBehavior.Manual,
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: paramMap$.asObservable(), queryParamMap: of(convertToParamMap({})), data: data$.asObservable() } },
        { provide: PageTitle, useValue: { set: pageTitleSet } },
        { provide: AcOverlayService, useValue: { open: overlayOpen } },
        { provide: AuthSession, useValue: { isLoggedIn: isLoggedIn.asReadonly(), username: signal('alice').asReadonly(), login } },
        {
          provide: OwnershipApiService,
          useValue: { baseUrl: '', altArtChoices: () => of({}), tokenAltArts: () => of([]), setAltArtPreference: () => of(undefined) },
        },
        {
          provide: DeckStore,
          useValue: {
            deckId,
            name,
            description: signal(''),
            format: signal<DeckFormat>(opts.format ?? 'standard'),
            isPublic: signal(opts.isPublic ?? true),
            isDraft: signal<boolean | null>(opts.isDraft ?? false),
            isGuest,
            migrating: signal(opts.migrating ?? false),
            owned,
            editable: computed(() => owned() === true),
            steppersShown: computed(() => owned() !== false),
            opening: signal(false),
            loading: signal(false),
            saving,
            dirty,
            saveError,
            saveState: signal<DeckSaveState>('idle'),
            error,
            loadError,
            actionError: signal<string | null>(null),
            owner: signal<string | null>('bob'),
            hero,
            heroArt: computed(() => (hero() ? ['/art/sierra.webp'] : null)),
            legality: signal<DeckLegality>(UNKNOWN_LEGALITY),
            cardIssues: () => new Map(),
            lines,
            pins,
            pinsOf: (c: Pick<Card, 'reference'>) => pins().get(printKey(c.reference)) ?? [],
            groups: computed(() => groupLines(lines())),
            stats: computed(() => deckStats(lines())),
            rarityLimits: computed(() => computeRarityLimits(deckStats(lines()).rarity, null, hero()?.name)),
            total: computed(() => lines().reduce((n, l) => n + l.quantity, 0)),
            distinct: computed(() => lines().length),
            quantities: computed(() => new Map(lines().map((l) => [l.card.reference, l.quantity]))),
            rules: signal(null),
            lastChange,
            familyCap: () => 3,
            maxFor: () => 3,
            quantityOf: () => 0,
            load,
            flush,
            leavePage: () => !!saveError() || (dirty() && !saving()),
            saveNow,
            moveToAccount,
            retrySave: vi.fn(),
            setQuantity,
            setFamilyQuantity: vi.fn(),
            pinPrints,
            showPreferences: vi.fn(),
            clearPins: vi.fn(() => false),
            tokenPrintOf: () => null,
            setTokenPrint: vi.fn(),
            updateSettings: vi.fn(),
            rename: vi.fn(),
            duplicateToGuest: vi.fn(() => 'guest-copy'),
            setArchived,
            delete: vi.fn(() => of(true)),
          },
        },
      ],
    });
    TestBed.inject(AcBreakpointService).setWidth(opts.compact ? 390 : 1280);
    const fixture = TestBed.createComponent(EditorPage);
    fixture.detectChanges();
    return {
      fixture,
      cmp: fixture.componentInstance as unknown as Harness,
      paramMap$,
      deckId,
      dirty,
      saveError,
      loadError,
      error,
      lastChange,
      pins,
      setQuantity,
      pinPrints,
      saveNow,
      setArchived,
      overlayOpen,
      overlayClosed$,
      pageTitleSet,
    };
  }

  it('canDeactivate allows intra-editor switch, saves dirty server decks, and prompts when saveError is set (WND-001)', async () => {
    const { fixture, saveError, overlayOpen, overlayClosed$, saveNow } = setup({ dirty: true });
    const page = fixture.componentInstance;

    // Same deck intra-editor view switch passes synchronously without saving.
    expect(page.canDeactivate({ url: '/pages/decks/deck-a/edit/main' } as RouterStateSnapshot)).toBe(true);
    expect(saveNow).not.toHaveBeenCalled();

    // Leaving to another page saves dirty server deck and allows navigation when saveNow emits true.
    await expect(page.canDeactivate({ url: '/pages/decks' } as RouterStateSnapshot)).resolves.toBe(true);
    expect(saveNow).toHaveBeenCalledTimes(1);

    // When a prior save already failed, prompts via openConfirm().
    saveError.set('HTTP 500');
    const pending = page.canDeactivate({ url: '/pages/decks' } as RouterStateSnapshot);
    expect(overlayOpen).toHaveBeenCalledTimes(1);
    overlayClosed$.next(false);
    await expect(pending).resolves.toBe(false);
  });

  it('clears stale toast/waiting/stopped on :id change and prevents cross-deck undo mutation (WND-003)', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const clearSpy = vi.spyOn(globalThis, 'clearTimeout');
    const { fixture, cmp, paramMap$, lastChange, setQuantity } = setup({ id: 'deck-a' });
    lastChange.set({ card: ALT_CARD, quantity: 0, delta: -1 });
    fixture.detectChanges();
    expect(cmp.toast()?.deckId).toBe('deck-a');

    cmp.waiting.set('share');
    cmp.stopped.set('share');
    clearSpy.mockClear();
    paramMap$.next(convertToParamMap({ id: 'deck-b' }));
    fixture.detectChanges();

    expect(cmp.toast()).toBeNull();
    expect(cmp.waiting()).toBeNull();
    expect(cmp.stopped()).toBeNull();
    expect(clearSpy).toHaveBeenCalled();

    // Even if undo() were invoked with a mismatched stamped deckId, deck B is not mutated.
    const staleToast = { deckId: 'deck-a', card: ALT_CARD, name: 'Kelon', quantity: 0, delta: -1, prevPins: [] as readonly string[] };
    cmp.toast.set(staleToast);
    cmp.undo(ALT_CARD, 1);
    expect(setQuantity).not.toHaveBeenCalled();
    clearSpy.mockClear();
    fixture.destroy();
    expect(clearSpy).toHaveBeenCalled();
    clearSpy.mockRestore();
  });

  it('locks editing interactions while waiting() === share (WND-002)', () => {
    const move$ = new Subject<string | null>();
    const { fixture, cmp, overlayOpen } = setup({ id: 'guest-1', isGuest: true, moveToAccount$: move$ });
    cmp.act('share');
    fixture.detectChanges();
    expect(cmp.waiting()).toBe('share');
    expect(cmp.canEdit()).toBe(false);

    cmp.openSettings();
    expect(overlayOpen).not.toHaveBeenCalled();
  });

  it('restores unpinned alt-art state and clears toastTimer in undo() (WND-032)', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const clearSpy = vi.spyOn(globalThis, 'clearTimeout');
    const { fixture, cmp, lastChange, pins, pinPrints } = setup();
    lastChange.set({ card: ALT_CARD, quantity: 0, delta: -1 });
    fixture.detectChanges();

    clearSpy.mockClear();
    cmp.undo(ALT_CARD, 1);
    expect(clearSpy).toHaveBeenCalled();
    expect(pinPrints).toHaveBeenCalled();
    expect(pins().size).toBe(0);

    // Prior toastTimer must be cancelled so a subsequent toast is not cleared prematurely.
    const nextToast = { deckId: 'deck-a', card: ALT_CARD, name: 'Keep', quantity: 1, delta: 1, prevPins: [] as readonly string[] };
    cmp.toast.set(nextToast);
    vi.advanceTimersByTime(5000);
    expect(cmp.toast()).toBe(nextToast);
    clearSpy.mockRestore();
  });

  it('shows read-only ownership copy + account duplicate CTA for signed-in users and omits saved line on share (WND-026, WND-054)', () => {
    const { fixture, cmp, overlayOpen } = setup({ owned: false, loggedIn: true });
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('autre compte');
    expect(el.textContent).not.toContain('Dupliquer en local');

    cmp.act('share');
    const cfg = overlayOpen.mock.calls[0][1] as { data: ShareDeckData };
    expect(cfg.data.saved).toBeUndefined();
  });

  it('preserves post-duplicate notice across sibling-route teardown and reuse (WND-035)', async () => {
    const { fixture, cmp, overlayClosed$ } = setup({ id: 'old-1', view: 'main' });
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);

    cmp.duplicate();
    overlayClosed$.next('copy-2');
    await Promise.resolve();
    fixture.destroy();

    // Recreated EditorPage on /pages/decks/copy-2/edit/apercu picks up the notice.
    TestBed.resetTestingModule();
    const second = setup({ id: 'copy-2', view: 'apercu' });
    expect(second.cmp.notice()).toBe('Deck dupliqué.');
    second.fixture.destroy();
  });

  it('renders alert load-error with sign-in CTA, resets PageTitle, encodes base URL, and fixes missing-hero label & pluralization (WND-058, WND-060, WND-063, WND-065, WND-074, WND-078)', () => {
    const { fixture, cmp, loadError, error, pageTitleSet } = setup({ id: 'x/y', hero: null, loggedIn: false });
    expect(cmp.base()).toBe('/pages/decks/x%2Fy/edit');
    expect(cmp.heroZoomLabel()).toBe('Changer de héros');
    expect(cmp.deckTabLabel()).toContain('0 carte');
    // Closed deck tab omits dangling aria-controls (WND-078).
    const tab = (fixture.nativeElement as HTMLElement).querySelector('.deck-tab');
    expect(tab).not.toBeNull();
    expect(tab!.getAttribute('aria-controls')).toBeNull();

    error.set('Ce deck est privé : connexion requise.');
    loadError.set('private');
    fixture.detectChanges();
    const alert = (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Se connecter');
    expect(pageTitleSet).toHaveBeenLastCalledWith('Aperçu du deck');
  });

  it('provides DECK_ALT_ARTS backed by EditorAltArts and honors previousPins/familyDelta on undo (WND-032, WND-066)', () => {
    const { fixture, cmp, lastChange, pins, pinPrints, setQuantity } = setup();
    const token = fixture.debugElement.injector.get(DECK_ALT_ARTS);
    const service = fixture.debugElement.injector.get(EditorAltArts);
    expect(token).toBe(service);

    // Explicit previousPins from DeckLastChange takes precedence over stale lastPins snapshot.
    pins.set(new Map([[printKey(ALT_CARD.reference), [ALT_CARD.reference]]]));
    fixture.detectChanges();
    const expectedPrev = [ALT_CARD.reference, 'ALT_CORE_B_AX_04_C'];
    const choiceSpy = vi.spyOn(service, 'choiceFor').mockReturnValue({
      family: { familyId: 302, faction: 'AX', rarity: 'C' },
      options: { options: [{ reference: ALT_CARD.reference, ownedQuantity: 2 }], slots: [] },
    });
    vi.spyOn(service, 'members').mockReturnValue(new Set([ALT_CARD.reference]));
    vi.spyOn(service, 'familyQuantity').mockReturnValue(0);
    const familySpy = vi.spyOn(service, 'setFamilyQuantity').mockImplementation(() => undefined);

    lastChange.set({ card: ALT_CARD, quantity: 0, delta: -1, familyDelta: -2, previousPins: expectedPrev });
    fixture.detectChanges();
    cmp.undo(ALT_CARD, 1);

    expect(familySpy).toHaveBeenCalledWith(ALT_CARD, 2);
    expect(setQuantity).not.toHaveBeenCalled();
    expect(pinPrints).toHaveBeenCalledWith(ALT_CARD, choiceSpy.mock.results[0].value, expect.any(Set), expectedPrev);
  });

  it('guards shareGuest() success against deck switches, prevents beforeUnload while migrating, and gates privateOwned on editable() (NED-001, NED-008, NED-011)', async () => {
    const move$ = new Subject<string | null>();
    const { cmp, deckId, overlayOpen } = setup({ id: 'guest-1', isGuest: true, isPublic: false, moveToAccount$: move$ });
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    cmp.act('share');
    expect(cmp.waiting()).toBe('share');

    // beforeUnload must call preventDefault() during migration even when dirty() is false.
    const ev = { preventDefault: vi.fn(), returnValue: undefined as unknown } as unknown as BeforeUnloadEvent;
    cmp.beforeUnload(ev);
    expect(ev.preventDefault).toHaveBeenCalledTimes(1);

    // User switches to another deck while moveToAccount() is in flight: late success must NOT hijack navigation.
    deckId.set('deck-2');
    move$.next('server-99');
    move$.complete();
    await Promise.resolve();
    expect(navSpy).not.toHaveBeenCalled();
    expect(overlayOpen).not.toHaveBeenCalled();

    // Read-only private deck must NOT expose privateOwned: true.
    TestBed.resetTestingModule();
    const ro = setup({ owned: false, isPublic: false });
    ro.cmp.act('share');
    expect((ro.overlayOpen.mock.calls[0][1] as { data: ShareDeckData }).data.privateOwned).toBe(false);
  });

  it('shows archived banner with Unarchive button in editor (desktop and mobile) and calls setArchived(false)', () => {
    for (const compact of [false, true]) {
      TestBed.resetTestingModule();
      const { fixture, setArchived } = setup({ owned: true, isGuest: false, isDraft: true, format: 'standard', compact });
      const banner = (fixture.nativeElement as HTMLElement).querySelector('.main app-archived-deck-banner');
      expect(banner).not.toBeNull();
      expect(banner!.textContent).toContain('Deck archivé');
      const btn = banner!.querySelector<HTMLButtonElement>('button');
      expect(btn).not.toBeNull();
      expect(btn!.textContent).toContain('Désarchiver');
      btn!.click();
      expect(setArchived).toHaveBeenCalledWith(false);
      fixture.destroy();
    }
  });

  it('shows archived banner with Unarchive button for sealed decks in editor (preprod/main parity) and disables it while migrating', () => {
    const { fixture, cmp } = setup({ owned: true, isGuest: false, isDraft: true, format: 'sealed' });
    const el = fixture.nativeElement as HTMLElement;
    const banner = el.querySelector('.main app-archived-deck-banner');
    expect(banner).not.toBeNull();
    expect(banner!.textContent).toContain('Deck archivé');
    const btn = banner!.querySelector<HTMLButtonElement>('button');
    expect(btn).not.toBeNull();
    expect(btn!.textContent).toContain('Désarchiver');
    expect(btn!.disabled).toBe(false);
    cmp.waiting.set('share');
    fixture.detectChanges();
    expect(btn!.disabled).toBe(true);
    fixture.destroy();
  });

  it('keeps the reduced deck bar across search, apercu, and main views', () => {
    for (const view of ['search', 'apercu', 'main'] as const) {
      TestBed.resetTestingModule();
      const { fixture } = setup({ view });
      const bar = (fixture.nativeElement as HTMLElement).querySelector('app-deck-bar');
      expect(bar, `expected app-deck-bar in ${view}`).not.toBeNull();
      expect(bar!.classList.contains('reduced'), `expected reduced bar in ${view}`).toBe(true);
      fixture.destroy();
    }
  });

  it('renders ac-rarity-limits with all 4 counts in mobile app bar even without format rarity caps', () => {
    const { fixture } = setup({ view: 'search', compact: true, format: 'sealed' });
    const sub = (fixture.nativeElement as HTMLElement).querySelector('ac-app-bar .bar-deck-sub')!;
    expect(sub).not.toBeNull();
    const badges = Array.from(sub.querySelectorAll('ac-rarity-limits ac-badge'));
    expect(badges.map((b) => b.textContent?.trim())).toEqual(['0', '0', '0', '0']);
  });
});
