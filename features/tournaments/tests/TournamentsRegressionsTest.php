<?php
// Regression tests for features/tournaments (WPF-003, WPF-004, WPF-006, WPF-007, WPF-019, WPF-023#2, WPF-026#1).

$GLOBALS['__tr_test_settings'] = [];
if (!function_exists('getSetting')) {
    function getSetting(string $key, string $default = ''): string
    {
        return array_key_exists($key, $GLOBALS['__tr_test_settings'])
            ? (string)$GLOBALS['__tr_test_settings'][$key]
            : $default;
    }
}
if (!function_exists('saveSetting')) {
    function saveSetting(string $key, string $value): void
    {
        $GLOBALS['__tr_test_settings'][$key] = $value;
    }
}

require_once dirname(__DIR__, 3) . '/includes/service-client.php';
require_once dirname(__DIR__) . '/inc/functions.php';

// ── WPF-003: trValidateApiUrl blocks SSRF vectors ──
$publicResolver  = static fn(string $h): array => ['93.184.216.34'];
$privateResolver = static fn(string $h): array => ['169.254.169.254'];

assertSame(['ok' => true, 'url' => ''], trValidateApiUrl('', $publicResolver), 'empty API URL allowed to clear setting');
assertSame(
    ['ok' => true, 'url' => 'https://gameapi.example.com'],
    trValidateApiUrl('  https://gameapi.example.com/  ', $publicResolver),
    'valid https public URL normalized without trailing slash'
);
assertSame(false, trValidateApiUrl('http://gameapi.example.com', $publicResolver)['ok'], 'rejects plain http:// in admin DB setting');
assertSame(false, trValidateApiUrl('file:///etc/passwd', $publicResolver)['ok'], 'rejects file:// scheme');
assertSame(false, trValidateApiUrl('https://user:pass@gameapi.example.com', $publicResolver)['ok'], 'rejects URL credentials');
assertSame(false, trValidateApiUrl('https://gameapi.example.com?x=1', $publicResolver)['ok'], 'rejects query string');
assertSame(false, trValidateApiUrl('https://localhost', $publicResolver)['ok'], 'rejects localhost');
assertSame(false, trValidateApiUrl('https://svc.internal', $publicResolver)['ok'], 'rejects .internal hostname');
assertSame(false, trValidateApiUrl('https://127.0.0.1', $publicResolver)['ok'], 'rejects loopback IPv4');
assertSame(false, trValidateApiUrl('https://169.254.169.254', $publicResolver)['ok'], 'rejects cloud metadata IP');
assertSame(false, trValidateApiUrl('https://10.0.0.1', $publicResolver)['ok'], 'rejects RFC 1918 10/8');
assertSame(false, trValidateApiUrl('https://100.64.0.1', $publicResolver)['ok'], 'rejects RFC 6598 CGNAT');
assertSame(false, trValidateApiUrl('https://[::1]', $publicResolver)['ok'], 'rejects IPv6 loopback');
assertSame(false, trValidateApiUrl('https://[::ffff:127.0.0.1]', $publicResolver)['ok'], 'rejects IPv4-mapped loopback');
assertSame(false, trValidateApiUrl('https://evil.example.com', $privateResolver)['ok'], 'rejects hostname resolving to metadata IP');
assertSame(false, trValidateApiUrl('https://unresolved.example.com', static fn(string $h): array => [])['ok'], 'PFB-001: fails closed when DNS resolves to empty array');
assertSame(false, trValidateApiUrl('https://localhost.', $publicResolver)['ok'], 'PFB-001: rejects FQDN trailing-dot localhost.');
assertSame(false, trValidateApiUrl('https://svc.internal.', $publicResolver)['ok'], 'PFB-001: rejects FQDN trailing-dot .internal.');
assertSame(false, trValidateApiUrl('https://host.local.', $publicResolver)['ok'], 'PFB-001: rejects FQDN trailing-dot .local.');
$outIps = null;
assertSame(true, trValidateApiUrl('https://gameapi.example.com', $publicResolver, $outIps)['ok'], 'PFB-001: populates resolvedIps on valid public URL');
assertSame(['93.184.216.34'], $outIps, 'PFB-001: resolvedIps contains validated public IP');

// ── WPF-023#2: trGetApiUrl trims trailing slash ──
$GLOBALS['__tr_test_settings']['tr_api_url'] = 'https://gameapi.example.com///';
assertSame('https://gameapi.example.com', trGetApiUrl(), 'trGetApiUrl trims trailing slashes');

// ── WPF-006: trIsValidPathId rejects traversal segments ──
assertSame(true,  trIsValidPathId('566604'), 'numeric tournament id valid');
assertSame(true,  trIsValidPathId('abc_123-XYZ'), 'alphanumeric id with _ and - valid');
assertSame(false, trIsValidPathId(''), 'empty id rejected');
assertSame(false, trIsValidPathId('.'), 'dot id rejected');
assertSame(false, trIsValidPathId('..'), 'dot-dot traversal rejected');
assertSame(false, trIsValidPathId('../admin'), 'slash traversal rejected');
assertSame(false, trIsValidPathId(str_repeat('a', 65)), 'over-length id rejected');

// ── WPF-003 (followLocation=false), WPF-006 (no HTTP on bad ID), WPF-007 (no raw curlError) ──
$capturedReq = null;
$callCount   = 0;
$nextResp    = new AcHttpResponse(0, '', '', 'Failed to connect to 10.0.4.12 port 8080: Connection refused');
AcServiceClient::setDefault(new AcServiceClient(
    static function (AcHttpRequest $req) use (&$capturedReq, &$callCount, &$nextResp): AcHttpResponse {
        $capturedReq = $req;
        $callCount++;
        return $nextResp;
    },
    static fn(int $uid, bool $force): ?string => 'fake-kc-token'
));
try {
    trSetHostResolver($publicResolver);
    $badPlayers = trFetchLiveTournamentPlayers('..', 1);
    assertSame(false, $badPlayers['ok'], 'trFetchLiveTournamentPlayers rejects ..');
    assertSame(400, $badPlayers['status'], 'trFetchLiveTournamentPlayers returns 400 on ..');
    assertSame(0, $callCount, 'no HTTP call issued for traversal tournament id');

    $GLOBALS['__tr_test_settings']['tr_api_key'] = 'secret-adj-key';
    $badAdj = trSubmitAdjustment('123', '..', 1, 0, 'fix');
    assertSame(false, $badAdj['ok'], 'trSubmitAdjustment rejects .. player id');
    assertSame(0, $callCount, 'no HTTP call issued for traversal player id');

    // PFB-001: runtime revalidation blocks DB URLs when DNS fails closed or resolves private.
    trSetHostResolver(static fn(string $h): array => []);
    $blockedGet = trGameApiGet('/api/tournaments', 1);
    assertSame(false, $blockedGet['ok'], 'PFB-001: trGameApiGet fails closed when DNS returns empty');
    assertSame(0, $callCount, 'PFB-001: zero HTTP calls made on unresolvable DB URL');
    $blockedPost = trSubmitAdjustment('123', '456', 1, 0, 'fix');
    assertSame(false, $blockedPost['ok'], 'PFB-001: trSubmitAdjustment fails closed when DNS returns empty');
    assertSame(0, $callCount, 'PFB-001: zero HTTP calls made on adjustment with unresolvable DB URL');

    trSetHostResolver($publicResolver);
    $errGet = trGameApiGet('/api/tournaments', 1);
    assertSame(false, $errGet['ok'], 'trGameApiGet returns ok=false on curlError');
    assertSame(false, $capturedReq->followLocation, 'trGameApiGet disables followLocation to prevent token exfil via redirect');
    assertSame('GameApi is currently unreachable.', $errGet['error'], 'trGameApiGet hides raw curlError from callers');
    assertTrue(strpos((string)$errGet['error'], '10.0.4.12') === false, 'internal IP not leaked in error');

    $errPost = trSubmitAdjustment('123', '456', 1, 0, 'fix');
    assertSame('GameApi is currently unreachable.', $errPost['error'], 'trSubmitAdjustment hides raw curlError');
} finally {
    trSetHostResolver(null);
    AcServiceClient::setDefault(null);
}

// PFB-001: admin/settings.php clears stored DB API key whenever tr_api_url changes without a new key.
$trSettingsSrc = (string)file_get_contents(dirname(__DIR__) . '/admin/settings.php');
assertTrue(str_contains($trSettingsSrc, '$urlChanged') && str_contains($trSettingsSrc, "elseif (\$urlChanged)"), 'PFB-001: tournaments settings clears tr_api_key when tr_api_url changes');

// ── WPF-019: trFormatApiDate avoids TypeError and 1970-01-01 ──
assertSame('2026-06-08', trFormatApiDate('2026-06-08T19:00:00Z', 'Y-m-d'), 'valid ISO date formatted');
assertSame('08/06/2026', trFormatApiDate('2026-06-08T19:00:00Z', 'd/m/Y'), 'valid ISO date formatted for fr');
assertSame(null, trFormatApiDate('not-a-date', 'Y-m-d'), 'invalid date returns null instead of 1970-01-01 or TypeError');
assertSame(null, trFormatApiDate('', 'Y-m-d'), 'empty date returns null');
assertSame(null, trFormatApiDate(null, 'Y-m-d'), 'null date returns null');
assertSame(null, trFormatApiDate(['bad'], 'Y-m-d'), 'array date returns null');

// ── WPF-004: local-auth mode check ──
assertSame(false, trIsKeycloakMode(), 'trIsKeycloakMode is false when KC_URL is unset');
