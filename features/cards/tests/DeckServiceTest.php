<?php
// Tests for features/cards/includes/deck-service.php (DeckService).
require_once dirname(__DIR__) . '/includes/deck-service.php';

// 1. get() encodes deck id, attaches optional locale, and forwards bearer token
$capturedGet = [];
$getClient = new AcServiceClient(
    static function (AcHttpRequest $req, ?string $token) use (&$capturedGet): AcHttpResponse {
        $capturedGet[] = [
            'method'       => $req->method,
            'url'          => $req->url,
            'token'        => $token,
            'timeout'      => $req->timeout,
            'retryOn401'   => $req->retryOn401,
        ];
        return new AcHttpResponse(200, json_encode(['id' => 'deck-1', 'name' => 'Alpha']));
    },
    static fn(int $uid, bool $force): ?string => 'user-tok-' . $uid,
    static function (bool $release): void {}
);
$getSvc = new DeckService('https://decks.test/', $getClient);

$resPublic = $getSvc->get('deck/1', 'fr', null, 4);
assertSame(200, $resPublic->status, 'get() returns 200 response');
assertSame('https://decks.test/api/decks/deck%2F1?locale=fr', $capturedGet[0]['url'], 'get() trims trailing slash, encodes id, and appends locale');
assertSame(null, $capturedGet[0]['token'], 'get() sends anonymous request when userId and bearerToken are null');
assertSame(4, $capturedGet[0]['timeout'], 'get() forwards custom timeout');

$getSvc->get('deck-2', '', null, 10, 'explicit-jwt');
assertSame('https://decks.test/api/decks/deck-2', $capturedGet[1]['url'], 'get() omits locale when empty');
assertSame('explicit-jwt', $capturedGet[1]['token'], 'get() forwards explicit bearer token');
assertSame(false, $capturedGet[1]['retryOn401'], 'get() disables retryOn401 with explicit bearer token');

// 2. fetchAllUserDecks() rejects invalid userId / unconfigured URL without calling upstream
$uncalled = 0;
$noopClient = new AcServiceClient(
    static function () use (&$uncalled): AcHttpResponse {
        $uncalled++;
        return new AcHttpResponse(200, '[]');
    },
    static fn(int $uid, bool $force): ?string => 'tok',
    static function (bool $release): void {}
);
$unauthZero = (new DeckService('https://decks.test', $noopClient))->fetchAllUserDecks(0);
assertSame(false, $unauthZero['ok'], 'fetchAllUserDecks rejects userId <= 0');
assertSame(true, $unauthZero['authExpired'], 'fetchAllUserDecks marks userId <= 0 as authExpired');
$unconfUrl = (new DeckService('', $noopClient))->fetchAllUserDecks(5);
assertSame(false, $unconfUrl['ok'], 'fetchAllUserDecks rejects empty decksApiUrl');
assertSame(0, $uncalled, 'fetchAllUserDecks makes no HTTP call for invalid userId or empty URL');

// 3. listMyDeckIds() handles member / hydra:member / data / flat envelopes, 401 authExpired & unreachable
$idsClient = new AcServiceClient(
    static function (AcHttpRequest $req, ?string $token): AcHttpResponse {
        if ($token === 'expired') {
            return new AcHttpResponse(401, null);
        }
        if ($token === 'down') {
            return new AcHttpResponse(0, null, '', 'Connection refused');
        }
        if ($token === 'hydra') {
            return new AcHttpResponse(200, json_encode(['hydra:member' => [['id' => 'h1'], ['id' => 'h2']]]));
        }
        if ($token === 'data') {
            return new AcHttpResponse(200, json_encode(['data' => [['id' => 'd1'], ['id' => 123], 'skip']]));
        }
        if ($token === 'flat') {
            return new AcHttpResponse(200, json_encode([['id' => 'f1']]));
        }
        return new AcHttpResponse(200, json_encode(['member' => [['id' => 'm1'], ['id' => 'm2']]]));
    },
    static function (int $uid, bool $force): ?string {
        if ($uid === 99) return $force ? null : 'expired';
        if ($uid === 98) return 'down';
        if ($uid === 2) return 'hydra';
        if ($uid === 3) return 'data';
        if ($uid === 4) return 'flat';
        return 'tok';
    },
    static function (bool $release): void {}
);
$idsSvc = new DeckService('https://decks.test', $idsClient);
assertSame(['ok' => true, 'ids' => ['m1', 'm2'], 'status' => 200, 'authExpired' => false, 'unreachable' => false], $idsSvc->listMyDeckIds(1), 'listMyDeckIds reads member envelope');
assertSame(['ok' => true, 'ids' => ['h1', 'h2'], 'status' => 200, 'authExpired' => false, 'unreachable' => false], $idsSvc->listMyDeckIds(2), 'listMyDeckIds reads hydra:member envelope');
assertSame(['ok' => true, 'ids' => ['d1'], 'status' => 200, 'authExpired' => false, 'unreachable' => false], $idsSvc->listMyDeckIds(3), 'listMyDeckIds reads data envelope and skips non-string IDs');
assertSame(['ok' => true, 'ids' => ['f1'], 'status' => 200, 'authExpired' => false, 'unreachable' => false], $idsSvc->listMyDeckIds(4), 'listMyDeckIds reads flat list envelope');

$expRes = $idsSvc->listMyDeckIds(99);
assertSame(false, $expRes['ok'], 'listMyDeckIds fails on expired session');
assertSame(true, $expRes['authExpired'], 'listMyDeckIds flags authExpired on 401');
assertSame(401, $expRes['status'], 'listMyDeckIds returns status 401 on expired session');

$downRes = $idsSvc->listMyDeckIds(98);
assertSame(false, $downRes['ok'], 'listMyDeckIds fails when API is unreachable');
assertSame(true, $downRes['unreachable'], 'listMyDeckIds flags unreachable on transport failure');
assertSame(502, $downRes['status'], 'listMyDeckIds maps status 0 to HTTP 502');
