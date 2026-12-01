<?php
/**
 * SPA bootstrap flags contributed by features/ownership.
 */

return [
    'bootstrap' => static fn (): array => [
        'ownershipWebUrl' => (defined('OWNERSHIP_WEB_URL') && OWNERSHIP_WEB_URL)
            ? rtrim((string)OWNERSHIP_WEB_URL, '/') . '/'
            : '',
    ],
    'flags' => static fn (): array => [
        'ownershipActive' => defined('OWNERSHIP_API_URL') && OWNERSHIP_API_URL !== '',
    ],
    'disabled_flags' => [
        'ownershipActive' => false,
    ],
];
