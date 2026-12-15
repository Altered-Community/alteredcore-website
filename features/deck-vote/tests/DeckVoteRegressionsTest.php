<?php
// Regression tests for features/deck-vote (PFB-001, PFB-005, PFB-007).

$GLOBALS['__dcv_test_settings'] = [];
if (!function_exists('getSetting')) {
    function getSetting(string $key, string $default = ''): string
    {
        return array_key_exists($key, $GLOBALS['__dcv_test_settings'])
            ? (string)$GLOBALS['__dcv_test_settings'][$key]
            : $default;
    }
}

require_once dirname(__DIR__) . '/inc/functions.php';

// ── PFB-005: dcvState() fails closed when both bounds are unset or invalid ──
$GLOBALS['__dcv_test_settings'] = ['dcv_opens_at' => '', 'dcv_closes_at' => ''];
assertSame('closed', dcvState(), 'PFB-005: dcvState() returns closed when both bounds are empty');

$GLOBALS['__dcv_test_settings'] = ['dcv_opens_at' => 'not-a-date', 'dcv_closes_at' => 'also-bad'];
assertSame('closed', dcvState(), 'PFB-005: dcvState() returns closed when both bounds are invalid');

$GLOBALS['__dcv_test_settings'] = ['dcv_opens_at' => '2000-01-01 00:00:00', 'dcv_closes_at' => '2099-12-31 23:59:59'];
assertSame('open', dcvState(), 'PFB-005: dcvState() returns open inside valid window');

$GLOBALS['__dcv_test_settings'] = ['dcv_opens_at' => '2099-01-01 00:00:00', 'dcv_closes_at' => '2099-12-31 23:59:59'];
assertSame('before', dcvState(), 'PFB-005: dcvState() returns before future window');

$GLOBALS['__dcv_test_settings'] = ['dcv_opens_at' => '2000-01-01 00:00:00', 'dcv_closes_at' => '2001-01-01 00:00:00'];
assertSame('closed', dcvState(), 'PFB-005: dcvState() returns closed after past window');

// ── PFB-005: per-user/IP sliding-window rate limiter ──
$rlDir = sys_get_temp_dir() . '/ac-dcv-rl-' . bin2hex(random_bytes(4));
try {
    $t0 = 1700000000;
    assertSame(true, dcvVoteRateLimitAllow(42, '203.0.113.5', 2, 60, $rlDir, $t0), 'dcv RL: 1st vote allowed');
    assertSame(true, dcvVoteRateLimitAllow(42, '203.0.113.5', 2, 60, $rlDir, $t0 + 1), 'dcv RL: 2nd vote allowed');
    assertSame(false, dcvVoteRateLimitAllow(42, '203.0.113.5', 2, 60, $rlDir, $t0 + 2), 'dcv RL: 3rd vote blocked');
    assertSame(true, dcvVoteRateLimitAllow(43, '203.0.113.5', 2, 60, $rlDir, $t0 + 2), 'dcv RL: other user unaffected');
    assertSame(true, dcvVoteRateLimitAllow(42, '203.0.113.5', 2, 60, $rlDir, $t0 + 61), 'dcv RL: allowed after window expires');
} finally {
    foreach (glob($rlDir . '/*') ?: [] as $f) @unlink($f);
    @rmdir($rlDir);
}

// ── PFB-001: dcvDecksApiUrl validates DB setting (fail-closed) ──
$pubResolver  = static fn(string $h): array => ['93.184.216.34'];
$privResolver = static fn(string $h): array => ['169.254.169.254'];
$emptyResolver = static fn(string $h): array => [];
assertSame(true, dcvIsValidPublicApiUrl('https://decks.example.com', $pubResolver), 'PFB-001: accepts valid public https URL');
assertSame(false, dcvIsValidPublicApiUrl('http://decks.example.com', $pubResolver), 'PFB-001: rejects plain http URL');
assertSame(false, dcvIsValidPublicApiUrl('https://localhost.', $pubResolver), 'PFB-001: rejects trailing-dot localhost.');
assertSame(false, dcvIsValidPublicApiUrl('https://meta.example.com', $privResolver), 'PFB-001: rejects private/metadata IP');
assertSame(false, dcvIsValidPublicApiUrl('https://none.example.com', $emptyResolver), 'PFB-001: fails closed on empty DNS');

if (!defined('DECKS_API_URL') || DECKS_API_URL === '') {
    $GLOBALS['__dcv_test_settings']['dcv_decks_api_url'] = 'http://127.0.0.1:8080';
    assertSame('https://decks.alteredcore.org', dcvDecksApiUrl($pubResolver), 'PFB-001: unsafe DB URL falls back to default');
    $GLOBALS['__dcv_test_settings']['dcv_decks_api_url'] = 'https://decks.example.com/';
    assertSame('https://decks.example.com', dcvDecksApiUrl($pubResolver), 'PFB-001: valid DB URL used & trimmed');
    assertSame('https://decks.alteredcore.org', dcvDecksApiUrl($emptyResolver), 'PFB-001: unresolvable DB URL falls back to default');
}

// ── PFB-005 / PFB-007 static checks ──
$voteSrc = (string)file_get_contents(dirname(__DIR__) . '/api/vote.php');
assertTrue(str_contains($voteSrc, 'dcvVoteRateLimitAllow('), 'PFB-005: vote.php applies rate limiting');
assertTrue(str_contains($voteSrc, 'is_bool('), 'PFB-017: vote.php strictly checks boolean frustrating flag');
assertTrue(str_contains(dcvRefreshBackoffPath(), dcvTempScopeHash()), 'PFB-007: backoff marker is instance-scoped');
