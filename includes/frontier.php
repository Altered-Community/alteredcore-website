<?php
// The current Frontier season of the site (uniques search `format=<id>`), shared by the shell (spa.php) and
// core-altered-cards. Needs getSetting() / saveSetting() (includes/functions.php, stubbed in plugin tests); reaches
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
        try {
            saveSetting('uniques_frontier_format_synced_at', (string) time());
            $season = cardApiFrontierSeason($base);
            if ($season !== null && $season !== $id) {
                saveSetting('uniques_frontier_format', $season);
                $id = $season;
            }
        } catch (Exception $e) {
            error_log('[frontier] season not synced from CardApi: ' . $e->getMessage());
        }
    }
    return $resolved = isUniquesFormatId($id) ? $id : 'frontier';
}

/** CardApi's current Frontier season as a uniques search format id (its allowlistId), null when it does not say. */
function cardApiFrontierSeason(string $cardApiBase): ?string {
    $ch = curl_init($cardApiBase . '/api/formats/frontier/current-season');
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 2,
        CURLOPT_TIMEOUT        => 3,
        CURLOPT_HTTPHEADER     => ['Accept: application/json'],
    ]);
    $body   = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    $data = $status === 200 && is_string($body) ? json_decode($body, true) : null;
    $id   = is_array($data) ? trim((string) ($data['allowlistId'] ?? '')) : '';
    return isUniquesFormatId($id) ? $id : null;
}
