<?php
/**
 * SPA bootstrap extensions and feature flags contributed by features/cards.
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
];
