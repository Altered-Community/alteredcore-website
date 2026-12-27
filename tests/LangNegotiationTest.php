<?php
/**
 * Regression tests for RFC 9110 Accept-Language negotiation, login/restore session
 * language synchronization, and `/api/v1/site/lang` / `/api/v1/site/account` ordering.
 */

$rootDir = dirname(__DIR__);
require_once $rootDir . '/includes/auth-session.php';

/**
 * Run a snippet in a clean PHP subprocess with `includes/lang.php` loaded
 * (isolated from stubs declared by other test files in the shared test process).
 *
 * @return array{exitCode: int, stdout: string, stderr: string, data: ?array}
 */
$runIsolatedLang = static function (string $bodyPhp) use ($rootDir): array {
    $marker = '__AC_LANG_TEST__';
    $script = sprintf(
        <<<'PHP'
<?php
define('DEFAULT_LANG', 'en');
define('BASE_URL', '');
define('DB_PREFIX', '');
require_once %s . '/includes/lang.php';
$__out = [];
%s
echo %s . json_encode($__out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
PHP,
        var_export($rootDir, true),
        $bodyPhp,
        var_export($marker, true)
    );

    $tmpFile = tempnam(sys_get_temp_dir(), 'ac-lang-test-');
    file_put_contents($tmpFile, $script);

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
    $exitCode = proc_close($proc);
    @unlink($tmpFile);

    $data = null;
    $pos = strpos($stdout, $marker);
    if ($pos !== false) {
        $decoded = json_decode(substr($stdout, $pos + strlen($marker)), true);
        if (is_array($decoded)) {
            $data = $decoded;
        }
    }

    return ['exitCode' => $exitCode, 'stdout' => $stdout, 'stderr' => $stderr, 'data' => $data];
};

// ── 1. negotiateAcceptLanguage() + syncSessionLangForUser() + initLang() ─────

$iso = $runIsolatedLang(<<<'PHP'
$__out['negotiate'] = [
    'en_then_fr'   => negotiateAcceptLanguage('en-US,en;q=0.9,fr;q=0.5', 'en'),
    'en_ca_fr_ca'  => negotiateAcceptLanguage('en-CA,en;q=0.9,fr-CA;q=0.8', 'en'),
    'en_fr_region' => negotiateAcceptLanguage('en-FR,en;q=0.9', 'en'),
    'q_wins'       => negotiateAcceptLanguage('de-DE;q=0.5, fr-FR;q=0.9, en;q=0.8', 'en'),
    'q_zero_rej'   => negotiateAcceptLanguage('fr;q=0, en;q=0.8', 'en'),
    'q_zero_only'  => negotiateAcceptLanguage('fr;q=0', 'en'),
    'unsupported'  => negotiateAcceptLanguage('ja-JP, zh;q=0.8', 'en'),
    'empty_fr_def' => negotiateAcceptLanguage('', 'fr'),
    'tie_order'    => negotiateAcceptLanguage('en;q=0.8, fr;q=0.8', 'fr'),
    'es_beats_fr'  => negotiateAcceptLanguage('pt-BR, es-ES;q=0.7, fr;q=0.5', 'en'),
];

final class LangTestFakeStmt {
    private mixed $val;
    public function __construct(mixed $val) { $this->val = $val; }
    public function execute(array $params = []): bool { return true; }
    public function fetchColumn(): mixed { return $this->val; }
}
final class LangTestFakeDb {
    private mixed $pref;
    public function __construct(mixed $pref) { $this->pref = $pref; }
    public function prepare(string $sql): LangTestFakeStmt { return new LangTestFakeStmt($this->pref); }
}

$GLOBALS['__testUid'] = 0;
$GLOBALS['__testDb']  = new LangTestFakeDb('en');
function kcCurrentUserId(): int { return (int)$GLOBALS['__testUid']; }
function getDB(): object { return $GLOBALS['__testDb']; }
function q(string $sql): string { return $sql; }

$_SESSION = ['lang' => 'fr'];
syncSessionLangForUser(42, new LangTestFakeDb('en'));
$__out['sync_en'] = $_SESSION['lang'] ?? null;

$_SESSION = ['lang' => 'fr'];
syncSessionLangForUser(42, new LangTestFakeDb(null));
$__out['sync_null_set'] = isset($_SESSION['lang']);

// Explicit pre-login guest choice (?lang=fr) survives login into an Auto (NULL lang_pref) account
$GLOBALS['__testUid'] = 0;
$_SESSION = [];
$_GET = ['lang' => 'fr'];
$_SERVER['HTTP_ACCEPT_LANGUAGE'] = 'en-US,en;q=0.9';
initLang();
$__out['guest_explicit_flag'] = !empty($_SESSION['lang_explicit']);
syncSessionLangForUser(42, new LangTestFakeDb(null));
$__out['sync_null_keeps_explicit'] = $_SESSION['lang'] ?? null;
$__out['sync_null_clears_flag']    = isset($_SESSION['lang_explicit']);

// Explicit pre-login guest choice (?lang=fr) is still overridden when DB has explicit lang_pref='en'
$GLOBALS['__testUid'] = 0;
$_SESSION = [];
$_GET = ['lang' => 'fr'];
initLang();
syncSessionLangForUser(42, new LangTestFakeDb('en'));
$__out['sync_en_overrides_explicit'] = $_SESSION['lang'] ?? null;
$__out['sync_en_clears_flag']        = isset($_SESSION['lang_explicit']);

$_SESSION = ['lang' => 'fr'];
syncSessionLangForUser(42, new LangTestFakeDb('xx'));
$__out['sync_invalid_set'] = isset($_SESSION['lang']);

$_SESSION = ['lang' => 'fr'];
syncSessionLangForUser(0, new LangTestFakeDb('en'));
$__out['sync_zero'] = $_SESSION['lang'] ?? null;

// Guest initLang() with bilingual English + secondary French header
$GLOBALS['__testUid'] = 0;
$_SESSION = [];
$_GET = [];
$_SERVER['HTTP_ACCEPT_LANGUAGE'] = 'en-US,en;q=0.9,fr;q=0.5';
initLang();
$__out['init_guest_bilingual'] = $_SESSION['lang'] ?? null;

// Logged-in initLang() after session language cleared loads DB lang_pref even when Accept-Language is French
$GLOBALS['__testUid'] = 42;
$GLOBALS['__testDb']  = new LangTestFakeDb('en');
$_SESSION = [];
$_GET = [];
$_SERVER['HTTP_ACCEPT_LANGUAGE'] = 'fr-FR,fr;q=0.9';
initLang();
$__out['init_logged_in_pref'] = $_SESSION['lang'] ?? null;
PHP);

assertSame(0, $iso['exitCode'], 'isolated includes/lang.php test exits cleanly (stderr: ' . trim($iso['stderr']) . ', stdout: ' . substr(trim($iso['stdout']), 0, 200) . ')');
$neg = $iso['data']['negotiate'] ?? [];
assertSame('en', $neg['en_then_fr'] ?? null, 'English primary wins over secondary French');
assertSame('en', $neg['en_ca_fr_ca'] ?? null, 'en-CA wins over lower-priority fr-CA');
assertSame('en', $neg['en_fr_region'] ?? null, 'region subtag -FR does not match French primary tag');
assertSame('fr', $neg['q_wins'] ?? null, 'highest q-value wins regardless of header order');
assertSame('en', $neg['q_zero_rej'] ?? null, 'q=0 rejects language');
assertSame('en', $neg['q_zero_only'] ?? null, 'only q=0 language falls back to default');
assertSame('en', $neg['unsupported'] ?? null, 'unsupported languages fall back to default');
assertSame('fr', $neg['empty_fr_def'] ?? null, 'empty Accept-Language uses explicit fallback');
assertSame('en', $neg['tie_order'] ?? null, 'first tag wins equal q-value tie');
assertSame('es', $neg['es_beats_fr'] ?? null, 'supported secondary language beats lower-q French');

assertSame('en', $iso['data']['sync_en'] ?? null, 'syncSessionLangForUser applies persisted DB lang_pref over stale pre-login session lang');
assertSame(false, $iso['data']['sync_null_set'] ?? null, 'syncSessionLangForUser clears stale auto-detected session lang when DB lang_pref is NULL (Auto)');
assertSame(true, $iso['data']['guest_explicit_flag'] ?? null, 'initLang marks guest ?lang= selection as explicit');
assertSame('fr', $iso['data']['sync_null_keeps_explicit'] ?? null, 'syncSessionLangForUser preserves explicit guest ?lang= choice when DB lang_pref is NULL (Auto)');
assertSame(false, $iso['data']['sync_null_clears_flag'] ?? null, 'syncSessionLangForUser consumes lang_explicit flag after preserving guest choice');
assertSame('en', $iso['data']['sync_en_overrides_explicit'] ?? null, 'syncSessionLangForUser overrides even explicit guest ?lang= when user has persisted DB lang_pref');
assertSame(false, $iso['data']['sync_en_clears_flag'] ?? null, 'syncSessionLangForUser clears lang_explicit when applying persisted DB lang_pref');
assertSame(false, $iso['data']['sync_invalid_set'] ?? null, 'syncSessionLangForUser clears stale session lang when DB lang_pref is unsupported');
assertSame('fr', $iso['data']['sync_zero'] ?? null, 'syncSessionLangForUser ignores non-positive userId');
assertSame('en', $iso['data']['init_guest_bilingual'] ?? null, 'initLang selects English for guest with Accept-Language: en-US,en;q=0.9,fr;q=0.5');
assertSame('en', $iso['data']['init_logged_in_pref'] ?? null, 'initLang loads DB lang_pref=en for logged-in user even when browser sends fr-FR');

// ── 2. Remember-cookie session restoration clears stale guest $_SESSION['lang']

$cipherKey = 'lang-restore-test-key-32bytes!!!';
$now       = 1750000000;
$epoch     = str_repeat('a', 64);

$kcSession = ['lang' => 'fr', 'lang_explicit' => true, 'csrf_token' => 'old-csrf'];
$kcCookies = [];
$kcSeedMgr = new AuthSessionManager(
    ['ENCRYPTION_KEY' => $cipherKey, 'KC_URL' => 'https://auth.example.test', 'KC_REALM' => 'players'],
    [
        'db'                 => static fn() => null,
        'setting'            => static fn(string $k, string $d = ''): string => $d,
        'clock'              => static fn(): int => $now,
        'cookieWriter'       => static function (): void {},
        'sessionRegenerator' => static function (): void {},
        'isHttps'            => static fn(): bool => true,
        'sqlRewriter'        => static fn(string $sql): string => $sql,
    ],
    $kcSession,
    $kcCookies
);
$encRt = $kcSeedMgr->encrypt('stored-rt');
$kcDb = new class($encRt, $epoch, $now) {
    private string $rt;
    private string $epoch;
    private int $now;
    public function __construct(string $rt, string $epoch, int $now) { $this->rt = $rt; $this->epoch = $epoch; $this->now = $now; }
    public function prepare(string $sql): object {
        $rt = $this->rt;
        $ep = $this->epoch;
        $n  = $this->now;
        return new class($sql, $rt, $ep, $n) {
            private string $sql;
            private string $rt;
            private string $ep;
            private int $n;
            public function __construct(string $sql, string $rt, string $ep, int $n) { $this->sql = $sql; $this->rt = $rt; $this->ep = $ep; $this->n = $n; }
            public function execute(array $p = []): bool { return true; }
            public function fetch(): array {
                if (str_contains($this->sql, 'kc_remember_epoch')) {
                    return ['kc_remember_epoch' => $this->ep];
                }
                return [
                    'id'               => 7,
                    'kc_sub'           => 'sub-7',
                    'email'            => 'user@example.test',
                    'username'         => 'user7',
                    'kc_refresh_token' => $this->rt,
                    'kc_token_expiry'  => $this->n + 3600,
                ];
            }
        };
    }
};
$kcMgrWithDb = new AuthSessionManager(
    [
        'ENCRYPTION_KEY'     => $cipherKey,
        'KC_URL'             => 'https://auth.example.test',
        'KC_REALM'           => 'players',
        'KC_CLIENT_ID'       => 'main-site',
        'KC_CLIENT_SECRET'   => 'secret',
        'STORE_KC_USER_DATA' => true,
    ],
    [
        'db'                 => static fn() => $kcDb,
        'setting'            => static fn(string $k, string $d = ''): string => $d,
        'clock'              => static fn(): int => $now,
        'cookieWriter'       => static function (): void {},
        'sessionRegenerator' => static function (): void {},
        'isHttps'            => static fn(): bool => true,
        'sqlRewriter'        => static fn(string $sql): string => $sql,
        'httpPost'           => static fn(): array => [
            'status' => 200,
            'body'   => json_encode(['access_token' => 'new-at', 'expires_in' => 300, 'refresh_token' => 'new-rt', 'refresh_expires_in' => 86400]),
            'error'  => '',
        ],
    ],
    $kcSession,
    $kcCookies
);
$kcMgrWithDb->setRememberCookie(7);
assertSame(true, $kcMgrWithDb->restoreKcSession(), 'restoreKcSession succeeds with valid kc_remember');
assertSame(false, isset($kcSession['lang']), 'restoreKcSession clears stale pre-auth session lang so initLang loads DB lang_pref');
assertSame(false, isset($kcSession['lang_explicit']), 'restoreKcSession clears stale lang_explicit flag');

$rawLocalTok  = bin2hex(random_bytes(32));
$localSession = ['lang' => 'fr', 'lang_explicit' => true, 'csrf_token' => 'old-csrf'];
$localCookies = ['local_remember' => $rawLocalTok];
$localDb = new class($now) {
    private int $now;
    public function __construct(int $now) { $this->now = $now; }
    public function prepare(string $sql): object {
        $n = $this->now;
        return new class($n) {
            private int $n;
            public function __construct(int $n) { $this->n = $n; }
            public function execute(array $p = []): bool { return true; }
            public function fetch(): array {
                return [
                    'id'                    => 9,
                    'email'                 => 'local@example.test',
                    'username'              => 'local9',
                    'local_remember_expiry' => $this->n + 86400,
                ];
            }
        };
    }
};
$localMgr = new AuthSessionManager(
    ['ENCRYPTION_KEY' => $cipherKey, 'SESSION_LIFETIME_DAYS' => 30],
    [
        'db'                 => static fn() => $localDb,
        'setting'            => static fn(string $k, string $d = ''): string => $d,
        'clock'              => static fn(): int => $now,
        'cookieWriter'       => static function (): void {},
        'sessionRegenerator' => static function (): void {},
        'isHttps'            => static fn(): bool => true,
        'sqlRewriter'        => static fn(string $sql): string => $sql,
    ],
    $localSession,
    $localCookies
);
assertSame(true, $localMgr->restoreLocalSession(), 'restoreLocalSession succeeds with valid local_remember');
assertSame(false, isset($localSession['lang']), 'restoreLocalSession clears stale pre-auth session lang so initLang loads DB lang_pref');
assertSame(false, isset($localSession['lang_explicit']), 'restoreLocalSession clears stale lang_explicit flag');

// ── 3. Wiring guards across auth callbacks, spa-entry, lang.php, account.php ─

$kcCbSrc = (string)file_get_contents($rootDir . '/auth/keycloak-callback.php');
assertTrue(
    str_contains($kcCbSrc, 'syncSessionLangForUser($localUserId, $db)'),
    'keycloak-callback.php syncs $_SESSION[lang] from {users}.lang_pref after login'
);

$localHelperSrc = (string)file_get_contents($rootDir . '/auth/_local-helpers.php');
assertTrue(
    str_contains($localHelperSrc, 'syncSessionLangForUser($userId)'),
    'localAuthEstablishSession syncs $_SESSION[lang] from {users}.lang_pref after login'
);

$spaEntrySrc = (string)file_get_contents($rootDir . '/spa-entry.php');
$posSso  = strpos($spaEntrySrc, 'kcSilentSsoRedirect();');
$posLang = strpos($spaEntrySrc, 'initLang();');
assertTrue($posSso !== false && $posLang !== false && $posSso < $posLang, 'spa-entry.php runs kcSilentSsoRedirect() before initLang()');

$siteLangSrc = (string)file_get_contents($rootDir . '/api/v1/site/lang.php');
$posUid     = strpos($siteLangSrc, '$userId = kcCurrentUserId();');
$posSetLang = strpos($siteLangSrc, "\$_SESSION['lang'] = \$lang;");
assertTrue(
    $posUid !== false && $posSetLang !== false && $posUid < $posSetLang,
    'api/v1/site/lang.php resolves kcCurrentUserId() before writing $_SESSION[lang]'
);

$accountSrc = (string)file_get_contents($rootDir . '/api/v1/site/account.php');
assertTrue(
    str_contains($accountSrc, 'negotiateAcceptLanguage('),
    'api/v1/site/account.php uses negotiateAcceptLanguage() for Auto browser preference'
);
