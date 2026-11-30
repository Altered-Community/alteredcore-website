<?php
/**
 * SPA bootstrap flags and slug aliases contributed by features/ownership.
 */

return [
    'flags' => static fn (): array => [
        'ownershipActive' => defined('OWNERSHIP_API_URL') && OWNERSHIP_API_URL !== '',
    ],
    'disabled_flags' => [
        'ownershipActive' => false,
    ],
    'slug_aliases' => [
        ['ownership-history', 'history'],
        ['ownership-alt-arts', 'alt-arts'],
        ['boosters', 'ownership-boosters'],
    ],
];
