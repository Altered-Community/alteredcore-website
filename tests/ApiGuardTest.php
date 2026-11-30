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
    ['domain' => 'hidden-creatures', 'methods' => ['GET'], 'auth' => null],
    array_merge($passAll, ['method' => 'GET', 'featureActive' => static fn(string $id): bool => $id !== 'hidden-creatures'])
);
assertSame([404, 'feature_disabled', []], $res, 'apiEvaluateGuard rejects deactivated feature domain with 404');

$ownSearchApi = featureFindApi('cards', 'ownership-search');
assertSame(['ownership'], $ownSearchApi['requires_features'] ?? null, 'cards/ownership-search declares requires_features=[ownership]');
$res = apiEvaluateGuard(
    $ownSearchApi,
    array_merge($passAll, ['method' => 'GET', 'featureActive' => static fn(string $id): bool => $id !== 'ownership'])
);
assertSame([404, 'feature_disabled', []], $res, 'apiEvaluateGuard rejects cross-feature dependency when ownership is disabled');

$deckAddApi = featureFindApi('cards', 'deck-add-card');
assertSame(['rebuilder'], $deckAddApi['requires_features'] ?? null, 'cards/deck-add-card declares requires_features=[rebuilder]');
$res = apiEvaluateGuard(
    $deckAddApi,
    array_merge($passAll, ['method' => 'POST', 'featureActive' => static fn(string $id): bool => $id !== 'rebuilder'])
);
assertSame([404, 'feature_disabled', []], $res, 'apiEvaluateGuard rejects cards/deck-add-card when rebuilder is disabled');

$deckAltArtsApi = featureFindApi('cards', 'deck-alt-arts');
assertSame(['rebuilder', 'ownership'], $deckAltArtsApi['requires_features'] ?? null, 'cards/deck-alt-arts declares requires_features=[rebuilder, ownership]');
$res = apiEvaluateGuard(
    $deckAltArtsApi,
    array_merge($passAll, ['method' => 'GET', 'featureActive' => static fn(string $id): bool => $id !== 'rebuilder'])
);
assertSame([404, 'feature_disabled', []], $res, 'apiEvaluateGuard rejects cards/deck-alt-arts when rebuilder is disabled');
$res = apiEvaluateGuard(
    $deckAltArtsApi,
    array_merge($passAll, ['method' => 'GET', 'featureActive' => static fn(string $id): bool => $id !== 'ownership'])
);
assertSame([404, 'feature_disabled', []], $res, 'apiEvaluateGuard rejects cards/deck-alt-arts when ownership is disabled');
$res = apiEvaluateGuard(
    $deckAltArtsApi,
    array_merge($passAll, ['method' => 'GET', 'serviceConfigured' => static fn(string $s): bool => true, 'featureActive' => static fn(string $id): bool => true])
);
assertSame(null, $res, 'apiEvaluateGuard allows cards/deck-alt-arts when both rebuilder and ownership are active');

$legacyApi = featureFindApi('core-altered-cards', 'deck-image');
assertSame('cards', $legacyApi['domain'] ?? null, 'featureFindApi maps legacy core-altered-cards domain to cards');
assertSame('deck-image', $legacyApi['endpoint'] ?? null, 'featureFindApi resolves legacy deck-image endpoint');

$legacyEvents = featureFindApi('reunion-events', 'events');
assertSame('events', $legacyEvents['domain'] ?? null, 'featureFindApi maps legacy reunion-events domain to events');
assertSame('events', $legacyEvents['endpoint'] ?? null, 'featureFindApi resolves legacy reunion-events/events endpoint');

$legacyVote = featureFindApi('deck-contest-vote', 'vote');
assertSame('deck-vote', $legacyVote['domain'] ?? null, 'featureFindApi maps legacy deck-contest-vote domain to deck-vote');

$legacyImport = featureFindApi('equinox-deck-import', 'parse-zip');
assertSame('equinox-import', $legacyImport['domain'] ?? null, 'featureFindApi maps legacy equinox-deck-import domain to equinox-import');

$legacyTournaments = featureFindApi('tournament-reports', 'list');
assertSame('tournaments', $legacyTournaments['domain'] ?? null, 'featureFindApi maps legacy tournament-reports domain to tournaments');

// Runtime bootstrap includes/functions.php must require includes/api.php so all API routers & local auth have apiGuard/apiReply/apiJsonBody
$functionsSrc = (string)file_get_contents(dirname(__DIR__) . '/includes/functions.php');
assertSame(true, strpos($functionsSrc, "require_once __DIR__ . '/api.php';") !== false, 'includes/functions.php requires includes/api.php at runtime');
