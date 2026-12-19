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
    reNominatimConsumeGlobalQuota(null, 10, 30, 1, true);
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

// ── PFB-002: Nominatim User-Agent, UTF-8 mb_strtolower key, separate negative cache & cross-request quota ──
assertSame('AlteredCore/1.0 (+https://altered.re)', RE_NOMINATIM_USER_AGENT, 'PFB-002: OSM-compliant Nominatim User-Agent');
$quotaFile = sys_get_temp_dir() . '/ac-re-rl-test-' . bin2hex(random_bytes(4)) . '.json';
try {
    $t0 = 1700000000;
    assertSame(true, reNominatimConsumeGlobalQuota('203.0.113.1', 2, 3, 1, false, $t0, $quotaFile), 'PFB-002: quota allows 1st call');
    assertSame(false, reNominatimConsumeGlobalQuota('203.0.113.2', 2, 3, 1, false, $t0, $quotaFile), 'PFB-002: quota enforces 1 req/s global spacing');
    assertSame(true, reNominatimConsumeGlobalQuota('203.0.113.1', 2, 3, 1, false, $t0 + 2, $quotaFile), 'PFB-002: quota allows 2nd call for same IP');
    assertSame(false, reNominatimConsumeGlobalQuota('203.0.113.1', 2, 3, 1, false, $t0 + 4, $quotaFile), 'PFB-002: quota blocks 3rd call exceeding per-IP cap');
    assertSame(true, reNominatimConsumeGlobalQuota('203.0.113.2', 2, 3, 1, false, $t0 + 6, $quotaFile), 'PFB-002: quota allows other IP under global cap');
    assertSame(false, reNominatimConsumeGlobalQuota('203.0.113.3', 2, 3, 1, false, $t0 + 8, $quotaFile), 'PFB-002: quota blocks exceeding global cap');
} finally {
    @unlink($quotaFile);
}

$posCityPath = reCityGeocodeCachePath();
$negCityPath = reCityGeocodeNegativeCachePath();
@unlink($posCityPath);
@unlink($negCityPath);
reNominatimConsumeGlobalQuota(null, 10, 30, 1, true);
reNominatimConsumeBudget(5, true);
$fullPos = [];
for ($i = 0; $i < 200; $i++) {
    $fullPos['city-' . $i] = ['exp' => time() + 86400, 'val' => ['lat' => 48.0, 'lon' => 2.0, 'display_name' => 'City ' . $i]];
}
reWriteExpiringTempCache($posCityPath, $fullPos, 200);
$nomUa = '';
$nomCalls = 0;
AcServiceClient::setDefault(new AcServiceClient(
    static function (AcHttpRequest $req) use (&$nomUa, &$nomCalls): AcHttpResponse {
        $nomCalls++;
        foreach ($req->headers as $h) {
            if (stripos($h, 'User-Agent:') === 0) $nomUa = $h;
        }
        if (str_contains($req->url, 'Orl') || str_contains($req->url, 'ORL')) {
            return new AcHttpResponse(200, json_encode([['lat' => '47.9', 'lon' => '1.9', 'display_name' => 'Orléans']]), '');
        }
        return new AcHttpResponse(200, '[]', '');
    }
));
try {
    // Negative lookup must stay cached even when positive cache is full (200 entries).
    assertSame(null, reGeocodeCity('UnknownVilleXYZ'), 'PFB-002: unknown city returns null');
    assertSame(1, $nomCalls, 'PFB-002: 1st unknown city triggers Nominatim');
    assertSame('User-Agent: AlteredCore/1.0 (+https://altered.re)', $nomUa, 'PFB-002: sends OSM-compliant User-Agent');
    assertSame(null, reGeocodeCity('unknownvillexyz'), 'PFB-002: 2nd unknown city hits separate negative cache');
    assertSame(1, $nomCalls, 'PFB-002: separate negative cache prevents repeat call despite 200 positive entries');
    assertSame(200, count(reReadExpiringTempCache($posCityPath)), 'PFB-002: positive cache unaffected by negative entry');

    // Accented UTF-8 case folding: Orléans == ORLÉANS.
    reNominatimConsumeGlobalQuota(null, 10, 30, 1, true);
    $c1 = reGeocodeCity('Orléans');
    assertTrue(is_array($c1) && abs($c1['lat'] - 47.9) < 0.01, 'PFB-002: Orléans geocoded');
    assertSame(2, $nomCalls, 'PFB-002: Orléans made 1 call');
    $c2 = reGeocodeCity('ORLÉANS');
    assertTrue(is_array($c2) && abs($c2['lat'] - 47.9) < 0.01, 'PFB-002: ORLÉANS hits UTF-8 cache');
    assertSame(2, $nomCalls, 'PFB-002: ORLÉANS did not repeat HTTP call');
} finally {
    AcServiceClient::setDefault(null);
    @unlink($posCityPath);
    @unlink($negCityPath);
    @unlink($posCityPath . '.lock');
    @unlink($negCityPath . '.lock');
    reNominatimConsumeGlobalQuota(null, 10, 30, 1, true);
    reNominatimConsumeBudget(5, true);
}

// ── PFB-003: BGA JSON non-scalar coercion & pre-write validation (scraped_at + list without tournaments) ──
$badTypesNorm = reNormalizeScrapedBgaTournament([
    'id'                => '888',
    'name'              => ['nested'],
    'series'            => ['nested'],
    'tournament_format' => ['nested'],
    'deck_format'       => ['nested'],
    'status'            => ['nested'],
]);
assertSame('', $badTypesNorm['name'], 'PFB-003: non-scalar name coerced to empty string');
assertSame(null, $badTypesNorm['deck_format'], 'PFB-003: non-scalar deck_format coerced to null');
assertSame('', reBgaDeckFormatLabel(['nested']), 'PFB-003: reBgaDeckFormatLabel handles array without TypeError');

$tmpBgaDir = rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'ac-re-bga-' . bin2hex(random_bytes(4));
$bgaPath   = $tmpBgaDir . DIRECTORY_SEPARATOR . 'bga-tournaments.json';
@mkdir($tmpBgaDir, 0755, true);
$bgaSeed   = json_encode(['scraped_at' => '2026-01-01', 'tournaments' => [['id' => '999', 'name' => 'Seed']]], JSON_PRETTY_PRINT);
file_put_contents($bgaPath, $bgaSeed);
try {
    // Corrupt non-scalar field rejected BEFORE modifying disk.
    $corrupt = json_encode([
        'scraped_at'  => '2026-12-06',
        'tournaments' => [['id' => '1', 'name' => 'Ok', 'deck_format' => ['bad' => true]]],
    ]);
    $corruptRes = reSaveBgaTournamentsJsonFile((string)$corrupt, $bgaPath);
    assertSame(false, $corruptRes['ok'], 'PFB-003: rejects non-scalar deck_format before writing');
    assertSame($bgaSeed, file_get_contents($bgaPath), 'PFB-003: disk file untouched after rejected upload');

    // scraped_at + list (without tournaments) succeeds and canonicalizes to tournaments.
    $listPayload = json_encode([
        'scraped_at' => '2026-12-06',
        'timezone'   => 'America/New_York',
        'list'       => [['id' => '42', 'name' => 'List Cup', 'series' => 'S', 'deck_format' => 'Standard']],
    ]);
    $listRes = reSaveBgaTournamentsJsonFile((string)$listPayload, $bgaPath);
    assertSame(['ok' => true, 'count' => 1], $listRes, 'PFB-003: scraped_at + list succeeds without count(null) TypeError');
    $savedDoc = json_decode((string)file_get_contents($bgaPath), true);
    assertSame(1, count($savedDoc['tournaments'] ?? []), 'PFB-003: list canonicalized into top-level tournaments');

    // PFB-011: reSaveBgaScrapedData preserves existing root `timezone` instead of injecting `datetime_timezone`.
    $tzRes = reSaveBgaScrapedData(['timezone' => 'UTC', 'tournaments' => [['id' => '42', 'name' => 'UTC Cup']]], $bgaPath);
    assertSame(true, $tzRes['ok'], 'PFB-011: reSaveBgaScrapedData succeeds');
    $tzDoc = json_decode((string)file_get_contents($bgaPath), true);
    assertSame('UTC', $tzDoc['timezone'] ?? null, 'PFB-011: root timezone preserved');
    assertTrue(!isset($tzDoc['datetime_timezone']), 'PFB-011: does not overwrite root timezone with datetime_timezone');
} finally {
    @unlink($bgaPath);
    @rmdir($tmpBgaDir);
}

// ── PFB-012: reFormatDate does not shift hours into server default timezone ──
$prevTz = date_default_timezone_get();
try {
    date_default_timezone_set('America/New_York');
    $fmtNy = reFormatDate('2026-07-15T18:30:00+00:00', 'fr');
    date_default_timezone_set('Asia/Tokyo');
    $fmtTk = reFormatDate('2026-07-15T18:30:00+00:00', 'fr');
    assertSame($fmtNy, $fmtTk, 'PFB-012: reFormatDate uses source offset timezone regardless of server default TZ');
    assertTrue(str_contains($fmtNy, '18:30'), 'PFB-012: reFormatDate preserves 18:30 local venue time');
} finally {
    date_default_timezone_set($prevTz);
}

// ── PFB-013: reMapScrapedBgaStatus classifies finished/cancelled as finished, not future ──
foreach (['Finished', 'Completed', 'Ended', 'Terminé', 'Cancelled', 'Annulé'] as $doneLabel) {
    assertSame('finished', reMapScrapedBgaStatus($doneLabel)['status'], "PFB-013: {$doneLabel} maps to finished");
}
assertSame('register', reMapScrapedBgaStatus('Open to registrations')['status'], 'PFB-013: registration stays register');
assertSame('progress', reMapScrapedBgaStatus('In progress')['status'], 'PFB-013: in progress stays progress');
assertSame('future', reMapScrapedBgaStatus('Scheduled')['status'], 'PFB-013: scheduled stays future');

// ── PFB-004 & nosniff static contract checks ──
$evSettingsSrc = (string)file_get_contents(dirname(__DIR__) . '/admin/settings.php');
assertSame(0, preg_match('/onsubmit="return confirm\(<\?=\s*json_encode\(/', $evSettingsSrc), 'PFB-004: no unescaped json_encode() in onsubmit confirm()');
assertSame(3, preg_match_all('/onsubmit="return confirm\(<\?=\s*h\(json_encode\(/', $evSettingsSrc), 'PFB-004: all 3 onsubmit confirm() dialogs wrap json_encode() in h()');
$dlSrc = (string)file_get_contents(dirname(__DIR__) . '/pages/bga-json-download.php');
assertTrue(str_contains($dlSrc, 'X-Content-Type-Options: nosniff'), 'PFB-027: bga-json-download.php sends X-Content-Type-Options: nosniff');
