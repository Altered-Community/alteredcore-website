<?php
// Physical collection bulk import/export endpoint — /api/cards/collection-import
require_once dirname(__DIR__, 3) . '/includes/functions.php';
require_once dirname(__DIR__) . '/includes/altered-catalog.php';

$userId  = kcCurrentUserId();
$enabled = defined('COLLECTION_MODE') && COLLECTION_MODE && defined('COLLECTION_API_URL') && COLLECTION_API_URL && $userId > 0;

function _collTextFromEntries(array $entries): array
{
    $collMap   = [];
    $updatedAt = null;
    foreach ($entries as $entry) {
        $ref = (string)($entry['cardReference'] ?? '');
        $qty = (int)($entry['quantity'] ?? 0);
        if ($ref !== '' && $qty > 0) {
            $collMap[$ref] = $qty;
        }
        $ua = $entry['updatedAt'] ?? $entry['createdAt'] ?? null;
        if ($ua && (!$updatedAt || $ua > $updatedAt)) {
            $updatedAt = (string)$ua;
        }
    }

    $lines = [];
    $totalQty = 0;
    $byRarity = ['C' => 0, 'R' => 0, 'E' => 0, 'U' => 0];
    foreach ($collMap as $ref => $qty) {
        $lines[] = $qty . ' ' . $ref;
        $totalQty += $qty;
        $parsed = CardRef::parse((string)$ref);
        $r      = $parsed !== null ? $parsed->normalizedRarity : '';
        if ($r === 'C') {
            $byRarity['C'] += $qty;
        } elseif ($r === 'R1') {
            $byRarity['R'] += $qty;
        } elseif ($r === 'R2') {
            $byRarity['E'] += $qty;
        } elseif ($r === 'U') {
            $byRarity['U'] += $qty;
        }
    }
    sort($lines);

    return [
        'lineCount' => count($collMap),
        'totalQty'  => $totalQty,
        'byRarity'  => $byRarity,
        'updatedAt' => $updatedAt,
        'text'      => implode("\n", $lines),
    ];
}

function _collParseTextMap(string $text): array
{
    $map = [];
    foreach (explode("\n", str_replace(["\r\n", "\r"], "\n", $text)) as $line) {
        $line = trim($line);
        if ($line === '') {
            continue;
        }
        if (preg_match('/^(\d+)\s+(ALT_[A-Z0-9_]+)$/i', $line, $m)) {
            $ref = strtoupper($m[2]);
            $qty = (int)$m[1];
            if ($qty > 0 && strpos($ref, 'FOILER') === false) {
                $map[$ref] = min(99, $qty);
            }
        }
    }
    return $map;
}

function _collDeleteAllExisting(string $apiUrl, int $userId): bool
{
    $existing = collApiRequest($apiUrl, 'GET', '/api/collection', $userId);
    if ($existing === false) {
        return false;
    }
    if (empty($existing)) {
        return true;
    }
    $ids = [];
    foreach ($existing as $e) {
        $id = (int)($e['id'] ?? 0);
        if ($id > 0) {
            $ids[] = $id;
        }
    }
    foreach (array_chunk($ids, 100) as $chunk) {
        $ok = false;
        for ($i = 0; $i < 3; $i++) {
            if (collApiRequest($apiUrl, 'DELETE', '/api/collection/batch', $userId, ['ids' => $chunk]) !== false) {
                $ok = true;
                break;
            }
            if ($i < 2) {
                sleep(1);
            }
        }
        if (!$ok) {
            return false;
        }
    }
    return true;
}

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    if (!$enabled) {
        apiReply(200, ['enabled' => false, 'lineCount' => 0, 'totalQty' => 0, 'byRarity' => ['C' => 0, 'R' => 0, 'E' => 0, 'U' => 0], 'updatedAt' => null, 'text' => '']);
    }
    $entries = collApiRequest(COLLECTION_API_URL, 'GET', '/api/collection', $userId);
    if ($entries === false) {
        apiReply(502, ['ok' => false, 'error' => 'Collection API error']);
    }
    apiReply(200, ['enabled' => true] + _collTextFromEntries($entries));
}

if (!$enabled) {
    apiReply(403, ['ok' => false, 'error' => 'Collection disabled']);
}

function _collInvalidateSessionCache(int $userId): void
{
    if (session_status() !== PHP_SESSION_ACTIVE) {
        @session_start();
    }
    unset($_SESSION['_coll_' . $userId], $_SESSION['_coll_ts_' . $userId]);
    if (session_status() === PHP_SESSION_ACTIVE) {
        session_write_close();
    }
}

$in = $_POST;
if (stripos((string)($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json') !== false) {
    $raw = apiJsonBody();
    if ($raw !== []) {
        $in = $raw;
    }
}

$action = (string)($in['action'] ?? '');

if ($action === 'import_prepare') {
    if (!_collDeleteAllExisting(COLLECTION_API_URL, $userId)) {
        apiReply(502, ['ok' => false, 'error' => 'api_delete']);
    }
    _collInvalidateSessionCache($userId);
    apiReply(200, ['ok' => true]);
}

if ($action === 'import_batch') {
    $cards = $in['cards'] ?? [];
    if (is_string($cards)) {
        $cards = json_decode($cards, true);
    }
    if (!is_array($cards) || empty($cards)) {
        apiReply(400, ['ok' => false, 'error' => 'invalid']);
    }
    for ($attempt = 0; $attempt < 3; $attempt++) {
        $res = acServiceRequest(AcHttpRequest::json('POST', COLLECTION_API_URL . '/api/collection/batch', ['cards' => $cards], $userId));
        if ($res->isOk()) {
            apiReply(200, ['ok' => true]);
        }
        if ($res->authExpired || $res->status === 401) {
            apiAuthExpiredReply(['ok' => false, 'error' => 'Unauthorized']);
        }
        if ($attempt < 2) {
            sleep(1);
        }
    }
    apiReply(502, ['ok' => false, 'error' => 'api_post']);
}

if ($action === 'import_finish') {
    _collInvalidateSessionCache($userId);
    $entries = collApiRequest(COLLECTION_API_URL, 'GET', '/api/collection', $userId);
    apiReply(200, ['ok' => true] + (is_array($entries) ? _collTextFromEntries($entries) : []));
}

if ($action === 'clear') {
    if (!_collDeleteAllExisting(COLLECTION_API_URL, $userId)) {
        apiReply(502, ['ok' => false, 'error' => 'Collection API error']);
    }
    _collInvalidateSessionCache($userId);
    apiReply(200, [
        'ok'        => true,
        'lineCount' => 0,
        'totalQty'  => 0,
        'byRarity'  => ['C' => 0, 'R' => 0, 'E' => 0, 'U' => 0],
        'updatedAt' => null,
        'text'      => '',
    ]);
}

if ($action === 'save') {
    $newMap = _collParseTextMap((string)($in['collection'] ?? ''));
    if (!_collDeleteAllExisting(COLLECTION_API_URL, $userId)) {
        apiReply(502, ['ok' => false, 'error' => 'Collection API error']);
    }
    $toCreate = [];
    foreach ($newMap as $ref => $qty) {
        $toCreate[] = ['cardReference' => $ref, 'quantity' => $qty, 'isFoil' => false];
    }
    foreach (array_chunk($toCreate, 100) as $chunk) {
        $ok = false;
        for ($i = 0; $i < 3; $i++) {
            $res = acServiceRequest(AcHttpRequest::json('POST', COLLECTION_API_URL . '/api/collection/batch', ['cards' => $chunk], $userId));
            if ($res->isOk()) {
                $ok = true;
                break;
            }
            if ($res->authExpired || $res->status === 401) {
                _collInvalidateSessionCache($userId);
                apiAuthExpiredReply(['ok' => false, 'error' => 'Unauthorized']);
            }
            if ($i < 2) {
                sleep(1);
            }
        }
        if (!$ok) {
            _collInvalidateSessionCache($userId);
            apiReply(502, ['ok' => false, 'error' => 'Collection API error']);
        }
    }
    _collInvalidateSessionCache($userId);
    $entries = collApiRequest(COLLECTION_API_URL, 'GET', '/api/collection', $userId);
    apiReply(200, ['ok' => true] + (is_array($entries) ? _collTextFromEntries($entries) : []));
}

apiReply(400, ['ok' => false, 'error' => 'Unknown action']);
