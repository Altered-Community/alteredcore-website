<?php
/**
 * Core service for Altered Decks API operations across cards, tournaments,
 * equinox-import, and Re:Builder.
 *
 * Built on AcServiceClient (injectable for unit tests), consolidating decklist
 * import, Altered.gg import, listing, defensive sorting, ownership checks,
 * add-card/rename/visibility/archive/delete/duplicate, and upvotes behind one seam.
 */

require_once dirname(__DIR__, 3) . '/includes/service-client.php';
require_once __DIR__ . '/altered-catalog.php';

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

    // ── Pure parsers & payload builders ─────────────────────────────────────

    /**
     * Parse plain-text decklist lines (`3 ALT_CORE_B_AX_02_C`).
     *
     * @return list<array{cardReference: string, quantity: int}>
     */
    public static function parseDecklist(string $text): array
    {
        $lines     = explode("\n", str_replace("\r", '', trim($text)));
        $deckCards = [];
        foreach ($lines as $line) {
            $line = trim($line);
            if ($line === '' || $line[0] === '#') {
                continue;
            }
            if (preg_match('/^(\d+)\s+(ALT_\S+)$/i', $line, $m)) {
                $deckCards[] = ['cardReference' => $m[2], 'quantity' => (int)$m[1]];
            }
        }
        return $deckCards;
    }

    /**
     * Normalize {cardReference, quantity} lines, skipping entries without a reference.
     *
     * @param array<int, mixed> $lines
     * @return list<array{cardReference: string, quantity: int}>
     */
    public static function normalizeLines(array $lines): array
    {
        $out = [];
        foreach ($lines as $line) {
            if (!is_array($line) || empty($line['cardReference']) || !is_string($line['cardReference'])) {
                continue;
            }
            $out[] = [
                'cardReference' => $line['cardReference'],
                'quantity'      => max(1, (int)($line['quantity'] ?? 1)),
            ];
        }
        return $out;
    }

    /**
     * Extract canonical lines + altArtOverrides (or concrete prints for older API payloads)
     * for any deck write that must preserve existing art choices.
     *
     * @return array{deckCards: list<array{cardReference: string, quantity: int}>, altArtOverrides: ?array}
     */
    public static function contentForWrite(array $deck): array
    {
        $canonical = is_array($deck['canonicalCards'] ?? null) ? self::normalizeLines($deck['canonicalCards']) : [];
        if ($canonical) {
            $overrides = is_array($deck['altArtOverrides'] ?? null) ? $deck['altArtOverrides'] : null;
            if ($overrides !== null) {
                $cards  = is_array($overrides['cards'] ?? null) ? $overrides['cards'] : [];
                $tokens = is_array($overrides['tokens'] ?? null) ? array_values($overrides['tokens']) : [];
                $overrides = ['cards' => $cards ?: new stdClass(), 'tokens' => $tokens];
            }
            return ['deckCards' => $canonical, 'altArtOverrides' => $overrides];
        }
        $prints = self::normalizeLines(is_array($deck['cards'] ?? null) ? $deck['cards'] : []);
        if (!$prints) {
            $prints = self::normalizeLines(is_array($deck['deckCards'] ?? null) ? $deck['deckCards'] : []);
        }
        return ['deckCards' => $prints, 'altArtOverrides' => null];
    }

    /**
     * Build the POST /api/decks payload for duplicating an existing deck as a private active copy.
     *
     * @return array<string, mixed>
     */
    public static function buildDuplicatePayload(array $sourceDeck, string $newName): array
    {
        $content = self::contentForWrite($sourceDeck);
        $format  = $sourceDeck['format'] ?? 'standard';
        $newName = trim($newName);

        $payload = [
            'name'      => $newName !== '' ? $newName : (string)($sourceDeck['name'] ?? 'Deck'),
            'format'    => $format,
            'isPublic'  => false,
            'isDraft'   => false,
            'deckCards' => $content['deckCards'],
        ];
        if ($content['altArtOverrides'] !== null) {
            $payload['altArtOverrides'] = $content['altArtOverrides'];
        }

        $description = trim((string)($sourceDeck['description'] ?? ''));
        if ($description !== '') {
            $payload['description'] = $description;
        }

        return $payload;
    }

    /**
     * Build the PATCH /api/decks/{id} payload that increments or appends one copy of $cardRef.
     *
     * @return array<string, mixed>
     */
    public static function buildAddCardPatch(array $deck, string $cardRef): array
    {
        $content   = self::contentForWrite($deck);
        $deckCards = $content['deckCards'];
        $found     = false;
        foreach ($deckCards as $i => $line) {
            if ($line['cardReference'] === $cardRef) {
                $deckCards[$i]['quantity']++;
                $found = true;
                break;
            }
        }
        if (!$found) {
            $deckCards[] = ['cardReference' => $cardRef, 'quantity' => 1];
        }
        $patch = ['deckCards' => $deckCards];
        if ($content['altArtOverrides'] !== null) {
            $patch['altArtOverrides'] = $content['altArtOverrides'];
        }
        return $patch;
    }

    /**
     * Extract an Altered.gg deck ID from a full URL or raw ID string.
     */
    public static function parseAlteredGgId(string $input): ?string
    {
        $input = trim($input);
        if (preg_match('#altered\.gg/(?:[^/]+/)?decks/([A-Z0-9]+)#i', $input, $m)) {
            return strtoupper($m[1]);
        }
        if (preg_match('/^[A-Z0-9]{10,}$/i', $input)) {
            return strtoupper($input);
        }
        return null;
    }

    /**
     * Convert an Altered.gg `deck_user_lists` payload into a Decks API POST payload.
     *
     * @param array<string, mixed> $ggData
     * @param array<string, array<string, mixed>> $formats
     * @return array<string, mixed>|null null when the source contains no valid cards
     */
    public static function buildAlteredGgImportPayload(
        array $ggData,
        array $formats,
        string $fallbackName = 'Unnamed'
    ): ?array {
        $deckName   = trim((string)($ggData['name'] ?? '')) ?: $fallbackName;
        $heroRef    = $ggData['alterator']['reference'] ?? null;
        $deckFormat = alteredFormatForGgMode((string)($ggData['eventFormat'] ?? ''), $formats);

        $deckCards = [];
        if (is_string($heroRef) && $heroRef !== '') {
            $deckCards[] = ['cardReference' => $heroRef, 'quantity' => 1];
        }
        foreach (is_array($ggData['deckCardsByType'] ?? null) ? $ggData['deckCardsByType'] : [] as $typeData) {
            if (!is_array($typeData)) {
                continue;
            }
            foreach (is_array($typeData['deckUserListCard'] ?? null) ? $typeData['deckUserListCard'] : [] as $entry) {
                $ref = is_array($entry) ? ($entry['card']['reference'] ?? null) : null;
                $qty = is_array($entry) ? (int)($entry['quantity'] ?? 0) : 0;
                if (is_string($ref) && $ref !== '' && $qty > 0) {
                    $deckCards[] = ['cardReference' => $ref, 'quantity' => $qty];
                }
            }
        }

        if (empty($deckCards)) {
            return null;
        }

        return [
            'name'      => $deckName,
            'format'    => $deckFormat,
            'isPublic'  => false,
            'isDraft'   => false,
            'deckCards' => $deckCards,
        ];
    }

    /**
     * Defensively re-sort a Decks API collection envelope (`member` / `hydra:member` / flat list).
     *
     * @param array<mixed> $data
     * @return array<mixed>
     */
    public static function sortDeckListPayload(array $data, string $field, string $dir): array
    {
        $cmp = static function ($a, $b) use ($field, $dir): int {
            $va = is_array($a) ? ($a[$field] ?? '') : '';
            $vb = is_array($b) ? ($b[$field] ?? '') : '';
            $r  = $field === 'name'
                ? strcasecmp((string)$va, (string)$vb)
                : strcmp((string)$va, (string)$vb);
            return $dir === 'desc' ? -$r : $r;
        };

        if (isset($data['member']) && is_array($data['member'])) {
            usort($data['member'], $cmp);
        } elseif (isset($data['hydra:member']) && is_array($data['hydra:member'])) {
            usort($data['hydra:member'], $cmp);
        } elseif (isset($data[0]) || empty($data)) {
            usort($data, $cmp);
        }
        return $data;
    }

    // ── Remote Decks API operations ─────────────────────────────────────────

    public function listPublic(array $filters, string $lang, ?int $userId, string $publicPath = '/api/decks/public'): AcHttpResponse
    {
        $page   = max(1, (int)($filters['page'] ?? 1));
        $format = (string)($filters['format'] ?? '');
        if (!preg_match('/^[a-z_]*$/', $format)) {
            $format = '';
        }
        $order = (string)($filters['order'] ?? 'updatedAt');
        $dir   = (string)($filters['dir'] ?? 'desc');
        if (!in_array($order, ['createdAt', 'updatedAt', 'name', 'upvoteCount'], true)) {
            $order = 'updatedAt';
        }
        if (!in_array($dir, ['asc', 'desc'], true)) {
            $dir = 'desc';
        }
        if ($order === 'upvoteCount') {
            $dir = 'desc';
        }

        $faction = (string)($filters['faction'] ?? '');
        if (!preg_match('/^[A-Z]{2}$/', $faction)) {
            $faction = '';
        }
        $hero = (string)($filters['hero'] ?? '');
        if (!preg_match('/^[A-Z0-9_]+$/', $hero)) {
            $hero = '';
        }
        $q = trim((string)($filters['q'] ?? ''));
        if (mb_strlen($q) > 100) {
            $q = mb_substr($q, 0, 100);
        }

        $apiParams = ['page' => $page, 'itemsPerPage' => 24, 'locale' => $lang];
        if ($format  !== '') $apiParams['format']  = strtolower($format);
        if ($faction !== '') $apiParams['faction'] = $faction;
        if ($hero    !== '') $apiParams['hero']    = $hero;
        if ($q       !== '') $apiParams['name']    = $q;

        $url = $this->decksApiUrl . $publicPath . '?' . http_build_query($apiParams) . '&order[' . $order . ']=' . $dir;
        $req = new AcHttpRequest('GET', $url, ['Accept: application/json'], null, 10, 5, false, $userId);
        return $this->client->send($req);
    }

    /**
     * @return array{response: AcHttpResponse, order: string, dir: string}
     */
    public function listMine(array $filters, string $lang, int $userId): array
    {
        $page   = max(1, (int)($filters['page'] ?? 1));
        $format = (string)($filters['format'] ?? '');
        if (!preg_match('/^[a-z0-9_-]*$/', $format)) {
            $format = '';
        }
        $isPublic = (string)($filters['isPublic'] ?? '');
        $isDraft  = (string)($filters['isDraft'] ?? '');
        $order    = (string)($filters['order'] ?? 'updatedAt');
        $dir      = (string)($filters['dir'] ?? 'desc');
        if (!in_array($order, ['createdAt', 'updatedAt', 'name'], true)) {
            $order = 'updatedAt';
        }
        if (!in_array($dir, ['asc', 'desc'], true)) {
            $dir = 'desc';
        }
        $faction = (string)($filters['faction'] ?? '');
        if (!preg_match('/^[A-Z]{2}$/', $faction)) {
            $faction = '';
        }
        $hero = (string)($filters['hero'] ?? '');
        if (!preg_match('/^[A-Z0-9_]+$/', $hero)) {
            $hero = '';
        }

        $apiParams = ['page' => $page, 'itemsPerPage' => 24, 'locale' => $lang];
        if ($format   !== '') $apiParams['format']   = $format;
        if ($isPublic !== '') $apiParams['isPublic'] = $isPublic === '1' ? 'true' : 'false';
        if ($isDraft  !== '') $apiParams['isDraft']  = $isDraft === '1' ? 'true' : 'false';
        if ($faction  !== '') $apiParams['faction']  = $faction;
        if ($hero     !== '') $apiParams['hero']     = $hero;

        $url = $this->decksApiUrl . '/api/decks?' . http_build_query($apiParams) . '&order[' . $order . ']=' . $dir;
        $req = new AcHttpRequest('GET', $url, ['Accept: application/json'], null, 10, 5, false, $userId);
        return ['response' => $this->client->send($req), 'order' => $order, 'dir' => $dir];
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
     * Fetch multiple decks by ID concurrently via AcServiceClient::sendMulti().
     *
     * @param string[] $ids
     * @return array{decks: array<string, array<mixed>>, errors: array<string, array{http: int, error: string, preview: string}>}
     */
    public function fetchByIds(array $ids, int $userId, int $timeout = 15): array
    {
        if (empty($ids) || $userId <= 0 || $this->decksApiUrl === '') {
            return ['decks' => [], 'errors' => []];
        }
        $reqs = [];
        foreach ($ids as $id) {
            $id = (string)$id;
            $reqs[$id] = new AcHttpRequest(
                'GET',
                $this->decksApiUrl . '/api/decks/' . rawurlencode($id),
                ['Accept: application/json'],
                null,
                $timeout,
                5
            );
        }
        $responses = $this->client->sendMulti($reqs, $userId);
        $decks     = [];
        $errors    = [];
        foreach ($responses as $id => $res) {
            if ($res->status === 200 && is_array($data = $res->json())) {
                $decks[(string)$id] = $data;
            } else {
                $errors[(string)$id] = [
                    'http'    => $res->status,
                    'error'   => $res->curlError !== '' ? $res->curlError : $res->errorDetail(),
                    'preview' => is_string($res->body) ? mb_substr($res->body, 0, 200) : '',
                ];
            }
        }
        return ['decks' => $decks, 'errors' => $errors];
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

    public function isOwnedBy(string $deckId, int $userId): bool
    {
        if ($userId <= 0 || $deckId === '') {
            return false;
        }
        $list = $this->listMyDeckIds($userId, 10);
        return $list['ok'] && in_array($deckId, $list['ids'], true);
    }

    public function create(array $payload, int $userId): AcHttpResponse
    {
        $req = AcHttpRequest::json('POST', $this->decksApiUrl . '/api/decks', $payload, $userId);
        return $this->client->send($req);
    }

    public function patch(string $deckId, array $fields, int $userId): AcHttpResponse
    {
        $url = $this->decksApiUrl . '/api/decks/' . rawurlencode($deckId);
        $req = AcHttpRequest::json('PATCH', $url, $fields, $userId, 'application/merge-patch+json');
        return $this->client->send($req);
    }

    /**
     * Fetch a deck's current cards and PATCH it with one extra copy of $cardRef.
     *
     * @return array{ok: bool, stage?: 'get'|'patch', status: int, authExpired: bool}
     */
    public function addCard(string $deckId, string $cardRef, int $userId): array
    {
        $getRes = $this->get($deckId, '', $userId, 10);
        if (!$getRes->isOk()) {
            return [
                'ok'          => false,
                'stage'       => 'get',
                'status'      => $getRes->status,
                'authExpired' => $getRes->authExpired,
            ];
        }
        $deck  = $getRes->json();
        $patch = self::buildAddCardPatch(is_array($deck) ? $deck : [], $cardRef);
        $res   = $this->patch($deckId, $patch, $userId);
        if ($res->isOk()) {
            return ['ok' => true, 'status' => $res->status, 'authExpired' => false];
        }
        return [
            'ok'          => false,
            'stage'       => 'patch',
            'status'      => $res->status,
            'authExpired' => $res->authExpired,
        ];
    }

    public function rename(string $deckId, string $name, int $userId): AcHttpResponse
    {
        return $this->patch($deckId, ['name' => $name], $userId);
    }

    public function makePublic(string $deckId, int $userId): AcHttpResponse
    {
        return $this->patch($deckId, ['isPublic' => true], $userId);
    }

    public function setArchived(string $deckId, bool $archived, int $userId): AcHttpResponse
    {
        return $this->patch($deckId, ['isDraft' => $archived], $userId);
    }

    public function delete(string $deckId, int $userId): AcHttpResponse
    {
        $url = $this->decksApiUrl . '/api/decks/' . rawurlencode($deckId);
        return $this->client->send(new AcHttpRequest('DELETE', $url, ['Accept: application/json'], null, 15, 5, false, $userId));
    }

    /**
     * Fetch a source deck authoritatively and create a private, active duplicate
     * preserving `altArtOverrides` via `DeckService::buildDuplicatePayload()`.
     *
     * @return array{ok: bool, id?: string, status: int, errorKey?: string, detail?: string}
     */
    public function duplicate(string $deckId, string $desiredName, string $defaultSuffix, string $lang, int $userId): array
    {
        $srcRes = $this->get($deckId, $lang, $userId);
        if (!$srcRes->isOk()) {
            return ['ok' => false, 'status' => $srcRes->status, 'errorKey' => 'err_api'];
        }
        $source = $srcRes->json();
        if (!is_array($source) || empty(self::contentForWrite($source)['deckCards'])) {
            return ['ok' => false, 'status' => 404, 'errorKey' => 'not_found'];
        }

        $newName = trim($desiredName);
        if ($newName === '') {
            $newName = (string)($source['name'] ?? '') . $defaultSuffix;
        }
        $payload = self::buildDuplicatePayload($source, $newName);
        $res     = $this->create($payload, $userId);
        if ($res->isOk()) {
            $created = $res->json();
            return ['ok' => true, 'id' => (string)($created['id'] ?? ''), 'status' => $res->status];
        }
        return [
            'ok'       => false,
            'status'   => $res->status,
            'errorKey' => 'duplicate_err',
            'detail'   => $res->errorDetail(),
        ];
    }

    /**
     * Fetch a public Altered.gg deck by URL/ID and create a copy in the Decks API.
     *
     * @param array<string, array<string, mixed>> $formats
     * @return array{ok: bool, id?: ?string, status: int, errorKey?: string, detail?: string}
     */
    public function importFromAlteredGg(string $ggInput, array $formats, string $fallbackName, int $userId): array
    {
        $ggId = self::parseAlteredGgId($ggInput);
        if ($ggId === null) {
            return ['ok' => false, 'status' => 400, 'errorKey' => 'import_gg_err_invalid'];
        }

        $ggRes = $this->client->send(new AcHttpRequest(
            'GET',
            'https://api.altered.gg/deck_user_lists/' . rawurlencode($ggId),
            ['Accept: application/json'],
            null,
            15
        ));
        if ($ggRes->status !== 200) {
            return ['ok' => false, 'status' => $ggRes->status, 'errorKey' => 'import_gg_err_fetch'];
        }
        $ggData = $ggRes->json();
        if (!is_array($ggData)) {
            return ['ok' => false, 'status' => $ggRes->status, 'errorKey' => 'import_gg_err_fetch'];
        }

        $payload = self::buildAlteredGgImportPayload($ggData, $formats, $fallbackName);
        if ($payload === null) {
            return ['ok' => false, 'status' => 400, 'errorKey' => 'import_gg_err_empty'];
        }

        $saveRes = $this->create($payload, $userId);
        if ($saveRes->isOk()) {
            $data = $saveRes->json();
            return ['ok' => true, 'id' => $data['id'] ?? null, 'status' => $saveRes->status];
        }
        return [
            'ok'       => false,
            'status'   => $saveRes->status,
            'errorKey' => 'import_err_save',
            'detail'   => $saveRes->errorDetail(),
        ];
    }

    /** @return array{upvoteCount: int, hasUpvoted: bool}|null */
    public function upvote(string $deckId, int $userId): ?array
    {
        $url = $this->decksApiUrl . '/api/decks/' . rawurlencode($deckId) . '/upvote';
        $res = $this->client->send(AcHttpRequest::json('POST', $url, '{}', $userId));
        if (!$res->isOk()) {
            return null;
        }
        $data = $res->json();
        if (!is_array($data)) {
            return null;
        }
        return [
            'upvoteCount' => (int)($data['upvoteCount'] ?? 0),
            'hasUpvoted'  => !empty($data['hasUpvoted']),
        ];
    }
}
