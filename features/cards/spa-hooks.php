<?php
/**
 * SPA bootstrap extensions, feature flags, and card artwork OpenGraph metadata
 * contributed by features/cards.
 */

return [
    'bootstrap' => static function (): array {
        require_once __DIR__ . '/includes/altered-catalog.php';
        return [
            'uniquesFrontierFormat' => alteredUniquesFrontierFormat(),
        ];
    },
    'flags' => static fn (): array => [
        'collectionMode' => defined('COLLECTION_MODE') && (bool)COLLECTION_MODE,
    ],
    'disabled_flags' => [
        'collectionMode' => false,
    ],
    'service_status' => static function (): array {
        $hasSearch = defined('UNIQUES_API_URL') && trim((string)UNIQUES_API_URL) !== '';
        $hasLegacy = defined('CARDS_API_URL') && trim((string)CARDS_API_URL) !== '';
        return [
            [
                'label'    => 'Search API',
                'ok'       => $hasSearch,
                'optional' => false,
            ],
            [
                'label'    => 'Cards API',
                'ok'       => $hasLegacy,
                'optional' => $hasSearch,
            ],
        ];
    },
    'route_meta' => static function (string $slug, string $subPath, array $query, string $lang): ?array {
        if ($slug !== 'card' || $subPath !== '') {
            return null;
        }
        $rawRef = $query['ref'] ?? ($query['id'] ?? '');
        $ref    = is_string($rawRef) ? trim($rawRef) : '';
        if ($ref === '' || !preg_match('/^[A-Za-z0-9_-]+$/', $ref)) {
            return null;
        }
        $parts = explode('_', $ref);
        $set   = $parts[1] ?? '';
        $cdnBase = function_exists('spaPublicServiceUrl')
            ? spaPublicServiceUrl('CDN')
            : (defined('CDN_URL') ? rtrim((string)CDN_URL, '/') : '');
        if ($set === '' || $cdnBase === '') {
            return null;
        }
        $isUnique = isset($parts[5][0]) && strtoupper($parts[5][0]) === 'U';
        $assetRef = $isUnique ? (string)preg_replace('/_\d+$/', '', $ref) : $ref;
        return [
            'title' => $lang === 'fr' ? 'Carte' : 'Card',
            'image' => $cdnBase . '/cards/assets/' . $set . '/' . $assetRef . '.webp',
        ];
    },
];
