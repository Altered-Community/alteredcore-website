import { addBlockedReason, allowedInFormat, cardCount, cardFormatVerdict, copyOverruns, frontierFormatFromSeason, listed, maxAddable, maxCopiesFor, rarityLimits, uniqueLimit, type FormatRules } from './format-rules';

const rules = (patch: Partial<FormatRules> = {}, limits: Partial<FormatRules['limits']> = {}): FormatRules => ({
  code: 'standard',
  label: 'Standard',
  minCards: 39,
  maxCards: 59,
  allowBanned: false,
  allowSuspended: false,
  limits: { unique: 3, rare: 15, exalted: 3, maxCopiesPerName: 3, maxCopiesPerRarity: null, ...limits },
  sets: { allowed: ['CORE', 'ALIZE'], forbidden: ['FUGUE'] },
  bannedCards: [],
  suspendedCards: ['BR_34_C', 'OR_27_R1', 'AX_17'],
  uniqueAllowlist: null,
  ...patch,
});

describe('format rules (GET /api/formats)', () => {
  it('caps the copies of a card by family and rarity, a Unique at 1, none without rules', () => {
    expect(maxCopiesFor({ reference: 'ALT_CORE_B_AX_04_C' }, rules())).toBe(3);
    expect(maxCopiesFor({ reference: 'ALT_CORE_B_AX_04_C' }, rules({}, { maxCopiesPerRarity: 1 }))).toBe(1);
    expect(maxCopiesFor({ reference: 'ALT_CORE_B_AX_04_U_3' }, rules())).toBe(1);
    expect(maxCopiesFor({ reference: 'ALT_CORE_B_AX_04_U_3' }, rules({}, { unique: 0 }))).toBe(0);
    expect(maxCopiesFor({ reference: 'ALT_CORE_B_AX_01_C', cardType: { reference: 'HERO' } }, rules())).toBe(0);
    expect(maxCopiesFor({ reference: 'ALT_CORE_B_AX_31_C', cardType: { reference: 'TOKEN' } }, rules())).toBe(0);
    expect(maxCopiesFor({ reference: 'ALT_CORE_B_AX_31_C', cardType: { reference: 'TOKEN_MANA' } }, rules())).toBe(0);
    expect(maxCopiesFor({ reference: 'ALT_CORE_B_AX_31_C', cardType: { reference: 'TOKEN_LANDMARK_PERMANENT' } }, rules())).toBe(0);
    expect(maxCopiesFor({ reference: 'ALT_CORE_B_FOILER_01_C' }, rules())).toBe(0);
    expect(maxCopiesFor({ reference: 'ALT_CORE_B_AX_04_C' }, null)).toBe(99);
  });

  it('lets the player add past the copy limits, not what the format has no place for', () => {
    expect(maxAddable({ reference: 'ALT_CORE_B_AX_04_C' }, rules())).toBe(99);
    expect(maxAddable({ reference: 'ALT_CORE_B_AX_04_C' }, rules({}, { maxCopiesPerRarity: 1 }))).toBe(99);
    expect(maxAddable({ reference: 'ALT_CORE_B_AX_04_U_3' }, rules())).toBe(1);
    expect(maxAddable({ reference: 'ALT_CORE_B_AX_04_U_3' }, rules({}, { unique: 0 }))).toBe(0);
    expect(maxAddable({ reference: 'ALT_CORE_B_AX_01_C', cardType: { reference: 'HERO' } }, rules())).toBe(0);
  });

  it('finds the exceeded copy limits, across rarities and prints', () => {
    const line = (reference: string, quantity: number) => ({ card: { reference, name: 'Yong-Su' }, quantity });
    const deck = [line('ALT_CORE_B_AX_04_C', 2), line('ALT_CORE_A_AX_04_C', 1), line('ALT_CORE_B_AX_04_U_3', 1), line('ALT_CORE_B_AX_05_C', 3)];
    expect(copyOverruns(deck, rules())).toEqual([
      { card: deck[0].card, count: 4, max: 3, rarity: null, keys: ['AX_04_C', 'ALT_CORE_B_AX_04_U_3'] },
    ]);
    expect(copyOverruns(deck, rules({}, { maxCopiesPerName: null, maxCopiesPerRarity: 1 })).map((o) => [o.keys, o.count])).toEqual([
      [['AX_04_C'], 3],
      [['AX_05_C'], 3],
    ]);
    expect(copyOverruns(deck, rules({}, { maxCopiesPerName: null }))).toEqual([]);
    expect(copyOverruns(deck, null)).toEqual([]);
  });

  it('matches ban-list entries by reference, family or family + rarity', () => {
    expect(listed(['BR_34_C'], 'ALT_ALIZE_A_BR_34_C')).toBe(true);
    expect(listed(['OR_27_R1'], 'ALT_CORE_B_OR_27_R2')).toBe(false);
    expect(listed(['AX_17'], 'ALT_CORE_B_AX_17_R1')).toBe(true);
    expect(listed(['ALT_CORE_B_AX_04_U_3'], 'ALT_CORE_B_AX_04_U_3')).toBe(true);
  });

  it('leaves out of the search the cards a format refuses', () => {
    expect(allowedInFormat({ reference: 'ALT_CORE_B_AX_04_C' }, rules())).toBe(true);
    expect(allowedInFormat({ reference: 'ALT_FUGUE_B_AX_04_C' }, rules())).toBe(false);
    expect(allowedInFormat({ reference: 'ALT_EOLE_B_AX_04_C' }, rules())).toBe(false);
    expect(allowedInFormat({ reference: 'ALT_CORE_B_BR_34_C' }, rules())).toBe(false);
    expect(allowedInFormat({ reference: 'ALT_CORE_B_BR_34_C' }, rules({ allowSuspended: true }))).toBe(true);
    // A card's own flags (in another format's list) do not count: only this format's lists.
    expect(allowedInFormat({ reference: 'ALT_CORE_B_AX_04_C', isBanned: true, isSuspended: true }, rules())).toBe(true);
    expect(allowedInFormat({ reference: 'ALT_CORE_B_AX_04_U_3' }, rules({ uniqueAllowlist: ['ALT_CORE_B_AX_04_U_4'] }))).toBe(false);
    expect(allowedInFormat({ reference: 'alt_core_b_ax_04_u_4' }, rules({ uniqueAllowlist: [' ALT_CORE_B_AX_04_U_4 '] }))).toBe(true);
    expect(allowedInFormat({ reference: 'ALT_FUGUE_B_AX_04_C' }, null)).toBe(true);
  });

  it('says why a Unique or non-deckable card cannot be added', () => {
    expect(addBlockedReason({ reference: 'ALT_CORE_B_AX_04_U_3' }, rules({}, { unique: 0 }), 'NUC')).toBe('Cartes uniques interdites en NUC');
    expect(addBlockedReason({ reference: 'ALT_CORE_B_AX_01_C', cardType: { reference: 'HERO' } }, rules(), 'Standard')).toBe('Carte non jouable dans un deck');
    expect(addBlockedReason({ reference: 'ALT_CORE_B_AX_31_C', cardType: { reference: 'TOKEN' } }, rules(), 'Standard')).toBe('Carte non jouable dans un deck');
    expect(addBlockedReason({ reference: 'ALT_CORE_B_FOILER_01_C' }, rules(), 'Standard')).toBe('Carte non jouable dans un deck');
    expect(addBlockedReason({ reference: 'ALT_CORE_B_AX_04_C' }, rules(), 'NUC')).toBeNull();
  });

  it('reads the Uniques allowed by hero, and the rarity caps', () => {
    const singleton = rules({ uniqueLimitsByHero: { '3': ['teija'], '5': ['sierra'] } }, { unique: null, rare: null, exalted: null });
    expect(uniqueLimit(singleton, 'Sierra')).toBe(5);
    expect(uniqueLimit(singleton, 'Inconnu')).toBe(3);
    expect(uniqueLimit(singleton, null)).toBe(3);
    expect(uniqueLimit(singleton, undefined)).toBe(3);
    expect(uniqueLimit(rules({ uniqueLimitsByHero: { bad: ['teija'] } }, { unique: 2 }), 'Inconnu')).toBe(2);
    expect(rarityLimits({ R: 2, E: 0, U: 4 }, singleton, 'Sierra')).toEqual([{ key: 'U', count: 4, limit: 5 }]);
    expect(rarityLimits({ R: 2, E: 0, U: 1 }, singleton, null)).toEqual([{ key: 'U', count: 1, limit: 3 }]);
    expect(rarityLimits({ R: 2, E: 1, U: 0 }, rules())).toEqual([
      { key: 'R', count: 2, limit: 15 },
      { key: 'E', count: 1, limit: 3 },
      { key: 'U', count: 0, limit: 3 },
    ]);
    expect(rarityLimits({ R: 2, E: 1, U: 0 }, null)).toEqual([]);
  });

  it('measures the card count against the minimum, or against the maximum once over it', () => {
    const r = rules({ minCards: 39, maxCards: 59 });
    expect(cardCount(14, r)).toEqual({ total: 14, bound: 39, outside: true });
    expect(cardCount(39, r)).toEqual({ total: 39, bound: 39, outside: false });
    expect(cardCount(59, r)).toEqual({ total: 59, bound: 39, outside: false });
    expect(cardCount(60, r)).toEqual({ total: 60, bound: 59, outside: true });
    expect(cardCount(12, rules({ minCards: null, maxCards: null }))).toEqual({ total: 12, bound: null, outside: false });
    expect(cardCount(12, null)).toEqual({ total: 12, bound: null, outside: false });
  });

  it('computes 3-state cardFormatVerdict() matching PHP cacCardFormatVerdict', () => {
    const sets = ['CORE', 'COREKS', 'BISE', 'ALIZE', 'CYCLONE', 'DUSTER', 'EOLE'];
    const standard = rules({
      code: 'standard',
      sets: { allowed: sets, forbidden: ['FUGUE'] },
      bannedCards: ['ALT_CORE_B_YZ_09_C'],
      suspendedCards: ['BR_34_C', 'OR_27_R1', 'AX_17'],
    });
    const nuc = rules({ ...standard, code: 'nuc', limits: { ...standard.limits, unique: 0 } });
    const frontier = rules({ ...standard, code: 'frontier', uniqueAllowlist: ['ALT_CORE_B_OR_09_U_4261'] });
    const sandbox = rules({ ...standard, code: 'sandbox', allowBanned: true, allowSuspended: true, bannedCards: [], suspendedCards: [] });
    const sealed = rules({ ...standard, code: 'sealed', allowBanned: true, allowSuspended: true, limits: { ...standard.limits, unique: null }, sets: { allowed: [], forbidden: [] }, bannedCards: [], suspendedCards: [] });

    expect(cardFormatVerdict({ reference: 'ALT_CORE_B_AX_04_C' }, standard)).toBe(true);
    expect(cardFormatVerdict({ reference: 'ALT_CORE_B_YZ_09_C' }, standard)).toBe(false);
    expect(cardFormatVerdict({ reference: 'ALT_CORE_A_YZ_09_C' }, standard)).toBe(false);
    expect(cardFormatVerdict({ reference: 'ALT_ALIZE_B_BR_34_C' }, standard)).toBe(false);
    expect(cardFormatVerdict({ reference: 'ALT_CORE_B_BR_34_R1' }, standard)).toBe(true);
    expect(cardFormatVerdict({ reference: 'ALT_CORE_B_OR_27_R1' }, standard)).toBe(false);
    expect(cardFormatVerdict({ reference: 'ALT_CORE_B_AX_17_R2' }, standard)).toBe(false);
    expect(cardFormatVerdict({ reference: 'ALT_CORE_B_BR_34_C' }, sandbox)).toBe(true);
    // A card's own flags (in another format's list) do not count: only this format's lists.
    expect(cardFormatVerdict({ reference: 'ALT_CORE_B_AX_04_C', isBanned: true, isSuspended: true } as never, standard)).toBe(true);

    expect(cardFormatVerdict({ reference: 'ALT_CORE_B_AX_05_U_42' }, standard)).toBe(true);
    expect(cardFormatVerdict({ reference: 'ALT_CORE_B_AX_05_U_42' }, nuc)).toBe(false);
    expect(cardFormatVerdict({ reference: 'ALT_CORE_B_OR_09_U_4261' }, frontier)).toBe(true);
    expect(cardFormatVerdict({ reference: 'ALT_CORE_B_OR_09_U_4262' }, frontier)).toBe(false);
    expect(cardFormatVerdict({ reference: 'ALT_CORE_B_AX_04_C' }, frontier)).toBe(true);

    expect(cardFormatVerdict({ reference: 'ALT_FUGUE_B_AX_04_C' }, standard)).toBeNull();
    expect(cardFormatVerdict({ reference: 'ALT_NEWSET_B_AX_04_C' }, standard)).toBeNull();
    expect(cardFormatVerdict({ reference: 'ALT_CORE_B_AX_04_C' }, sealed)).toBeNull();
    expect(cardFormatVerdict({ reference: 'not-a-ref' }, standard)).toBeNull();
    expect(cardFormatVerdict({ reference: 'ALT_CORE_B_AX_04_C' }, null)).toBeNull();

    const fanRules = rules({
      code: 'standard',
      sets: { allowed: ['CORE', 'RUA1'], forbidden: ['FUGUE'] },
      bannedCards: ['FAN_RUA1_B_LY_102_C'],
      suspendedCards: ['LY_103'],
    });
    expect(cardFormatVerdict({ reference: 'FAN_RUA1_A_LY_102_C' }, fanRules)).toBe(false);
    expect(cardFormatVerdict({ reference: 'FAN_RUA1_A_LY_103_R1' }, fanRules)).toBe(false);
    expect(cardFormatVerdict({ reference: 'FAN_RUA1_A_LY_104_C' }, fanRules)).toBe(true);
  });

  it('derives season-scoped Frontier format ids from DeckApi season codes', () => {
    expect(frontierFormatFromSeason('S5')).toBe('frontier_s05');
    expect(frontierFormatFromSeason('s12')).toBe('frontier_s12');
    expect(frontierFormatFromSeason('frontier_s04')).toBe('frontier_s04');
    expect(frontierFormatFromSeason('frontier')).toBeUndefined();
    expect(frontierFormatFromSeason('')).toBeUndefined();
    expect(frontierFormatFromSeason(null)).toBeUndefined();
  });
});
