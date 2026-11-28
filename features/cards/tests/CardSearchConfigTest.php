<?php
// Tests for features/cards/includes/card-search-config.php:
// catalog derivation, absorbed type filtering, URL parameter parsing & validation.

$cardsRoot = dirname(__DIR__);
require_once $cardsRoot . '/includes/card-search-config.php';

$cat = cacBuildCardSearchCatalog('fr', ['page_title' => 'Cartes Test']);

assertSame('Cartes Test', $cat['txt']['page_title'] ?? null, 'extraTxt overrides localized txt map');
assertTrue(is_array($cat['typesDataDisplay']) && !empty($cat['typesDataDisplay']), 'typesDataDisplay is populated');

// Types absorbed into types_merged must not appear as standalone filter chips
$mergedKeys = array_keys($cat['typesMergedData']);
$absorbedLeaks = [];
foreach ($cat['typesMergedData'] as $values) {
    foreach ((array)$values as $val) {
        if (!in_array($val, $mergedKeys, true) && isset($cat['typesDataDisplay'][$val])) {
            $absorbedLeaks[] = $val;
        }
    }
}
assertSame([], $absorbedLeaks, 'absorbed types are excluded from typesDataDisplay');

assertTrue(is_string($cat['defaultSort1']) && $cat['defaultSort1'] !== '', 'defaultSort1 keeps a valid non-empty value');
assertTrue(!empty($cat['validSorts']), 'validSorts has at least one entry');
assertTrue(!empty($cat['setChildren']) && !empty($cat['subSets']), 'setChildren and subSets are populated from altered.json');
assertTrue(is_array($cat['noUniqueSets']) && !empty($cat['noUniqueSets']), 'noUniqueSets lists sets without uniques');
assertTrue(!empty($cat['playsetMeta']['sets']) && !empty($cat['playsetMeta']['factions']), 'playsetMeta carries sets and factions');

// URL parsing: defaults when omitted, sanitization for invalid inputs
$parsedInvalid = cacParseCardSearchUrl([
    'q'            => '  Akesha  ',
    'faction'      => ['AX', 'NOT_A_FACTION'],
    'cols'         => '99',
    'kwMode'       => 'and',
    'hasNoEffect'  => 'true',
    'costRelation' => 'invalid_rel',
    'format'       => 'not a valid format!',
], $cat);

assertSame('Akesha', $parsedInvalid['selected']['q'], 'q is trimmed');
assertSame(['AX'], $parsedInvalid['selected']['faction'], 'invalid faction codes are filtered out');
assertSame(true, $parsedInvalid['initial']['factionExplicit'], 'factionExplicit is true when faction param present');
assertSame(false, $parsedInvalid['initial']['typeExplicit'], 'typeExplicit is false when type param absent');
assertSame([], $parsedInvalid['selected']['type'], 'selected.type stays empty when type is not explicit');
assertSame($cat['defaultCols'], $parsedInvalid['cols'], 'out-of-range cols falls back to defaultCols');
assertSame('and', $parsedInvalid['initial']['keywordMode'], 'kwMode=and is preserved');
assertSame(true, $parsedInvalid['initial']['hasNoEffect'], 'hasNoEffect=true is parsed as boolean');
assertSame('', $parsedInvalid['initial']['costRelation'], 'invalid costRelation is rejected');
assertSame('', $parsedInvalid['initial']['format'], 'invalid format ID is rejected');

// URL parsing: valid explicit overrides
$parsedExplicit = cacParseCardSearchUrl([
    'type'         => ['SPELL', 'BOGUS'],
    'cols'         => '3',
    'costRelation' => 'main_gt',
    'isBanned'     => 'true',
], $cat);

assertSame(true, $parsedExplicit['initial']['typeExplicit'], 'typeExplicit is true when type param present');
assertSame(['SPELL'], $parsedExplicit['selected']['type'], 'valid explicit type is retained');
assertSame(3, $parsedExplicit['cols'], 'valid cols=3 is retained');
assertSame('main_gt', $parsedExplicit['initial']['costRelation'], 'valid costRelation=main_gt is accepted');
assertSame(true, $parsedExplicit['selected']['isBanned'], 'isBanned=true sets selected flag');
