<?php
// Tests for includes/api.php (apiEvaluateGuard runtime contract).
require_once dirname(__DIR__) . '/includes/api.php';

$passAll = [
    'method'            => 'POST',
    'csrfToken'         => 'good-csrf',
    'csrfValid'         => static fn(?string $t): bool => $t === 'good-csrf',
    'isLoggedIn'        => static fn(): bool => true,
    'isAdmin'           => static fn(): bool => true,
    'serviceConfigured' => static fn(string $s): bool => $s === 'decks',
];

$postRoute = ['methods' => ['POST'], 'auth' => 'user', 'service' => 'decks', 'csrf' => true];

// 1. Valid request proceeds
assertSame(null, apiEvaluateGuard($postRoute, $passAll), 'apiEvaluateGuard allows valid request');

// 2. Method mismatch -> 405 + Allow header
$res = apiEvaluateGuard($postRoute, array_merge($passAll, ['method' => 'GET']));
assertSame([405, 'method_not_allowed', ['Allow: POST']], $res, 'apiEvaluateGuard rejects wrong method with 405 and Allow');

// 3. Unconfigured upstream service -> 503
$res = apiEvaluateGuard($postRoute, array_merge($passAll, ['serviceConfigured' => static fn(string $s): bool => false]));
assertSame([503, 'Decks API not configured', []], $res, 'apiEvaluateGuard rejects unconfigured service with 503');

// 4. Invalid CSRF on POST -> 403
$res = apiEvaluateGuard($postRoute, array_merge($passAll, ['csrfToken' => 'bad']));
assertSame([403, 'csrf', []], $res, 'apiEvaluateGuard rejects bad CSRF with 403');

// 5. Safe method skips CSRF; csrf=false skips CSRF on POST
$getRoute = ['methods' => ['GET'], 'auth' => 'user', 'service' => 'decks', 'csrf' => true];
assertSame(null, apiEvaluateGuard($getRoute, array_merge($passAll, ['method' => 'GET', 'csrfToken' => null])), 'GET skips CSRF check');
$noCsrfRoute = ['methods' => ['POST'], 'auth' => null, 'csrf' => false];
assertSame(null, apiEvaluateGuard($noCsrfRoute, array_merge($passAll, ['csrfToken' => null, 'isLoggedIn' => static fn(): bool => false])), 'csrf=false skips CSRF check');

// 6. Unauthenticated on auth=user -> 401 + X-Ac-Auth-State
$res = apiEvaluateGuard($postRoute, array_merge($passAll, ['isLoggedIn' => static fn(): bool => false]));
assertSame([401, 'unauthenticated', ['X-Ac-Auth-State: unauthenticated']], $res, 'auth=user returns 401 and X-Ac-Auth-State');

// 7. auth=admin returns 403 for signed-in non-admin and 401 for signed-out
$adminRoute = ['methods' => ['POST'], 'auth' => 'admin', 'csrf' => true];
$res = apiEvaluateGuard($adminRoute, array_merge($passAll, ['isAdmin' => static fn(): bool => false]));
assertSame([403, 'forbidden', []], $res, 'auth=admin returns 403 for signed-in non-admin');
$res = apiEvaluateGuard($adminRoute, array_merge($passAll, ['isLoggedIn' => static fn(): bool => false, 'isAdmin' => static fn(): bool => false]));
assertSame([401, 'unauthenticated', ['X-Ac-Auth-State: unauthenticated']], $res, 'auth=admin returns 401 for signed-out user');

// 7b. Deactivated feature domain or cross-feature dependency -> 404 feature_disabled
$res = apiEvaluateGuard(
    ['domain' => 'deck-vote', 'methods' => ['GET'], 'auth' => null],
    array_merge($passAll, ['method' => 'GET', 'featureActive' => static fn(string $id): bool => $id !== 'deck-vote'])
);
assertSame([404, 'feature_disabled', []], $res, 'apiEvaluateGuard rejects deactivated feature domain with 404');

$ownSearchApi = featureFindApi('cards', 'ownership-search');
assertSame(['ownership'], $ownSearchApi['requires_features'] ?? null, 'cards/ownership-search declares requires_features=[ownership]');

$collSearchApi = featureFindApi('cards', 'collection-search');
assertSame('collection', $collSearchApi['service'] ?? null, 'cards/collection-search declares service=collection');
$res = apiEvaluateGuard(
    $collSearchApi,
    array_merge($passAll, ['method' => 'GET', 'serviceConfigured' => static fn(string $s): bool => false])
);
assertSame([503, 'Collection API not configured', []], $res, 'cards/collection-search returns 503 when COLLECTION_API_URL not configured');
$res = apiEvaluateGuard(
    $ownSearchApi,
    array_merge($passAll, ['method' => 'GET', 'featureActive' => static fn(string $id): bool => $id !== 'ownership'])
);
assertSame([404, 'feature_disabled', []], $res, 'apiEvaluateGuard rejects cross-feature dependency when ownership is disabled');

$deckImageApi = featureFindApi('cards', 'deck-image');
assertSame(['rebuilder'], $deckImageApi['requires_features'] ?? null, 'cards/deck-image declares requires_features=[rebuilder]');
$res = apiEvaluateGuard(
    $deckImageApi,
    array_merge($passAll, ['method' => 'GET', 'featureActive' => static fn(string $id): bool => $id !== 'rebuilder'])
);
assertSame([404, 'feature_disabled', []], $res, 'apiEvaluateGuard rejects cards/deck-image when rebuilder is disabled');

$legacyApi = featureFindApi('core-altered-cards', 'deck-image');
assertSame('cards', $legacyApi['domain'] ?? null, 'featureFindApi maps legacy core-altered-cards domain to cards');
assertSame('deck-image', $legacyApi['endpoint'] ?? null, 'featureFindApi resolves legacy deck-image endpoint');

$legacyEvents = featureFindApi('reunion-events', 'events');
assertSame('events', $legacyEvents['domain'] ?? null, 'featureFindApi maps legacy reunion-events domain to events');
assertSame('events', $legacyEvents['endpoint'] ?? null, 'featureFindApi resolves legacy reunion-events/events endpoint');

$legacyVote = featureFindApi('deck-contest-vote', 'vote');
assertSame('deck-vote', $legacyVote['domain'] ?? null, 'featureFindApi maps legacy deck-contest-vote domain to deck-vote');

$legacyTournaments = featureFindApi('tournament-reports', 'list');
assertSame('tournaments', $legacyTournaments['domain'] ?? null, 'featureFindApi maps legacy tournament-reports domain to tournaments');

// Legacy compatibility relays for /papi/core-altered-cards/playset* and /papi/ownership/boosters-*
$legacyPlayset = featureFindApi('core-altered-cards', 'playset');
assertSame('cards', $legacyPlayset['domain'] ?? null, 'featureFindApi resolves legacy core-altered-cards/playset');
assertSame('collection', $legacyPlayset['service'] ?? null, 'cards/playset requires collection service');
assertSame('user', $legacyPlayset['auth'] ?? null, 'cards/playset requires authenticated user');

$legacyPlaysetCards = featureFindApi('core-altered-cards', 'playset-cards');
assertSame('cards', $legacyPlaysetCards['domain'] ?? null, 'featureFindApi resolves legacy core-altered-cards/playset-cards');
assertSame('collection', $legacyPlaysetCards['service'] ?? null, 'cards/playset-cards requires collection service');

$legacyBoostersList = featureFindApi('ownership', 'boosters-list');
assertSame('ownership', $legacyBoostersList['domain'] ?? null, 'featureFindApi resolves ownership/boosters-list');
assertSame(['GET'], $legacyBoostersList['methods'] ?? null, 'ownership/boosters-list allows GET only');
assertSame('ownership', $legacyBoostersList['service'] ?? null, 'ownership/boosters-list requires ownership service');

$legacyBoostersOpen = featureFindApi('ownership', 'boosters-open');
assertSame('ownership', $legacyBoostersOpen['domain'] ?? null, 'featureFindApi resolves ownership/boosters-open');
assertSame(['POST'], $legacyBoostersOpen['methods'] ?? null, 'ownership/boosters-open allows POST only');
assertSame(true, $legacyBoostersOpen['csrf'] ?? false, 'ownership/boosters-open enforces CSRF');
$res = apiEvaluateGuard(
    $legacyBoostersOpen,
    array_merge($passAll, ['method' => 'POST', 'featureActive' => static fn(string $id): bool => $id !== 'ownership'])
);
assertSame([404, 'feature_disabled', []], $res, 'ownership/boosters-open returns 404 when ownership feature is disabled');

// Runtime bootstrap includes/functions.php must require includes/api.php so all API routers & local auth have apiGuard/apiReply/apiJsonBody
$functionsSrc = (string)file_get_contents(dirname(__DIR__) . '/includes/functions.php');
assertSame(true, strpos($functionsSrc, "require_once __DIR__ . '/api.php';") !== false, 'includes/functions.php requires includes/api.php at runtime');

// Upstream 401 header gating (WPC-012): emit X-Ac-Auth-State only in KC mode when token/session expired.
assertSame(['X-Ac-Auth-State: unauthenticated'], apiUpstreamUnauthorizedHeaders(true, true), 'upstream 401 emits X-Ac-Auth-State in KC mode when authExpired=true');
assertSame([], apiUpstreamUnauthorizedHeaders(false, true), 'upstream 401 suppresses X-Ac-Auth-State in KC mode when authExpired=false');
assertSame([], apiUpstreamUnauthorizedHeaders(true, false), 'upstream 401 suppresses X-Ac-Auth-State in local-auth mode even when authExpired=true');
assertSame([], apiUpstreamUnauthorizedHeaders(false, false), 'upstream 401 suppresses X-Ac-Auth-State in local-auth mode when authExpired=false');

$apiSrc = (string)file_get_contents(dirname(__DIR__) . '/includes/api.php');
assertSame(true, strpos($apiSrc, "if (\$status >= 400)") !== false && strpos($apiSrc, 'Cache-Control: private, no-store') !== false, 'apiReply() sends Cache-Control: private, no-store on 4xx/5xx responses');
assertSame(true, strpos($apiSrc, 'canViewAdminPanelEffective()') !== false, 'apiGuard() checks canViewAdminPanelEffective() for admin routes');
assertSame(true, strpos($apiSrc, "in_array(\$method, ['GET', 'HEAD', 'OPTIONS'], true)") !== false, 'apiGuard() skips apiJsonBody() on safe HTTP methods');
