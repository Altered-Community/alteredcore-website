import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthSession } from '../../../core/auth/auth.service';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { flushFormats } from '../../shared/domain/formats.testing';
import { CardSearchStore } from '../card-search.store';
import { SearchResults } from './search-results';

function makeAuth(loggedIn: boolean): AuthSession {
  const isLoggedIn = signal(loggedIn).asReadonly();
  const username = signal(loggedIn ? 'alice' : null).asReadonly();
  return { isLoggedIn, username, login: () => undefined };
}

describe('SearchResults digital ownership read-only badge', () => {
  const origResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    TestBed.resetTestingModule();
    if (!globalThis.ResizeObserver) {
      globalThis.ResizeObserver = class {
        observe(): void {
          /* noop */
        }
        unobserve(): void {
          /* noop */
        }
        disconnect(): void {
          /* noop */
        }
      };
    }
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    globalThis.ResizeObserver = origResizeObserver;
    resetRuntimeConfigForTests();
  });

  async function setupOwned(opts: { browse: boolean; layout?: 'grid' | 'list'; ownedQty: number; physicalQty?: number }) {
    setRuntimeConfigForTests({
      services: {
        cards: 'https://cards.alteredcore.org',
        cdn: 'https://cdn.alteredcore.org',
        uniques: 'https://search.altered.re',
        collection: '/api/v1/services/collection',
        ownership: '/api/v1/services/ownership',
      },
      flags: { collectionMode: true, ownershipActive: true },
    });
    TestBed.configureTestingModule({
      imports: [SearchResults],
      providers: [
        CardSearchStore,
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthSession, useValue: makeAuth(true) },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const store = TestBed.inject(CardSearchStore);
    const fixture = TestBed.createComponent(SearchResults);
    fixture.componentRef.setInput('browse', opts.browse);
    fixture.componentRef.setInput('source', 'owned');
    fixture.componentRef.setInput('layout', opts.layout ?? 'grid');
    fixture.detectChanges();
    flushFormats(http);

    // Flush physical collection with a distinct quantity to ensure ownership display uses card.quantity instead.
    http.match((r) => r.url.endsWith('/api/collection')).forEach((r) =>
      r.flush([{ id: 10, cardReference: 'ALT_CORE_B_AX_01_C', quantity: opts.physicalQty ?? 1 }]),
    );

    store.configure('owned', null);
    TestBed.tick();
    const ownedReq = http.expectOne((r) => r.url.includes('/api/cards/ownership-search'));
    ownedReq.flush({
      member: [
        {
          cardReference: 'ALT_CORE_B_AX_01_C',
          name: 'Akesha',
          quantity: opts.ownedQty,
          rarity: { reference: 'COMMON' },
          faction: 'AX',
        },
      ],
      totalItems: 1,
      lastPage: 1,
    });
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const cleanup = () => {
      http.match(() => true).forEach((r) => {
        if (!r.cancelled) r.flush({});
      });
      fixture.destroy();
    };
    return { fixture, el, cleanup };
  }

  it('displays read-only digital ownership copy badge (×N) in grid mode instead of physical collection stepper', async () => {
    const { el, cleanup } = await setupOwned({ browse: true, layout: 'grid', ownedQty: 4, physicalQty: 1 });
    const tile = el.querySelector('ac-card-tile');
    expect(tile).not.toBeNull();
    expect(tile!.querySelector('.qty')?.textContent?.trim()).toBe('×4');
    expect(tile!.querySelector('ac-stepper')).toBeNull();
    expect(tile!.querySelector('ac-card-add')).toBeNull();
    cleanup();
  });

  it('displays read-only digital ownership copy badge (×N) in list mode without stepper', async () => {
    const { el, cleanup } = await setupOwned({ browse: true, layout: 'list', ownedQty: 2, physicalQty: 1 });
    const row = el.querySelector('ac-deck-row');
    expect(row).not.toBeNull();
    expect(row!.querySelector('.qty')?.textContent?.trim()).toBe('×2');
    expect(row!.querySelector('ac-stepper')).toBeNull();
    cleanup();
  });

  it('keeps editable deck controls in editor mode (browse=false) on the owned tab', async () => {
    const { el, cleanup } = await setupOwned({ browse: false, layout: 'grid', ownedQty: 3 });
    const tile = el.querySelector('ac-card-tile');
    expect(tile).not.toBeNull();
    expect(tile!.querySelector('ac-card-add')).not.toBeNull();
    cleanup();
  });

  it('exposes physical collection steppers, aria-busy, and zoom button in browse list view (WND-019)', async () => {
    setRuntimeConfigForTests({
      services: {
        cards: 'https://cards.alteredcore.org',
        cdn: 'https://cdn.alteredcore.org',
        uniques: 'https://search.altered.re',
        collection: '/api/v1/services/collection',
      },
      flags: { collectionMode: true },
    });
    TestBed.configureTestingModule({
      imports: [SearchResults],
      providers: [
        CardSearchStore,
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthSession, useValue: makeAuth(true) },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const store = TestBed.inject(CardSearchStore);
    const fixture = TestBed.createComponent(SearchResults);
    fixture.componentRef.setInput('browse', true);
    fixture.componentRef.setInput('source', 'all');
    fixture.componentRef.setInput('layout', 'list');
    fixture.detectChanges();
    flushFormats(http);
    http.match((r) => r.url.endsWith('/api/collection')).forEach((r) =>
      r.flush([{ id: 10, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 2 }]),
    );
    store.configure('all', null);
    TestBed.tick();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.list')?.getAttribute('aria-busy')).toBe('true');

    http.expectOne((r) => r.url.includes('/api/v2/search')).flush({
      iter: { total: 1, page: 1 },
      cards: [{ reference: 'ALT_CORE_B_AX_01_C', name: { en: 'Akesha' }, rarity: { reference: 'COMMON' } }],
    });
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();

    expect(el.querySelector('.list')?.getAttribute('aria-busy')).toBe('false');
    expect(el.querySelector('.list ac-stepper')).not.toBeNull();
    expect(el.querySelector('.list button[aria-label*="Agrandir"]')).not.toBeNull();
    http.match(() => true).forEach((r) => {
      if (!r.cancelled) r.flush({});
    });
    fixture.destroy();
  });

  it('replaces skeleton DOM nodes when loaded cards arrive so initial skeletons never shift offscreen (CLS)', async () => {
    setRuntimeConfigForTests({
      services: {
        cards: 'https://cards.alteredcore.org',
        cdn: 'https://cdn.alteredcore.org',
        uniques: 'https://search.altered.re',
      },
      flags: {},
    });
    TestBed.configureTestingModule({
      imports: [SearchResults],
      providers: [
        CardSearchStore,
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthSession, useValue: makeAuth(false) },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const store = TestBed.inject(CardSearchStore);
    const fixture = TestBed.createComponent(SearchResults);
    fixture.componentRef.setInput('browse', true);
    fixture.componentRef.setInput('source', 'all');
    fixture.componentRef.setInput('layout', 'grid');
    fixture.detectChanges();
    flushFormats(http);

    store.setWantMore(true);
    store.configure('all', null);
    TestBed.tick();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const initial = Array.from(el.querySelectorAll('span.ac-skeleton--card'));
    const initialContainer = initial[0]?.parentElement;
    expect(initial.length).toBe(6);
    expect(initialContainer).not.toBeNull();

    http.expectOne((r) => r.url.includes('/api/v2/search')).flush({
      iter: { total: 100, page: 1 },
      cards: [{ reference: 'ALT_CORE_B_AX_01_C', name: { en: 'Akesha' }, rarity: { reference: 'COMMON' } }],
    });
    await new Promise((r) => setTimeout(r));
    TestBed.tick();
    fixture.detectChanges();

    const tail = Array.from(el.querySelectorAll('span.ac-skeleton--card'));
    expect(tail.length).toBe(3);
    expect(tail[0]?.parentElement).not.toBe(initialContainer);
    for (const node of tail) {
      expect(initial.includes(node)).toBe(false);
      // NCD-010: skeletons live outside role="list"
      expect(node.closest('[role="list"]')).toBeNull();
    }
    // NCD-010: aria-setsize reflects total known results, not only loaded slice
    expect(el.querySelector('ac-card-tile')?.getAttribute('aria-setsize')).toBe('100');

    http.match(() => true).forEach((r) => {
      if (!r.cancelled) r.flush({ iter: { total: 100, page: 2 }, cards: [] });
    });
    fixture.destroy();
  });

  it('caps physical collection stepper at 1 for Uniques, shows detailed Unique list rows, and calls auth.login() on guest account tab (FV-2, V-M18, V-M19)', async () => {
    const login = vi.fn();
    setRuntimeConfigForTests({
      services: {
        cards: 'https://cards.alteredcore.org',
        cdn: 'https://cdn.alteredcore.org',
        uniques: 'https://search.altered.re',
        collection: '/api/v1/services/collection',
      },
      flags: { collectionMode: true },
    });
    const loggedIn = signal(true);
    TestBed.configureTestingModule({
      imports: [SearchResults],
      providers: [
        CardSearchStore,
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthSession, useValue: { isLoggedIn: loggedIn.asReadonly(), username: signal('alice').asReadonly(), login } },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const store = TestBed.inject(CardSearchStore);
    const fixture = TestBed.createComponent(SearchResults);
    fixture.componentRef.setInput('browse', true);
    fixture.componentRef.setInput('source', 'all');
    fixture.componentRef.setInput('layout', 'list');
    fixture.detectChanges();
    flushFormats(http);
    http.match((r) => r.url.endsWith('/api/collection')).forEach((r) => r.flush([]));

    store.configure('all', null);
    TestBed.tick();
    http.expectOne((r) => r.url.includes('/api/v2/search')).flush({
      iter: { total: 1, page: 1 },
      cards: [
        {
          reference: 'ALT_CORE_B_AX_04_U_42',
          name: { fr_FR: 'Élémentaire de Kélon' },
          faction: { code: 'AX', name: 'Axiom' },
          rarity: { reference: 'UNIQUE' },
          mainCost: 2,
          recallCost: 3,
          forestPower: 2,
          mountainPower: 1,
          oceanPower: 0,
          mainEffect: { fr_FR: '{J} Piochez une carte.' },
        },
      ],
    });
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('ac-deck-row .powers')).not.toBeNull();
    expect(el.querySelector('ac-deck-row .costs')).not.toBeNull();
    expect(el.querySelector('ac-deck-row .effect-preview')?.textContent).toContain('Piochez');
    const rowCmp = fixture.debugElement.query((d) => d.name === 'ac-deck-row')?.componentInstance as { max: () => number };
    expect(rowCmp.max()).toBe(1);

    // Signed out on account tab calls auth.login() button instead of raw routerLink="/pages/login"
    loggedIn.set(false);
    fixture.componentRef.setInput('source', 'favorites');
    fixture.detectChanges();
    const loginBtn = el.querySelector<HTMLButtonElement>('.state button');
    expect(loginBtn).not.toBeNull();
    loginBtn!.click();
    expect(login).toHaveBeenCalledTimes(1);

    http.match(() => true).forEach((r) => {
      if (!r.cancelled) r.flush({});
    });
    fixture.destroy();
  });
});
