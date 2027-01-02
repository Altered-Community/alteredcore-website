<?php
/**
 * Deep HTTP client for server-to-server Altered service calls (Decks, Collection,
 * Ownership, Uniques/Cards, GameApi, Formats).
 *
 * Centralizes:
 * - cURL transport defaults (timeouts, HTTP/HTTPS protocol restriction, gzip decoding)
 * - PHP session lock discipline (session_write_close() before blocking I/O)
 * - Keycloak bearer token injection with single 401 refresh-and-retry
 * - API-Platform violation/detail error extraction
 * - Injectable transport / tokenProvider / sessionLock seams for deterministic unit tests
 */

final class AcHttpRequest
{
    public const DEFAULT_MAX_RESPONSE_BYTES = 16777216; // 16 MiB cap on upstream cURL responses

    public string $method;
    public string $url;
    /** @var array<int, string> */
    public array $headers;
    public ?string $body;
    public int $timeout;
    public int $connectTimeout;
    public bool $followLocation;
    public ?int $userId;
    public ?string $bearerToken;
    public bool $retryOn401;
    public bool $releaseSessionLock;
    public bool $allowAnonymousFallback;
    public int $maxResponseBytes;
    /** @var array<int, string> */
    public readonly array $resolvePins;

    /**
     * @param array<int, string> $headers
     * @param array<int, string> $resolvePins Optional CURLOPT_RESOLVE entries (`host:port:ip[,ip...]`).
     */
    public function __construct(
        string $method,
        string $url,
        array $headers = [],
        ?string $body = null,
        int $timeout = 15,
        int $connectTimeout = 5,
        bool $followLocation = false,
        ?int $userId = null,
        ?string $bearerToken = null,
        bool $retryOn401 = true,
        bool $releaseSessionLock = true,
        bool $allowAnonymousFallback = false,
        int $maxResponseBytes = self::DEFAULT_MAX_RESPONSE_BYTES,
        array $resolvePins = []
    ) {
        $this->method                 = strtoupper($method);
        $this->url                    = $url;
        $this->headers                = $headers;
        $this->body                   = $body;
        $this->timeout                = $timeout;
        $this->connectTimeout         = $connectTimeout;
        $this->followLocation         = $followLocation;
        $this->userId                 = $userId;
        $this->bearerToken            = $bearerToken;
        $this->retryOn401             = $retryOn401;
        $this->releaseSessionLock     = $releaseSessionLock;
        $this->allowAnonymousFallback = $allowAnonymousFallback;
        $this->maxResponseBytes       = max(0, $maxResponseBytes);
        $this->resolvePins            = $resolvePins;
    }

    /**
     * Convenience builder for JSON payloads.
     *
     * @param mixed $data
     * @param array<int, string> $extraHeaders
     */
    public static function json(
        string $method,
        string $url,
        $data = null,
        ?int $userId = null,
        string $contentType = 'application/json',
        array $extraHeaders = [],
        int $timeout = 15,
        ?string $bearerToken = null
    ): self {
        $headers = array_merge(['Accept: application/json'], $extraHeaders);
        $body = null;
        if ($data !== null) {
            $headers[] = 'Content-Type: ' . $contentType;
            $encoded = is_string($data) ? $data : json_encode($data, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
            $body = is_string($encoded) ? $encoded : 'null';
        }
        return new self($method, $url, $headers, $body, $timeout, 5, false, $userId, $bearerToken);
    }
}

final class AcHttpResponse
{
    public int $status;
    public ?string $body;
    public string $contentType;
    public string $curlError;
    public bool $authExpired;
    public string $redirectUrl;

    public function __construct(
        int $status,
        ?string $body,
        string $contentType = '',
        string $curlError = '',
        bool $authExpired = false,
        string $redirectUrl = ''
    ) {
        $this->status      = $status;
        $this->body        = $body;
        $this->contentType = $contentType;
        $this->curlError   = $curlError;
        $this->authExpired = $authExpired;
        $this->redirectUrl = $redirectUrl;
    }

    public function isOk(): bool
    {
        return $this->curlError === '' && $this->status >= 200 && $this->status < 300;
    }

    public function isUnreachable(): bool
    {
        return $this->status === 0 || $this->body === null;
    }

    /** @return array<mixed>|null */
    public function json(): ?array
    {
        if ($this->body === null || $this->body === '') {
            return null;
        }
        $decoded = json_decode($this->body, true);
        return is_array($decoded) ? $decoded : null;
    }

    /**
     * Extract a human-readable detail string from an API-Platform / RFC 7807 error payload.
     */
    public function errorDetail(): string
    {
        $data = $this->json();
        if (!is_array($data)) {
            return '';
        }
        if (!empty($data['violations']) && is_array($data['violations'])) {
            return self::formatViolations($data['violations']);
        }
        if (!empty($data['detail']) && is_string($data['detail'])) {
            return $data['detail'];
        }
        if (!empty($data['title']) && is_string($data['title'])) {
            return $data['title'];
        }
        return '';
    }

    /**
     * @param array<int, array<string, mixed>> $violations
     */
    public static function formatViolations(array $violations): string
    {
        return implode(' — ', array_map(
            static function ($v): string {
                if (!is_array($v)) {
                    return '';
                }
                $path = (string)($v['propertyPath'] ?? '');
                $msg  = (string)($v['message'] ?? '');
                return ($path !== '' ? $path . ': ' : '') . $msg;
            },
            $violations
        ));
    }
}

final class AcServiceClient
{
    /** @var callable(AcHttpRequest, ?string): AcHttpResponse */
    private $transport;

    /** @var callable(int, bool): ?string */
    private $tokenProvider;

    /** @var callable(bool): void */
    private $sessionLock;

    /** @var callable(array<int, array{req: AcHttpRequest, token: ?string}>): array<int, AcHttpResponse> */
    private $multiTransport;

    private static ?self $defaultInstance = null;

    public function __construct(
        ?callable $transport = null,
        ?callable $tokenProvider = null,
        ?callable $sessionLock = null,
        ?callable $multiTransport = null
    ) {
        $this->transport      = $transport      ?? [self::class, 'curlTransport'];
        $this->tokenProvider  = $tokenProvider  ?? [self::class, 'defaultTokenProvider'];
        $this->sessionLock    = $sessionLock    ?? [self::class, 'defaultSessionLock'];
        $this->multiTransport = $multiTransport ?? [self::class, 'curlMultiTransport'];
    }

    public static function default(): self
    {
        if (self::$defaultInstance === null) {
            self::$defaultInstance = new self();
        }
        return self::$defaultInstance;
    }

    public static function setDefault(?self $client): void
    {
        self::$defaultInstance = $client;
    }

    /**
     * Send one HTTP request with session lock release during I/O and automatic single 401 refresh.
     */
    public function send(AcHttpRequest $req): AcHttpResponse
    {
        $authExpired = false;
        $token = $req->bearerToken;

        if ($token === null && $req->userId !== null && $req->userId > 0) {
            $token = ($this->tokenProvider)($req->userId, false);
            if ($token === null && !$req->allowAnonymousFallback) {
                return new AcHttpResponse(401, null, '', '', true);
            }
        }

        if ($req->releaseSessionLock) {
            ($this->sessionLock)(true);
        }
        $res = ($this->transport)($req, $token);

        if ($res->status === 401 && $req->retryOn401 && $req->userId !== null && $req->userId > 0 && $req->bearerToken === null) {
            if ($token !== null) {
                ($this->sessionLock)(false);
                $renewed = ($this->tokenProvider)($req->userId, true);
                if ($req->releaseSessionLock) {
                    ($this->sessionLock)(true);
                }
                if ($renewed !== null) {
                    $res = ($this->transport)($req, $renewed);
                } elseif ($req->allowAnonymousFallback) {
                    // Refresh failed: retry anonymously so public endpoints still succeed while private ones return 401.
                    $res = ($this->transport)($req, null);
                    if ($res->status === 401) {
                        $authExpired = true;
                    }
                } else {
                    $authExpired = true;
                }
            } else {
                // Already attempted anonymous fallback after null initial token and upstream still returned 401.
                $authExpired = true;
            }
        }

        if ($authExpired || ($res->status === 401 && $token === null && $req->userId !== null && $req->userId > 0)) {
            return new AcHttpResponse($res->status, $res->body, $res->contentType, $res->curlError, true);
        }
        return $res;
    }

    /**
     * Execute multiple HTTP requests concurrently via curl_multi.
     *
     * @param array<int, AcHttpRequest> $requests
     * @return array<int, AcHttpResponse>
     */
    public function sendMulti(array $requests, ?int $userId = null): array
    {
        if (empty($requests)) {
            return [];
        }

        $sharedToken = null;
        if ($userId !== null && $userId > 0) {
            $sharedToken = ($this->tokenProvider)($userId, false);
            if ($sharedToken === null) {
                $out = [];
                foreach ($requests as $k => $_) {
                    $out[$k] = new AcHttpResponse(401, null, '', '', true);
                }
                return $out;
            }
        }

        $prepared = [];
        $shortCircuited = [];
        foreach ($requests as $k => $req) {
            $tok = $req->bearerToken ?? $sharedToken;
            if ($tok === null && $req->userId !== null && $req->userId > 0) {
                $tok = ($this->tokenProvider)($req->userId, false);
                if ($tok === null && !$req->allowAnonymousFallback) {
                    $shortCircuited[$k] = new AcHttpResponse(401, null, '', '', true);
                    continue;
                }
            }
            $prepared[$k] = ['req' => $req, 'token' => $tok];
        }

        if ($prepared === []) {
            return $shortCircuited;
        }

        ($this->sessionLock)(true);
        $transportResults = ($this->multiTransport)($prepared);
        if ($shortCircuited === []) {
            return $transportResults;
        }
        $out = [];
        foreach ($requests as $k => $_) {
            $out[$k] = $shortCircuited[$k] ?? $transportResults[$k];
        }
        return $out;
    }

    /**
     * Convenience JSON call: returns decoded array on 2xx JSON, true on 204 or empty 2xx body, false on error.
     *
     * @param mixed $body
     * @param array<int, string> $extraHeaders
     * @return array<mixed>|bool
     */
    public function requestJson(
        string $method,
        string $url,
        ?int $userId = null,
        $body = null,
        string $contentType = 'application/json',
        array $extraHeaders = [],
        int $timeout = 15
    ) {
        $res = $this->send(AcHttpRequest::json($method, $url, $body, $userId, $contentType, $extraHeaders, $timeout));
        if (!$res->isOk()) {
            return false;
        }
        if ($res->status === 204 || $res->body === '' || $res->body === null) {
            return true;
        }
        $decoded = $res->json();
        return is_array($decoded) ? $decoded : false;
    }

    /**
     * Build outgoing HTTP header lines, rejecting any CR/LF/NUL control bytes
     * to prevent HTTP header injection.
     *
     * @return array<int, string>
     */
    public static function buildHeaders(AcHttpRequest $req, ?string $token): array
    {
        $headers = [];
        foreach ($req->headers as $h) {
            $line = (string)$h;
            if (preg_match('/[\r\n\0]/', $line) === 1) {
                throw new InvalidArgumentException('HTTP header contains forbidden CR/LF/NUL byte');
            }
            $headers[] = $line;
        }
        if ($token !== null && $token !== '') {
            if (preg_match('/[\r\n\0]/', $token) === 1) {
                throw new InvalidArgumentException('Bearer token contains forbidden CR/LF/NUL byte');
            }
            $hasAuth = false;
            foreach ($headers as $h) {
                if (stripos($h, 'Authorization:') === 0) {
                    $hasAuth = true;
                    break;
                }
            }
            if (!$hasAuth) {
                $headers[] = 'Authorization: Bearer ' . $token;
            }
        }
        return $headers;
    }

    private static function buildCurlOptions(AcHttpRequest $req, ?string $token): array
    {
        $headers   = self::buildHeaders($req, $token);
        $hasCustomUa = false;
        foreach ($headers as $h) {
            if (stripos($h, 'User-Agent:') === 0) {
                $hasCustomUa = true;
                break;
            }
        }
        $opts = [
            CURLOPT_CUSTOMREQUEST  => $req->method,
            CURLOPT_RETURNTRANSFER => $req->maxResponseBytes <= 0,
            CURLOPT_HTTPHEADER     => $headers,
            CURLOPT_FOLLOWLOCATION => $req->followLocation,
            CURLOPT_ENCODING       => '',
            CURLOPT_CONNECTTIMEOUT => $req->connectTimeout,
            CURLOPT_TIMEOUT        => $req->timeout,
            CURLOPT_PROTOCOLS      => CURLPROTO_HTTP | CURLPROTO_HTTPS,
        ];
        if ($req->followLocation) {
            $opts[CURLOPT_MAXREDIRS]       = 5;
            $opts[CURLOPT_REDIR_PROTOCOLS] = CURLPROTO_HTTP | CURLPROTO_HTTPS;
        }
        if (!$hasCustomUa) {
            $opts[CURLOPT_USERAGENT] = 'alteredcore.org/1.0';
        }
        if ($req->body !== null) {
            $opts[CURLOPT_POSTFIELDS] = $req->body;
        }
        if ($req->resolvePins !== []) {
            $opts[CURLOPT_RESOLVE] = $req->resolvePins;
        }
        return $opts;
    }

    private static function buildCurlResponse($ch, $out, bool $overflowed = false): AcHttpResponse
    {
        if ($overflowed) {
            return new AcHttpResponse(0, null, '', 'response_too_large');
        }
        $status      = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $contentType = (string)curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
        $redirectUrl = (string)curl_getinfo($ch, CURLINFO_REDIRECT_URL);
        $err         = curl_error($ch);
        $errno       = curl_errno($ch);

        if ($errno !== 0 || $out === null || $out === false || $status === 0) {
            return new AcHttpResponse(0, null, '', $err !== '' ? $err : 'connection_error');
        }
        return new AcHttpResponse($status, (string)$out, $contentType, '', false, $redirectUrl);
    }

    public static function curlTransport(AcHttpRequest $req, ?string $token): AcHttpResponse
    {
        try {
            $opts = self::buildCurlOptions($req, $token);
        } catch (InvalidArgumentException $e) {
            return new AcHttpResponse(0, null, '', 'invalid_header');
        }
        $ch = curl_init($req->url);
        if ($ch === false) {
            return new AcHttpResponse(0, null, '', 'curl_init_failed');
        }
        $buffer = '';
        $overflowed = false;
        $maxBytes = $req->maxResponseBytes;
        if ($maxBytes > 0) {
            $opts[CURLOPT_WRITEFUNCTION] = static function ($handle, string $chunk) use (&$buffer, &$overflowed, $maxBytes): int {
                $len = strlen($chunk);
                if ((strlen($buffer) + $len) > $maxBytes) {
                    $overflowed = true;
                    return 0;
                }
                $buffer .= $chunk;
                return $len;
            };
        }
        curl_setopt_array($ch, $opts);
        $exec = curl_exec($ch);
        $out = $maxBytes > 0 ? ($exec === false ? false : $buffer) : $exec;
        return self::buildCurlResponse($ch, $out, $overflowed);
    }

    /**
     * @param array<int, array{req: AcHttpRequest, token: ?string}> $prepared
     * @return array<int, AcHttpResponse>
     */
    public static function curlMultiTransport(array $prepared): array
    {
        $mh         = curl_multi_init();
        $handles    = [];
        $buffers    = [];
        $overflowed = [];
        $capped     = [];
        $results    = [];
        foreach ($prepared as $k => $entry) {
            try {
                $opts = self::buildCurlOptions($entry['req'], $entry['token']);
            } catch (InvalidArgumentException $e) {
                $results[$k] = new AcHttpResponse(0, null, '', 'invalid_header');
                continue;
            }
            $ch = curl_init($entry['req']->url);
            if ($ch === false) {
                $results[$k] = new AcHttpResponse(0, null, '', 'curl_init_failed');
                continue;
            }
            $maxBytes = $entry['req']->maxResponseBytes;
            $overflowed[$k] = false;
            $capped[$k] = $maxBytes > 0;
            if ($maxBytes > 0) {
                $buffers[$k] = '';
                $opts[CURLOPT_WRITEFUNCTION] = static function ($handle, string $chunk) use (&$buffers, &$overflowed, $k, $maxBytes): int {
                    $len = strlen($chunk);
                    if ((strlen($buffers[$k]) + $len) > $maxBytes) {
                        $overflowed[$k] = true;
                        return 0;
                    }
                    $buffers[$k] .= $chunk;
                    return $len;
                };
            }
            curl_setopt_array($ch, $opts);
            curl_multi_add_handle($mh, $ch);
            $handles[$k] = $ch;
        }

        if ($handles !== []) {
            $running = null;
            do {
                curl_multi_exec($mh, $running);
                if ($running > 0 && curl_multi_select($mh) === -1) {
                    usleep(1000);
                }
            } while ($running > 0);
        }

        foreach ($handles as $k => $ch) {
            $out = !empty($capped[$k]) ? ($buffers[$k] ?? '') : curl_multi_getcontent($ch);
            $results[$k] = self::buildCurlResponse($ch, $out, !empty($overflowed[$k]));
            curl_multi_remove_handle($mh, $ch);
        }
        unset($handles, $buffers);
        curl_multi_close($mh);
        return $results;
    }

    public static function defaultTokenProvider(int $userId, bool $forceRefresh): ?string
    {
        if ($userId <= 0) {
            return null;
        }
        if (!function_exists('kc_get_access_token')) {
            require_once __DIR__ . '/func.keycloak.php';
        }
        if ($forceRefresh) {
            if (session_status() === PHP_SESSION_NONE && !headers_sent()) {
                session_start();
            }
            unset($_SESSION['kc_access_token'], $_SESSION['kc_access_token_exp']);
        }
        $token = kc_get_access_token($userId);
        return is_string($token) && $token !== '' ? $token : null;
    }

    public static function defaultSessionLock(bool $release): void
    {
        if ($release) {
            if (session_status() === PHP_SESSION_ACTIVE) {
                session_write_close();
            }
        } else {
            if (session_status() === PHP_SESSION_NONE && !headers_sent()) {
                session_start();
            }
        }
    }
}

/**
 * Procedural facade over AcServiceClient::default()->send().
 */
function acServiceRequest(AcHttpRequest $req): AcHttpResponse
{
    return AcServiceClient::default()->send($req);
}

/**
 * Procedural facade over AcServiceClient::default()->sendMulti().
 *
 * @param array<int, AcHttpRequest> $requests
 * @return array<int, AcHttpResponse>
 */
function acServiceMulti(array $requests, ?int $userId = null): array
{
    return AcServiceClient::default()->sendMulti($requests, $userId);
}

/**
 * Procedural JSON facade over AcServiceClient::default()->requestJson().
 *
 * @param mixed $body
 * @param array<int, string> $extraHeaders
 * @return array<mixed>|bool
 */
function acServiceJson(
    string $method,
    string $url,
    ?int $userId = null,
    $body = null,
    string $contentType = 'application/json',
    array $extraHeaders = [],
    int $timeout = 15
) {
    return AcServiceClient::default()->requestJson($method, $url, $userId, $body, $contentType, $extraHeaders, $timeout);
}

/**
 * Browser-reachable URL of a public service: `{NAME}_PUBLIC_URL` when set (the server may use
 * an internal host, e.g. a container name), else `{NAME}_URL`. Example: `spaPublicServiceUrl('CARDS_API')`.
 */
function spaPublicServiceUrl(string $name): string
{
    foreach ([$name . '_PUBLIC_URL', $name . '_URL'] as $const) {
        if (defined($const) && (string)constant($const) !== '') {
            return rtrim((string)constant($const), '/');
        }
    }
    return '';
}

/**
 * Canonical mapping of proxy service slugs to their environment constant names.
 *
 * @return array<string, string>
 */
function acProxyServiceEnvMap(): array
{
    return [
        'decks'      => 'DECKS_API_URL',
        'collection' => 'COLLECTION_API_URL',
        'ownership'  => 'OWNERSHIP_API_URL',
    ];
}

/**
 * Services relayed by `/api/v1/services/{name}/...` (`api/v1/services/proxy.php`): the ones that need
 * the user's Keycloak token. Server-side URLs, never sent to the browser.
 *
 * @return array<string, string>
 */
function spaProxyServices(): array
{
    $out = [];
    foreach (acProxyServiceEnvMap() as $name => $const) {
        if (defined($const) && (string)constant($const) !== '') {
            $out[$name] = rtrim((string)constant($const), '/');
        }
    }
    return $out;
}

/**
 * Anonymous-GET path patterns declared per upstream proxy service in `includes/features-manifest.json`.
 *
 * @return array<string, string[]>
 */
function acProxyAnonymousGetPatterns(): array
{
    static $patterns = null;
    if ($patterns !== null) {
        return $patterns;
    }
    $patterns = [];
    $raw = @file_get_contents(__DIR__ . '/features-manifest.json');
    $decoded = is_string($raw) ? json_decode($raw, true) : null;
    foreach ((array)($decoded['features'] ?? []) as $feature) {
        foreach ((array)($feature['anonymous_proxy_get'] ?? []) as $svc => $rules) {
            foreach ((array)$rules as $rx) {
                $patterns[(string)$svc][] = (string)$rx;
            }
        }
    }
    return $patterns;
}

/**
 * Whether a proxied service request may fall back to an anonymous upstream call
 * when a signed-in user has no valid Keycloak access token.
 */
function acServiceProxyAllowsAnonymousFallback(string $service, string $method, string $path): bool
{
    if (strtoupper($method) !== 'GET') {
        return false;
    }
    $clean = ltrim($path, '/');
    foreach (acProxyAnonymousGetPatterns()[$service] ?? [] as $rx) {
        if (preg_match('#' . str_replace('#', '\\#', $rx) . '#', $clean) === 1) {
            return true;
        }
    }
    return false;
}

/**
 * Whether `/api/v1/services/{service}/...` should emit `X-Ac-Auth-State: unauthenticated` on a 401 response.
 * Only signaled in Keycloak mode when the session/token is actually unauthenticated/expired — never in local-auth mode.
 */
function acServiceProxyShouldSignalUnauthenticated(
    int $status,
    bool $kcMode,
    bool $authExpired,
    bool $resAuthExpired
): bool {
    return $status === 401 && $kcMode && ($authExpired || $resAuthExpired);
}
