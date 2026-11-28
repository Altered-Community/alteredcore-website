<?php

namespace AlteredCore\EquinoxDeckImport\Application\UseCase;

use AlteredCore\EquinoxDeckImport\Application\Dto\ImportResult;
use AlteredCore\EquinoxDeckImport\Domain\Card;
use AlteredCore\EquinoxDeckImport\Domain\Deck;
use DeckService;
use DomainException;

/**
 * Use case behind the `import-deck` endpoint: validate one deck, skip it if an
 * identical deck already exists (content hash over the candidate ids the parse
 * step found), otherwise create it via DeckService. The exported card references
 * are sent as they are: the Deck API keeps a print (alt art, promo) as the deck's own
 * art choice, and the player's global alt-art preferences apply to the other cards
 * when the deck is shown (AlteredOwnership), so they are not written into the list.
 */
final class ImportDeck
{
    private DeckService $decks;
    private int $userId;

    public function __construct(DeckService $decks, int $userId)
    {
        $this->decks  = $decks;
        $this->userId = $userId;
    }

    /**
     * @param array<string,mixed>  $body     decoded JSON request body
     * @param array<string,string> $messages localized import messages
     */
    public function execute(array $body, array $messages, bool $withDebug): ImportResult
    {
        $name = trim((string) ($body['name'] ?? ''));
        $cardsRaw = $body['cards'] ?? [];
        if ($name === '' || !is_array($cardsRaw) || $cardsRaw === []) {
            return ImportResult::rejected(400, 'invalid_deck', $messages['invalid_deck']);
        }

        $cards = $this->toCards($cardsRaw);
        if ($cards === null) {
            return ImportResult::rejected(400, 'invalid_card', $messages['invalid_card']);
        }

        if ($this->userId <= 0) {
            return ImportResult::rejected(401, 'no_token', $messages['no_token']);
        }

        $deck = new Deck($name, trim((string) ($body['format'] ?? 'standard')), trim((string) ($body['hero'] ?? '')), $cards);
        $dedup = $this->checkDuplicate($deck, $this->matchingIds($body));

        if ($dedup['matched']) {
            return ImportResult::skipped($withDebug ? $this->debug($deck, $dedup, null) : []);
        }

        return $this->createDeck($deck, $dedup, $messages, $withDebug);
    }

    /**
     * Build the card list, returning null if any card is invalid.
     *
     * @param array<int,mixed> $cardsRaw
     * @return Card[]|null
     */
    private function toCards(array $cardsRaw): ?array
    {
        $cards = [];
        foreach ($cardsRaw as $raw) {
            if (!is_array($raw)) {
                return null;
            }
            try {
                $cards[] = new Card((string) ($raw['cardReference'] ?? ''), (int) ($raw['quantity'] ?? 0));
            } catch (DomainException $e) {
                return null;
            }
        }

        return $cards;
    }

    /**
     * @param array<string,mixed> $body
     * @return string[]
     */
    private function matchingIds(array $body): array
    {
        $ids = $body['matching_ids'] ?? [];
        if (!is_array($ids)) {
            return [];
        }

        return array_values(array_filter(array_map('strval', $ids)));
    }

    /**
     * Compare the deck against its candidate duplicates by content hash.
     *
     * @param string[] $matchingIds
     * @return array{matched: bool, incoming_hash: string, matching_ids: string[], checked: array, fetch_errors: array}
     */
    private function checkDuplicate(Deck $deck, array $matchingIds): array
    {
        $dedup = [
            'matched' => false,
            'incoming_hash' => $deck->contentHash(),
            'matching_ids' => $matchingIds,
            'checked' => [],
            'fetch_errors' => [],
        ];
        if ($matchingIds === []) {
            return $dedup;
        }

        $fetched = $this->decks->fetchByIds($matchingIds, $this->userId);
        $dedup['fetch_errors'] = array_slice($fetched['errors'], 0, 3, true);

        foreach ($fetched['decks'] as $id => $apiDeck) {
            $apiCards = $apiDeck['deckCards'] ?? $apiDeck['cards'] ?? [];
            $apiCards = is_array($apiCards) ? $apiCards : [];
            $apiHash = Deck::hashFrom((string) ($apiDeck['name'] ?? $deck->name()), $apiCards);
            $matched = $apiHash === $dedup['incoming_hash'];
            $dedup['checked'][] = [
                'id' => (string) $id,
                'name' => (string) ($apiDeck['name'] ?? ''),
                'cards_count' => count($apiCards),
                'api_hash' => $apiHash,
                'matched' => $matched,
            ];
            if ($matched) {
                $dedup['matched'] = true;

                break;
            }
        }

        return $dedup;
    }

    /**
     * @param array<string,string> $messages
     */
    private function createDeck(Deck $deck, array $dedup, array $messages, bool $withDebug): ImportResult
    {
        $payload = [
            'name'      => $deck->name() !== '' ? $deck->name() : 'Imported deck',
            'format'    => $deck->format(),
            'isPublic'  => false,
            'isDraft'   => false,
            'deckCards' => array_map(static fn(Card $c): array => $c->toApiArray(), $deck->normalizedCards()),
        ];

        $res     = $this->decks->create($payload, $this->userId);
        $preview = is_string($res->body) ? mb_substr($res->body, 0, 800) : '';

        if ($res->isOk()) {
            $data  = $res->json();
            $debug = $withDebug ? $this->debug($deck, $dedup, ['http' => $res->status, 'response_preview' => $preview, 'error' => '']) : [];
            return ImportResult::imported(is_array($data) ? ($data['id'] ?? null) : null, $debug);
        }

        if ($res->status === 401 && $res->authExpired) {
            return ImportResult::rejected(401, 'no_token', $messages['no_token']);
        }

        $http  = $res->isUnreachable() ? 0 : $res->status;
        $error = $res->curlError !== '' ? $res->curlError : ($res->errorDetail() ?: ('HTTP ' . $res->status));
        $this->logFailure($http, $deck->name(), $error);
        $debug = $withDebug ? $this->debug($deck, $dedup, ['http' => $http, 'response_preview' => $preview, 'error' => $error]) : [];

        return ImportResult::apiError('http_' . $http, $messages[$this->messageKey($http)] ?? $messages['err_generic'], $debug);
    }

    private function logFailure(int $http, string $deckName, string $apiError): void
    {
        if ($apiError !== '') {
            error_log(sprintf('[equinox-deck-import] import failed HTTP %d for deck "%s": %s', $http, $deckName, $apiError));
        }
    }

    /**
     * Map an HTTP status to a localized message key (http 0 = transport failure).
     */
    private function messageKey(int $http): string
    {
        if ($http === 0) {
            return 'err_network';
        }
        if ($http === 401) {
            return 'err_session';
        }
        if ($http === 429) {
            return 'err_rate';
        }
        if ($http === 400) {
            return 'err_bad_request';
        }
        if (in_array($http, [502, 503, 504], true)) {
            return 'err_unavailable';
        }
        if ($http >= 500) {
            return 'err_server';
        }

        return 'err_generic';
    }

    /**
     * @param array<string,mixed>|null $api
     * @return array<string,mixed>
     */
    private function debug(Deck $deck, array $dedup, ?array $api): array
    {
        $debug = [
            'request' => [
                'name' => $deck->name(),
                'format' => $deck->format(),
                'hero' => $deck->hero(),
                'card_count' => count($deck->cards()),
                'normalized_count' => count($deck->normalizedCards()),
                'incoming_hash' => $dedup['incoming_hash'],
            ],
            'dedup' => [
                'matching_ids' => $dedup['matching_ids'],
                'checked' => $dedup['checked'],
                'fetch_errors' => $dedup['fetch_errors'],
                'decision' => $dedup['matched'] ? 'skip' : 'import',
            ],
            'import' => null,
        ];
        if ($api !== null) {
            $debug['import'] = [
                'http' => (int) ($api['http'] ?? 0),
                'response_preview' => (string) ($api['response_preview'] ?? ''),
                'error' => (string) ($api['error'] ?? ''),
            ];
        }

        return $debug;
    }
}
