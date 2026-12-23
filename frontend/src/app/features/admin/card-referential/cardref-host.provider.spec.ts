import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  resetRuntimeConfigForTests,
  setRuntimeConfigForTests,
} from '@ac/core/bootstrap/site-bootstrap.service';
import { PageTitle } from '@ac/core/router/ac-title.strategy';
import { ThemeService } from '@ac/core/theme/theme.service';
import { ALTERED_CORE, provideCardReferentialHost } from './cardref-host.provider';

describe('provideCardReferentialHost', () => {
  beforeEach(() => {
    setRuntimeConfigForTests({
      baseUrl: '/site',
      siteName: 'AlteredTest',
      lang: 'fr',
      uiLang: 'fr',
      csrf: 'tok-initial',
      services: {
        cards: 'https://cards.test',
        cdn: 'https://cdn.test',
        communityCdn: 'https://community.test',
        uniques: 'https://search.test',
      },
    });
  });

  afterEach(() => {
    resetRuntimeConfigForTests();
    TestBed.resetTestingModule();
  });

  it('exposes live SiteBootstrapService, ThemeService, and PageTitle values', () => {
    const setTitleSpy = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideCardReferentialHost(),
        { provide: PageTitle, useValue: { set: setTitleSpy } },
      ],
    });

    const host = TestBed.inject(ALTERED_CORE);
    const theme = TestBed.inject(ThemeService);

    expect(host.baseUrl).toBe('/site');
    expect(host.siteName).toBe('AlteredTest');
    expect(host.lang).toBe('fr');
    expect(host.csrf).toBe('tok-initial');
    expect(host.services).toEqual({
      cards: 'https://cards.test',
      cdn: 'https://cdn.test',
      communityCdn: 'https://community.test',
      uniques: 'https://search.test',
    });
    expect(host.page.slug).toBe('cardref-cards');
    expect(host.page.apiUrl).toBe('/site/api/card-referential/');
    expect(host.page.assetsUrl).toBe('/site/assets/card-renderer');
    expect(host.page.basePath).toBe('/site/admin/cardref');

    theme.setTheme(true);
    expect(host.theme).toBe('dark');
    theme.setTheme(false);
    expect(host.theme).toBe('light');

    host.setTitle('Cartes');
    expect(setTitleSpy).toHaveBeenCalledWith('Cartes');
  });
});
