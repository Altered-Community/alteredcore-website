import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { computed, signal } from '@angular/core';
import { DeferBlockBehavior, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, type Data, type ParamMap } from '@angular/router';
import { BehaviorSubject, Subject, of } from 'rxjs';
import { AuthSession } from '../../../core/auth/auth.service';
import { PageTitle } from '../../../core/router/ac-title.strategy';
import { rarityLimits as computeRarityLimits } from '../../shared/domain/format-rules';
import { UNKNOWN_LEGALITY, type DeckLegality } from '../../shared/domain/deck-legality';
import { DeckStore, type DeckLoadError } from '../../shared/domain/deck-store';
import { deckStats, groupLines } from '../../shared/domain/deck-view';
import type { DeckFormat, DeckHero, HydratedLine } from '../../shared/domain/models';
import { AcBreakpointService } from '../../../ui/layout.services';
import { AcOverlayService } from '../../../ui/overlay';
import type { DeckActionsData, DeckActionsResult } from '../deck-actions-sheet/deck-actions-sheet';
import { DeckPage } from './deck.page';

const LEGAL: DeckLegality = { state: 'legal', rules: [], errors: [], issues: [], checks: [] };

interface Harness {
  moreLabel(): string;
  navItems(): { route: string; label: string }[];
  toast: ReturnType<typeof signal<string | null>>;
  toggleArchived(): void;
  share(): Promise<void>;
  more(): void;
  flash(msg: string): void;
}

describe('DeckPage', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function setup(opts: {
    id?: string;
    tab?: string;
    compact?: boolean;
    owned?: boolean | null;
    isPublic?: boolean;
    isGuest?: boolean;
    isDraft?: boolean | null;
    format?: DeckFormat;
    dirty?: boolean;
    saveNow$?: Subject<boolean>;
    legality?: DeckLegality;
    setArchived$?: Subject<boolean>;
  } = {}) {
    const paramMap$ = new BehaviorSubject<ParamMap>(convertToParamMap({ id: opts.id ?? 'deck-1' }));
    const data$ = new BehaviorSubject<Data>({ tab: opts.tab ?? 'cartes' });
    const lines = signal<HydratedLine[]>([
      { quantity: 1, card: { reference: 'ALT_CORE_B_YZ_11_C', name: 'Baba', cardType: { reference: 'CHARACTER' }, mainCost: 2 } },
    ]);
    const deckId = signal<string | null>(opts.id ?? 'deck-1');
    const name = signal('Mon Super Deck');
    const error = signal<string | null>(null);
    const loadError = signal<DeckLoadError | null>(null);
    const actionError = signal<string | null>(null);
    const owned = signal<boolean | null>(opts.owned === undefined ? true : opts.owned);
    const isGuest = signal(opts.isGuest ?? false);
    const isDraft = signal<boolean | null>(opts.isDraft ?? false);
    const hero = signal<DeckHero | null>({ reference: 'ALT_CORE_B_YZ_01_C', name: 'Akesha', faction: 'YZ' });
    const setArchived = vi.fn(() => (opts.setArchived$ ? opts.setArchived$.asObservable() : of(false)));
    const saveNow = vi.fn(() => (opts.saveNow$ ? opts.saveNow$.asObservable() : of(true)));
    const pageTitleSet = vi.fn();
    const sheetClosed$ = new Subject<DeckActionsResult | undefined>();
    const overlayOpen = vi.fn<(...args: unknown[]) => { afterClosed: ReturnType<typeof sheetClosed$.asObservable> }>(() => ({
      afterClosed: sheetClosed$.asObservable(),
    }));

    TestBed.configureTestingModule({
      deferBlockBehavior: DeferBlockBehavior.Manual,
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: paramMap$.asObservable(), data: data$.asObservable() } },
        { provide: PageTitle, useValue: { set: pageTitleSet } },
        { provide: AcOverlayService, useValue: { open: overlayOpen } },
        { provide: AuthSession, useValue: { isLoggedIn: signal(true).asReadonly(), username: signal('alice').asReadonly(), login: vi.fn() } },
        {
          provide: DeckStore,
          useValue: {
            deckId,
            name,
            description: signal(''),
            format: signal<DeckFormat>(opts.format ?? 'standard'),
            isPublic: signal(opts.isPublic ?? true),
            isDraft,
            isGuest,
            owned,
            editable: computed(() => owned() === true),
            steppersShown: computed(() => owned() !== false),
            opening: signal(false),
            loading: signal(false),
            dirty: signal(opts.dirty ?? false),
            saving: signal(false),
            saveError: signal<string | null>(null),
            saveNow,
            error,
            loadError,
            actionError,
            owner: signal<string | null>('alice'),
            hero,
            heroArt: signal(['/art/akesha.webp']),
            legality: signal<DeckLegality>(opts.legality ?? UNKNOWN_LEGALITY),
            cardIssues: () => new Map(),
            lines,
            groups: computed(() => groupLines(lines())),
            stats: computed(() => deckStats(lines())),
            rarityLimits: computed(() => computeRarityLimits(deckStats(lines()).rarity, null, hero()?.name)),
            total: computed(() => lines().reduce((n, l) => n + l.quantity, 0)),
            distinct: computed(() => lines().length),
            quantities: computed(() => new Map(lines().map((l) => [l.card.reference, l.quantity]))),
            rules: signal(null),
            maxFor: () => 3,
            load: vi.fn(),
            setArchived,
            delete: vi.fn(() => of(true)),
          },
        },
      ],
    });
    TestBed.inject(AcBreakpointService).setWidth(opts.compact ? 390 : 1280);
    const fixture = TestBed.createComponent(DeckPage);
    fixture.detectChanges();
    return {
      fixture,
      cmp: fixture.componentInstance as unknown as Harness,
      error,
      loadError,
      actionError,
      setArchived,
      saveNow,
      pageTitleSet,
      overlayOpen,
      sheetClosed$,
    };
  }

  it('hides archive badge, desktop button, mobile sheet action, and archive label on guest decks (WND-010)', () => {
    const { fixture, cmp, overlayOpen } = setup({ owned: true, isGuest: true, isDraft: true, compact: false });
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).not.toContain('Archiver');
    expect(el.textContent).not.toContain('Désarchiver');
    expect(el.textContent).not.toContain('Archivé');
    expect(cmp.moreLabel()).not.toContain('archiver');
    expect(cmp.moreLabel()).toContain('supprimer');

    cmp.more();
    const cfg = overlayOpen.mock.calls[0][1] as { data: DeckActionsData };
    expect(cfg.data.archived).toBeNull();
    expect(cfg.data.canDelete).toBe(true);
  });

  it('guards toggleArchived against duplicate calls and flashes fallback error when actionError is null (WND-053)', () => {
    const subject = new Subject<boolean>();
    const { cmp, setArchived } = setup({ owned: true, isGuest: false, setArchived$: subject });

    cmp.toggleArchived();
    cmp.toggleArchived();
    expect(setArchived).toHaveBeenCalledTimes(1);

    subject.next(false);
    subject.complete();
    expect(cmp.toast()).toContain('Impossible de modifier');
  });

  it('keeps newer toast when an image action completes with null and clears toastTimer on destroy (WND-050, WND-053, WND-076)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const clearSpy = vi.spyOn(globalThis, 'clearTimeout');
    const { fixture, cmp, sheetClosed$ } = setup({ compact: true });
    let resolveImg!: (v: string | null) => void;
    const imgPromise = new Promise<string | null>((r) => (resolveImg = r));

    cmp.more();
    // Passing null must not crash (WND-076 null-safe typeof check).
    sheetClosed$.next(null as unknown as DeckActionsResult);
    sheetClosed$.next({ image: imgPromise });
    expect(cmp.toast()).toContain('Génération');

    // A newer toast replaces the busy message before the image finishes, rendered via <ac-toast> (WND-079).
    cmp.flash('Liste copiée');
    fixture.detectChanges();
    const toastEl = (fixture.nativeElement as HTMLElement).querySelector('ac-toast.ac-toast[role="status"]');
    expect(toastEl?.textContent?.trim()).toBe('Liste copiée');
    resolveImg(null);
    await Promise.resolve();
    await Promise.resolve();
    expect(cmp.toast()).toBe('Liste copiée');

    clearSpy.mockClear();
    fixture.destroy();
    expect(clearSpy).toHaveBeenCalled();
    vi.advanceTimersByTime(5000);
    // Destroyed toastTimer must never fire and overwrite toast post-destroy.
    expect(cmp.toast()).toBe('Liste copiée');
    clearSpy.mockRestore();
  });

  it('encodes :id in mobile nav items, wraps mobile legal badge in button, pluralizes 1 card, and resets PageTitle on error (WND-057, WND-063, WND-065, WND-074)', () => {
    const { fixture, cmp, error, loadError, pageTitleSet, overlayOpen } = setup({
      id: 'a/b?c',
      compact: true,
      legality: LEGAL,
    });
    expect(cmp.navItems()[0].route).toBe('/pages/decks/a%2Fb%3Fc');
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.m-counts')!.textContent).toContain('1 carte');
    expect(el.querySelector('.m-counts')!.textContent).not.toContain('1 cartes');

    const legalBtn = el.querySelector<HTMLButtonElement>('button.legal-details')!;
    expect(legalBtn).not.toBeNull();
    legalBtn.click();
    expect(overlayOpen).toHaveBeenCalled();

    error.set('Deck introuvable.');
    loadError.set('notFound');
    fixture.detectChanges();
    expect(pageTitleSet).toHaveBeenLastCalledWith('Deck');
  });

  it('awaits saveNow() before opening share overlay and requires owned() for privateOwned (NSD-003, NDK-009)', async () => {
    const save$ = new Subject<boolean>();
    const { cmp, overlayOpen, saveNow } = setup({ owned: true, isPublic: false, dirty: true, saveNow$: save$ });
    const p = cmp.share();
    expect(saveNow).toHaveBeenCalledTimes(1);
    expect(overlayOpen).not.toHaveBeenCalled();
    save$.next(true);
    save$.complete();
    await p;
    expect(overlayOpen).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ data: expect.objectContaining({ privateOwned: true }) }));

    TestBed.resetTestingModule();
    const ro = setup({ owned: false, isPublic: false });
    await ro.cmp.share();
    expect(ro.overlayOpen).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ data: expect.objectContaining({ privateOwned: false }) }));
  });

  it('shows archived banner with Unarchive button directly in mobile summary and calls setArchived(false)', () => {
    const subject = new Subject<boolean>();
    const { fixture, setArchived } = setup({ owned: true, isGuest: false, isDraft: true, compact: true, format: 'standard', setArchived$: subject });
    const el = fixture.nativeElement as HTMLElement;
    const banner = el.querySelector('.m-summary app-archived-deck-banner');
    expect(banner).not.toBeNull();
    expect(banner!.textContent).toContain('Deck archivé');
    const btn = banner!.querySelector<HTMLButtonElement>('button');
    expect(btn).not.toBeNull();
    expect(btn!.textContent).toContain('Désarchiver');
    document.body.appendChild(el);
    try {
      btn!.focus();
      btn!.click();
      expect(setArchived).toHaveBeenCalledWith(false);
      subject.next(true);
      subject.complete();
      fixture.detectChanges();
    } finally {
      el.remove();
      fixture.destroy();
    }
  });

  it('shows archived banner with Unarchive button for owned archived sealed decks on mobile (preprod/main parity)', () => {
    const { fixture, cmp, overlayOpen } = setup({ owned: true, isGuest: false, isDraft: true, compact: true, format: 'sealed' });
    const el = fixture.nativeElement as HTMLElement;
    const banner = el.querySelector('.m-summary .archived-banner');
    expect(banner).not.toBeNull();
    expect(banner!.textContent).toContain('Deck archivé');
    const btn = banner!.querySelector<HTMLButtonElement>('button');
    expect(btn).not.toBeNull();
    expect(btn!.textContent).toContain('Désarchiver');

    cmp.more();
    const cfg = overlayOpen.mock.calls[0][1] as { data: DeckActionsData };
    expect(cfg.data.archived).toBe(true);
  });

  it('shows all 4 rarity counts inside mobile ac-deck-stats below terrain totals', () => {
    const { fixture } = setup({ compact: true, tab: 'cartes', format: 'sealed' });
    const stats = (fixture.nativeElement as HTMLElement).querySelector('ac-deck-stats')!;
    expect(stats).not.toBeNull();
    const children = Array.from(stats.children).map((c) => c.tagName.toLowerCase());
    expect(children.indexOf('ac-rarity-limits')).toBeGreaterThan(children.indexOf('ac-terrain-totals'));
    const badges = Array.from(stats.querySelectorAll('ac-rarity-limits ac-badge'));
    expect(badges.map((b) => b.textContent?.trim())).toEqual(['1', '0', '0', '0']);
  });
});
