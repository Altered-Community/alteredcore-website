<?php
// Tests for includes/auth-token-cipher.php & includes/auth-session.php
// (AuthTokenCipher & AuthSessionManager: AES-256-GCM, legacy CBC fallback, tamper rejection,
// ac_global_logout, kc_force_logout_at, 5xx vs invalid_grant).
require_once dirname(__DIR__) . '/includes/auth-session.php';

// Minimal PDO-compatible fake statement + DB for deterministic auth tests.
final class FakeAuthStmt
{
    private $row;
    private $onExecute;
    public function __construct($row, ?callable $onExecute = null) { $this->row = $row; $this->onExecute = $onExecute; }
    public function execute(array $params = []): bool { if ($this->onExecute) { ($this->onExecute)($params); } return true; }
    public function fetch() { return $this->row; }
}

final class FakeAuthDb
{
    public array $userRow;
    public int $selectCount = 0;
    public int $updateCount = 0;
    public function __construct(array $userRow) { $this->userRow = $userRow; }
    public function prepare(string $sql): FakeAuthStmt
    {
        if (stripos($sql, 'SELECT ') === 0) {
            $this->selectCount++;
            return new FakeAuthStmt($this->userRow);
        }
        $db = $this;
        return new FakeAuthStmt(false, static function (array $params) use ($db, $sql): void {
            $db->updateCount++;
            if (stripos($sql, 'kc_refresh_token = NULL') !== false) {
                $db->userRow['kc_refresh_token'] = null;
                $db->userRow['kc_token_expiry']  = 0;
            } elseif (isset($params[':rt'])) {
                if (empty($db->userRow['kc_refresh_token']) || empty($db->userRow['kc_remember_epoch'])) {
                    $db->userRow['kc_remember_epoch'] = $params[':epoch'];
                }
                $db->userRow['kc_refresh_token'] = $params[':rt'];
                $db->userRow['kc_token_expiry']  = $params[':exp'] ?? 0;
            }
        });
    }
}

function testAuthManager(array $config, array $deps, array &$session, array &$cookies, int $now): AuthSessionManager
{
    $defaults = [
        'db'                 => static fn() => null,
        'setting'            => static fn(string $k, string $d = ''): string => $d,
        'clock'              => static fn(): int => $now,
        'cookieWriter'       => static function (string $n, string $v, array $o): void {},
        'sessionRegenerator' => static function (): void {},
        'isHttps'            => static fn(): bool => true,
        'sqlRewriter'        => static fn(string $sql): string => $sql,
    ];
    return new AuthSessionManager($config, $deps + $defaults, $session, $cookies);
}

$key = str_repeat('a', 32);
$now = 1700000000;

// 0. Direct AuthTokenCipher unit check + fail-closed on empty key
$emptyCipher = new AuthTokenCipher('');
$emptyKeyThrew = false;
try {
    $emptyCipher->encrypt('secret');
} catch (RuntimeException $e) {
    $emptyKeyThrew = true;
}
assertSame(true, $emptyKeyThrew, 'AuthTokenCipher::encrypt refuses empty ENCRYPTION_KEY');
assertSame(false, $emptyCipher->decrypt('anything'), 'AuthTokenCipher::decrypt refuses empty ENCRYPTION_KEY');

$cipher = new AuthTokenCipher($key);
$directEnc = $cipher->encrypt('direct-secret');
assertSame(true, str_starts_with($directEnc, AuthTokenCipher::GCM_PREFIX), 'AuthTokenCipher encrypts with v2: prefix');
assertSame('direct-secret', $cipher->decrypt($directEnc), 'AuthTokenCipher decrypts GCM payload');
assertSame(false, $cipher->decrypt(''), 'AuthTokenCipher rejects empty payload');

// 1. AES-256-GCM round-trip + tamper rejection + legacy CBC fallback via AuthSessionManager
$s1 = []; $c1 = [];
$mgr = testAuthManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    [],
    $s1, $c1, $now
);

$enc = $mgr->encrypt('refresh-token-value');
assertSame(true, str_starts_with($enc, AuthSessionManager::GCM_PREFIX), 'encrypt uses v2: AES-256-GCM prefix');
assertSame('refresh-token-value', $mgr->decrypt($enc), 'AES-256-GCM round-trip matches');

// Tamper with a byte of the ciphertext -> GCM must reject
$raw = base64_decode(substr($enc, strlen(AuthSessionManager::GCM_PREFIX)), true);
$raw[strlen($raw) - 1] = chr(ord($raw[strlen($raw) - 1]) ^ 0xFF);
$tampered = AuthSessionManager::GCM_PREFIX . base64_encode($raw);
assertSame(false, $mgr->decrypt($tampered), 'tampered GCM payload is rejected');

// Legacy AES-256-CBC payload still decrypts transparently for DB tokens,
// but decryptAuthenticated() rejects unauthenticated CBC payloads (remember cookies).
$iv = random_bytes(openssl_cipher_iv_length('aes-256-cbc'));
$legacyCipher = base64_encode($iv . openssl_encrypt('legacy-secret', 'aes-256-cbc', $key, 0, $iv));
assertSame('legacy-secret', $mgr->decrypt($legacyCipher), 'legacy CBC ciphertext decrypts transparently');
assertSame(false, $mgr->decryptAuthenticated($legacyCipher), 'decryptAuthenticated rejects legacy CBC payload');

$legacyRememberCookie = base64_encode($iv . openssl_encrypt((string)json_encode(['uid' => 5, 'exp' => $now + 3600]), 'aes-256-cbc', $key, 0, $iv));
$sLegacyRem = []; $cLegacyRem = ['kc_remember' => $legacyRememberCookie];
$mgrLegacyRem = testAuthManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    ['db' => static fn() => new FakeAuthDb([])],
    $sLegacyRem, $cLegacyRem, $now
);
assertSame(false, $mgrLegacyRem->restoreKcSession(), 'restoreKcSession rejects unauthenticated legacy CBC kc_remember cookie');
assertSame(false, isset($cLegacyRem['kc_remember']), 'restoreKcSession clears rejected legacy CBC kc_remember cookie');

// 2. Single DB lookup across isLoggedIn() + getAccessToken() when access token is expired
$db2 = new FakeAuthDb([
    'kc_refresh_token' => $mgr->encrypt('rt-initial'),
    'kc_token_expiry'  => $now + 3600,
]);
$s2 = ['kc_logged_in' => true, 'kc_logged_in_at' => $now - 10, 'user_id' => 5];
$c2 = [];
$mgr2 = testAuthManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered', 'KC_CLIENT_ID' => 'c', 'KC_CLIENT_SECRET' => 's'],
    [
        'db'       => static fn() => $db2,
        'httpPost' => static fn(string $url, array $fields): array => [
            'status' => 200,
            'body'   => json_encode(['access_token' => 'at-new', 'expires_in' => 300, 'refresh_token' => 'rt-rotated']),
            'error'  => '',
        ],
    ],
    $s2, $c2, $now
);
assertSame(true, $mgr2->isLoggedIn(), 'isLoggedIn succeeds and refreshes token');
assertSame(1, $db2->selectCount, 'isLoggedIn + getAccessToken share a single DB SELECT');
assertSame('at-new', $s2['kc_access_token'], 'refreshed access token stored in session');

// 3. Transient 5xx from Keycloak preserves DB refresh token & session
$db3 = new FakeAuthDb(['kc_refresh_token' => $mgr->encrypt('rt-keep'), 'kc_token_expiry' => $now + 3600]);
$s3 = ['kc_logged_in' => true, 'kc_logged_in_at' => $now - 10, 'user_id' => 6];
$c3 = [];
$mgr3 = testAuthManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    [
        'db'       => static fn() => $db3,
        'httpPost' => static fn(string $url, array $fields): array => ['status' => 503, 'body' => 'Service Unavailable', 'error' => ''],
    ],
    $s3, $c3, $now
);
assertSame(false, $mgr3->getAccessToken(6), '503 returns false access token');
assertSame(true, !empty($db3->userRow['kc_refresh_token']), '503 preserves DB refresh token');
assertSame(true, !empty($s3['kc_logged_in']), '503 preserves session login flag');

// 4. invalid_grant from Keycloak drops DB refresh token & clears session
$db4 = new FakeAuthDb(['kc_refresh_token' => $mgr->encrypt('rt-revoked'), 'kc_token_expiry' => $now + 3600]);
$s4 = ['kc_logged_in' => true, 'kc_logged_in_at' => $now - 10, 'user_id' => 7];
$c4 = [];
$mgr4 = testAuthManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    [
        'db'       => static fn() => $db4,
        'httpPost' => static fn(string $url, array $fields): array => ['status' => 400, 'body' => '{"error":"invalid_grant"}', 'error' => ''],
    ],
    $s4, $c4, $now
);
assertSame(false, $mgr4->getAccessToken(7), 'invalid_grant returns false');
assertSame(null, $db4->userRow['kc_refresh_token'], 'invalid_grant nulls DB refresh token');
assertSame(false, isset($s4['kc_logged_in']), 'invalid_grant clears session');

// 5. ac_global_logout and kc_force_logout_at invalidate active sessions
$db5 = new FakeAuthDb(['kc_refresh_token' => $mgr->encrypt('rt-ok'), 'kc_token_expiry' => $now + 3600]);
$s5 = ['kc_logged_in' => true, 'kc_logged_in_at' => $now - 100, 'user_id' => 8, 'kc_access_token' => 'tok', 'kc_access_token_exp' => $now + 300];
$c5 = ['ac_global_logout' => (string)($now - 50)];
$mgr5 = testAuthManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    ['db' => static fn() => $db5],
    $s5, $c5, $now
);
assertSame(false, $mgr5->isLoggedIn(), 'ac_global_logout invalidates older session');
assertSame(false, isset($s5['kc_logged_in']), 'invalidated session is cleared');

$s6 = ['kc_logged_in' => true, 'kc_logged_in_at' => $now - 100, 'user_id' => 8, 'kc_access_token' => 'tok', 'kc_access_token_exp' => $now + 300];
$c6 = [];
$mgr6 = testAuthManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    [
        'db'      => static fn() => $db5,
        'setting' => static fn(string $k, string $d = ''): string => $k === 'kc_force_logout_at' ? date('Y-m-d H:i:s', $now - 20) : $d,
    ],
    $s6, $c6, $now
);
assertSame(false, $mgr6->isLoggedIn(), 'kc_force_logout_at invalidates older session');

// 6. currentUserId() always validates session first and returns 0 when unauthenticated
assertSame(5, $mgr2->currentUserId(), 'currentUserId returns verified KC user_id');
assertSame(1, $db2->selectCount, 'currentUserId reuses memoized verification without extra DB SELECT');

$s7 = ['user_id' => 99]; // stale user_id without kc_logged_in flag
$c7 = [];
$mgr7 = testAuthManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    ['db' => static fn() => $db5],
    $s7, $c7, $now
);
assertSame(0, $mgr7->currentUserId(), 'currentUserId returns 0 when session is not authenticated even if user_id is present');

// Local auth mode: currentUserId returns local user_id only when local_logged_in is true
$s8 = ['local_logged_in' => true, 'local_logged_in_at' => $now - 5, 'user_id' => 42];
$c8 = [];
$mgr8 = testAuthManager(['ENCRYPTION_KEY' => $key, 'KC_URL' => ''], [], $s8, $c8, $now);
assertSame(42, $mgr8->currentUserId(), 'currentUserId returns user_id in local auth mode');

$s9 = ['user_id' => 42]; // local_logged_in missing
$c9 = [];
$mgr9 = testAuthManager(['ENCRYPTION_KEY' => $key, 'KC_URL' => ''], [], $s9, $c9, $now);
assertSame(0, $mgr9->currentUserId(), 'currentUserId returns 0 in local auth mode when not logged in');

// 7. clearAuthSession() wipes access token, expiry, and remember cookies
$s10 = [
    'kc_logged_in'        => true,
    'kc_access_token'     => 'secret-at',
    'kc_access_token_exp' => $now + 300,
    'local_logged_in'     => true,
    'user_id'             => 12,
];
$c10 = ['kc_remember' => 'rem-kc', 'local_remember' => 'rem-local'];
$expiredCookies = [];
$mgr10 = testAuthManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    [
        'cookieWriter' => static function (string $n, string $v, array $o) use (&$expiredCookies): void {
            $expiredCookies[$n] = [$v, $o['expires'] ?? 0];
        },
    ],
    $s10, $c10, $now
);
$mgr10->clearAuthSession();
assertSame(false, isset($s10['kc_access_token']), 'clearAuthSession clears kc_access_token');
assertSame(false, isset($s10['kc_access_token_exp']), 'clearAuthSession clears kc_access_token_exp');
assertSame(false, isset($c10['kc_remember']), 'clearAuthSession unsets kc_remember');
assertSame(false, isset($c10['local_remember']), 'clearAuthSession unsets local_remember');
assertSame(true, isset($expiredCookies['kc_remember']) && $expiredCookies['kc_remember'][1] < $now, 'clearAuthSession expires kc_remember cookie');
assertSame(true, isset($expiredCookies['local_remember']) && $expiredCookies['local_remember'][1] < $now, 'clearAuthSession expires local_remember cookie');

// 8. restoreKcSession() rejects remember cookies issued before kc_force_logout_at
$sForceKcTmp = [];
$cForceKcTmp = [];
$mgrForceKcHelper = testAuthManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    ['clock' => static fn(): int => $now - 100],
    $sForceKcTmp, $cForceKcTmp, $now
);
$mgrForceKcHelper->setRememberCookie(5);
$sForceKc = [];
$cForceKc = ['kc_remember' => $cForceKcTmp['kc_remember']];
$mgrForceKc = testAuthManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    [
        'db'      => static fn() => $db2,
        'setting' => static fn(string $k, string $d = ''): string => $k === 'kc_force_logout_at' ? (string)($now - 10) : $d,
    ],
    $sForceKc, $cForceKc, $now
);
assertSame(false, $mgrForceKc->restoreKcSession(), 'restoreKcSession rejects remember cookie older than kc_force_logout_at');
assertSame(false, isset($cForceKc['kc_remember']), 'restoreKcSession clears rejected kc_remember cookie');

// 9. restoreLocalSession() rejects remember cookies issued before kc_force_logout_at
$localForcePdo = new class($now) {
    private int $now;
    public function __construct(int $now) { $this->now = $now; }
    public function prepare(string $sql): object {
        $now = $this->now;
        return new class($now) {
            private int $now;
            public function __construct(int $now) { $this->now = $now; }
            public function execute(array $p = []): bool { return true; }
            public function fetch(): array {
                return [
                    'id'                    => 42,
                    'email'                 => 'alice@example.test',
                    'username'              => 'alice',
                    'local_remember_expiry' => ($this->now - 100) + 86400,
                ];
            }
        };
    }
};
$sForceLocal = [];
$cForceLocal = ['local_remember' => str_repeat('b', 64)];
$mgrForceLocal = testAuthManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => ''],
    [
        'db'      => static fn() => $localForcePdo,
        'setting' => static fn(string $k, string $d = ''): string => $k === 'kc_force_logout_at' ? (string)($now - 10) : $d,
    ],
    $sForceLocal, $cForceLocal, $now
);
assertSame(false, $mgrForceLocal->restoreLocalSession(), 'restoreLocalSession rejects remember cookie older than kc_force_logout_at');
assertSame(false, isset($cForceLocal['local_remember']), 'restoreLocalSession clears rejected local_remember cookie');

// 10. kc_force_logout_at works identically with Unix timestamp strings (isLoggedIn) and legacy datetime strings (restoreKcSession / restoreLocalSession)
$sUnix = ['kc_logged_in' => true, 'kc_logged_in_at' => $now - 100, 'user_id' => 8, 'kc_access_token' => 'tok', 'kc_access_token_exp' => $now + 300];
$cUnix = [];
$mgrUnix = testAuthManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    [
        'db'      => static fn() => $db5,
        'setting' => static fn(string $k, string $d = ''): string => $k === 'kc_force_logout_at' ? (string)($now - 20) : $d,
    ],
    $sUnix, $cUnix, $now
);
assertSame(false, $mgrUnix->isLoggedIn(), 'kc_force_logout_at Unix timestamp invalidates older session');

$dbForceKc = new FakeAuthDb([
    'kc_refresh_token' => $mgr->encrypt('rt-initial'),
    'kc_token_expiry'  => $now + 3600,
]);
$sDtKc = [];
$cDtKc = ['kc_remember' => $cForceKcTmp['kc_remember']];
$mgrDtKc = testAuthManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    [
        'db'      => static fn() => $dbForceKc,
        'setting' => static fn(string $k, string $d = ''): string => $k === 'kc_force_logout_at' ? date('Y-m-d H:i:s', $now - 10) : $d,
    ],
    $sDtKc, $cDtKc, $now
);
assertSame(false, $mgrDtKc->restoreKcSession(), 'restoreKcSession rejects remember cookie older than datetime kc_force_logout_at');

$sDtLocal = [];
$cDtLocal = ['local_remember' => str_repeat('b', 64)];
$mgrDtLocal = testAuthManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => ''],
    [
        'db'      => static fn() => $localForcePdo,
        'setting' => static fn(string $k, string $d = ''): string => $k === 'kc_force_logout_at' ? date('Y-m-d H:i:s', $now - 10) : $d,
    ],
    $sDtLocal, $cDtLocal, $now
);
assertSame(false, $mgrDtLocal->restoreLocalSession(), 'restoreLocalSession rejects remember cookie older than datetime kc_force_logout_at');

// 11. Legacy datetime kc_force_logout_at stays timezone-portable east of UTC (WPC-015)
$prevTz = date_default_timezone_get();
date_default_timezone_set('Europe/Paris');
try {
    $sTz = ['kc_logged_in' => true, 'kc_logged_in_at' => $now - 100, 'user_id' => 8, 'kc_access_token' => 'tok', 'kc_access_token_exp' => $now + 300];
    $cTz = [];
    $mgrTz = testAuthManager(
        ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
        [
            'db'      => static fn() => $db5,
            'setting' => static fn(string $k, string $d = ''): string => $k === 'kc_force_logout_at' ? date('Y-m-d H:i:s', $now - 20) : $d,
        ],
        $sTz, $cTz, $now
    );
    assertSame(false, $mgrTz->isLoggedIn(), 'kc_force_logout_at datetime invalidates older session under Europe/Paris');
} finally {
    date_default_timezone_set($prevTz);
}

// 12. clearAuthSession clears sa_preview_group_id and csrf_token (WPC-005)
$sPrev = ['kc_logged_in' => true, 'user_id' => 12, 'sa_preview_group_id' => 3, 'csrf_token' => 'old-tok'];
$cPrev = [];
$mgrPrev = testAuthManager(['ENCRYPTION_KEY' => $key, 'KC_URL' => ''], [], $sPrev, $cPrev, $now);
$mgrPrev->clearAuthSession();
assertSame(false, isset($sPrev['sa_preview_group_id']), 'clearAuthSession clears sa_preview_group_id');
assertSame(false, isset($sPrev['csrf_token']), 'clearAuthSession rotates/unsets csrf_token');

// 13. isLocalLoggedIn checks DB existence (memoized) and clears deleted user sessions (WPC-006)
$localDeletedDb = new class {
    public int $selectCount = 0;
    public function prepare(string $sql): object {
        $this->selectCount++;
        return new class {
            public function execute(array $p = []): bool { return true; }
            public function fetch() { return false; }
        };
    }
};
$sDel = ['local_logged_in' => true, 'local_logged_in_at' => $now - 5, 'user_id' => 77];
$cDel = [];
$mgrDel = testAuthManager(['ENCRYPTION_KEY' => $key, 'KC_URL' => ''], ['db' => static fn() => $localDeletedDb], $sDel, $cDel, $now);
assertSame(false, $mgrDel->isLocalLoggedIn(), 'isLocalLoggedIn rejects deleted local user');
assertSame(false, isset($sDel['local_logged_in']), 'isLocalLoggedIn clears session of deleted local user');

$localAliveDb = new class {
    public int $selectCount = 0;
    public function prepare(string $sql): object {
        $this->selectCount++;
        return new class {
            public function execute(array $p = []): bool { return true; }
            public function fetch() { return ['1' => 1]; }
        };
    }
};
$sAlive = ['local_logged_in' => true, 'local_logged_in_at' => $now - 5, 'user_id' => 78];
$cAlive = [];
$mgrAlive = testAuthManager(['ENCRYPTION_KEY' => $key, 'KC_URL' => ''], ['db' => static fn() => $localAliveDb], $sAlive, $cAlive, $now);
assertSame(true, $mgrAlive->isLocalLoggedIn(), 'isLocalLoggedIn accepts existing local user');
assertSame(78, $mgrAlive->currentUserId(), 'currentUserId reuses memoized local user DB check');
assertSame(1, $localAliveDb->selectCount, 'isLocalLoggedIn queries DB only once per request');

// 14. restoreLocalSession hashes token lookup, rotates token on restore, and expires bad cookies (WPC-005/WPC-006)
$rawTok = str_repeat('a', 64);
$localRotDb = new class($now) {
    public array $selectParams = [];
    public array $updateParams = [];
    private int $now;
    public function __construct(int $now) { $this->now = $now; }
    public function prepare(string $sql): object {
        $self = $this;
        $isUpdate = stripos(ltrim($sql), 'UPDATE') === 0;
        $now = $this->now;
        return new class($self, $isUpdate, $now) {
            private object $self;
            private bool $isUpdate;
            private int $now;
            public function __construct(object $self, bool $isUpdate, int $now) {
                $this->self = $self; $this->isUpdate = $isUpdate; $this->now = $now;
            }
            public function execute(array $p = []): bool {
                if ($this->isUpdate) { $this->self->updateParams = $p; } else { $this->self->selectParams = $p; }
                return true;
            }
            public function fetch() {
                return [
                    'id'                    => 55,
                    'email'                 => 'bob@example.test',
                    'username'              => 'bob',
                    'local_remember_expiry' => $this->now + 86400 + 1,
                ];
            }
        };
    }
};
$sRot = [];
$cRot = ['local_remember' => $rawTok, 'ac_global_logout' => (string)$now];
$writtenCookies = [];
$mgrRot = testAuthManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => ''],
    [
        'db'           => static fn() => $localRotDb,
        'cookieWriter' => static function (string $n, string $v, array $o) use (&$writtenCookies): void {
            $writtenCookies[$n] = $v;
        },
    ],
    $sRot, $cRot, $now
);
assertSame(true, $mgrRot->restoreLocalSession(), 'restoreLocalSession restores valid remembered session');
assertSame(hash('sha256', $rawTok), $localRotDb->selectParams[':tok_hash'] ?? null, 'restoreLocalSession queries SHA-256 hash of local_remember cookie');
assertSame(false, array_key_exists(':tok_raw', $localRotDb->selectParams), 'restoreLocalSession never binds raw token (blocks pass-the-hash)');
assertSame(true, isset($writtenCookies['local_remember']) && $writtenCookies['local_remember'] !== $rawTok && strlen($writtenCookies['local_remember']) === 64, 'restoreLocalSession rotates local_remember cookie');
assertSame(hash('sha256', (string)($writtenCookies['local_remember'] ?? '')), $localRotDb->updateParams[':tok'] ?? null, 'restoreLocalSession persists SHA-256 hash of rotated token');
assertSame(true, ($sRot['local_logged_in_at'] ?? 0) > $now, 'restoreLocalSession sets local_logged_in_at strictly past same-second ac_global_logout');

$sBad = [];
$cBad = ['local_remember' => 'not-64-hex'];
$badExpired = [];
$mgrBad = testAuthManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => ''],
    [
        'db'           => static fn() => $localDeletedDb,
        'cookieWriter' => static function (string $n, string $v, array $o) use (&$badExpired): void {
            $badExpired[$n] = $o['expires'] ?? 0;
        },
    ],
    $sBad, $cBad, $now
);
assertSame(false, $mgrBad->restoreLocalSession(), 'restoreLocalSession rejects malformed local_remember cookie');
assertSame(true, isset($badExpired['local_remember']) && $badExpired['local_remember'] < $now, 'restoreLocalSession expires malformed local_remember cookie');

// 15. Opt-in AUTH_COOKIE_SCOPE_BASE_PATH remember cookie scoping (WPC-022)
$sDefScope = [];
$cDefScope = [];
$defCookieOpts = [];
$mgrDefScope = testAuthManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'BASE_URL' => '/preprod'],
    [
        'cookieWriter' => static function (string $n, string $v, array $o) use (&$defCookieOpts): void {
            $defCookieOpts[] = [$n, $o['path'] ?? null, $v === '' ? 'expire' : 'set'];
        },
    ],
    $sDefScope, $cDefScope, $now
);
assertSame('/', $mgrDefScope->rememberCookiePath(), 'rememberCookiePath defaults to / when AUTH_COOKIE_SCOPE_BASE_PATH is unset');
assertSame(['/'], $mgrDefScope->rememberCookieExpirePaths(), 'rememberCookieExpirePaths defaults to [/]');
$mgrDefScope->setRememberCookie(42);
$mgrDefScope->clearKcSession();
assertSame([['kc_remember', '/', 'set'], ['kc_remember', '/', 'expire']], $defCookieOpts, 'default mode writes and expires kc_remember at /');

$sOptScope = [];
$cOptScope = [];
$optCookieOpts = [];
$mgrOptScope = testAuthManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'BASE_URL' => '/preprod', 'AUTH_COOKIE_SCOPE_BASE_PATH' => true],
    [
        'cookieWriter' => static function (string $n, string $v, array $o) use (&$optCookieOpts): void {
            $optCookieOpts[] = [$n, $o['path'] ?? null, $v === '' ? 'expire' : 'set'];
        },
    ],
    $sOptScope, $cOptScope, $now
);
assertSame('/preprod/', $mgrOptScope->rememberCookiePath(), 'rememberCookiePath scopes to /preprod/ when AUTH_COOKIE_SCOPE_BASE_PATH=true');
assertSame(['/preprod/', '/'], $mgrOptScope->rememberCookieExpirePaths(), 'rememberCookieExpirePaths clears both scoped and legacy root paths');
$mgrOptScope->setRememberCookie(42);
$mgrOptScope->clearKcSession();
assertSame(
    [['kc_remember', '/preprod/', 'set'], ['kc_remember', '/preprod/', 'expire'], ['kc_remember', '/', 'expire']],
    $optCookieOpts,
    'opt-in base-path scoping writes kc_remember at /preprod/ and expires both /preprod/ and legacy /'
);

$sRootScope = [];
$cRootScope = [];
$mgrRootScope = testAuthManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => '', 'BASE_URL' => '', 'AUTH_COOKIE_SCOPE_BASE_PATH' => true],
    [],
    $sRootScope, $cRootScope, $now
);
assertSame('/', $mgrRootScope->rememberCookiePath(), 'rememberCookiePath normalizes empty BASE_URL to /');
assertSame(['/'], $mgrRootScope->rememberCookieExpirePaths(), 'rememberCookieExpirePaths deduplicates root path when BASE_URL is empty');

// 16. restoreKcSession() rotates remember cookie BEFORE userinfo HTTP GET (prevents cookie/DB desync on transient failure)
$sOrderTmp = [];
$cOrderTmp = [];
$mgrOrderHelper = testAuthManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    ['db' => static fn() => $db2],
    $sOrderTmp, $cOrderTmp, $now
);
$mgrOrderHelper->setRememberCookie(5, $db2->userRow['kc_refresh_token']);
$orderEvents = [];
$sOrder = [];
$cOrder = ['kc_remember' => $cOrderTmp['kc_remember']];
$mgrOrder = testAuthManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered', 'STORE_KC_USER_DATA' => false],
    [
        'db' => static fn() => $db2,
        'httpPost' => static fn(string $url, array $fields): array => [
            'status' => 200,
            'body'   => json_encode(['access_token' => 'at-order', 'expires_in' => 300, 'refresh_token' => 'rt-order-2']),
            'error'  => '',
        ],
        'httpGetBearer' => static function (string $url, string $tok) use (&$orderEvents): array {
            $orderEvents[] = 'userinfo';
            return ['status' => 503, 'body' => '', 'error' => 'upstream down'];
        },
        'cookieWriter' => static function (string $n, string $v, array $o) use (&$orderEvents): void {
            if ($n === 'kc_remember' && $v !== '') {
                $orderEvents[] = 'cookie';
            }
        },
    ],
    $sOrder, $cOrder, $now
);
assertSame(false, $mgrOrder->restoreKcSession(), 'restoreKcSession returns false when userinfo fails');
assertSame(['cookie', 'userinfo'], $orderEvents, 'restoreKcSession updates remember cookie before calling userinfo');
assertSame(false, str_contains((string)file_get_contents(dirname(__DIR__) . '/includes/auth-session.php'), 'kc_is_admin'), 'auth-session.php has no unused kc_is_admin references');
