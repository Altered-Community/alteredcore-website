<?php
/**
 * Deep card-search bootstrap module: derives catalog options/defaults/playset metadata
 * once (`cacBuildCardSearchCatalog`), parses URL filter parameters uniformly
 * (`cacParseCardSearchUrl`), and emits the widget scripts + config (`cacRenderCardSearchAssets`).
 */

require_once __DIR__ . '/functions.php';

/**
 * Derive all catalog maps, defaults, TomSelect JSON options, and playset metadata
 * needed by `card-search.php` and `card-search.js` callers (`cards`, `collection`, `playset`, `deckbuilder`).
 *
 * @param array<string, mixed> $extraTxt
 * @return array<string, mixed>
 */
function cacBuildCardSearchCatalog(string $uiLang, array $extraTxt = []): array
{
    $_ss        = loadSearchSettings();
    $_sharedTxt = $_ss['translations'][$uiLang] ?? [];
    $txt        = array_merge($_sharedTxt, $extraTxt);

    $setsData        = alteredData('sets');
    $subtypesData    = alteredData('subtypes');
    $raritiesData    = alteredData('rarities');
    $factionsData    = alteredData('factions');
    $keywordsData    = alteredData('keywords');
    $typesData       = alteredData('types');
    $typesMergedData = alteredData('types_merged');
    $variationsData  = alteredData('variations');

    $validFactions = array_keys($factionsData);
    $validTypes    = array_keys($typesData);
    $validSets     = array_keys($setsData);
    $validRarities = array_keys($raritiesData);

    // Hide types absorbed into a merged group when rendering filter chips.
    $_mergedKeys    = array_keys($typesMergedData);
    $_absorbedTypes = [];
    foreach ($typesMergedData as $_mk => $_mvs) {
        foreach ((array)$_mvs as $_mv) {
            if (!in_array($_mv, $_mergedKeys, true)) {
                $_absorbedTypes[$_mv] = true;
            }
        }
    }
    $typesDataDisplay = array_diff_key($typesData, $_absorbedTypes);

    $validSorts = array_keys($txt['sorts'] ?? []);
    if (empty($validSorts)) {
        $validSorts = ['default'];
    }

    $defaultFactions   = array_values(array_intersect((array)($_ss['default_factions']   ?? []), $validFactions));
    $defaultSets       = array_values(array_intersect((array)($_ss['default_sets']       ?? []), $validSets));
    $defaultRarities   = array_values(array_intersect((array)($_ss['default_rarities']   ?? []), $validRarities));
    $defaultTypes      = array_values(array_intersect((array)($_ss['default_types']      ?? []), $validTypes));
    $defaultVariations = array_values(array_intersect((array)($_ss['default_variations'] ?? []), array_keys($variationsData)));
    $defaultCollection = $_ss['default_collection'] ?? 'official';
    $defaultSort1      = $_ss['default_sort_1'] ?? 'default';
    $defaultSort2      = $_ss['default_sort_2'] ?? null;
    $defaultCols       = max(2, min(5, (int)($_ss['default_cols'] ?? 4)));

    $setOptionsJson = json_encode(array_values(array_map(
        static function ($ref, $set) use ($uiLang): array {
            return [
                'value'     => $ref,
                'text'      => $set[$uiLang] ?? $set['en'],
                'icon'      => $set['icon'] ?? '',
                'type'      => $set['type'] ?? 'official',
                'publisher' => $set['publisher'] ?? 'Equinox',
                'subtype'   => $set['subtype'] ?? 'main',
            ];
        },
        array_keys($setsData),
        array_values($setsData)
    )));
    $subtypeOptionsJson = json_encode(array_values(array_map(
        static fn($code, $names): array => ['value' => $code, 'text' => $names[$uiLang] ?? $names['en']],
        array_keys($subtypesData),
        array_values($subtypesData)
    )));
    $keywordOptionsJson = json_encode(array_values(array_map(
        static fn($code, $names): array => ['value' => $code, 'text' => $names[$uiLang] ?? $names['en']],
        array_keys($keywordsData),
        array_values($keywordsData)
    )));
    $variationOptionsJson = json_encode(array_values(array_map(
        static fn($code, $names): array => ['value' => $code, 'text' => $names[$uiLang] ?? $names['en']],
        array_keys($variationsData),
        array_values($variationsData)
    )));

    $setChildren = [];
    $subSets     = [];
    foreach ($setsData as $_sref => $_sd) {
        if (($_sd['subtype'] ?? '') !== 'sub') {
            continue;
        }
        $subSets[] = $_sref;
        if (!empty($_sd['parent'])) {
            $setChildren[$_sd['parent']][] = $_sref;
        }
    }
    $noUniqueSets    = array_values(array_keys(array_filter($setsData, static fn($s) => ($s['uniques'] ?? true) === false)));
    $uniqueExtraSets = array_values(array_intersect(['COREKS'], $validSets));

    $playsetFactions = [];
    foreach ($factionsData as $_fk => $_fv) {
        $playsetFactions[] = [
            'code'  => $_fk,
            'name'  => $_fv[$uiLang] ?? $_fv['en'] ?? $_fk,
            'color' => $_fv['color'] ?? 'var(--ac-color-text-muted)',
        ];
    }
    $_psCoreNote = $_sharedTxt['playset']['core_note'] ?? ($uiLang === 'fr'
        ? 'Regroupe les éditions Au-delà des Portes (CORE) et sa version Kickstarter (COREKS).'
        : 'Combines the Beyond the Gates (CORE) edition and its Kickstarter version (COREKS).');
    $playsetSets = [];
    foreach (array_reverse(array_filter($setsData, static fn($s) => ($s['subtype'] ?? '') === 'main'), true) as $_sk => $_sv) {
        $_entry = [
            'code' => $_sk,
            'name' => $_sv[$uiLang] ?? $_sv['en'] ?? $_sk,
            'icon' => $_sv['icon'] ?? '',
        ];
        if ($_sk === 'CORE') {
            $_entry['note'] = $_psCoreNote;
        }
        $playsetSets[] = $_entry;
    }
    $playsetRarities = [];
    foreach (['COMMON', 'RARE', 'EXALTED'] as $_rk) {
        if (!isset($raritiesData[$_rk])) {
            continue;
        }
        $playsetRarities[$_rk] = [
            'name' => $raritiesData[$_rk][$uiLang] ?? $raritiesData[$_rk]['en'] ?? $_rk,
            'gem'  => $raritiesData[$_rk]['gem'] ?? substr($_rk, 0, 1),
        ];
    }
    $playsetTypes = [];
    foreach ($typesData as $_tk => $_tv) {
        $playsetTypes[$_tk] = $_tv[$uiLang] ?? $_tv['en'] ?? $_tk;
    }
    $baseUrl = defined('BASE_URL') ? BASE_URL : '';

    return [
        'searchSettings'       => $_ss,
        'sharedTxt'            => $_sharedTxt,
        'txt'                  => $txt,
        'setsData'             => $setsData,
        'subtypesData'         => $subtypesData,
        'raritiesData'         => $raritiesData,
        'factionsData'         => $factionsData,
        'keywordsData'         => $keywordsData,
        'typesData'            => $typesData,
        'typesMergedData'      => $typesMergedData,
        'variationsData'       => $variationsData,
        'typesDataDisplay'     => $typesDataDisplay,
        'validFactions'        => $validFactions,
        'validTypes'           => $validTypes,
        'validSets'            => $validSets,
        'validRarities'        => $validRarities,
        'validSorts'           => $validSorts,
        'defaultFactions'      => $defaultFactions,
        'defaultSets'          => $defaultSets,
        'defaultRarities'      => $defaultRarities,
        'defaultTypes'         => $defaultTypes,
        'defaultVariations'    => $defaultVariations,
        'defaultCollection'    => $defaultCollection,
        'defaultSort1'         => $defaultSort1,
        'defaultSort2'         => $defaultSort2,
        'defaultCols'          => $defaultCols,
        'setOptionsJson'       => $setOptionsJson,
        'subtypeOptionsJson'   => $subtypeOptionsJson,
        'keywordOptionsJson'   => $keywordOptionsJson,
        'variationOptionsJson' => $variationOptionsJson,
        'setChildren'          => $setChildren,
        'subSets'              => $subSets,
        'noUniqueSets'         => $noUniqueSets,
        'uniqueExtraSets'      => $uniqueExtraSets,
        'playsetMeta'          => [
            'factions'    => $playsetFactions,
            'sets'        => $playsetSets,
            'setBg'       => $baseUrl . '/features/cards/assets/set/small_bg/',
            'factionIcon' => $baseUrl . '/features/cards/assets/faction/',
            'gemBase'     => $baseUrl . '/features/cards/assets/gems/',
            'rarities'    => $playsetRarities,
            'types'       => $playsetTypes,
        ],
    ];
}

/**
 * Parse URL query parameters into validated initial filter state (`selected` for PHP HTML, `initial` for CardSearch JS).
 *
 * @param array<string, mixed> $get
 * @param array<string, mixed> $catalog
 * @return array<string, mixed>
 */
function cacParseCardSearchUrl(array $get, array $catalog): array
{
    $q           = trim((string)($get['q'] ?? ''));
    $sort        = in_array($get['sort'] ?? '', $catalog['validSorts'], true) ? (string)$get['sort'] : 'default';
    $defaultCols = (int)$catalog['defaultCols'];
    $cols        = (int)($get['cols'] ?? $defaultCols);
    if (!in_array($cols, [1, 2, 3, 4, 5], true)) {
        $cols = $defaultCols;
    }

    $factions = array_values(array_intersect(array_filter((array)($get['faction'] ?? [])), $catalog['validFactions']));
    $types    = array_key_exists('type', $get)
        ? array_values(array_intersect(array_filter((array)$get['type']), $catalog['validTypes']))
        : $catalog['defaultTypes'];
    $rarities = array_key_exists('rarity', $get)
        ? array_values(array_intersect(array_filter((array)$get['rarity']), $catalog['validRarities']))
        : $catalog['defaultRarities'];
    $sets = array_key_exists('set', $get)
        ? array_values(array_intersect(array_filter((array)$get['set']), $catalog['validSets']))
        : $catalog['defaultSets'];

    $keywords   = array_values(array_intersect(array_filter((array)($get['keyword'] ?? [])), array_keys($catalog['keywordsData'])));
    $subtypes   = array_values(array_intersect(array_filter((array)($get['subtype'] ?? [])), array_keys($catalog['subtypesData'])));
    $variations = array_key_exists('variation', $get)
        ? array_values(array_intersect(array_filter((array)$get['variation']), array_keys($catalog['variationsData'])))
        : $catalog['defaultVariations'];

    $mainCost     = cacValidateNumExpr($get['mainCost'] ?? null);
    $recallCost   = cacValidateNumExpr($get['recallCost'] ?? null);
    $forest       = cacValidateNumExpr($get['forest'] ?? null);
    $mountain     = cacValidateNumExpr($get['mountain'] ?? null);
    $ocean        = cacValidateNumExpr($get['ocean'] ?? null);
    $kwMode       = ($get['kwMode'] ?? '') === 'and' ? 'and' : 'or';
    $hasNoEffect  = ($get['hasNoEffect'] ?? '') === 'true';
    $_rawFormat   = trim((string)($get['format'] ?? ''));
    $format       = ($_rawFormat !== '' && alteredIsValidUniquesFormatId($_rawFormat)) ? $_rawFormat : '';
    $_rawCr       = (string)($get['costRelation'] ?? '');
    $costRelation = in_array($_rawCr, ['eq', 'main_gt', 'recall_gt'], true) ? $_rawCr : '';
    $isBanned     = ($get['isBanned'] ?? '') === 'true';
    $isErrated    = ($get['isErrated'] ?? '') === 'true';
    $isSuspended  = ($get['isSuspended'] ?? '') === 'true';

    return [
        'cols'       => $cols,
        'sets'       => $sets,
        'subtypes'   => $subtypes,
        'keywords'   => $keywords,
        'variations' => $variations,
        'selected'   => [
            'q'           => $q,
            'faction'     => $factions,
            'type'        => array_key_exists('type', $get) ? $types : [],
            'rarity'      => array_key_exists('rarity', $get) ? $rarities : [],
            'sets'        => array_key_exists('set', $get) ? $sets : [],
            'sort'        => $sort,
            'isBanned'    => $isBanned,
            'isErrated'   => $isErrated,
            'isSuspended' => $isSuspended,
        ],
        'initial' => [
            'q'               => $q,
            'faction'         => $factions,
            'factionExplicit' => array_key_exists('faction', $get),
            'type'            => $types,
            'typeExplicit'    => array_key_exists('type', $get),
            'rarity'          => $rarities,
            'rarityExplicit'  => array_key_exists('rarity', $get),
            'sets'            => $sets,
            'setsExplicit'    => array_key_exists('set', $get),
            'subtypes'        => $subtypes,
            'keywords'        => $keywords,
            'variations'      => $variations,
            'mainCost'        => $mainCost,
            'recallCost'      => $recallCost,
            'forest'          => $forest,
            'mountain'        => $mountain,
            'ocean'           => $ocean,
            'keywordMode'     => $kwMode,
            'hasNoEffect'     => $hasNoEffect,
            'costRelation'    => $costRelation,
            'format'          => $format,
            'isBanned'        => $isBanned,
            'isErrated'       => $isErrated,
            'isSuspended'     => $isSuspended,
            'sort'            => $sort,
        ],
    ];
}

/**
 * Emit TomSelect assets, card-search JS modules (optionally ownership alt-art assets),
 * and initialize `CardSearch({...})`.
 *
 * @param array<string, mixed> $jsConfig
 * @param array{ownAltArtActive?: bool, onColsChange?: bool, cardsScripts?: bool} $opts
 */
function cacRenderCardSearchAssets(array $jsConfig, array $opts = []): void
{
    $assetsBase = h(BASE_URL . '/features/cards/assets');
    ?>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/tom-select@2.4.3/dist/css/tom-select.bootstrap5.min.css">
<script src="https://cdn.jsdelivr.net/npm/tom-select@2.4.3/dist/js/tom-select.complete.min.js"></script>
<script src="<?= $assetsBase ?>/card-search-playset.js"></script>
<?php if (!isset($opts['cardsScripts']) || $opts['cardsScripts']): ?>
<script src="<?= $assetsBase ?>/card-v2.js"></script>
<script src="<?= $assetsBase ?>/card-search-query.js"></script>
<script src="<?= $assetsBase ?>/card-search-effects.js"></script>
<script src="<?= $assetsBase ?>/card-search.js"></script>
<?php else: ?>
<script src="<?= $assetsBase ?>/card-search.js"></script>
<?php endif; ?>
<?php if (!empty($opts['ownAltArtActive'])): ?>
<link rel="stylesheet" href="<?= h(BASE_URL) ?>/features/ownership/assets/style.css">
<script src="<?= h(BASE_URL) ?>/features/ownership/js/card-tilt.js"></script>
<script src="<?= h(BASE_URL) ?>/features/ownership/js/alt-art-widget.js"></script>
<script src="<?= h(BASE_URL) ?>/features/ownership/js/card-modal-enhance.js"></script>
<?php endif; ?>
<script>
(function () {
    var cfg = <?= json_encode($jsConfig, JSON_UNESCAPED_UNICODE) ?>;
    <?php if (!empty($opts['onColsChange'])): ?>
    cfg.onColsChange = function (n) {
        var grid = document.getElementById('cs-grid');
        if (grid) grid.style.setProperty('--cards-mobile-cols', n >= 3 ? 2 : n);
    };
    <?php endif; ?>
    CardSearch(cfg);
})();
</script>
<?php
}
