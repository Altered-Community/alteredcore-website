<?php
// Regression guardrails for admin "View as..." group preview.
//
// Background: adminGetUserGroup() used to check saIsPreviewingGroup() -> canPreviewGroups()
// -> adminGetUserGroup() while its static $loaded flag was already true, so Keycloak admins
// with can_preview=1 always got their real group cached instead of the previewed group.
// Keeping real-group lookups (adminGetRealUserGroup) strictly separate from effective/previewed
// group lookups (adminGetUserGroup) prevents that recursion and guarantees that previewing a
// group without can_access_admin or can_preview never locks the user out of /admin or "Exit".

$root = dirname(__DIR__);
$functionsSrc = (string)file_get_contents($root . '/includes/functions.php');
$headerSrc    = (string)file_get_contents($root . '/admin/includes/header.php');
$footerSrc    = (string)file_get_contents($root . '/admin/includes/footer.php');

$extractFunctionBody = static function (string $src, string $fnName): ?string {
    $tokens = token_get_all($src);
    $n = count($tokens);
    for ($i = 0; $i < $n; $i++) {
        if (!is_array($tokens[$i]) || $tokens[$i][0] !== T_FUNCTION) {
            continue;
        }
        $j = $i + 1;
        while ($j < $n && is_array($tokens[$j]) && $tokens[$j][0] === T_WHITESPACE) {
            $j++;
        }
        if ($j >= $n || !is_array($tokens[$j]) || $tokens[$j][0] !== T_STRING || $tokens[$j][1] !== $fnName) {
            continue;
        }
        while ($j < $n && $tokens[$j] !== '{') {
            $j++;
        }
        if ($j >= $n) {
            return null;
        }
        $depth = 0;
        $body  = '';
        for ($k = $j; $k < $n; $k++) {
            $tok = $tokens[$k];
            $text = is_array($tok) ? $tok[1] : $tok;
            if ($text === '{') {
                $depth++;
            } elseif ($text === '}') {
                $depth--;
                $body .= $text;
                if ($depth === 0) {
                    return $body;
                }
                continue;
            }
            $body .= $text;
        }
    }
    return null;
};

// 1. adminGetRealUserGroup must exist and never recurse into preview helpers
$realGroupBody = $extractFunctionBody($functionsSrc, 'adminGetRealUserGroup');
assertTrue($realGroupBody !== null, 'adminGetRealUserGroup() exists in includes/functions.php');
assertSame(false, str_contains((string)$realGroupBody, 'saIsPreviewingGroup'), 'adminGetRealUserGroup() does not call saIsPreviewingGroup()');
assertSame(false, str_contains((string)$realGroupBody, 'canPreviewGroups'), 'adminGetRealUserGroup() does not call canPreviewGroups()');
assertSame(false, str_contains((string)$realGroupBody, 'sa_preview_group_id'), 'adminGetRealUserGroup() ignores sa_preview_group_id');

// 2. canPreviewGroups, requireAdmin, and canViewAdminPanel must read the real group
foreach (['canPreviewGroups', 'requireAdmin', 'canViewAdminPanel'] as $fn) {
    $body = $extractFunctionBody($functionsSrc, $fn);
    assertTrue($body !== null, "{$fn}() exists in includes/functions.php");
    assertTrue(str_contains((string)$body, 'adminGetRealUserGroup('), "{$fn}() reads adminGetRealUserGroup()");
    assertSame(false, str_contains((string)$body, 'adminGetUserGroup('), "{$fn}() does not read previewed adminGetUserGroup()");
}

// 3. adminGetUserGroup must resolve previewed group first and delegate non-preview to adminGetRealUserGroup
$effGroupBody = $extractFunctionBody($functionsSrc, 'adminGetUserGroup');
assertTrue($effGroupBody !== null, 'adminGetUserGroup() exists in includes/functions.php');
assertTrue(str_contains((string)$effGroupBody, 'saIsPreviewingGroup('), 'adminGetUserGroup() checks saIsPreviewingGroup()');
assertTrue(str_contains((string)$effGroupBody, 'adminGetRealUserGroup('), 'adminGetUserGroup() delegates non-preview to adminGetRealUserGroup()');

// 4. Sidebar "View as..." select auto-submits on change and keeps user's real group badge
assertTrue(str_contains($headerSrc, 'id="saPreviewSelect"'), 'admin/includes/header.php exposes #saPreviewSelect');
assertTrue(str_contains($headerSrc, 'adminGetRealUserGroup()'), 'admin/includes/header.php uses adminGetRealUserGroup() for user badge');
assertTrue(str_contains($footerSrc, "getElementById('saPreviewSelect')"), 'admin/includes/footer.php attaches change listener to #saPreviewSelect');
assertTrue(str_contains($footerSrc, 'sel.form.submit()'), 'admin/includes/footer.php auto-submits preview form on change');
