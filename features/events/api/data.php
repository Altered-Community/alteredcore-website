<?php
/**
 * Feature API endpoint — reached via GET /api/events/events
 *
 * Returns upcoming tournaments data as JSON.
 */

require_once __DIR__ . '/../inc/functions.php';

header('Content-Type: application/json; charset=UTF-8');

$apiKey = reGetApiKey();

if (empty($apiKey)) {
    header('Cache-Control: private, no-store');
    http_response_code(503);
    echo json_encode([
        'error'   => 'API key not configured',
        'code'    => 'NO_API_KEY',
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$result = reGetUpcomingTournaments();

if (!is_array($result)) {
    header('Cache-Control: private, no-store');
    http_response_code(502);
    echo json_encode([
        'error' => 'Upstream API error',
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

echo json_encode([
    'tournaments' => $result['tournaments'] ?? [],
    'total'       => $result['total'] ?? 0,
    'limit'       => $result['limit'] ?? 50,
    'offset'      => $result['offset'] ?? 0,
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
