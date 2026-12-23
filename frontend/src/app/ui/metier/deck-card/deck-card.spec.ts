import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { DeckListItem } from '../card-models';
import { AcDeckCard } from './deck-card';

const SAMPLE_DECK: DeckListItem = {
  id: 'deck-1',
  name: 'Axiom Control',
  hero: { reference: 'ALT_CORE_B_AX_01_C', name: 'Sierra & Oddball', faction: 'AX' },
  format: 'standard',
  formatLabel: 'Standard',
  formatTone: 'blue',
  total: 39,
  rarity: { C: 24, R: 12, U: 3, E: 0 },
  legal: true,
  legality: { state: 'legal', rules: [], errors: [], issues: [], checks: [] },
  guest: false,
  isPublic: true,
  draft: false,
  winner: false,
  author: 'alice',
  likes: 0,
  liked: false,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
  tournament: null,
};

describe('AcDeckCard (NUM-001)', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('uses the 64px WebP factionIconSrc instead of the 1024px PNG and sets explicit dimensions', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(AcDeckCard);
    fixture.componentRef.setInput('deck', SAMPLE_DECK);
    fixture.detectChanges();

    const img = (fixture.nativeElement as HTMLElement).querySelector<HTMLImageElement>('img.faction');
    expect(img?.getAttribute('src')).toBe('assets/faction/64/AX.webp');
    expect(img?.getAttribute('width')).toBe('18');
    expect(img?.getAttribute('height')).toBe('18');
  });

  it('forwards eager to ac-card-art so above-the-fold deck cards render hero art immediately', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(AcDeckCard);
    fixture.componentRef.setInput('deck', SAMPLE_DECK);
    fixture.componentRef.setInput('eager', true);
    fixture.detectChanges();

    const heroImg = (fixture.nativeElement as HTMLElement).querySelector<HTMLImageElement>('ac-card-art img');
    expect(heroImg).not.toBeNull();
    expect(heroImg?.getAttribute('src')).toContain('ALT_CORE_B_AX_01_C.webp');
  });

  it('offers « Dupliquer » outside the link, on community decks only', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(AcDeckCard);
    fixture.componentRef.setInput('deck', SAMPLE_DECK);
    fixture.detectChanges();
    const button = () => (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button.duplicate');
    expect(button()).toBeNull();

    fixture.componentRef.setInput('variant', 'community');
    fixture.detectChanges();
    const duplicate = vi.fn();
    fixture.componentInstance.duplicate.subscribe(duplicate);
    expect(button()?.getAttribute('aria-label')).toBe('Dupliquer Axiom Control');
    expect(button()?.closest('a')).toBeNull();
    button()!.click();
    expect(duplicate).toHaveBeenCalledOnce();
  });
});
