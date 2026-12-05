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
    'service_status' => static fn (): array => [
        [
            'label'    => 'Cards API',
            'ok'       => defined('CARDS_API_URL') && CARDS_API_URL !== '',
            'optional' => false,
        ],
    ],
    'route_meta' => static function (string $slug, string $subPath, array $query, string $lang): ?array {
        if ($slug !== 'card' || $subPath !== '') {
            return null;
        }
        $ref = trim((string)($query['ref'] ?? ($query['id'] ?? '')));
        if ($ref === '' || !preg_match('/^[A-Za-z0-9_-]+$/', $ref)) {
            return null;
        }
        $parts = explode('_', $ref);
        $set   = $parts[1] ?? '';
        if ($set === '' || !defined('CDN_URL') || (string)CDN_URL === '') {
            return null;
        }
        $isUnique = isset($parts[5][0]) && $parts[5][0] === 'U';
        $assetRef = $isUnique ? (string)preg_replace('/_\d+$/', '', $ref) : $ref;
        return [
            'title' => $lang === 'fr' ? 'Carte' : 'Card',
            'image' => rtrim((string)CDN_URL, '/') . '/cards/assets/' . $set . '/' . $assetRef . '.webp',
        ];
    },
];
