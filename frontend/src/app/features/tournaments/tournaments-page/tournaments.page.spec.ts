import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { TournamentsPage } from './tournaments.page';

describe('TournamentsPage', () => {
  let httpMock: HttpTestingController;

  function setup() {
    TestBed.configureTestingModule({
      imports: [TournamentsPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({})) } },
        { provide: AuthService, useValue: { login: vi.fn(), isLoggedIn: signal(true), username: signal('alice') } },
        { provide: SiteBootstrapService, useValue: { siteUrl: (p: string) => p } },
        { provide: FeatureAccess, useValue: { isPageVisible: () => true, isUrlVisible: () => true } },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(TournamentsPage);
    fixture.detectChanges();
    return fixture;
  }

  afterEach(() => {
    httpMock.verify();
    TestBed.resetTestingModule();
  });

  it('renders .ac-empty outside <ul> when there are no tournaments', () => {
    const fixture = setup();
    httpMock.expectOne('/api/tournaments/list?page=1').flush({
      loggedIn: true,
      modes: [],
      tournaments: [],
      totalCount: 0,
      totalPages: 0,
      page: 1,
      error: null,
    });
    fixture.detectChanges();

    const empty = fixture.nativeElement.querySelector('.ac-empty') as HTMLElement;
    expect(empty).not.toBeNull();
    expect(empty.closest('ul')).toBeNull();
  });

  it('renders tournament rows inside .tr-list without double-padding link wrapper issues', () => {
    const fixture = setup();
    httpMock.expectOne('/api/tournaments/list?page=1').flush({
      loggedIn: true,
      modes: [],
      tournaments: [
        {
          id: 't1',
          name: 'Weekend Open',
          players: 42,
          games: 120,
          mode: { label: 'Standard', color: 'var(--ac-color-primary)' },
          lastGameAt: '2026-05-01',
        },
      ],
      totalCount: 1,
      totalPages: 1,
      page: 1,
      error: null,
    });
    fixture.detectChanges();

    const li = fixture.nativeElement.querySelector('ul.tr-list > li.tr-list__item');
    const link = li?.querySelector('a.ac-list__item');
    expect(li).not.toBeNull();
    expect(link).not.toBeNull();
    expect(link?.querySelector('.tr-row__main')).not.toBeNull();
    expect(link?.querySelector('.tr-row__chevron')).not.toBeNull();
  });

  it('windows pagination buttons with ellipses and prev/next controls on large page counts', () => {
    const fixture = setup();
    httpMock.expectOne('/api/tournaments/list?page=1').flush({
      loggedIn: true,
      modes: [],
      tournaments: [
        {
          id: '42',
          name: '',
          players: 10,
          games: 20,
          mode: { label: '', color: '' },
          lastGameAt: null,
        },
      ],
      totalCount: 400,
      totalPages: 20,
      page: 10,
      error: null,
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Tournoi #42');
    const ellipses = el.querySelectorAll('.ac-pagination__ellipsis');
    expect(ellipses.length).toBe(2);
    const items = Array.from(el.querySelectorAll('.ac-pagination li')).map((li) => li.textContent?.trim());
    expect(items).toEqual(['Précédent', '1', '…', '8', '9', '10', '11', '12', '…', '20', 'Suivant']);
  });

  it('normalizes non-integer, negative, zero, and Infinity ?page= query params to page 1 (NCP-012)', () => {
    for (const raw of ['1.5', 'Infinity', '0', '-4', 'abc', '2e2']) {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [TournamentsPage],
        providers: [
          provideHttpClient(),
          provideHttpClientTesting(),
          provideRouter([]),
          { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ page: raw })) } },
          { provide: AuthService, useValue: { login: vi.fn(), isLoggedIn: signal(true), username: signal('alice') } },
          { provide: SiteBootstrapService, useValue: { siteUrl: (p: string) => p } },
          { provide: FeatureAccess, useValue: { isPageVisible: () => true, isUrlVisible: () => true } },
        ],
      });
      httpMock = TestBed.inject(HttpTestingController);
      const fixture = TestBed.createComponent(TournamentsPage);
      fixture.detectChanges();
      httpMock.expectOne('/api/tournaments/list?page=1').flush({
        loggedIn: true,
        modes: [],
        tournaments: [],
        totalCount: 0,
        totalPages: 0,
        page: 1,
        error: null,
      });
      httpMock.verify();
    }
  });
});
