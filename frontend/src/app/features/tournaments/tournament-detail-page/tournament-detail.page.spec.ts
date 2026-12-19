import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, type Observable, of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { PageTitle } from '../../../core/router/ac-title.strategy';
import { AcOverlayService } from '../../../ui/overlay';
import { CardCatalogService } from '../../shared/domain/card-catalog.service';
import { DecksApiService } from '../../shared/domain/decks-api.service';
import { TournamentDetailPage } from './tournament-detail.page';

describe('TournamentDetailPage', () => {
  const query$ = new BehaviorSubject(convertToParamMap({ id: 't-123' }));
  let httpMock: HttpTestingController;
  let overlayOpen: ReturnType<typeof vi.fn>;
  let batchSpy: ReturnType<typeof vi.fn>;
  let loginSpy: ReturnType<typeof vi.fn>;
  let createDeckSpy: ReturnType<typeof vi.fn>;

  function setup(opts: { decksBaseUrl?: string; deckVisible?: boolean; batchImpl?: (refs: string[]) => Observable<unknown> } = {}) {
    overlayOpen = vi.fn();
    loginSpy = vi.fn();
    createDeckSpy = vi.fn(() => of({ id: 'new-deck-1' }));
    batchSpy = vi.fn(
      opts.batchImpl ??
        ((refs: string[]) =>
          of(
            refs.map((r) => ({
              reference: r,
              name:
                r === 'ALT_CORE_B_AX_01_C'
                  ? { fr: 'Sierra & Oddball', en: 'Sierra & Oddball' }
                  : r === 'ALT_CORE_B_AX_10_C'
                    ? { fr: 'Brassbug Hive', en: 'Brassbug Hive' }
                    : { fr: `Card ${r}`, en: `Card ${r}` },
              cardType: { reference: r === 'ALT_CORE_B_AX_01_C' ? 'HERO' : 'CHARACTER' },
              faction: { code: 'AX', name: 'Axiom' },
            })),
          )),
    );

    TestBed.configureTestingModule({
      imports: [TournamentDetailPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { queryParamMap: query$.asObservable() } },
        { provide: AuthService, useValue: { login: loginSpy, isLoggedIn: signal(true), username: signal('alice') } },
        {
          provide: SiteBootstrapService,
          useValue: { siteUrl: (p: string) => p, uiLang: () => 'fr' },
        },
        {
          provide: FeatureAccess,
          useValue: {
            isPageVisible: (page: string) => (page === 'deck' ? (opts.deckVisible ?? true) : true),
            isUrlVisible: () => true,
            canUse: () => true,
          },
        },
        { provide: PageTitle, useValue: { set: vi.fn() } },
        { provide: CardCatalogService, useValue: { batch: batchSpy } },
        { provide: DecksApiService, useValue: { baseUrl: opts.decksBaseUrl ?? '', create: createDeckSpy } },
        { provide: AcOverlayService, useValue: { open: overlayOpen } },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(TournamentDetailPage);
    fixture.detectChanges();
    return fixture;
  }

  afterEach(() => {
    httpMock.verify();
    TestBed.resetTestingModule();
  });

  it('surfaces real backend errors on 502 and prompts re-login on 401', () => {
    const fixture = setup();
    const req502 = httpMock.expectOne('/api/tournaments/detail?id=t-123');
    req502.flush({ error: 'GameApi upstream timeout' }, { status: 502, statusText: 'Bad Gateway' });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('GameApi upstream timeout');
    expect(fixture.nativeElement.textContent).not.toContain('Tournoi introuvable');

    query$.next(convertToParamMap({ id: 't-401' }));
    const req401 = httpMock.expectOne('/api/tournaments/detail?id=t-401');
    req401.flush({ error: 'Session expired' }, { status: 401, statusText: 'Unauthorized' });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Session expired');
    expect(fixture.nativeElement.querySelector('button[icon="log-in"]')).not.toBeNull();
  });

  it('resolves card/hero names via CardCatalogService, switches variants, renders charts and opens heroes modal', () => {
    query$.next(convertToParamMap({ id: 't-123' }));
    const fixture = setup();
    const req = httpMock.expectOne('/api/tournaments/detail?id=t-123');

    const extraHeroes = ['AX', 'BR', 'LY', 'MU', 'OR', 'YZ', 'AX'].map((f, i) => ({
      rank: i + 1,
      id: `p${i + 1}`,
      name: `Player ${i + 1}`,
      faction: f,
      hero: i === 0 ? 'ALT_CORE_B_AX_01_C' : `ALT_CORE_B_${f}_0${(i % 2) + 2}_C`,
      wins: 5 - Math.min(i, 4),
      losses: 1,
      decks:
        i === 0
          ? [
              {
                games: 4,
                cards: [
                  { reference: 'ALT_CORE_B_AX_01_C', quantity: 1 },
                  { reference: 'ALT_CORE_B_AX_10_C', quantity: 3 },
                ],
              },
              {
                games: 2,
                cards: [
                  { reference: 'ALT_CORE_B_AX_01_C', quantity: 1 },
                  { reference: 'ALT_CORE_B_AX_11_C', quantity: 2 },
                ],
              },
            ]
          : [],
    }));

    req.flush({
      loggedIn: true,
      tournamentId: 't-123',
      tournamentName: 'Spring Open',
      players: extraHeroes,
      error: null,
    });
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Sierra & Oddball');
    expect(text).toContain('Axiom');
    expect(text).toContain('Plusieurs decks');
    expect(text).toContain('Pas de données');
    expect(text).toContain('×4');
    expect(text).toContain('×2');

    // Search input has aria-label
    const searchInput = fixture.nativeElement.querySelector('input[type="search"]') as HTMLInputElement;
    expect(searchInput.getAttribute('aria-label')).toBeTruthy();

    // Clicking "Détail" opens modal
    const detailBtn = fixture.nativeElement.querySelector('.tr-chart-footer button') as HTMLButtonElement;
    expect(detailBtn).not.toBeNull();
    detailBtn.click();
    expect(overlayOpen).toHaveBeenCalledTimes(1);
  });

  it('shows the hero and faction of the selected deck when a player used several heroes', () => {
    query$.next(convertToParamMap({ id: 't-heroes' }));
    const heroes: Record<string, { name: string; faction: { code: string; name: string } }> = {
      ALT_CORE_B_AX_01_C: { name: 'Sierra & Oddball', faction: { code: 'AX', name: 'Axiom' } },
      ALT_CORE_B_LY_01_C: { name: 'Nevenka & Blotch', faction: { code: 'LY', name: 'Lyra' } },
    };
    const fixture = setup({
      batchImpl: (refs) =>
        of(
          refs.map((r) => ({
            reference: r,
            name: heroes[r]?.name ?? r,
            cardType: { reference: heroes[r] ? 'HERO' : 'CHARACTER' },
            faction: heroes[r]?.faction,
          })),
        ),
    });
    httpMock.expectOne('/api/tournaments/detail?id=t-heroes').flush({
      loggedIn: true,
      tournamentId: 't-heroes',
      players: [
        {
          rank: 1,
          id: 'p1',
          name: 'Alice',
          faction: 'AX',
          hero: 'ALT_CORE_B_AX_01_C',
          wins: 3,
          losses: 0,
          decks: ['AX', 'LY'].map((f) => ({
            games: 1,
            cards: [
              { reference: `ALT_CORE_B_${f}_01_C`, quantity: 1 },
              { reference: `ALT_CORE_B_${f}_10_C`, quantity: 3 },
            ],
          })),
        },
      ],
      error: null,
    });
    fixture.detectChanges();

    const banner = () => fixture.nativeElement.querySelector('.tr-hero-banner') as HTMLElement;
    expect(banner().textContent).toContain('Sierra & Oddball');
    expect(banner().textContent).toContain('Axiom');

    const variants = fixture.nativeElement.querySelectorAll('.tr-deck-variants button') as NodeListOf<HTMLButtonElement>;
    variants[1].click();
    fixture.detectChanges();

    expect(banner().textContent).toContain('Nevenka & Blotch');
    expect(banner().textContent).toContain('Lyra');
    expect(banner().style.backgroundImage).toContain('LY_01');
  });

  it('encodes tournamentId in auth.login() return URL', () => {
    const rawId = '123&next=/evil#frag';
    query$.next(convertToParamMap({ id: rawId }));
    const fixture = setup();
    const req = httpMock.expectOne((r) => r.url === '/api/tournaments/detail');
    req.flush({ error: 'Unauthorized' }, { status: 401, statusText: 'Unauthorized' });
    fixture.detectChanges();

    const btn = fixture.nativeElement.querySelector('button[icon="log-in"]') as HTMLButtonElement;
    btn.click();
    expect(loginSpy).toHaveBeenCalledWith(`/pages/tournament?id=${encodeURIComponent(rawId)}`);
  });

  it('gates duplicate button on decksApi.baseUrl, prepends missing hero, and shows confirmation when deck page is hidden', async () => {
    query$.next(convertToParamMap({ id: 't-dup' }));
    const fixtureHidden = setup({ decksBaseUrl: '' });
    httpMock.expectOne('/api/tournaments/detail?id=t-dup').flush({
      loggedIn: true,
      tournamentId: 't-dup',
      tournamentName: 'Cup',
      players: [
        {
          rank: 1,
          id: 'p1',
          name: 'Alice',
          faction: 'AX',
          hero: 'ALT_CORE_B_AX_01_C',
          wins: 3,
          losses: 0,
          decks: [{ games: 3, cards: [{ reference: 'ALT_CORE_B_AX_10_C', quantity: 3 }] }],
        },
      ],
      error: null,
    });
    fixtureHidden.detectChanges();
    expect(fixtureHidden.nativeElement.querySelector('button[icon="copy-plus"]')).toBeNull();
    TestBed.resetTestingModule();

    const fixture = setup({ decksBaseUrl: 'https://decks.example', deckVisible: false });
    httpMock.expectOne('/api/tournaments/detail?id=t-dup').flush({
      loggedIn: true,
      tournamentId: 't-dup',
      tournamentName: 'Cup',
      players: [
        {
          rank: 1,
          id: 'p1',
          name: 'Alice',
          faction: 'AX',
          hero: 'ALT_CORE_B_AX_01_C',
          wins: 3,
          losses: 0,
          decks: [{ games: 3, cards: [{ reference: 'ALT_CORE_B_AX_10_C', quantity: 3 }] }],
        },
      ],
      error: null,
    });
    fixture.detectChanges();

    const dupBtn = fixture.nativeElement.querySelector('button[icon="copy-plus"]') as HTMLButtonElement;
    expect(dupBtn).not.toBeNull();
    dupBtn.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(createDeckSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        deckCards: [
          { cardReference: 'ALT_CORE_B_AX_01_C', quantity: 1 },
          { cardReference: 'ALT_CORE_B_AX_10_C', quantity: 3 },
        ],
      }),
    );
    const notice = fixture.nativeElement.querySelector('.ac-notice--success[role="status"]');
    expect(notice).not.toBeNull();
  });

  it('shows error feedback when copyDecklist fails', async () => {
    query$.next(convertToParamMap({ id: 't-copy' }));
    const fixture = setup();
    httpMock.expectOne('/api/tournaments/detail?id=t-copy').flush({
      loggedIn: true,
      tournamentId: 't-copy',
      tournamentName: 'Cup',
      players: [
        {
          rank: 1,
          id: 'p1',
          name: 'Alice',
          faction: 'AX',
          hero: 'ALT_CORE_B_AX_01_C',
          wins: 3,
          losses: 0,
          decks: [{ games: 3, cards: [{ reference: 'ALT_CORE_B_AX_10_C', quantity: 3 }] }],
        },
      ],
      error: null,
    });
    fixture.detectChanges();

    const origClipboard = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    });
    try {
      const copyBtn = fixture.nativeElement.querySelector('button[icon="copy"]') as HTMLButtonElement;
      copyBtn.click();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('.ac-notice--danger[role="alert"]')).not.toBeNull();
      expect(copyBtn.textContent).not.toContain('Copié');
    } finally {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: origClipboard });
    }
  });

  it('allows retrying card batch hydration after a transient catalog error', () => {
    let attempts = 0;
    query$.next(convertToParamMap({ id: 't-retry-1' }));
    const fixture = setup({
      batchImpl: (refs: string[]) => {
        attempts++;
        if (attempts === 1) return throwError(() => new Error('network'));
        return of(
          refs.map((r) => ({
            reference: r,
            name: { fr: 'Recovered Hero', en: 'Recovered Hero' },
            cardType: { reference: 'HERO' },
            faction: { code: 'AX', name: 'Axiom' },
          })),
        );
      },
    });

    httpMock.expectOne('/api/tournaments/detail?id=t-retry-1').flush({
      loggedIn: true,
      tournamentId: 't-retry-1',
      players: [
        { rank: 1, id: 'p1', name: 'Alice', faction: 'AX', hero: 'ALT_CORE_B_AX_01_C', wins: 1, losses: 0, decks: [] },
      ],
      error: null,
    });
    fixture.detectChanges();

    // Switching tournaments re-triggers hydration for the previously failed reference
    query$.next(convertToParamMap({ id: 't-retry-2' }));
    httpMock.expectOne('/api/tournaments/detail?id=t-retry-2').flush({
      loggedIn: true,
      tournamentId: 't-retry-2',
      players: [
        { rank: 1, id: 'p1', name: 'Alice', faction: 'AX', hero: 'ALT_CORE_B_AX_01_C', wins: 1, losses: 0, decks: [] },
      ],
      error: null,
    });
    fixture.detectChanges();

    expect(attempts).toBeGreaterThanOrEqual(2);
    expect(fixture.nativeElement.textContent).toContain('Recovered Hero');
  });

  it('returns null from heroBannerStyle on empty URL and resets stale pageTitle across navigation/errors (NCP-012)', () => {
    query$.next(convertToParamMap({ id: 't-title-1' }));
    const fixture = setup();
    const pageTitle = TestBed.inject(PageTitle) as unknown as { set: ReturnType<typeof vi.fn> };
    httpMock.expectOne('/api/tournaments/detail?id=t-title-1').flush({
      loggedIn: true,
      tournamentId: 't-title-1',
      tournamentName: 'Paris Open',
      players: [],
      error: null,
    });
    expect(pageTitle.set).toHaveBeenLastCalledWith('Paris Open');

    const comp = fixture.componentInstance as unknown as { heroBannerStyle: (ref: string) => string | null };
    expect(comp.heroBannerStyle('')).toBeNull();
    expect(comp.heroBannerStyle('not-a-ref')).toBeNull();

    query$.next(convertToParamMap({ id: 't-missing' }));
    httpMock.expectOne('/api/tournaments/detail?id=t-missing').flush({ error: 'nope' }, { status: 404, statusText: 'Not Found' });
    expect(pageTitle.set).toHaveBeenLastCalledWith('Tournoi introuvable');
  });
});
