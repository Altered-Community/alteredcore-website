<?php
/**
 * SPA bootstrap flags and slug aliases contributed by features/ownership.
 */

return [
    'flags' => static fn (): array => [
        'ownershipActive' => defined('OWNERSHIP_API_URL') && OWNERSHIP_API_URL !== '',
    ],
    'slug_aliases' => [
        ['ownership-history', 'history'],
        ['ownership-alt-arts', 'alt-arts'],
        ['boosters', 'ownership-boosters'],
    ],
];
