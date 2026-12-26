import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { DeckLegality } from '../../shared/domain/deck-legality';
import { rarityLimits as computeRarityLimits, type FormatRules } from '../../shared/domain/format-rules';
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
  rules?: FormatRules | null;
} = {}) {
  const lines = signal<HydratedLine[]>(overrides.lines ?? []);
  const hero = signal<DeckHero | null>(overrides.hero === undefined ? { reference: 'ALT_CORE_B_YZ_01_C', name: 'Akesha', faction: 'YZ' } : overrides.hero);
  const name = signal(overrides.name ?? 'Mon deck');
  const rules = signal<FormatRules | null>(overrides.rules ?? null);
  const stats = computed(() => deckStats(lines()));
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
    stats,
    rarityLimits: computed(() => computeRarityLimits(stats().rarity, rules(), hero()?.name)),
    total: computed(() => lines().reduce((n, l) => n + l.quantity, 0)),
    rules,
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

  it('shows archived badge when editable on an owned non-guest archived deck', () => {
    const deck = makeDeckMock({ isDraft: true, isGuest: false, owned: true });
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: DeckStore, useValue: deck }],
    });
    const fixture = TestBed.createComponent(DeckBar);
    fixture.componentRef.setInput('legality', LEGAL);
    fixture.componentRef.setInput('editable', true);
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Archivé');
  });

  it('always renders Raretés with all 4 rarity counts below Puissance totale for uncapped and partial-cap formats', () => {
    const lines: HydratedLine[] = [
      { quantity: 2, card: { reference: 'ALT_CORE_B_YZ_11_C', name: 'C1', rarity: { reference: 'COMMON' } } },
      { quantity: 3, card: { reference: 'ALT_CORE_B_YZ_12_R1', name: 'R1', rarity: { reference: 'RARE' } } },
      { quantity: 1, card: { reference: 'ALT_CORE_B_YZ_13_E', name: 'E1', rarity: { reference: 'EXALTED' } } },
      { quantity: 1, card: { reference: 'ALT_CORE_B_YZ_14_U_1', name: 'U1', rarity: { reference: 'UNIQUE' } } },
    ];
    const uncappedRules: FormatRules = {
      code: 'sandbox',
      label: 'Sandbox',
      minCards: 4,
      maxCards: 100,
      allowBanned: true,
      allowSuspended: true,
      limits: { unique: null, rare: null, exalted: null, maxCopiesPerName: null, maxCopiesPerRarity: null },
    };
    const singletonRules: FormatRules = {
      ...uncappedRules,
      code: 'singleton',
      label: 'Singleton',
      limits: { unique: 3, rare: null, exalted: null, maxCopiesPerName: 3, maxCopiesPerRarity: 1 },
    };

    for (const [rules, expected, reduced] of [
      [uncappedRules, ['2', '3', '1', '1'], false],
      [singletonRules, ['2', '3', '1', '1/3'], false],
      [uncappedRules, ['2', '3', '1', '1'], true],
      [singletonRules, ['2', '3', '1', '1/3'], true],
    ] as const) {
      TestBed.resetTestingModule();
      const deck = makeDeckMock({ lines, rules });
      TestBed.configureTestingModule({
        providers: [provideRouter([]), { provide: DeckStore, useValue: deck }],
      });
      const fixture = TestBed.createComponent(DeckBar);
      fixture.componentRef.setInput('legality', LEGAL);
      fixture.componentRef.setInput('reduced', reduced);
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      const scope = reduced ? el.querySelector('.cards')! : el.querySelector('.terrain')!;
      expect(scope).not.toBeNull();
      if (!reduced) {
        expect(scope.textContent).toContain('Puissance totale');
        expect(scope.textContent).toContain('Raretés');
      }
      const badges = Array.from(scope.querySelectorAll('ac-rarity-limits ac-badge'));
      expect(badges.map((b) => b.textContent?.trim())).toEqual(expected);
      fixture.destroy();
    }
  });

  it('allows inline rename in reduced mode when editable', () => {
    const deck = makeDeckMock();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: DeckStore, useValue: deck }],
    });
    const fixture = TestBed.createComponent(DeckBar);
    fixture.componentRef.setInput('legality', LEGAL);
    fixture.componentRef.setInput('editable', true);
    fixture.componentRef.setInput('reduced', true);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const renameBtn = el.querySelector<HTMLButtonElement>('.rename-button');
    expect(renameBtn).not.toBeNull();
    renameBtn!.click();
    fixture.detectChanges();
    const input = el.querySelector<HTMLInputElement>('input.rename');
    expect(input).not.toBeNull();
    input!.value = 'Nouveau nom';
    input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    fixture.detectChanges();
    expect(deck.rename).toHaveBeenCalledWith('Nouveau nom');
    fixture.destroy();
  });

  it('places hero/settings chips outside .art in reduced mode so button.portrait stays unobstructed', () => {
    const deck = makeDeckMock();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: DeckStore, useValue: deck }],
    });
    const fixture = TestBed.createComponent(DeckBar);
    fixture.componentRef.setInput('legality', LEGAL);
    fixture.componentRef.setInput('editable', true);
    fixture.componentRef.setInput('reduced', true);
    const changeHeroSpy = vi.fn();
    const settingsSpy = vi.fn();
    fixture.componentInstance.changeHero.subscribe(changeHeroSpy);
    fixture.componentInstance.openSettings.subscribe(settingsSpy);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const art = el.querySelector('.art')!;
    expect(art.querySelector('button.portrait')).not.toBeNull();
    expect(art.querySelector('.chips')).toBeNull();

    const chips = el.querySelectorAll<HTMLButtonElement>('.identity > .chips .chip');
    expect(chips).toHaveLength(2);
    chips[0].click();
    chips[1].click();
    expect(changeHeroSpy).toHaveBeenCalledTimes(1);
    expect(settingsSpy).toHaveBeenCalledTimes(1);

    // Full (non-reduced) bar keeps .chips overlaid inside .art where the larger 150px portrait leaves the center clear.
    fixture.componentRef.setInput('reduced', false);
    fixture.detectChanges();
    expect(art.querySelector('.chips')).not.toBeNull();
    expect(el.querySelector('.identity > .chips')).toBeNull();
    fixture.destroy();
  });
});
