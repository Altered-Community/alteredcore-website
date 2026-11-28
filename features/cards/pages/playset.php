<?php
// Dedicated page for the "Physical Playset" dashboard (Profile G — Player
// playset). It embeds core-altered-cards' own card search widget forced to
// its already-built "playset" scope via ?tab=playset (read client-side by
// card-search.js), with the tab switcher hidden below so this page only ever
// shows that one scope — same pattern as ownership/pages/collection.php uses
// for the "Digital Ownership" scope.
require_once __DIR__ . '/../includes/functions.php';
$lang   = getLang();
$uiLang = getUiLang();

$txt = [
    'en' => ['page_title' => 'Physical Playset', 'login_prompt' => 'Log in to track your physical playset.',
             'btn_login' => 'Log in', 'back_cards' => 'Cards',
             'unavailable' => 'The physical collection feature is not enabled on this site.'],
    'fr' => ['page_title' => 'Playset physique', 'login_prompt' => 'Connectez-vous pour suivre votre playset physique.',
             'btn_login' => 'Se connecter', 'back_cards' => 'Cartes',
             'unavailable' => "La fonctionnalité de collection physique n'est pas activée sur ce site."],
][$uiLang];

$pageTitle    = $txt['page_title'];
$collEnabled  = defined('COLLECTION_MODE') && COLLECTION_MODE;
$loggedIn     = kcIsLoggedIn();

// The widget's initial tab is entirely driven by the URL's own ?tab= query
// string (read client-side from location.search), so a visitor landing here
// without it needs to be sent to the URL that actually carries it.
if ($collEnabled && $loggedIn && ($_GET['tab'] ?? '') !== 'playset') {
    redirect(BASE_URL . '/pages/playset?tab=playset');
}
?>
<div class="container py-4">

    <?php if (!$collEnabled): ?>
    <div class="alert alert-warning"><?= h($txt['unavailable']) ?></div>
    <?php elseif (!$loggedIn): ?>
    <div class="card-altered p-4">
        <p class="mb-2 text-muted"><?= h($txt['login_prompt']) ?></p>
        <a href="<?= h(BASE_URL) ?>/pages/login" class="btn btn-sm btn-primary-altered">
            <i class="fa-solid fa-right-to-bracket me-1"></i><?= h($txt['btn_login']) ?>
        </a>
    </div>
    <?php else:

    require_once __DIR__ . '/../includes/card-search-config.php';

    $_extraTxt = [
        'en' => ['page_title' => 'Cards', 'search_ph' => 'Search cards…'],
        'fr' => ['page_title' => 'Cartes', 'search_ph' => 'Rechercher par nom…'],
    ][$uiLang] ?? [];
    $_cat   = cacBuildCardSearchCatalog($uiLang, $_extraTxt);
    $cacTxt = $_cat['txt'];

    $_csUserId = kcCurrentUserId();
    $_collMode = true; // gated above: $collEnabled && $loggedIn

    // widget config for card-search.php — forced onto the "playset" tab, with
    // every other tab/section (all/unique/collection/ownership/favoris) hidden
    // below since this page only ever exposes the playset dashboard.
    $_cs = [
        'prefix'  => 'cs',
        'mode'    => 'cards',
        'lang'    => $uiLang,
        'txt'     => $cacTxt,
        'data'    => [
            'factions'   => $_cat['factionsData'],
            'types'      => $_cat['typesDataDisplay'],
            'rarities'   => $_cat['raritiesData'],
            'sets'       => $_cat['setsData'],
            'subtypes'   => $_cat['subtypesData'],
            'keywords'   => $_cat['keywordsData'],
            'variations' => $_cat['variationsData'],
        ],
        'defaults' => [
            'types'      => $_cat['defaultTypes'],
            'rarities'   => $_cat['defaultRarities'],
            'sets'       => $_cat['defaultSets'],
            'variations' => $_cat['defaultVariations'],
            'collection' => $_cat['defaultCollection'],
            'sort1'      => $_cat['defaultSort1'],
            'sort2'      => $_cat['defaultSort2'],
            'cols'       => $_cat['defaultCols'],
            'perPage'    => CARDS_DISPLAY_PER_PAGE,
        ],
        'selected'           => ['q' => '', 'faction' => [], 'type' => [], 'rarity' => [], 'sets' => [], 'sort' => 'default'],
        'col_options'        => [1, 2, 3, 4, 5],
        'show_cols'          => true,
        'collection_mode'    => $_collMode,
        'collection_enabled' => $collEnabled,
        'ownership_mode'     => false,
        'ownership_enabled'  => false,
        'ownership_url'      => '',
        'playset_mode'       => $_collMode,
        'favorites_mode'     => false,
        'base_url'           => BASE_URL,
    ];
    ?>

    <div class="d-flex align-items-center justify-content-between mb-4">
        <div class="section-title mb-0"><span><?= h($pageTitle) ?></span></div>
        <a href="<?= h(BASE_URL) ?>/pages/cards" class="btn btn-outline-secondary btn-sm">
            <i class="fa-solid fa-arrow-left me-1"></i><?= h($txt['back_cards']) ?>
        </a>
    </div>

    <!-- This page only ever shows the "playset" scope of the widget below
         (forced via ?tab=playset, read by card-search.js on load) — the tab
         switcher that would let a visitor jump to another scope is hidden
         since it has nothing else to show on this page. -->
    <style>#cs-panel .cs-tabs { display: none; }</style>

    <?php include __DIR__ . '/../includes/card-search.php'; ?>

    <?php
    cacRenderCardSearchAssets([
        'debug'                => (defined('API_RESPONSE_DEBUG') && API_RESPONSE_DEBUG),
        'apiBase'              => defined('CARDS_API_URL') ? CARDS_API_URL : 'https://cards.alteredcore.org',
        'uniquesApiBase'       => defined('UNIQUES_API_URL') ? UNIQUES_API_URL : '',
        'lang'                 => $lang,
        'uiLang'               => $uiLang,
        'prefix'               => 'cs',
        'mode'                 => 'cards',
        'cdnUrl'               => CDN_URL,
        'rendererSrc'          => 'https://cdn.jsdelivr.net/gh/PolluxTroy0/Altered-Card-Renderer@main/altered-card-renderer-minified.js',
        'cardDetailUrl'        => BASE_URL . '/pages/card',
        'pushState'            => true,
        'autoSearch'           => false,
        'closeFiltersOnSearch' => true,
        'collectionMode'       => true,
        'collectionData'       => new stdClass(),
        'collectionEntries'    => new stdClass(),
        'collectionCsrf'       => csrfToken(),
        'collectionUrl'        => BASE_URL . '/pages/collection',
        'collApiUrl'           => BASE_URL . '/api/cards/collection-search',
        'ownershipApiUrl'      => '',
        'playsetApiUrl'        => BASE_URL . '/api/cards/playset',
        'playsetCardsApiUrl'   => BASE_URL . '/api/cards/playset-cards',
        'playsetMeta'          => $_cat['playsetMeta'],
        'favoritesEnabled'     => false,
        'favoritesData'        => new stdClass(),
        'favoritesCsrf'        => '',
        'favToggleUrl'         => '',
        'favApiUrl'            => '',
        'defaults' => [
            'factions'   => $_cat['defaultFactions'],
            'types'      => $_cat['defaultTypes'],
            'rarities'   => $_cat['defaultRarities'],
            'sets'       => $_cat['defaultSets'],
            'variations' => $_cat['defaultVariations'],
            'sort1'      => $_cat['defaultSort1'],
            'sort2'      => $_cat['defaultSort2'],
            'cols'       => $_cat['defaultCols'],
            'perPage'    => CARDS_DISPLAY_PER_PAGE,
        ],
        'initial' => [
            'q' => '', 'faction' => [], 'factionExplicit' => false, 'type' => [], 'typeExplicit' => false,
            'rarity' => [], 'rarityExplicit' => false, 'sets' => [], 'setsExplicit' => false,
            'subtypes' => [], 'keywords' => [], 'variations' => [],
            'mainCost' => null, 'recallCost' => null, 'forest' => null, 'mountain' => null, 'ocean' => null,
            'keywordMode' => 'or', 'hasNoEffect' => false, 'isBanned' => false, 'isErrated' => false, 'isSuspended' => false,
            'sort' => 'default',
        ],
        'tsOptions' => [
            'setOptions'        => json_decode($_cat['setOptionsJson'], true),
            'initialSets'       => [],
            'subtypeOptions'    => json_decode($_cat['subtypeOptionsJson'], true),
            'initialSubtypes'   => [],
            'keywordOptions'    => json_decode($_cat['keywordOptionsJson'], true),
            'initialKeywords'   => [],
            'variationOptions'  => json_decode($_cat['variationOptionsJson'], true),
            'initialVariations' => [],
            'defaultCollection' => $_cat['defaultCollection'],
        ],
        'typesMerged'     => $_cat['typesMergedData'],
        'setChildren'     => $_cat['setChildren'],
        'subSets'         => $_cat['subSets'],
        'noUniqueSets'    => $_cat['noUniqueSets'],
        'uniqueType'      => ['CHARACTER'],
        'uniqueRarity'    => ['UNIQUE'],
        'uniqueExtraSets' => $_cat['uniqueExtraSets'],
        'txt' => [
            'prev'         => $cacTxt['prev']         ?? '← Prev',
            'next'         => $cacTxt['next']         ?? 'Next →',
            'showing'      => $cacTxt['showing']      ?? '%d cards',
            'detail_label' => $cacTxt['detail_label'] ?? 'View detail',
        ],
    ]);
    ?>

    <?php endif; ?>
</div>
