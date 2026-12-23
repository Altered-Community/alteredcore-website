import { APP_BASE_HREF, LocationStrategy } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Router, UrlSerializer, provideRouter } from '@angular/router';
import { SiteUrlSerializer } from '../../../core/router/site-url.serializer';
import { DEFAULT_HOST_CONFIG, setHostConfig } from '../../../core/host/host-config';
import { deckShareUrl } from './share-url';

describe('deckShareUrl', () => {
  afterEach(() => setHostConfig(DEFAULT_HOST_CONFIG));

  it('builds the site deck page link under the base href', () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: APP_BASE_HREF, useValue: '/alteredcore/' },
        { provide: UrlSerializer, useValue: new SiteUrlSerializer() },
      ],
    });
    const url = deckShareUrl(TestBed.inject(Router), TestBed.inject(LocationStrategy), '01a0-d3a0', 'https://example.org');
    expect(url).toBe('https://example.org/alteredcore/pages/deck?id=01a0-d3a0');
  });

  it('is the link of the page that shows the deck builder, when it has one', () => {
    setHostConfig({ ...DEFAULT_HOST_CONFIG, deckUrl: (id) => `https://app.test/${id}` });
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    expect(deckShareUrl(TestBed.inject(Router), TestBed.inject(LocationStrategy), 'd1')).toBe('https://app.test/d1');
  });
});
