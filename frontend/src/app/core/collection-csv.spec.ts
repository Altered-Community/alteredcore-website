import { parseCollectionCsv } from './collection-csv';

describe('parseCollectionCsv', () => {
  it('parses semicolon and comma CSV rows, skips headers/foilers, sums duplicates, and caps at 99', () => {
    const csv = [
      'reference;name;quantity',
      '"alt_core_b_ax_01_c";"Sierra";2',
      'ALT_CORE_B_AX_01_C;Sierra;1',
      'ALT_CORE_B_FOILER_01_C,Foiler,5',
      'ALT_EOLE_B_LY_15_R,Card,150',
      'ALT_CORE_B_BR_02_C;MissingQty',
      'ALT_CORE_B_BR_03_C;ZeroQty;0',
    ].join('\r\n');

    expect(parseCollectionCsv(csv)).toEqual([
      { cardReference: 'ALT_CORE_B_AX_01_C', quantity: 3, isFoil: false },
      { cardReference: 'ALT_EOLE_B_LY_15_R', quantity: 99, isFoil: false },
      { cardReference: 'ALT_CORE_B_BR_02_C', quantity: 1, isFoil: false },
    ]);
  });
});
