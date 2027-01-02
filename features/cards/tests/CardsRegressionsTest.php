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

// ── WPF-011 & Decision 3A: costRelation local filtering; isErrated ignored on account tabs (upstream DTOs omit it) ──
$sampleCards = json_encode([
    ['cardReference' => 'EQ_CARD',  'mainCost' => 3, 'recallCost' => 3],
    ['cardReference' => 'MAIN_HI',  'mainCost' => 5, 'recallCost' => 2],
    ['cardReference' => 'REC_HI',   'mainCost' => 1, 'recallCost' => 4],
    ['cardReference' => 'NO_REC',   'mainCost' => 2],
]);

foreach (['collection', 'ownership'] as $src) {
    $eq = cacRunAccountSearch($src, ['costRelation' => 'equal'], 1, static fn() => [200, $sampleCards]);
    assertSame(['EQ_CARD'], array_column($eq['member'], 'reference'), "{$src}: costRelation=equal");

    $mgt = cacRunAccountSearch($src, ['costRelation' => 'mainHigher'], 1, static fn() => [200, $sampleCards]);
    assertSame(['MAIN_HI'], array_column($mgt['member'], 'reference'), "{$src}: costRelation=mainHigher");

    $rgt = cacRunAccountSearch($src, ['costRelation' => 'recall_gt'], 1, static fn() => [200, $sampleCards]);
    assertSame(['REC_HI'], array_column($rgt['member'], 'reference'), "{$src}: costRelation=recall_gt alias");

    // Decision 3A: upstream CollectionCardView & AlteredOwnership DTOs do not expose isErrated;
    // passing isErrated=true must not silently wipe all items to 0.
    $errIgnored = cacRunAccountSearch($src, ['isErrated' => 'true'], 1, static fn() => [200, $sampleCards]);
    assertSame(4, $errIgnored['totalItems'], "{$src}: isErrated=true is ignored instead of dropping all cards");

    $both = cacRunAccountSearch($src, ['costRelation' => 'recallHigher', 'isErrated' => 'true'], 1, static fn() => [200, $sampleCards]);
    assertSame(['REC_HI'], array_column($both['member'], 'reference'), "{$src}: costRelation still applies when isErrated is ignored");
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

    // V-L1: cacUniquesApiBatch deduplicates case-insensitively and cacCardsApiBatch CardApi fallback preserves chunk 3 on chunk 2 HTTP 500.
    if (!defined('CARDAPI_URL')) define('CARDAPI_URL', 'http://cardapi.test');
    $fallbackChunk = 0;
    $uniquesCalls  = 0;
    AcServiceClient::setDefault(new AcServiceClient(
        static function (AcHttpRequest $req) use (&$fallbackChunk, &$uniquesCalls): AcHttpResponse {
            if (str_contains($req->url, '/api/v2/search')) {
                $uniquesCalls++;
                return new AcHttpResponse(200, json_encode(['cards' => []]), '');
            }
            $fallbackChunk++;
            if ($fallbackChunk === 1) {
                return new AcHttpResponse(200, json_encode([['reference' => 'ALT_CORE_B_AX_1_C']]), '');
            }
            if ($fallbackChunk === 2) {
                return new AcHttpResponse(500, 'err', '');
            }
            return new AcHttpResponse(200, json_encode([['reference' => 'ALT_CORE_B_AX_401_C']]), '');
        }
    ));
    $refsWithDupes = array_merge(['alt_core_b_ax_1_c', ' ALT_CORE_B_AX_1_C '], $refs450);
    $fallbackRes   = cacCardsApiBatch($refsWithDupes);
    assertSame(3, $uniquesCalls, 'cacUniquesApiBatch dedupes case-insensitively to 3 chunks (450 unique refs)');
    assertSame(['ALT_CORE_B_AX_1_C', 'ALT_CORE_B_AX_401_C'], array_column($fallbackRes, 'reference'), 'cacCardsApiBatch fallback preserves chunk 1 and chunk 3 when chunk 2 returns 500');
} finally {
    AcServiceClient::setDefault(null);
}

// V-M19: explicit allowlist excludes dead search_settings.json from admin altered-json.php editor
$alteredJsonAdmin = (string)file_get_contents(dirname(__DIR__) . '/admin/altered-json.php');
assertTrue(str_contains($alteredJsonAdmin, "['altered.json', 'keyword_codes.json']") && !str_contains($alteredJsonAdmin, 'glob('), 'altered-json.php uses explicit allowlist excluding dead search_settings.json');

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
assertSame(300, deckImageCacheTtl(), 'deckImageCacheTtl defaults to 300s (5m)');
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
    assertTrue(str_contains($diSrc, "header('Vary: Host')"), 'PFA-002: deck-image.php emits Vary: Host when SITE_URL is unset');
    assertTrue(str_contains($diSrc, 'deckImageGuestRateLimitAllow('), 'PFA-001: deck-image.php rate-limits guest POST requests');
    assertTrue(str_contains($diSrc, 'register_shutdown_function('), 'PFA-008: deck-image.php registers shutdown cleanup for temp files');

    // PFA-005: deckImagePurgeDeckCache clears ALL languages (fr, en, es) and origins for the target deck UUID
    $fileAFr = deckImageCachePath($deckIdA, 'fr', 'aaaaaaaaaa', $siteOrigin, $tmpCacheDir);
    $fileAEn = deckImageCachePath($deckIdA, 'en', 'aaaaaaaaaa', 'https://other.example.test', $tmpCacheDir);
    file_put_contents($fileAFr, 'jpg-fr');
    file_put_contents($fileAEn, 'jpg-en');
    assertSame(2, deckImagePurgeDeckCache($deckIdA, 'en', $siteOrigin, $tmpCacheDir), 'PFA-005: purge removes fr + en + alternate origin');
    assertSame(false, is_file($fileAFr), 'PFA-005: fr cache removed');
    assertSame(false, is_file($fileAEn), 'PFA-005: other origin cache removed');
    assertSame(true, is_file($fileB1), 'PFA-005: deck B cache untouched');
    assertSame(0, deckImagePurgeDeckCache('*', 'en', $siteOrigin, $tmpCacheDir), 'PFA-005: wildcard deck id rejected');

    // PFA-008: deckImagePurgeStaleFiles sweeps stale .tmp and .lock files
    $staleTmp = $tmpCacheDir . '/orphan.tmp';
    file_put_contents($staleTmp, 'tmp');
    touch($staleTmp, $nowTs - 700);
    $sweptTmp = deckImagePurgeStaleFiles($tmpCacheDir, 3600, $nowTs, 10);
    assertTrue($sweptTmp >= 1 && !is_file($staleTmp), 'PFA-008: stale .tmp file reaped');
} finally {
    foreach (glob($tmpCacheDir . '/*') ?: [] as $p) @unlink($p);
    @rmdir($tmpCacheDir);
}

// ── PFA-003: deckImageDownload disables followLocation & deckImageCardUrl rejects traversal ──
$dlFollowFlags = [];
AcServiceClient::setDefault(new AcServiceClient(
    null,
    null,
    null,
    static function (array $prepared) use (&$dlFollowFlags): array {
        $out = [];
        foreach ($prepared as $k => $entry) {
            $dlFollowFlags[] = $entry['req']->followLocation;
            $out[$k] = new AcHttpResponse(200, 'img', 'image/webp');
        }
        return $out;
    }
));
try {
    deckImageDownload(['https://cdn.example.test/cards/en/CORE/ALT_CORE_B_AX_01_C.webp']);
    assertSame([false], $dlFollowFlags, 'PFA-003: deckImageDownload sets followLocation=false');
} finally {
    AcServiceClient::setDefault(null);
}
assertSame('', deckImageCardUrl('../../etc/passwd', 'en'), 'PFA-003: deckImageCardUrl rejects path traversal');
assertSame('', deckImageCardUrl('ALT_CORE_B_AX_' . str_repeat('1', 80) . '_C', 'en'), 'PFA-003: deckImageCardUrl rejects >80 char ref');

// Stable community CDN paths with ?v={N} cache-busting
assertSame(
    rtrim(defined('COMMUNITY_CDN_URL') && trim((string)COMMUNITY_CDN_URL) !== '' ? (string)COMMUNITY_CDN_URL : CDN_URL, '/') . '/community/cards/fr/CORE/ALT_CORE_B_AX_01_C.webp?v=4',
    deckImageCardUrl('ALT_CORE_B_AX_01_C', 'fr', true, 4),
    'community deck preview URL uses stable filename with ?v=4'
);
assertSame(
    rtrim(defined('COMMUNITY_CDN_URL') && trim((string)COMMUNITY_CDN_URL) !== '' ? (string)COMMUNITY_CDN_URL : CDN_URL, '/') . '/community/cards/en/FAN1/FAN_FAN1_B_LY_01_C.webp?v=2',
    deckImageCardUrl('FAN_FAN1_B_LY_01_C', 'en', false, 2),
    'FAN_ deck preview URL uses stable filename with ?v=2'
);
assertSame(
    rtrim(CDN_URL, '/') . '/cards/en/CORE/ALT_CORE_B_AX_01_C.webp',
    deckImageCardUrl('ALT_CORE_B_AX_01_C', 'en', false, 0),
    'official deck preview URL stays unversioned'
);
if (function_exists('deckUniqueArtUrls')) {
    $fanUniqueUrls = deckUniqueArtUrls('FAN_FAN1_B_LY_01_U_7', 'T1', ['imageVersion' => 3]);
    assertSame(1, count($fanUniqueUrls), 'FAN_ unique art emits single stable URL');
    assertTrue(str_ends_with($fanUniqueUrls[0] ?? '', '/community/cards/assets/FAN1/FAN_FAN1_B_LY_01_U.webp?v=3'), 'FAN_ unique art uses stable filename with ?v=3');
}
assertTrue(
    str_ends_with(deckImageHeroBannerUrl('FAN_FAN1_B_LY_01_C', false, 2), '/community/cards/hero/FAN_FAN1_B_LY_01_C_1.webp?v=2'),
    'FAN_ hero banner uses stable community path with ?v=2'
);

// ── PFA-009: deckImageLayout & GD helpers clamp positive dimensions ──
$crowded = array_fill(0, 4, ['count' => 100, 'minW' => 120]);
$layout = deckImageLayout($crowded, 10, 100, 80);
assertTrue($layout['w'] >= 1 && $layout['h'] >= 1, 'PFA-009: deckImageLayout clamps w/h >= 1 even when overcrowded');
if (function_exists('imagecreatetruecolor')) {
    $tiny = imagecreatetruecolor(1, 1);
    $thumb = deckImageThumb($tiny, 10, 10, 2, [0.05, 0.12, 0.9, 0.4]);
    assertTrue(imagesx($thumb) >= 1 && imagesy($thumb) >= 1, 'PFA-009: deckImageThumb handles 1x1 source without DivisionByZeroError');
    unset($tiny, $thumb);
}

// ── PFA-010: favorites normalization bounds & HTTP 500 error propagation ──
require_once dirname(__DIR__) . '/includes/favorites.php';
assertSame(100, strlen(cacFavNormalizeRef('ALT_' . str_repeat('A', 96))), 'PFA-010: 100-char ref accepted');
assertSame('', cacFavNormalizeRef('ALT_' . str_repeat('A', 97)), 'PFA-010: 101-char ref rejected');
assertSame('ABCDEFGH', cacFavNormalizeCode('abcdefgh', CAC_FAV_MAX_FACTION_LEN), 'PFA-010: 8-char faction accepted');
assertSame('', cacFavNormalizeCode('ABCDEFGHI', CAC_FAV_MAX_FACTION_LEN), 'PFA-010: 9-char faction rejected (VARCHAR(8))');
$favToggleSrc = (string)file_get_contents(dirname(__DIR__) . '/api/favorites-toggle.php');
assertTrue(str_contains($favToggleSrc, 'apiReply(500,'), 'PFA-010: favorites-toggle.php returns HTTP 500 on DB failure');
$favLibSrc = (string)file_get_contents(dirname(__DIR__) . '/includes/favorites.php');
assertTrue(str_contains($favLibSrc, "CASE WHEN faction  = ''"), 'PFA-010: cacFavBackfillMeta preserves non-empty columns');

// ── PFA-011: rebuilder/spa-hooks.php route_meta safely ignores array id ──
assertSame(null, ($rebHooks['route_meta'])('deck', '', ['id' => ['bad']], 'en'), 'PFA-011: rebuilder route_meta ignores array id on /pages/deck');
assertSame(null, ($rebHooks['route_meta'])('rebuilder', 'deck', ['id' => ['bad']], 'en'), 'PFA-011: rebuilder route_meta ignores array id on /pages/rebuilder/deck');

// ── PFA-004: features/.htaccess blocks non-public subdirectories & extensions ──
$featHt = (string)file_get_contents(dirname(__DIR__, 2) . '/.htaccess');
assertTrue(str_contains($featHt, 'tests|e2e|data|includes|inc|admin'), 'PFA-004: features/.htaccess blocks non-public subdirectories');
assertTrue(str_contains($featHt, 'md|sql|mjs'), 'PFA-004: features/.htaccess blocks .md/.sql/.mjs extensions');
assertTrue((str_contains($featHt, 'ENV:REDIRECT_STATUS') || str_contains($featHt, 'THE_REQUEST')) && str_contains($featHt, 'bga-json-download'), 'PFA-004: features/.htaccess blocks direct external bga-json-download.php');
