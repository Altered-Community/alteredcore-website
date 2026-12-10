<?php
// Favorites helpers — per-user favorite cards stored in our local DB table.
//
// Table: {plugin_cac_favorites} (user_id, card_ref, faction, rarity, card_set, created_at).
// faction/rarity/card_set are the actual codes provided by the client when starring a card
// (already normalized card: factionCode, rarity.reference, set.reference). They enable
// 100% SQL filtering by Set/Faction/Rarity without re-parsing the reference (out-of-faction cards are unreliable).
//
// All functions validate their inputs; DB exceptions are logged and propagated so API callers can return HTTP 500
// (except opportunistic cacFavBackfillMeta, which logs and stays best-effort).

const CAC_FAV_MAX_REF_LEN     = 100; // matches sql/schema.sql `card_ref VARCHAR(100)`
const CAC_FAV_MAX_FACTION_LEN = 8;   // matches sql/schema.sql `faction VARCHAR(8)`
const CAC_FAV_MAX_CODE_LEN    = 16;  // matches sql/schema.sql `rarity`/`card_set VARCHAR(16)`

/** Validate a card reference (ALT_... or FAN_..., max 100 chars). Returns the normalized uppercase string or ''. */
function cacFavNormalizeRef(string $ref): string {
    $ref = strtoupper(trim($ref));
    return strlen($ref) <= CAC_FAV_MAX_REF_LEN && preg_match('/^(?:ALT|FAN)_[A-Z0-9_]{1,96}$/', $ref) ? $ref : '';
}

/** Normalize a short code (faction / rarity / set): uppercase, [A-Z0-9_], max $maxLen chars. */
function cacFavNormalizeCode(string $v, int $maxLen = CAC_FAV_MAX_CODE_LEN): string {
    $v = strtoupper(trim($v));
    $maxLen = max(1, $maxLen);
    if (strlen($v) > $maxLen || !preg_match('/^[A-Z0-9_]{0,' . $maxLen . '}$/', $v)) return '';
    return $v;
}

/**
 * Build the WHERE clause fragment for filters (faction / rarity / set) and append its bound params.
 * Each filter is a list of codes (OR within a filter, AND across criteria).
 */
function _cacFavFilterSql(array $factions, array $rarities, array $sets, array &$params): string {
    $sql = '';
    $add = function(string $col, array $vals, int $maxLen) use (&$sql, &$params) {
        $norm = [];
        foreach ($vals as $raw) {
            if (!is_string($raw)) continue;
            $code = cacFavNormalizeCode($raw, $maxLen);
            if ($code !== '') $norm[] = $code;
        }
        if (!$norm) return;
        $sql .= ' AND ' . $col . ' IN (' . implode(',', array_fill(0, count($norm), '?')) . ')';
        foreach ($norm as $v) $params[] = $v;
    };
    $add('faction',  $factions, CAC_FAV_MAX_FACTION_LEN);
    $add('rarity',   $rarities, CAC_FAV_MAX_CODE_LEN);
    $add('card_set', $sets,     CAC_FAV_MAX_CODE_LEN);
    return $sql;
}

/** Count a user's favorites (with optional faction/rarity/set filters). */
function cacFavCount(int $userId, array $factions = [], array $rarities = [], array $sets = []): int {
    if ($userId <= 0) return 0;
    try {
        $params = [$userId];
        $where  = _cacFavFilterSql($factions, $rarities, $sets, $params);
        $stmt = getDB()->prepare(q("SELECT COUNT(*) FROM {plugin_cac_favorites} WHERE user_id = ?" . $where));
        $stmt->execute($params);
        return (int)$stmt->fetchColumn();
    } catch (Throwable $e) {
        error_log('[cards/favorites] cacFavCount failed: ' . $e->getMessage());
        throw $e;
    }
}

/**
 * Return one page of favorite references paired with whether any metadata column is still empty,
 * allowing callers to skip steady-state backfill UPDATE queries.
 *
 * @return array<int, array{ref: string, needsBackfill: bool}>
 */
function cacFavGetPageWithBackfill(int $userId, int $page, int $perPage, array $factions = [], array $rarities = [], array $sets = []): array {
    if ($userId <= 0) return [];
    $perPage = max(1, $perPage);
    $page    = max(1, $page);
    $offset  = ($page - 1) * $perPage;
    try {
        $params = [$userId];
        $where  = _cacFavFilterSql($factions, $rarities, $sets, $params);
        $stmt = getDB()->prepare(q(
            "SELECT card_ref, (faction = '' OR rarity = '' OR card_set = '') AS needs_backfill
               FROM {plugin_cac_favorites}
              WHERE user_id = ?" . $where . "
              ORDER BY created_at DESC, card_ref ASC
              LIMIT $perPage OFFSET $offset"
        ));
        $stmt->execute($params);
        $rows = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $r) {
            $rows[] = [
                'ref'           => (string)($r['card_ref'] ?? ''),
                'needsBackfill' => !empty($r['needs_backfill']),
            ];
        }
        return $rows;
    } catch (Throwable $e) {
        error_log('[cards/favorites] cacFavGetPageWithBackfill failed: ' . $e->getMessage());
        throw $e;
    }
}

/** Return one page of favorite card references (newest first), with optional filters. */
function cacFavGetPage(int $userId, int $page, int $perPage, array $factions = [], array $rarities = [], array $sets = []): array {
    return array_column(cacFavGetPageWithBackfill($userId, $page, $perPage, $factions, $rarities, $sets), 'ref');
}

/** Return true if the card is favorited by this user. */
function cacFavIsFavorite(int $userId, string $ref): bool {
    $ref = cacFavNormalizeRef($ref);
    if ($userId <= 0 || $ref === '') return false;
    try {
        $stmt = getDB()->prepare(q(
            "SELECT 1 FROM {plugin_cac_favorites} WHERE user_id = ? AND card_ref = ? LIMIT 1"
        ));
        $stmt->execute([$userId, $ref]);
        return $stmt->fetchColumn() !== false;
    } catch (Throwable $e) {
        error_log('[cards/favorites] cacFavIsFavorite failed: ' . $e->getMessage());
        throw $e;
    }
}

/** Add a favorite (idempotent) with its metadata. Returns true on success; throws on DB failure. */
function cacFavAdd(int $userId, string $ref, string $faction = '', string $rarity = '', string $cardSet = ''): bool {
    $ref = cacFavNormalizeRef($ref);
    if ($userId <= 0 || $ref === '') return false;
    try {
        $stmt = getDB()->prepare(q(
            "INSERT INTO {plugin_cac_favorites} (user_id, card_ref, faction, rarity, card_set, created_at)
             VALUES (?, ?, ?, ?, ?, NOW())
             ON DUPLICATE KEY UPDATE
                faction  = VALUES(faction),
                rarity   = VALUES(rarity),
                card_set = VALUES(card_set)"
        ));
        $ok = $stmt->execute([
            $userId, $ref,
            cacFavNormalizeCode($faction, CAC_FAV_MAX_FACTION_LEN),
            cacFavNormalizeCode($rarity, CAC_FAV_MAX_CODE_LEN),
            cacFavNormalizeCode($cardSet, CAC_FAV_MAX_CODE_LEN),
        ]);
        if (!$ok) {
            throw new RuntimeException('Failed to persist favorite row');
        }
        return true;
    } catch (Throwable $e) {
        error_log('[cards/favorites] cacFavAdd failed: ' . $e->getMessage());
        throw $e;
    }
}

/** Remove a favorite. Returns true if a row was deleted; throws on DB failure. */
function cacFavRemove(int $userId, string $ref): bool {
    $ref = cacFavNormalizeRef($ref);
    if ($userId <= 0 || $ref === '') return false;
    try {
        $stmt = getDB()->prepare(q(
            "DELETE FROM {plugin_cac_favorites} WHERE user_id = ? AND card_ref = ?"
        ));
        $ok = $stmt->execute([$userId, $ref]);
        if (!$ok) {
            throw new RuntimeException('Failed to delete favorite row');
        }
        return $stmt->rowCount() > 0;
    } catch (Throwable $e) {
        error_log('[cards/favorites] cacFavRemove failed: ' . $e->getMessage());
        throw $e;
    }
}

/**
 * Toggle a card's favorite state (DELETE first; INSERT only when no row was deleted).
 * Returns true = now favorited, false = removed, null = invalid input or DB failure.
 */
function cacFavToggle(int $userId, string $ref, string $faction = '', string $rarity = '', string $cardSet = ''): ?bool {
    $ref = cacFavNormalizeRef($ref);
    if ($userId <= 0 || $ref === '') return null;
    try {
        if (cacFavRemove($userId, $ref)) {
            return false;
        }
        return cacFavAdd($userId, $ref, $faction, $rarity, $cardSet) ? true : null;
    } catch (Throwable $e) {
        return null;
    }
}

/**
 * Backfill missing metadata on an existing favorite (created from card/deck views
 * without codes). Only fills columns that are currently empty; never overwrites populated
 * columns with '' and never modifies created_at.
 */
function cacFavBackfillMeta(int $userId, string $ref, string $faction, string $rarity, string $cardSet): void {
    $ref = cacFavNormalizeRef($ref);
    if ($userId <= 0 || $ref === '') return;
    $faction = cacFavNormalizeCode($faction, CAC_FAV_MAX_FACTION_LEN);
    $rarity  = cacFavNormalizeCode($rarity, CAC_FAV_MAX_CODE_LEN);
    $cardSet = cacFavNormalizeCode($cardSet, CAC_FAV_MAX_CODE_LEN);
    if ($faction === '' && $rarity === '' && $cardSet === '') return;
    try {
        $stmt = getDB()->prepare(q(
            "UPDATE {plugin_cac_favorites}
                SET faction  = CASE WHEN faction  = '' AND ? <> '' THEN ? ELSE faction  END,
                    rarity   = CASE WHEN rarity   = '' AND ? <> '' THEN ? ELSE rarity   END,
                    card_set = CASE WHEN card_set = '' AND ? <> '' THEN ? ELSE card_set END
              WHERE user_id = ? AND card_ref = ?
                AND (faction = '' OR rarity = '' OR card_set = '')"
        ));
        $stmt->execute([$faction, $faction, $rarity, $rarity, $cardSet, $cardSet, $userId, $ref]);
    } catch (Throwable $e) {
        error_log('[cards/favorites] cacFavBackfillMeta failed: ' . $e->getMessage());
    }
}
