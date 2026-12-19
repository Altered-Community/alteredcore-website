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
            if (
                $tok === '{'
                || (is_array($tok) && ($tok[0] === T_CURLY_OPEN || $tok[0] === T_DOLLAR_OPEN_CURLY_BRACES))
            ) {
                $depth++;
            } elseif ($tok === '}') {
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

// 5. adminSetSection / adminCurrentSection share state and preview clamping prevents escalation
// Evaluate the 4 pure functions in an isolated namespace so tests/run.php does not load includes/functions.php -> db.php.
$extractFullFunction = static function (string $src, string $fnName): ?string {
    $tokens = token_get_all($src);
    $n = count($tokens);
    for ($i = 0; $i < $n; $i++) {
        if (!is_array($tokens[$i]) || $tokens[$i][0] !== T_FUNCTION) {
            continue;
        }
        $j = $i + 1;
        while ($j < $n && (is_array($tokens[$j]) && $tokens[$j][0] === T_WHITESPACE || $tokens[$j] === '&')) {
            $j++;
        }
        if ($j >= $n || !is_array($tokens[$j]) || $tokens[$j][0] !== T_STRING || $tokens[$j][1] !== $fnName) {
            continue;
        }
        $out = '';
        $k = $i;
        while ($k < $n && $tokens[$k] !== '{') {
            $out .= is_array($tokens[$k]) ? $tokens[$k][1] : $tokens[$k];
            $k++;
        }
        if ($k >= $n) {
            return null;
        }
        $depth = 0;
        for (; $k < $n; $k++) {
            $tok = $tokens[$k];
            $text = is_array($tok) ? $tok[1] : $tok;
            $out .= $text;
            if (
                $tok === '{'
                || (is_array($tok) && ($tok[0] === T_CURLY_OPEN || $tok[0] === T_DOLLAR_OPEN_CURLY_BRACES))
            ) {
                $depth++;
            } elseif ($tok === '}') {
                $depth--;
                if ($depth === 0) {
                    return $out;
                }
            }
        }
        return null;
    }
    return null;
};

$pureFns = [];
foreach (['_adminSectionState', 'adminSetSection', 'adminCurrentSection', 'adminClampPreviewGroup'] as $fn) {
    $def = $extractFullFunction($functionsSrc, $fn);
    assertTrue($def !== null, "{$fn}() exists in includes/functions.php");
    $pureFns[] = $def;
}
eval("namespace TestAdminPreview;\n" . implode("\n", $pureFns));

\TestAdminPreview\adminSetSection('features');
assertSame('features', \TestAdminPreview\adminCurrentSection(), 'adminCurrentSection() returns the section set by adminSetSection()');
\TestAdminPreview\adminSetSection('');

$clamped = \TestAdminPreview\adminClampPreviewGroup(
    [
        'can_access_admin' => true,
        'can_delete'       => true,
        'can_publish'      => true,
        'can_create'       => true,
        'can_edit'         => true,
        'can_readonly_all' => true,
        'can_preview'      => true,
        'sections'         => ['news', 'features', 'users'],
    ],
    [
        'can_access_admin' => true,
        'can_delete'       => false,
        'can_publish'      => false,
        'can_create'       => true,
        'can_edit'         => true,
        'can_readonly_all' => false,
        'can_preview'      => true,
        'sections'         => ['news', 'banners'],
    ]
);
assertSame(false, $clamped['can_delete'], 'preview clamping removes can_delete not held by real group');
assertSame(false, $clamped['can_readonly_all'], 'preview clamping removes can_readonly_all not held by real group');
assertSame(true, $clamped['can_edit'], 'preview clamping keeps can_edit held by both groups');
assertSame(['news'], $clamped['sections'], 'preview clamping intersects sections with real group');

// 6. All admin capability helpers require can_access_admin (prevents non-admin Users group bypass, WPC-002)
foreach (['adminCanDelete', 'adminCanPublish', 'adminCanCreate', 'adminCanEdit'] as $capFn) {
    $capBody = $extractFunctionBody($functionsSrc, $capFn);
    assertTrue($capBody !== null, "{$capFn}() exists in includes/functions.php");
    assertTrue(
        str_contains((string)$capBody, "empty(\$g['can_access_admin'])"),
        "{$capFn}() enforces can_access_admin before granting capability"
    );
}

$translateSrc = (string)file_get_contents($root . '/admin/translate.php');
assertTrue(str_contains($translateSrc, 'canViewAdminPanelEffective()'), 'admin/translate.php checks canViewAdminPanelEffective()');
assertTrue(str_contains($translateSrc, 'Cache-Control: private, no-store'), 'admin/translate.php sends private, no-store');
assertTrue(str_contains($translateSrc, '200000'), 'admin/translate.php caps content length');
