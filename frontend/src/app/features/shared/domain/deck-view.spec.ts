import { cardImageSources, isUniqueReference, setImageUrl, uniqueArtSources, uniqueCardId } from './card-art';
import { CARD_SETS } from './card-filters';
import { cardToLine, deckStats, decklistText, groupByCost, groupIdOfType, groupLines, heroOf, lastModified, lineToCard, mergeUniqueFace, toDeckListItem, tournamentRecordOf, uniqueNeedsPrintedEffect } from './deck-view';
import type { Card, Deck, HydratedLine } from './models';
import { localizedText } from './models';

const rows: HydratedLine[] = [
  { quantity: 3, card: { reference: 'ALT_CORE_B_YZ_10_C', name: 'Zou !', cardType: { reference: 'SPELL' }, mainCost: 2, recallCost: 4 } },
  {
    quantity: 2,
    card: {
      reference: 'ALT_CORE_B_YZ_11_R1',
      name: 'Baba Yaga',
      cardType: { reference: 'CHARACTER' },
      mainCost: 3,
      recallCost: 2,
      forestPower: 3,
      mountainPower: 2,
      oceanPower: 2,
    },
  },
  { quantity: 1, card: { reference: 'ALT_CORE_B_YZ_12_C', name: 'Apprenti', cardType: { reference: 'CHARACTER' }, mainCost: 1, recallCost: 1, forestPower: 1 } },
  { quantity: 1, card: { reference: 'ALT_CORE_B_YZ_13_C', name: 'Big', cardType: { reference: 'SPELL' }, mainCost: 9, recallCost: 8 } },
];

describe('line ⇄ card mappers', () => {
  it('round-trips the rich decks API line shape', () => {
    const line = cardToLine(rows[1].card, 2);
    expect(line).toMatchObject({ cardReference: 'ALT_CORE_B_YZ_11_R1', quantity: 2, cardTypeReference: 'CHARACTER', forestPower: 3 });
    expect(lineToCard(line)).toMatchObject({ reference: 'ALT_CORE_B_YZ_11_R1', name: 'Baba Yaga', mainCost: 3, recallCost: 2 });
    expect(line.mainEffect).toBeUndefined();
  });

  it('keeps a unique’s printed effect on the guest line and fills it when the line has none', () => {
    const unique: Card = {
      reference: 'ALT_DUSTER_B_YZ_87_U_3890',
      name: { fr: 'Chasseur de Hextag' },
      cardType: { reference: 'CHARACTER', name: { fr: 'Personnage' } },
      cardSubTypes: [{ name: { fr: 'Gredin' } }],
      mainCost: 2,
      recallCost: 1,
      mainEffect: { fr: '{J} Piochez une carte.' },
      echoEffect: { fr: '{D} : [] [Ravitaillez].' },
    };
    const line = cardToLine(unique, 1);
    expect(line.mainEffect).toEqual({ fr: '{J} Piochez une carte.' });
    expect(localizedText(lineToCard(line).mainEffect, 'fr')).toBe('{J} Piochez une carte.');
    expect(uniqueNeedsPrintedEffect(lineToCard({ cardReference: unique.reference, quantity: 1, name: 'Chasseur de Hextag', mainCost: 2 }))).toBe(true);

    const bare = lineToCard({ cardReference: unique.reference, quantity: 1, name: 'Chasseur de Hextag', mainCost: 2, recallCost: 1 });
    const face = mergeUniqueFace(bare, unique);
    expect(localizedText(face.mainEffect, 'fr')).toBe('{J} Piochez une carte.');
    expect(face.mainCost).toBe(2);
    expect(face.cardSubTypes?.[0]).toEqual({ name: { fr: 'Gredin' } });
    expect(uniqueNeedsPrintedEffect(face)).toBe(false);
    expect(mergeUniqueFace(unique, { ...unique, mainEffect: { fr: 'remplacé' } }).mainEffect).toEqual(unique.mainEffect);
  });
});

describe('groupLines / groupByCost', () => {
  it('groups characters before spells, sorted by cost then name, and keeps TOKEN out of characters', () => {
    const groups = groupLines(rows);
    expect(groups.map((g) => [g.label, g.count, g.distinct])).toEqual([
      ['Personnages', 3, 2],
      ['Sorts', 4, 2],
    ]);
    expect(groups[0].lines.map((l) => l.card.name)).toEqual(['Apprenti', 'Baba Yaga']);
    expect(groupIdOfType('CHARACTER')).toBe('characters');
    expect(groupIdOfType('TOKEN')).toBe('other');
  });

  it('buckets 7+ costs together and sorts lines inside each bucket', () => {
    expect(groupByCost(rows).map((g) => g.label)).toEqual(['Coût 1', 'Coût 2', 'Coût 3', 'Coût 7+']);
    const sameCost: HydratedLine[] = [
      { quantity: 1, card: { reference: 'ALT_CORE_B_YZ_20_C', name: 'Zebra', mainCost: 2 } },
      { quantity: 1, card: { reference: 'ALT_CORE_B_YZ_21_C', name: 'Alpha', mainCost: 2 } },
    ];
    expect(groupByCost(sameCost)[0].lines.map((l) => l.card.name)).toEqual(['Alpha', 'Zebra']);
  });

  it('keeps 0-cost cards distinct from null/undefined cost cards and assigns unique keys (WNC-095)', () => {
    const mixed: HydratedLine[] = [
      { quantity: 1, card: { reference: 'ALT_CORE_B_YZ_30_C', name: 'Unhydrated', mainCost: null } },
      { quantity: 2, card: { reference: 'ALT_CORE_B_YZ_31_C', name: 'Missing' } },
      { quantity: 1, card: { reference: 'ALT_CORE_B_YZ_32_C', name: 'Freebie', mainCost: 0 } },
      { quantity: 1, card: { reference: 'ALT_CORE_B_YZ_33_C', name: 'OneDrop', mainCost: 1 } },
      { quantity: 1, card: { reference: 'ALT_CORE_B_YZ_34_C', name: 'SevenDrop', mainCost: 8 } },
    ];
    const groups = groupByCost(mixed);
    expect(groups.map((g) => [g.key, g.label, g.count])).toEqual([
      ['cost-0', 'Coût 0', 1],
      ['cost-1', 'Coût 1', 1],
      ['cost-7+', 'Coût 7+', 1],
      ['cost-unknown', 'Coût inconnu', 3],
    ]);
    expect(groups[3].lines.map((l) => l.card.name)).toEqual(['Missing', 'Unhydrated']);
  });
});

describe('deckStats', () => {
  it('builds cost histograms, terrain totals (characters only) and rarity counts', () => {
    const s = deckStats(rows);
    expect(s.main).toEqual([1, 3, 2, 0, 0, 0, 1]);
    expect(s.reserve).toEqual([1, 2, 0, 3, 0, 0, 1]);
    expect(s.mainZero).toBe(0);
    expect(s.reserveZero).toBe(0);
    expect(s.terrain).toEqual({ foret: 7, montagne: 4, ocean: 4 });
    expect(s.rarity).toEqual({ C: 5, R: 2, U: 0, E: 0 });
  });

  it('tracks explicit 0-cost separately and skips null/undefined costs instead of inflating bucket 1 (WNC-095)', () => {
    const s = deckStats([
      { quantity: 2, card: { reference: 'ALT_CORE_B_YZ_40_C', name: 'Zero', mainCost: 0, recallCost: 0 } },
      { quantity: 3, card: { reference: 'ALT_CORE_B_YZ_41_C', name: 'Null', mainCost: null, recallCost: undefined } },
      { quantity: 1, card: { reference: 'ALT_CORE_B_YZ_42_C', name: 'One', mainCost: 1, recallCost: 2 } },
    ]);
    expect(s.main).toEqual([1, 0, 0, 0, 0, 0, 0]);
    expect(s.reserve).toEqual([0, 1, 0, 0, 0, 0, 0]);
    expect(s.mainZero).toBe(2);
    expect(s.reserveZero).toBe(2);
    expect(s.rarity.C).toBe(6);
  });
});

describe('lastModified', () => {
  it('takes the latest of createdAt and updatedAt, or the only one present', () => {
    expect(lastModified({ createdAt: '2026-05-01T10:00:00+00:00', updatedAt: '2026-09-26T11:23:07+00:00' })).toBe('2026-09-26T11:23:07+00:00');
    expect(lastModified({ createdAt: '2026-05-01T10:00:00+00:00', updatedAt: null })).toBe('2026-05-01T10:00:00+00:00');
    expect(lastModified({ updatedAt: '2026-09-26T11:23:07+00:00' })).toBe('2026-09-26T11:23:07+00:00');
    // Offsets are compared as instants, not as strings.
    expect(lastModified({ createdAt: '2026-09-26T12:00:00+02:00', updatedAt: '2026-09-26T11:00:00+00:00' })).toBe('2026-09-26T11:00:00+00:00');
    expect(lastModified({ createdAt: 'nope', updatedAt: null })).toBe('');
    expect(lastModified({})).toBe('');
  });
});

describe('toDeckListItem', () => {
  it('reads the author from `user.username`, and none from the `[]` the public list sends today', () => {
    const base: Deck = { id: 'p1', name: 'Zoo', format: 'frontier', legal: true, stats: { totalCards: 39, hero: { reference: 'ALT_CORE_B_MU_01_C', name: 'Teija & Nauraa' } } };
    expect(toDeckListItem({ ...base, user: { username: ' Yutsa ' } }).author).toBe('Yutsa');
    expect(toDeckListItem({ ...base, user: [] }).author).toBeNull();
    expect(toDeckListItem(base).author).toBeNull();
  });

  it('summarises a guest deck from its lines', () => {
    const deck: Deck = {
      id: 'guest-1',
      name: 'Moyo',
      format: 'frontier',
      guest: true,
      hero: { reference: 'ALT_CORE_B_YZ_01_C', name: 'Moyo & Silk', faction: 'YZ' },
      deckCards: [
        { cardReference: 'ALT_CORE_B_YZ_01_C', quantity: 1, cardTypeReference: 'HERO' },
        { cardReference: 'ALT_CORE_B_YZ_10_C', quantity: 3, cardTypeReference: 'SPELL' },
      ],
    };
    const item = toDeckListItem(deck);
    expect(item).toMatchObject({ total: 3, formatLabel: 'Frontier', formatTone: 'violet', legal: false, guest: true });
    expect(item.rarity).toEqual({ C: 3, R: 0, U: 0, E: 0 });
  });

  it('uses public list stats when lines are absent', () => {
    const item = toDeckListItem({
      id: 'x',
      name: 'Public',
      format: 'standard',
      legal: true,
      stats: { totalCards: 39, hero: { reference: 'ALT_CORE_B_LY_03_C', name: 'Fen & Crowbar' }, byRarity: { C: 21, R: 15, U: 3, E: 0 } },
    });
    expect(item.hero).toEqual({ reference: 'ALT_CORE_B_LY_03_C', name: 'Fen & Crowbar', faction: 'LY' });
    expect(item.total).toBe(39);
    expect(item.legal).toBe(true);
    expect(heroOf({ id: 'y', name: 'n' })).toBeNull();
  });
});

describe('decklistText', () => {
  it('writes "qty reference" lines with the hero first and avoids duplicating hero lines missing cardType', () => {
    const hero = { reference: 'ALT_CORE_B_YZ_01_C', name: 'Moyo', faction: 'YZ' };
    const withBareHero: HydratedLine[] = [{ quantity: 1, card: { reference: hero.reference } }, rows[0]];
    expect(decklistText(withBareHero, hero)).toBe('1 ALT_CORE_B_YZ_01_C\n3 ALT_CORE_B_YZ_10_C');
  });
});

describe('card art', () => {
  it('shows a unique with its own illustration, never the common print', () => {
    expect(uniqueCardId('ALT_EOLE_B_OR_109_U_374')).toBe('ALT_EOLE_B_OR_109');
    expect(isUniqueReference('ALT_EOLE_B_OR_109_R1')).toBe(false);
    expect(cardImageSources('ALT_EOLE_B_OR_109_U_374')).toEqual([
      'https://cdn.alteredcore.org/illustrations/EOLE/ALT_EOLE_B_OR_109_U_FRAMELESS_T1.webp',
      'https://cdn.alteredcore.org/cards/assets/EOLE/ALT_EOLE_B_OR_109_U.webp',
      'assets/img/cardback.webp',
    ]);
    expect(cardImageSources('ALT_CORE_B_AX_04_C')).toEqual([
      'https://cdn.alteredcore.org/cards/fr/CORE/ALT_CORE_B_AX_04_C.webp',
      'assets/img/cardback.webp',
    ]);
  });

  it('tries the CORE illustration for a Kickstarter unique', () => {
    expect(uniqueArtSources('ALT_COREKS_B_AX_06_U_12')).toContain(
      'https://cdn.alteredcore.org/illustrations/CORE/ALT_CORE_B_AX_06_U_FRAMELESS_T1.webp',
    );
  });

  it('points every extension at its small set logo', () => {
    expect(CARD_SETS.map((set) => set.reference).sort()).toEqual(
      ['ALIZE', 'BISE', 'CORE', 'COREKS', 'CYCLONE', 'DUSTER', 'EOLE', 'FUGUE'],
    );
    for (const set of CARD_SETS) {
      expect(setImageUrl(set.reference)).toBe(`assets/set-logos/${set.reference}.svg`);
    }
  });
});


describe('tournamentRecordOf', () => {
  it('sums wins and losses over every tournament, most recent tournament first', () => {
    const record = tournamentRecordOf({
      tournaments: [
        { tournamentParentId: 124, name: 'Weekly 12', games: 3, wins: 1, losses: 2, lastPlayedAt: '2026-11-19T19:00:00+00:00' },
        { tournamentParentId: 123, name: 'Re:Union Cup #4', games: 7, wins: 5, losses: 2, lastPlayedAt: '2026-11-22T19:00:00+00:00' },
      ],
    });
    expect(record).toEqual({ wins: 6, losses: 4, winRate: 60, tournaments: ['Re:Union Cup #4', 'Weekly 12'] });
  });

  it('is null without a tournament, and has no rate without a game won or lost', () => {
    expect(tournamentRecordOf({})).toBeNull();
    expect(tournamentRecordOf({ tournaments: [] })).toBeNull();
    expect(tournamentRecordOf({ tournaments: [{ name: 'Open', wins: 0, losses: 0 }] })).toEqual({ wins: 0, losses: 0, winRate: null, tournaments: ['Open'] });
  });

  it('is on the deck list item', () => {
    const item = toDeckListItem({ id: 'd', name: 'D', tournaments: [{ name: 'Cup', wins: 2, losses: 1 }] });
    expect(item.tournament).toMatchObject({ wins: 2, losses: 1, winRate: 67 });
  });
});
