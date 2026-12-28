import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../../core/bootstrap/site-bootstrap.service';
import type { Hero } from '../../core/heroes';
import { normalizeRanking, type Ranking, type Tier } from '../../core/ranking';
import { TierListStore } from '../../core/tier-list.store';
import { HeroDrag } from '../drag/hero-drag';
import { TierRow } from './tier-row';

const SIERRA: Hero = { id: 'AX-1', name: 'Sierra', faction: 'AX', reference: 'ALT_CORE_B_AX_01_C', set: 'CORE' };
const KOJO: Hero = { id: 'BR-1', name: 'Kojo', faction: 'BR', reference: 'ALT_CORE_B_BR_01_C', set: 'CORE' };

describe('TierRow', () => {
  beforeEach(() => {
    setRuntimeConfigForTests({ services: { cdn: 'https://cdn.example', cardApi: 'https://cards.example' } });
  });

  afterEach(() => {
    resetRuntimeConfigForTests();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  function setup(opts: {
    tier?: Tier;
    heroes?: Hero[];
    index?: number;
    count?: number;
    editing?: boolean;
    selected?: Hero | null;
    status?: 'loading' | 'ready' | 'error';
  } = {}) {
    const tier: Tier = opts.tier ?? { id: 's', name: 'S', color: 'red', heroes: ['AX-1'] };
    const rankingSig = signal<Ranking>(
      normalizeRanking({
        title: '',
        tiers: [
          tier,
          { id: 'a', name: 'A', color: 'orange', heroes: [] },
        ],
      }),
    );
    const selectedSig = signal<Hero | null>(opts.selected ?? null);
    const select = vi.fn((id: string | null) => selectedSig.set(id === SIERRA.id ? SIERRA : id === KOJO.id ? KOJO : null));
    const apply = vi.fn((change: (r: Ranking) => Ranking) => {
      const before = rankingSig();
      const after = change(before);
      if (after !== before) rankingSig.set(after);
    });
    const statusSig = signal<'loading' | 'ready' | 'error'>(opts.status ?? 'ready');
    const unregister = vi.fn();
    const register = vi.fn(() => unregister);

    TestBed.configureTestingModule({
      imports: [TierRow],
      providers: [
        {
          provide: TierListStore,
          useValue: {
            selected: selectedSig,
            selectedId: signal<string | null>(opts.selected?.id ?? null),
            status: statusSig,
            apply,
            select,
            tap: vi.fn(),
          },
        },
        {
          provide: HeroDrag,
          useValue: {
            dragging: signal(null),
            target: signal(null),
            register,
            start: vi.fn(),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(TierRow);
    fixture.componentRef.setInput('tier', tier);
    fixture.componentRef.setInput('heroes', opts.heroes ?? [SIERRA]);
    fixture.componentRef.setInput('index', opts.index ?? 0);
    fixture.componentRef.setInput('count', opts.count ?? 2);
    fixture.componentRef.setInput('editing', opts.editing ?? false);
    fixture.detectChanges();
    return { fixture, rankingSig, selectedSig, apply, select, register, unregister };
  }

  it('places a selected hero when target label is clicked, and clears selection without moving if already in tier', () => {
    const { fixture, rankingSig, selectedSig, apply, select } = setup({ selected: KOJO });
    const el = fixture.nativeElement as HTMLElement;

    const targetBtn = el.querySelector<HTMLButtonElement>('button.label.is-target')!;
    expect(targetBtn).not.toBeNull();
    targetBtn.click();
    expect(apply).toHaveBeenCalledTimes(1);
    expect(rankingSig().tiers[0].heroes).toEqual(['AX-1', 'BR-1']);
    expect(select).toHaveBeenCalledWith(null);

    // Re-selecting a hero already in this tier clears selection with no move
    apply.mockClear();
    selectedSig.set(SIERRA);
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('button.label.is-target')!.click();
    expect(apply).not.toHaveBeenCalled();
    expect(select).toHaveBeenLastCalledWith(null);
  });

  it('renders loading skeletons matching saved hero count and empty hint when ready without heroes', () => {
    const { fixture } = setup({ tier: { id: 's', name: 'S', color: 'red', heroes: ['AX-1', 'BR-1'] }, heroes: [], status: 'loading' });
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('.ac-skeleton.ghost')).toHaveLength(2);

    TestBed.resetTestingModule();
    const { fixture: emptyFix } = setup({ tier: { id: 'a', name: 'A', color: 'orange', heroes: [] }, heroes: [], status: 'ready' });
    expect((emptyFix.nativeElement as HTMLElement).querySelector('p.empty')?.textContent).toContain('Glisse un héros');
  });

  it('supports renaming (reverting blank input), swatch keyboard navigation, reordering, and delete constraints in edit mode', () => {
    const { fixture, rankingSig } = setup({ editing: true, index: 0, count: 2 });
    const el = fixture.nativeElement as HTMLElement;

    // Blank rename restores previous tier name in input
    const nameInput = el.querySelector<HTMLInputElement>('.editor input[type="text"]')!;
    nameInput.value = '   ';
    nameInput.dispatchEvent(new Event('change'));
    expect(nameInput.value).toBe('S');

    nameInput.value = 'S+';
    nameInput.dispatchEvent(new Event('change'));
    expect(rankingSig().tiers[0].name).toBe('S+');

    // Swatches use roving tabindex & ArrowRight moves color red -> orange
    const swatches = [...el.querySelectorAll<HTMLButtonElement>('[role="radiogroup"] [role="radio"]')];
    expect(swatches[0].tabIndex).toBe(0);
    expect(swatches[1].tabIndex).toBe(-1);
    swatches[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(rankingSig().tiers[0].color).toBe('orange');

    swatches[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(rankingSig().tiers[0].color).toBe('grey');

    // Up disabled at index 0, down enabled, delete enabled when count > 1
    const toolBtns = [...el.querySelectorAll<HTMLButtonElement>('.tools button')];
    expect(toolBtns[0].disabled).toBe(true);
    expect(toolBtns[1].disabled).toBe(false);
    expect(toolBtns[2].disabled).toBe(false);
    toolBtns[1].click();
    expect(rankingSig().tiers.map((t) => t.id)).toEqual(['a', 's']);

    fixture.componentRef.setInput('count', 1);
    fixture.detectChanges();
    expect(toolBtns[2].disabled).toBe(true);
  });
});
