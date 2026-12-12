import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { EventsPage } from './events.page';

describe('EventsPage', () => {
  let httpMock: HttpTestingController;

  afterEach(() => {
    httpMock.verify();
    TestBed.resetTestingModule();
  });

  it('hides Frontier legend on physical filter, shows Frontier day detail & brand logos, and renders BGA metadata in local timezone', async () => {
    TestBed.configureTestingModule({
      imports: [EventsPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SiteBootstrapService, useValue: { siteUrl: (p: string) => p, uiLang: () => 'fr' } },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(EventsPage);
    fixture.detectChanges();

    const today = new Date();
    const y = today.getFullYear();
    const m = String(today.getMonth() + 1).padStart(2, '0');
    const dayStr = `${y}-${m}-10`;

    httpMock.expectOne('/api/events/state').flush({
      error: false,
      isSearch: false,
      totalResults: 1,
      physical: [
        {
          id: 'p1',
          name: 'Local Store Showdown',
          date: `${dayStr}T14:00:00Z`,
          formattedDate: '10/05/2026',
          start_instant_iso: `${dayStr}T14:00:00Z`,
          start_has_time: true,
          location: 'Paris',
          format: 'Standard',
          players: '16 / 32',
          distance: 4.5,
          description: '',
          url: 'https://att.example/p1',
          source: 'physical',
        },
      ],
      bga: [
        {
          id: 101,
          name: 'Frontier Cup',
          series: 'Re:Union Series',
          date: dayStr,
          start_instant_iso: `${dayStr}T18:00:00Z`,
          start_has_time: true,
          format: 'Swiss',
          deck_format: 'Frontier',
          game_mode: 'Normal',
          game_pace: 'Real-Time',
          max_players: 64,
          allow_undo: false,
          game_duration: '30 min',
          progress: 0.6,
          status: 'progress',
          url: 'https://bga.example/101',
          frontierColor: '#2f6fed',
          source: 'bga',
        },
      ],
      bgaExportedAt: null,
      bgaFilterOpts: { formats: ['Swiss'], decks: ['Frontier'], paces: ['Real-Time'] },
      bgaListUrl: 'https://bga.example',
      frontierSeasons: [
        {
          id: 'fs1',
          name: 'Frontier #7',
          start_date: `${y}-${m}-01`,
          end_date: `${y}-${m}-28`,
          color: '#2f6fed',
        },
      ],
      frontierLogoUrl: '/uploads/frontier.png',
      eventBrands: [
        {
          id: 'brand1',
          name: 'Re:Union',
          match_name: 'Frontier Cup',
          match_series: '',
          source: 'bga',
          show_every_weekday: false,
          logo_url: '/uploads/reunion.png',
        },
      ],
    });
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    // Frontier legend visible under 'all'
    expect(el.querySelector('.events-frontier-legend')).not.toBeNull();
    // Brand logo rendered on calendar cell
    expect(el.querySelector('img.events-cal-brand-logo--day')).not.toBeNull();

    // Click day 10 to open day detail panel
    const dayBtns = Array.from(el.querySelectorAll('button.events-cal-day')) as HTMLButtonElement[];
    const day10Btn = dayBtns.find((b) => b.querySelector('.events-cal-day-num')?.textContent?.trim() === '10');
    expect(day10Btn).toBeDefined();
    day10Btn!.click();
    fixture.detectChanges();

    const panelText = el.querySelector('.events-day-panel')?.textContent ?? '';
    expect(panelText).toContain('Frontier #7');
    expect(panelText).toContain('Durée du pool');
    expect(panelText).toContain('Annulation désactivée');
    expect(panelText).toContain('30 min');
    expect(panelText).toContain('60%');
    expect(panelText).toContain('Normal');
    expect(el.querySelector('.events-day-item--frontier')).not.toBeNull();
    expect(el.querySelector('.events-day-panel img.events-cal-brand-logo--card')).not.toBeNull();

    // Switch source filter to 'physical' -> Frontier legend and Frontier day block disappear
    const filterBtns = Array.from(el.querySelectorAll('.events-source-filters button')) as HTMLButtonElement[];
    filterBtns[1].click(); // 'Physique'
    fixture.detectChanges();

    expect(el.querySelector('.events-frontier-legend')).toBeNull();
    expect(el.querySelector('.events-frontier-day-list')).toBeNull();

    // Switch to BGA tab -> local formatted date (not raw YYYY-MM-DD) & extra fields rendered
    const tabs = Array.from(el.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];
    tabs[2].click();
    fixture.detectChanges();

    const bgaCardText = el.querySelector('.events-card--frontier')?.textContent ?? '';
    expect(bgaCardText).not.toContain(dayStr);
    expect(bgaCardText).toContain('Annulation désactivée');
    expect(bgaCardText).toContain('30 min');
    expect(bgaCardText).toContain('60%');
    expect(bgaCardText).toContain('Normal');
  });

  it('displays the error alert banner with retry button on calendar, physical, and bga tabs', async () => {
    TestBed.configureTestingModule({
      imports: [EventsPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SiteBootstrapService, useValue: { siteUrl: (p: string) => p, uiLang: () => 'fr' } },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(EventsPage);
    fixture.detectChanges();

    httpMock.expectOne('/api/events/state').flush('boom', { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const tabs = Array.from(el.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];

    // Default calendar tab shows alert
    expect(el.querySelector('.ac-notice--danger[role="alert"]')).not.toBeNull();
    // Physical tab shows alert
    tabs[1].click();
    fixture.detectChanges();
    expect(el.querySelector('.ac-notice--danger[role="alert"]')).not.toBeNull();
    // BGA tab shows alert and suppresses misleading empty-filter state
    tabs[2].click();
    fixture.detectChanges();
    expect(el.querySelector('.ac-notice--danger[role="alert"]')).not.toBeNull();
    expect(el.querySelector('.ac-empty')).toBeNull();

    // Retry triggers a fresh fetchState()
    const retryBtn = el.querySelector<HTMLButtonElement>('.ac-notice--danger button');
    expect(retryBtn).not.toBeNull();
    retryBtn!.click();
    fixture.detectChanges();
    httpMock.expectOne('/api/events/state').flush({
      error: false,
      isSearch: false,
      totalResults: 0,
      physical: [],
      bga: [],
      bgaExportedAt: null,
      bgaFilterOpts: { formats: [], decks: [], paces: [] },
      bgaListUrl: '',
      frontierSeasons: [],
      frontierLogoUrl: '',
      eventBrands: [],
    });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('.ac-notice--danger[role="alert"]')).toBeNull();
  });

  it('ignores stale out-of-order fetchState() responses', async () => {
    TestBed.configureTestingModule({
      imports: [EventsPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SiteBootstrapService, useValue: { siteUrl: (p: string) => p, uiLang: () => 'fr' } },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(EventsPage);
    fixture.detectChanges();

    const firstReq = httpMock.expectOne('/api/events/state');

    // Trigger a second overlapping request before the first resolves
    const page = fixture.componentInstance as unknown as { fetchState: (withFilters?: boolean) => Promise<void> };
    void page.fetchState(false);
    const secondReq = httpMock.expectOne('/api/events/state');

    // Resolve the newer request first
    secondReq.flush({
      error: false,
      isSearch: false,
      totalResults: 1,
      physical: [
        {
          id: 'fresh',
          name: 'Fresh Event',
          date: '2026-05-20',
          formattedDate: '20/05/2026',
          start_instant_iso: null,
          start_has_time: false,
          location: 'Lyon',
          format: 'Standard',
          players: '',
          distance: null,
          description: '',
          url: '',
          source: 'physical',
        },
      ],
      bga: [],
      bgaExportedAt: null,
      bgaFilterOpts: { formats: [], decks: [], paces: [] },
      bgaListUrl: '',
      frontierSeasons: [],
      frontierLogoUrl: '',
      eventBrands: [],
    });
    await fixture.whenStable();
    fixture.detectChanges();

    // Now resolve the older stale request; it must be ignored
    firstReq.flush({
      error: false,
      isSearch: false,
      totalResults: 1,
      physical: [
        {
          id: 'stale',
          name: 'Stale Event',
          date: '2026-05-10',
          formattedDate: '10/05/2026',
          start_instant_iso: null,
          start_has_time: false,
          location: 'Old',
          format: 'Standard',
          players: '',
          distance: null,
          description: '',
          url: '',
          source: 'physical',
        },
      ],
      bga: [],
      bgaExportedAt: null,
      bgaFilterOpts: { formats: [], decks: [], paces: [] },
      bgaListUrl: '',
      frontierSeasons: [],
      frontierLogoUrl: '',
      eventBrands: [],
    });
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const tabs = Array.from(el.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];
    tabs[1].click();
    fixture.detectChanges();
    expect(el.textContent).toContain('Fresh Event');
    expect(el.textContent).not.toContain('Stale Event');
  });

  it('rounds GPS coordinates to 3 decimals, guards concurrent geolocate(), keeps tab when user switches mid-search, and avoids Plugin term (NCP-007, NCP-013)', async () => {
    TestBed.configureTestingModule({
      imports: [EventsPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SiteBootstrapService, useValue: { siteUrl: (p: string) => p, uiLang: () => 'fr' } },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(EventsPage);
    fixture.detectChanges();
    const emptyPayload = {
      error: false,
      isSearch: false,
      totalResults: 0,
      physical: [],
      bga: [],
      bgaExportedAt: null,
      bgaFilterOpts: { formats: [], decks: [], paces: [] },
      bgaListUrl: '',
      frontierSeasons: [],
      frontierLogoUrl: '',
      eventBrands: [],
    };
    httpMock.expectOne('/api/events/state').flush(emptyPayload);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.events-credit')?.textContent).toContain('Module par');
    expect(el.querySelector('.events-credit')?.textContent).not.toContain('Plugin');

    let savedSuccess: ((pos: GeolocationPosition) => void) | null = null;
    let geoCalls = 0;
    const origGeo = navigator.geolocation;
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (ok: (pos: GeolocationPosition) => void) => {
          geoCalls++;
          savedSuccess = ok;
        },
      },
    });
    try {
      const page = fixture.componentInstance as unknown as {
        geolocate: () => void;
        activeTab: { (): string; set: (v: 'calendar' | 'physical' | 'bga') => void };
      };
      page.geolocate();
      page.geolocate();
      expect(geoCalls).toBe(1);

      // Deliver high-precision GPS coords -> must be rounded to 3 decimals in query string
      savedSuccess!({ coords: { latitude: 48.85661412345678, longitude: 2.35222198765432 } } as GeolocationPosition);
      const req = httpMock.expectOne((r) => r.url === '/api/events/state');
      expect(req.request.params.get('lat')).toBe('48.857');
      expect(req.request.params.get('lon')).toBe('2.352');

      // User switches to BGA tab while search is in flight -> tab must NOT be hijacked back to physical
      page.activeTab.set('bga');
      req.flush({ ...emptyPayload, isSearch: true });
      await fixture.whenStable();
      expect(page.activeTab()).toBe('bga');
    } finally {
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: origGeo });
    }
  });
});
