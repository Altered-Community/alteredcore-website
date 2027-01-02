<?php
// The current Frontier season of the site (uniques search `format=<id>`), shared by the SPA bootstrap and
// features/cards. Needs getSetting() / saveSetting() (includes/functions.php, stubbed in tests); reaches
// CardApi only when CARDAPI_URL is set.

/** A uniques search format id (`format=<id>`): letters, digits, ".", "_", "-", 32 characters at most. */
function isUniquesFormatId(string $id): bool {
    return preg_match('/^[A-Za-z0-9_.-]{1,32}$/', $id) === 1;
}

/**
 * Uniques search format id of the current Frontier season (`format=<id>` on services.uniques, e.g. frontier_s05),
 * the setting `uniques_frontier_format`. With CARDAPI_URL, the setting follows CardApi's current season
 * (GET /api/formats/frontier/current-season, chosen in Admin > Referential · Formats): checked at most every
 * 5 minutes, kept as is when CardApi does not answer. 'frontier' when unset or invalid.
 */
function uniquesFrontierFormat(): string {
    static $resolved = null;
    if ($resolved !== null) return $resolved;
    $id   = function_exists('getSetting') ? trim((string) getSetting('uniques_frontier_format', 'frontier')) : 'frontier';
    $base = defined('CARDAPI_URL') ? rtrim((string) CARDAPI_URL, '/') : '';
    if ($base !== '' && function_exists('getSetting') && function_exists('saveSetting') && time() - (int) getSetting('uniques_frontier_format_synced_at', '0') >= 300) {
        $lockKey = md5((defined('DB_PREFIX') ? (string)DB_PREFIX : '') . '|' . $base);
        $lockPath = sys_get_temp_dir() . '/ac_frontier_sync_' . $lockKey . '.lock';
        $fh = @fopen($lockPath, 'c');
        $locked = $fh !== false && @flock($fh, LOCK_EX | LOCK_NB);
        if ($fh === false || $locked) {
            try {
                // Re-check timestamp after acquiring lock so concurrent requests never double-sync.
                if (time() - (int) getSetting('uniques_frontier_format_synced_at', '0') >= 300) {
                    saveSetting('uniques_frontier_format_synced_at', (string) time());
                    $season = cardApiFrontierSeason($base);
                    if ($season !== null && $season !== $id) {
                        saveSetting('uniques_frontier_format', $season);
                        $id = $season;
                    }
                }
            } catch (Exception $e) {
                error_log('[frontier] season not synced from CardApi: ' . $e->getMessage());
            } finally {
                if ($fh !== false) {
                    if ($locked) {
                        @flock($fh, LOCK_UN);
                    }
                    @fclose($fh);
                }
            }
        } elseif ($fh !== false) {
            @fclose($fh);
        }
    }
    return $resolved = isUniquesFormatId($id) ? $id : 'frontier';
}

/** CardApi's current Frontier season as a uniques search format id (its allowlistId), null when it does not say. */
function cardApiFrontierSeason(string $cardApiBase): ?string {
    require_once __DIR__ . '/service-client.php';
    $res = AcServiceClient::default()->send(new AcHttpRequest(
        method: 'GET',
        url: rtrim($cardApiBase, '/') . '/api/formats/frontier/current-season',
        headers: ['Accept: application/json'],
        body: null,
        timeout: 3,
        connectTimeout: 2,
        followLocation: false,
        userId: null,
        bearerToken: null,
        retryOn401: false,
        releaseSessionLock: true
    ));
    $data = $res->status === 200 ? $res->json() : null;
    $id   = is_array($data) ? trim((string) ($data['allowlistId'] ?? '')) : '';
    return isUniquesFormatId($id) ? $id : null;
}
