import { DOCUMENT } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it } from 'vitest';
import { AuthSession } from '../auth/auth.service';
import {
  initRuntimeBootstrap,
  resetRuntimeConfigForTests,
  type RuntimeConfigPatch,
} from '../bootstrap/site-bootstrap.service';
import { prefetchInitialRoute, takePrefetched, clearPrefetched } from '../http/prefetch';
import { AcFeatureLink } from '../../ui/feature-link/feature-link';
import { AcRichContent } from '../../ui/rich-content/rich-content';
import { FavoritesService } from '../../features/shared/domain/favorites.service';
import { FeatureAccess } from './feature-access.service';
import { FEATURE_BY_SLUG, FEATURE_IDS, extractPageSlug, stripBaseUrlFromPath } from './feature-manifest';

function mountBootstrap(patch: RuntimeConfigPatch): void {
  document.getElementById('ac-bootstrap')?.remove();
  const script = document.createElement('script');
  script.id = 'ac-bootstrap';
  script.type = 'application/json';
  script.textContent = JSON.stringify(patch);
  document.body.appendChild(script);
  initRuntimeBootstrap(document);
}

@Component({
  imports: [AcFeatureLink],
  template: `<ac-feature-link path="/pages/card" [queryParams]="{ ref: 'ALT_1' }" linkClass="my-link">Card Name</ac-feature-link>`,
})
class LinkHostComponent {}

@Component({
  imports: [AcRichContent],
  template: `<ac-rich-content [html]="html" [trusted]="true" />`,
})
class RichHostComponent {
  html = '<p>See <a href="/pages/events">Events</a> and <a href="/pages/news">News</a></p>';
}

describe('FeatureAccess & feature-aware seams', () => {
  afterEach(() => {
    document.getElementById('ac-bootstrap')?.remove();
    resetRuntimeConfigForTests();
    clearPrefetched();
    TestBed.resetTestingModule();
  });

  it('derives alias visibility from the shared feature manifest even when only disabledFeatures is set', () => {
    mountBootstrap({
      baseUrl: '',
      flags: { disabledFeatures: ['ownership'] },
      user: { id: 1, username: 'Admin', email: null, sub: null, isAdmin: true },
    });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: DOCUMENT, useValue: document }],
    });
    const access = TestBed.inject(FeatureAccess);

    expect(access.isActive('ownership')).toBe(false);
    expect(access.isPageVisible('ownership')).toBe(false);
    expect(access.isPageVisible('alt-arts')).toBe(false);
    expect(access.isPageVisible('ownership-alt-arts')).toBe(false);
    expect(access.isPageVisible('history')).toBe(false);
    expect(access.isUrlVisible('/pages/boosters?tab=1')).toBe(false);
    expect(access.isPageVisible('cards')).toBe(true);
  });

  it('AcFeatureLink renders an anchor when visible and degrades to a span when the target feature is disabled', () => {
    mountBootstrap({
      baseUrl: '',
      flags: { disabledFeatures: ['cards'] },
    });
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: DOCUMENT, useValue: document }],
    });

    const fixture = TestBed.createComponent(LinkHostComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('a')).toBeNull();
    const fallback = fixture.nativeElement.querySelector('span.my-link');
    expect(fallback?.textContent?.trim()).toBe('Card Name');
  });

  it('AcRichContent neutralizes blocked feature anchors to plain spans while keeping active links', () => {
    mountBootstrap({
      baseUrl: '',
      flags: { disabledFeatures: ['events'] },
    });
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: DOCUMENT, useValue: document }],
    });

    const fixture = TestBed.createComponent(RichHostComponent);
    fixture.detectChanges();
    const anchors = Array.from(fixture.nativeElement.querySelectorAll('a')) as HTMLAnchorElement[];
    expect(anchors.map((a) => a.getAttribute('href'))).toEqual(['/pages/news']);
    expect(fixture.nativeElement.textContent).toContain('See Events and News');
  });

  it('FavoritesService skips eager API calls when the cards feature is disabled', () => {
    mountBootstrap({
      baseUrl: '',
      flags: { disabledFeatures: ['cards'] },
      user: { id: 1, username: 'alice', email: null, sub: 'sub-1', isAdmin: false },
    });
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DOCUMENT, useValue: document },
        {
          provide: AuthSession,
          useValue: { isLoggedIn: () => true, username: () => 'alice' },
        },
      ],
    });
    const fav = TestBed.inject(FavoritesService);
    TestBed.flushEffects();
    const http = TestBed.inject(HttpTestingController);

    expect(fav.enabled()).toBe(false);
    http.expectNone((req) => req.url.includes('/api/cards/favorites-search'));
  });

  it('prefetchInitialRoute skips deck prefetch when rebuilder is disabled or decks page is hidden for non-admins', () => {
    const payload = initRuntimeBootstrap(null);
    const hiddenForGuest = {
      ...payload,
      services: { ...payload.services, decks: '/api/v1/services/decks' },
      flags: { ...payload.flags, hiddenFeatureSlugs: ['decks'] },
      user: null,
    };
    prefetchInitialRoute(hiddenForGuest, '/pages/deck', '?id=abc123');
    expect(takePrefetched('/api/v1/services/decks/api/decks/abc123?locale=fr')).toBeUndefined();
  });

  it('manifest exposes every feature module ID and maps canonical + alias slugs to owners', () => {
    expect(FEATURE_IDS.length).toBeGreaterThanOrEqual(10);
    expect(FEATURE_BY_SLUG.get('alt-arts')).toBe('ownership');
    expect(FEATURE_BY_SLUG.get('ownership-alt-arts')).toBe('ownership');
    expect(FEATURE_BY_SLUG.get('deckbuilder')).toBe('rebuilder');
    expect(FEATURE_BY_SLUG.get('vote')).toBe('deck-vote');
    expect(FEATURE_BY_SLUG.get('equinox-import')).toBe('equinox-import');
    expect(FEATURE_BY_SLUG.get('rules')).toBe('rules');
  });

  it('stripBaseUrlFromPath checks path boundaries and extractPageSlug handles relative baseUrl on absolute same-origin URLs', () => {
    expect(stripBaseUrlFromPath('/apple/pages/cards', '/app')).toBe('/apple/pages/cards');
    expect(stripBaseUrlFromPath('/app/pages/cards', '/app')).toBe('/pages/cards');
    expect(stripBaseUrlFromPath('/app', '/app')).toBe('/');
    expect(extractPageSlug('https://example.org/sub/pages/events?tab=1', '/sub', 'https://example.org')).toBe('events');
    expect(extractPageSlug('https://evil.org/sub/pages/events', '/sub', 'https://example.org')).toBeNull();
  });
});
