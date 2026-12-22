import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { UNKNOWN_LEGALITY } from '../../shared/domain/deck-legality';
import { rarityLimits as computeRarityLimits, type FormatRules } from '../../shared/domain/format-rules';
import { DeckStore } from '../../shared/domain/deck-store';
import { deckStats } from '../../shared/domain/deck-view';
import type { Card, DeckFormat, DeckHero, HydratedLine } from '../../shared/domain/models';
import { AcOverlayService } from '../../../ui/overlay';
import { DeckListView } from './deck-list-view';

const UNIQUE: Card = {
  reference: 'ALT_CORE_B_AX_04_U_42',
  name: { fr: 'Élémentaire de Kélon' },
  cardType: { reference: 'CHARACTER' },
  rarity: { reference: 'UNIQUE' },
  mainCost: 2,
  recallCost: 2,
};

describe('DeckListView', () => {
  it('opens CardZoomOverlay when tapping a card row name (FV-2)', () => {
    const lines = signal<HydratedLine[]>([{ card: UNIQUE, quantity: 1 }]);
    const open = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: AcOverlayService, useValue: { open } },
        {
          provide: DeckStore,
          useValue: {
            opening: signal(false),
            name: signal('Mon deck'),
            hero: signal<DeckHero | null>({ reference: 'ALT_CORE_B_AX_01_C', name: 'Sierra', faction: 'AX' }),
            format: signal<DeckFormat>('standard'),
            isPublic: signal(false),
            editable: signal(true),
            steppersShown: signal(true),
            legality: signal(UNKNOWN_LEGALITY),
            cardIssues: () => new Map(),
            lines,
            groups: computed(() => [{ id: 'characters', label: 'Personnages', count: 1, distinct: 1, lines: lines() }]),
            stats: computed(() => deckStats(lines())),
            rarityLimits: computed(() => computeRarityLimits(deckStats(lines()).rarity, null, 'Sierra')),
            total: computed(() => lines().reduce((sum, l) => sum + l.quantity, 0)),
            quantities: computed(() => new Map(lines().map((l) => [l.card.reference, l.quantity]))),
            rules: signal<FormatRules | null>(null),
            maxFor: () => 1,
            setQuantity: vi.fn(),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(DeckListView);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const nameBtn = el.querySelector<HTMLButtonElement>('ac-deck-row button.name-btn');
    expect(nameBtn).not.toBeNull();
    nameBtn!.click();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('renders rarity counts below terrain totals inside ac-deck-stats', () => {
    const lines = signal<HydratedLine[]>([
      { card: UNIQUE, quantity: 1 },
      { card: { reference: 'ALT_CORE_B_AX_05_C', name: 'C', cardType: { reference: 'CHARACTER' }, rarity: { reference: 'COMMON' }, mainCost: 1 }, quantity: 2 },
      { card: { reference: 'ALT_CORE_B_AX_06_R1', name: 'R', cardType: { reference: 'CHARACTER' }, rarity: { reference: 'RARE' }, mainCost: 2 }, quantity: 3 },
    ]);
    const rules = signal<FormatRules | null>({
      code: 'singleton',
      label: 'Singleton',
      minCards: 59,
      maxCards: 79,
      allowBanned: false,
      allowSuspended: false,
      limits: { unique: 3, rare: null, exalted: null, maxCopiesPerName: 3, maxCopiesPerRarity: 1 },
    });
    TestBed.configureTestingModule({
      providers: [
        { provide: AcOverlayService, useValue: { open: vi.fn() } },
        {
          provide: DeckStore,
          useValue: {
            opening: signal(false),
            name: signal('Mon deck'),
            hero: signal<DeckHero | null>({ reference: 'ALT_CORE_B_AX_01_C', name: 'Sierra', faction: 'AX' }),
            format: signal<DeckFormat>('singleton'),
            isPublic: signal(false),
            editable: signal(true),
            steppersShown: signal(true),
            legality: signal(UNKNOWN_LEGALITY),
            cardIssues: () => new Map(),
            lines,
            groups: computed(() => [{ id: 'characters', label: 'Personnages', count: 6, distinct: 3, lines: lines() }]),
            stats: computed(() => deckStats(lines())),
            rarityLimits: computed(() => computeRarityLimits(deckStats(lines()).rarity, rules(), 'Sierra')),
            total: computed(() => lines().reduce((sum, l) => sum + l.quantity, 0)),
            quantities: computed(() => new Map(lines().map((l) => [l.card.reference, l.quantity]))),
            rules,
            maxFor: () => 1,
            setQuantity: vi.fn(),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(DeckListView);
    fixture.detectChanges();
    const stats = (fixture.nativeElement as HTMLElement).querySelector('ac-deck-stats')!;
    expect(stats).not.toBeNull();
    const badges = Array.from(stats.querySelectorAll('ac-rarity-limits ac-badge'));
    expect(badges.map((b) => b.textContent?.trim())).toEqual(['2', '3', '0', '1/3']);
  });
});
