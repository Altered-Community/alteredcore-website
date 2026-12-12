import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { DeckLegality } from '../../shared/domain/deck-legality';
import { DeckStore } from '../../shared/domain/deck-store';
import { deckStats, groupLines } from '../../shared/domain/deck-view';
import type { DeckFormat, DeckHero, HydratedLine } from '../../shared/domain/models';
import { DeckBar } from './deck-bar';

const LEGAL: DeckLegality = { state: 'legal', rules: [], errors: [], issues: [], checks: [] };
const ILLEGAL: DeckLegality = { state: 'illegal', rules: ['deckSize', 'rareQuantity'], errors: [], issues: [], checks: [] };

function makeDeckMock(overrides: {
  hero?: DeckHero | null;
  name?: string;
  owner?: string | null;
  isDraft?: boolean | null;
  owned?: boolean | null;
  isGuest?: boolean;
  lines?: HydratedLine[];
} = {}) {
  const lines = signal<HydratedLine[]>(overrides.lines ?? []);
  const hero = signal<DeckHero | null>(overrides.hero === undefined ? { reference: 'ALT_CORE_B_YZ_01_C', name: 'Akesha', faction: 'YZ' } : overrides.hero);
  const name = signal(overrides.name ?? 'Mon deck');
  return {
    opening: signal(false),
    hero,
    heroArt: computed(() => (hero() ? ['/art/akesha.webp'] : null)),
    name,
    format: signal<DeckFormat>('standard'),
    isPublic: signal(true),
    isDraft: signal<boolean | null>(overrides.isDraft ?? false),
    owned: signal<boolean | null>(overrides.owned ?? true),
    isGuest: signal(overrides.isGuest ?? false),
    owner: signal<string | null>(overrides.owner ?? null),
    lines,
    groups: computed(() => groupLines(lines())),
    stats: computed(() => deckStats(lines())),
    total: computed(() => lines().reduce((n, l) => n + l.quantity, 0)),
    rules: signal(null),
    rename: vi.fn((next: string) => name.set(next)),
  };
}

describe('DeckBar', () => {
  it('restores focus to .rename-button on Enter/Escape, not on blur, and uses maxlength=150 (WND-036, WND-061)', () => {
    const deck = makeDeckMock();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: DeckStore, useValue: deck }],
    });
    const fixture = TestBed.createComponent(DeckBar);
    fixture.componentRef.setInput('legality', LEGAL);
    fixture.componentRef.setInput('editable', true);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const other = document.createElement('button');
    document.body.appendChild(other);
    try {
      // Open rename input
      el.querySelector<HTMLButtonElement>('.rename-button')!.click();
      fixture.detectChanges();
      const input = el.querySelector<HTMLInputElement>('input.rename')!;
      expect(input.getAttribute('maxlength')).toBe('150');

      // Blur to another element must NOT steal focus back to .rename-button
      input.value = 'Renommé';
      other.focus();
      fixture.detectChanges();
      TestBed.tick();
      expect(deck.rename).toHaveBeenCalledWith('Renommé');
      expect(document.activeElement).toBe(other);

      // Escape MUST restore focus to .rename-button
      el.querySelector<HTMLButtonElement>('.rename-button')!.click();
      fixture.detectChanges();
      const input2 = el.querySelector<HTMLInputElement>('input.rename')!;
      input2.value = 'Annulé';
      input2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();
      TestBed.tick();
      expect(document.activeElement).toBe(el.querySelector('.rename-button'));
    } finally {
      other.remove();
    }
  });

  it('cancels rename when editable turns false (WND-002)', () => {
    const deck = makeDeckMock();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: DeckStore, useValue: deck }],
    });
    const fixture = TestBed.createComponent(DeckBar);
    fixture.componentRef.setInput('legality', LEGAL);
    fixture.componentRef.setInput('editable', true);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('.rename-button')!.click();
    fixture.detectChanges();
    expect(el.querySelector('input.rename')).not.toBeNull();

    fixture.componentRef.setInput('editable', false);
    fixture.detectChanges();
    expect(el.querySelector('input.rename')).toBeNull();
  });

  it('omits leading orphan dot and uses changeHero aria-label when hero is missing (WND-058)', () => {
    const deck = makeDeckMock({ hero: null });
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: DeckStore, useValue: deck }],
    });
    const fixture = TestBed.createComponent(DeckBar);
    fixture.componentRef.setInput('legality', LEGAL);
    fixture.componentRef.setInput('editable', true);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const meta = el.querySelector('.meta')!.textContent!.trim();
    expect(meta.startsWith('·')).toBe(false);
    expect(el.querySelector('.portrait')!.getAttribute('aria-label')).toBe('Changer de héros');
  });

  it('renders owner on read-only decks, hides archive badge on guest decks, and honors showProblems (WND-010, WND-057, XRP-013)', () => {
    const deck = makeDeckMock({ owner: 'alice', isDraft: true, isGuest: true, owned: true });
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: DeckStore, useValue: deck }],
    });
    const fixture = TestBed.createComponent(DeckBar);
    fixture.componentRef.setInput('legality', ILLEGAL);
    fixture.componentRef.setInput('editable', false);
    fixture.componentRef.setInput('showProblems', true);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.meta')!.textContent).toContain('par alice');
    expect(el.textContent).not.toContain('Archivé');
    expect(el.querySelector('.legality')!.textContent).toContain('2');
  });
});
