import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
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

  function setup() {
    overlayOpen = vi.fn();
    batchSpy = vi.fn((refs: string[]) =>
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
      ),
    );

    TestBed.configureTestingModule({
      imports: [TournamentDetailPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { queryParamMap: query$.asObservable() } },
        { provide: AuthService, useValue: { login: vi.fn() } },
        {
          provide: SiteBootstrapService,
          useValue: { siteUrl: (p: string) => p, uiLang: () => 'fr' },
        },
        {
          provide: FeatureAccess,
          useValue: { isPageVisible: () => true, isUrlVisible: () => true, canUse: () => true },
        },
        { provide: PageTitle, useValue: { set: vi.fn() } },
        { provide: CardCatalogService, useValue: { batch: batchSpy } },
        { provide: DecksApiService, useValue: { baseUrl: '', create: vi.fn() } },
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

  it('resolves card/hero names via CardCatalogService, switches variants, renders charts and dispatches ac-hidden-spot', () => {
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

    // Clicking "Détail" opens modal and dispatches ac-hidden-spot
    const spotSpy = vi.fn();
    window.addEventListener('ac-hidden-spot', spotSpy);
    const detailBtn = fixture.nativeElement.querySelector('.tr-chart-footer button') as HTMLButtonElement;
    expect(detailBtn).not.toBeNull();
    detailBtn.click();
    expect(overlayOpen).toHaveBeenCalledTimes(1);
    expect(spotSpy).toHaveBeenCalledTimes(1);
    expect((spotSpy.mock.calls[0][0] as CustomEvent).detail).toBe('tournament-heroes');
    window.removeEventListener('ac-hidden-spot', spotSpy);
  });
});
