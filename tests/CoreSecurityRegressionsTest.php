<?php
// Targeted security and correctness regression tests for PHP core, auth, API v1,
// RSS, shortcodes, newsletter, Listmonk, service worker, config, and .htaccess.
// Keeps the shared tests/run.php process DB-less and avoids defining global getSetting().

$rootDir = dirname(__DIR__);
if (!defined('BASE_URL')) {
    define('BASE_URL', '');
}
if (!defined('CDN_URL')) {
    define('CDN_URL', 'https://cdn.alteredcore.org');
}

require_once $rootDir . '/includes/auth-session.php';
require_once $rootDir . '/includes/rss.php';
require_once $rootDir . '/includes/shortcodes.php';
require_once $rootDir . '/includes/api.php';
require_once $rootDir . '/includes/service-client.php';
require_once $rootDir . '/includes/listmonk.php';

$runPhpSubprocess = static function (string $phpCode): array {
    $tmpFile = tempnam(sys_get_temp_dir(), 'ac-sec-test-');
    file_put_contents($tmpFile, "<?php\n" . $phpCode);
    $loadedIni = php_ini_loaded_file();
    $cmd = [PHP_BINARY];
    if (is_string($loadedIni) && $loadedIni !== '') {
        $cmd[] = '-c';
        $cmd[] = $loadedIni;
    }
    $cmd[] = '-d';
    $cmd[] = 'date.timezone=' . date_default_timezone_get();
    $cmd[] = $tmpFile;
    $proc = proc_open($cmd, [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
    fclose($pipes[0]);
    $stdout = (string)stream_get_contents($pipes[1]);
    $stderr = (string)stream_get_contents($pipes[2]);
    fclose($pipes[1]);
    fclose($pipes[2]);
    $rc = proc_close($proc);
    @unlink($tmpFile);
    return ['rc' => $rc, 'stdout' => $stdout, 'stderr' => $stderr];
};

$extractFnDef = static function (string $src, string $fnName): string {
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
            throw new RuntimeException("Unclosed function signature: {$fnName}");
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
        throw new RuntimeException("Unclosed function body: {$fnName}");
    }
    throw new RuntimeException("Function not found: {$fnName}");
};

$functionsSrc = (string)file_get_contents($rootDir . '/includes/functions.php');

// ── 1. RAA-001: kc_remember bound to a per-user epoch that logout revokes ──

$secKey = str_repeat('k', 32);
$secNow = 1750000000;
$makeDb = static function (?string $encRt) use ($secNow): object {
    return new class($encRt, $secNow) {
        public array $row;
        public function __construct(?string $encRt, int $now) {
            $this->row = [
                'kc_refresh_token' => $encRt,
                'kc_token_expiry'  => $now + 3600,
                'kc_sub'           => 'sub-1',
                'email'            => 'u@example.test',
                'username'         => 'alice',
            ];
        }
        public function prepare(string $sql): object {
            $self = $this;
            return new class($self, $sql) {
                public function __construct(private object $self, private string $sql) {}
                public function execute(array $params = []): bool {
                    if (stripos($this->sql, 'kc_refresh_token = NULL') !== false) {
                        $this->self->row['kc_refresh_token'] = null;
                        $this->self->row['kc_token_expiry'] = 0;
                    } elseif (isset($params[':rt'])) {
                        if (empty($this->self->row['kc_refresh_token']) || empty($this->self->row['kc_remember_epoch'])) {
                            $this->self->row['kc_remember_epoch'] = $params[':epoch'];
                        }
                        $this->self->row['kc_refresh_token'] = $params[':rt'];
                        $this->self->row['kc_token_expiry'] = $params[':exp'] ?? 0;
                    }
                    return true;
                }
                public function fetch() { return $this->self->row; }
            };
        }
    };
};

$sInit = [];
$cInit = [];
$replayDb = $makeDb(null);
$mgrInit = new AuthSessionManager(
    ['ENCRYPTION_KEY' => $secKey, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered', 'STORE_KC_USER_DATA' => true],
    [
        'db'                 => static fn() => $replayDb,
        'clock'              => static fn(): int => $secNow,
        'cookieWriter'       => static function (): void {},
        'sessionRegenerator' => static function (): void {},
        'isHttps'            => static fn(): bool => true,
        'sqlRewriter'        => static fn(string $sql): string => $sql,
    ],
    $sInit,
    $cInit
);
$mgrInit->saveTokens(10, ['access_token' => 'at-1', 'expires_in' => 300, 'refresh_token' => 'same-rt-value']);
$mgrInit->setRememberCookie(10);
$stolenCookie = $cInit['kc_remember'];

// Victim logs out (DB token nulled) and logs back in (even with the same plaintext RT, a new epoch is drawn).
$replayDb->row['kc_refresh_token'] = null;
$mgrInit->saveTokens(10, ['access_token' => 'at-2', 'expires_in' => 300, 'refresh_token' => 'same-rt-value']);
$victimCurrentRt = $replayDb->row['kc_refresh_token'];
$mgrInit->setRememberCookie(10);
$victimFreshCookie = $cInit['kc_remember'];

// Attacker replays stolen cookie WITHOUT ac_global_logout: must fail and NOT wipe victim's active DB refresh token.
$sAttacker = [];
$cAttacker = ['kc_remember' => $stolenCookie];
$kcPostCalls = 0;
$mgrAttacker = new AuthSessionManager(
    ['ENCRYPTION_KEY' => $secKey, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered', 'STORE_KC_USER_DATA' => true],
    [
        'db'                 => static fn() => $replayDb,
        'clock'              => static fn(): int => $secNow + 10,
        'cookieWriter'       => static function (): void {},
        'sessionRegenerator' => static function (): void {},
        'isHttps'            => static fn(): bool => true,
        'sqlRewriter'        => static fn(string $sql): string => $sql,
        'httpPost'           => static function () use (&$kcPostCalls): array {
            $kcPostCalls++;
            return ['status' => 200, 'body' => json_encode(['access_token' => 'at-hijacked', 'expires_in' => 300]), 'error' => ''];
        },
    ],
    $sAttacker,
    $cAttacker
);
assertSame(false, $mgrAttacker->restoreKcSession(), 'RAA-001: replayed kc_remember after logout+relogin is rejected');
assertSame(0, $kcPostCalls, 'RAA-001: rejected kc_remember does not call Keycloak token endpoint');
assertSame(false, isset($cAttacker['kc_remember']), 'RAA-001: rejected kc_remember cookie is cleared');
assertSame($victimCurrentRt, $replayDb->row['kc_refresh_token'], 'RAA-001: replay rejection preserves victim active DB refresh token');

// Legacy v2 cookie without `rtf` field is rejected fail-closed.
$sNoRtf = [];
$cNoRtf = ['kc_remember' => $mgrInit->encrypt((string)json_encode(['uid' => 10, 'exp' => $secNow + 3600]))];
$mgrNoRtf = new AuthSessionManager(
    ['ENCRYPTION_KEY' => $secKey, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered', 'STORE_KC_USER_DATA' => true],
    [
        'db'                 => static fn() => $replayDb,
        'clock'              => static fn(): int => $secNow + 10,
        'cookieWriter'       => static function (): void {},
        'sessionRegenerator' => static function (): void {},
        'isHttps'            => static fn(): bool => true,
        'sqlRewriter'        => static fn(string $sql): string => $sql,
    ],
    $sNoRtf,
    $cNoRtf
);
assertSame(false, $mgrNoRtf->restoreKcSession(), 'RAA-001: legacy kc_remember without rtf fingerprint is rejected');

// Valid fresh cookie succeeds, rotates csrf_token/admin_logged_in, and re-issues kc_remember on refresh rotation.
$sVictim = ['csrf_token' => 'pre-auth-csrf', 'admin_logged_in' => true];
$cVictim = ['kc_remember' => $victimFreshCookie];
$mgrVictim = new AuthSessionManager(
    ['ENCRYPTION_KEY' => $secKey, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered', 'STORE_KC_USER_DATA' => true],
    [
        'db'                 => static fn() => $replayDb,
        'clock'              => static fn(): int => $secNow + 10,
        'cookieWriter'       => static function (): void {},
        'sessionRegenerator' => static function (): void {},
        'isHttps'            => static fn(): bool => true,
        'sqlRewriter'        => static fn(string $sql): string => $sql,
        'httpPost'           => static fn(): array => [
            'status' => 200,
            'body'   => json_encode(['access_token' => 'at-3', 'expires_in' => 300, 'refresh_token' => 'rt-rotated-1']),
            'error'  => '',
        ],
    ],
    $sVictim,
    $cVictim
);
assertSame(true, $mgrVictim->restoreKcSession(), 'RAA-001: matching kc_remember restores valid session');
assertSame(false, isset($sVictim['csrf_token']), 'RAA-029: restoreKcSession clears pre-auth csrf_token');
assertSame(false, isset($sVictim['admin_logged_in']), 'RAA-029: restoreKcSession clears stale admin_logged_in');
$afterRestoreCookie = $cVictim['kc_remember'];
assertTrue($afterRestoreCookie !== $victimFreshCookie, 'RAA-001: restoreKcSession re-issues kc_remember');

// A sign-in on a second device (no logout in between) replaces the shared refresh token but keeps the first device remembered.
$epochBefore = $replayDb->row['kc_remember_epoch'];
$mgrInit->saveTokens(10, ['access_token' => 'at-phone', 'expires_in' => 300, 'refresh_token' => 'rt-phone']);
assertSame($epochBefore, $replayDb->row['kc_remember_epoch'], 'second-device sign-in keeps the remember epoch');
assertSame(true, $mgrInit->rememberFingerprintIsCurrent(10, json_decode((string)$mgrInit->decryptAuthenticated($afterRestoreCookie), true)['rtf']), 'first device cookie stays valid after a second-device sign-in');
assertSame(false, $mgrInit->rememberFingerprintIsCurrent(10, json_decode((string)$mgrInit->decryptAuthenticated($stolenCookie), true)['rtf']), 'cookie from before the logout stays refused');

// Access-token refresh with refresh-token rotation updates kc_remember so subsequent restore stays valid.
$sVictim['kc_access_token_exp'] = $secNow; // expired relative to clock ($secNow + 10)
assertSame('at-3', $mgrVictim->getAccessToken(10), 'RAA-001: getAccessToken refreshes expired access token');
assertTrue($cVictim['kc_remember'] !== $afterRestoreCookie, 'RAA-001: getAccessToken re-issues kc_remember when refresh token rotates');

$sVictim2 = [];
$cVictim2 = ['kc_remember' => $cVictim['kc_remember']];
$mgrVictim2 = new AuthSessionManager(
    ['ENCRYPTION_KEY' => $secKey, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered', 'STORE_KC_USER_DATA' => true],
    [
        'db'                 => static fn() => $replayDb,
        'clock'              => static fn(): int => $secNow + 20,
        'cookieWriter'       => static function (): void {},
        'sessionRegenerator' => static function (): void {},
        'isHttps'            => static fn(): bool => true,
        'sqlRewriter'        => static fn(string $sql): string => $sql,
        'httpPost'           => static fn(): array => [
            'status' => 200,
            'body'   => json_encode(['access_token' => 'at-4', 'expires_in' => 300]),
            'error'  => '',
        ],
    ],
    $sVictim2,
    $cVictim2
);
assertSame(true, $mgrVictim2->restoreKcSession(), 'RAA-001: re-issued kc_remember after token rotation restores session cleanly');

// ── 2. RAA-002 + RAA-033 + RAA-027 + RAA-003 (isolated subprocess over extracted helpers) ──

$fnTestCode = sprintf(
    <<<'PHP'
require_once %s . '/includes/auth-session.php';
function q(string $s): string { return $s; }
function globalLogoutSessionIsValid(): bool {
    return AuthSessionManager::default()->globalLogoutSessionIsValid();
}
function clearAuthSession(): void {
    AuthSessionManager::default()->clearAuthSession();
}
function saIsPreviewingGroup(): bool { return !empty($GLOBALS['__preview']); }
function adminGetUserGroup(): ?array { return $GLOBALS['__group'] ?? null; }
%s
%s
%s
%s
%s
%s
%s
%s
%s
%s

$results = [];

// RAA-027: h() with ENT_SUBSTITUTE preserves valid bytes around invalid UTF-8
$hVal = h("\xFFabc\"<");
$results['h_nonempty'] = str_contains($hVal, 'abc&quot;&lt;');

// RAA-003: validateSvgUpload() strict DOMDocument allowlist
$results['svg_valid_basic'] = validateSvgUpload('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><defs><linearGradient id="g"><stop offset="0%%" stop-color="#fff"/></linearGradient></defs><path d="M0 0h24v24H0z" fill="url(#g)"/><use href="#g"/></svg>');
$results['svg_valid_raster_img'] = validateSvgUpload('<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/png;base64,iVBORw0KGgo="/></svg>');
$results['svg_reject_script'] = validateSvgUpload('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
$results['svg_reject_ns_script'] = validateSvgUpload('<svg xmlns="http://www.w3.org/2000/svg" xmlns:s="http://www.w3.org/2000/svg"><s:script>alert(1)</s:script></svg>');
$results['svg_reject_xhtml_script'] = validateSvgUpload('<svg xmlns="http://www.w3.org/2000/svg" xmlns:x="http://www.w3.org/1999/xhtml"><x:script>alert(1)</x:script></svg>');
$results['svg_reject_onload'] = validateSvgUpload('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><rect width="10" height="10"/></svg>');
$results['svg_reject_foreign'] = validateSvgUpload('<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><body>hi</body></foreignObject></svg>');
$results['svg_reject_iframe'] = validateSvgUpload('<svg xmlns="http://www.w3.org/2000/svg"><iframe src="https://evil.test"/></svg>');
$results['svg_reject_object'] = validateSvgUpload('<svg xmlns="http://www.w3.org/2000/svg"><object data="https://evil.test"/></svg>');
$results['svg_reject_embed'] = validateSvgUpload('<svg xmlns="http://www.w3.org/2000/svg"><embed src="https://evil.test"/></svg>');
$results['svg_reject_use_ext'] = validateSvgUpload('<svg xmlns="http://www.w3.org/2000/svg"><use href="https://evil.test/x.svg#a"/></svg>');
$results['svg_reject_use_js_entity'] = validateSvgUpload('<svg xmlns="http://www.w3.org/2000/svg"><use href="&#106;avascript:alert(1)"/></svg>');
$results['svg_reject_data_svg'] = validateSvgUpload('<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/svg+xml;base64,PHN2Zz4="/></svg>');
$results['svg_reject_dtd'] = validateSvgUpload('<!DOCTYPE svg [<!ENTITY xxe "boom">]><svg xmlns="http://www.w3.org/2000/svg"><text>&xxe;</text></svg>');
$results['svg_reject_pi'] = validateSvgUpload('<?xml-stylesheet type="text/xsl" href="evil.xsl"?><svg xmlns="http://www.w3.org/2000/svg"/>');
$results['svg_reject_animate'] = validateSvgUpload('<svg xmlns="http://www.w3.org/2000/svg"><animate attributeName="href" to="javascript:alert(1)"/></svg>');
$results['svg_reject_css_url'] = validateSvgUpload('<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:url(https://evil.test/x.svg#a)"/></svg>');
$results['svg_reject_null'] = validateSvgUpload("<svg xmlns=\"http://www.w3.org/2000/svg\"/>\0");

// RAA-002: adminSessionIsValid() DB-less mock compatibility + revocation + DB validation
$_SESSION = ['admin_logged_in' => true, 'admin_logged_in_at' => 2000, 'user_id' => 1, 'admin_username' => 'admin'];
$_COOKIE = [];
$results['admin_dbless_ok'] = adminSessionIsValid(null, null, true);

$makeAdminDb = static fn($row): object => new class($row) {
    public function __construct(private $row) {}
    public function prepare(string $sql): object {
        $row = $this->row;
        return new class($row) {
            public function __construct(private $row) {}
            public function execute(array $p = []): bool { return true; }
            public function fetch() { return $this->row; }
        };
    }
};
$pwHash = '$2y$10$abcdefghijklmnopqrstuv1234567890123456789012345678901';
$pwFp = substr(hash('sha256', $pwHash), 0, 16);

$_SESSION = ['admin_logged_in' => true, 'admin_logged_in_at' => 2000, 'user_id' => 1, 'admin_username' => 'admin', 'admin_pw_fp' => $pwFp];
$_COOKIE = [];
$results['admin_db_valid'] = adminSessionIsValid(static fn() => $makeAdminDb(['is_admin' => 1, 'admin_password_hash' => $pwHash]), static fn() => '1000', true);

$_SESSION = ['admin_logged_in' => true, 'admin_logged_in_at' => 2000, 'user_id' => 1, 'admin_username' => 'admin'];
$_COOKIE = ['ac_global_logout' => '2500'];
$results['admin_global_logout_rejected'] = adminSessionIsValid(static fn() => $makeAdminDb(['is_admin' => 1, 'admin_password_hash' => $pwHash]), static fn() => '0', true);
$results['admin_global_logout_cleared'] = empty($_SESSION['admin_logged_in']);

$_SESSION = ['admin_logged_in' => true, 'admin_logged_in_at' => 2000, 'user_id' => 1, 'admin_username' => 'admin'];
$_COOKIE = [];
$results['admin_force_logout_rejected'] = adminSessionIsValid(static fn() => $makeAdminDb(['is_admin' => 1, 'admin_password_hash' => $pwHash]), static fn() => '2000', true);

$_SESSION = ['admin_logged_in' => true, 'admin_logged_in_at' => 2000, 'user_id' => 1, 'admin_username' => 'admin'];
$results['admin_demoted_rejected'] = adminSessionIsValid(static fn() => $makeAdminDb(['is_admin' => 0, 'admin_password_hash' => $pwHash]), static fn() => '0', true);

$_SESSION = ['admin_logged_in' => true, 'admin_logged_in_at' => 2000, 'user_id' => 1, 'admin_username' => 'admin'];
$results['admin_null_hash_rejected'] = adminSessionIsValid(static fn() => $makeAdminDb(['is_admin' => 1, 'admin_password_hash' => null]), static fn() => '0', true);

$_SESSION = ['admin_logged_in' => true, 'admin_logged_in_at' => 2000, 'user_id' => 1, 'admin_username' => 'admin', 'admin_pw_fp' => 'wrongfingerprint'];
$results['admin_rotated_pw_rejected'] = adminSessionIsValid(static fn() => $makeAdminDb(['is_admin' => 1, 'admin_password_hash' => $pwHash]), static fn() => '0', true);

// RAA-033: adminCan*() fail-closed when section === '' or not in group sections
$_SESSION = [];
$_COOKIE = [];
$GLOBALS['__preview'] = false;
$GLOBALS['__group'] = [
    'can_access_admin' => true,
    'can_readonly_all' => true,
    'can_create'       => true,
    'can_edit'         => true,
    'can_delete'       => true,
    'can_publish'      => true,
    'sections'         => ['news'],
];
adminSetSection('');
$results['can_create_empty_sec'] = adminCanCreate();
$results['can_edit_empty_sec'] = adminCanEdit();
$results['can_delete_empty_sec'] = adminCanDelete();
$results['can_publish_empty_sec'] = adminCanPublish();

adminSetSection('users');
$results['can_edit_other_sec'] = adminCanEdit();

adminSetSection('news');
$results['can_edit_own_sec'] = adminCanEdit();

// Even without can_readonly_all, empty section fails closed.
$GLOBALS['__group']['can_readonly_all'] = false;
adminSetSection('');
$results['can_create_empty_no_ro'] = adminCanCreate();

// True Super Admin not previewing still returns true even with empty section.
$_SESSION = ['admin_logged_in' => true, 'admin_logged_in_at' => 2000, 'user_id' => 1];
$GLOBALS['__preview'] = false;
adminSetSection('');
$results['sa_empty_sec_ok'] = adminCanEdit();

// Super Admin previewing a group is constrained by fail-closed section check.
$GLOBALS['__preview'] = true;
adminSetSection('');
$results['sa_preview_empty_sec'] = adminCanEdit();

echo json_encode($results);
PHP,
    var_export($rootDir, true),
    $extractFnDef($functionsSrc, 'h'),
    $extractFnDef($functionsSrc, 'validateSvgUpload'),
    $extractFnDef($functionsSrc, 'adminSessionIsValid'),
    $extractFnDef($functionsSrc, '_adminSectionState'),
    $extractFnDef($functionsSrc, 'adminSetSection'),
    $extractFnDef($functionsSrc, 'adminCurrentSection'),
    $extractFnDef($functionsSrc, 'adminCanDelete'),
    $extractFnDef($functionsSrc, 'adminCanPublish'),
    $extractFnDef($functionsSrc, 'adminCanCreate'),
    $extractFnDef($functionsSrc, 'adminCanEdit')
);
$fnSub = $runPhpSubprocess($fnTestCode);
assertSame(0, $fnSub['rc'], 'isolated functions.php security subprocess exited cleanly: ' . $fnSub['stderr']);
$r = json_decode($fnSub['stdout'], true) ?: [];
assertSame(true, $r['h_nonempty'] ?? null, 'RAA-027: h() keeps valid text with ENT_SUBSTITUTE on invalid UTF-8');
assertSame(true, $r['svg_valid_basic'] ?? null, 'RAA-003: validateSvgUpload accepts clean SVG with internal gradient/#use');
assertSame(true, $r['svg_valid_raster_img'] ?? null, 'RAA-003: validateSvgUpload accepts raster data:image/png;base64');
foreach ([
    'svg_reject_script', 'svg_reject_ns_script', 'svg_reject_xhtml_script', 'svg_reject_onload',
    'svg_reject_foreign', 'svg_reject_iframe', 'svg_reject_object', 'svg_reject_embed',
    'svg_reject_use_ext', 'svg_reject_use_js_entity', 'svg_reject_data_svg', 'svg_reject_dtd',
    'svg_reject_pi', 'svg_reject_animate', 'svg_reject_css_url', 'svg_reject_null',
] as $svgKey) {
    assertSame(false, $r[$svgKey] ?? null, "RAA-003: validateSvgUpload rejects {$svgKey}");
}
assertSame(true, $r['admin_dbless_ok'] ?? null, 'RAA-002: adminSessionIsValid allows DB-less unit test mock when DB_HOST undefined');
assertSame(true, $r['admin_db_valid'] ?? null, 'RAA-002: adminSessionIsValid accepts active DB super-admin');
assertSame(false, $r['admin_global_logout_rejected'] ?? null, 'RAA-002: adminSessionIsValid rejects ac_global_logout older session');
assertSame(true, $r['admin_global_logout_cleared'] ?? null, 'RAA-002: adminSessionIsValid clears invalidated admin session');
assertSame(false, $r['admin_force_logout_rejected'] ?? null, 'RAA-002: adminSessionIsValid rejects kc_force_logout_at session');
assertSame(false, $r['admin_demoted_rejected'] ?? null, 'RAA-002: adminSessionIsValid rejects demoted is_admin=0 account');
assertSame(false, $r['admin_null_hash_rejected'] ?? null, 'RAA-002: adminSessionIsValid rejects account with null admin_password_hash');
assertSame(false, $r['admin_rotated_pw_rejected'] ?? null, 'RAA-002: adminSessionIsValid rejects session after password hash rotation');
assertSame(false, $r['can_create_empty_sec'] ?? null, 'RAA-033: adminCanCreate fails closed on empty section');
assertSame(false, $r['can_edit_empty_sec'] ?? null, 'RAA-033: adminCanEdit fails closed on empty section');
assertSame(false, $r['can_delete_empty_sec'] ?? null, 'RAA-033: adminCanDelete fails closed on empty section');
assertSame(false, $r['can_publish_empty_sec'] ?? null, 'RAA-033: adminCanPublish fails closed on empty section');
assertSame(false, $r['can_edit_other_sec'] ?? null, 'RAA-033: adminCanEdit rejects section not owned by group');
assertSame(true, $r['can_edit_own_sec'] ?? null, 'RAA-033: adminCanEdit allows section owned by group');
assertSame(false, $r['can_create_empty_no_ro'] ?? null, 'RAA-033: adminCanCreate fails closed on empty section without can_readonly_all');
assertSame(true, $r['sa_empty_sec_ok'] ?? null, 'RAA-033: true Super Admin not previewing still passes adminCanEdit');
assertSame(false, $r['sa_preview_empty_sec'] ?? null, 'RAA-033: Super Admin previewing group fails closed on empty section');

// ── 3. RAA-004 + RAA-008 + RAA-043: RSS SSRF, IP checks, XPath validation, lock/backoff ──

assertSame(true, rssIsPublicIp('93.184.216.34'), 'RAA-004: public IPv4 allowed');
assertSame(false, rssIsPublicIp('127.0.0.1'), 'RAA-004: loopback IPv4 rejected');
assertSame(false, rssIsPublicIp('10.0.0.1'), 'RAA-004: RFC 1918 10/8 rejected');
assertSame(false, rssIsPublicIp('169.254.169.254'), 'RAA-004: cloud metadata IP rejected');
assertSame(false, rssIsPublicIp('100.64.0.1'), 'RAA-004: CGNAT 100.64.0.0/10 rejected');
assertSame(false, rssIsPublicIp('100.127.255.254'), 'RAA-004: upper CGNAT rejected');
assertSame(false, rssIsPublicIp('::1'), 'RAA-004: IPv6 loopback rejected');
assertSame(false, rssIsPublicIp('::ffff:127.0.0.1'), 'RAA-004: IPv4-mapped loopback rejected');
assertSame(false, rssIsPublicIp('::ffff:100.64.0.1'), 'RAA-004: IPv4-mapped CGNAT rejected');

assertSame(null, rssResolveSafeUrl('file:///etc/passwd'), 'RAA-004: file:// scheme rejected');
assertSame(null, rssResolveSafeUrl('ftp://example.com/feed.xml'), 'RAA-004: ftp:// scheme rejected');
assertSame(null, rssResolveSafeUrl('https://user:pass@example.com/feed.xml'), 'RAA-004: URL credentials rejected');
assertSame(null, rssResolveSafeUrl('https://example.com:8080/feed.xml', static fn(): array => ['93.184.216.34']), 'RAA-004: non-80/443 port rejected');
assertSame(null, rssResolveSafeUrl('http://localhost/feed.xml'), 'RAA-004: localhost rejected');
assertSame(null, rssResolveSafeUrl('http://service.internal/feed.xml'), 'RAA-004: .internal hostname rejected');
assertSame(null, rssResolveSafeUrl('http://decks-api/feed.xml'), 'RAA-004: single-label hostname rejected');
assertSame(null, rssResolveSafeUrl('https://empty.example.com/feed.xml', static fn(): array => []), 'RAA-004: empty DNS fails closed');
assertSame(null, rssResolveSafeUrl('https://rebind.example.com/feed.xml', static fn(): array => ['93.184.216.34', '10.0.0.5']), 'RAA-004: mixed public+private DNS rejected');
$okResolved = rssResolveSafeUrl('https://feeds.example.com/rss.xml', static fn(): array => ['93.184.216.34']);
assertSame(['93.184.216.34'], $okResolved['ips'] ?? null, 'RAA-004: valid public RSS URL resolves');

assertSame('https://example.com/post', rssSanitizeItemUrl('https://example.com/post'), 'RAA-024: https RSS item URL allowed');
assertSame(null, rssSanitizeItemUrl('javascript:alert(1)'), 'RAA-024: javascript: RSS item URL rejected');
assertSame(null, rssSanitizeItemUrl('data:text/html,hi'), 'RAA-024: data: RSS item URL rejected');

$rssSample = new SimpleXMLElement('<item xmlns:media="http://search.yahoo.com/mrss/"><title>Hi</title><media:thumbnail url="https://img.example/a.jpg"/></item>');
assertSame('https://img.example/a.jpg', extractRssField($rssSample, 'media:thumbnail'), 'RAA-043: valid media:thumbnail extracted');
assertSame(null, extractRssField($rssSample, 'media:thumbnail | //title'), 'RAA-043: XPath injection in media:* rejected');
assertSame(null, extractRssField($rssSample, 'title[1]'), 'RAA-043: invalid characters in regular map_* rejected');

$rssLibSrc = (string)file_get_contents($rootDir . '/includes/rss.php');
assertSame(false, str_contains($rssLibSrc, 'file_get_contents('), 'RAA-004: includes/rss.php no longer uses file_get_contents');
assertSame(false, str_contains($rssLibSrc, 'PHP_VERSION'), 'RAA-043: includes/rss.php omits PHP_VERSION from User-Agent');
assertTrue(str_contains($rssLibSrc, 'LIBXML_NONET'), 'RAA-004: includes/rss.php passes LIBXML_NONET');
assertTrue(str_contains($rssLibSrc, 'CURLOPT_RESOLVE'), 'RAA-004: includes/rss.php pins resolved IP via CURLOPT_RESOLVE');
assertTrue(str_contains($rssLibSrc, 'LOCK_EX | LOCK_NB'), 'RAA-008: includes/rss.php uses non-blocking flock');
assertTrue(str_contains($rssLibSrc, 'DATE_SUB(NOW(), INTERVAL :off MINUTE)'), 'RAA-008: includes/rss.php backs off failed feeds');

// ── 4. RAA-005: [btn] shortcode strict URI allowlist ─────────────────────────

assertSame(true, _sc_is_safe_url('https://altered.re/cards'), 'RAA-005: https:// allowed');
assertSame(true, _sc_is_safe_url('http://altered.re/cards'), 'RAA-005: http:// allowed');
assertSame(true, _sc_is_safe_url('/pages/news?cat=1'), 'RAA-005: single-slash relative allowed');
assertSame(true, _sc_is_safe_url('#section-1'), 'RAA-005: fragment allowed');
assertSame(true, _sc_is_safe_url('mailto:contact@altered.re'), 'RAA-005: mailto: allowed');
assertSame(false, _sc_is_safe_url('javascript:alert(1)'), 'RAA-005: javascript: rejected');
assertSame(false, _sc_is_safe_url('vbscript:msgbox(1)'), 'RAA-005: vbscript: rejected');
assertSame(false, _sc_is_safe_url('data:text/html,<script>alert(1)</script>'), 'RAA-005: data: rejected');
assertSame(false, _sc_is_safe_url('//evil.test/phish'), 'RAA-005: protocol-relative // rejected');
assertSame(false, _sc_is_safe_url('/\\evil.test/phish'), 'RAA-005: backslash /\\ rejected');
assertSame(false, _sc_is_safe_url("https://altered.re/\nfoo"), 'RAA-005: control character rejected');

$btnSub = $runPhpSubprocess(sprintf(
    <<<'PHP'
define('BASE_URL', '');
define('CDN_URL', 'https://cdn.alteredcore.org');
function h(string $s): string { return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8', false); }
function getLang(): string { return 'en'; }
require_once %s . '/includes/shortcodes.php';
echo json_encode([
    'js'     => _sc_render_btn('[btn url="javascript:alert(1)" text="Click"]'),
    'entity' => _sc_render_btn('[btn url="&#106;avascript:alert(1)" text="Click"]'),
    'proto'  => _sc_render_btn('[btn url="//evil.test" text="Click"]'),
    'ok'     => _sc_render_btn('[btn url="/pages/cards" text="Cards"]'),
]);
PHP,
    var_export($rootDir, true)
));
$btnRes = json_decode($btnSub['stdout'], true) ?: [];
assertSame('', $btnRes['js'] ?? null, 'RAA-005: [btn] drops javascript: URL');
assertSame('', $btnRes['entity'] ?? null, 'RAA-005: [btn] drops entity-encoded javascript: URL');
assertSame('', $btnRes['proto'] ?? null, 'RAA-005: [btn] drops protocol-relative // URL');
assertTrue(str_contains((string)($btnRes['ok'] ?? ''), 'href="/pages/cards"'), 'RAA-005: [btn] renders safe relative URL');

// ── 5. RAA-006: Newsletter Go-template escaping + HTML sanitization + Listmonk subject ──

$nlMailSub = $runPhpSubprocess(sprintf(
    <<<'PHP'
define('BASE_URL', '');
define('NEWSLETTER_SITE_URL', 'https://altered.re');
define('LISTMONK_URL', 'https://lm.example.test');
define('LISTMONK_API_USER', 'u');
define('LISTMONK_API_TOKEN', 't');
define('LISTMONK_LIST_EN', 1);
define('LISTMONK_LIST_FR', 2);
define('LISTMONK_TEMPLATE_ID', 5);
function h(string $s): string { return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8', false); }
function dsToken(string $k): string { return '#111111'; }
function getSetting(string $k, string $d = ''): string {
    return $k === 'footer_tagline_en' ? 'Tag {{ .Subscriber.Email }}' : $d;
}
function getSiteName(): string { return 'Site {{ .Campaign.UUID }}'; }
function youtubeVideoId(string $u): ?string { return null; }
class FakeNlMailStmt {
    public function bindValue($a, $b, $c = null): void {}
    public function execute(array $p = []): bool { return true; }
    public function fetchAll(): array {
        return [[
            'id' => 99, 'slug' => 'other', 'title_en' => 'Other {{ .Token }}', 'title_fr' => '',
            'image' => '', 'youtube_url' => '', 'published_at' => '2026-01-02', 'created_at' => '2026-01-02',
            'category_en' => 'Cat {{ .Secret }}', 'category_fr' => '',
        ]];
    }
}
class FakeNlMailDb {
    public function prepare(string $s): FakeNlMailStmt { return new FakeNlMailStmt(); }
}
function getDB(): FakeNlMailDb { return new FakeNlMailDb(); }
function q(string $s): string { return $s; }
require_once %s . '/includes/newsletter_email.php';
require_once %s . '/includes/listmonk.php';
require_once %s . '/includes/service-client.php';

$news = [
    'id' => 1, 'slug' => 'hello',
    'title_en' => 'Title {{ .TitleInj }}', 'title_fr' => '',
    'excerpt_en' => 'Excerpt {{ .ExInj }}', 'excerpt_fr' => '',
    'content_en' => '<p onclick="evil()">Body {{ .BodyInj }}</p>[btn url="javascript:alert(1)" text="No"][btn url="https://altered.re" text="Go {{ .Btn }}"]<a href="javascript:alert(1)">bad</a><img src="javascript:alert(1)"><iframe src="javascript:alert(1)"></iframe><svg><script>x()</script></svg><object data="x"></object><embed src="x"></embed>',
    'content_fr' => '', 'image' => '', 'youtube_url' => '',
];
$html = newsletterEmailHtml($news, 'en', false);

$capturedSubject = null;
AcServiceClient::setDefault(new AcServiceClient(
    static function (AcHttpRequest $req) use (&$capturedSubject): AcHttpResponse {
        if ($req->method === 'GET') {
            return new AcHttpResponse(200, json_encode(['data' => ['results' => []]]));
        }
        $body = json_decode((string)$req->body, true);
        $capturedSubject = $body['subject'] ?? null;
        return new AcHttpResponse(200, json_encode(['data' => ['id' => 10]]));
    },
    static fn(): ?string => null,
    static function (): void {}
));
listmonkSaveNewsCampaign(1, 'en', 'Subj {{ .Subscriber.Email }}', 1, $html);

echo json_encode(['html' => $html, 'subject' => $capturedSubject]);
PHP,
    var_export($rootDir, true),
    var_export($rootDir, true),
    var_export($rootDir, true)
));
assertSame(0, $nlMailSub['rc'], 'newsletter email subprocess exited cleanly: ' . $nlMailSub['stderr']);
$nlOut = json_decode($nlMailSub['stdout'], true) ?: [];
$nlHtml = (string)($nlOut['html'] ?? '');
foreach (['.TitleInj', '.ExInj', '.BodyInj', '.Subscriber.Email', '.Campaign.UUID', '.Token', '.Secret', '.Btn'] as $marker) {
    assertTrue(str_contains($nlHtml, '{{ "{{" }} ' . $marker), "RAA-006: Go template escaped for {$marker}");
}
assertSame(false, str_contains($nlHtml, '{{ "{{" }} "{{ "{{" }}"'), 'RAA-006: [btn] Go template escaping is not double-applied');
assertTrue(str_contains($nlHtml, '{{ UnsubscribeURL }}') && str_contains($nlHtml, '{{ TrackView }}'), 'RAA-006: Listmonk built-in tags preserved');
assertSame(false, stripos($nlHtml, 'onclick=') !== false, 'RAA-006: on* attribute stripped from newsletter HTML');
assertSame(false, stripos($nlHtml, '<svg') !== false, 'RAA-006: <svg> stripped from newsletter HTML');
assertSame(false, stripos($nlHtml, '<object') !== false, 'RAA-006: <object> stripped from newsletter HTML');
assertSame(false, stripos($nlHtml, '<embed') !== false, 'RAA-006: <embed> stripped from newsletter HTML');
assertSame(false, stripos($nlHtml, 'javascript:') !== false, 'RAA-006: javascript: URIs stripped from newsletter HTML');
assertSame('Subj {{ "{{" }} .Subscriber.Email }}', $nlOut['subject'] ?? null, 'RAA-006: Listmonk campaign subject escapes {{');

// ── 6. RAA-007: pages/rss.php XML escaping, SITE_URL, Vary: Host, nosniff ────

$rssPageSrc = (string)file_get_contents($rootDir . '/pages/rss.php');
assertTrue(str_contains($rssPageSrc, 'ENT_QUOTES | ENT_XML1 | ENT_SUBSTITUTE'), 'RAA-007: pages/rss.php escapes with ENT_QUOTES | ENT_XML1 | ENT_SUBSTITUTE');
assertTrue(str_contains($rssPageSrc, "defined('SITE_URL')"), 'RAA-007: pages/rss.php prefers SITE_URL');
assertTrue(str_contains($rssPageSrc, "header('Vary: Host')"), 'RAA-007: pages/rss.php sends Vary: Host when SITE_URL absent');
assertTrue(str_contains($rssPageSrc, "header('X-Content-Type-Options: nosniff')"), 'RAA-007: pages/rss.php sends nosniff');

// ── 7. RAA-009: newsletter.php marks cooldown BEFORE listmonkSubscribe() ─────

$nlEndpointSrc = (string)file_get_contents($rootDir . '/api/v1/site/newsletter.php');
$markPos = strpos($nlEndpointSrc, "spaSiteMarkCooldown('newsletter');");
$subPos  = strpos($nlEndpointSrc, '$nlResult = listmonkSubscribe(');
assertTrue($markPos !== false && $subPos !== false && $markPos < $subPos, 'RAA-009: newsletter.php marks cooldown before listmonkSubscribe() closes session');

// Behavioral RAA-009 test: even when Listmonk transport calls session_write_close(), cooldown is persisted and survives on blocklisted too.
$nlRlSub = $runPhpSubprocess(sprintf(
    <<<'PHP'
session_start();
define('SHOW_NEWSLETTER', true);
define('LISTMONK_URL', 'https://lm.example.test');
define('LISTMONK_API_USER', 'u');
define('LISTMONK_API_TOKEN', 't');
define('LISTMONK_LIST_EN', 1);
define('LISTMONK_LIST_FR', 2);
define('LISTMONK_DOUBLE_OPT_IN', false);
function apiReply(int $status, array $body, array $headers = []): void {
    echo json_encode(['status' => $status, 'rl' => $_SESSION['_ac_rl']['newsletter'] ?? null]);
    exit(0);
}
function initLang(): void {}
function getUiLang(): string { return 'en'; }
function kcIsLoggedIn(): bool { return false; }
function kcUser(): array { return []; }
function apiJsonBody(): array { return ['email' => 'blocked@example.test']; }
require_once %s . '/includes/service-client.php';
AcServiceClient::setDefault(new AcServiceClient(
    static function (AcHttpRequest $req): AcHttpResponse {
        return new AcHttpResponse(200, json_encode(['data' => ['results' => [['id' => 1, 'status' => 'blocklisted', 'lists' => []]]]]));
    },
    static fn(): ?string => null,
    static function (bool $release): void {
        if ($release && session_status() === PHP_SESSION_ACTIVE) {
            session_write_close();
        }
    }
));
require %s . '/api/v1/site/newsletter.php';
PHP,
    var_export($rootDir, true),
    var_export($rootDir, true)
));
$nlRl = json_decode($nlRlSub['stdout'], true) ?: [];
assertSame(403, $nlRl['status'] ?? null, 'RAA-009: blocklisted newsletter signup returns 403 in single opt-in mode');
assertTrue(is_int($nlRl['rl'] ?? null) && $nlRl['rl'] > 0, 'RAA-009: newsletter cooldown timestamp is recorded before session_write_close() even on blocklisted');

// ── 8. RAA-017 + RAA-044: apiDecodeJsonBody cap & AcServiceClient CRLF/size ──

assertSame(['ok' => true], apiDecodeJsonBody('{"ok":true}', 64), 'RAA-017: apiDecodeJsonBody decodes payload within limit');
assertSame(false, apiDecodeJsonBody(str_repeat('a', 65), 64), 'RAA-017: apiDecodeJsonBody rejects payload exceeding maxBytes');

$crlfThrew = false;
try {
    AcServiceClient::buildHeaders(new AcHttpRequest('GET', 'https://api.test', ["X-Test: a\r\nEvil: b"]), null);
} catch (InvalidArgumentException $e) {
    $crlfThrew = true;
}
assertSame(true, $crlfThrew, 'RAA-044: buildHeaders rejects CR/LF in header');

$nulThrew = false;
try {
    AcServiceClient::buildHeaders(new AcHttpRequest('GET', 'https://api.test'), "tok\0bad");
} catch (InvalidArgumentException $e) {
    $nulThrew = true;
}
assertSame(true, $nulThrew, 'RAA-044: buildHeaders rejects NUL byte in bearer token');

$badHeaderRes = AcServiceClient::curlTransport(new AcHttpRequest('GET', 'https://api.test', ["X-Test: ok\nInjected: 1"]), null);
assertSame('invalid_header', $badHeaderRes->curlError, 'RAA-044: curlTransport returns invalid_header on CR/LF injection');
assertSame(16777216, (new AcHttpRequest('GET', 'https://api.test'))->maxResponseBytes, 'RAA-017: AcHttpRequest defaults to 16 MiB response cap');
assertSame("{\"bad\":\"\u{FFFD}\"}", AcHttpRequest::json('POST', 'https://api.test', ['bad' => "\xFF"])->body, 'RAA-027: AcHttpRequest::json substitutes invalid UTF-8');

// ── 9. RAA-020 + RAA-031: account.php unknown action 400 + pending vs subscribed ──

$accUnknownSub = $runPhpSubprocess(sprintf(
    <<<'PHP'
define('BASE_URL', '');
define('DEFAULT_LANG', 'en');
define('LISTMONK_URL', '');
$_SERVER['REQUEST_METHOD'] = 'POST';
function apiReply(int $status, array $body, array $headers = []): void {
    echo json_encode(['status' => $status, 'body' => $body]);
    exit(0);
}
function initLang(): void {}
function getUiLang(): string { return 'en'; }
function getLang(): string { return 'en'; }
function q(string $s): string { return $s; }
function kcCurrentUserId(): int { return 5; }
function kcUser(): array { return ['username' => 'a', 'email' => 'a@example.test', 'sub' => '']; }
function apiJsonBody(): array { return ['action' => 'unknown_typo']; }
class GuardNoWriteDb {
    public function prepare(string $s): never { throw new RuntimeException('Should not write DB on unknown action: ' . $s); }
}
function getDB(): GuardNoWriteDb { return new GuardNoWriteDb(); }
require %s . '/api/v1/site/account.php';
PHP,
    var_export($rootDir, true)
));
$accUnknown = json_decode($accUnknownSub['stdout'], true) ?: [];
assertSame(400, $accUnknown['status'] ?? null, 'RAA-031: account.php rejects unknown action with HTTP 400 without touching DB');

$accPendingSub = $runPhpSubprocess(sprintf(
    <<<'PHP'
define('BASE_URL', '');
define('DEFAULT_LANG', 'en');
define('LISTMONK_URL', 'https://lm.example.test');
define('LISTMONK_API_USER', 'u');
define('LISTMONK_API_TOKEN', 't');
define('LISTMONK_LIST_EN', 1);
define('LISTMONK_LIST_FR', 2);
define('LISTMONK_DOUBLE_OPT_IN', true);
$_SERVER['REQUEST_METHOD'] = 'POST';
function apiReply(int $status, array $body, array $headers = []): void {
    echo json_encode(['status' => $status, 'body' => $body]);
    exit(0);
}
function initLang(): void {}
function getUiLang(): string { return 'en'; }
function getLang(): string { return 'en'; }
function q(string $s): string { return $s; }
function kcCurrentUserId(): int { return 5; }
function kcUser(): array { return ['username' => 'alice', 'email' => 'alice@example.test', 'sub' => 'sub-5']; }
function apiJsonBody(): array { return ['action' => 'newsletter_subscribe']; }
class PendStmt {
    public function execute(array $p = []): bool { return true; }
    public function fetch(): array { return ['email' => 'alice@example.test', 'lang_pref' => 'en']; }
}
class PendDb {
    public function prepare(string $s): PendStmt { return new PendStmt(); }
}
function getDB(): PendDb { return new PendDb(); }
require_once %s . '/includes/service-client.php';
AcServiceClient::setDefault(new AcServiceClient(
    static function (AcHttpRequest $req): AcHttpResponse {
        if ($req->method === 'GET') {
            return new AcHttpResponse(200, json_encode(['data' => ['results' => [
                ['id' => 9, 'status' => 'enabled', 'lists' => [['id' => 1, 'subscription_status' => 'unconfirmed']]],
            ]]]));
        }
        return new AcHttpResponse(200, json_encode(['data' => true]));
    },
    static fn(): ?string => null,
    static function (): void {}
));
require %s . '/api/v1/site/account.php';
PHP,
    var_export($rootDir, true),
    var_export($rootDir, true)
));
$accPending = json_decode($accPendingSub['stdout'], true) ?: [];
assertSame(200, $accPending['status'] ?? null, 'RAA-031: account.php pending double opt-in returns 200');
assertSame(false, $accPending['body']['subscribed'] ?? null, 'RAA-031: account.php pending returns subscribed=false');
assertSame(true, $accPending['body']['pending'] ?? null, 'RAA-031: account.php pending returns pending=true');
assertSame('pending', $accPending['body']['status'] ?? null, 'RAA-031: account.php pending keeps status=pending');

// ── 10. RAA-022: projects.php masks submitted_by contact info ────────────────

$projMaskSub = $runPhpSubprocess(sprintf(
    <<<'PHP'
$_SERVER['REQUEST_METHOD'] = 'GET';
define('BASE_URL', '');
function apiReply(int $status, array $body, array $headers = []): void {
    echo json_encode($body['projects'] ?? []);
    exit(0);
}
function initLang(): void {}
function getUiLang(): string { return 'en'; }
function assetUrl(string $p): string { return '/' . ltrim($p, '/'); }
function q(string $s): string { return $s; }
function getProjectCategories(): array { return []; }
class MaskProjStmt {
    public function execute(array $p = []): bool { return true; }
    public function fetchAll(): array {
        return [
            ['id' => 1, 'title' => 'UserSub', 'description' => '', 'url' => 'https://a.test', 'image' => '', 'submitted_by' => 'my_discord_handle', 'source' => 'user', 'category_name' => '', 'category_slug' => ''],
            ['id' => 2, 'title' => 'Phone', 'description' => '', 'url' => 'https://b.test', 'image' => '', 'submitted_by' => '+33 6 12 34 56 78', 'source' => 'admin', 'category_name' => '', 'category_slug' => ''],
            ['id' => 3, 'title' => 'DiscordOld', 'description' => '', 'url' => 'https://c.test', 'image' => '', 'submitted_by' => 'bob#1234', 'source' => 'admin', 'category_name' => '', 'category_slug' => ''],
            ['id' => 4, 'title' => 'Author', 'description' => '', 'url' => 'https://d.test', 'image' => '', 'submitted_by' => 'Alice', 'source' => 'admin', 'category_name' => '', 'category_slug' => ''],
        ];
    }
}
class MaskProjDb { public function prepare(string $s): MaskProjStmt { return new MaskProjStmt(); } }
function getDB(): MaskProjDb { return new MaskProjDb(); }
require %s . '/api/v1/site/projects.php';
PHP,
    var_export($rootDir, true)
));
$maskedProjs = json_decode($projMaskSub['stdout'], true) ?: [];
assertSame('', $maskedProjs[0]['submittedBy'] ?? null, 'RAA-022: user-submitted contact is never exposed');
assertSame('', $maskedProjs[1]['submittedBy'] ?? null, 'RAA-022: phone number is masked');
assertSame('', $maskedProjs[2]['submittedBy'] ?? null, 'RAA-022: legacy Discord #1234 tag is masked');
assertSame('Alice', $maskedProjs[3]['submittedBy'] ?? null, 'RAA-022: clean admin author name is preserved');

// ── 11. NCP-004: feedback.php GET includes active services list ──────────────

$fbGetSub = $runPhpSubprocess(sprintf(
    <<<'PHP'
$_SERVER['REQUEST_METHOD'] = 'GET';
define('GITHUB_REPO', 'altered/feedback');
function apiReply(int $status, array $body, array $headers = []): void {
    echo json_encode(['status' => $status, 'body' => $body]);
    exit(0);
}
function initLang(): void {}
function getUiLang(): string { return 'en'; }
function kcUser(): array { return ['sub' => 'kc-1', 'username' => 'alice']; }
function kcCurrentUserId(): int { return 1; }
function q(string $s): string { return $s; }
function getSetting(string $k, string $d = ''): string {
    return $k === 'features_disabled' ? json_encode(['ownership']) : $d;
}
class FbGetStmt {
    public function execute(array $p = []): bool { return true; }
    public function fetch() { return false; }
}
class FbGetDb { public function prepare(string $s): FbGetStmt { return new FbGetStmt(); } }
function getDB(): FbGetDb { return new FbGetDb(); }
require %s . '/api/v1/site/feedback.php';
PHP,
    var_export($rootDir, true)
));
$fbGet = json_decode($fbGetSub['stdout'], true) ?: [];
assertSame(200, $fbGet['status'] ?? null, 'NCP-004: feedback GET returns 200');
$fbServices = $fbGet['body']['services'] ?? [];
assertTrue(in_array('general', $fbServices, true) && in_array('other', $fbServices, true), 'NCP-004: feedback GET includes general and other services');
assertSame(false, in_array('collection', $fbServices, true), 'NCP-004: feedback GET omits service of disabled ownership feature');

// ── 12. Static guardrails: register, maintenance, db, sw, htaccess, config, manifest ──

$regSrc = (string)file_get_contents($rootDir . '/auth/local-register.php');
assertTrue(str_contains($regSrc, 'localAuthIpThrottleCheck('), 'RAA-011: local-register enforces IP throttle');
assertTrue(str_contains($regSrc, 'admin_username'), 'RAA-011: local-register checks admin_username collision');
assertTrue(str_contains($regSrc, 'strlen($password) > 72'), 'RAA-013: local-register enforces 72-byte bcrypt limit');
assertTrue(str_contains($regSrc, "maintenance_enabled"), 'RAA-016: local-register enforces maintenance mode');

$proxySrc = (string)file_get_contents($rootDir . '/api/v1/services/proxy.php');
assertTrue(str_contains($proxySrc, "maintenance_enabled") && str_contains($proxySrc, '503'), 'RAA-016: proxy.php enforces maintenance mode 503');
$apiRouterSrc = (string)file_get_contents($rootDir . '/includes/_api_router.php');
assertTrue(str_contains($apiRouterSrc, "maintenance_enabled") && str_contains($apiRouterSrc, '503'), 'RAA-016: _api_router.php enforces maintenance mode 503');

assertTrue(str_contains($functionsSrc, "alteredcore_consent"), 'RAA-021: trackPageView checks alteredcore_consent before setting _acv');

$dbSrc = (string)file_get_contents($rootDir . '/includes/db.php');
assertTrue(str_contains($dbSrc, 'http_response_code(503)') && str_contains($dbSrc, 'application/json'), 'RAA-026: getDB returns HTTP 503 with JSON support on failure');

$swSrc = (string)file_get_contents($rootDir . '/sw.php');
assertTrue(str_contains($swSrc, 'frontend/dist/app-manifest.json'), 'RAA-032: sw.php includes app-manifest.json in cache version');
assertTrue(str_contains($swSrc, 'ANGULAR_HASHED_RE') && str_contains($swSrc, 'cacheFirstImmutable'), 'RAA-032: sw.php cache-firsts hashed Angular bundles');
assertTrue(str_contains($swSrc, 'isCacheableResponse'), 'RAA-032: sw.php rejects non-2xx/no-store/private responses');

$upHt = (string)file_get_contents($rootDir . '/uploads/.htaccess');
assertTrue(str_contains($upHt, '(?i)') && str_contains($upHt, 'X-Content-Type-Options') && str_contains($upHt, "default-src 'none'; sandbox") && str_contains($upHt, 'attachment'), 'RAA-003: uploads/.htaccess hardened');

$rootHt = (string)file_get_contents($rootDir . '/.htaccess');
assertTrue(str_contains($rootHt, 'X-Content-Type-Options') && str_contains($rootHt, 'Referrer-Policy') && str_contains($rootHt, 'X-Frame-Options'), 'INF-012: root .htaccess sets security headers');

$feHt = (string)file_get_contents($rootDir . '/frontend/.htaccess');
assertTrue(str_contains($feHt, 'max-age=31536000, immutable'), 'INF-012: frontend/.htaccess caches hashed Angular assets immutably');

$cfgSrc = (string)file_get_contents($rootDir . '/config.php');
assertTrue(str_contains($cfgSrc, "define('ALLOW_ADMIN_PHP_EDITOR', false)"), 'config.php defaults ALLOW_ADMIN_PHP_EDITOR to false');
$cfgExSrc = (string)file_get_contents($rootDir . '/config.local.php.example');
assertTrue(str_contains($cfgExSrc, 'TOURNAMENTS_API_URL') && str_contains($cfgExSrc, 'SITE_URL') && str_contains($cfgExSrc, 'AC_INIT_ADMIN_PASSWORD'), 'config.local.php.example documents required constants/env vars');

$manifestData = json_decode((string)file_get_contents($rootDir . '/includes/features-manifest.json'), true);
assertSame([['card', 'tr-card']], $manifestData['features']['cards']['slug_aliases'] ?? null, 'NCS-007: cards declares tr-card slug alias');
assertSame(false, isset($manifestData['features']['events']['slug_aliases']), 'NCS-007: events has no unintended slug_aliases');
