<?php
// "Collection" tab of the Digital Ownership hub — embeds the cards feature's own card
// search widget (the same one /pages/cards uses), forced into its already-built
// "ownership" scope via ?tab=ownership (read client-side by card-search.js), with the
// tab switcher hidden below so this page only ever shows that one scope. This is
// deliberately a close copy of features/cards/pages/cards.php's own setup + init
// script rather than a link out to that page, so our sub-nav stays visible and no
// full navigation happens — see card-search.js/card-search.php in features/cards for what
// this config feeds.
require_once __DIR__ . '/../includes/functions.php';

$txt = [
    'en' => ['unavailable' => 'The digital ownership service is not configured on this site.', 'anon_login' => 'Log in / Sign up',
              'login_prompt' => 'Log in to browse your digital ownership.'],
    'fr' => ['unavailable' => 'Le service de propriété numérique n\'est pas configuré sur ce site.', 'anon_login' => 'Se connecter / S\'inscrire',
              'login_prompt' => 'Connectez-vous pour parcourir votre propriété numérique.'],
][getUiLang()];

$pageTitle = getUiLang() === 'fr' ? 'Propriété numérique' : 'Digital Ownership';

$ownEnabled  = defined('OWNERSHIP_API_URL') && OWNERSHIP_API_URL;
$ownLoggedIn = kcIsLoggedIn();

$ownActiveTab = 'collection';
?>
<div class="ac-page">

    <?php if (!$ownEnabled): ?>
    <div class="ac-notice ac-notice--warning" role="status"><?= ac_icon('triangle-alert') ?><div><?= h($txt['unavailable']) ?></div></div>
    <?php else: ?>

    <?php require __DIR__ . '/../includes/subnav.php'; ?>

    <?php if (!$ownLoggedIn): ?>
    <div class="ac-card">
        <p class="ac-card__meta"><?= h($txt['login_prompt']) ?></p>
        <div class="ac-card__footer">
            <a href="<?= h(BASE_URL) ?>/pages/login" class="ac-button ac-button--sm">
                <?= ac_icon('log-in') ?><?= h($txt['anon_login']) ?>
            </a>
        </div>
    </div>
    <?php else:

    require_once dirname(__DIR__, 2) . '/cards/includes/card-search-config.php';

    $lang   = getLang();
    $uiLang = getUiLang();

    $_extraTxt = [
        'en' => ['page_title' => 'Cards', 'search_ph' => 'Search cards…', 'lbl_effects' => 'Effects', 'add_effect' => 'Add effect'],
        'fr' => ['page_title' => 'Cartes', 'search_ph' => 'Rechercher par nom…', 'lbl_effects' => 'Effets', 'add_effect' => 'Ajouter un effet'],
    ][$uiLang] ?? [];

    $_cat   = cacBuildCardSearchCatalog($uiLang, $_extraTxt);
    $cacTxt = $_cat['txt'];
    $_url   = cacParseCardSearchUrl($_GET, $_cat);

    $_csUserId    = $ownLoggedIn ? kcCurrentUserId() : 0;
    $_collEnabled = defined('COLLECTION_MODE') && COLLECTION_MODE;
    $_collMode    = $_collEnabled && $_csUserId > 0;

    $_ownEnabled = defined('OWNERSHIP_API_URL') && OWNERSHIP_API_URL;
    $_ownMode    = $_ownEnabled && $_csUserId > 0;
    $_ownWebBase = (defined('OWNERSHIP_WEB_URL') && OWNERSHIP_WEB_URL) ? OWNERSHIP_WEB_URL
                 : ((defined('OWNERSHIP_API_URL') && OWNERSHIP_API_URL) ? OWNERSHIP_API_URL : '');
    $_ownWebUrl  = $_ownWebBase ? rtrim($_ownWebBase, '/') . '/' : '';

    $_userCollection = [];
    $_collEntries    = [];
    if ($_collMode) {
        $_coll           = collGetUserCollection(COLLECTION_API_URL, $_csUserId);
        $_userCollection = $_coll['collection'];
        $_collEntries    = $_coll['entries'];
    }

    require_once $cacDir . '/includes/favorites.php';
    $_favMode       = $_csUserId > 0;
    $_userFavorites = $_favMode ? array_fill_keys(cacFavGetRefs($_csUserId), true) : [];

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
            'cols'       => $_url['cols'],
            'perPage'    => CARDS_DISPLAY_PER_PAGE,
        ],
        'selected'           => $_url['selected'],
        'col_options'        => [1, 2, 3, 4, 5],
        'show_cols'          => true,
        'collection_mode'    => $_collMode,
        'collection_enabled' => $_collEnabled,
        'ownership_mode'     => $_ownMode,
        'ownership_enabled'  => $_ownEnabled,
        'ownership_url'      => $_ownWebUrl,
        'playset_mode'       => $_collMode,
        'favorites_mode'     => $_favMode,
        'base_url'           => BASE_URL,
    ];
    ?>

    <!-- cards' own stylesheet isn't loaded automatically here -->
    <link rel="stylesheet" href="<?= h(BASE_URL) ?>/features/cards/assets/style.css">

    <!-- This page only ever shows the "Digital Ownership" scope of the widget below
         (forced via ?tab=ownership, read by card-search.js on load) — the tab switcher
         that would let a visitor jump to "All cards"/"Physical collection"/etc. is hidden
         since our own sub-nav above already covers navigation for this section. -->
    <style>#cs-panel .cs-tabs { display: none; }</style>

    <?php include $cacDir . '/includes/card-search.php'; ?>

    <?php
    cacRenderCardSearchAssets([
        'debug'              => (defined('API_RESPONSE_DEBUG') && API_RESPONSE_DEBUG),
        'apiBase'            => defined('CARDS_API_URL') ? CARDS_API_URL : 'https://cards.alteredcore.org',
        'uniquesApiBase'     => defined('UNIQUES_API_URL') ? UNIQUES_API_URL : '',
        'lang'               => $lang,
        'uiLang'             => $uiLang,
        'prefix'             => 'cs',
        'mode'               => 'cards',
        'cdnUrl'             => CDN_URL,
        'rendererSrc'        => 'https://cdn.jsdelivr.net/gh/PolluxTroy0/Altered-Card-Renderer@main/altered-card-renderer-minified.js',
        'cardDetailUrl'      => BASE_URL . '/pages/card',
        'pushState'          => true,
        'autoSearch'         => true,
        'closeFiltersOnSearch' => true,
        'collectionMode'     => $_collMode,
        'collectionData'     => $_userCollection,
        'collectionEntries'  => $_collMode ? (object)$_collEntries : (object)[],
        'collectionCsrf'     => $_collMode ? csrfToken() : '',
        'collectionUrl'      => BASE_URL . '/pages/collection',
        'collApiUrl'         => $_collMode ? BASE_URL . '/api/cards/collection-search' : '',
        'ownershipApiUrl'    => $_ownMode ? BASE_URL . '/api/cards/ownership-search' : '',
        'playsetApiUrl'      => $_collMode ? BASE_URL . '/api/cards/playset' : '',
        'playsetCardsApiUrl' => $_collMode ? BASE_URL . '/api/cards/playset-cards' : '',
        'playsetMeta'        => new stdClass(),
        'favoritesEnabled'   => $_favMode,
        'favoritesData'      => $_favMode ? (object)$_userFavorites : (object)[],
        'favoritesCsrf'      => $_favMode ? csrfToken() : '',
        'favToggleUrl'       => $_favMode ? BASE_URL . '/api/cards/favorites-toggle' : '',
        'favApiUrl'          => $_favMode ? BASE_URL . '/api/cards/favorites-search' : '',
        'defaults' => [
            'factions'   => $_cat['defaultFactions'],
            'types'      => $_cat['defaultTypes'],
            'rarities'   => $_cat['defaultRarities'],
            'sets'       => $_cat['defaultSets'],
            'variations' => $_cat['defaultVariations'],
            'sort1'      => $_cat['defaultSort1'],
            'sort2'      => $_cat['defaultSort2'],
            'cols'       => $_url['cols'],
            'perPage'    => CARDS_DISPLAY_PER_PAGE,
        ],
        'initial'   => $_url['initial'],
        'tsOptions' => [
            'setOptions'        => json_decode($_cat['setOptionsJson'], true),
            'initialSets'       => $_url['sets'],
            'subtypeOptions'    => json_decode($_cat['subtypeOptionsJson'], true),
            'initialSubtypes'   => $_url['subtypes'],
            'keywordOptions'    => json_decode($_cat['keywordOptionsJson'], true),
            'initialKeywords'   => $_url['keywords'],
            'variationOptions'  => json_decode($_cat['variationOptionsJson'], true),
            'initialVariations' => $_url['variations'],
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
            'prev'            => $cacTxt['prev']          ?? '← Prev',
            'next'            => $cacTxt['next']          ?? 'Next →',
            'showing'         => $cacTxt['showing']       ?? '%d cards',
            'detail_label'    => $cacTxt['detail_label']  ?? 'View detail',
            'favorite'        => $uiLang === 'fr' ? 'Favori' : 'Favorite',
            'any_trigger'     => $uiLang === 'fr' ? 'Tous les déclencheurs' : 'Any trigger',
            'any_condition'   => $uiLang === 'fr' ? 'Toutes les conditions' : 'Any condition',
            'any_effect'      => $uiLang === 'fr' ? 'Tous les effets'       : 'Any effect',
            'lbl_subtype'     => $cacTxt['lbl_subtype']     ?? ($uiLang === 'fr' ? 'Sous-type' : 'Subtype'),
            'lbl_card_status' => $cacTxt['lbl_card_status'] ?? ($uiLang === 'fr' ? 'Statut'    : 'Status'),
            'lbl_keyword'     => $cacTxt['lbl_keyword']     ?? ($uiLang === 'fr' ? 'Mot-clé'   : 'Keyword'),
            'lbl_variation'   => $cacTxt['lbl_variation']   ?? ($uiLang === 'fr' ? 'Variation'  : 'Variation'),
        ],
    ], ['onColsChange' => true, 'cardsScripts' => false]);
    ?>

    <?php endif; ?>
    <?php endif; ?>
</div>
