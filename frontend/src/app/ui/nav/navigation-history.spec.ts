import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, NavigationStart, Router, provideRouter, type Event as RouterEvent } from '@angular/router';
import { Subject } from 'rxjs';
import { AcNavigationHistory } from './navigation-history';

@Component({ template: '' })
class Blank {}

describe('AcNavigationHistory', () => {
  let router: Router;
  let history: AcNavigationHistory;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: '**', component: Blank }])],
    });
    router = TestBed.inject(Router);
    history = TestBed.inject(AcNavigationHistory);
  });

  it('cannot go back from the page the app was opened on', async () => {
    await router.navigateByUrl('/decks');
    expect(history.canGoBack).toBe(false);
  });

  it('can go back after an in-app navigation', async () => {
    await router.navigateByUrl('/');
    await router.navigateByUrl('/decks');
    expect(history.canGoBack).toBe(true);
  });

  it('ignores navigations that replace the current entry', async () => {
    await router.navigateByUrl('/decks');
    await router.navigateByUrl('/decks?source=uniques', { replaceUrl: true });
    expect(history.canGoBack).toBe(false);
  });

  it('distinguishes browser Back from browser Forward via restoredState.navigationId', () => {
    TestBed.resetTestingModule();
    const events$ = new Subject<RouterEvent>();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: Router,
          useValue: {
            events: events$.asObservable(),
            currentNavigation: () => null,
          },
        },
      ],
    });
    const nav = TestBed.inject(AcNavigationHistory);

    // Boot on / (id=1) -> push /a (id=2)
    events$.next(new NavigationStart(1, '/', 'imperative'));
    events$.next(new NavigationEnd(1, '/', '/'));
    expect(nav.canGoBack).toBe(false);

    events$.next(new NavigationStart(2, '/a', 'imperative'));
    events$.next(new NavigationEnd(2, '/a', '/a'));
    expect(nav.canGoBack).toBe(true);

    // Browser Back to / (restoredState.navigationId=1)
    events$.next(new NavigationStart(3, '/', 'popstate', { navigationId: 1 }));
    events$.next(new NavigationEnd(3, '/', '/'));
    expect(nav.canGoBack).toBe(false);

    // Browser Forward to /a (restoredState.navigationId=2)
    events$.next(new NavigationStart(4, '/a', 'popstate', { navigationId: 2 }));
    events$.next(new NavigationEnd(4, '/a', '/a'));
    expect(nav.canGoBack).toBe(true);
  });

});
