<?php
// Tests for collapsed ImportDeck use case + DeckService::fetchAllUserDecks / fetchByIds.

require_once dirname(__DIR__, 2) . '/cards/includes/deck-service.php';

use AlteredCore\EquinoxDeckImport\Application\UseCase\ImportDeck;
use AlteredCore\EquinoxDeckImport\Presentation\Translations;

$msg = Translations::import('en');

// 1. DeckService::fetchAllUserDecks unwraps member & hydra:member envelopes
$listClient = new AcServiceClient(
    static function (AcHttpRequest $req, ?string $token): AcHttpResponse {
        if ($token === 'hydra') {
            return new AcHttpResponse(200, json_encode(['hydra:member' => [['id' => 'd1', 'name' => 'Hydra Deck']]]));
        }
        return new AcHttpResponse(200, json_encode(['member' => [['id' => 'd2', 'name' => 'Member Deck']]]));
    },
    static fn(int $uid, bool $force): ?string => $uid === 2 ? 'hydra' : 'member',
    static function (bool $release): void {}
);
$listSvc = new DeckService('https://decks.test', $listClient);
$m = $listSvc->fetchAllUserDecks(1);
assertSame(true, $m['ok'], 'fetchAllUserDecks succeeds on member envelope');
assertSame('Member Deck', $m['decks'][0]['name'] ?? null, 'fetchAllUserDecks returns member decks');
$h = $listSvc->fetchAllUserDecks(2);
assertSame(true, $h['ok'], 'fetchAllUserDecks succeeds on hydra:member envelope');
assertSame('Hydra Deck', $h['decks'][0]['name'] ?? null, 'fetchAllUserDecks returns hydra:member decks');

// 2. ImportDeck skips identical duplicate deck found via fetchByIds()
$dupClient = new AcServiceClient(
    static fn(AcHttpRequest $req, ?string $token): AcHttpResponse => new AcHttpResponse(400, '{}'),
    static fn(int $uid, bool $force): ?string => 'tok',
    static function (bool $release): void {},
    static function (array $prepared): array {
        $out = [];
        foreach ($prepared as $k => $_) {
            $out[$k] = new AcHttpResponse(200, json_encode([
                'id'        => 'existing-1',
                'name'      => 'My Imported Deck',
                'deckCards' => [
                    ['cardReference' => 'ALT_CORE_B_AX_01_C', 'quantity' => 1],
                    ['cardReference' => 'ALT_CORE_B_AX_02_C', 'quantity' => 3],
                ],
            ]));
        }
        return $out;
    }
);
$dupUseCase = new ImportDeck(new DeckService('https://decks.test', $dupClient), 7);
$dupRes = $dupUseCase->execute([
    'name'         => 'My Imported Deck',
    'format'       => 'standard',
    'hero'         => 'ALT_CORE_B_AX_01_C',
    'matching_ids' => ['existing-1'],
    'cards'        => [['cardReference' => 'ALT_CORE_B_AX_02_C', 'quantity' => 3]],
], $msg, false)->toArray();
assertSame('skip', $dupRes['status'] ?? null, 'ImportDeck skips identical deck found in fetchByIds');

// 3. ImportDeck creates new deck when distinct and maps 429 rate-limit error
$createdPayloads = [];
$createClient = new AcServiceClient(
    static function (AcHttpRequest $req, ?string $token) use (&$createdPayloads): AcHttpResponse {
        $payload = json_decode((string)$req->body, true);
        $createdPayloads[] = $payload;
        if (($payload['name'] ?? '') === 'Rate Limited') {
            return new AcHttpResponse(429, json_encode(['detail' => 'slow down']));
        }
        return new AcHttpResponse(201, json_encode(['id' => 'new-deck-42']));
    },
    static fn(int $uid, bool $force): ?string => 'tok',
    static function (bool $release): void {}
);
$createUseCase = new ImportDeck(new DeckService('https://decks.test', $createClient), 7);
$okRes = $createUseCase->execute([
    'name'   => 'Fresh Deck',
    'format' => 'frontier',
    'hero'   => 'ALT_CORE_B_AX_01_C',
    'cards'  => [['cardReference' => 'ALT_CORE_B_AX_02_C', 'quantity' => 3]],
], $msg, false)->toArray();
assertSame('imported', $okRes['status'] ?? null, 'ImportDeck creates new distinct deck');
assertSame('new-deck-42', $okRes['id'] ?? null, 'ImportDeck returns created id');
assertSame(2, count($createdPayloads[0]['deckCards'] ?? []), 'ImportDeck prepends hero to deckCards');

$rateRes = $createUseCase->execute([
    'name'  => 'Rate Limited',
    'cards' => [['cardReference' => 'ALT_CORE_B_AX_02_C', 'quantity' => 2]],
], $msg, false)->toArray();
assertSame('error', $rateRes['status'] ?? null, 'ImportDeck returns error on 429');
assertSame('http_429', $rateRes['error_code'] ?? null, 'ImportDeck exposes http_429 error_code');
assertSame($msg['err_rate'], $rateRes['error_msg'] ?? null, 'ImportDeck maps 429 to localized err_rate');
