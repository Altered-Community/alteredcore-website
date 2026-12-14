<?php
// Digital-ownership search proxy endpoint — /papi/core-altered-cards/ownership-search
// Fetches the user's owned cards from the AlteredOwnership API (OWNERSHIP_API_URL),
// applies filters, handles server-side pagination, and returns a cards-API-compatible
// envelope. Mirrors collection-search.php but targets the digital ownership service,
// whose GET /api/collection uses bracketed array params (?faction[]=…) and returns
// camelCase items (reference/quantity/name).
require_once dirname(__DIR__) . '/includes/functions.php';
require_once dirname(__DIR__) . '/includes/owned-uniques.php';
require_once dirname(__DIR__) . '/includes/out-of-faction.php';

header('Content-Type: application/json');

if (!defined('OWNERSHIP_API_URL') || !OWNERSHIP_API_URL) {
    http_response_code(503);
    echo json_encode(['error' => 'Ownership API not configured']);
    exit;
}

if (!defined('KC_URL') || KC_URL === '' || !kcIsLoggedIn()) {
    header('X-Ac-Auth-State: unauthenticated');
    http_response_code(401);
    echo json_encode(['error' => 'Unauthorized']);
    exit;
}

$userId = (int)($_SESSION['user_id'] ?? 0);

// Map the widget's collection-style params (sent by buildCollApiUrl in card-search.js)
// to the AlteredOwnership query interface.
//   incoming  => ownership param
$arrayMap = [
    'faction'   => 'faction[]',
    'cardType'  => 'type[]',
    'rarity'    => 'rarity[]',
    'cardSet'   => 'set[]',
    'subTypes'  => 'subtype[]',
    'variation' => 'variation[]',
];
// Numeric filters: exact (`mainCost=N`), bracketed bounds (`mainCost[gte]=1&mainCost[lte]=3`),
// or discrete lists (`mainCost[]=1&mainCost[]=3`, narrowed upstream to `[min..max]` and filtered locally).
$numericMap = [
    'mainCost'      => 'mainCost',
    'recallCost'    => 'recallCost',
    'forestPower'   => 'forest',
    'mountainPower' => 'mountain',
    'oceanPower'    => 'ocean',
];

$parts = [];

$loc = is_string($_GET['locale'] ?? null) ? $_GET['locale'] : 'en';
$parts[] = 'locale=' . rawurlencode($loc);

foreach ($arrayMap as $in => $out) {
    if (!isset($_GET[$in])) continue;
    $vals = is_array($_GET[$in]) ? $_GET[$in] : [$_GET[$in]];
    foreach ($vals as $v) {
        if ($v !== '') $parts[] = $out . '=' . rawurlencode($v);
    }
}

$localNumeric = [];
array_push($parts, ...cacNumericQueryParts($_GET, $numericMap, $localNumeric));

// Case-insensitive name substring search (matched in the requested locale upstream).
if (isset($_GET['name']) && is_string($_GET['name']) && $_GET['name'] !== '') {
    $parts[] = 'name=' . rawurlencode($_GET['name']);
}

$base = rtrim(OWNERSHIP_API_URL, '/');
$path = '/api/collection' . ($parts ? '?' . implode('&', $parts) : '');
[$code, $raw] = collApiRequestRaw($base, 'GET', $path, $userId);

if ($code === 401) {
    header('X-Ac-Auth-State: unauthenticated');
    http_response_code(401);
    echo json_encode(['error' => 'Unauthorized']);
    exit;
}

$data = ($code > 0 && $code < 400 && $raw !== null && $raw !== '') ? json_decode($raw, true) : false;
if (!is_array($data)) {
    http_response_code(502);
    echo json_encode(['error' => 'Ownership API error']);
    exit;
}

// Normalize ownership items (reference/quantity/name) to the shape the card-search.js
// collection field map expects (cardReference/quantity/name).
$items = [];
if (is_array($data)) {
    foreach ($data as $it) {
        if (!is_array($it)) continue;
        $it['cardReference'] = $it['reference'] ?? ($it['cardReference'] ?? '');
        $items[] = $it;
    }
}
$items = cacFilterItemsByNumeric($items, $localNumeric);

// The owned Uniques: the ownership API leaves them out as soon as it filters (see includes/owned-uniques.php).
if (cacOwnershipFiltered($_GET) && cacOwnedUniquesWanted($_GET)) {
    [$allCode, $allRaw] = collApiRequestRaw($base, 'GET', '/api/collection?locale=' . rawurlencode($loc), $userId);
    $all = ($allCode > 0 && $allCode < 400 && $allRaw) ? json_decode($allRaw, true) : null;
    if (is_array($all)) {
        $owned = cacOwnedUniqueCandidates($all, array_column($items, 'cardReference'), cacOwnedValues($_GET, 'cardSet'));
        $uniques = cacFetchOwnedUniques($owned, $_GET, $loc);
        if ($uniques) array_push($items, ...$uniques);
    }
}

$items = cacFilterItemsByOutOfFaction($items, cacOutOfFactionFilter($_GET));

$total    = count($items);
$perPage  = max(1, (int)($_GET['itemsPerPage'] ?? 30));
$page     = max(1, (int)($_GET['page']         ?? 1));
$lastPage = $total > 0 ? (int)ceil($total / $perPage) : 1;
$page     = min($page, $lastPage);
$offset   = ($page - 1) * $perPage;

echo json_encode([
    'member'     => array_slice($items, $offset, $perPage),
    'totalItems' => $total,
    'lastPage'   => $lastPage,
]);
