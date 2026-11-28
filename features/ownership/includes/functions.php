<?php
// Server-to-server proxy helpers for the AlteredOwnership API (OWNERSHIP_API_URL).
// Delegates transport, session lock discipline, and single 401 token refresh to AcServiceClient.

require_once dirname(__DIR__, 3) . '/includes/service-client.php';

/**
 * Total unopened-booster count for the sub-nav badge. Returns null when the API is
 * unreachable/unconfigured so callers can hide the badge instead of showing "0".
 */
function ownGetBoosterCount(int $userId): ?int {
    if (!defined('OWNERSHIP_API_URL') || !OWNERSHIP_API_URL) return null;
    $data = acServiceJson('GET', rtrim(OWNERSHIP_API_URL, '/') . '/api/boosters', $userId);
    if (!is_array($data)) return null;
    $total = 0;
    foreach ($data as $b) {
        $total += (int)($b['quantity'] ?? 0);
    }
    return $total;
}
