<?php
require_once __DIR__ . '/../includes/card-search-config.php';
$lang   = getLang();
$uiLang = getUiLang();

$_extraTxt = [
    'en' => [
        'page_title'             => 'Cards',
        'search_ph'              => 'Search cards…',
        'official'               => 'Official',
        'community'              => 'Community',
        'detail_label'           => 'View detail',
        'btn_collection'         => 'My collection',
        'lbl_effects'            => 'Effects',
        'add_effect'             => 'Add effect',
        'own_alt_art_save_error' => 'Could not save your choice.',
    ],
    'fr' => [
        'page_title'             => 'Cartes',
        'search_ph'              => 'Rechercher par nom…',
        'official'               => 'Officiel',
        'community'              => 'Communauté',
        'detail_label'           => 'Accéder au détail',
        'btn_collection'         => 'Ma collection',
        'lbl_effects'            => 'Effets',
        'add_effect'             => 'Ajouter un effet',
        'own_alt_art_save_error' => 'Impossible d\'enregistrer votre choix.',
    ],
][$uiLang] ?? [];

$_cat = cacBuildCardSearchCatalog($uiLang, $_extraTxt);
$txt  = $_cat['txt'];
$_url = cacParseCardSearchUrl($_GET, $_cat);

// collection
$_csUserId    = kcCurrentUserId();
$_csLoggedIn  = $_csUserId > 0;
$_collEnabled = defined('COLLECTION_MODE') && COLLECTION_MODE;
$_collMode    = $_collEnabled && $_csUserId > 0;

// digital ownership (AlteredOwnership service)
$_ownEnabled      = defined('OWNERSHIP_API_URL') && OWNERSHIP_API_URL;
$_ownMode         = $_ownEnabled && $_csUserId > 0;
$_ownWebBase      = (defined('OWNERSHIP_WEB_URL') && OWNERSHIP_WEB_URL) ? OWNERSHIP_WEB_URL
                  : ((defined('OWNERSHIP_API_URL') && OWNERSHIP_API_URL) ? OWNERSHIP_API_URL : '');
$_ownWebUrl       = $_ownWebBase ? rtrim($_ownWebBase, '/') . '/' : '';
$_ownAltArtActive = ownershipIsActive() && $_csUserId > 0;
$_userCollection  = [];
$_collEntries     = [];
if ($_collMode) {
    $_coll           = collGetUserCollection(COLLECTION_API_URL, $_csUserId);
    $_userCollection = $_coll['collection'];
    $_collEntries    = $_coll['entries'];
}

// favorites (stockage DB locale — voir includes/favorites.php)
require_once __DIR__ . '/../includes/favorites.php';
$_favMode       = $_csUserId > 0;
$_userFavorites = $_favMode ? array_fill_keys(cacFavGetRefs($_csUserId), true) : [];

// widget config for card-search.php
$_cs = [
    'prefix'  => 'cs',
    'mode'    => 'cards',
    'lang'    => $uiLang,
    'txt'     => $txt,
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

$pageTitle = $txt['page_title'];
?>

<div class="container py-4">
    <?php include __DIR__ . '/../includes/card-search.php'; ?>
</div>

<?php
cacRenderCardSearchAssets([
    'debug'             => (defined('API_RESPONSE_DEBUG') && API_RESPONSE_DEBUG),
    'apiBase'           => defined('CARDS_API_URL') ? CARDS_API_URL : 'https://cards.alteredcore.org',
    'uniquesApiBase'    => defined('UNIQUES_API_URL') ? UNIQUES_API_URL : '',
    'keywordCodes'      => function_exists('loadKeywordCodes') ? loadKeywordCodes() : new stdClass(),
    'lang'              => $lang,
    'uiLang'            => $uiLang,
    'prefix'            => 'cs',
    'mode'              => 'cards',
    'cdnUrl'            => CDN_URL,
    'rendererSrc'       => 'https://cdn.jsdelivr.net/gh/PolluxTroy0/Altered-Card-Renderer@main/altered-card-renderer-minified.js',
    'cardDetailUrl'     => BASE_URL . '/pages/card',
    'pushState'         => true,
    'autoSearch'        => true,
    'closeFiltersOnSearch' => true,
    'collectionMode'    => $_collMode,
    'collectionData'    => $_userCollection,
    'collectionEntries' => $_collMode ? (object)$_collEntries : (object)[],
    'collectionCsrf'    => $_collMode ? csrfToken() : '',
    'collectionUrl'     => BASE_URL . '/pages/collection',
    'collApiUrl'        => $_collMode ? BASE_URL . '/api/cards/collection-search' : '',
    'ownershipApiUrl'   => $_ownMode ? BASE_URL . '/api/cards/ownership-search' : '',
    'playsetApiUrl'     => $_collMode ? BASE_URL . '/api/cards/playset' : '',
    'playsetCardsApiUrl'=> $_collMode ? BASE_URL . '/api/cards/playset-cards' : '',
    'playsetMeta'       => $_cat['playsetMeta'],
    'favoritesEnabled'  => $_favMode,
    'favoritesData'     => $_favMode ? (object)$_userFavorites : (object)[],
    'favoritesCsrf'     => $_favMode ? csrfToken() : '',
    'favToggleUrl'      => $_favMode ? BASE_URL . '/api/cards/favorites-toggle' : '',
    'favApiUrl'         => $_favMode ? BASE_URL . '/api/cards/favorites-search' : '',
    'ownAltArt'         => $_ownAltArtActive ? [
        'enabled'          => true,
        'altArtsUrl'       => BASE_URL . '/api/cards/deck-alt-arts',
        'cdnUrl'           => CDN_URL,
        'lang'             => $lang,
        'markerImg'        => BASE_URL . '/features/ownership/assets/selected_alt.png',
        'setPreferenceUrl' => BASE_URL . '/api/ownership/alt-art-set-preference',
        'csrfToken'        => csrfToken(),
        'txt'              => ['saveError' => $txt['own_alt_art_save_error']],
    ] : ['enabled' => false],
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
        'prev'            => $txt['prev']          ?? '← Prev',
        'next'            => $txt['next']          ?? 'Next →',
        'showing'         => $txt['showing']       ?? '%d cards',
        'detail_label'    => $txt['detail_label']  ?? 'View detail',
        'favorite'        => $uiLang === 'fr' ? 'Favori' : 'Favorite',
        'any_trigger'     => $uiLang === 'fr' ? 'Tous les déclencheurs' : 'Any trigger',
        'any_condition'   => $uiLang === 'fr' ? 'Toutes les conditions' : 'Any condition',
        'any_effect'      => $uiLang === 'fr' ? 'Tous les effets'       : 'Any effect',
        'lbl_subtype'     => $txt['lbl_subtype']     ?? ($uiLang === 'fr' ? 'Sous-type' : 'Subtype'),
        'lbl_card_status' => $txt['lbl_card_status'] ?? ($uiLang === 'fr' ? 'Statut'    : 'Status'),
        'lbl_keyword'     => $txt['lbl_keyword']     ?? ($uiLang === 'fr' ? 'Mot-clé'   : 'Keyword'),
        'lbl_variation'   => $txt['lbl_variation']   ?? ($uiLang === 'fr' ? 'Variation'  : 'Variation'),
    ],
], ['ownAltArtActive' => $_ownAltArtActive, 'onColsChange' => true]);
?>

