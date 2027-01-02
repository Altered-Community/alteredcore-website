<?php
// Tests for service proxy fail-closed hardening, direct-hit guards, and acCanonicalOrigin()/TRUSTED_PROXIES.

$rootDir = dirname(__DIR__);

// 1. Direct-hit guards on internal routers, proxy, and auth helpers
$proxySrc = (string)file_get_contents($rootDir . '/api/v1/services/proxy.php');
assertTrue(str_contains($proxySrc, "REDIRECT_AC_PROXY_SERVICE"), 'proxy.php checks REDIRECT_AC_PROXY_SERVICE');
assertTrue(str_contains($proxySrc, "REDIRECT_AC_PROXY_PATH"), 'proxy.php checks REDIRECT_AC_PROXY_PATH');
assertTrue(str_contains($proxySrc, "empty(\$_SERVER['REDIRECT_STATUS'])"), 'proxy.php has direct-hit guard');
assertTrue(str_contains($proxySrc, "api/(?:admin|internal|metrics|health)"), 'proxy.php blocks sensitive internal prefixes');

foreach (['includes/_api_router.php', 'api/v1/site/_router.php'] as $routerRel) {
    $src = (string)file_get_contents($rootDir . '/' . $routerRel);
    assertTrue(
        str_contains($src, "PHP_SAPI !== 'cli'") && str_contains($src, "REDIRECT_STATUS") && str_contains($src, 'http_response_code(403)'),
        "{$routerRel} enforces direct-hit 403 guard"
    );
}

$helpersSrc = (string)file_get_contents($rootDir . '/auth/_local-helpers.php');
assertTrue(
    str_contains($helpersSrc, "SCRIPT_FILENAME") && str_contains($helpersSrc, 'http_response_code(403)'),
    'auth/_local-helpers.php enforces direct-hit 403 guard'
);

// 2. Proxy ordering: CSRF check -> auth fail-closed & session_write_close -> php://input
$csrfPos      = strpos($proxySrc, "csrfValid(");
$authClosePos = strpos($proxySrc, "session_write_close();", $csrfPos !== false ? $csrfPos : 0);
$failClosedPos = strpos($proxySrc, "if (\$userId === 0 && !\$allowAnonymousFallback)");
$readBodyPos  = strpos($proxySrc, "file_get_contents('php://input'");
assertTrue(
    $csrfPos !== false && $failClosedPos !== false && $readBodyPos !== false
    && $csrfPos < $failClosedPos && $failClosedPos < $readBodyPos,
    'proxy.php keeps CSRF check before auth fail-closed and fails closed before reading php://input'
);
assertTrue(
    $authClosePos !== false && $authClosePos < $readBodyPos,
    'proxy.php closes session before reading php://input and calling upstream'
);

// 3. Proxy runtime checks via isolated subprocess (avoids config.local.php DB dependency)
$runProxyCheck = static function (string $setupPhp) use ($rootDir): array {
    $proxyFile = $rootDir . '/api/v1/services/proxy.php';
    $src = (string)file_get_contents($proxyFile);
    // Strip the top config/functions requires so we can inject pure stubs.
    $src = preg_replace('/require_once\s+dirname\(__DIR__,\s*3\)\s*\.\s*\'\/(?:config|includes\/functions)\.php\';/', '', $src);
    $runner = <<<'PHP'
<?php
$_captured = null;
function spaProxyServices(): array { return ['decks' => 'https://decks.internal.test']; }
function featureServiceAvailable(string $s): bool { return true; }
function getSetting(string $k, string $d = ''): string { return $d; }
function canViewAdminPanelEffective(): bool { return false; }
function csrfValid(?string $t): bool { return $t === 'good-csrf'; }
function kcIsLoggedIn(): bool { return !empty($GLOBALS['__loggedIn']); }
function acServiceProxyAllowsAnonymousFallback(string $svc, string $m, string $p): bool {
    return $svc === 'decks' && $m === 'GET' && preg_match('#^api/(?:formats|decks/public)(?:/|$)#', $p) === 1;
}
function acServiceProxyShouldSignalUnauthenticated(int $st, bool $kc, bool $exp, bool $resExp): bool { return $st === 401 && $kc; }
class AcHttpRequest {
    public function __construct(...$args) { $GLOBALS['__upstreamCalled'] = true; }
}
function acServiceRequest($req): object {
    $GLOBALS['__upstreamCalled'] = true;
    return new class {
        public int $status = 200;
        public string $contentType = 'application/json';
        public ?string $body = '{"ok":true}';
        public bool $authExpired = false;
        public function isUnreachable(): bool { return false; }
    };
}
function apiReply(int $status, array $body, array $headers = []): void {
    echo '__PROXY_REPLY__' . json_encode([
        'status' => $status,
        'body' => $body,
        'headers' => $headers,
        'upstreamCalled' => !empty($GLOBALS['__upstreamCalled']),
    ]);
    exit(0);
}
function apiAuthExpiredReply(array $body = ['error' => 'Unauthorized']): void {
    apiReply(401, $body, ['X-Ac-Auth-State: unauthenticated']);
}
PHP;
    $tmp = tempnam(sys_get_temp_dir(), 'ac-proxy-test-');
    file_put_contents($tmp, $runner . "\n" . $setupPhp . "\n?>" . $src);
    $proc = proc_open([PHP_BINARY, $tmp], [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
    fclose($pipes[0]);
    $out = (string)stream_get_contents($pipes[1]);
    fclose($pipes[1]);
    fclose($pipes[2]);
    proc_close($proc);
    @unlink($tmp);
    $pos = strpos($out, '__PROXY_REPLY__');
    return $pos !== false ? (json_decode(substr($out, $pos + 15), true) ?: []) : ['raw' => $out];
};

// 3a. Guest on non-public route -> 401 + X-Ac-Auth-State, upstream NOT called
$r = $runProxyCheck(<<<'PHP'
define('KC_URL', 'https://kc.test');
$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['REDIRECT_AC_PROXY_SERVICE'] = 'decks';
$_SERVER['REDIRECT_AC_PROXY_PATH'] = 'api/decks/private';
$_GET = ['_service' => 'decks', '_path' => 'api/decks/public'];
PHP);
assertSame(401, $r['status'] ?? null, 'proxy returns 401 for anonymous non-public GET');
assertSame(false, $r['upstreamCalled'] ?? null, 'proxy does not call upstream for anonymous non-public GET');
assertTrue(in_array('X-Ac-Auth-State: unauthenticated', $r['headers'] ?? [], true), 'proxy sets X-Ac-Auth-State in KC mode on 401');

// 3b. Guest POST without CSRF -> 403 (CSRF runs before auth)
$r = $runProxyCheck(<<<'PHP'
define('KC_URL', 'https://kc.test');
$_SERVER['REQUEST_METHOD'] = 'POST';
$_SERVER['REDIRECT_AC_PROXY_SERVICE'] = 'decks';
$_SERVER['REDIRECT_AC_PROXY_PATH'] = 'api/decks';
PHP);
assertSame(403, $r['status'] ?? null, 'proxy returns 403 on guest POST without CSRF');
assertSame(false, $r['upstreamCalled'] ?? null, 'proxy does not call upstream on CSRF failure');

// 3c. Guest POST with valid CSRF -> 401 without calling upstream
$r = $runProxyCheck(<<<'PHP'
define('KC_URL', 'https://kc.test');
$_SERVER['REQUEST_METHOD'] = 'POST';
$_SERVER['HTTP_X_CSRF_TOKEN'] = 'good-csrf';
$_SERVER['REDIRECT_AC_PROXY_SERVICE'] = 'decks';
$_SERVER['REDIRECT_AC_PROXY_PATH'] = 'api/decks';
PHP);
assertSame(401, $r['status'] ?? null, 'proxy returns 401 on guest POST with valid CSRF');
assertSame(false, $r['upstreamCalled'] ?? null, 'proxy does not call upstream on anonymous POST');

// 3d. Authenticated user hitting internal prefixes -> 400 bad_path
foreach (['api/admin/users', 'api/internal/config', 'api/metrics', 'api/health'] as $badPath) {
    $r = $runProxyCheck(sprintf(<<<'PHP'
define('KC_URL', 'https://kc.test');
$GLOBALS['__loggedIn'] = true;
$_SESSION['user_id'] = 7;
$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['REDIRECT_AC_PROXY_SERVICE'] = 'decks';
$_SERVER['REDIRECT_AC_PROXY_PATH'] = %s;
PHP, var_export($badPath, true)));
    assertSame(400, $r['status'] ?? null, "proxy rejects {$badPath} with 400 even when authenticated");
    assertSame('bad_path', $r['body']['error'] ?? null, "proxy returns bad_path error for {$badPath}");
}

// 4. acCanonicalOrigin() & TRUSTED_PROXIES in request_is_https() (isolated subprocesses)
$runFunc = static function (string $code) use ($rootDir): string {
    $fnSrc = (string)file_get_contents($rootDir . '/includes/functions.php');
    // Extract lines before session_name() / DB requires by including only the pure helpers we test.
    $start = strpos($fnSrc, 'function acIpMatchesAllowlist(');
    $end   = strpos($fnSrc, '// Legacy: THEME_SETTING_KEYS');
    $slice = ($start !== false && $end !== false) ? substr($fnSrc, $start, $end - $start) : '';
    $tmp = tempnam(sys_get_temp_dir(), 'ac-origin-test-');
    file_put_contents($tmp, "<?php\n" . $code . "\n" . $slice);
    $proc = proc_open([PHP_BINARY, $tmp], [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
    fclose($pipes[0]);
    $out = trim((string)stream_get_contents($pipes[1]));
    fclose($pipes[1]);
    fclose($pipes[2]);
    proc_close($proc);
    @unlink($tmp);
    return $out;
};

assertSame(
    'https://canonical.example.org',
    $runFunc("define('SITE_URL', 'https://canonical.example.org/sub/'); \$_SERVER['HTTP_HOST'] = 'evil.example'; register_shutdown_function(static fn() => print acCanonicalOrigin());"),
    'acCanonicalOrigin prefers SITE_URL and strips path'
);
assertSame(
    'http://localhost',
    $runFunc("\$_SERVER['HTTP_HOST'] = \"evil.com\\r\\nX-Injected: 1\"; register_shutdown_function(static fn() => print acCanonicalOrigin());"),
    'acCanonicalOrigin rejects CRLF Host header injection'
);
assertSame(
    'http://localhost',
    $runFunc("\$_SERVER['HTTP_HOST'] = 'bad.example:99999'; register_shutdown_function(static fn() => print acCanonicalOrigin());"),
    'acCanonicalOrigin rejects out-of-range port'
);
assertSame(
    'http://localhost',
    $runFunc("define('TRUSTED_HOSTS', ['app.example.org']); \$_SERVER['HTTP_HOST'] = 'evil.example.org'; register_shutdown_function(static fn() => print acCanonicalOrigin());"),
    'acCanonicalOrigin enforces TRUSTED_HOSTS allowlist'
);
assertSame(
    'http://app.example.org:8080',
    $runFunc("define('TRUSTED_HOSTS', 'app.example.org'); \$_SERVER['HTTP_HOST'] = 'app.example.org:8080'; register_shutdown_function(static fn() => print acCanonicalOrigin());"),
    'acCanonicalOrigin allows matching host with valid port in TRUSTED_HOSTS'
);
assertSame(
    'https://untrusted-allowed.example',
    $runFunc("\$_SERVER['REMOTE_ADDR'] = '198.51.100.1'; \$_SERVER['HTTP_X_FORWARDED_PROTO'] = 'https'; \$_SERVER['HTTP_HOST'] = 'untrusted-allowed.example'; register_shutdown_function(static fn() => print acCanonicalOrigin());"),
    'request_is_https preserves legacy X-Forwarded-Proto trust when TRUSTED_PROXIES unset'
);
assertSame(
    'http://behind-untrusted.example',
    $runFunc("define('TRUSTED_PROXIES', ['10.0.0.0/8']); \$_SERVER['REMOTE_ADDR'] = '198.51.100.1'; \$_SERVER['HTTP_X_FORWARDED_PROTO'] = 'https'; \$_SERVER['HTTP_HOST'] = 'behind-untrusted.example'; register_shutdown_function(static fn() => print acCanonicalOrigin());"),
    'request_is_https ignores X-Forwarded-Proto from untrusted REMOTE_ADDR when TRUSTED_PROXIES set'
);
assertSame(
    'https://behind-trusted.example',
    $runFunc("define('TRUSTED_PROXIES', ['10.0.0.0/8']); \$_SERVER['REMOTE_ADDR'] = '10.2.3.4'; \$_SERVER['HTTP_X_FORWARDED_PROTO'] = 'https'; \$_SERVER['HTTP_HOST'] = 'behind-trusted.example'; register_shutdown_function(static fn() => print acCanonicalOrigin());"),
    'request_is_https trusts X-Forwarded-Proto from CIDR-matched REMOTE_ADDR'
);
