import { Title } from '@angular/platform-browser';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, TitleStrategy } from '@angular/router';
import { Component } from '@angular/core';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../bootstrap/site-bootstrap.service';
import { PageTitle } from '../host/page-title';
import { AcTitleStrategy } from './ac-title.strategy';

@Component({ template: '' })
class DummyPage {}

describe('AcTitleStrategy & PageTitle', () => {
  afterEach(() => {
    resetRuntimeConfigForTests();
    document.querySelectorAll('meta[name="robots"]').forEach((el) => el.remove());
    document.querySelectorAll('link[rel="canonical"]').forEach((el) => el.remove());
  });

  it('formats route titles and dynamic PageTitle.set() without letting navigation overwrite same-URL dynamic titles', async () => {
    setRuntimeConfigForTests({ siteName: 'AlteredCore' });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'pages/decks', title: 'Decks', component: DummyPage },
          { path: 'pages/decks/d1', title: 'Deck', component: DummyPage },
        ]),
        { provide: TitleStrategy, useClass: AcTitleStrategy },
      ],
    });
    const router = TestBed.inject(Router);
    const title = TestBed.inject(Title);
    const pageTitle = TestBed.inject(PageTitle);

    await router.navigateByUrl('/pages/decks');
    expect(title.getTitle()).toBe('Decks — AlteredCore');

    await router.navigateByUrl('/pages/decks/d1');
    pageTitle.set('Kojo Aggro');
    expect(title.getTitle()).toBe('Kojo Aggro — AlteredCore');

    // Re-running strategy on the same URL preserves the dynamic title.
    const strategy = TestBed.inject(TitleStrategy);
    strategy.updateTitle(router.routerState.snapshot);
    expect(title.getTitle()).toBe('Kojo Aggro — AlteredCore');

    // Navigating to a different URL restores route title management.
    await router.navigateByUrl('/pages/decks');
    expect(title.getTitle()).toBe('Decks — AlteredCore');
  });

  it('updates meta[name="robots"] from route data and restores default on navigation away', async () => {
    const robotsMeta = document.createElement('meta');
    robotsMeta.name = 'robots';
    robotsMeta.content = 'index, follow';
    document.head.appendChild(robotsMeta);
    try {
      setRuntimeConfigForTests({ siteName: 'AlteredCore' });
      TestBed.configureTestingModule({
        providers: [
          provideRouter([
            { path: 'pages/decks', title: 'Decks', component: DummyPage },
            { path: 'pages/design-system', title: 'Design system', data: { robots: 'noindex, nofollow' }, component: DummyPage },
          ]),
          { provide: TitleStrategy, useClass: AcTitleStrategy },
        ],
      });
      const router = TestBed.inject(Router);
      await router.navigateByUrl('/pages/design-system');
      expect(robotsMeta.content).toBe('noindex, nofollow');

      await router.navigateByUrl('/pages/decks');
      expect(robotsMeta.content).toBe('index, follow');
    } finally {
      robotsMeta.remove();
    }
  });
});
