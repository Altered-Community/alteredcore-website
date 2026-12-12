import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { AcOverlayRef } from '../../../ui/overlay';
import { CardCatalogService, type HeroGroup } from '../domain/card-catalog.service';
import type { DeckHero } from '../domain/models';
import { HeroPickerOverlay, type HeroPickerData } from './hero-picker.overlay';

const HERO_GROUPS: HeroGroup[] = [
  {
    slug: 'ax:sierra',
    name: 'Sierra & Oddball',
    faction: 'AX',
    reference: 'ALT_CORE_B_AX_01_C',
    prints: [
      { reference: 'ALT_CORE_B_AX_01_C', variation: 'standard' },
      { reference: 'ALT_CORE_P_AX_01_C', variation: 'promo' },
      { reference: 'ALT_DUSTERCB_P_AX_01_C_042', variation: 'serialized' },
    ],
  },
];

describe('HeroPickerOverlay', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  function setup(selected?: DeckHero | null) {
    const ref = new AcOverlayRef<DeckHero, HeroPickerData>({ selected });
    const closeSpy = vi.spyOn(ref, 'close');
    TestBed.configureTestingModule({
      imports: [HeroPickerOverlay],
      providers: [
        { provide: AcOverlayRef, useValue: ref },
        { provide: CardCatalogService, useValue: { heroes: () => of(HERO_GROUPS) } },
      ],
    });
    const fixture = TestBed.createComponent(HeroPickerOverlay);
    fixture.detectChanges();
    return { fixture, ref, closeSpy };
  }

  it('preserves existing explicit alt-art hero pin when confirmed unchanged', () => {
    const existing: DeckHero = { reference: 'ALT_CORE_P_AX_01_C', name: 'Sierra & Oddball', faction: 'AX' };
    const { fixture, closeSpy } = setup(existing);
    fixture.componentInstance.confirm();
    expect(closeSpy).toHaveBeenCalledWith(existing);
  });

  it('keeps defaultArt omitted when an alt-art is picked before turning Alt arts off, and resets serialized', () => {
    const { fixture, closeSpy } = setup(null);
    const cmp = fixture.componentInstance as unknown as {
      altArts: () => boolean;
      serialized: { (): boolean; set: (v: boolean) => void };
      onAltArtsChange: (v: boolean) => void;
      onSelectHero: (h: { reference: string; name: string; faction: string } | null) => void;
      confirm: () => void;
    };

    cmp.onAltArtsChange(true);
    cmp.serialized.set(true);
    cmp.onSelectHero({ reference: 'ALT_CORE_P_AX_01_C', name: 'Sierra · Promo CORE', faction: 'AX' });
    cmp.onAltArtsChange(false);

    expect(cmp.altArts()).toBe(false);
    expect(cmp.serialized()).toBe(false);
    cmp.confirm();
    expect(closeSpy).toHaveBeenCalledWith({
      reference: 'ALT_CORE_P_AX_01_C',
      name: 'Sierra · Promo CORE',
      faction: 'AX',
    });
  });

  it('sets defaultArt: true when selecting a hero while Alt arts is off', () => {
    const { fixture, closeSpy } = setup(null);
    const cmp = fixture.componentInstance as unknown as {
      onSelectHero: (h: { reference: string; name: string; faction: string } | null) => void;
      confirm: () => void;
    };

    cmp.onSelectHero({ reference: 'ALT_CORE_B_AX_01_C', name: 'Sierra & Oddball', faction: 'AX' });
    cmp.confirm();
    expect(closeSpy).toHaveBeenCalledWith({
      reference: 'ALT_CORE_B_AX_01_C',
      name: 'Sierra & Oddball',
      faction: 'AX',
      defaultArt: true,
    });
  });
});
