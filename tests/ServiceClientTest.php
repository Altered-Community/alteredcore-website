<?php
// Tests for includes/service-client.php (AcServiceClient, AcHttpRequest, AcHttpResponse).
require_once dirname(__DIR__) . '/includes/service-client.php';
require_once dirname(__DIR__) . '/includes/safe-url.php';

// 1. 2xx JSON response + bearer header + session lock release before transport
$events = [];
$seenTokens = [];
$client = new AcServiceClient(
    static function (AcHttpRequest $req, ?string $token) use (&$events, &$seenTokens): AcHttpResponse {
        $events[] = 'transport:' . $req->method . ':' . $req->url;
        $seenTokens[] = $token;
        return new AcHttpResponse(200, '{"ok":true,"id":"abc"}', 'application/json');
    },
    static function (int $userId, bool $forceRefresh) use (&$events): ?string {
        $events[] = 'token:' . $userId . ':' . ($forceRefresh ? 'refresh' : 'cached');
        return 'tok-1';
    },
    static function (bool $release) use (&$events): void {
        $events[] = $release ? 'session:release' : 'session:acquire';
    }
);

$res = $client->send(AcHttpRequest::json('GET', 'https://api.example/decks', null, 42));
assertSame(true, $res->isOk(), '200 response isOk');
assertSame(['ok' => true, 'id' => 'abc'], $res->json(), 'json() decodes body');
assertSame(['tok-1'], $seenTokens, 'bearer token passed to transport');
assertSame(
    ['token:42:cached', 'session:release', 'transport:GET:https://api.example/decks'],
    $events,
    'session lock released before transport call'
);

// 2. Single 401 refresh-and-retry succeeds on second attempt
$attempts = 0;
$events2 = [];
$retryClient = new AcServiceClient(
    static function (AcHttpRequest $req, ?string $token) use (&$attempts, &$events2): AcHttpResponse {
        $attempts++;
        $events2[] = 'transport:' . $token;
        if ($attempts === 1) {
            return new AcHttpResponse(401, '{"error":"expired"}', 'application/json');
        }
        return new AcHttpResponse(200, '{"id":"ok"}', 'application/json');
    },
    static function (int $userId, bool $forceRefresh) use (&$events2): ?string {
        $events2[] = 'token:' . ($forceRefresh ? 'refresh' : 'cached');
        return $forceRefresh ? 'tok-fresh' : 'tok-stale';
    },
    static function (bool $release) use (&$events2): void {
        $events2[] = $release ? 'session:release' : 'session:acquire';
    }
);

$res2 = $retryClient->send(AcHttpRequest::json('PATCH', 'https://api.example/decks/1', ['name' => 'A'], 7));
assertSame(200, $res2->status, '401 retry recovers with 200');
assertSame(false, $res2->authExpired, 'recovered 401 does not flag authExpired');
assertSame(
    ['token:cached', 'session:release', 'transport:tok-stale', 'session:acquire', 'token:refresh', 'session:release', 'transport:tok-fresh'],
    $events2,
    '401 retry reacquires session to refresh, then releases before retry'
);

// 3. 401 when refresh returns null flags authExpired without a second upstream call
$attempts3 = 0;
$failRefreshClient = new AcServiceClient(
    static function (AcHttpRequest $req, ?string $token) use (&$attempts3): AcHttpResponse {
        $attempts3++;
        return new AcHttpResponse(401, '{"error":"expired"}', 'application/json');
    },
    static fn(int $uid, bool $forceRefresh): ?string => $forceRefresh ? null : 'tok-stale',
    static function (bool $release): void {}
);
$res3 = $failRefreshClient->send(new AcHttpRequest('GET', 'https://api.example/me', [], null, 10, 5, false, 7));
assertSame(1, $attempts3, 'failed refresh does not retry upstream');
assertSame(true, $res3->authExpired, 'failed refresh marks authExpired');

// 4. API-Platform violation / detail / title formatting
$rViol = new AcHttpResponse(422, json_encode([
    'violations' => [
        ['propertyPath' => 'name', 'message' => 'Too short'],
        ['propertyPath' => '', 'message' => 'Deck invalid'],
    ],
]));
assertSame('name: Too short — Deck invalid', $rViol->errorDetail(), 'formats violations array');

$rDetail = new AcHttpResponse(400, json_encode(['detail' => 'Bad deck format', 'title' => 'Bad Request']));
assertSame('Bad deck format', $rDetail->errorDetail(), 'falls back to detail');

$rTitle = new AcHttpResponse(500, json_encode(['title' => 'Internal Error']));
assertSame('Internal Error', $rTitle->errorDetail(), 'falls back to title');

// 5. sendMulti dispatches all requests with shared user token
$multiClient = new AcServiceClient(
    null,
    static fn(int $uid, bool $force): ?string => 'multi-tok',
    static function (bool $release): void {},
    static function (array $prepared): array {
        $out = [];
        foreach ($prepared as $k => $entry) {
            $out[$k] = new AcHttpResponse(200, json_encode(['url' => $entry['req']->url, 'tok' => $entry['token']]));
        }
        return $out;
    }
);
$multiRes = $multiClient->sendMulti([
    new AcHttpRequest('GET', 'https://api.example/a'),
    new AcHttpRequest('GET', 'https://api.example/b'),
], 9);
assertSame(2, count($multiRes), 'sendMulti returns response per request');
assertSame('multi-tok', $multiRes[1]->json()['tok'], 'sendMulti shares fetched token across handles');

// ── acServiceJson / requestJson ──────────────────────────────────────────

$jsonClient = new AcServiceClient(
    static function (AcHttpRequest $req, ?string $token): AcHttpResponse {
        if (str_ends_with($req->url, '/204')) {
            return new AcHttpResponse(204, '');
        }
        if (str_ends_with($req->url, '/404')) {
            return new AcHttpResponse(404, '{"error":"missing"}');
        }
        return new AcHttpResponse(200, json_encode(['ok' => true, 'ua_hdr' => in_array('User-Agent: CustomUA/1.0', $req->headers, true)]));
    },
    static fn(int $uid, bool $force): ?string => 'tok',
    static function (bool $release): void {}
);
AcServiceClient::setDefault($jsonClient);

$okJson = acServiceJson('GET', 'https://api.test/items', null, null, 'application/json', ['User-Agent: CustomUA/1.0']);
assertSame(['ok' => true, 'ua_hdr' => true], $okJson, 'acServiceJson decodes 200 JSON array and preserves custom User-Agent header');
assertSame(true, acServiceJson('POST', 'https://api.test/204', 7, ['x' => 1]), 'acServiceJson returns true on 204 No Content');
assertSame(false, acServiceJson('GET', 'https://api.test/404'), 'acServiceJson returns false on 4xx error');

// releaseSessionLock: false skips sessionLock callback while default true invokes it
$lockEvents = [];
$lockClient = new AcServiceClient(
    static fn(AcHttpRequest $req, ?string $token): AcHttpResponse => new AcHttpResponse(200, '{}', 'application/json'),
    static fn(int $uid, bool $force): ?string => 'tok',
    static function (bool $release) use (&$lockEvents): void {
        $lockEvents[] = $release;
    },
    static fn(array $prepared): array => []
);
$lockClient->send(new AcHttpRequest('GET', 'https://kc.test/userinfo', [], null, 10, 5, false, null, 'tok', false, false));
assertSame([], $lockEvents, 'releaseSessionLock=false leaves session lock untouched');
$lockClient->send(new AcHttpRequest('GET', 'https://kc.test/userinfo', [], null, 10, 5, false, null, 'tok', false, true));
assertSame([true], $lockEvents, 'releaseSessionLock=true releases session lock before HTTP transport');
AcServiceClient::setDefault(null);

// 6. Optional anonymous fallback on AcHttpRequest + proxy helpers
$anonCalls = [];
$anonClient = new AcServiceClient(
    static function (AcHttpRequest $req, ?string $token) use (&$anonCalls): AcHttpResponse {
        $anonCalls[] = [$req->url, $token];
        if (str_ends_with($req->url, '/private')) {
            return new AcHttpResponse(401, '{"error":"private"}', 'application/json');
        }
        return new AcHttpResponse(200, '{"public":true}', 'application/json');
    },
    static fn(int $uid, bool $force): ?string => null,
    static function (bool $release): void {}
);

// Default allowAnonymousFallback=false short-circuits to 401 without calling transport
$strictRes = $anonClient->send(new AcHttpRequest('GET', 'https://api.example/public', [], null, 10, 5, false, 42));
assertSame(401, $strictRes->status, 'strict request short-circuits to 401 when tokenProvider returns null');
assertSame(true, $strictRes->authExpired, 'strict request marks authExpired');
assertSame([], $anonCalls, 'strict request does not invoke transport when token is missing');

// allowAnonymousFallback=true proceeds anonymously on public endpoint -> 200
$pubRes = $anonClient->send(new AcHttpRequest('GET', 'https://api.example/public', [], null, 10, 5, false, 42, null, true, true, true));
assertSame(200, $pubRes->status, 'allowAnonymousFallback proceeds anonymously and returns 200 on public resource');
assertSame(false, $pubRes->authExpired, 'public 200 fallback does not mark authExpired');
assertSame([['https://api.example/public', null]], $anonCalls, 'transport called once anonymously with null token');

// allowAnonymousFallback=true on private endpoint -> 401 + authExpired without retry loop
$anonCalls = [];
$privRes = $anonClient->send(new AcHttpRequest('GET', 'https://api.example/private', [], null, 10, 5, false, 42, null, true, true, true));
assertSame(401, $privRes->status, 'private resource still returns 401 under allowAnonymousFallback');
assertSame(true, $privRes->authExpired, 'private 401 under allowAnonymousFallback marks authExpired');
assertSame(1, count($anonCalls), 'private 401 after null initial token does not loop');

// Stale token -> 401 -> refresh returns null -> allowAnonymousFallback retries anonymously -> 200
$staleCalls = [];
$staleClient = new AcServiceClient(
    static function (AcHttpRequest $req, ?string $token) use (&$staleCalls): AcHttpResponse {
        $staleCalls[] = $token;
        return $token === null
            ? new AcHttpResponse(200, '{"ok":true}', 'application/json')
            : new AcHttpResponse(401, '{"error":"expired"}', 'application/json');
    },
    static fn(int $uid, bool $force): ?string => $force ? null : 'tok-stale',
    static function (bool $release): void {}
);
$staleRes = $staleClient->send(new AcHttpRequest('GET', 'https://api.example/public', [], null, 10, 5, false, 42, null, true, true, true));
assertSame(200, $staleRes->status, 'failed refresh falls back anonymously on public endpoint');
assertSame(false, $staleRes->authExpired, 'anonymous fallback 200 does not mark authExpired');
assertSame(['tok-stale', null], $staleCalls, 'transport tried stale token then anonymous fallback');

// Proxy anonymous fallback matcher
assertSame(true, acServiceProxyAllowsAnonymousFallback('decks', 'GET', 'api/decks/public'), 'GET api/decks/public allows anonymous fallback');
assertSame(true, acServiceProxyAllowsAnonymousFallback('decks', 'GET', 'api/decks/public/heroes'), 'GET api/decks/public/heroes allows anonymous fallback');
assertSame(true, acServiceProxyAllowsAnonymousFallback('decks', 'GET', 'api/formats'), 'GET api/formats allows anonymous fallback');
assertSame(true, acServiceProxyAllowsAnonymousFallback('decks', 'GET', 'api/decks/00000000-0000-0000-0000-000000000001'), 'GET api/decks/{id} allows anonymous fallback');
assertSame(false, acServiceProxyAllowsAnonymousFallback('decks', 'GET', 'api/decks'), 'GET api/decks (private list) does not allow anonymous fallback');
assertSame(false, acServiceProxyAllowsAnonymousFallback('decks', 'POST', 'api/decks/abc/upvote'), 'POST requests never allow anonymous fallback');
assertSame(false, acServiceProxyAllowsAnonymousFallback('collection', 'GET', 'api/collection'), 'collection endpoints do not allow anonymous fallback');

// Proxy X-Ac-Auth-State: unauthenticated emission rules (never in local-auth mode)
assertSame(false, acServiceProxyShouldSignalUnauthenticated(401, false, false, false), 'local-auth mode never emits X-Ac-Auth-State on 401');
assertSame(false, acServiceProxyShouldSignalUnauthenticated(401, false, true, true), 'local-auth mode suppresses X-Ac-Auth-State even if flags true');
assertSame(true, acServiceProxyShouldSignalUnauthenticated(401, true, true, false), 'KC mode emits X-Ac-Auth-State when guest/expired');
assertSame(true, acServiceProxyShouldSignalUnauthenticated(401, true, false, true), 'KC mode emits X-Ac-Auth-State when refresh failed');
assertSame(false, acServiceProxyShouldSignalUnauthenticated(401, true, false, false), 'KC mode does not emit X-Ac-Auth-State when valid token got 401');
assertSame(false, acServiceProxyShouldSignalUnauthenticated(200, true, true, true), 'non-401 never emits X-Ac-Auth-State');

// sendMulti() per-request userId with null token short-circuits to 401 authExpired unless allowAnonymousFallback=true (WPC-020)
$multiSeen = [];
$multiClient = new AcServiceClient(
    static fn(AcHttpRequest $req, ?string $token): AcHttpResponse => new AcHttpResponse(500, 'unexpected single send'),
    static fn(int $uid, bool $force): ?string => null,
    static function (bool $release): void {},
    static function (array $prepared) use (&$multiSeen): array {
        $out = [];
        foreach ($prepared as $k => $item) {
            $multiSeen[] = [$item['req']->url, $item['token']];
            $out[$k] = new AcHttpResponse(200, '{"ok":true}');
        }
        return $out;
    }
);
$multiRes = $multiClient->sendMulti([
    'priv' => new AcHttpRequest('GET', 'https://svc.test/private', [], null, 5, 2, false, 7, null, true, false, false),
    'anon' => new AcHttpRequest('GET', 'https://svc.test/public', [], null, 5, 2, false, null, null, false, false, false),
    'fall' => new AcHttpRequest('GET', 'https://svc.test/fallback', [], null, 5, 2, false, 7, null, true, false, true),
]);
assertSame(['priv', 'anon', 'fall'], array_keys($multiRes), 'sendMulti preserves associative keys with short-circuited requests');
assertSame(401, $multiRes['priv']->status, 'sendMulti short-circuits private request with null token to 401');
assertSame(true, $multiRes['priv']->authExpired, 'sendMulti marks short-circuited 401 as authExpired');
assertSame(200, $multiRes['anon']->status, 'sendMulti still executes sibling anonymous request');
assertSame(200, $multiRes['fall']->status, 'sendMulti allows anonymous fallback when allowAnonymousFallback=true');
assertSame(
    [['https://svc.test/public', null], ['https://svc.test/fallback', null]],
    $multiSeen,
    'sendMulti never dispatches private request without token to transport'
);

// 7. Unified SSRF validator (includes/safe-url.php) + AcHttpRequest::$resolvePins
assertSame(true,  acIsPublicIp('93.184.216.34'), 'safe-url: public IPv4 allowed');
assertSame(true,  acIsPublicIp('2606:2800:220:1:248:1893:25c8:1946'), 'safe-url: public IPv6 allowed');
assertSame(false, acIsPublicIp('0.0.0.0'), 'safe-url: 0.0.0.0/8 rejected');
assertSame(false, acIsPublicIp('0.1.2.3'), 'safe-url: 0.1.2.3 in 0.0.0.0/8 rejected');
assertSame(false, acIsPublicIp('127.0.0.1'), 'safe-url: loopback IPv4 rejected');
assertSame(false, acIsPublicIp('10.0.0.1'), 'safe-url: RFC 1918 10/8 rejected');
assertSame(false, acIsPublicIp('172.16.0.1'), 'safe-url: RFC 1918 172.16/12 rejected');
assertSame(false, acIsPublicIp('192.168.1.1'), 'safe-url: RFC 1918 192.168/16 rejected');
assertSame(false, acIsPublicIp('169.254.169.254'), 'safe-url: link-local metadata IP rejected');
assertSame(false, acIsPublicIp('100.64.0.1'), 'safe-url: CGNAT 100.64/10 rejected');
assertSame(false, acIsPublicIp('198.18.0.1'), 'safe-url: benchmark 198.18/15 rejected');
assertSame(false, acIsPublicIp('198.19.255.254'), 'safe-url: benchmark 198.19/15 rejected');
assertSame(false, acIsPublicIp('224.0.0.1'), 'safe-url: multicast >=224.0.0.0 rejected');
assertSame(false, acIsPublicIp('240.0.0.1'), 'safe-url: reserved >=240.0.0.0 rejected');
assertSame(false, acIsPublicIp('::'), 'safe-url: IPv6 unspecified rejected');
assertSame(false, acIsPublicIp('::1'), 'safe-url: IPv6 loopback rejected');
assertSame(false, acIsPublicIp('::ffff:127.0.0.1'), 'safe-url: dotted-quad IPv4-mapped loopback rejected');
assertSame(false, acIsPublicIp('::ffff:7f00:1'), 'safe-url: hex IPv4-mapped loopback rejected');
assertSame(false, acIsPublicIp('::ffff:100.64.0.1'), 'safe-url: IPv4-mapped CGNAT rejected');
assertSame(false, acIsPublicIp('::ffff:a9fe:a9fe'), 'safe-url: hex IPv4-mapped metadata IP rejected');
assertSame(false, acIsPublicIp('fc00::1'), 'safe-url: IPv6 ULA fc00::/7 rejected');
assertSame(false, acIsPublicIp('fd12:3456::1'), 'safe-url: IPv6 ULA fd00::/8 rejected');
assertSame(false, acIsPublicIp('fe80::1'), 'safe-url: IPv6 link-local fe80::/10 rejected');
assertSame(false, acIsPublicIp('ff02::1'), 'safe-url: IPv6 multicast ff00::/8 rejected');
assertSame(false, acIsPublicIp('64:ff9b::7f00:1'), 'safe-url: NAT64 embedded loopback rejected');
assertSame(true,  acIsPublicIp('::ffff:93.184.216.34'), 'safe-url: IPv4-mapped public IP allowed');

$dualStack = acResolveSafeUrl(
    'https://api.example.com/feed.xml',
    ['https'],
    [443],
    false,
    static fn(string $h): array => ['2606:2800:220:1:248:1893:25c8:1946', '93.184.216.34']
);
assertSame(['93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946'], $dualStack !== null ? array_reverse($dualStack['ips']) : null, 'safe-url: keeps both A and AAAA public IPs');
assertSame(
    ['api.example.com:443:93.184.216.34,[2606:2800:220:1:248:1893:25c8:1946]'],
    $dualStack['resolvePins'] ?? null,
    'safe-url: resolvePins puts IPv4 first and brackets IPv6'
);
assertSame(
    null,
    acResolveSafeUrl('https://rebind.example.com/', ['https'], [443], false, static fn(): array => ['93.184.216.34', '::ffff:7f00:1']),
    'safe-url: mixed public + hex IPv4-mapped loopback fails closed'
);

$defaultReq = new AcHttpRequest('GET', 'https://api.example.com/test');
assertSame([], $defaultReq->resolvePins, 'AcHttpRequest::$resolvePins defaults to empty array');

$pinnedReq = new AcHttpRequest(
    'GET',
    'https://api.example.com/test',
    [],
    null,
    10,
    5,
    false,
    null,
    null,
    true,
    true,
    false,
    AcHttpRequest::DEFAULT_MAX_RESPONSE_BYTES,
    ['api.example.com:443:93.184.216.34']
);
assertSame(['api.example.com:443:93.184.216.34'], $pinnedReq->resolvePins, 'AcHttpRequest::$resolvePins preserves CURLOPT_RESOLVE entries');
assertSame(true, (new ReflectionProperty(AcHttpRequest::class, 'resolvePins'))->isReadOnly(), 'AcHttpRequest::$resolvePins is readonly');
