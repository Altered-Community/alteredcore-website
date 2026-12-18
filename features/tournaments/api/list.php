<?php
// GET /api/tournaments/list — live GameApi tournament index.
require_once __DIR__ . '/../inc/functions.php';
require_once __DIR__ . '/../config.php';

$uiLang = getUiLang();
$dateFormat = $uiLang === 'fr' ? 'd/m/Y' : 'Y-m-d';
$playerThresholds = [0, 25, 50, 100];
$pageSize = 20;

$selectedMode = is_string($_GET['mode'] ?? null) ? trim($_GET['mode']) : '';
$selectedMinPlayers = (int)($_GET['minPlayers'] ?? 0);
if (!in_array($selectedMinPlayers, $playerThresholds, true)) {
    $selectedMinPlayers = 0;
}
$currentPage = max(1, (int)($_GET['page'] ?? 1));

$userId = kcCurrentUserId();
if (!$userId) {
    apiReply(200, [
        'loggedIn'    => false,
        'modes'       => [],
        'tournaments' => [],
        'totalCount'  => 0,
        'totalPages'  => 0,
        'page'        => 1,
        'error'       => null,
    ]);
}

$kcMode = trIsKeycloakMode();
$modes = [];
$modesResult = trFetchLiveTournamentModes($userId);
if (!empty($modesResult['authExpired'])) {
    if ($kcMode) {
        apiAuthExpiredReply();
    }
    apiReply(200, [
        'loggedIn'    => true,
        'modes'       => [],
        'tournaments' => [],
        'totalCount'  => 0,
        'totalPages'  => 0,
        'page'        => $currentPage,
        'error'       => (string)($modesResult['error'] ?? 'Keycloak session required.'),
    ]);
}
if ($modesResult['ok']) {
    foreach ((array)($modesResult['data']['modes'] ?? []) as $m) {
        $d = trModeDisplay((string)$m, $uiLang);
        $modes[] = [
            'id'    => (string)$m,
            'label' => (string)($d['label'] ?? $m),
            'color' => (string)($d['color'] ?? ''),
        ];
    }
}

$index = trFetchLiveTournamentIndex($userId, [
    'mode'       => $selectedMode,
    'minPlayers' => $selectedMinPlayers,
    'page'       => $currentPage,
    'pageSize'   => $pageSize,
]);

if (!$index['ok']) {
    if (!empty($index['authExpired']) && $kcMode) {
        apiAuthExpiredReply();
    }
    $errMsg = (string)($index['error'] ?? '');
    if ($errMsg === 'GameApi URL is not configured.') {
        $errMsg = $uiLang === 'fr'
            ? 'Le service de tournois n’est pas configuré.'
            : 'The tournaments service is not configured.';
    } elseif ($errMsg === 'GameApi URL configuration is invalid.') {
        $errMsg = $uiLang === 'fr'
            ? 'La configuration du service de tournois est invalide.'
            : 'The tournaments service configuration is invalid.';
    } elseif ($errMsg === '') {
        $errMsg = $uiLang === 'fr' ? 'Erreur inconnue.' : 'Unknown error.';
    }
    apiReply(200, [
        'loggedIn'    => true,
        'modes'       => $modes,
        'tournaments' => [],
        'totalCount'  => 0,
        'totalPages'  => 0,
        'page'        => $currentPage,
        'error'       => $errMsg,
    ]);
}

$totalCount = (int)($index['data']['totalCount'] ?? 0);
$totalPages = $pageSize > 0 ? (int)ceil($totalCount / $pageSize) : 0;
$tournaments = [];
foreach ((array)($index['data']['tournaments'] ?? []) as $entry) {
    $tid = (string)($entry['tournamentParentId'] ?? '');
    if ($tid === '') {
        continue;
    }
    $lastGameAt = $entry['lastGameAt'] ?? null;
    $modeDisplay = trModeDisplay($entry['mode'] ?? null, $uiLang);
    $tournaments[] = [
        'id'         => $tid,
        'name'       => (string)($entry['tournamentParentName'] ?? ''),
        'players'    => (int)($entry['totalPlayers'] ?? 0),
        'games'      => (int)($entry['totalGames'] ?? 0),
        'mode'       => $modeDisplay,
        'lastGameAt' => trFormatApiDate($lastGameAt, $dateFormat),
    ];
}

apiReply(200, [
    'loggedIn'    => true,
    'modes'       => $modes,
    'tournaments' => $tournaments,
    'totalCount'  => $totalCount,
    'totalPages'  => $totalPages,
    'page'        => $currentPage,
    'error'       => null,
]);
