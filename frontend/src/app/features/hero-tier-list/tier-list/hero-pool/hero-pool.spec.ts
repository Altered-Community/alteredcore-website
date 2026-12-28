import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../../core/bootstrap/site-bootstrap.service';
import type { Hero } from '../../core/heroes';
import { TierListStore } from '../../core/tier-list.store';
import { HeroDrag, POOL_LIST } from '../drag/hero-drag';
import { HeroPool } from './hero-pool';

const HEROES: Hero[] = [
  { id: 'AX-1', name: 'Siérra', faction: 'AX', reference: 'ALT_CORE_B_AX_01_C', set: 'CORE' },
  { id: 'BR-1', name: 'Kojo', faction: 'BR', reference: 'ALT_CYCLONE_B_BR_65_C', set: 'CYCLONE' },
  { id: 'LY-1', name: 'Nevenka', faction: 'LY', reference: 'ALT_CORE_B_LY_01_C', set: 'CORE' },
];

describe('HeroPool', () => {
  beforeEach(() => {
    setRuntimeConfigForTests({ services: { cdn: 'https://cdn.example', cardApi: 'https://cards.example' } });
  });

  afterEach(() => {
    resetRuntimeConfigForTests();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  function setup(opts: { status?: 'loading' | 'ready' | 'error'; heroes?: Hero[]; pool?: Hero[]; poolSkeletons?: number } = {}) {
    const heroesSig = signal<Hero[]>(opts.heroes ?? HEROES);
    const poolSig = signal<Hero[]>(opts.pool ?? opts.heroes ?? HEROES);
    const statusSig = signal<'loading' | 'ready' | 'error'>(opts.status ?? 'ready');
    const selectedIdSig = signal<string | null>(null);
    const load = vi.fn();
    const tap = vi.fn();
    const unregister = vi.fn();
    const register = vi.fn(() => unregister);

    TestBed.configureTestingModule({
      imports: [HeroPool],
      providers: [
        {
          provide: TierListStore,
          useValue: {
            heroes: heroesSig,
            pool: poolSig,
            status: statusSig,
            selectedId: selectedIdSig,
            poolSkeletons: signal(opts.poolSkeletons ?? 3),
            load,
            tap,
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
    const fixture = TestBed.createComponent(HeroPool);
    fixture.detectChanges();
    return { fixture, poolSig, statusSig, load, tap, register, unregister };
  }

  it('hides count badge and renders skeletons while loading, and shows retryable alert on error', () => {
    const { fixture, statusSig, load } = setup({ status: 'loading', poolSkeletons: 4 });
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.ac-count')).toBeNull();
    expect(el.querySelectorAll('.ac-skeleton.ghost')).toHaveLength(4);

    statusSig.set('error');
    fixture.detectChanges();
    const retry = el.querySelector<HTMLButtonElement>('[role="alert"] button');
    expect(retry).not.toBeNull();
    retry!.click();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('filters heroes by diacritic-insensitive query and faction chips, and clears filters from empty state', () => {
    const { fixture, tap, register, unregister } = setup();
    const el = fixture.nativeElement as HTMLElement;

    expect(register).toHaveBeenCalledWith(expect.objectContaining({ list: POOL_LIST }));
    expect(el.querySelector('.ac-count')?.textContent?.trim()).toBe('3');
    expect(el.querySelectorAll('button.slot')).toHaveLength(3);
    // Multiple sets present -> <ac-select> rendered
    expect(el.querySelector('ac-select')).not.toBeNull();

    // Accent-folded search ("sierra" matches "Siérra")
    const search = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'sierra';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(el.querySelectorAll('button.slot')).toHaveLength(1);
    el.querySelector<HTMLButtonElement>('button.slot')!.click();
    expect(tap).toHaveBeenCalledWith('AX-1');

    // Add Bravos faction filter -> 0 matches -> filtered empty state + clear button
    const bravosChip = [...el.querySelectorAll<HTMLButtonElement>('.chips button')].find((b) => b.textContent?.includes('Bravos'))!;
    bravosChip.click();
    fixture.detectChanges();
    expect(el.querySelectorAll('button.slot')).toHaveLength(0);
    expect(el.querySelector('.ac-empty')?.textContent).toContain('Aucun héros');

    el.querySelector<HTMLButtonElement>('.ac-empty button')!.click();
    fixture.detectChanges();
    expect(el.querySelectorAll('button.slot')).toHaveLength(3);

    fixture.destroy();
    expect(unregister).toHaveBeenCalledTimes(1);
  });

  it('renders the all-ranked message when pool is empty without active filters', () => {
    const { fixture } = setup({ pool: [] });
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.ac-empty')?.textContent).toContain('Tous les héros sont classés');
    expect(el.querySelector('.ac-empty button')).toBeNull();
  });
});
