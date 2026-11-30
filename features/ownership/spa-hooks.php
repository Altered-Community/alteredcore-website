<?php
/**
 * SPA bootstrap flags contributed by features/ownership.
 */

return [
    'flags' => static fn (): array => [
        'ownershipActive' => defined('OWNERSHIP_API_URL') && OWNERSHIP_API_URL !== '',
    ],
    'disabled_flags' => [
        'ownershipActive' => false,
    ],
];
