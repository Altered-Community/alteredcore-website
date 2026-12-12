<?php
// Tests for includes/collection-query.php and includes/account-card-search.php.
require_once __DIR__ . '/../includes/account-card-search.php';

if (!defined('COLLECTION_API_URL')) define('COLLECTION_API_URL', 'http://coll.test');
if (!defined('OWNERSHIP_API_URL'))  define('OWNERSHIP_API_URL', 'http://own.test');

// 1. Single-pass collection planner keeps single subTypes/variation upstream and moves multi-value filters locally.
$singlePlan = cacPlanCollectionQuery([
    'cardType'  => ['CHARACTER'],
    'variation' => ['standard'],
    'subTypes'  => ['ELEMENTAL'],
    'mainCost'  => ['1', '3'],
]);
assertTrue(strpos($singlePlan['query'], 'cardType[]=CHARACTER') !== false, 'single cardType forwarded upstream');
assertTrue(strpos($singlePlan['query'], 'variation=standard') !== false, 'single variation forwarded as scalar upstream');
assertTrue(strpos($singlePlan['query'], 'subTypes=ELEMENTAL') !== false, 'single subTypes forwarded upstream');
assertSame(null, $singlePlan['localTypes'], 'single cardType needs no local filter');
assertSame(null, $singlePlan['localVariations'], 'single variation needs no local filter');
assertSame(null, $singlePlan['localSubTypes'], 'single subTypes needs no local filter');
assertSame(['mainCost' => [1, 3]], $singlePlan['localNumeric'], 'disjoint mainCost tracked locally');

$multiPlan = cacPlanCollectionQuery([
    'cardType'  => ['CHARACTER', 'SPELL'],
    'variation' => ['alt-art', 'promo'],
    'subTypes'  => ['ELEMENTAL', 'ROBOT'],
]);
assertTrue(strpos($multiPlan['query'], 'cardType') === false, 'multiple cardTypes held locally');
assertTrue(strpos($multiPlan['query'], 'variation') === false, 'multiple variations held locally');
assertTrue(strpos($multiPlan['query'], 'subTypes') === false, 'multiple subTypes held locally');
assertSame(['CHARACTER', 'SPELL'], $multiPlan['localTypes'], 'multiple cardTypes returned in plan');
assertSame(['alt-art', 'promo'], $multiPlan['localVariations'], 'multiple variations returned in plan');
assertSame(['ELEMENTAL', 'ROBOT'], $multiPlan['localSubTypes'], 'multiple subTypes returned in plan');

// 2. cacRunAccountSearch('collection') filters real CollectionCardView string `subTypes`, null/empty `subTypes`, types, variations, disjoint numeric & paginates.
$seenCollPath = '';
$collRes = cacRunAccountSearch(
    'collection',
    [
        'cardType'     => ['CHARACTER', 'SPELL'],
        'variation'    => ['standard', 'promo'],
        'subTypes'     => ['ELEMENTAL', 'ROBOT'],
        'mainCost'     => ['1', '3'],
        'itemsPerPage' => 1,
        'page'         => 2,
    ],
    42,
    static function (string $base, string $path, int $uid) use (&$seenCollPath): array {
        $seenCollPath = $base . $path;
        return [200, json_encode([
            ['cardReference' => 'ALT_1', 'cardType' => 'CHARACTER', 'variation' => 'standard', 'mainCost' => 1, 'subTypes' => 'ELEMENTAL,SPIRIT'],
            ['cardReference' => 'ALT_2', 'cardType' => 'CHARACTER', 'variation' => 'standard', 'mainCost' => 2, 'subTypes' => 'ELEMENTAL'],     // dropped by disjoint mainCost
            ['cardReference' => 'ALT_3', 'cardType' => 'PERMANENT', 'variation' => 'standard', 'mainCost' => 3, 'subTypes' => 'ROBOT'],         // dropped by cardType
            ['cardReference' => 'ALT_4', 'cardType' => 'SPELL',     'variation' => 'standard', 'mainCost' => 3, 'subTypes' => 'MAGE'],          // dropped by subTypes
            ['cardReference' => 'ALT_5', 'cardType' => 'SPELL',     'variation' => 'promo',    'mainCost' => 3, 'subTypes' => 'SOLDIER,ROBOT'],
            ['cardReference' => 'ALT_6', 'cardType' => 'SPELL',     'variation' => 'standard', 'mainCost' => 3, 'subTypes' => null],            // dropped: explicit null subTypes
            ['cardReference' => 'ALT_7', 'cardType' => 'SPELL',     'variation' => 'standard', 'mainCost' => 3, 'subTypes' => ''],              // dropped: empty string subTypes
            ['cardReference' => 'ALT_8', 'cardType' => 'SPELL',     'variation' => 'alt-art',  'mainCost' => 3, 'subTypes' => 'ROBOT'],         // dropped by localVariations
        ])];
    }
);
assertSame(2, $collRes['totalItems'], 'collection local filters keep exactly 2 matching items (real CollectionCardView string subTypes)');
assertSame(2, $collRes['lastPage'], 'pagination computes 2 pages for perPage=1');
assertSame('ALT_5', $collRes['member'][0]['reference'], 'page 2 returns second item with normalized reference');
assertSame('ALT_5', $collRes['member'][0]['cardReference'], 'normalized item preserves cardReference');

// Array `cardSubTypes` shape remains supported, and items omitting both keys are preserved.
$subTypeCompat = cacFilterItemsBySubTypes([
    ['cardReference' => 'ARR_HIT',  'cardSubTypes' => [['reference' => 'ELEMENTAL']]],
    ['cardReference' => 'ARR_MISS', 'cardSubTypes' => [['reference' => 'MAGE']]],
    ['cardReference' => 'STR_NULL', 'subTypes'     => null],
    ['cardReference' => 'OMITTED'],
], ['ELEMENTAL']);
assertSame(['ARR_HIT', 'OMITTED'], array_column($subTypeCompat, 'cardReference'), 'cacFilterItemsBySubTypes supports array cardSubTypes, rejects null subTypes, and keeps omitted-field items');

// 3. cacRunAccountSearch('ownership') maps power fields, handles 401 and 502 cleanly.
$seenOwnPath = '';
$ownRes = cacRunAccountSearch(
    'ownership',
    [
        'locale'      => 'fr',
        'forestPower' => ['1', '4'],
        'subTypes'    => ['ROBOT', 'MAGE'],
        'isBanned'    => 'false',
    ],
    42,
    static function (string $base, string $path, int $uid) use (&$seenOwnPath): array {
        $seenOwnPath = $base . $path;
        return [200, json_encode([
            ['reference' => 'OWN_1', 'forest' => 1],
            ['reference' => 'OWN_2', 'forest' => 2],
            ['reference' => 'OWN_3', 'forest' => 4],
        ])];
    }
);
assertTrue(strpos($seenOwnPath, 'subtype[]=ROBOT') !== false && strpos($seenOwnPath, 'subtype[]=MAGE') !== false, 'ownership forwards multi-subtypes');
assertTrue(strpos($seenOwnPath, 'forest[gte]=1') !== false && strpos($seenOwnPath, 'forest[lte]=4') !== false, 'ownership maps forestPower to forest bounds');
assertTrue(strpos($seenOwnPath, 'isBanned') === false, 'ownership drops format-agnostic isBanned flag');
assertSame(2, $ownRes['totalItems'], 'ownership local numeric filter drops forest=2');
assertSame('OWN_1', $ownRes['member'][0]['cardReference'], 'ownership normalizes cardReference');

$unauth = cacRunAccountSearch('ownership', [], 42, static fn(): array => [401, '']);
assertSame(401, $unauth['status'], '401 from upstream propagates cleanly');

$badGw = cacRunAccountSearch('collection', [], 42, static fn(): array => [500, 'oops']);
assertSame(502, $badGw['status'], 'invalid upstream body maps to 502');

// 4. Regression: cacResolveAccountSearchAuth() must call kcIsLoggedIn() BEFORE reading $_SESSION['user_id'],
//    because /api/cards/*-search endpoints rely on _api_router.php + kcIsLoggedIn() session hydration.
foreach (['favorites', 'collection', 'ownership'] as $src) {
    $session = [];
    $callOrder = [];
    $auth = cacResolveAccountSearchAuth(
        $src,
        true,
        static function () use (&$session, &$callOrder): bool {
            $callOrder[] = 'isLoggedIn';
            $session['user_id'] = 7; // simulates session_start() hydrating $_SESSION
            return true;
        },
        static function () use (&$session, &$callOrder): int {
            $callOrder[] = 'readUserId';
            return (int)($session['user_id'] ?? 0);
        }
    );
    assertSame(true, $auth['ok'], "{$src}: auth succeeds when session hydrates during kcIsLoggedIn()");
    assertSame(7, $auth['userId'], "{$src}: userId is read after kcIsLoggedIn() starts session");
    assertSame(['isLoggedIn', 'readUserId'], $callOrder, "{$src}: kcIsLoggedIn() executes before reading user_id");
}

$guestFav = cacResolveAccountSearchAuth('favorites', true, static fn(): bool => false, static fn(): int => 7);
assertSame(false, $guestFav['ok'], 'favorites rejects unauthenticated user');
assertSame(['error' => 'Unauthorized', 'code' => 'FS01'], $guestFav['error'], 'favorites preserves FS01 error code');

$zeroUid = cacResolveAccountSearchAuth('collection', true, static fn(): bool => true, static fn(): int => 0);
assertSame(false, $zeroUid['ok'], 'collection rejects missing/zero userId even if logged-in flag is true');

$localFav = cacResolveAccountSearchAuth('favorites', false, static fn(): bool => true, static fn(): int => 9);
assertSame(true, $localFav['ok'], 'favorites works without KC_URL (local auth)');
assertSame(9, $localFav['userId'], 'favorites returns local userId');

$noKcColl = cacResolveAccountSearchAuth('collection', false, static fn(): bool => true, static fn(): int => 9);
assertSame(false, $noKcColl['ok'], 'collection requires KC_URL');

// 5. itemsPerPage is clamped to [1, 200] (favorites.service.ts batches at 200)
$clampedColl = cacRunAccountSearch(
    'collection',
    ['itemsPerPage' => 999999, 'page' => 1],
    42,
    static function (string $base, string $path, int $uid): array {
        $items = [];
        for ($i = 1; $i <= 205; $i++) {
            $items[] = ['cardReference' => "ALT_{$i}", 'cardType' => 'CHARACTER'];
        }
        return [200, json_encode($items)];
    }
);
assertSame(200, count($clampedColl['member']), 'collection clamps itemsPerPage to at most 200');
assertSame(2, $clampedColl['lastPage'], '205 items with clamped perPage=200 yields 2 pages');

// 6. Case- and accent-insensitive local `name` filtering on both collection and ownership tabs.
$seenNameCollPath = '';
$nameCollRes = cacRunAccountSearch(
    'collection',
    ['name' => 'mar'],
    42,
    static function (string $base, string $path, int $uid) use (&$seenNameCollPath): array {
        $seenNameCollPath = $base . $path;
        return [200, json_encode([
            ['cardReference' => 'ALT_ALIZE_B_BR_39_C', 'name' => 'Amarok'],
            ['cardReference' => 'ALT_CORE_B_LY_04_C',  'name' => 'Martengale'],
            ['cardReference' => 'ALT_CORE_B_AX_04_C',  'name' => 'Élémentaire de Kélon'],
        ])];
    }
);
assertTrue(strpos($seenNameCollPath, 'name=') === false, 'collection holds name locally instead of forwarding case-sensitive SQL LIKE');
assertSame(2, $nameCollRes['totalItems'], 'collection matches both Amarok and Martengale for lowercase "mar"');

$accentCollRes = cacRunAccountSearch(
    'collection',
    ['name' => 'elementaire kelon'],
    42,
    static fn(): array => [200, json_encode([
        ['cardReference' => 'ALT_CORE_B_AX_04_C', 'name' => 'Élémentaire de Kélon'],
        ['cardReference' => 'ALT_CORE_B_LY_04_C', 'name' => 'Martengale'],
    ])]
);
assertSame(1, $accentCollRes['totalItems'], 'collection matches accented "Élémentaire de Kélon" for "elementaire kelon"');
assertSame('ALT_CORE_B_AX_04_C', $accentCollRes['member'][0]['reference'], 'accent-insensitive collection match returns expected card');

$seenNameOwnPath = '';
$accentOwnRes = cacRunAccountSearch(
    'ownership',
    ['name' => 'energeticienne', 'locale' => 'fr'],
    42,
    static function (string $base, string $path, int $uid) use (&$seenNameOwnPath): array {
        $seenNameOwnPath = $base . $path;
        return [200, json_encode([
            ['reference' => 'ALT_ALIZE_B_AX_35_C', 'name' => "Vaike, l’Énergéticienne"],
            ['reference' => 'ALT_CORE_B_LY_04_C',  'name' => 'Martengale'],
        ])];
    }
);
assertTrue(strpos($seenNameOwnPath, 'name=') === false, 'ownership holds name locally for accent-insensitive matching');
assertSame(1, $accentOwnRes['totalItems'], 'ownership matches accented "Vaike, l’Énergéticienne" for "energeticienne"');
assertSame('ALT_ALIZE_B_AX_35_C', $accentOwnRes['member'][0]['reference'], 'accent-insensitive ownership match returns expected card');

// 7. Filtered ownership queries merge owned Uniques via uniques-search-api and apply local costRelation/name filters.
$ownPaths = [];
$fetchedOwnedRefs = [];
$ownWithUniques = cacRunAccountSearch(
    'ownership',
    [
        'locale'    => 'fr',
        'faction'   => ['OR'],
        'variation' => ['standard'],
        'cardSet'   => ['EOLE'],
        'name'      => 'ancetre',
    ],
    42,
    static function (string $base, string $path, int $uid) use (&$ownPaths): array {
        $ownPaths[] = $path;
        if ($path === '/api/collection?locale=fr') {
            return [200, json_encode([
                ['reference' => 'ALT_EOLE_B_OR_01_C', 'name' => 'Ordis Standard', 'quantity' => 2],
                ['reference' => 'ALT_EOLE_B_AX_107_U_297', 'isUnique' => true, 'quantity' => 1],
                ['reference' => 'ALT_CORE_B_BR_10_U_5', 'isUnique' => true, 'quantity' => 1],
            ])];
        }
        return [200, json_encode([
            ['reference' => 'ALT_EOLE_B_OR_01_C', 'name' => 'Ordis Standard', 'quantity' => 2],
        ])];
    },
    static function (array $owned, array $get, string $loc) use (&$fetchedOwnedRefs): array {
        $fetchedOwnedRefs = $owned;
        return [
            cacUniqueAsOwnershipItem([
                'reference' => 'ALT_EOLE_B_AX_107_U_297',
                'name' => ['fr_FR' => 'Grand Ancêtre'],
                'set' => ['reference' => 'EOLE'],
                'faction' => ['code' => 'OR'],
                'mainCost' => 3,
                'recallCost' => 2,
            ], 1, $loc),
        ];
    }
);
assertSame(2, count($ownPaths), 'filtered ownership fetches both filtered list and unfiltered collection for owned Uniques');
assertSame(['ALT_EOLE_B_AX_107_U_297' => 1], $fetchedOwnedRefs, 'only EOLE owned Uniques not already listed are queried');
assertSame(1, $ownWithUniques['totalItems'], 'merged owned Unique passes accent-insensitive local name filter');
assertSame('ALT_EOLE_B_AX_107_U_297', $ownWithUniques['member'][0]['cardReference'], 'merged owned Unique returned with normalized reference');

// 8. Local filter matches printed collector numbers (with or without faction, including out-of-faction Uniques).
$cnMatched = cacFilterItemsByName([
    [
        'reference' => 'ALT_EOLE_B_AX_107_U_297',
        'name' => 'Grand Ancêtre',
        'faction' => 'OR',
        'collectorNumber' => 'ROC-107-U-297',
    ],
    [
        'reference' => 'ALT_CORE_B_LY_04_C',
        'name' => 'Martengale',
        'faction' => 'LY',
        'collectorNumber' => 'BTG-004-C',
    ],
], 'ROC-AX-107-U-297');
assertSame(['ALT_EOLE_B_AX_107_U_297'], array_column($cnMatched, 'reference'), 'local filter matches printed faction collector number on out-of-faction Unique');
