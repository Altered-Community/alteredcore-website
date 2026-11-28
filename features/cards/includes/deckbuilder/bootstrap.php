<?php
require_once __DIR__ . '/../functions.php';
$lang         = getLang();
$uiLang       = getUiLang();
$uniqueLocale = in_array($lang, ['en', 'fr'], true) ? $lang : 'en';

require_once __DIR__ . '/../../config.php';

if (!$guestModeEnabled && !kcIsLoggedIn()) {
    redirect(BASE_URL . '/pages/login?redirect=' . rawurlencode($_SERVER['REQUEST_URI'] ?? ''));
}
$isGuest = $guestModeEnabled && !kcIsLoggedIn();
$kcUser  = $isGuest ? null : kcUser();

$_dbUserId          = kcCurrentUserId();
$_collectionEnabled = defined('COLLECTION_MODE') && COLLECTION_MODE;
$_collectionMode    = $_collectionEnabled && !$isGuest && $_dbUserId > 0;
$_ownEnabled        = defined('OWNERSHIP_API_URL') && OWNERSHIP_API_URL;
$_ownMode           = $_ownEnabled && !$isGuest && $_dbUserId > 0;
// The Global/PerDeck alt-art mode is gone (decks API: a deck's own altArtOverrides win, the player's global
// preferences apply to the other cards at render time). This old deck builder keeps its PerDeck behaviour: it writes
// the chosen prints in the deck list, which the decks API turns into the deck's altArtOverrides.
$_altArtGlobalMode  = false;
$_ownAltArtActive   = ownershipIsActive() && $_altArtGlobalMode;
$ownAltArtCfg = $_ownAltArtActive ? [
    'enabled'          => true,
    'altArtsUrl'       => BASE_URL . '/api/cards/deck-alt-arts',
    'cdnUrl'           => CDN_URL,
    'lang'             => $lang,
    'markerImg'        => BASE_URL . '/features/ownership/assets/selected_alt.png',
    'setPreferenceUrl' => BASE_URL . '/api/ownership/alt-art-set-preference',
    'csrfToken'        => csrfToken(),
    'txt'              => ['saveError' => $uiLang === 'fr' ? 'Impossible d\'enregistrer votre choix.' : 'Could not save your choice.'],
] : ['enabled' => false];
$_userCollection    = [];
$_collEntries       = [];
if ($_collectionMode) {
    $_collectionApiUrl = COLLECTION_API_URL;
    $_coll           = collGetUserCollection($_collectionApiUrl, $_dbUserId);
    $_userCollection = $_coll['collection'];
    $_collEntries    = $_coll['entries'];
}

require_once __DIR__ . '/../favorites.php';
$_favMode       = !$isGuest && $_dbUserId > 0;
$_userFavorites = $_favMode ? array_fill_keys(cacFavGetRefs($_dbUserId), true) : [];

require __DIR__ . '/i18n.php';

require __DIR__ . '/ajax-save.php';

$editDeckId   = trim($_GET['id'] ?? '');
$existingDeck = null;
$apiError     = null;

if ($editDeckId && !$isGuest && $_dbUserId > 0) {
    $deckRes = (new DeckService())->get($editDeckId, $lang, $_dbUserId);
    if ($deckRes->isOk() && is_array($decoded = $deckRes->json())) {
        $existingDeck = $decoded;
    } else {
        $apiError = $txt['err_load'];
    }
}

$_existingHeroFaction = null;
if ($existingDeck) {
    $_existingHeroCards = $existingDeck['deckCards'] ?? $existingDeck['cards'] ?? [];
    foreach ($_existingHeroCards as $_hc) {
        if (($_hc['cardTypeReference'] ?? '') === 'HERO') {
            $_existingHeroFaction = $_hc['factionCode'] ?? null;
            break;
        }
    }
}

$factionsData = loadAlteredData('factions');
$formatsData  = loadAlteredData('formats');
$setsData     = loadAlteredData('sets');
$subtypesData = loadAlteredData('subtypes');
$raritiesData = loadAlteredData('rarities');
$keywordsData   = loadAlteredData('keywords');
$typesData      = loadAlteredData('types');
$typesMergedData = loadAlteredData('types_merged');
$variationsData = loadAlteredData('variations');
$powersData     = loadAlteredData('powers');

require_once __DIR__ . '/../card-search-config.php';
$_cat              = cacBuildCardSearchCatalog($uiLang, $txt);
$_ss               = $_cat['searchSettings'];
$validFactions     = $_cat['validFactions'];
$validTypes        = $_cat['validTypes'];
$typesDataDisplay  = $_cat['typesDataDisplay'];
$_defaultDeckTypes = array_keys(array_diff_key($typesDataDisplay, array_flip(['HERO', 'TOKEN', 'TOKEN_MANA'])));
$validRarities     = $_cat['validRarities'];
$validSets         = $_cat['validSets'];
$validCostPower    = array_map('strval', range(0, 12));

$defaultFactions     = $_cat['defaultFactions'];
$defaultSets         = $_cat['defaultSets'];
$defaultRarities     = $_cat['defaultRarities'];
$defaultTypes        = $_cat['defaultTypes'];
$validSorts          = array_keys($txt['sorts'] ?? []);
$defaultSort1        = $_cat['defaultSort1'];
$defaultSort2        = $_cat['defaultSort2'];
$_defaultDbCols      = max(2, min(4, (int)($_ss['default_cols_db'] ?? 3)));
$_defaultVariations  = $_cat['defaultVariations'];
$defaultCollection   = $_cat['defaultCollection'];

$_heroSS         = $_ss['default_heroes'] ?? [];
$_heroTypes      = array_values(array_intersect((array)($_heroSS['types']      ?? ['HERO']),                   $validTypes));
$_heroRarities   = array_values(array_intersect((array)($_heroSS['rarities']   ?? array_values(array_diff(array_keys($raritiesData), ['UNIQUE']))), $validRarities));
$_heroSets       = array_values(array_intersect((array)($_heroSS['sets']       ?? []),                         $validSets));
$_heroVariations = array_values(array_intersect((array)($_heroSS['variations'] ?? []),                         array_keys($variationsData)));
$_heroSort1           = in_array($_heroSS['sort_1'] ?? '', $validSorts) ? $_heroSS['sort_1'] : null;
$_heroSort2           = in_array($_heroSS['sort_2'] ?? '', $validSorts) ? $_heroSS['sort_2'] : null;
$_heroReferenceFilter = (string)($_heroSS['referenceFilter'] ?? '');
$_heroSortAlpha       = !empty($_heroSS['sort_alpha']);
$_heroNoDuplicate     = !empty($_heroSS['no_duplicate']);
$_heroDuplicateOrder  = (($_heroSS['duplicate_order'] ?? '') === 'desc') ? 'desc' : 'asc';

$factionNames = array_map(fn($f) => $f[$uiLang] ?? $f['en'], $factionsData);
$rarityGems      = array_map(fn($r) => $r['gem'], $raritiesData);
$_rarityGemColors = [];
foreach ($raritiesData as $_rd) {
    if (!empty($_rd['gem'])) $_rarityGemColors[$_rd['gem']] = $_rd['color'] ?? '';
}
$txt['types'] = array_map(fn($t) => $t[$uiLang] ?? $t['en'], $typesData);
$txt['types']['OTHER'] = $uiLang === 'fr' ? 'Autre' : 'Other';

$setOptionsJson       = $_cat['setOptionsJson'];
$subtypeOptionsJson   = $_cat['subtypeOptionsJson'];
$keywordOptionsJson   = $_cat['keywordOptionsJson'];
$variationOptionsJson = $_cat['variationOptionsJson'];
$pageTitle = $editDeckId ? $txt['edit_deck'] : $txt['new_deck'];

// « Partager » on a guest deck: the login brings the user back here to save the deck to the account and share it
// (share.js). Keycloak honours `return` (same-site only); the local login page has no return URL.
$shareGuestReturn = BASE_URL . '/pages/deckbuilder?share_guest=1';
$shareLoginUrl = (defined('KC_URL') && KC_URL !== '')
    ? BASE_URL . '/auth/keycloak-login?return=' . rawurlencode($shareGuestReturn)
    : BASE_URL . '/pages/login';
?>
