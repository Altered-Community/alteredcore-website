<?php
// Regression tests for features/events/inc/functions.php (WPF-001, WPF-008, WPF-010, WPF-014, WPF-016, WPF-017, WPF-026).

$GLOBALS['__re_test_settings'] = [];
if (!function_exists('getSetting')) {
    function getSetting(string $key, string $default = ''): string
    {
        return array_key_exists($key, $GLOBALS['__re_test_settings'])
            ? (string)$GLOBALS['__re_test_settings'][$key]
            : $default;
    }
}
if (!function_exists('saveSetting')) {
    function saveSetting(string $key, string $value): void
    {
        $GLOBALS['__re_test_settings'][$key] = $value;
    }
}

require_once dirname(__DIR__) . '/inc/functions.php';

// ── WPF-001: reParseScrapedAllowUndo accepts mixed without TypeError and preserves bool false ──
assertSame(true,  reParseScrapedAllowUndo(true),  'allow_undo: bool true -> true');
assertSame(false, reParseScrapedAllowUndo(false), 'allow_undo: bool false -> false');
assertSame(null,  reParseScrapedAllowUndo(null),  'allow_undo: null -> null');
assertSame(null,  reParseScrapedAllowUndo(''),    'allow_undo: empty string -> null');
assertSame(true,  reParseScrapedAllowUndo('true'), 'allow_undo: "true" -> true');
assertSame(false, reParseScrapedAllowUndo('FALSE'), 'allow_undo: "FALSE" -> false');
assertSame(true,  reParseScrapedAllowUndo('yes'), 'allow_undo: "yes" -> true');
assertSame(false, reParseScrapedAllowUndo('no'),  'allow_undo: "no" -> false');
assertSame(true,  reParseScrapedAllowUndo(1),     'allow_undo: int 1 -> true');
assertSame(false, reParseScrapedAllowUndo(0),     'allow_undo: int 0 -> false');
assertSame(null,  reParseScrapedAllowUndo('player preference'), 'allow_undo: "player preference" -> null');
assertSame(null,  reParseScrapedAllowUndo(['nested']), 'allow_undo: array -> null');

$omittedRow = reNormalizeScrapedBgaTournament([
    'id'                => '999001',
    'name'              => 'Omitted Undo Cup',
    'series'            => 'Test',
    'start_datetime'    => '2026-07-01T18:00',
    'tournament_format' => 'Swiss System',
]);
assertSame(null, $omittedRow['allow_undo'], 'scraped row omitting allow_undo yields null without TypeError');

$legacyNullRow = reNormalizeBgaTournament(['id' => 42, 'name' => 'Legacy', 'allow_undo' => null]);
assertSame(null, $legacyNullRow['allow_undo'], 'legacy row with null allow_undo stays null');
$legacyFalseRow = reNormalizeBgaTournament(['id' => 43, 'name' => 'Legacy', 'allow_undo' => false]);
assertSame(false, $legacyFalseRow['allow_undo'], 'legacy row with false allow_undo stays false');

// Committed bga-tournaments.json: verify all 13 rows parse cleanly and preserve all 9 allow_undo=false rows.
$rawBga = json_decode((string)file_get_contents(dirname(__DIR__) . '/data/bga-tournaments.json'), true);
assertTrue(is_array($rawBga) && count($rawBga['tournaments'] ?? []) === 13, 'committed bga-tournaments.json has 13 rows');
$falseCount = 0;
foreach ($rawBga['tournaments'] as $row) {
    $norm = reNormalizeScrapedBgaTournament($row);
    if ($norm['allow_undo'] === false) {
        $falseCount++;
    }
}
assertSame(9, $falseCount, 'committed bga-tournaments.json preserves all 9 allow_undo=false rows');

// ── WPF-010: URL scheme validation in BGA normalization ──
assertSame(
    'https://boardgamearena.com/tournament?id=555',
    reSanitizeHttpUrl('https://boardgamearena.com/tournament?id=555', 'https://fallback.test'),
    'reSanitizeHttpUrl accepts valid https URL'
);
assertSame(
    'https://fallback.test',
    reSanitizeHttpUrl('javascript:alert(1)', 'https://fallback.test'),
    'reSanitizeHttpUrl rejects javascript: URL'
);
assertSame(
    'https://fallback.test',
    reSanitizeHttpUrl('data:text/html,<svg/onload=alert(1)>', 'https://fallback.test'),
    'reSanitizeHttpUrl rejects data: URL'
);
assertSame(
    'https://fallback.test',
    reSanitizeHttpUrl('https://bad host/path', 'https://fallback.test'),
    'reSanitizeHttpUrl rejects whitespace in URL'
);
$xssScraped = reNormalizeScrapedBgaTournament([
    'id'     => '12345',
    'series' => 'Test',
    'url'    => 'javascript:alert(1)',
]);
assertSame(RE_BGA_TOURNAMENT_BASE_URL . '12345', $xssScraped['url'], 'scraped normalization falls back on javascript: URL');
$xssLegacy = reNormalizeBgaTournament(['id' => 67890, 'url' => 'javascript:void(0)']);
assertSame(RE_BGA_TOURNAMENT_BASE_URL . '67890', $xssLegacy['url'], 'legacy normalization falls back on javascript: URL');

// ── WPF-008 & WPF-014: reApiRequest override doesn't mutate saved key; reSearchTournaments flags error ──
$GLOBALS['__re_test_settings']['re_api_key'] = 'saved_prod_key';
$seenHeaders = [];
$nextStatus  = 200;
$nextBody    = '{"tournaments":[],"total":0,"limit":50,"offset":0}';
AcServiceClient::setDefault(new AcServiceClient(
    static function (AcHttpRequest $req) use (&$seenHeaders, &$nextStatus, &$nextBody): AcHttpResponse {
        $seenHeaders = $req->headers;
        return new AcHttpResponse($nextStatus, $nextBody, '');
    }
));
try {
    $res = reApiRequest('tournaments/upcoming', ['limit' => 1], false, 'temp_test_key');
    assertTrue(is_array($res), 'reApiRequest override succeeds on 200');
    assertTrue(in_array('X-API-Key: temp_test_key', $seenHeaders, true), 'reApiRequest sends override API key');
    assertSame('saved_prod_key', reGetApiKey(), 'reApiRequest override does not overwrite saved API key');

    $okEmpty = reSearchTournaments(['limit' => 10]);
    assertTrue(empty($okEmpty['error']), 'reSearchTournaments omits error on HTTP 200 empty results');

    $nextStatus = 502;
    $nextBody   = '';
    $failed = reSearchTournaments(['limit' => 10]);
    assertSame(true, $failed['error'] ?? false, 'reSearchTournaments sets error=true on upstream failure');

    // ── WPF-017: Nominatim negative cache avoids repeat HTTP calls for failed venue ──
    $negPath = rePhysTzNegativeCachePath();
    @unlink($negPath);
    reNominatimConsumeBudget(5, true);
    $httpCalls = 0;
    AcServiceClient::setDefault(new AcServiceClient(
        static function (AcHttpRequest $req) use (&$httpCalls): AcHttpResponse {
            $httpCalls++;
            return new AcHttpResponse(200, '[]', '');
        }
    ));
    $unknownVenue = 'Nonexistent Test Venue ' . bin2hex(random_bytes(4));
    assertSame('UTC', rePhysLocationTimezone($unknownVenue), 'failed venue geocode falls back to UTC');
    assertSame(1, $httpCalls, 'first failed lookup issues 1 HTTP call');
    assertSame('UTC', rePhysLocationTimezone($unknownVenue), 'second failed lookup returns UTC from negative cache');
    assertSame(1, $httpCalls, 'negative cache suppresses repeat HTTP call');
    @unlink($negPath);

    // Budget cap stops outbound calls after 5 lookups.
    reNominatimConsumeBudget(5, true);
    for ($i = 0; $i < 5; $i++) {
        assertSame(true, reNominatimConsumeBudget(5), "nominatim budget allows call {$i}");
    }
    assertSame(false, reNominatimConsumeBudget(5), 'nominatim budget blocks 6th call');
    reNominatimConsumeBudget(5, true);
} finally {
    AcServiceClient::setDefault(null);
}

// ── WPF-016: reWriteFileAtomic leaves no stray .tmp files ──
$tmpDir  = rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'ac-re-atomic-' . bin2hex(random_bytes(4));
$tmpFile = $tmpDir . DIRECTORY_SEPARATOR . 'sample.json';
assertSame(true, reWriteFileAtomic($tmpFile, '{"ok":true}'), 'reWriteFileAtomic succeeds');
assertSame('{"ok":true}', file_get_contents($tmpFile), 'reWriteFileAtomic writes exact contents');
assertSame([], glob($tmpDir . DIRECTORY_SEPARATOR . '*.tmp') ?: [], 'reWriteFileAtomic leaves no .tmp file');
@unlink($tmpFile);
@rmdir($tmpDir);

// ── WPF-026#4: reResolveBgaDatetimeSourceTz reads datetime_timezone, timezone, and rejects invalid TZ ──
assertSame('America/New_York', reResolveBgaDatetimeSourceTz(['datetime_timezone' => 'America/New_York', 'timezone' => 'Europe/Berlin']), 'prefers datetime_timezone over timezone');
assertSame('Europe/Berlin', reResolveBgaDatetimeSourceTz(['timezone' => 'Europe/Berlin']), 'falls back to timezone key (matches bga-tournaments.json)');
assertSame(RE_BGA_DATETIME_SOURCE_TZ, reResolveBgaDatetimeSourceTz(['timezone' => 'Mars/Olympus']), 'rejects invalid IANA timezone');
