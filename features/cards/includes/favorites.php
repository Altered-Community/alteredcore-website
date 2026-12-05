<?php
// Favorites helpers — per-user favorite cards stored in our local DB table.
//
// Table: {plugin_cac_favorites} (user_id, card_ref, faction, rarity, card_set, created_at).
// faction/rarity/card_set are the actual codes provided by the client when starring a card
// (already normalized card: factionCode, rarity.reference, set.reference). They enable
// 100% SQL filtering by Set/Faction/Rarity without re-parsing the reference (out-of-faction cards are unreliable).
//
// All functions validate their inputs and never throw exceptions.

/** Validate a card reference (ALT_...). Returns the normalized uppercase string or ''. */
function cacFavNormalizeRef(string $ref): string {
    $ref = strtoupper(trim($ref));
    return preg_match('/^ALT_[A-Z0-9_]+$/', $ref) ? $ref : '';
}

/** Normalize a short code (faction / rarity / set): uppercase, [A-Z0-9_], max 16 chars. */
function cacFavNormalizeCode(string $v): string {
    $v = strtoupper(trim($v));
    if (!preg_match('/^[A-Z0-9_]{0,16}$/', $v)) return '';
    return $v;
}

/**
 * Build the WHERE clause fragment for filters (faction / rarity / set) and append its bound params.
 * Each filter is a list of codes (OR within a filter, AND across criteria).
 */
function _cacFavFilterSql(array $factions, array $rarities, array $sets, array &$params): string {
    $sql = '';
    $add = function(string $col, array $vals) use (&$sql, &$params) {
        $vals = array_values(array_filter(array_map('cacFavNormalizeCode', $vals), function($v) { return $v !== ''; }));
        if (!$vals) return;
        $sql .= ' AND ' . $col . ' IN (' . implode(',', array_fill(0, count($vals), '?')) . ')';
        foreach ($vals as $v) $params[] = $v;
    };
    $add('faction',  $factions);
    $add('rarity',   $rarities);
    $add('card_set', $sets);
    return $sql;
}

/** Return all favorite card references for a user (newest first). */
function cacFavGetRefs(int $userId): array {
    if ($userId <= 0) return [];
    try {
        $stmt = getDB()->prepare(q(
            "SELECT card_ref FROM {plugin_cac_favorites} WHERE user_id = ? ORDER BY created_at DESC, card_ref ASC"
        ));
        $stmt->execute([$userId]);
        return $stmt->fetchAll(PDO::FETCH_COLUMN);
    } catch (Throwable $e) {
        return [];
    }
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
        return 0;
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
        return [];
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
        return false;
    }
}

/** Add a favorite (idempotent) with its metadata. Returns true on success. */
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
        return $stmt->execute([
            $userId, $ref,
            cacFavNormalizeCode($faction),
            cacFavNormalizeCode($rarity),
            cacFavNormalizeCode($cardSet),
        ]);
    } catch (Throwable $e) {
        return false;
    }
}

/** Remove a favorite. Returns true if a row was deleted. */
function cacFavRemove(int $userId, string $ref): bool {
    $ref = cacFavNormalizeRef($ref);
    if ($userId <= 0 || $ref === '') return false;
    try {
        $stmt = getDB()->prepare(q(
            "DELETE FROM {plugin_cac_favorites} WHERE user_id = ? AND card_ref = ?"
        ));
        $stmt->execute([$userId, $ref]);
        return $stmt->rowCount() > 0;
    } catch (Throwable $e) {
        return false;
    }
}

/**
 * Toggle a card's favorite state atomically (DELETE first; INSERT only when no row was deleted).
 * Returns the new state: true = now favorited, false = removed (or failed/invalid).
 */
function cacFavToggle(int $userId, string $ref, string $faction = '', string $rarity = '', string $cardSet = ''): bool {
    $ref = cacFavNormalizeRef($ref);
    if ($userId <= 0 || $ref === '') return false;
    if (cacFavRemove($userId, $ref)) {
        return false;
    }
    return cacFavAdd($userId, $ref, $faction, $rarity, $cardSet);
}

/**
 * Backfill missing metadata on an existing favorite (created from card/deck views
 * without codes). Only updates rows where at least one field is empty. Never modifies created_at.
 */
function cacFavBackfillMeta(int $userId, string $ref, string $faction, string $rarity, string $cardSet): void {
    $ref = cacFavNormalizeRef($ref);
    if ($userId <= 0 || $ref === '') return;
    $faction = cacFavNormalizeCode($faction);
    $rarity  = cacFavNormalizeCode($rarity);
    $cardSet = cacFavNormalizeCode($cardSet);
    if ($faction === '' && $rarity === '' && $cardSet === '') return;
    try {
        $stmt = getDB()->prepare(q(
            "UPDATE {plugin_cac_favorites}
                SET faction = ?, rarity = ?, card_set = ?
              WHERE user_id = ? AND card_ref = ?
                AND (faction = '' OR rarity = '' OR card_set = '')"
        ));
        $stmt->execute([$faction, $rarity, $cardSet, $userId, $ref]);
    } catch (Throwable $e) {
        // best-effort, silent
    }
}
