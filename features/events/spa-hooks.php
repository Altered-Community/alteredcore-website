<?php
/**
 * Operational service status hook contributed by features/events.
 */

return [
    'service_status' => static function (): array {
        $attKey = function_exists('getSetting') ? trim(getSetting('re_api_key', '')) : '';
        return [
            ['label' => 'ATT API key', 'ok' => $attKey !== '', 'optional' => true],
        ];
    },
];
