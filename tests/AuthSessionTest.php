<?php
// Tests for includes/auth-session.php (AuthSessionManager: AES-256-GCM, legacy CBC fallback,
// tamper rejection, ac_global_logout, kc_force_logout_at, 5xx vs invalid_grant).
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
                $db->userRow['kc_refresh_token'] = $params[':rt'];
                $db->userRow['kc_token_expiry']  = $params[':exp'] ?? 0;
            }
        });
    }
}

$key = str_repeat('a', 32);
$now = 1700000000;

// 1. AES-256-GCM round-trip + tamper rejection + legacy CBC fallback
$s1 = []; $c1 = [];
$mgr = new AuthSessionManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    static fn() => null,
    static fn(string $k, string $d = ''): string => $d,
    static fn(): int => $now,
    null, null,
    static function (string $n, string $v, array $o): void {},
    static function (): void {},
    static fn(): bool => true,
    static fn(string $sql): string => $sql,
    $s1, $c1
);

$enc = $mgr->encrypt('refresh-token-value');
assertSame(true, str_starts_with($enc, AuthSessionManager::GCM_PREFIX), 'encrypt uses v2: AES-256-GCM prefix');
assertSame('refresh-token-value', $mgr->decrypt($enc), 'AES-256-GCM round-trip matches');

// Tamper with a byte of the ciphertext -> GCM must reject
$raw = base64_decode(substr($enc, strlen(AuthSessionManager::GCM_PREFIX)), true);
$raw[strlen($raw) - 1] = chr(ord($raw[strlen($raw) - 1]) ^ 0xFF);
$tampered = AuthSessionManager::GCM_PREFIX . base64_encode($raw);
assertSame(false, $mgr->decrypt($tampered), 'tampered GCM payload is rejected');

// Legacy AES-256-CBC payload still decrypts transparently
$iv = random_bytes(openssl_cipher_iv_length('aes-256-cbc'));
$legacyCipher = base64_encode($iv . openssl_encrypt('legacy-secret', 'aes-256-cbc', $key, 0, $iv));
assertSame('legacy-secret', $mgr->decrypt($legacyCipher), 'legacy CBC ciphertext decrypts transparently');

// 2. Single DB lookup across isLoggedIn() + getAccessToken() when access token is expired
$db2 = new FakeAuthDb([
    'kc_refresh_token' => $mgr->encrypt('rt-initial'),
    'kc_token_expiry'  => $now + 3600,
]);
$s2 = ['kc_logged_in' => true, 'kc_logged_in_at' => $now - 10, 'user_id' => 5];
$c2 = [];
$mgr2 = new AuthSessionManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered', 'KC_CLIENT_ID' => 'c', 'KC_CLIENT_SECRET' => 's'],
    static fn() => $db2,
    static fn(string $k, string $d = ''): string => $d,
    static fn(): int => $now,
    static fn(string $url, array $fields): array => [
        'status' => 200,
        'body'   => json_encode(['access_token' => 'at-new', 'expires_in' => 300, 'refresh_token' => 'rt-rotated']),
        'error'  => '',
    ],
    null,
    static function (string $n, string $v, array $o): void {},
    static function (): void {},
    static fn(): bool => true,
    static fn(string $sql): string => $sql,
    $s2, $c2
);
assertSame(true, $mgr2->isLoggedIn(), 'isLoggedIn succeeds and refreshes token');
assertSame(1, $db2->selectCount, 'isLoggedIn + getAccessToken share a single DB SELECT');
assertSame('at-new', $s2['kc_access_token'], 'refreshed access token stored in session');

// 3. Transient 5xx from Keycloak preserves DB refresh token & session
$db3 = new FakeAuthDb(['kc_refresh_token' => $mgr->encrypt('rt-keep'), 'kc_token_expiry' => $now + 3600]);
$s3 = ['kc_logged_in' => true, 'kc_logged_in_at' => $now - 10, 'user_id' => 6];
$c3 = [];
$mgr3 = new AuthSessionManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    static fn() => $db3,
    static fn(string $k, string $d = ''): string => $d,
    static fn(): int => $now,
    static fn(string $url, array $fields): array => ['status' => 503, 'body' => 'Service Unavailable', 'error' => ''],
    null,
    static function (string $n, string $v, array $o): void {},
    static function (): void {},
    static fn(): bool => true,
    static fn(string $sql): string => $sql,
    $s3, $c3
);
assertSame(false, $mgr3->getAccessToken(6), '503 returns false access token');
assertSame(true, !empty($db3->userRow['kc_refresh_token']), '503 preserves DB refresh token');
assertSame(true, !empty($s3['kc_logged_in']), '503 preserves session login flag');

// 4. invalid_grant from Keycloak drops DB refresh token & clears session
$db4 = new FakeAuthDb(['kc_refresh_token' => $mgr->encrypt('rt-revoked'), 'kc_token_expiry' => $now + 3600]);
$s4 = ['kc_logged_in' => true, 'kc_logged_in_at' => $now - 10, 'user_id' => 7];
$c4 = [];
$mgr4 = new AuthSessionManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    static fn() => $db4,
    static fn(string $k, string $d = ''): string => $d,
    static fn(): int => $now,
    static fn(string $url, array $fields): array => ['status' => 400, 'body' => '{"error":"invalid_grant"}', 'error' => ''],
    null,
    static function (string $n, string $v, array $o): void {},
    static function (): void {},
    static fn(): bool => true,
    static fn(string $sql): string => $sql,
    $s4, $c4
);
assertSame(false, $mgr4->getAccessToken(7), 'invalid_grant returns false');
assertSame(null, $db4->userRow['kc_refresh_token'], 'invalid_grant nulls DB refresh token');
assertSame(false, isset($s4['kc_logged_in']), 'invalid_grant clears session');

// 5. ac_global_logout and kc_force_logout_at invalidate active sessions
$db5 = new FakeAuthDb(['kc_refresh_token' => $mgr->encrypt('rt-ok'), 'kc_token_expiry' => $now + 3600]);
$s5 = ['kc_logged_in' => true, 'kc_logged_in_at' => $now - 100, 'user_id' => 8, 'kc_access_token' => 'tok', 'kc_access_token_exp' => $now + 300];
$c5 = ['ac_global_logout' => (string)($now - 50)];
$mgr5 = new AuthSessionManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    static fn() => $db5,
    static fn(string $k, string $d = ''): string => $d,
    static fn(): int => $now,
    null, null,
    static function (string $n, string $v, array $o): void {},
    static function (): void {},
    static fn(): bool => true,
    static fn(string $sql): string => $sql,
    $s5, $c5
);
assertSame(false, $mgr5->isLoggedIn(), 'ac_global_logout invalidates older session');
assertSame(false, isset($s5['kc_logged_in']), 'invalidated session is cleared');

$s6 = ['kc_logged_in' => true, 'kc_logged_in_at' => $now - 100, 'user_id' => 8, 'kc_access_token' => 'tok', 'kc_access_token_exp' => $now + 300];
$c6 = [];
$mgr6 = new AuthSessionManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    static fn() => $db5,
    static fn(string $k, string $d = ''): string => $k === 'kc_force_logout_at' ? gmdate('Y-m-d H:i:s', $now - 20) : $d,
    static fn(): int => $now,
    null, null,
    static function (string $n, string $v, array $o): void {},
    static function (): void {},
    static fn(): bool => true,
    static fn(string $sql): string => $sql,
    $s6, $c6
);
assertSame(false, $mgr6->isLoggedIn(), 'kc_force_logout_at invalidates older session');

// 6. currentUserId() always validates session first and returns 0 when unauthenticated
assertSame(5, $mgr2->currentUserId(), 'currentUserId returns verified KC user_id');
assertSame(1, $db2->selectCount, 'currentUserId reuses memoized verification without extra DB SELECT');

$s7 = ['user_id' => 99]; // stale user_id without kc_logged_in flag
$c7 = [];
$mgr7 = new AuthSessionManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    static fn() => $db5,
    static fn(string $k, string $d = ''): string => $d,
    static fn(): int => $now,
    null, null,
    static function (string $n, string $v, array $o): void {},
    static function (): void {},
    static fn(): bool => true,
    static fn(string $sql): string => $sql,
    $s7, $c7
);
assertSame(0, $mgr7->currentUserId(), 'currentUserId returns 0 when session is not authenticated even if user_id is present');

// Local auth mode: currentUserId returns local user_id only when local_logged_in is true
$s8 = ['local_logged_in' => true, 'local_logged_in_at' => $now - 5, 'user_id' => 42];
$c8 = [];
$mgr8 = new AuthSessionManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => ''],
    static fn() => null,
    static fn(string $k, string $d = ''): string => $d,
    static fn(): int => $now,
    null, null,
    static function (string $n, string $v, array $o): void {},
    static function (): void {},
    static fn(): bool => true,
    static fn(string $sql): string => $sql,
    $s8, $c8
);
assertSame(42, $mgr8->currentUserId(), 'currentUserId returns user_id in local auth mode');

$s9 = ['user_id' => 42]; // local_logged_in missing
$c9 = [];
$mgr9 = new AuthSessionManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => ''],
    static fn() => null,
    static fn(string $k, string $d = ''): string => $d,
    static fn(): int => $now,
    null, null,
    static function (string $n, string $v, array $o): void {},
    static function (): void {},
    static fn(): bool => true,
    static fn(string $sql): string => $sql,
    $s9, $c9
);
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
$mgr10 = new AuthSessionManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    static fn() => null,
    static fn(string $k, string $d = ''): string => $d,
    static fn(): int => $now,
    null, null,
    static function (string $n, string $v, array $o) use (&$expiredCookies): void {
        $expiredCookies[$n] = [$v, $o['expires'] ?? 0];
    },
    static function (): void {},
    static fn(): bool => true,
    static fn(string $sql): string => $sql,
    $s10, $c10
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
$mgrForceKcHelper = new AuthSessionManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    static fn() => null,
    static fn(string $k, string $d = ''): string => $d,
    static fn(): int => $now - 100,
    null, null,
    static function (string $n, string $v, array $o): void {},
    static function (): void {},
    static fn(): bool => true,
    static fn(string $sql): string => $sql,
    $sForceKcTmp, $cForceKcTmp
);
$mgrForceKcHelper->setRememberCookie(5);
$sForceKc = [];
$cForceKc = ['kc_remember' => $cForceKcTmp['kc_remember']];
$mgrForceKc = new AuthSessionManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    static fn() => $db2,
    static fn(string $k, string $d = ''): string => $k === 'kc_force_logout_at' ? (string)($now - 10) : $d,
    static fn(): int => $now,
    null, null,
    static function (string $n, string $v, array $o): void {},
    static function (): void {},
    static fn(): bool => true,
    static fn(string $sql): string => $sql,
    $sForceKc, $cForceKc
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
$mgrForceLocal = new AuthSessionManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => ''],
    static fn() => $localForcePdo,
    static fn(string $k, string $d = ''): string => $k === 'kc_force_logout_at' ? (string)($now - 10) : $d,
    static fn(): int => $now,
    null, null,
    static function (string $n, string $v, array $o): void {},
    static function (): void {},
    static fn(): bool => true,
    static fn(string $sql): string => $sql,
    $sForceLocal, $cForceLocal
);
assertSame(false, $mgrForceLocal->restoreLocalSession(), 'restoreLocalSession rejects remember cookie older than kc_force_logout_at');
assertSame(false, isset($cForceLocal['local_remember']), 'restoreLocalSession clears rejected local_remember cookie');

// 10. kc_force_logout_at works identically with Unix timestamp strings (isLoggedIn) and legacy datetime strings (restoreKcSession / restoreLocalSession)
$sUnix = ['kc_logged_in' => true, 'kc_logged_in_at' => $now - 100, 'user_id' => 8, 'kc_access_token' => 'tok', 'kc_access_token_exp' => $now + 300];
$cUnix = [];
$mgrUnix = new AuthSessionManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    static fn() => $db5,
    static fn(string $k, string $d = ''): string => $k === 'kc_force_logout_at' ? (string)($now - 20) : $d,
    static fn(): int => $now,
    null, null,
    static function (string $n, string $v, array $o): void {},
    static function (): void {},
    static fn(): bool => true,
    static fn(string $sql): string => $sql,
    $sUnix, $cUnix
);
assertSame(false, $mgrUnix->isLoggedIn(), 'kc_force_logout_at Unix timestamp invalidates older session');

$sDtKc = [];
$cDtKc = ['kc_remember' => $cForceKcTmp['kc_remember']];
$mgrDtKc = new AuthSessionManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => 'https://kc.test', 'KC_REALM' => 'altered'],
    static fn() => $dbForceKc,
    static fn(string $k, string $d = ''): string => $k === 'kc_force_logout_at' ? gmdate('Y-m-d H:i:s', $now - 10) : $d,
    static fn(): int => $now,
    null, null,
    static function (string $n, string $v, array $o): void {},
    static function (): void {},
    static fn(): bool => true,
    static fn(string $sql): string => $sql,
    $sDtKc, $cDtKc
);
assertSame(false, $mgrDtKc->restoreKcSession(), 'restoreKcSession rejects remember cookie older than datetime kc_force_logout_at');

$sDtLocal = [];
$cDtLocal = ['local_remember' => str_repeat('b', 64)];
$mgrDtLocal = new AuthSessionManager(
    ['ENCRYPTION_KEY' => $key, 'KC_URL' => ''],
    static fn() => $localForcePdo,
    static fn(string $k, string $d = ''): string => $k === 'kc_force_logout_at' ? gmdate('Y-m-d H:i:s', $now - 10) : $d,
    static fn(): int => $now,
    null, null,
    static function (string $n, string $v, array $o): void {},
    static function (): void {},
    static fn(): bool => true,
    static fn(string $sql): string => $sql,
    $sDtLocal, $cDtLocal
);
assertSame(false, $mgrDtLocal->restoreLocalSession(), 'restoreLocalSession rejects remember cookie older than datetime kc_force_logout_at');
