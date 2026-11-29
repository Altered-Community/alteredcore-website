<?php
/**
 * SPA bootstrap hooks contributed by features/card-scan.
 */

$cfg = is_file(__DIR__ . '/config.php') ? (array)require __DIR__ . '/config.php' : [];

return [
    'bootstrap' => [
        'cardScanPages'   => array_values(array_map('strval', (array)($cfg['pages'] ?? []))),
        'cardScanApiUrl'  => (string)($cfg['api_url'] ?? 'https://qr.altered.re/api.php'),
        'cardScanCollect' => !empty($cfg['collect']['enabled']),
    ],
];
