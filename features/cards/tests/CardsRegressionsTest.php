<?php
// Regression tests for features/cards, card-scan, and rebuilder (WPF-004, WPF-009, WPF-011, WPF-013, WPF-023, WPF-024, XRP-011).

require_once __DIR__ . '/../includes/account-card-search.php';
require_once __DIR__ . '/../includes/deck-preview/preview.php';
require_once __DIR__ . '/../includes/deck-preview/image.php';

if (!defined('COLLECTION_API_URL')) define('COLLECTION_API_URL', 'http://coll.test');
if (!defined('OWNERSHIP_API_URL'))  define('OWNERSHIP_API_URL', 'http://own.test');
if (!defined('BASE_URL'))           define('BASE_URL', '');
if (!defined('CDN_URL'))            define('CDN_URL', 'https://cdn.example.test');
if (!function_exists('request_scheme')) {
    function request_scheme(): string { return 'https'; }
}

// ── WPF-011: costRelation & isErrated local filtering in collection and ownership adapters ──
$sampleCards = json_encode([
    ['cardReference' => 'EQ_ERR',   'mainCost' => 3, 'recallCost' => 3, 'isErrated' => true],
    ['cardReference' => 'MAIN_HI',  'mainCost' => 5, 'recallCost' => 2, 'isErrated' => false],
    ['cardReference' => 'REC_HI',   'mainCost' => 1, 'recallCost' => 4, 'isErrated' => true],
    ['cardReference' => 'NO_REC',   'mainCost' => 2],
]);

foreach (['collection', 'ownership'] as $src) {
    $eq = cacRunAccountSearch($src, ['costRelation' => 'equal'], 1, static fn() => [200, $sampleCards]);
    assertSame(['EQ_ERR'], array_column($eq['member'], 'reference'), "{$src}: costRelation=equal");

    $mgt = cacRunAccountSearch($src, ['costRelation' => 'mainHigher'], 1, static fn() => [200, $sampleCards]);
    assertSame(['MAIN_HI'], array_column($mgt['member'], 'reference'), "{$src}: costRelation=mainHigher");

    $rgt = cacRunAccountSearch($src, ['costRelation' => 'recall_gt'], 1, static fn() => [200, $sampleCards]);
    assertSame(['REC_HI'], array_column($rgt['member'], 'reference'), "{$src}: costRelation=recall_gt alias");

    $err = cacRunAccountSearch($src, ['isErrated' => 'true'], 1, static fn() => [200, $sampleCards]);
    assertSame(['EQ_ERR', 'REC_HI'], array_column($err['member'], 'reference'), "{$src}: isErrated=true");

    $both = cacRunAccountSearch($src, ['costRelation' => 'recallHigher', 'isErrated' => 'true'], 1, static fn() => [200, $sampleCards]);
    assertSame(['REC_HI'], array_column($both['member'], 'reference'), "{$src}: costRelation + isErrated combined");
}

// ── WPF-023#3: numeric range bounds reject non-numeric values ──
$badBounds = cacPlanNumericFilter(
    ['mainCost' => ['gte' => 'abc', 'lte' => ' 4 ', 'gt' => '-1', 'lt' => '2;DROP']],
    ['mainCost' => 'mainCost']
);
assertSame(['mainCost[lte]=4'], $badBounds['queryParts'], 'numeric range planner drops non-digit bounds and normalizes ints');

// ── WPF-013: cacUniquesApiBatch preserves prior successful chunks when a later chunk fails ──
if (!defined('UNIQUES_API_URL')) define('UNIQUES_API_URL', 'http://uniques.test');
$refs450 = [];
for ($i = 1; $i <= 450; $i++) {
    $refs450[] = 'ALT_CORE_B_AX_' . $i . '_C';
}
$chunkIdx = 0;
AcServiceClient::setDefault(new AcServiceClient(
    static function (AcHttpRequest $req) use (&$chunkIdx): AcHttpResponse {
        $chunkIdx++;
        if ($chunkIdx === 1) {
            return new AcHttpResponse(200, json_encode(['cards' => [['reference' => 'ALT_CORE_B_AX_1_C', 'name' => ['en_US' => 'One']]]]), '');
        }
        if ($chunkIdx === 2) {
            return new AcHttpResponse(500, 'err', '');
        }
        return new AcHttpResponse(200, json_encode(['cards' => [['reference' => 'ALT_CORE_B_AX_401_C', 'name' => ['en_US' => 'FourHundredOne']]]]), '');
    }
));
try {
    $partial = cacUniquesApiBatch($refs450);
    assertSame(['ALT_CORE_B_AX_1_C', 'ALT_CORE_B_AX_401_C'], array_column($partial, 'reference'), 'cacUniquesApiBatch keeps chunks 1 and 3 when chunk 2 returns 500');

    // Unreachable chunk breaks early without discarding chunk 1.
    $chunkIdx = 0;
    AcServiceClient::setDefault(new AcServiceClient(
        static function (AcHttpRequest $req) use (&$chunkIdx): AcHttpResponse {
            $chunkIdx++;
            if ($chunkIdx === 1) {
                return new AcHttpResponse(200, json_encode(['cards' => [['reference' => 'ALT_CORE_B_AX_1_C', 'name' => ['en_US' => 'One']]]]), '');
            }
            return new AcHttpResponse(0, '', '', 'timeout');
        }
    ));
    $broken = cacUniquesApiBatch($refs450);
    assertSame(['ALT_CORE_B_AX_1_C'], array_column($broken, 'reference'), 'cacUniquesApiBatch keeps chunk 1 on chunk 2 timeout');
    assertSame(2, $chunkIdx, 'cacUniquesApiBatch stops issuing further chunks after unreachable timeout');
} finally {
    AcServiceClient::setDefault(null);
}

// ── WPF-009: deckPreviewSiteUrl validates HTTP_HOST when SITE_URL is unset ──
if (!defined('SITE_URL') || SITE_URL === '') {
    $prevHost = $_SERVER['HTTP_HOST'] ?? null;
    $_SERVER['HTTP_HOST'] = 'altered.re';
    assertSame('https://altered.re', deckPreviewSiteUrl(), 'deckPreviewSiteUrl accepts valid host');
    $_SERVER['HTTP_HOST'] = 'evil.com/path@altered.re';
    assertSame('', deckPreviewSiteUrl(), 'deckPreviewSiteUrl rejects forged Host header with slash/@');
    $_SERVER['HTTP_HOST'] = 'evil.com:80"onclick="x';
    assertSame('', deckPreviewSiteUrl(), 'deckPreviewSiteUrl rejects forged Host header with quotes');
    if ($prevHost === null) unset($_SERVER['HTTP_HOST']); else $_SERVER['HTTP_HOST'] = $prevHost;
}

// ── WPF-024#1: deckImageSplits bounds candidate count for >20 words ──
$sixtyWords = array_fill(0, 60, 'a');
$splits = deckImageSplits($sixtyWords, 3);
assertTrue(count($splits) > 0 && count($splits) <= 9, 'deckImageSplits caps 60-word 3-line candidates (<= 9, not 1711)');
assertSame(implode(' ', $sixtyWords), implode(' ', $splits[0]), 'balanced split preserves all words in order');

// ── WPF-023#4 & XRP-011: cards/spa-hooks.php reports Search API and handles lowercase unique ref + array query ──
$cardsHooks = require dirname(__DIR__) . '/spa-hooks.php';
$statuses   = ($cardsHooks['service_status'])();
$byLabel    = array_column($statuses, null, 'label');
assertTrue(isset($byLabel['Search API']), 'cards service_status reports Search API (UNIQUES_API_URL)');
assertSame(true, $byLabel['Search API']['ok'], 'Search API ok when UNIQUES_API_URL set');
assertSame(false, $byLabel['Search API']['optional'], 'Search API is primary (not optional)');
assertSame(true, $byLabel['Cards API']['optional'], 'legacy Cards API marked optional when UNIQUES_API_URL is set');

$metaLower = ($cardsHooks['route_meta'])('card', '', ['ref' => 'alt_core_b_ax_04_u_1234'], 'en');
assertSame('https://cdn.example.test/cards/assets/core/alt_core_b_ax_04_u.webp', $metaLower['image'] ?? null, 'route_meta strips unique suffix case-insensitively');
$metaArr = ($cardsHooks['route_meta'])('card', '', ['ref' => ['not-a-string']], 'en');
assertSame(null, $metaArr, 'route_meta safely ignores array ref param');

// ── WPF-023#11: card-scan & rebuilder spa-hooks ignore array query params ──
$scanHooks = require dirname(__DIR__, 2) . '/card-scan/spa-hooks.php';
assertSame(null, ($scanHooks['redirects'])('/pages/qrscan', ['r' => ['bad']]), 'card-scan redirect ignores array r param');
assertSame('/pages/card?ref=ABC&card_lang=en', ($scanHooks['redirects'])('/pages/qrscan', ['r' => 'ABC', 'l' => ['bad']]), 'card-scan redirect ignores array l param');

$rebHooks = require dirname(__DIR__, 2) . '/rebuilder/spa-hooks.php';
assertSame(null, ($rebHooks['redirects'])('/pages/rebuilder', ['id' => ['bad']]), 'rebuilder redirect ignores array id param');

// ── WPF-018: deck preview JPEG bounded cache TTL, per-deck purge, and stale-file cleanup ──
assertSame(86400, deckImageCacheTtl(), 'deckImageCacheTtl defaults to 86400s (24h)');
$tmpCacheDir = sys_get_temp_dir() . '/ac-deck-img-ttl-' . bin2hex(random_bytes(4));
mkdir($tmpCacheDir, 0775, true);
try {
    $siteOrigin = 'https://altered.example.test';
    $deckIdA    = '01900000-0000-7000-8000-00000000000a';
    $deckIdB    = '01900000-0000-7000-8000-00000000000b';
    $fileA1     = deckImageCachePath($deckIdA, 'en', 'aaaaaaaaaa', $siteOrigin, $tmpCacheDir);
    $fileA2     = deckImageCachePath($deckIdA, 'en', 'bbbbbbbbbb', $siteOrigin, $tmpCacheDir);
    $fileB1     = deckImageCachePath($deckIdB, 'en', 'cccccccccc', $siteOrigin, $tmpCacheDir);
    file_put_contents($fileA1, 'jpg-a1');
    file_put_contents($fileA2, 'jpg-a2');
    file_put_contents($fileB1, 'jpg-b1');

    $nowTs = 1700010000;
    touch($fileA1, $nowTs - 100);     // fresh under 3600s TTL
    touch($fileA2, $nowTs - 3600);    // exact boundary -> expired
    touch($fileB1, $nowTs - 90000);   // expired under both 3600s and 86400s TTL

    assertSame(true, deckImageCacheIsFresh($fileA1, 3600, $nowTs), 'deckImageCacheIsFresh returns true for file younger than TTL');
    assertSame(false, deckImageCacheIsFresh($fileA2, 3600, $nowTs), 'deckImageCacheIsFresh returns false at exact TTL boundary');
    assertSame(false, deckImageCacheIsFresh($fileA1, 0, $nowTs), 'deckImageCacheIsFresh returns false when TTL is 0');
    assertSame(false, deckImageCacheIsFresh($tmpCacheDir . '/missing.jpg', 3600, $nowTs), 'deckImageCacheIsFresh returns false for missing file');

    // Bounded stale sweep removes at most $maxDelete expired files and never touches fresh ones
    $swept1 = deckImagePurgeStaleFiles($tmpCacheDir, 3600, $nowTs, 1);
    assertSame(1, $swept1, 'deckImagePurgeStaleFiles respects maxDelete=1 cap');
    assertSame(true, is_file($fileA1), 'deckImagePurgeStaleFiles keeps fresh file');

    // Re-create A2 so per-deck purge verifies all versions of deck A are removed while deck B remains
    file_put_contents($fileA2, 'jpg-a2');
    file_put_contents($fileB1, 'jpg-b1');
    $purgedA = deckImagePurgeDeckCache($deckIdA, 'en', $siteOrigin, $tmpCacheDir);
    assertSame(2, $purgedA, 'deckImagePurgeDeckCache removes all cached versions of target deck');
    assertSame(false, is_file($fileA1), 'deck A v1 removed on purge');
    assertSame(false, is_file($fileA2), 'deck A v2 removed on purge');
    assertSame(true, is_file($fileB1), 'deck B cache untouched when purging deck A');

    // Static contract check on deck-image.php revalidation + purge flow
    $diSrc = (string)file_get_contents(dirname(__DIR__) . '/api/deck-image.php');
    assertTrue(str_contains($diSrc, 'deckImageCacheIsFresh('), 'deck-image.php checks TTL freshness on cache hits');
    assertTrue(str_contains($diSrc, 'deckImagePurgeDeckCache('), 'deck-image.php purges cached JPEGs when deck turns private or 404s');
    assertTrue(str_contains($diSrc, 'deckImagePurgeStaleFiles('), 'deck-image.php runs opportunistic stale-file cleanup on revalidation');
} finally {
    foreach (glob($tmpCacheDir . '/*') ?: [] as $p) @unlink($p);
    @rmdir($tmpCacheDir);
}
