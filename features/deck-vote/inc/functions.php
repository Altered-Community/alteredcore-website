<?php
// Deck contest vote: shared helpers.
require_once dirname(__DIR__, 2) . '/cards/includes/altered-catalog.php';
require_once dirname(__DIR__, 3) . '/includes/service-client.php';

const DCV_TZ = 'Europe/Paris';

/** Tier list rows, best first: points stored in the votes table => letter. */
const DCV_TIERS = [5 => 'S', 4 => 'A', 3 => 'B', 2 => 'C', 1 => 'D'];

/** Voting window [opens_at, closes_at] as DateTimeImmutable in Paris time; null for a missing or invalid date. */
function dcvWindow(): array {
    $rows = [
        'opens_at'  => getSetting('dcv_opens_at', ''),
        'closes_at' => getSetting('dcv_closes_at', ''),
    ];
    $tz = new DateTimeZone(DCV_TZ);
    $parse = function (?string $v) use ($tz): ?DateTimeImmutable {
        if ($v === null || trim($v) === '') return null;
        try { return new DateTimeImmutable($v, $tz); } catch (Exception $e) { return null; }
    };
    return [$parse($rows['opens_at'] ?? null), $parse($rows['closes_at'] ?? null)];
}

/** 'before' | 'open' | 'closed'. Fails closed when both bounds are missing/invalid. */
function dcvState(): string {
    [$opens, $closes] = dcvWindow();
    if ($opens === null && $closes === null) return 'closed';
    $now = new DateTimeImmutable('now', new DateTimeZone(DCV_TZ));
    if ($opens && $now < $opens) return 'before';
    if ($closes && $now > $closes) return 'closed';
    return 'open';
}

/** Instance-scoped cache tag preventing cross-install collisions in sys_get_temp_dir(). */
function dcvTempScopeHash(): string {
    $prefix = defined('DB_PREFIX') ? (string)DB_PREFIX : '';
    return substr(hash('sha256', $prefix . '|' . __DIR__), 0, 12);
}

/**
 * Per-user/IP sliding-window file rate limiter (with flock) for POST /api/deck-vote/vote.
 */
function dcvVoteRateLimitAllow(
    int $userId,
    string $ip = '',
    int $limit = 60,
    int $windowSeconds = 60,
    ?string $dir = null,
    ?int $now = null
): bool {
    if ($limit <= 0 || $windowSeconds <= 0) return false;
    $baseDir = $dir ?? (rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'alteredcore-dcv-' . dcvTempScopeHash());
    if (!is_dir($baseDir) && !@mkdir($baseDir, 0700, true) && !is_dir($baseDir)) return true;
    $now = $now ?? time();
    $subject = $userId > 0 ? ('u:' . $userId) : ('ip:' . (trim($ip) !== '' ? trim($ip) : 'unknown'));
    $file = $baseDir . DIRECTORY_SEPARATOR . 'rl-' . substr(hash('sha256', $subject), 0, 24) . '.json';
    $fp = @fopen($file, 'c+');
    if ($fp === false) return true;
    try {
        if (!flock($fp, LOCK_EX)) return true;
        $raw = stream_get_contents($fp);
        $decoded = is_string($raw) && $raw !== '' ? json_decode($raw, true) : null;
        $cutoff = $now - $windowSeconds;
        $stamps = [];
        if (is_array($decoded)) {
            foreach ($decoded as $ts) {
                if (is_int($ts) && $ts > $cutoff && $ts <= $now + 5) {
                    $stamps[] = $ts;
                }
            }
        }
        if (count($stamps) >= $limit) return false;
        $stamps[] = $now;
        ftruncate($fp, 0);
        rewind($fp);
        fwrite($fp, (string)json_encode($stamps));
        fflush($fp);
        return true;
    } finally {
        flock($fp, LOCK_UN);
        fclose($fp);
    }
}

/** Decks in contest order (faction, then submission order). */
function dcvDecks(bool $onlyActive = true): array {
    $sql = "SELECT * FROM {plugin_dcv_decks}" . ($onlyActive ? " WHERE active = 1" : "") . " ORDER BY position";
    return getDB()->query(q($sql))->fetchAll();
}

/** A user's votes: deck_id => ['tier' => ?int, 'frustrating' => bool]. */
function dcvUserVotes(int $userId): array {
    $stmt = getDB()->prepare(q("SELECT deck_id, tier, frustrating FROM {plugin_dcv_votes} WHERE user_id = :u"));
    $stmt->execute([':u' => $userId]);
    $votes = [];
    foreach ($stmt as $v) {
        $votes[$v['deck_id']] = ['tier' => $v['tier'] === null ? null : (int)$v['tier'], 'frustrating' => (bool)$v['frustrating']];
    }
    return $votes;
}

/**
 * Records where one user put one deck: $tier is 1..5 (see DCV_TIERS) or null for « not placed », $frustrating the
 * flag « frustrating to face ». A deck neither placed nor flagged has its row removed. Returns false for a deck that
 * is not in the vote or a tier out of range.
 */
function dcvSaveVote(int $userId, string $deckId, ?int $tier, bool $frustrating): bool {
    if ($tier !== null && !isset(DCV_TIERS[$tier])) return false;
    $db   = getDB();
    $stmt = $db->prepare(q("SELECT 1 FROM {plugin_dcv_decks} WHERE id = :d AND active = 1"));
    $stmt->execute([':d' => $deckId]);
    if (!$stmt->fetchColumn()) return false;

    if ($tier === null && !$frustrating) {
        $db->prepare(q("DELETE FROM {plugin_dcv_votes} WHERE user_id = :u AND deck_id = :d"))->execute([':u' => $userId, ':d' => $deckId]);
        return true;
    }
    $db->prepare(q(
        "INSERT INTO {plugin_dcv_votes} (user_id, deck_id, tier, frustrating) VALUES (:u, :d, :t, :f)
         ON DUPLICATE KEY UPDATE tier = VALUES(tier), frustrating = VALUES(frustrating)"
    ))->execute([':u' => $userId, ':d' => $deckId, ':t' => $tier, ':f' => $frustrating ? 1 : 0]);
    return true;
}

/** How many decks this user placed in the tier list. */
function dcvPlacedCount(int $userId): int {
    $stmt = getDB()->prepare(q("SELECT COUNT(*) FROM {plugin_dcv_votes} v JOIN {plugin_dcv_decks} d ON d.id = v.deck_id WHERE v.user_id = :u AND v.tier IS NOT NULL AND d.active = 1"));
    $stmt->execute([':u' => $userId]);
    return (int)$stmt->fetchColumn();
}

// ─── Decklists: read from the decks API, cached in the decks table ────────────────────────────────────────────────

/** Return true iff $url is a safe public https:// base URL (fail-closed on DNS / private IP / internal hosts). */
function dcvIsValidPublicApiUrl(string $url, ?callable $resolveHost = null): bool {
    $trimmed = rtrim(trim($url), '/');
    if ($trimmed === '' || filter_var($trimmed, FILTER_VALIDATE_URL) === false) return false;
    $parts = parse_url($trimmed);
    if (!is_array($parts)) return false;
    if (strtolower((string)($parts['scheme'] ?? '')) !== 'https') return false;
    if (isset($parts['user']) || isset($parts['pass']) || isset($parts['query']) || isset($parts['fragment'])) return false;
    $host = rtrim(strtolower(trim((string)($parts['host'] ?? ''), '[]')), '.');
    if ($host === '' || $host === 'localhost' || str_ends_with($host, '.localhost')
        || str_ends_with($host, '.local') || str_ends_with($host, '.internal')) {
        return false;
    }
    $isPublicIp = static function (string $ip): bool {
        if (preg_match('/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i', $ip, $m) === 1) $ip = $m[1];
        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false) return false;
        $bin = @inet_pton($ip);
        if ($bin === false) return false;
        if (strlen($bin) === 4 && ord($bin[0]) === 100 && ord($bin[1]) >= 64 && ord($bin[1]) <= 127) return false;
        return true;
    };
    if (filter_var($host, FILTER_VALIDATE_IP) !== false) return $isPublicIp($host);
    $ips = [];
    if ($resolveHost !== null) {
        $ips = (array)$resolveHost($host);
    } else {
        $v4 = @gethostbynamel($host);
        if (is_array($v4)) $ips = $v4;
        if (function_exists('dns_get_record')) {
            $aaaa = @dns_get_record($host, DNS_AAAA);
            if (is_array($aaaa)) {
                foreach ($aaaa as $rec) {
                    if (!empty($rec['ipv6']) && is_string($rec['ipv6'])) $ips[] = $rec['ipv6'];
                }
            }
        }
    }
    $validCount = 0;
    foreach ($ips as $ip) {
        if (!is_string($ip) || $ip === '') continue;
        if (!$isPublicIp($ip)) return false;
        $validCount++;
    }
    return $validCount > 0;
}

function dcvDecksApiUrl(?callable $resolveHost = null): string {
    if (defined('DECKS_API_URL') && trim((string)DECKS_API_URL) !== '') {
        return rtrim(trim((string)DECKS_API_URL), '/');
    }
    $dbUrl = trim((string)getSetting('dcv_decks_api_url', ''));
    if ($dbUrl !== '' && dcvIsValidPublicApiUrl($dbUrl, $resolveHost)) {
        return rtrim($dbUrl, '/');
    }
    return 'https://decks.alteredcore.org';
}

/** C, R, U or E, read from the end of a card reference (ALT_CORE_B_AX_01_R2, …_U_1234). */
function dcvRarity(string $reference): string {
    return CardRef::rarityGem($reference);
}

/** The part of the decks API answer the page shows: hero name and reference, and the cards (pictures come from the CDN). */
function dcvCompactDeck(array $api): array {
    $hero  = $api['stats']['hero'] ?? [];
    $cards = [];
    foreach ($api['cards'] ?? [] as $c) {
        if (($c['cardTypeReference'] ?? '') === 'HERO') continue;
        $cards[] = [
            'name'   => (string)($c['name'] ?? ''),
            'qty'    => (int)($c['quantity'] ?? 1),
            'cost'   => (int)($c['mainCost'] ?? 0),
            'type'   => (string)($c['cardTypeReference'] ?? ''),
            'rarity' => dcvRarity((string)($c['cardReference'] ?? '')),
            'ref'    => (string)($c['cardReference'] ?? ''),
        ];
    }
    usort($cards, fn($a, $b) => [$a['type'], $a['cost'], $a['name']] <=> [$b['type'], $b['cost'], $b['name']]);
    return ['hero' => (string)($hero['name'] ?? ''), 'hero_ref' => (string)($hero['reference'] ?? ''), 'cards' => $cards];
}

/**
 * Fetches the decklists of $decks (rows of the decks table) in both languages, in parallel, and stores them.
 * Returns the number of decks refreshed; a deck the API does not answer for keeps its previous cache.
 */
function dcvRefreshDecks(array $decks): int {
    if (!$decks) return 0;
    $base = dcvDecksApiUrl();
    $reqs = [];
    foreach ($decks as $d) {
        foreach (['fr', 'en'] as $lang) {
            $url = $base . '/api/decks/' . rawurlencode($d['deck_uuid']) . '?locale=' . $lang;
            $reqs[$d['id'] . '|' . $lang] = new AcHttpRequest('GET', $url, ['Accept: application/json'], null, 20, 5);
        }
    }
    $responses = acServiceMulti($reqs);
    $byDeck    = [];
    foreach ($decks as $d) {
        $data = [];
        foreach (['fr', 'en'] as $lang) {
            $res = $responses[$d['id'] . '|' . $lang] ?? null;
            if ($res && $res->status === 200 && is_array($api = $res->json())) {
                $data[$lang] = dcvCompactDeck($api);
            }
        }
        $byDeck[$d['id']] = $data;
    }

    $save = getDB()->prepare(q("UPDATE {plugin_dcv_decks} SET data = :data, fetched_at = NOW() WHERE id = :id"));
    $done = 0;
    foreach ($byDeck as $deckId => $data) {
        if (count($data) === 2) {
            $save->execute([':data' => json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), ':id' => $deckId]);
            $done++;
        }
    }
    return $done;
}

/** Backoff marker written when an automatic decklist refresh cannot hydrate all missing decks. */
function dcvRefreshBackoffPath(): string {
    return rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'alteredcore-dcv-refresh-' . dcvTempScopeHash() . '.fail';
}

/** Decks whose decklist was never fetched (or cached before the current format), fetched now with failure backoff. */
function dcvFillMissingDecks(array $decks, int $backoffSeconds = 180): array {
    $missing = array_values(array_filter($decks, fn($d) => $d['deck_uuid'] !== '' && !str_contains((string)$d['data'], '"hero_ref"')));
    $marker  = dcvRefreshBackoffPath();
    if (!$missing) {
        if (is_file($marker)) @unlink($marker);
        return $decks;
    }
    $mtime = is_file($marker) ? @filemtime($marker) : false;
    if ($mtime !== false && (time() - $mtime) < $backoffSeconds) {
        return $decks;
    }
    $lock = @fopen($marker . '.lock', 'c');
    if ($lock === false || !flock($lock, LOCK_EX | LOCK_NB)) {
        if ($lock !== false) fclose($lock);
        return $decks;
    }
    try {
        $mtime = is_file($marker) ? @filemtime($marker) : false;
        if ($mtime !== false && (time() - $mtime) < $backoffSeconds) {
            return $decks;
        }
        $refreshed = dcvRefreshDecks($missing);
        if ($refreshed < count($missing)) {
            $tmp = $marker . '.' . bin2hex(random_bytes(4)) . '.tmp';
            if (@file_put_contents($tmp, (string)time(), LOCK_EX) === false || !@rename($tmp, $marker)) {
                @unlink($tmp);
            }
        } elseif (is_file($marker)) {
            @unlink($marker);
        }
    } finally {
        flock($lock, LOCK_UN);
        fclose($lock);
    }
    if ($refreshed === 0) return $decks;
    return dcvDecks();
}

/** The archetype column as a list: « Buildup/Combo » => ['Buildup', 'Combo']. */
function dcvArchetypes(string $archetype): array {
    return array_values(array_filter(array_map('trim', explode('/', $archetype)), 'strlen'));
}
