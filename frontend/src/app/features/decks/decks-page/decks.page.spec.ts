import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { AuthSession } from '../../../core/host/auth-session';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { AcBreakpointService } from '../../../ui/layout.services';
import { CommunityBuildersService } from '../../shared/domain/community-builders.service';
import { setBgaTesterEnabled } from '../../shared/domain/formats';
import { DecksPage } from './decks.page';

describe('DecksPage reactive BGA tester formats', () => {
  beforeEach(() => {
    localStorage.clear();
    setRuntimeConfigForTests({ services: { decks: '/api/v1/services/decks' } });
    setBgaTesterEnabled(false);
  });

  afterEach(() => {
    setBgaTesterEnabled(false);
    resetRuntimeConfigForTests();
  });

  it('updates format filter options reactively when setBgaTesterEnabled toggles without remounting', async () => {
    TestBed.configureTestingModule({
      imports: [DecksPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'pages/decks', component: DecksPage }]),
        { provide: CommunityBuildersService, useValue: { list: () => of([]) } },
      ],
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/pages/decks?tab=mine');
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(DecksPage);
    fixture.detectChanges();

    const formatValues = () =>
      (fixture.componentInstance as unknown as { formats: (() => { value: string }[]) | { value: string }[] }).formats;
    const readValues = () => {
      const f = formatValues();
      return (typeof f === 'function' ? f() : f).map((o) => o.value);
    };

    expect(readValues()).not.toContain('test');

    setBgaTesterEnabled(true);
    fixture.detectChanges();
    expect(readValues()).toContain('test');

    setBgaTesterEnabled(false);
    fixture.detectChanges();
    expect(readValues()).not.toContain('test');

    http.match(() => true).forEach((r) => r.flush([]));
    fixture.destroy();
  });

  it('renders serverError with role=alert + Retry button and suppresses empty-decks prompt (WND-025)', async () => {
    TestBed.configureTestingModule({
      imports: [DecksPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'pages/decks', component: DecksPage }]),
        { provide: CommunityBuildersService, useValue: { list: () => of([]) } },
        {
          provide: AuthSession,
          useValue: { isLoggedIn: signal(true).asReadonly(), username: signal('alice').asReadonly(), login: () => undefined },
        },
      ],
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/pages/decks?tab=mine');
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(DecksPage);
    fixture.detectChanges();
    TestBed.tick();

    http.expectOne((r) => r.url.endsWith('/api/decks')).flush({}, { status: 500, statusText: 'Server Error' });
    http.match((r) => r.url.endsWith('/api/formats')).forEach((r) => r.flush([]));
    await TestBed.inject(ApplicationRef).whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const alert = el.querySelector<HTMLElement>('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(el.querySelector('.empty')).toBeNull();

    alert!.querySelector<HTMLButtonElement>('button')!.click();
    TestBed.tick();
    http.expectOne((r) => r.url.endsWith('/api/decks')).flush([]);
    await TestBed.inject(ApplicationRef).whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(el.querySelector('.empty')).not.toBeNull();

    fixture.destroy();
  });

  it('puts the tabs, the search and the actions on one bar on a phone in landscape', async () => {
    TestBed.configureTestingModule({
      imports: [DecksPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'pages/decks', component: DecksPage }]),
        { provide: CommunityBuildersService, useValue: { list: () => of([]) } },
      ],
    });
    const bp = TestBed.inject(AcBreakpointService);
    bp.setWidth(844);
    bp.setHeight(390);
    await TestBed.inject(Router).navigateByUrl('/pages/decks?tab=mine');
    const fixture = TestBed.createComponent(DecksPage);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const bar = el.querySelector<HTMLElement>('.one-bar')!;
    expect([...bar.querySelectorAll('[role="tab"]')].map((t) => t.textContent?.trim().split(' · ')[0])).toEqual(['Mes decks', 'Communauté', 'Concours']);
    expect(bar.querySelector('.guest')).not.toBeNull();
    // Nothing else takes the height: no title, filters row, app bar, bottom navigation nor guest notice.
    expect(el.querySelector('.head, .filters, .search-row, ac-app-bar, ac-bottom-nav, .notice.guest')).toBeNull();
    expect(el.querySelector('.grid.rows')).toBeNull();

    TestBed.inject(HttpTestingController).match(() => true).forEach((r) => r.flush([]));
    fixture.destroy();
  });
});
