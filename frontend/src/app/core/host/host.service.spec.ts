import { effect } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DEFAULT_HOST_CONFIG, setHostConfig } from './host-config';
import { HostService } from './host.service';

describe('HostService', () => {
  afterEach(() => setHostConfig(DEFAULT_HOST_CONFIG));

  it('works without a site: the public card services, no account service', () => {
    const host = TestBed.inject(HostService);
    expect(host.cardsApiUrl()).toBe('https://cards.alteredcore.org');
    expect(host.decksApiUrl()).toBe('');
    expect(host.collectionApiUrl()).toBe('');
    expect(host.siteUrl('api/x')).toBe('/api/x');
  });

  it('follows the page, and only wakes up the readers of what changed', () => {
    const host = TestBed.inject(HostService);
    const seen: string[] = [];
    TestBed.runInInjectionContext(() => effect(() => void seen.push(host.decksApiUrl())));
    TestBed.tick();
    setHostConfig({ ...DEFAULT_HOST_CONFIG, csrf: 'next' });
    TestBed.tick();
    setHostConfig({ ...DEFAULT_HOST_CONFIG, baseUrl: '/re/', services: { ...DEFAULT_HOST_CONFIG.services, decks: 'https://decks.test' } });
    TestBed.tick();
    expect(seen).toEqual(['', 'https://decks.test']);
    expect(host.siteUrl('/api/x')).toBe('/re/api/x');
  });
});
