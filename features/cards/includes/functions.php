<?php
// Card/collection helpers for features/cards.
// Required by cards pages and the collection-search API endpoint.
require_once __DIR__ . '/numeric-filter.php';
require_once __DIR__ . '/altered-catalog.php';
require_once dirname(__DIR__, 3) . '/includes/service-client.php';
require_once __DIR__ . '/deck-service.php';

/**
 * Localized printed names of keyword codes written by uniques-search-api
 * (`[FLEETING]`, `[RESUPPLY_T]`, `[TOUGH_2]`...), keyed by UPPER_CODE => [lang => label].
 */
function loadKeywordCodes(): array {
    static $codes = null;
    if ($codes === null) {
        $file = dirname(__DIR__) . '/data/keyword_codes.json';
        if (!file_exists($file)) { $codes = []; return []; }
        $raw = file_get_contents($file);
        if ($raw === false) { $codes = []; return []; }
        if (strncmp($raw, "\xEF\xBB\xBF", 3) === 0) $raw = substr($raw, 3);
        $decoded = json_decode($raw, true);
        $codes = is_array($decoded) ? $decoded : [];
    }
    return $codes;
}

/**
 * Expand `[KEYWORD_CODE]` placeholders from uniques-search-api texts into their localized
 * printed label (`[FLEETING]` -> `[Fugace]` in fr, `[Fleeting]` in en), with prefix fallback
 * for suffixed variants (`[DEFENDER_TKN_P]` -> `[Défenseur]`, `[TOUGH_7]` -> `[Coriace 7]`).
 */
function cacPrintKeywordCodes(string $text, string $locale = 'en'): string {
    if ($text === '' || strpos($text, '[') === false) return $text;
    $codes = loadKeywordCodes();
    if (empty($codes)) return $text;
    $short = strtolower(substr($locale, 0, 2));
    return (string)preg_replace_callback('/\[([A-Z][A-Z0-9_]*)\]/', function (array $m) use ($codes, $short): string {
        $code = $m[1];
        if (isset($codes[$code])) {
            $label = $codes[$code][$short] ?? $codes[$code]['en'] ?? reset($codes[$code]);
            return $label ? '[' . $label . ']' : $m[0];
        }
        $num = '';
        $base = $code;
        if (preg_match('/^(.+?)_(\d+)$/', $code, $nm)) {
            $base = $nm[1];
            $num  = $nm[2];
        }
        $parts = explode('_', $base);
        for ($i = count($parts); $i > 0; $i--) {
            $prefix = implode('_', array_slice($parts, 0, $i));
            $entry = $codes[$prefix] ?? null;
            $stripOne = false;
            if ($entry === null && isset($codes[$prefix . '_1'])) {
                $entry = $codes[$prefix . '_1'];
                $stripOne = true;
            }
            if ($entry !== null) {
                $label = $entry[$short] ?? $entry['en'] ?? reset($entry);
                if ($label) {
                    if ($stripOne) {
                        $label = (string)preg_replace('/[\s\x{00A0}]+1$/u', '', $label);
                    }
                    return '[' . ($num !== '' ? $label . ' ' . $num : $label) . ']';
                }
            }
        }
        return $m[0];
    }, $text);
}

/** Convert a CardV2 locale map (`en_US`, `fr_FR`, ...) to short codes (`en`, `fr`, ...). */
function cacToShortLocaleMap($map, bool $expandKeywords = false): array {
    if (!is_array($map)) return [];
    $out = [];
    foreach ($map as $key => $val) {
        if (!is_string($val) || $val === '') continue;
        $short = strtolower(substr((string)$key, 0, 2));
        if ($short === '') continue;
        $out[$short] = $expandKeywords ? cacPrintKeywordCodes($val, $short) : $val;
    }
    return $out;
}

/**
 * Adapt a CardV2 object from uniques-search-api (`POST /api/v2/search` or `GET /api/v2/card/{ref}`)
 * to the legacy cards-API `card:read` shape expected by favorites-search, card-search.js, and
 * deck-preview/unique-card.php.
 */
function cacAdaptV2Card(array $c): array {
    $ref = (string)($c['reference'] ?? '');
    $rarityRef = (string)($c['rarity']['reference'] ?? 'UNIQUE');
    $cardTypeRef = (string)($c['cardType']['reference'] ?? 'CHARACTER');
    $cardTypeName = !empty($c['cardType']['name'])
        ? cacToShortLocaleMap($c['cardType']['name'])
        : ($cardTypeRef === 'CHARACTER'
            ? ['en' => 'Character', 'fr' => 'Personnage', 'de' => 'Charakter', 'es' => 'Personaje', 'it' => 'Personaggio']
            : []);

    $subTypes = [];
    foreach (is_array($c['cardSubTypes'] ?? null) ? $c['cardSubTypes'] : [] as $st) {
        if (!is_array($st)) continue;
        $subTypes[] = [
            'reference' => (string)($st['reference'] ?? ''),
            'name'      => cacToShortLocaleMap($st['name'] ?? []),
        ];
    }

    $artists = [];
    if (!empty($c['artist']) && is_string($c['artist'])) {
        $artists[] = ['name' => $c['artist']];
    }

    $legalFormats = is_array($c['legalFormats'] ?? null) ? array_values($c['legalFormats']) : [];

    $out = [
        'reference'                 => $ref,
        'name'                      => cacToShortLocaleMap($c['name'] ?? []),
        'faction'                   => is_array($c['faction'] ?? null) ? $c['faction'] : null,
        'rarity'                    => ['reference' => $rarityRef, 'name' => (string)($c['rarity']['name'] ?? ucfirst(strtolower($rarityRef)))],
        'cardType'                  => ['reference' => $cardTypeRef, 'name' => $cardTypeName],
        'cardSubTypes'              => $subTypes,
        'set'                       => is_array($c['set'] ?? null) ? $c['set'] : null,
        'mainCost'                  => $c['mainCost'] ?? null,
        'recallCost'                => $c['recallCost'] ?? null,
        'forestPower'               => $c['forestPower'] ?? null,
        'mountainPower'             => $c['mountainPower'] ?? null,
        'oceanPower'                => $c['oceanPower'] ?? null,
        'mainEffect'                => cacToShortLocaleMap($c['mainEffect'] ?? [], true),
        'echoEffect'                => cacToShortLocaleMap($c['echoEffect'] ?? [], true),
        'collectorNumberFormatedId' => (string)($c['collectorNumber'] ?? ''),
        'artists'                   => $artists,
        'isBanned'                  => !empty($c['isBanned']),
        'isErrated'                 => !empty($c['isErrated']),
        'isSuspended'               => !empty($c['isSuspended']),
        'hasCommunityImages'        => !empty($c['hasCommunityImages']),
        'imageVersion'              => max(0, (int)($c['imageVersion'] ?? 0)),
        'legalFormats'              => $legalFormats,
    ];
    if (!empty($legalFormats)) {
        $out['gameplayFormat'] = array_map('strtoupper', $legalFormats);
    }
    return $out;
}

/**
 * Authenticated request returning the full AcHttpResponse (preserving authExpired).
 */
function collApiRequestResult(string $apiUrl, string $method, string $path, int $userId, $body = null, string $contentType = 'application/json'): AcHttpResponse {
    return acServiceRequest(AcHttpRequest::json($method, $apiUrl . $path, $body, $userId, $contentType));
}

/**
 * Authenticated request returning [statusCode, rawBody] and retrying once on upstream 401.
 *
 * @return array{0:int,1:?string}
 */
function collApiRequestRaw(string $apiUrl, string $method, string $path, int $userId, $body = null, string $contentType = 'application/json'): array {
    $res = collApiRequestResult($apiUrl, $method, $path, $userId, $body, $contentType);
    return [$res->status, $res->body];
}

/**
 * Fetch several Unique and/or non-Unique cards by reference via POST UNIQUES_API_URL/api/v2/search
 * in chunks of 200, adapted to the legacy card:read array shape. Returns [] when UNIQUES_API_URL
 * is not configured or unreachable.
 *
 * @param string[] $refs
 */
function cacDedupeRefs(array $refs): array {
    $seen = [];
    $out  = [];
    foreach ($refs as $r) {
        if (!is_string($r)) continue;
        $trimmed = trim($r);
        if ($trimmed === '') continue;
        $key = strtoupper($trimmed);
        if (isset($seen[$key])) continue;
        $seen[$key] = true;
        $out[] = $key;
    }
    return $out;
}

function cacUniquesApiBatch(array $refs): array {
    if (!defined('UNIQUES_API_URL') || UNIQUES_API_URL === '') return [];
    $refs = cacDedupeRefs($refs);
    if (empty($refs)) return [];
    $url = rtrim(UNIQUES_API_URL, '/') . '/api/v2/search';
    $out = [];
    foreach (array_chunk($refs, 200) as $chunk) {
        $parts = [];
        foreach ($chunk as $r) {
            $parts[] = 'ref[]=' . rawurlencode($r);
        }
        $parts[] = 'limit=' . count($chunk);
        $res = acServiceRequest(new AcHttpRequest(
            'POST',
            $url,
            ['Accept: application/json', 'Content-Type: application/x-www-form-urlencoded'],
            implode('&', $parts),
            15
        ));
        if (!$res->isOk()) {
            if ($res->isUnreachable()) break;
            continue;
        }
        $decoded = $res->json();
        if (!is_array($decoded) || !isset($decoded['cards']) || !is_array($decoded['cards'])) continue;
        foreach ($decoded['cards'] as $card) {
            if (is_array($card) && !empty($card['reference'])) {
                $out[] = cacAdaptV2Card($card);
            }
        }
    }
    return $out;
}

/**
 * Fetch several cards by reference in ONE public call (no auth).
 * Uses UNIQUES_API_URL (POST /api/v2/search, hydrating both Uniques and non-Uniques) first,
 * falling back to POST (CARDAPI_URL or CARDS_API_URL)/api/cards/batch for any missing refs
 * or when UNIQUES_API_URL is unset/unreachable.
 *
 * @param string[] $refs    Card references
 * @param string   $locale  'en'|'fr'
 */
function cacCardsApiBatch(array $refs, string $locale = 'en'): array {
    $refs = cacDedupeRefs($refs);
    if (empty($refs)) return [];

    $found = cacUniquesApiBatch($refs);
    $seen  = [];
    foreach ($found as $card) {
        if (!empty($card['reference'])) $seen[strtoupper((string)$card['reference'])] = true;
    }
    $missing = array_values(array_filter($refs, function ($r) use ($seen) { return !isset($seen[$r]); }));
    if (empty($missing)) return $found;

    $base = (defined('CARDAPI_URL') && CARDAPI_URL !== '')
        ? rtrim((string)CARDAPI_URL, '/')
        : ((defined('CARDS_API_URL') && CARDS_API_URL !== '') ? rtrim((string)CARDS_API_URL, '/') : '');
    if ($base === '') return $found;

    $url = $base . '/api/cards/batch?locale=' . rawurlencode($locale);
    foreach (array_chunk($missing, 200) as $chunk) {
        $res = acServiceRequest(AcHttpRequest::json('POST', $url, ['references' => $chunk]));
        if (!$res->isOk()) {
            if ($res->isUnreachable()) break;
            continue;
        }
        $decoded = $res->json();
        if (!is_array($decoded)) continue;
        // The batch endpoint returns a flat array; tolerate an enveloped {member:[...]} too.
        $batch = (isset($decoded['member']) && is_array($decoded['member'])) ? $decoded['member'] : $decoded;
        $found = array_merge($found, $batch);
    }
    return $found;
}

/**
 * Backwards-compatible alias for CardRef::heroPortraitRef().
 */
function cacHeroPortraitRef(string $ref): string {
    return CardRef::heroPortraitRef($ref);
}

// Uniques search API format id used for the Frontier allowlist (`format=<id>`).
// Each Frontier season is published as its own entry in the formats manifest
// (frontier, frontier_s04, ...): the active id is the site setting, which follows
// CardApi's current season (Admin > Referential · Formats) when CARDAPI_URL is set,
// else is edited in Admin > Uniques format. Falls back to 'frontier' when unset or invalid.
function cacIsValidUniquesFormatId(string $id): bool {
    return alteredIsValidUniquesFormatId($id);
}

/** The current Frontier season (uniquesFrontierFormat(): follows CardApi when CARDAPI_URL is set). */
function cacUniquesFrontierFormat(): string {
    return alteredUniquesFrontierFormat();
}

function cacFormatsManifestUrl(): string {
    return defined('FORMATS_MANIFEST_URL') && FORMATS_MANIFEST_URL !== ''
        ? FORMATS_MANIFEST_URL
        : 'https://altered-reunion-formats-prod.s3.fr-par.scw.cloud/manifest.json';
}

// Fetch the public formats manifest (array of {id, name, path, version}).
// Returns the valid entries, or null when the manifest can't be fetched/parsed.
function cacFetchFormatsManifest(): ?array {
    $res = acServiceRequest(new AcHttpRequest('GET', cacFormatsManifestUrl(), ['Accept: application/json'], null, 5, 3));
    if ($res->status !== 200) return null;

    $data = $res->json();
    if (!is_array($data)) return null;
    $entries = [];
    foreach ($data as $entry) {
        $id = is_array($entry) ? (string) ($entry['id'] ?? '') : '';
        if (!cacIsValidUniquesFormatId($id)) continue;
        $entries[] = [
            'id'      => $id,
            'name'    => (string) ($entry['name'] ?? $id),
            'version' => $entry['version'] ?? null,
        ];
    }
    return $entries;
}

// Tell the Deck API that the Frontier format changed (Admin > Uniques format), so
// deck validity follows the same season: DeckApi reads that season's allowlist
// from its own formats manifest, makes it the current Frontier season and
// revalidates every Frontier deck in the background.
// Needs DECKS_API_URL and DECKS_API_MAINTENANCE_KEY (DeckApi's ApiKeys:Maintenance).
// Returns null when not configured, else ['ok' => bool, 'season' => ?string, 'error' => ?string].
function cacNotifyDeckApiFrontierFormat(string $formatId): ?array {
    $key = defined('DECKS_API_MAINTENANCE_KEY') ? (string) DECKS_API_MAINTENANCE_KEY : '';
    $base = defined('DECKS_API_URL') ? rtrim((string) DECKS_API_URL, '/') : '';
    if ($key === '' || $base === '') return null;

    $res = acServiceRequest(AcHttpRequest::json(
        'POST',
        $base . '/api/admin/formats/season',
        ['formatId' => $formatId],
        null,
        'application/json',
        ['X-Api-Key: ' . $key],
        20
    ));

    $data = $res->json();
    if ($res->isOk()) {
        return ['ok' => true, 'season' => is_array($data) ? ($data['season'] ?? null) : null, 'error' => null];
    }
    $error = $res->errorDetail();
    if ($error === '') $error = $res->status > 0 ? 'HTTP ' . $res->status : ($res->curlError !== '' ? $res->curlError : 'no response');
    error_log('[cards] Deck API Frontier format update failed for "' . $formatId . '": ' . $error);
    return ['ok' => false, 'season' => null, 'error' => $error];
}
