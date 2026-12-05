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
});
