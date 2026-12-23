<?php
// Deep PHP module unifying account-tab card searches (physical collection, digital ownership,
// and SQL favorites): owns Keycloak session auth, unified query parsing, single-pass numeric
// filter planning, local multi-value filtering, pagination, and normalized item envelopes.
require_once __DIR__ . '/functions.php';
require_once __DIR__ . '/collection-query.php';
require_once __DIR__ . '/owned-uniques.php';
require_once __DIR__ . '/out-of-faction.php';
require_once dirname(__DIR__, 3) . '/includes/text-search.php';
require_once dirname(__DIR__, 3) . '/includes/api.php';

/**
 * Authenticates an account-tab search (`collection` | `ownership` | `favorites`).
 * Calls `$isLoggedIn()` BEFORE `$readUserId()` so `kcIsLoggedIn()` starts the PHP
 * session before `$_SESSION['user_id']` is read.
 *
 * @return array{ok: bool, userId: int, error?: array<string, string>}
 */
function cacResolveAccountSearchAuth(
    string $source,
    bool $kcConfigured,
    callable $isLoggedIn,
    callable $readUserId
): array {
    $err = $source === 'favorites'
        ? ['error' => 'Unauthorized', 'code' => 'FS01']
        : ['error' => 'Unauthorized'];

    $kcMissing = ($source !== 'favorites') && !$kcConfigured;
    if ($kcMissing || !$isLoggedIn()) {
        return ['ok' => false, 'userId' => 0, 'error' => $err, 'emitAuthExpired' => !$kcMissing];
    }

    $userId = (int)$readUserId();
    if ($userId <= 0) {
        return ['ok' => false, 'userId' => 0, 'error' => $err, 'emitAuthExpired' => true];
    }

    return ['ok' => true, 'userId' => $userId, 'emitAuthExpired' => false];
}

/**
 * Executes an account-tab search (`collection` | `ownership` | `favorites`) and emits JSON.
 * Exists as the single seam behind the thin `/api/cards/*-search` route files.
 */
function cacHandleAccountSearch(string $source): void
{
    header('Content-Type: application/json');

    if ($source === 'collection' && (!defined('COLLECTION_API_URL') || !COLLECTION_API_URL)) {
        http_response_code(503);
        echo json_encode(['error' => 'Collection API not configured']);
        exit;
    }

    if ($source === 'ownership' && (!defined('OWNERSHIP_API_URL') || !OWNERSHIP_API_URL)) {
        http_response_code(503);
        echo json_encode(['error' => 'Ownership API not configured']);
        exit;
    }

    $auth = cacResolveAccountSearchAuth(
        $source,
        defined('KC_URL') && KC_URL !== '',
        static fn(): bool => kcIsLoggedIn(),
        static fn(): int => kcCurrentUserId()
    );
    if (!$auth['ok']) {
        if (!empty($auth['emitAuthExpired'])) {
            header('X-Ac-Auth-State: unauthenticated');
        }
        http_response_code(401);
        echo json_encode($auth['error']);
        exit;
    }

    $result = cacRunAccountSearch($source, $_GET, $auth['userId']);
    if (isset($result['status']) && $result['status'] !== 200) {
        if ($result['status'] === 401) {
            foreach (apiUpstreamUnauthorizedHeaders(!empty($result['authExpired'])) as $hdr) {
                header($hdr);
            }
        }
        http_response_code($result['status']);
        echo json_encode(['error' => $result['error'] ?? 'Search error']);
        exit;
    }

    echo json_encode([
        'member'     => $result['member'],
        'totalItems' => $result['totalItems'],
        'lastPage'   => $result['lastPage'],
    ]);
}

/**
 * Pure-ish orchestration seam (accepts injectable upstream/favorites adapters for testing).
 *
 * @return array{status?: int, error?: string, member?: array<int, mixed>, totalItems?: int, lastPage?: int}
 */
function cacRunAccountSearch(string $source, array $get, int $userId, ?callable $httpAdapter = null, ?callable $uniquesFetcher = null): array
{
    $perPage = min(200, max(1, (int)($get['itemsPerPage'] ?? 30)));
    $page    = max(1, (int)($get['page'] ?? 1));

    if ($source === 'favorites') {
        return cacAccountFavoritesAdapter($get, $userId, $page, $perPage);
    }

    $useDefaultHttp = $httpAdapter === null;
    $request = $httpAdapter ?? static function (string $base, string $path, int $uid): array {
        $res = collApiRequestResult($base, 'GET', $path, $uid);
        return [$res->status, $res->body, $res->authExpired];
    };

    if ($source === 'collection') {
        return cacAccountCollectionAdapter($get, $userId, $page, $perPage, $request);
    }
    if ($source === 'ownership') {
        return cacAccountOwnershipAdapter($get, $userId, $page, $perPage, $request, $uniquesFetcher, $useDefaultHttp);
    }

    return ['status' => 400, 'error' => 'Unknown account search source'];
}

/** @return array{member: array<int, mixed>, totalItems: int, lastPage: int} */
function cacPaginateAccountItems(array $items, int $page, int $perPage): array
{
    $total    = count($items);
    $lastPage = $total > 0 ? (int)ceil($total / $perPage) : 1;
    $clamped  = min(max(1, $page), $lastPage);
    $offset   = ($clamped - 1) * $perPage;
    return [
        'member'     => array_slice($items, $offset, $perPage),
        'totalItems' => $total,
        'lastPage'   => $lastPage,
    ];
}

/** Normalize both `reference` and `cardReference` so classic JS and Re:Builder read one shape. */
function cacNormalizeAccountItem(array $it): array
{
    $ref = (string)($it['reference'] ?? ($it['cardReference'] ?? ''));
    if ($ref !== '') {
        $it['reference']     = $ref;
        $it['cardReference'] = $ref;
    }
    return $it;
}

/** Filter items locally by multiple subtypes when upstream collection API only supports scalar. */
function cacFilterItemsBySubTypes(array $items, ?array $wantedSubTypes): array
{
    if ($wantedSubTypes === null || $wantedSubTypes === []) return $items;
    $wanted = array_map('strtoupper', $wantedSubTypes);

    return array_values(array_filter($items, static function ($it) use ($wanted): bool {
        if (!is_array($it)) return false;
        $hasCardSubTypes = array_key_exists('cardSubTypes', $it);
        $hasSubTypes     = array_key_exists('subTypes', $it);
        if (!$hasCardSubTypes && !$hasSubTypes) {
            return true; // Upstream item genuinely omits subtype fields: don't silently hide everything.
        }
        $raw = $hasCardSubTypes ? $it['cardSubTypes'] : $it['subTypes'];
        if ($raw === null || $raw === '') return false;

        if (is_string($raw)) {
            foreach (explode(',', $raw) as $part) {
                $code = strtoupper(trim($part));
                if ($code !== '' && in_array($code, $wanted, true)) {
                    return true;
                }
            }
            return false;
        }
        if (!is_array($raw)) return false;

        foreach ($raw as $st) {
            $code = is_array($st) ? (string)($st['reference'] ?? '') : (string)$st;
            $code = strtoupper(trim($code));
            if ($code !== '' && in_array($code, $wanted, true)) {
                return true;
            }
        }
        return false;
    }));
}

/** Filter items locally by mainCost vs recallCost relation (`equal` | `mainHigher` | `recallHigher`). */
function cacFilterItemsByCostRelation(array $items, ?string $costRelation): array
{
    if ($costRelation === null) return $items;

    return array_values(array_filter($items, static function ($it) use ($costRelation): bool {
        if (!is_array($it)) return false;
        $main   = $it['mainCost'] ?? null;
        $recall = $it['recallCost'] ?? null;
        if (!is_numeric($main) || !is_numeric($recall)) return false;
        $m = (int)$main;
        $r = (int)$recall;
        return match ($costRelation) {
            'equal'        => $m === $r,
            'mainHigher'   => $m > $r,
            'recallHigher' => $r > $m,
            default        => true,
        };
    }));
}

/**
 * Filter items locally by name or card reference using case- and accent-insensitive term matching.
 * Supports plain string names as well as localized `{fr, en, ...}` name maps.
 */
function cacFilterItemsByName(array $items, ?string $name): array
{
    if ($name === null) return $items;
    $terms = acParseSearchTerms($name);
    if ($terms === []) return $items;

    return array_values(array_filter($items, static function ($it) use ($terms): bool {
        if (!is_array($it)) return false;
        $haystacks = [];
        $rawName = $it['name'] ?? null;
        if (is_string($rawName) && $rawName !== '') {
            $haystacks[] = $rawName;
        } elseif (is_array($rawName)) {
            foreach ($rawName as $locVal) {
                if (is_string($locVal) && $locVal !== '') {
                    $haystacks[] = $locVal;
                }
            }
        }
        $ref = (string)($it['reference'] ?? ($it['cardReference'] ?? ''));
        if ($ref !== '') {
            $haystacks[] = $ref;
        }
        $cn = $it['collectorNumber'] ?? ($it['collectorNumberFormatedId'] ?? null);
        if (is_string($cn) && $cn !== '') {
            $haystacks[] = $cn;
            // Also index the printed `<SET>-<FACTION>-<REST>` form (e.g. `BTG-AX-004-U-1` for `BTG-004-U-1`).
            if (preg_match('/^([A-Z]{3,6})-(\d.*)$/i', $cn, $m)) {
                $factions = [];
                $refParts = explode('_', $ref);
                if (count($refParts) >= 4 && preg_match('/^[A-Z]{2}$/i', $refParts[3])) {
                    $factions[] = strtoupper($refParts[3]);
                }
                $itemFaction = is_array($it['faction'] ?? null) ? ($it['faction']['code'] ?? '') : ($it['faction'] ?? '');
                if (is_string($itemFaction) && preg_match('/^[A-Z]{2}$/i', $itemFaction)) {
                    $factions[] = strtoupper($itemFaction);
                }
                foreach (array_unique($factions) as $fac) {
                    $haystacks[] = strtoupper($m[1]) . '-' . $fac . '-' . $m[2];
                }
            }
        }
        return $haystacks !== [] && acMatchesSearchTerms(implode(' ', $haystacks), $terms);
    }));
}

function cacAccountCollectionAdapter(array $get, int $userId, int $page, int $perPage, callable $request): array
{
    if (!defined('COLLECTION_API_URL') || COLLECTION_API_URL === '') {
        return ['status' => 503, 'error' => 'Collection API not configured'];
    }
    $plan  = cacPlanCollectionQuery($get);
    $path  = '/api/collection' . ($plan['query'] !== '' ? '?' . $plan['query'] : '');
    $resp = $request(rtrim(COLLECTION_API_URL, '/'), $path, $userId);
    $code = $resp[0] ?? 0;
    $raw  = $resp[1] ?? null;
    $authExpired = !empty($resp[2]);

    if ($code === 401) {
        return ['status' => 401, 'error' => 'Unauthorized', 'authExpired' => $authExpired];
    }
    $data = ($code > 0 && $code < 400 && $raw !== null && $raw !== '') ? json_decode($raw, true) : false;
    if (!is_array($data)) {
        return ['status' => 502, 'error' => 'Collection API error'];
    }

    $items = [];
    foreach ($data as $it) {
        if (is_array($it)) $items[] = cacNormalizeAccountItem($it);
    }
    if ($plan['localTypes'] !== null) {
        $types = $plan['localTypes'];
        $items = array_values(array_filter($items, static fn($it) => in_array($it['cardType'] ?? '', $types, true)));
    }
    if (!empty($plan['localVariations'])) {
        $vars = array_map('strtolower', $plan['localVariations']);
        $items = array_values(array_filter($items, static fn($it) => in_array(strtolower((string)($it['variation'] ?? '')), $vars, true)));
    }
    $items = cacFilterItemsBySubTypes($items, $plan['localSubTypes']);
    $items = cacFilterItemsByNumeric($items, $plan['localNumeric']);
    $items = cacFilterItemsByCostRelation($items, $plan['localCostRelation']);
    $items = cacFilterItemsByName($items, $plan['localName']);
    $items = cacFilterItemsByOutOfFaction($items, cacOutOfFactionFilter($get));

    return cacPaginateAccountItems($items, $page, $perPage);
}

function cacAccountOwnershipAdapter(array $get, int $userId, int $page, int $perPage, callable $request, ?callable $uniquesFetcher = null, bool $useParallel = false): array
{
    if (!defined('OWNERSHIP_API_URL') || OWNERSHIP_API_URL === '') {
        return ['status' => 503, 'error' => 'Ownership API not configured'];
    }
    $arrayMap = [
        'faction'   => 'faction[]',
        'cardType'  => 'type[]',
        'rarity'    => 'rarity[]',
        'cardSet'   => 'set[]',
        'set'       => 'set[]',
        'subTypes'  => 'subtype[]',
        'variation' => 'variation[]',
    ];
    $numericMap = [
        'mainCost'      => 'mainCost',
        'recallCost'    => 'recallCost',
        'forestPower'   => 'forest',
        'mountainPower' => 'mountain',
        'oceanPower'    => 'ocean',
    ];

    $parts = [];
    $loc = is_string($get['locale'] ?? null) ? $get['locale'] : 'en';
    $parts[] = 'locale=' . rawurlencode($loc);

    foreach ($arrayMap as $in => $out) {
        if (!isset($get[$in])) continue;
        $vals = is_array($get[$in]) ? $get[$in] : [$get[$in]];
        foreach ($vals as $v) {
            if (is_string($v) && $v !== '') $parts[] = $out . '=' . rawurlencode($v);
        }
    }

    $numPlan = cacPlanNumericFilter($get, $numericMap);
    array_push($parts, ...$numPlan['queryParts']);

    // Filter `name` locally (case- and accent-insensitive) rather than relying on upstream OrdinalIgnoreCase.
    $rawName = $get['name'] ?? null;
    if (is_array($rawName)) $rawName = $rawName[0] ?? null;
    $localName = (is_string($rawName) && trim($rawName) !== '') ? trim($rawName) : null;

    $base = rtrim(OWNERSHIP_API_URL, '/');
    $path = '/api/collection' . ($parts ? '?' . implode('&', $parts) : '');
    $upstreamFiltered = count($parts) > 1;
    $hasUniquesApi = $uniquesFetcher !== null || (defined('UNIQUES_API_URL') && UNIQUES_API_URL !== '');
    $needUnfiltered = $hasUniquesApi && $upstreamFiltered && cacOwnedUniquesWanted($get);
    $allPath = '/api/collection?locale=' . rawurlencode($loc);

    $allResp = null;
    if ($needUnfiltered && $useParallel && function_exists('acServiceMulti')) {
        $multi = acServiceMulti([
            'filtered' => AcHttpRequest::json('GET', $base . $path, null, $userId),
            'all'      => AcHttpRequest::json('GET', $base . $allPath, null, $userId),
        ], $userId);
        $fRes = $multi['filtered'];
        $aRes = $multi['all'];
        $code = $fRes->status;
        $raw  = $fRes->body;
        $authExpired = $fRes->authExpired;
        $allResp = [$aRes->status, $aRes->body, $aRes->authExpired];
    } else {
        $resp = $request($base, $path, $userId);
        $code = $resp[0] ?? 0;
        $raw  = $resp[1] ?? null;
        $authExpired = !empty($resp[2]);
    }

    if ($code === 401) {
        return ['status' => 401, 'error' => 'Unauthorized', 'authExpired' => $authExpired];
    }
    $data = ($code > 0 && $code < 400 && $raw !== null && $raw !== '') ? json_decode($raw, true) : false;
    if (!is_array($data)) {
        return ['status' => 502, 'error' => 'Ownership API error'];
    }

    $items = [];
    foreach ($data as $it) {
        if (is_array($it)) $items[] = cacNormalizeAccountItem($it);
    }
    $items = cacFilterItemsByNumeric($items, $numPlan['localFilters']);

    // The owned Uniques: AlteredOwnership leaves them out as soon as upstream filters are sent (see includes/owned-uniques.php).
    if ($needUnfiltered) {
        $allResp = $allResp ?? $request($base, $allPath, $userId);
        $allCode = $allResp[0] ?? 0;
        $allRaw  = $allResp[1] ?? null;
        $all = ($allCode > 0 && $allCode < 400 && $allRaw !== null && $allRaw !== '') ? json_decode($allRaw, true) : null;
        if (is_array($all)) {
            $sets = array_values(array_unique(array_merge(cacOwnedValues($get, 'cardSet'), cacOwnedValues($get, 'set'))));
            $owned = cacOwnedUniqueCandidates($all, array_column($items, 'cardReference'), $sets);
            if ($owned) {
                $uniques = $uniquesFetcher !== null
                    ? $uniquesFetcher($owned, $get, $loc)
                    : cacFetchOwnedUniques($owned, $get, $loc);
                if (is_array($uniques) && $uniques) {
                    foreach ($uniques as $u) {
                        if (is_array($u)) $items[] = cacNormalizeAccountItem($u);
                    }
                }
            }
        }
    }

    $items = cacFilterItemsByCostRelation($items, cacParseCostRelation($get));
    $items = cacFilterItemsByName($items, $localName);
    $items = cacFilterItemsByOutOfFaction($items, cacOutOfFactionFilter($get));

    return cacPaginateAccountItems($items, $page, $perPage);
}

function cacAccountFavoritesAdapter(array $get, int $userId, int $page, int $perPage): array
{
    require_once __DIR__ . '/favorites.php';

    $rawLoc   = is_string($get['locale'] ?? null) ? $get['locale'] : '';
    $locale   = preg_match('/^[a-z]{2}$/', $rawLoc) ? $rawLoc : 'en';
    $factions = cacCollectionValues($get, 'faction');
    $rarities = cacCollectionValues($get, 'rarity');
    $sets     = cacCollectionValues($get, 'set') ?: cacCollectionValues($get, 'cardSet');
    $hasFilter = !empty($factions) || !empty($rarities) || !empty($sets);

    try {
        $total    = cacFavCount($userId, $factions, $rarities, $sets);
        $lastPage = $total > 0 ? (int)ceil($total / $perPage) : 1;
        $clamped  = min(max(1, $page), $lastPage);
        $rows     = cacFavGetPageWithBackfill($userId, $clamped, $perPage, $factions, $rarities, $sets);
    } catch (Throwable $e) {
        return ['status' => 500, 'error' => 'Database error'];
    }
    $refs     = [];
    $needsBackfill = [];
    foreach ($rows as $row) {
        $refs[] = $row['ref'];
        if ($row['needsBackfill']) {
            $needsBackfill[$row['ref']] = true;
        }
    }

    $member = [];
    if (!empty($refs)) {
        $cards = cacCardsApiBatch($refs, $locale);
        $byRef = [];
        foreach ($cards as $card) {
            if (!empty($card['reference'])) $byRef[strtoupper((string)$card['reference'])] = $card;
        }
        foreach ($refs as $ref) {
            $refKey = strtoupper($ref);
            if (isset($byRef[$refKey])) {
                $card = $byRef[$refKey];
                $member[] = $card;
                if (!$hasFilter && !empty($needsBackfill[$ref])) {
                    $factionCode = is_array($card['faction'] ?? null) && is_string($card['faction']['code'] ?? null) ? $card['faction']['code'] : '';
                    $rarityCode  = is_array($card['rarity'] ?? null) && is_string($card['rarity']['reference'] ?? null) ? $card['rarity']['reference'] : '';
                    $setCode     = is_array($card['set'] ?? null) && is_string($card['set']['reference'] ?? null) ? $card['set']['reference'] : '';
                    cacFavBackfillMeta($userId, $ref, $factionCode, $rarityCode, $setCode);
                }
            } else {
                $member[] = ['reference' => $ref];
            }
        }
    }

    return [
        'member'     => $member,
        'totalItems' => $total,
        'lastPage'   => $lastPage,
    ];
}
