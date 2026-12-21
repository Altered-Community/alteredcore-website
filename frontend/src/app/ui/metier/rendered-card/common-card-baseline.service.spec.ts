import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import type { Card } from '../card-models';
import { RICH_CARD_LOADER } from '../../rich-content/rich-card-loader';
import {
  CommonCardBaselineService,
  commonBaselineCandidates,
  isCommonCard,
  isRareCard,
} from './common-card-baseline.service';

const baseCommon: Card = {
  reference: 'ALT_CORE_B_AX_04_C',
  name: { fr: 'Élémentaire de Kélon', en: 'Kelon Elemental' },
  faction: { code: 'AX', name: 'Axiom' },
  rarity: { reference: 'COMMON' },
  cardType: { reference: 'CHARACTER', name: { fr: 'Personnage', en: 'Character' } },
  mainCost: 2,
  recallCost: 2,
  forestPower: 1,
  mountainPower: 3,
  oceanPower: 3,
  mainEffect: { fr: '{H} Mettez une carte en Réserve.', en: '{H} Put a card in Reserve.' },
};

const baseRare: Card = {
  ...baseCommon,
  reference: 'ALT_CORE_B_AX_04_R1',
  rarity: { reference: 'RARE' },
  mainCost: 3,
};

describe('CommonCardBaselineService', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('classifies Rare and Common cards accurately from rarity ref or card reference suffix', () => {
    expect(isRareCard(baseRare)).toBe(true);
    expect(isRareCard({ reference: 'ALT_CORE_B_AX_04_R2' })).toBe(true);
    expect(isRareCard({ reference: 'ALT_CORE_B_AX_04_R2', rarity: { reference: 'UNIQUE' } })).toBe(false);
    expect(isRareCard(baseCommon)).toBe(false);
    expect(isCommonCard(baseCommon)).toBe(true);
    expect(isCommonCard({ reference: 'ALT_CORE_B_AX_04_C' })).toBe(true);
    expect(isCommonCard({ reference: 'ALT_CORE_B_AX_04_C', rarity: { reference: 'RARE' } })).toBe(false);
  });

  it('derives ordered candidates for R1, OOF/transfuge R2, promo prints, and extraPrints hints', () => {
    expect(commonBaselineCandidates('ALT_CORE_B_AX_04_R1')).toEqual(['ALT_CORE_B_AX_04_C']);
    // OOF R2 preserves the origin faction (AX) in the candidate reference.
    expect(commonBaselineCandidates('ALT_CORE_B_AX_04_R2')).toEqual(['ALT_CORE_B_AX_04_C']);
    // Promo print falls back to booster _B_..._C after _P_..._C.
    expect(commonBaselineCandidates('ALT_CORE_P_AX_04_R1')).toEqual([
      'ALT_CORE_P_AX_04_C',
      'ALT_CORE_B_AX_04_C',
    ]);
    // Sibling print hints rank same-set standard Common ahead of alt/other-set Commons.
    expect(
      commonBaselineCandidates('ALT_CORE_B_AX_04_R1', [
        { reference: 'ALT_COREKS_B_AX_04_C', rarity: { reference: 'COMMON' }, variation: 'standard' },
        { reference: 'ALT_CORE_B_AX_04_C_ALT', rarity: { reference: 'COMMON' }, variation: 'alt' },
        { reference: 'ALT_CORE_B_AX_04_C', rarity: { reference: 'COMMON' }, variation: 'standard' },
        { reference: 'ALT_CORE_B_AX_04_R2', rarity: { reference: 'RARE' }, variation: 'standard' },
      ]),
    ).toEqual([
      'ALT_CORE_B_AX_04_C',
      'ALT_CORE_B_AX_04_C_ALT',
      'ALT_COREKS_B_AX_04_C',
    ]);
  });

  it('seeds only Common cards and serves multilingual baselines across locales', () => {
    TestBed.configureTestingModule({});
    const svc = TestBed.inject(CommonCardBaselineService);
    svc.clear();

    svc.seed(baseRare, 'fr');
    expect(svc.get(baseRare.reference, 'fr')).toBeNull();

    svc.seedMany([baseRare, baseCommon]);
    expect(svc.get('ALT_CORE_B_AX_04_R1', 'fr')?.reference).toBe('ALT_CORE_B_AX_04_C');
    expect(svc.get('ALT_CORE_B_AX_04_R2', 'en')?.reference).toBe('ALT_CORE_B_AX_04_C');

    // Single-locale Common stays scoped to its locale.
    const singleLocaleCommon: Card = {
      ...baseCommon,
      reference: 'ALT_ALIZE_B_AX_09_C',
      mainEffect: { fr: 'Effet FR uniquement.' },
    };
    svc.seed(singleLocaleCommon, 'fr');
    expect(svc.get('ALT_ALIZE_B_AX_09_R1', 'fr')?.reference).toBe('ALT_ALIZE_B_AX_09_C');
    expect(svc.get('ALT_ALIZE_B_AX_09_R1', 'en')).toBeNull();
  });

  it('deduplicates concurrent ensure() calls, caches 404 misses, and rejects non-Common loader responses', async () => {
    const loader = vi.fn(() => of(baseCommon));
    TestBed.configureTestingModule({
      providers: [{ provide: RICH_CARD_LOADER, useValue: loader }],
    });
    const svc = TestBed.inject(CommonCardBaselineService);
    svc.clear();

    const [a, b] = await Promise.all([
      svc.ensure('ALT_CORE_B_AX_04_R1', 'fr'),
      svc.ensure('ALT_CORE_B_AX_04_R2', 'fr'),
    ]);
    expect(a?.reference).toBe('ALT_CORE_B_AX_04_C');
    expect(b?.reference).toBe('ALT_CORE_B_AX_04_C');
    expect(loader).toHaveBeenCalledTimes(1);

    // 404 miss is negatively cached (no retry loop).
    loader.mockReturnValueOnce(throwError(() => ({ status: 404 })));
    expect(await svc.ensure('ALT_MISSING_B_AX_01_R1', 'fr')).toBeNull();
    expect(await svc.ensure('ALT_MISSING_B_AX_01_R1', 'fr')).toBeNull();
    expect(loader).toHaveBeenCalledTimes(2);

    // Non-Common response is rejected and cached as null so a Rare never diffs against itself.
    loader.mockReturnValueOnce(of(baseRare));
    expect(await svc.ensure('ALT_WRONG_B_AX_01_R1', 'fr')).toBeNull();
    expect(svc.get('ALT_WRONG_B_AX_01_R1', 'fr')).toBeNull();
    expect(loader).toHaveBeenCalledTimes(3);
  });
});
