<?php
/**
 * GET /api/events/state — returns upcoming/searched physical events, BGA online tournaments,
 * Frontier seasons, and event brand metadata for the Angular Events page.
 */

if (!function_exists('reLoadBgaTournamentsJson')) {
    require_once __DIR__ . '/../inc/functions.php';
}

$lang        = getUiLang();
$cityRaw     = is_string($_GET['city'] ?? null) ? trim($_GET['city']) : '';
$city        = function_exists('mb_substr') ? mb_substr($cityRaw, 0, 120, 'UTF-8') : substr($cityRaw, 0, 120);
$radiusRaw   = $_GET['radius'] ?? null;
$radius      = min(500, max(1, is_numeric($radiusRaw) ? (int)$radiusRaw : 50));
$dateFromRaw = is_string($_GET['dateFrom'] ?? null)
    ? trim($_GET['dateFrom'])
    : (is_string($_GET['date_from'] ?? null) ? trim($_GET['date_from']) : '');
$dateToRaw   = is_string($_GET['dateTo'] ?? null)
    ? trim($_GET['dateTo'])
    : (is_string($_GET['date_to'] ?? null) ? trim($_GET['date_to']) : '');

$parseIsoDate = static function (string $v): string {
    if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) !== 1) {
        return '';
    }
    $dt = DateTimeImmutable::createFromFormat('!Y-m-d', $v);
    return ($dt !== false && $dt->format('Y-m-d') === $v) ? $v : '';
};
$dateFrom = $parseIsoDate($dateFromRaw);
$dateTo   = $parseIsoDate($dateToRaw);

$latRaw    = $_GET['lat'] ?? null;
$lonRaw    = $_GET['lon'] ?? null;
$hasCoords = is_numeric($latRaw) && is_numeric($lonRaw)
    && (float)$latRaw >= -90.0 && (float)$latRaw <= 90.0
    && (float)$lonRaw >= -180.0 && (float)$lonRaw <= 180.0;

$isSearch     = $city !== '' || $hasCoords || $dateFrom !== '' || $dateTo !== '';
$error        = false;
$cityNotFound = false;
$tournaments  = [];
$totalResults = 0;

if ($isSearch) {
    $apiParams = [
        'limit'  => 50,
        'offset' => 0,
    ];
    if ($hasCoords) {
        $apiParams['latitude']  = (float)$latRaw;
        $apiParams['longitude'] = (float)$lonRaw;
        $apiParams['radius']    = $radius;
        if ($city !== '') {
            $apiParams['location'] = $city;
        }
    } elseif ($city !== '') {
        $coords = reGeocodeCity($city);
        if ($coords) {
            $apiParams['location']  = $city;
            $apiParams['latitude']  = $coords['lat'];
            $apiParams['longitude'] = $coords['lon'];
            $apiParams['radius']    = $radius;
        } else {
            $cityNotFound = true;
        }
    }
    if ($dateFrom !== '') {
        $apiParams['dateFrom'] = $dateFrom;
    }
    if ($dateTo !== '') {
        $apiParams['dateTo'] = $dateTo;
    }
    if (!$cityNotFound) {
        $result = reSearchTournaments($apiParams);
        if (!empty($result['error'])) {
            $error = true;
        } else {
            $tournaments  = $result['tournaments'] ?? [];
            $totalResults = (int)($result['total'] ?? count($tournaments));
        }
    }
} else {
    $result = reGetUpcomingTournaments();
    if ($result === null) {
        $error = true;
    } else {
        $tournaments  = $result['tournaments'] ?? [];
        $totalResults = count($tournaments);
    }
}

if (function_exists('rePhysBeginTzCacheBatch')) {
    rePhysBeginTzCacheBatch();
}
try {
    $physical = array_values(array_map(static function (array $e) use ($lang): array {
        $dateRaw  = (string)($e['date'] ?? $e['startDate'] ?? '');
        $location = (string)($e['location'] ?? $e['venue'] ?? '');
        $players  = isset($e['playerCount'])
            ? ($e['playerCount'] . (!empty($e['maxPlayers']) ? ' / ' . $e['maxPlayers'] : ''))
            : '';
        return [
            'id'                => (string)($e['id'] ?? ''),
            'name'              => (string)($e['name'] ?? ''),
            'date'              => $dateRaw,
            'formattedDate'     => $dateRaw !== '' ? reFormatDate($dateRaw, $lang) : '',
            'start_instant_iso' => $dateRaw !== '' ? rePhysStartInstantIso($dateRaw, $location) : null,
            'start_has_time'    => (bool)preg_match('/T\d{2}:\d{2}/', $dateRaw),
            'location'          => $location,
            'format'            => reFormatTournamentFormat((string)($e['format'] ?? ''), $lang),
            'players'           => $players,
            'distance'          => isset($e['distance']) && is_numeric($e['distance']) ? round((float)$e['distance'], 1) : null,
            'description'       => (string)($e['description'] ?? ''),
            'url'               => RE_TOURNAMENT_BASE_URL . rawurlencode((string)($e['id'] ?? '')),
            'source'            => 'physical',
        ];
    }, $tournaments));
} finally {
    if (function_exists('rePhysFlushTzCacheBatch')) {
        rePhysFlushTzCacheBatch();
    }
}

$bgaData        = reLoadBgaTournamentsJson();
$bgaTournaments = reFilterBgaUpcomingTournaments($bgaData['tournaments'] ?? []);
$bgaFilterOpts  = count($bgaTournaments) > 0
    ? reCollectBgaFilterOptions($bgaTournaments)
    : ['formats' => [], 'decks' => [], 'paces' => []];
$frontierSeasons = reLoadFrontierSeasons();

$bga = array_values(array_map(static function (array $b) use ($frontierSeasons): array {
    $date = (string)($b['start_date'] ?? '');
    if ($date === '' && !empty($b['start_datetime'])) {
        $date = substr((string)$b['start_datetime'], 0, 10);
    }
    $deckLabel = reBgaDeckFormatLabel($b['deck_format'] ?? null);
    $season    = reIsBgaFrontierFormat($b['deck_format'] ?? null)
        ? reFrontierSeasonForDate($date, $frontierSeasons)
        : null;

    return [
        'id'                => $b['id'] ?? '',
        'name'              => (string)($b['name'] ?? ''),
        'series'            => (string)($b['championship_name'] ?? ''),
        'date'              => $date,
        'start_instant_iso' => $b['start_instant_iso'] ?? null,
        'start_has_time'    => !empty($b['start_has_time']),
        'format'            => trim((string)($b['format'] ?? '')),
        'deck_format'       => $deckLabel,
        'game_mode'         => (string)($b['game_mode'] ?? ''),
        'game_pace'         => trim((string)($b['game_pace'] ?? '')),
        'max_players'       => !empty($b['max_players']) ? (int)$b['max_players'] : null,
        'allow_undo'        => array_key_exists('allow_undo', $b) && $b['allow_undo'] !== null ? (bool)$b['allow_undo'] : null,
        'game_duration'     => isset($b['game_duration']) && $b['game_duration'] !== '' ? (string)$b['game_duration'] : null,
        'progress'          => isset($b['progress']) && is_numeric($b['progress']) ? (float)$b['progress'] : null,
        'status'            => (string)($b['status'] ?? ''),
        'url'               => (string)($b['url'] ?? ''),
        'frontierColor'     => $season['color'] ?? null,
        'source'            => 'bga',
    ];
}, $bgaTournaments));

apiReply(200, [
    'error'           => $error,
    'cityNotFound'    => $cityNotFound,
    'isSearch'        => $isSearch,
    'totalResults'    => $totalResults,
    'physical'        => $physical,
    'bga'             => $bga,
    'bgaExportedAt'   => $bgaData['exported_at'] ?? null,
    'bgaFilterOpts'   => $bgaFilterOpts,
    'bgaListUrl'      => 'https://boardgamearena.com/tournamentlist?gamecateg=3&game=1909',
    'frontierSeasons' => $frontierSeasons,
    'frontierLogoUrl' => reFrontierLogoUrl(),
    'eventBrands'     => reEventBrandsForJs(),
]);
