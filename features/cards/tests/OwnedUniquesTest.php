<?php
require_once __DIR__ . '/../includes/owned-uniques.php';

// Unique references, classical and legacy forms.
assertSame(true, cacIsUniqueReference('ALT_EOLE_B_AX_107_U_297'), 'classical Unique reference');
assertSame(true, cacIsUniqueReference('ALT_CORE_B_AX_04_1234'), 'legacy Unique reference');
assertSame(false, cacIsUniqueReference('ALT_CORE_B_AX_04_R1'), 'a rare is no Unique');
assertSame(false, cacIsUniqueReference('ALT_ALIZE_A_AX_35_C'), 'an alt art is no Unique');

// Re:Builder always sends a variation: the ownership API filtered, the Uniques must be added back.
assertSame(true, cacOwnershipFiltered(['locale' => 'fr', 'page' => '1', 'itemsPerPage' => '36', 'variation' => ['standard']]), 'a variation is a filter');
assertSame(true, cacOwnershipFiltered(['locale' => 'fr', 'name' => 'Sierra']), 'a name is a filter');
assertSame(false, cacOwnershipFiltered(['locale' => 'fr', 'page' => '2', 'itemsPerPage' => '36', 'faction' => ['']]), 'locale, paging and empty values are not');

assertSame(true, cacOwnedUniquesWanted(['variation' => ['standard'], 'faction' => ['AX']]), 'standard prints, any rarity: Uniques wanted');
assertSame(true, cacOwnedUniquesWanted(['rarity' => ['RARE', 'UNIQUE'], 'cardType' => ['CHARACTER', 'SPELL']]), 'Unique rarity and characters asked');
assertSame(false, cacOwnedUniquesWanted(['rarity' => ['COMMON', 'RARE']]), 'no Unique rarity');
assertSame(false, cacOwnedUniquesWanted(['cardType' => ['SPELL']]), 'no character');
assertSame(false, cacOwnedUniquesWanted(['variation' => ['alt-art', 'promo']]), 'alt arts only');

// Candidates: owned Uniques not listed yet, in the sets asked for.
$collection = [
    ['reference' => 'ALT_EOLE_B_AX_107_U_297', 'quantity' => 1, 'isUnique' => true],
    ['reference' => 'ALT_CORE_B_BR_10_U_5', 'quantity' => 1, 'isUnique' => true],
    ['reference' => 'ALT_CORE_B_LY_12_U_8', 'quantity' => 1, 'isUnique' => true],
    ['reference' => 'ALT_CORE_B_AX_04_R1', 'quantity' => 3, 'isUnique' => false],
    ['reference' => 'ALT_CORE_B_MU_02_77', 'quantity' => 1],
];
assertSame(
    ['ALT_EOLE_B_AX_107_U_297' => 1, 'ALT_CORE_B_BR_10_U_5' => 1, 'ALT_CORE_B_MU_02_77' => 1],
    cacOwnedUniqueCandidates($collection, ['ALT_CORE_B_LY_12_U_8', 'ALT_CORE_B_AX_04_R1'], []),
    'every set: the Uniques not yet listed, legacy form included'
);
assertSame(
    ['ALT_CORE_B_BR_10_U_5' => 1, 'ALT_CORE_B_MU_02_77' => 1],
    cacOwnedUniqueCandidates($collection, ['ALT_CORE_B_LY_12_U_8'], ['CORE']),
    'one set: from the reference'
);

// Body of POST /api/v2/search: refs and the filters the catalog can't apply; disjoint lists stay local.
$local = [];
assertSame(
    'kind=unique&limit=200&ref[]=ALT_CORE_B_BR_10_U_5&faction[]=OR&subTypes[]=ANIMAL&mainCost[gte]=1&mainCost[lte]=3&forestPower[gte]=1&forestPower[lte]=4&name=Sierra%20%26%20Oddball',
    cacOwnedUniquesBody(['ALT_CORE_B_BR_10_U_5'], [
        'faction' => ['OR'], 'subTypes' => ['ANIMAL'], 'cardSet' => ['CORE'], 'variation' => ['standard'],
        'mainCost' => ['gte' => '1', 'lte' => '3'], 'forestPower' => ['1', '4'], 'name' => ' Sierra & Oddball ',
    ], 200, null, $local),
    'refs, faction, sub-types, costs and name'
);
assertSame(['forestPower' => [1, 4]], $local, 'disjoint power list filtered locally');
assertSame('kind=unique&limit=200&cursor=200&ref[]=A', cacOwnedUniquesBody(['A'], [], 200, 200), 'next page');
assertSame(
    'kind=unique&limit=200&ref[]=ALT_CORE_B_AX_12_U_5614',
    cacOwnedUniquesBody(['ALT_CORE_B_AX_12_U_5614'], ['name' => 'ALT_CORE_B_AX_12_U_5614'], 200, null),
    'reference search is not forwarded as name='
);
assertSame(
    'kind=unique&limit=200&ref[]=FAN_RUA1_B_LY_12_U_1',
    cacOwnedUniquesBody(['FAN_RUA1_B_LY_12_U_1'], ['name' => 'FAN_RUA1_B_LY_12_U_1'], 200, null),
    'FAN_ reference search is not forwarded as name='
);
assertSame(
    'kind=unique&limit=200&ref[]=ALT_CORE_B_AX_07_U_1&collectorNumber[]=BTG-AX-004-U-1',
    cacOwnedUniquesBody(['ALT_CORE_B_AX_07_U_1'], ['name' => ' btg-ax-004-u-1 '], 200, null),
    'collector number search is forwarded as collectorNumber[]'
);

// A card of the uniques API as an ownership item.
$item = cacUniqueAsOwnershipItem([
    'reference' => 'ALT_EOLE_B_AX_107_U_297',
    'name' => ['en_US' => 'Grand Ancestor', 'fr_FR' => 'Grand Ancêtre'],
    'collectorNumber' => 'ROC-107-U-297',
    'set' => ['reference' => 'EOLE'],
    'faction' => ['code' => 'OR', 'name' => 'Ordis'],
    'cardSubTypes' => [['reference' => 'SOLDIER']],
    'mainCost' => 3, 'recallCost' => 2, 'forestPower' => 1, 'mountainPower' => 2, 'oceanPower' => 0,
], 1, 'fr');
assertSame('ALT_EOLE_B_AX_107_U_297', $item['cardReference'], 'reference for the callers');
assertSame('Grand Ancêtre', $item['name'], 'name in the locale');
assertSame('ROC-107-U-297', $item['collectorNumber'], 'collector number preserved on ownership item');
assertSame('OR', $item['faction'], 'the Unique’s own faction');
assertSame(['UNIQUE', 'CHARACTER', 'EOLE', ['SOLDIER']], [$item['rarity'], $item['cardType'], $item['set'], $item['subTypes']], 'rarity, type, set, sub-types');
assertSame([3, 2, 1, 2, 0], [$item['mainCost'], $item['recallCost'], $item['forest'], $item['mountain'], $item['ocean']], 'costs and powers, ownership names');
assertSame('Grand Ancestor', cacUniqueAsOwnershipItem(['reference' => 'X', 'name' => ['en_US' => 'Grand Ancestor']], 1, 'de')['name'], 'English when the locale is missing');
