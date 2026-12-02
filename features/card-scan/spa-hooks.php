<?php
/**
 * SPA bootstrap flags and QR redirect hook contributed by features/card-scan.
 */

$cfg = is_file(__DIR__ . '/config.php') ? (array)require __DIR__ . '/config.php' : [];

return [
    'flags' => [
        'cardScanPages'   => array_values(array_map('strval', (array)($cfg['pages'] ?? []))),
        'cardScanApiUrl'  => (string)($cfg['api_url'] ?? 'https://qr.altered.re/api.php'),
        'cardScanCollect' => !empty($cfg['collect']['enabled']),
    ],
    'disabled_flags' => [
        'cardScanPages'   => [],
        'cardScanCollect' => false,
    ],
    'redirects' => static function (string $requestPath, array $query): ?string {
        if (preg_match('#/pages/qrscan/?$#', $requestPath) && !empty($query['r'])) {
            if (class_exists('FeaturePolicy')) {
                $policy = FeaturePolicy::current();
                if ($policy->isPageBlocked('qrscan') || $policy->isPageBlocked('card')) {
                    return null;
                }
            }
            $ref = rawurlencode((string)$query['r']);
            $ql  = rawurlencode(!empty($query['l']) ? (string)$query['l'] : 'en');
            return rtrim((string)BASE_URL, '/') . '/pages/card?ref=' . $ref . '&card_lang=' . $ql;
        }
        return null;
    },
];
