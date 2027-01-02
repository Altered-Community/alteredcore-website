<?php
/**
 * Deep authentication & session manager (Keycloak + local auth fallback).
 *
 * Breaks the circular runtime dependency between includes/functions.php and
 * includes/func.keycloak.php, eliminates duplicate DB token queries in a single
 * request, and upgrades token/cookie encryption to authenticated AES-256-GCM
 * (`v2:` prefix) with transparent legacy AES-256-CBC read fallback.
 */

require_once __DIR__ . '/auth-token-cipher.php';
require_once __DIR__ . '/service-client.php';

final class AuthSessionManager
{
    public const GCM_PREFIX = AuthTokenCipher::GCM_PREFIX;
    public const REMEMBER_TTL_SECS = 15 * 86400;

    private AuthTokenCipher $cipher;

    /** @var callable(): ?PDO */
    private $dbProvider;
    /** @var callable(string, string): string */
    private $settingReader;
    /** @var callable(): int */
    private $clock;
    /** @var callable(string, array<string, mixed>): array{status: int, body: ?string, error: string} */
    private $httpPost;
    /** @var callable(string, string): array{status: int, body: ?string, error: string} */
    private $httpGetBearer;
    /** @var callable(string, string, array<string, mixed>): void */
    private $cookieWriter;
    /** @var callable(): void */
    private $sessionRegenerator;
    /** @var callable(): bool */
    private $isHttps;
    /** @var callable(string): string */
    private $sqlRewriter;

    /** @var array<string, mixed> */
    private array $config;

    /** @var array<string, mixed> */
    private array $sessionRef;
    private bool $useSuperglobalSession;

    /** @var array<string, mixed> */
    private array $cookiesRef;
    private bool $useSuperglobalCookies;

    /** Per-request memoization caches (single DB lookup per user per request). */
    private ?int $verifiedUserId = null;
    private ?int $verifiedLocalUserId = null;
    private bool $kcRestoreAttempted = false;
    private bool $localRestoreAttempted = false;
    /** @var array<int, bool> */
    private array $transientFailed = [];
    /** @var array<int, array<string, mixed>|false> */
    private array $userTokenRowCache = [];

    private static ?self $defaultInstance = null;

    /**
     * @param array<string, mixed> $config
     * @param array{
     *   db?: ?callable(): ?PDO,
     *   setting?: ?callable(string, string): string,
     *   clock?: ?callable(): int,
     *   httpPost?: ?callable(string, array<string, mixed>): array{status: int, body: ?string, error: string},
     *   httpGetBearer?: ?callable(string, string): array{status: int, body: ?string, error: string},
     *   cookieWriter?: ?callable(string, string, array<string, mixed>): void,
     *   sessionRegenerator?: ?callable(): void,
     *   isHttps?: ?callable(): bool,
     *   sqlRewriter?: ?callable(string): string
     * } $deps
     * @param array<string, mixed>|null $sessionOverride
     * @param array<string, mixed>|null $cookiesOverride
     */
    public function __construct(
        array $config = [],
        array $deps = [],
        ?array &$sessionOverride = null,
        ?array &$cookiesOverride = null
    ) {
        $this->config             = $config;
        $this->cipher             = new AuthTokenCipher((string)$this->cfg('ENCRYPTION_KEY', ''));
        $this->dbProvider         = $deps['db']                 ?? static fn() => function_exists('getDB') ? getDB() : null;
        $this->settingReader      = $deps['setting']            ?? static fn(string $k, string $d = ''): string => function_exists('getSetting') ? getSetting($k, $d) : $d;
        $this->clock              = $deps['clock']              ?? static fn(): int => time();
        $this->httpPost           = $deps['httpPost']           ?? [self::class, 'defaultHttpPost'];
        $this->httpGetBearer      = $deps['httpGetBearer']      ?? [self::class, 'defaultHttpGetBearer'];
        $this->cookieWriter       = $deps['cookieWriter']       ?? [self::class, 'defaultCookieWriter'];
        $this->sessionRegenerator = $deps['sessionRegenerator'] ?? [self::class, 'defaultSessionRegenerator'];
        $this->isHttps            = $deps['isHttps']            ?? static fn(): bool => function_exists('request_is_https') ? request_is_https() : false;
        $this->sqlRewriter        = $deps['sqlRewriter']        ?? static fn(string $sql): string => function_exists('q') ? q($sql) : $sql;

        if ($sessionOverride !== null) {
            $this->sessionRef = &$sessionOverride;
            $this->useSuperglobalSession = false;
        } else {
            $this->sessionRef = [];
            $this->useSuperglobalSession = true;
        }

        if ($cookiesOverride !== null) {
            $this->cookiesRef = &$cookiesOverride;
            $this->useSuperglobalCookies = false;
        } else {
            $this->cookiesRef = [];
            $this->useSuperglobalCookies = true;
        }
    }

    public static function default(): self
    {
        if (self::$defaultInstance === null) {
            self::$defaultInstance = new self();
        }
        return self::$defaultInstance;
    }

    public static function setDefault(?self $manager): void
    {
        self::$defaultInstance = $manager;
    }

    private function cfg(string $key, $default = '')
    {
        if (array_key_exists($key, $this->config)) {
            return $this->config[$key];
        }
        return defined($key) ? constant($key) : $default;
    }

    private function &session(): array
    {
        if ($this->useSuperglobalSession) {
            if (session_status() === PHP_SESSION_NONE && !headers_sent()) {
                session_start();
            }
            if (!isset($_SESSION) || !is_array($_SESSION)) {
                $_SESSION = [];
            }
            return $_SESSION;
        }
        return $this->sessionRef;
    }

    private function &cookies(): array
    {
        if ($this->useSuperglobalCookies) {
            return $_COOKIE;
        }
        return $this->cookiesRef;
    }

    private function now(): int
    {
        return ($this->clock)();
    }

    // ── Authenticated Encryption (delegated to AuthTokenCipher) ──────────────

    public function encrypt(string $plaintext): string
    {
        return $this->cipher->encrypt($plaintext);
    }

    /** @return string|false */
    public function decrypt(string $ciphertext, bool $allowLegacyCbc = true)
    {
        return $this->cipher->decrypt($ciphertext, $allowLegacyCbc);
    }

    /** @return string|false */
    public function decryptAuthenticated(string $ciphertext)
    {
        return $this->cipher->decryptAuthenticated($ciphertext);
    }

    // ── Session Clearing & Global Logout ────────────────────────────────────

    public function clearKcSession(): void
    {
        $session = &$this->session();
        foreach ([
            'kc_logged_in', 'kc_logged_in_at', 'kc_sub', 'kc_email',
            'kc_username', 'kc_id_token', 'kc_access_token',
            'kc_access_token_exp', 'sa_preview_group_id', 'user_id',
        ] as $key) {
            unset($session[$key]);
        }
        $this->verifiedUserId = null;
        $this->expireAuthCookie('kc_remember');
    }

    public function clearAuthSession(): void
    {
        $session = &$this->session();
        foreach ([
            'admin_logged_in', 'admin_logged_in_at', 'admin_username', 'admin_pw_fp',
            'local_logged_in', 'local_logged_in_at', 'local_email', 'local_username',
            'kc_logged_in', 'kc_logged_in_at', 'kc_sub', 'kc_email', 'kc_username', 'kc_id_token',
            'kc_access_token', 'kc_access_token_exp', 'kc_return_url',
            'sa_preview_group_id', 'csrf_token', 'user_id',
        ] as $key) {
            unset($session[$key]);
        }
        foreach (['kc_remember', 'local_remember'] as $cookieName) {
            $this->expireAuthCookie($cookieName);
        }
        $this->verifiedUserId = null;
        $this->verifiedLocalUserId = null;
    }

    public function clearLocalSession(): void
    {
        $session = &$this->session();
        foreach (['local_logged_in', 'local_logged_in_at', 'local_email', 'local_username', 'sa_preview_group_id', 'user_id'] as $key) {
            unset($session[$key]);
        }
        $this->verifiedLocalUserId = null;
        $this->expireAuthCookie('local_remember');
    }

    /**
     * Cookie path for `kc_remember` and `local_remember`.
     * Defaults to `'/'` for backward compatibility with active subdirectory cookies.
     * Define `AUTH_COOKIE_SCOPE_BASE_PATH = true` to isolate remember cookies per
     * `BASE_URL` installation path (matching the PHP session cookie `$__basePath`).
     * `ac_global_logout` intentionally remains scoped to `'/'`.
     */
    public function rememberCookiePath(): string
    {
        if (!(bool)$this->cfg('AUTH_COOKIE_SCOPE_BASE_PATH', false)) {
            return '/';
        }
        $base = trim((string)$this->cfg('BASE_URL', ''));
        if ($base === '' || $base === '/') {
            return '/';
        }
        return '/' . trim($base, '/') . '/';
    }

    /**
     * All cookie paths to expire when clearing a remember cookie.
     * When `AUTH_COOKIE_SCOPE_BASE_PATH` is enabled on a subdirectory install, clears
     * both the scoped installation path and the legacy root `'/'` path.
     *
     * @return string[]
     */
    public function rememberCookieExpirePaths(): array
    {
        $scoped = $this->rememberCookiePath();
        return $scoped === '/' ? ['/'] : [$scoped, '/'];
    }

    private function expireAuthCookie(string $cookieName): void
    {
        $expires = $this->now() - 3600;
        $secure  = ($this->isHttps)();
        foreach ($this->rememberCookieExpirePaths() as $path) {
            ($this->cookieWriter)($cookieName, '', [
                'expires'  => $expires,
                'path'     => $path,
                'secure'   => $secure,
                'httponly' => true,
                'samesite' => 'Lax',
            ]);
        }
        $cookies = &$this->cookies();
        unset($cookies[$cookieName]);
    }

    public function globalLogoutSessionIsValid(): bool
    {
        $cookies = &$this->cookies();
        if (empty($cookies['ac_global_logout'])) {
            return true;
        }
        $session    = &$this->session();
        $logoutAt   = (int)$cookies['ac_global_logout'];
        $loggedInAt = (int)max(
            $session['kc_logged_in_at']    ?? 0,
            $session['local_logged_in_at'] ?? 0,
            $session['admin_logged_in_at'] ?? 0
        );
        return $loggedInAt > $logoutAt;
    }

    // ── Single Token Row Loader (eliminates duplicate DB queries per request) ─

    /**
     * @return array<string, mixed>|false|null null on DB failure, false when not found, array when found
     */
    private function loadUserTokenRow(int $userId, bool $withProfile = false)
    {
        if (!$withProfile && array_key_exists($userId, $this->userTokenRowCache)) {
            return $this->userTokenRowCache[$userId];
        }
        try {
            $db = ($this->dbProvider)();
            if (!$db) {
                return null;
            }
            $cols = $withProfile
                ? 'kc_refresh_token, kc_token_expiry, kc_sub, email, username'
                : 'kc_refresh_token, kc_token_expiry';
            $stmt = $db->prepare(($this->sqlRewriter)("SELECT {$cols} FROM {users} WHERE id = :id LIMIT 1"));
            $stmt->execute([':id' => $userId]);
            $row = $stmt->fetch();
            $this->userTokenRowCache[$userId] = $row ?: false;
            return $this->userTokenRowCache[$userId];
        } catch (Throwable $e) {
            return null;
        }
    }

    // ── Keycloak Token Persistence & Exchange ───────────────────────────────

    public function saveTokens(int $userId, array $tokens): void
    {
        $session = &$this->session();
        if (!empty($tokens['access_token'])) {
            $session['kc_access_token']     = $tokens['access_token'];
            $session['kc_access_token_exp'] = $this->now() + (int)($tokens['expires_in'] ?? 300);
        }

        $refreshToken = (string)($tokens['refresh_token'] ?? '');
        if ($refreshToken === '') {
            return;
        }

        $rtExp = isset($tokens['refresh_expires_in']) && (int)$tokens['refresh_expires_in'] > 0
            ? $this->now() + (int)$tokens['refresh_expires_in']
            : 0;
        $encrypted = $this->encrypt($refreshToken);

        $db = ($this->dbProvider)();
        if ($db) {
            // The epoch starts anew when nobody was signed in (logout, expiry, forced logout) and
            // otherwise stays, so signing in on a second device keeps the first one remembered.
            // It is assigned first: MySQL reads kc_refresh_token as it was before this UPDATE.
            $db->prepare(($this->sqlRewriter)(
                "UPDATE {users} SET kc_remember_epoch = IF(kc_refresh_token IS NULL OR kc_remember_epoch IS NULL, :epoch, kc_remember_epoch),
                        kc_refresh_token = :rt, kc_token_expiry = :exp
                 WHERE id = :id"
            ))->execute([
                ':epoch' => bin2hex(random_bytes(16)),
                ':rt'    => $encrypted,
                ':exp'   => $rtExp,
                ':id'    => $userId,
            ]);
        }
        $this->userTokenRowCache[$userId] = [
            'kc_refresh_token' => $encrypted,
            'kc_token_expiry'  => $rtExp,
        ];
    }

    public function dropRefreshToken(int $userId): void
    {
        if ($userId > 0) {
            try {
                $db = ($this->dbProvider)();
                if ($db) {
                    $db->prepare(($this->sqlRewriter)(
                        "UPDATE {users} SET kc_refresh_token = NULL, kc_token_expiry = 0 WHERE id = :id"
                    ))->execute([':id' => $userId]);
                }
            } catch (Throwable $e) {
                error_log('[auth-session] dropRefreshToken failed: ' . $e->getMessage());
            }
            unset($this->userTokenRowCache[$userId]);
        }
        $this->clearKcSession();
    }

    /**
     * @return array{tokens: ?array<string, mixed>, rejected: bool}
     */
    public function exchangeRefreshToken(string $refreshToken, bool $includeScope = true): array
    {
        $fields = [
            'grant_type'    => 'refresh_token',
            'client_id'     => (string)$this->cfg('KC_CLIENT_ID', ''),
            'client_secret' => (string)$this->cfg('KC_CLIENT_SECRET', ''),
            'refresh_token' => $refreshToken,
        ];
        $scopes = (string)$this->cfg('KC_SCOPES', '');
        if ($includeScope && $scopes !== '') {
            $fields['scope'] = $scopes;
        }

        $url = rtrim((string)$this->cfg('KC_URL', ''), '/') . '/realms/' . rawurlencode((string)$this->cfg('KC_REALM', '')) . '/protocol/openid-connect/token';
        $res = ($this->httpPost)($url, $fields);

        if ($res['error'] !== '' || $res['body'] === null || $res['body'] === '' || $res['status'] === 0 || $res['status'] >= 500) {
            return ['tokens' => null, 'rejected' => false];
        }

        $data = json_decode($res['body'], true);
        if (!is_array($data)) {
            return ['tokens' => null, 'rejected' => false];
        }

        if (empty($data['access_token'])) {
            $error    = (string)($data['error'] ?? '');
            $rejected = in_array($error, ['invalid_grant', 'invalid_token'], true);
            return ['tokens' => null, 'rejected' => $rejected];
        }

        return ['tokens' => $data, 'rejected' => false];
    }

    /**
     * Shared refresh-token validation, decryption, and exchange flow for
     * `getAccessToken()` and `restoreKcSession()`.
     *
     * @return array{ok: bool, user?: array<string, mixed>, tokens?: array<string, mixed>}
     */
    private function refreshStoredToken(
        int $userId,
        bool $withProfile,
        bool $trackTransient,
        bool $includeScope,
        ?string $expectedRtf = null
    ): array {
        $user = $this->loadUserTokenRow($userId, $withProfile);
        if ($user === null) {
            if ($trackTransient) {
                $this->transientFailed[$userId] = true;
            }
            return ['ok' => false];
        }
        if (!$user || empty($user['kc_refresh_token'])) {
            $this->clearKcSession();
            return ['ok' => false];
        }
        if ($expectedRtf !== null && !$this->rememberFingerprintIsCurrent($userId, $expectedRtf)) {
            // Only clear the caller's stale/replayed cookie; never drop the user's active DB token.
            $this->clearKcSession();
            return ['ok' => false];
        }

        $rtExp = (int)($user['kc_token_expiry'] ?? 0);
        if ($rtExp > 0 && $rtExp <= $this->now()) {
            $this->dropRefreshToken($userId);
            return ['ok' => false];
        }

        $refreshToken = $this->decrypt((string)$user['kc_refresh_token']);
        if (!$refreshToken) {
            $this->dropRefreshToken($userId);
            return ['ok' => false];
        }

        $result = $this->exchangeRefreshToken($refreshToken, $includeScope);
        if ($result['tokens'] === null) {
            if ($result['rejected']) {
                $this->dropRefreshToken($userId);
            } elseif ($trackTransient) {
                $this->transientFailed[$userId] = true;
            }
            return ['ok' => false];
        }

        $this->saveTokens($userId, $result['tokens']);
        return ['ok' => true, 'user' => $user, 'tokens' => $result['tokens']];
    }

    /**
     * @return string|false
     */
    public function getAccessToken(int $userId)
    {
        $kcUrl = (string)$this->cfg('KC_URL', '');
        if ($kcUrl === '' || $userId <= 0) {
            return false;
        }

        $session = &$this->session();
        if (!empty($session['kc_access_token']) && !empty($session['kc_access_token_exp'])) {
            if ((int)$session['kc_access_token_exp'] > $this->now() + 30) {
                unset($this->transientFailed[$userId]);
                return $session['kc_access_token'];
            }
        }

        if (!empty($this->transientFailed[$userId])) {
            return false;
        }

        $refreshed = $this->refreshStoredToken($userId, false, true, true);
        if (!$refreshed['ok']) {
            return false;
        }
        $cookies = &$this->cookies();
        if (!empty($refreshed['tokens']['refresh_token']) && !empty($cookies['kc_remember'])) {
            $this->setRememberCookie($userId);
        }
        return $refreshed['tokens']['access_token'];
    }

    // ── Remember Cookie & Session Restoration ───────────────────────────────

    /**
     * Keyed HMAC-SHA256 fingerprint of the user's `kc_remember_epoch`, or '' when nobody is
     * signed in. Every device signed in since the last logout shares the epoch; logout + relogin
     * draws a new one (see `saveTokens()`) and thereby invalidates all earlier cookies.
     */
    private function currentRememberFingerprint(int $userId): string
    {
        $keyMaterial = (string)$this->cfg('ENCRYPTION_KEY', '');
        if ($keyMaterial === '') {
            return '';
        }
        try {
            $db = ($this->dbProvider)();
            if (!$db) {
                return '';
            }
            $stmt = $db->prepare(($this->sqlRewriter)(
                "SELECT kc_remember_epoch FROM {users} WHERE id = :id AND kc_refresh_token IS NOT NULL LIMIT 1"
            ));
            $stmt->execute([':id' => $userId]);
            $row = $stmt->fetch();
        } catch (Throwable $e) {
            error_log('[auth-session] could not read the remember epoch: ' . $e->getMessage());
            return '';
        }
        $epoch = is_array($row) ? (string)($row['kc_remember_epoch'] ?? '') : '';
        if ($epoch === '') {
            return '';
        }
        $macKey = hash('sha256', 'kc-remember-fp:' . $keyMaterial, true);
        return hash_hmac('sha256', $epoch, $macKey);
    }

    /** Whether a `kc_remember` cookie carrying this fingerprint was issued since the last logout. */
    public function rememberFingerprintIsCurrent(int $userId, string $fingerprint): bool
    {
        $current = $this->currentRememberFingerprint($userId);
        return $current !== '' && hash_equals($current, $fingerprint);
    }

    public function setRememberCookie(int $userId): void
    {
        $cookies        = &$this->cookies();
        $globalLogoutAt = is_scalar($cookies['ac_global_logout'] ?? null) ? (int)$cookies['ac_global_logout'] : 0;
        $issuedAt       = max($this->now(), $globalLogoutAt + 1);
        $expires        = $issuedAt + self::REMEMBER_TTL_SECS;

        $payload = ['uid' => $userId, 'exp' => $expires, 'iat' => $issuedAt];
        $fp      = $this->currentRememberFingerprint($userId);
        if ($fp !== '') {
            $payload['rtf'] = $fp;
        }

        $value = $this->encrypt((string)json_encode($payload));
        ($this->cookieWriter)('kc_remember', $value, [
            'expires'  => $expires,
            'path'     => $this->rememberCookiePath(),
            'secure'   => ($this->isHttps)(),
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
        $cookies['kc_remember'] = $value;
    }

    /**
     * Runs `$callback` under a short MariaDB advisory lock (`ac_auth_u_<userId>`)
     * on real PDO connections to prevent concurrent remember-cookie rotation races.
     *
     * @template T
     * @param callable(): T $callback
     * @return T
     */
    private function withUserAdvisoryLock(?object $db, int $userId, callable $callback)
    {
        if (!($db instanceof PDO) || $userId <= 0) {
            return $callback();
        }
        $lockName = 'ac_auth_u_' . $userId;
        $locked = false;
        try {
            $lockStmt = $db->prepare('SELECT GET_LOCK(:name, 5)');
            $lockStmt->execute([':name' => $lockName]);
            $locked = (int)$lockStmt->fetchColumn() === 1;
        } catch (Throwable $e) {
            $locked = false;
        }
        try {
            return $callback();
        } finally {
            if ($locked) {
                try {
                    $relStmt = $db->prepare('SELECT RELEASE_LOCK(:name)');
                    $relStmt->execute([':name' => $lockName]);
                } catch (Throwable $e) {
                    // Connection dropped; lock is released automatically by MariaDB.
                }
            }
        }
    }

    public function restoreKcSession(): bool
    {
        $cookies = &$this->cookies();
        if (empty($cookies['kc_remember'])) {
            return false;
        }

        $decoded = $this->decryptAuthenticated((string)$cookies['kc_remember']);
        if (!$decoded) {
            $this->clearKcSession();
            return false;
        }

        $data = json_decode($decoded, true);
        if (!is_array($data) || empty($data['uid']) || empty($data['exp']) || (int)$data['exp'] < $this->now()) {
            $this->clearKcSession();
            return false;
        }

        $tokenIat       = isset($data['iat']) && is_numeric($data['iat'])
            ? (int)$data['iat']
            : ((int)$data['exp'] - self::REMEMBER_TTL_SECS);
        $globalLogoutAt = (int)($cookies['ac_global_logout'] ?? 0);
        if ($globalLogoutAt > 0 && $tokenIat <= $globalLogoutAt) {
            $this->clearKcSession();
            return false;
        }
        $forceLogoutAt = self::parseTimestampSetting((string)($this->settingReader)('kc_force_logout_at', '0'));
        if ($forceLogoutAt > 0 && $tokenIat <= $forceLogoutAt) {
            $this->clearKcSession();
            return false;
        }

        $expectedRtf = is_string($data['rtf'] ?? null) ? $data['rtf'] : '';
        if ($expectedRtf === '') {
            $this->clearKcSession();
            return false;
        }

        $userId = (int)$data['uid'];
        try {
            $db = ($this->dbProvider)();
        } catch (Throwable $e) {
            $db = null;
        }

        return $this->withUserAdvisoryLock($db, $userId, function () use ($userId, $expectedRtf, $globalLogoutAt, $db): bool {
            // Re-verify session and reload token row after lock acquisition so a concurrent
            // refresh doesn't reuse a stale cached row or overwrite a freshly established session.
            $session = &$this->session();
            if (!empty($session['kc_logged_in']) && (int)($session['user_id'] ?? 0) === $userId) {
                $this->verifiedUserId = $userId;
                return true;
            }
            if ($db instanceof PDO) {
                unset($this->userTokenRowCache[$userId]);
            }

            $refreshed = $this->refreshStoredToken($userId, true, false, false, $expectedRtf);
            if (!$refreshed['ok']) {
                return false;
            }
            $user   = $refreshed['user'];
            $tokens = $refreshed['tokens'];

            // Sync remember cookie immediately after refreshStoredToken() rotated the DB token
            // so a transient userinfo failure never desyncs DB vs browser cookie.
            $this->setRememberCookie($userId);

            $storeUserData = (bool)$this->cfg('STORE_KC_USER_DATA', true);
            $userInfo      = null;
            if (!$storeUserData) {
                $infoUrl = rtrim((string)$this->cfg('KC_URL', ''), '/') . '/realms/' . rawurlencode((string)$this->cfg('KC_REALM', '')) . '/protocol/openid-connect/userinfo';
                $infoRes = ($this->httpGetBearer)($infoUrl, (string)$tokens['access_token']);
                $userInfo = is_string($infoRes['body']) ? json_decode($infoRes['body'], true) : null;
                if (!is_array($userInfo) || empty($userInfo['sub'])) {
                    $session = &$this->session();
                    unset($session['kc_access_token'], $session['kc_access_token_exp']);
                    return false;
                }
            }

            ($this->sessionRegenerator)();

            $session = &$this->session();
            unset($session['csrf_token'], $session['lang'], $session['lang_explicit'], $session['admin_logged_in'], $session['admin_logged_in_at'], $session['admin_username'], $session['admin_pw_fp']);
            $session['kc_logged_in']    = true;
            $session['kc_logged_in_at'] = max($this->now(), $globalLogoutAt + 1);
            $session['user_id']         = $userId;
            $session['kc_sub']          = $user['kc_sub'] ?? '';
            $session['kc_id_token']     = $tokens['id_token'] ?? '';

            if ($storeUserData) {
                $session['kc_email']    = $user['email']    ?? '';
                $session['kc_username'] = $user['username'] ?? '';
            } else {
                $kcEmail                = (string)($userInfo['email'] ?? '');
                $session['kc_email']    = $kcEmail;
                $session['kc_username'] = $userInfo['pseudo']
                    ?? $userInfo['preferred_username']
                    ?? $userInfo['name']
                    ?? explode('@', $kcEmail ?: 'user@x')[0];
            }

            $this->verifiedUserId = $userId;
            return true;
        });
    }

    // ── Primary Login State Checks ──────────────────────────────────────────

    public function isLoggedIn(): bool
    {
        $kcUrl = (string)$this->cfg('KC_URL', '');
        if ($kcUrl === '') {
            return $this->isLocalLoggedIn();
        }

        $session = &$this->session();
        if (empty($session['kc_logged_in'])) {
            $this->verifiedUserId = null;
            $cookies = &$this->cookies();
            if (!$this->kcRestoreAttempted && !empty($cookies['kc_remember'])) {
                $this->kcRestoreAttempted = true;
                return $this->restoreKcSession();
            }
            return false;
        }

        $userId = (int)($session['user_id'] ?? 0);
        if ($userId <= 0) {
            $this->clearKcSession();
            return false;
        }

        if ($this->verifiedUserId === $userId && $this->globalLogoutSessionIsValid()) {
            return true;
        }

        // Single DB lookup (cached in $this->userTokenRowCache and reused by getAccessToken()).
        $row = $this->loadUserTokenRow($userId, false);
        if ($row === null) {
            return false;
        }
        if ($row === false || empty($row['kc_refresh_token'])) {
            $this->clearKcSession();
            return false;
        }
        $rtExp = (int)($row['kc_token_expiry'] ?? 0);
        if ($rtExp > 0 && $rtExp <= $this->now()) {
            $this->dropRefreshToken($userId);
            return false;
        }

        $forceAt = self::parseTimestampSetting((string)($this->settingReader)('kc_force_logout_at', ''));
        if ($forceAt > 0 && (int)($session['kc_logged_in_at'] ?? 0) <= $forceAt) {
            $this->clearKcSession();
            return false;
        }

        if (!$this->globalLogoutSessionIsValid()) {
            $this->clearKcSession();
            return false;
        }

        if (!$this->getAccessToken($userId)) {
            return false;
        }

        $this->verifiedUserId = $userId;
        return true;
    }

    /**
     * Returns the authenticated local DB user ID (`users.id`), or 0 when not signed in.
     * Always starts and validates the session via `isLoggedIn()` first so callers cannot
     * read an uninitialized `$_SESSION['user_id']`.
     */
    public function currentUserId(): int
    {
        if (!$this->isLoggedIn()) {
            return 0;
        }
        $session = &$this->session();
        $userId  = (int)($session['user_id'] ?? 0);
        return $userId > 0 ? $userId : 0;
    }

    /** @return array{sub: string, email: string, username: string} */
    public function currentUser(): array
    {
        $kcUrl = (string)$this->cfg('KC_URL', '');
        if ($kcUrl === '') {
            return $this->localUser();
        }
        $session = &$this->session();
        return [
            'sub'      => (string)($session['kc_sub']      ?? ''),
            'email'    => (string)($session['kc_email']    ?? ''),
            'username' => (string)($session['kc_username'] ?? ''),
        ];
    }

    // ── Local Authentication ────────────────────────────────────────────────

    public function restoreLocalSession(): bool
    {
        $cookies = &$this->cookies();
        $token   = is_string($cookies['local_remember'] ?? null) ? $cookies['local_remember'] : '';
        if ($token === '' || strlen($token) !== 64 || !ctype_xdigit($token)) {
            if (isset($cookies['local_remember'])) {
                $this->expireAuthCookie('local_remember');
            }
            return false;
        }

        $tokenHash = hash('sha256', $token);
        try {
            $db = ($this->dbProvider)();
            if (!$db) {
                return false;
            }
            // Hash-only lookup: never match raw cookie value against CHAR(64) column (prevents pass-the-hash on DB leak).
            $stmt = $db->prepare(($this->sqlRewriter)(
                "SELECT id, email, username, local_remember_expiry
                 FROM {users}
                 WHERE local_remember_token = :tok_hash AND local_remember_expiry > :now
                 LIMIT 1"
            ));
            $stmt->execute([':tok_hash' => $tokenHash, ':now' => $this->now()]);
            $user = $stmt->fetch();
        } catch (Throwable $e) {
            return false;
        }

        if (!$user) {
            $this->expireAuthCookie('local_remember');
            return false;
        }

        $userId = (int)$user['id'];
        return $this->withUserAdvisoryLock($db, $userId, function () use ($db, $user, $userId, $tokenHash, &$cookies): bool {
            // Re-verify session and cookie row after lock acquisition on real PDO connections.
            $session = &$this->session();
            if (!empty($session['local_logged_in']) && (int)($session['user_id'] ?? 0) === $userId) {
                $this->verifiedLocalUserId = $userId;
                return true;
            }
            if ($db instanceof PDO) {
                try {
                    $recheck = $db->prepare(($this->sqlRewriter)(
                        "SELECT id, email, username, local_remember_expiry
                         FROM {users}
                         WHERE id = :id AND local_remember_token = :tok_hash AND local_remember_expiry > :now
                         LIMIT 1"
                    ));
                    $recheck->execute([':id' => $userId, ':tok_hash' => $tokenHash, ':now' => $this->now()]);
                    $freshUser = $recheck->fetch();
                } catch (Throwable $e) {
                    return false;
                }
                if (!$freshUser) {
                    $this->expireAuthCookie('local_remember');
                    return false;
                }
                $user = $freshUser;
            }

            $lifetimeDays  = (int)$this->cfg('SESSION_LIFETIME_DAYS', 1);
            $tokenIat      = (int)$user['local_remember_expiry'] - $lifetimeDays * 86400;
            $logoutAt      = (int)($cookies['ac_global_logout'] ?? 0);
            $forceLogoutAt = self::parseTimestampSetting((string)($this->settingReader)('kc_force_logout_at', '0'));
            if (($logoutAt > 0 && $tokenIat <= $logoutAt) || ($forceLogoutAt > 0 && $tokenIat <= $forceLogoutAt)) {
                $this->clearLocalSession();
                return false;
            }

            // Rotate remember token on restore and persist only its SHA-256 hash in DB.
            $newToken  = bin2hex(random_bytes(32));
            $newExpiry = max($this->now(), $logoutAt + 1) + $lifetimeDays * 86400;
            try {
                $db->prepare(($this->sqlRewriter)(
                    "UPDATE {users} SET local_remember_token = :tok, local_remember_expiry = :exp WHERE id = :id"
                ))->execute([':tok' => hash('sha256', $newToken), ':exp' => $newExpiry, ':id' => $userId]);
                ($this->cookieWriter)('local_remember', $newToken, [
                    'expires'  => $newExpiry,
                    'path'     => $this->rememberCookiePath(),
                    'secure'   => ($this->isHttps)(),
                    'httponly' => true,
                    'samesite' => 'Lax',
                ]);
                $cookies['local_remember'] = $newToken;
            } catch (Throwable $e) {
                // Keep existing session restoration moving even if rotation update fails.
            }

            ($this->sessionRegenerator)();

            $session = &$this->session();
            unset($session['csrf_token'], $session['lang'], $session['lang_explicit'], $session['admin_logged_in'], $session['admin_logged_in_at'], $session['admin_username'], $session['admin_pw_fp']);
            $session['local_logged_in']    = true;
            $session['local_logged_in_at'] = max($this->now(), $logoutAt + 1);
            $session['user_id']            = $userId;
            $session['local_email']        = $user['email']    ?? '';
            $session['local_username']     = $user['username'] ?? '';
            $this->verifiedLocalUserId     = $userId;

            return true;
        });
    }

    public function isLocalLoggedIn(): bool
    {
        $session = &$this->session();
        if (empty($session['local_logged_in'])) {
            $this->verifiedLocalUserId = null;
            $cookies = &$this->cookies();
            if (!$this->localRestoreAttempted && !empty($cookies['local_remember'])) {
                $this->localRestoreAttempted = true;
                return $this->restoreLocalSession();
            }
            return false;
        }

        $userId = (int)($session['user_id'] ?? 0);
        if ($userId <= 0) {
            $this->clearLocalSession();
            return false;
        }

        $forceAt = self::parseTimestampSetting((string)($this->settingReader)('kc_force_logout_at', ''));
        if ($forceAt > 0 && (int)($session['local_logged_in_at'] ?? 0) <= $forceAt) {
            $this->clearLocalSession();
            return false;
        }

        if (!$this->globalLogoutSessionIsValid()) {
            $this->clearLocalSession();
            return false;
        }

        if ($this->verifiedLocalUserId !== $userId) {
            try {
                $db = ($this->dbProvider)();
                if ($db) {
                    $stmt = $db->prepare(($this->sqlRewriter)("SELECT 1 FROM {users} WHERE id = :id LIMIT 1"));
                    $stmt->execute([':id' => $userId]);
                    if ($stmt->fetch() === false) {
                        $this->clearLocalSession();
                        return false;
                    }
                }
            } catch (Throwable $e) {
                return false;
            }
            $this->verifiedLocalUserId = $userId;
        }

        return true;
    }

    /** @return array{sub: string, email: string, username: string} */
    public function localUser(): array
    {
        $session = &$this->session();
        return [
            'sub'      => '',
            'email'    => (string)($session['local_email']    ?? ''),
            'username' => (string)($session['local_username'] ?? ''),
        ];
    }

    // ── Default Production Ports ────────────────────────────────────────────

    /**
     * Parse a persisted timestamp setting that may be stored either as a Unix
     * epoch integer string or a legacy `Y-m-d H:i:s` datetime string.
     */
    public static function parseTimestampSetting(string $raw): int
    {
        $trimmed = trim($raw);
        if ($trimmed === '') {
            return 0;
        }
        if (ctype_digit($trimmed)) {
            return (int)$trimmed;
        }
        $parsed = strtotime($trimmed);
        return $parsed !== false ? $parsed : 0;
    }

    /** @return array{status: int, body: ?string, error: string} */
    public static function defaultHttpPost(string $url, array $fields): array
    {
        $res = acServiceRequest(new AcHttpRequest(
            'POST',
            $url,
            ['Content-Type: application/x-www-form-urlencoded'],
            http_build_query($fields),
            10,
            5,
            false,
            null,
            null,
            true,
            false
        ));
        return [
            'status' => $res->status,
            'body'   => $res->body,
            'error'  => $res->curlError,
        ];
    }

    /** @return array{status: int, body: ?string, error: string} */
    public static function defaultHttpGetBearer(string $url, string $token): array
    {
        $res = acServiceRequest(new AcHttpRequest(
            'GET',
            $url,
            [],
            null,
            10,
            5,
            false,
            null,
            $token,
            false,
            false
        ));
        return [
            'status' => $res->status,
            'body'   => $res->body,
            'error'  => $res->curlError,
        ];
    }

    public static function defaultCookieWriter(string $name, string $value, array $options): void
    {
        if (!headers_sent()) {
            setcookie($name, $value, $options);
        }
    }

    public static function defaultSessionRegenerator(): void
    {
        if (session_status() === PHP_SESSION_ACTIVE && !headers_sent()) {
            session_regenerate_id(true);
        }
    }
}
