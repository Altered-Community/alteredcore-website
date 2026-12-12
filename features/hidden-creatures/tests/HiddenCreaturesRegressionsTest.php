<?php
// Regression tests for features/hidden-creatures (WPF-005).

require_once dirname(__DIR__) . '/inc/functions.php';

$existing = [
    'creatures' => ['cotton' => ['name_en' => 'Cotton']],
    'spots'     => ['home'   => ['creature' => 'cotton']],
];

// Edit-only admin submitting is_new=0 with a non-existent id MUST still require 'create'.
assertSame('create', hcRequiredAdminPermission('creature', 'brand-new', $existing), 'new creature id requires create permission');
assertSame('edit',   hcRequiredAdminPermission('creature', 'cotton', $existing),    'existing creature id requires edit permission');
assertSame('create', hcRequiredAdminPermission('spot', 'new-spot', $existing),      'new spot id requires create permission');
assertSame('edit',   hcRequiredAdminPermission('spot', 'home', $existing),          'existing spot id requires edit permission');
assertSame('delete', hcRequiredAdminPermission('creature-delete', 'cotton', $existing), 'creature-delete requires delete permission');
assertSame('delete', hcRequiredAdminPermission('spot-delete', 'home', $existing),       'spot-delete requires delete permission');
assertSame('none',   hcRequiredAdminPermission('unknown', 'home', $existing),           'unknown action denied');

// PFB-006: rate limiter & uniform 409 (hcSeen checked before hcSpotIds to prevent 404/409 oracle).
$hcRlDir = sys_get_temp_dir() . '/ac-hc-rl-' . bin2hex(random_bytes(4));
try {
    $t0 = 1700000000;
    assertSame(true, hcFindRateLimitAllow('ip:198.51.100.1', 2, 60, $hcRlDir, $t0), 'hc RL: 1st allowed');
    assertSame(true, hcFindRateLimitAllow('ip:198.51.100.1', 2, 60, $hcRlDir, $t0 + 1), 'hc RL: 2nd allowed');
    assertSame(false, hcFindRateLimitAllow('ip:198.51.100.1', 2, 60, $hcRlDir, $t0 + 2), 'hc RL: 3rd blocked');
    assertSame(true, hcFindRateLimitAllow('ip:198.51.100.1', 2, 60, $hcRlDir, $t0 + 61), 'hc RL: resets after window');
} finally {
    foreach (glob($hcRlDir . '/*') ?: [] as $f) @unlink($f);
    @rmdir($hcRlDir);
}

$findSrc = (string)file_get_contents(dirname(__DIR__) . '/api/find.php');
assertTrue(strpos($findSrc, 'hcSeen(') < strpos($findSrc, 'hcSpotIds('), 'PFB-006: find.php checks hcSeen() before hcSpotIds()');
assertTrue(!str_contains($findSrc, 'http_response_code(404)'), 'PFB-006: find.php does not leak 404 unknown_spot oracle');
assertTrue(str_contains($findSrc, 'hcFindRateLimitAllow('), 'PFB-006: find.php applies rate limiting');
