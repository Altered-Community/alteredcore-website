<?php
/**
 * Minimal server-side client for Altered Decks API operations still invoked by PHP
 * (link previews in `deck-preview/preview.php` and user deck-ID ownership checks in
 * `api/my-deck-ids.php`). Client-side deck CRUD runs directly from the Angular SPA
 * through `/api/v1/services/decks/*`.
 *
 * Built on AcServiceClient (injectable for unit tests).
 */

require_once dirname(__DIR__, 3) . '/includes/service-client.php';

final class DeckService
{
    private string $decksApiUrl;
    private AcServiceClient $client;

    public function __construct(?string $decksApiUrl = null, ?AcServiceClient $client = null)
    {
        $this->decksApiUrl = rtrim(
            $decksApiUrl ?? (defined('DECKS_API_URL') ? (string)DECKS_API_URL : ''),
            '/'
        );
        $this->client = $client ?? AcServiceClient::default();
    }

    public function get(
        string $deckId,
        string $lang = '',
        ?int $userId = null,
        int $timeout = 15,
        ?string $bearerToken = null
    ): AcHttpResponse {
        $url = $this->decksApiUrl . '/api/decks/' . rawurlencode($deckId)
            . ($lang !== '' ? '?locale=' . rawurlencode($lang) : '');
        $req = new AcHttpRequest('GET', $url, ['Accept: application/json'], null, $timeout, 5, false, $userId, $bearerToken, $bearerToken === null);
        return $this->client->send($req);
    }

    /**
     * Fetch all decks belonging to $userId (handles `member`, `hydra:member`, `data`, or flat list).
     *
     * @return array{ok: bool, decks: array<int, array<mixed>>, status: int, authExpired: bool, error: string, response_preview: string}
     */
    public function fetchAllUserDecks(int $userId, int $timeout = 20): array
    {
        if ($userId <= 0 || $this->decksApiUrl === '') {
            return ['ok' => false, 'decks' => [], 'status' => 401, 'authExpired' => true, 'error' => 'unauthenticated', 'response_preview' => ''];
        }
        $url = $this->decksApiUrl . '/api/decks?' . http_build_query(['page' => 1, 'itemsPerPage' => 1000]);
        $res = $this->client->send(new AcHttpRequest('GET', $url, ['Accept: application/json'], null, $timeout, 5, false, $userId));
        $preview = is_string($res->body) ? mb_substr($res->body, 0, 1000) : '';
        if ($res->isUnreachable()) {
            return [
                'ok'               => false,
                'decks'            => [],
                'status'           => $res->status,
                'authExpired'      => $res->status === 401 && $res->authExpired,
                'error'            => $res->curlError !== '' ? $res->curlError : ($res->authExpired ? 'unauthenticated' : 'service_unreachable'),
                'response_preview' => $preview,
            ];
        }
        $body = $res->json();
        if (!$res->isOk() || !is_array($body)) {
            return [
                'ok'               => false,
                'decks'            => [],
                'status'           => $res->status,
                'authExpired'      => $res->status === 401 && $res->authExpired,
                'error'            => $res->errorDetail() ?: ('HTTP ' . $res->status),
                'response_preview' => $preview,
            ];
        }
        $items = $body['member'] ?? ($body['hydra:member'] ?? ($body['data'] ?? $body));
        if (!is_array($items)) {
            return [
                'ok'               => false,
                'decks'            => [],
                'status'           => $res->status,
                'authExpired'      => false,
                'error'            => 'malformed_deck_list',
                'response_preview' => $preview,
            ];
        }
        return ['ok' => true, 'decks' => $items, 'status' => $res->status, 'authExpired' => false, 'error' => '', 'response_preview' => $preview];
    }

    /**
     * List the IDs of all decks belonging to $userId.
     *
     * @return array{ok: bool, ids: string[], status: int, authExpired: bool, unreachable: bool}
     */
    public function listMyDeckIds(int $userId, int $timeout = 20): array
    {
        $list = $this->fetchAllUserDecks($userId, $timeout);
        if (!$list['ok']) {
            $unauth = $list['status'] === 401 && $list['authExpired'];
            return [
                'ok'          => false,
                'ids'         => [],
                'status'      => $unauth ? 401 : ($list['status'] >= 400 ? $list['status'] : 502),
                'authExpired' => $unauth,
                'unreachable' => !$unauth && $list['status'] === 0,
            ];
        }
        $ids = [];
        foreach ($list['decks'] as $deck) {
            if (is_array($deck) && isset($deck['id']) && is_string($deck['id'])) {
                $ids[] = $deck['id'];
            }
        }
        return ['ok' => true, 'ids' => $ids, 'status' => 200, 'authExpired' => false, 'unreachable' => false];
    }
}
