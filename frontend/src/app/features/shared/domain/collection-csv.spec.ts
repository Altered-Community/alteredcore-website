import { parseCollectionCsv } from './collection-csv';

describe('parseCollectionCsv', () => {
  it('skips preamble until card_reference header, parses quoted semicolon rows, reads col 0 & col 3, sums duplicates, and caps at 99', () => {
    const csv = [
      '\uFEFFAltered GDPR export',
      'ALT_CORE_B_AX_99_C;PreambleShouldBeIgnored;COMMON;5',
      '',
      'card_reference;card_name;rarity;quantity',
      '"alt_core_b_ax_01_c";"Sierra; ""The"" Mech, Trainer";COMMON;2',
      'ALT_CORE_B_AX_01_C;Sierra;COMMON;1',
      'ALT_CORE_B_FOILER_01_C;Foiler;COMMON;5',
      'ALT_EOLE_B_LY_15_R1;Card;RARE;150',
      'ALT_CORE_B_BR_02_C;MissingQty;COMMON',
      'ALT_CORE_B_BR_03_C;ZeroQty;COMMON;0',
      'ALT_CORE_B_BR_04_C;NegQty;COMMON;-2',
      'ALT_CORE_B_BR_05_C;NonNumericQty;COMMON;2abc',
    ].join('\r\n');

    expect(parseCollectionCsv(csv)).toEqual([
      { cardReference: 'ALT_CORE_B_AX_01_C', quantity: 3, isFoil: false },
      { cardReference: 'ALT_EOLE_B_LY_15_R1', quantity: 99, isFoil: false },
    ]);
  });

  it('supports comma-delimited CSV with quoted commas and returns empty array without card_reference header', () => {
    const csv = [
      'card_reference,card_name,rarity,quantity',
      '"ALT_CORE_B_OR_01_C","Sigismar, the Commander",COMMON,3',
    ].join('\n');

    expect(parseCollectionCsv(csv)).toEqual([
      { cardReference: 'ALT_CORE_B_OR_01_C', quantity: 3, isFoil: false },
    ]);

    expect(parseCollectionCsv('ALT_CORE_B_AX_01_C;Sierra;COMMON;2')).toEqual([]);
  });

  it('resolves reordered card_reference and quantity columns and supports quoted newlines', () => {
    const csv = [
      'card_name;notes;quantity;card_reference',
      '"Sierra\nMech Trainer";"Line 1\nLine 2";4;ALT_CORE_B_AX_01_C',
      '"Robin";"Single";2;ALT_CORE_B_AX_02_C',
    ].join('\n');

    expect(parseCollectionCsv(csv)).toEqual([
      { cardReference: 'ALT_CORE_B_AX_01_C', quantity: 4, isFoil: false },
      { cardReference: 'ALT_CORE_B_AX_02_C', quantity: 2, isFoil: false },
    ]);
  });

  it('falls back to column index 3 when quantity header is absent', () => {
    const csv = [
      'card_reference;card_name;rarity;count',
      'ALT_CORE_B_AX_01_C;Sierra;COMMON;3',
    ].join('\n');

    expect(parseCollectionCsv(csv)).toEqual([
      { cardReference: 'ALT_CORE_B_AX_01_C', quantity: 3, isFoil: false },
    ]);
  });
});
