import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { AcOverlayRef, AcOverlayService } from '../../../ui/overlay';
import { CardCatalogService } from '../../shared/domain/card-catalog.service';
import { DeckVoteDetailOverlay, type DeckVoteDetailData } from './deck-vote-detail.overlay';
import { DeckVotePage } from './deck-vote.page';

describe('DeckVotePage & DeckVoteDetailOverlay', () => {
  let httpMock: HttpTestingController;
  let overlayOpen: ReturnType<typeof vi.fn>;

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('shows Paris time notice, voting rules, legend, tier labels, a11y attributes, and read-only decks in "before" state', async () => {
    overlayOpen = vi.fn();
    TestBed.configureTestingModule({
      imports: [DeckVotePage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { isLoggedIn: signal(true).asReadonly(), login: vi.fn() } },
        { provide: SiteBootstrapService, useValue: { siteUrl: (p: string) => p } },
        { provide: AcOverlayService, useValue: { open: overlayOpen } },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(DeckVotePage);
    fixture.detectChanges();

    httpMock.expectOne('/api/deck-vote/state').flush({
      state: 'before',
      opensAt: '15/06/2026 18:00',
      tiers: [
        { points: 5, letter: 'S', label: 'Je le veux' },
        { points: 4, letter: 'A', label: 'Très bon' },
      ],
      decks: [
        {
          id: 'd1',
          faction: 'Axiom',
          author: 'Alice',
          difficulty: 'Easy',
          archetypes: ['Combo'],
          url: '/pages/deck?id=1',
          explanation: 'Fast combo deck',
          hero: 'Sierra & Oddball',
          heroRef: 'ALT_CORE_B_AX_01_C',
          cards: [],
        },
        {
          id: 'd2',
          faction: 'Bravos',
          author: 'Bob',
          difficulty: 'Complex',
          archetypes: ['Aggro'],
          url: '/pages/deck?id=2',
          explanation: '',
          hero: 'Kojo & Booda',
          heroRef: 'ALT_CORE_B_BR_01_C',
          cards: [],
        },
      ],
      votes: { d1: { tier: null, frustrating: true } },
      placed: 0,
      emoji: {
        Easy: '🟩',
        Medium: '🟧',
        Complex: '🟥',
        Combo: '⚙️',
        Aggro: '🐺',
        Balanced: '⚖️',
        Control: '🧠',
        Buildup: '🏛️',
      },
    });
    await fixture.whenStable();
    fixture.detectChanges();
    httpMock.verify();

    const el = fixture.nativeElement as HTMLElement;
    const text = el.textContent ?? '';
    expect(text).toContain('15/06/2026 18:00');
    expect(text).toContain('heure de Paris');
    expect(text).toContain('Comment noter');
    expect(text).toContain('Je le veux');
    expect(text).toContain('Très bon');
    expect(text).toContain('Facile');
    expect(text).toContain('Complexe');
    // Decks remain browseable in 'before' state
    expect(text).toContain('Alice');
    expect(text).toContain('Bob');

    // Unique aria-label per deck info button
    const infoBtns = Array.from(el.querySelectorAll('.vote-tile-info')) as HTMLButtonElement[];
    expect(infoBtns.length).toBe(2);
    expect(infoBtns[0].getAttribute('aria-label')).toContain('Sierra & Oddball');
    expect(infoBtns[1].getAttribute('aria-label')).toContain('Kojo & Booda');
    expect(infoBtns[0].getAttribute('aria-label')).not.toBe(infoBtns[1].getAttribute('aria-label'));

    // Factions group has aria-label
    const factionsGroup = el.querySelector('.vote-factions') as HTMLElement;
    expect(factionsGroup.getAttribute('aria-label')).toBeTruthy();

    // Status element has role="status"
    const statusEl = el.querySelector('.vote-status');
    expect(statusEl?.getAttribute('role')).toBe('status');

    // Unranked pool deck marked frustrating displays .is-frustrating visual indicator
    const poolTiles = Array.from(el.querySelectorAll('.vote-pool .vote-tile'));
    expect(poolTiles.length).toBe(2);
    expect(poolTiles[0].classList.contains('is-frustrating')).toBe(true);
    expect(poolTiles[1].classList.contains('is-frustrating')).toBe(false);
  });

  it('renders <ac-unique-card> for unique cards, localizes card types & difficulty, and opens card zoom on click', () => {
    overlayOpen = vi.fn();
    const batchSpy = vi.fn(() =>
      of([
        {
          reference: 'ALT_CORE_B_AX_10_U_42',
          name: { fr: 'Unique Gear', en: 'Unique Gear' },
          rarity: { reference: 'UNIQUE' },
          faction: { code: 'AX', name: 'Axiom' },
          mainCost: 3,
          recallCost: 2,
          forestPower: 2,
          mountainPower: 3,
          oceanPower: 1,
        },
      ]),
    );

    const data: DeckVoteDetailData = {
      deck: {
        id: 'd1',
        faction: 'Axiom',
        author: 'Alice',
        difficulty: 'Complex',
        archetypes: ['Combo'],
        url: '/pages/deck?id=1',
        explanation: 'Notes',
        hero: 'Sierra & Oddball',
        heroRef: 'ALT_CORE_B_AX_01_C',
        cards: [
          { ref: 'ALT_CORE_B_AX_10_U_42', name: 'Unique Gear', qty: 1, type: 'CHARACTER', rarity: 'UNIQUE' },
          { ref: 'ALT_CORE_B_AX_12_C', name: 'Bolt', qty: 3, type: 'SPELL', rarity: 'COMMON' },
          { ref: 'ALT_CORE_B_AX_30_C', name: 'Forge', qty: 2, type: 'LANDMARK_PERMANENT', rarity: 'COMMON' },
        ],
      },
      canVote: false,
      isFrustrating: () => false,
      toggleFrustrating: async () => undefined,
    };

    const ref = new AcOverlayRef<void, DeckVoteDetailData>(data);

    TestBed.configureTestingModule({
      imports: [DeckVoteDetailOverlay],
      providers: [
        { provide: AcOverlayRef, useValue: ref },
        { provide: AcOverlayService, useValue: { open: overlayOpen } },
        { provide: CardCatalogService, useValue: { batch: batchSpy } },
        { provide: FeatureAccess, useValue: { isUrlVisible: () => true } },
      ],
    });
    const fixture = TestBed.createComponent(DeckVoteDetailOverlay);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const text = el.textContent ?? '';
    expect(batchSpy).toHaveBeenCalledWith(['ALT_CORE_B_AX_10_U_42'], expect.any(String));
    expect(el.querySelector('ac-unique-card')).not.toBeNull();
    // Human-readable localized labels, never raw enum strings
    const diffBadge = el.querySelector('.vote-modal-meta .ac-badge') as HTMLElement;
    expect(diffBadge.textContent?.trim()).toBe('Complexe');
    expect(text).toContain('Personnages');
    expect(text).toContain('Sorts');
    expect(text).toContain('Permanents');
    expect(text).not.toContain('LANDMARK_PERMANENT');
    expect(text).not.toContain('CHARACTER');

    // Clicking a card opens openCardZoom via AcOverlayService
    const cardBtn = el.querySelector('.vote-card-btn') as HTMLButtonElement;
    expect(cardBtn).not.toBeNull();
    cardBtn.click();
    expect(overlayOpen).toHaveBeenCalledTimes(1);
  });

  it('shows error banner with retry when /api/deck-vote/state fails', async () => {
    TestBed.configureTestingModule({
      imports: [DeckVotePage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { isLoggedIn: signal(true).asReadonly(), login: vi.fn() } },
        { provide: SiteBootstrapService, useValue: { siteUrl: (p: string) => p } },
        { provide: AcOverlayService, useValue: { open: vi.fn() } },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(DeckVotePage);
    fixture.detectChanges();

    httpMock.expectOne('/api/deck-vote/state').flush('boom', { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const alert = el.querySelector('.ac-notice--danger[role="alert"]');
    expect(alert).not.toBeNull();
    const retryBtn = alert!.querySelector<HTMLButtonElement>('button')!;
    expect(retryBtn).not.toBeNull();
    retryBtn.click();
    fixture.detectChanges();
    httpMock.expectOne('/api/deck-vote/state').flush({
      state: 'open',
      opensAt: null,
      tiers: [{ points: 5, letter: 'S', label: 'Top' }],
      decks: [],
      votes: {},
      placed: 0,
      emoji: {},
    });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('.ac-notice--danger[role="alert"]')).toBeNull();
    httpMock.verify();
  });

  it('serializes rapid votes per deck and rolls back to server-confirmed state on POST error', async () => {
    TestBed.configureTestingModule({
      imports: [DeckVotePage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { isLoggedIn: signal(true).asReadonly(), login: vi.fn() } },
        { provide: SiteBootstrapService, useValue: { siteUrl: (p: string) => p } },
        { provide: AcOverlayService, useValue: { open: vi.fn() } },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(DeckVotePage);
    fixture.detectChanges();

    httpMock.expectOne('/api/deck-vote/state').flush({
      state: 'open',
      opensAt: null,
      tiers: [
        { points: 5, letter: 'S', label: 'Top' },
        { points: 4, letter: 'A', label: 'Good' },
      ],
      decks: [
        {
          id: 'd1',
          faction: 'Axiom',
          author: 'Alice',
          difficulty: 'Easy',
          archetypes: ['Balanced'],
          url: '/pages/deck?id=1',
          explanation: '',
          hero: 'Sierra & Oddball',
          heroRef: 'ALT_CORE_B_AX_01_C',
          cards: [],
        },
      ],
      votes: {},
      placed: 0,
      emoji: {},
    });
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const tileBtn = () => el.querySelector<HTMLButtonElement>('.vote-tile-main')!;
    const tierBtns = () => el.querySelectorAll<HTMLButtonElement>('.vote-tier-label');

    // Move d1 to S, then immediately to A while first POST is in flight
    tileBtn().click();
    fixture.detectChanges();
    tierBtns()[0].click();
    fixture.detectChanges();

    tileBtn().click();
    fixture.detectChanges();
    tierBtns()[1].click();
    fixture.detectChanges();

    const firstPost = httpMock.expectOne('/api/deck-vote/vote');
    expect(firstPost.request.body).toEqual({ deck: 'd1', tier: 5, frustrating: false });
    firstPost.flush({ error: 'closed' }, { status: 409, statusText: 'Conflict' });
    await Promise.resolve();
    await Promise.resolve();

    const secondPost = httpMock.expectOne('/api/deck-vote/vote');
    expect(secondPost.request.body).toEqual({ deck: 'd1', tier: 4, frustrating: false });
    secondPost.flush({ error: 'closed' }, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();
    fixture.detectChanges();

    // Must roll back to unranked pool and display error status
    expect(el.querySelectorAll('.vote-pool .vote-tile').length).toBe(1);
    expect(el.querySelectorAll('.vote-tier .vote-tile').length).toBe(0);
    expect(el.querySelector('.vote-status--err')).not.toBeNull();
    httpMock.verify();
  });
});
