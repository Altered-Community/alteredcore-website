<?php
/**
 * Operational service status hook contributed by features/tournaments.
 */

return [
    'service_status' => static function (): array {
        $url = defined('TOURNAMENTS_API_URL') ? trim((string)TOURNAMENTS_API_URL) : '';
        if ($url === '' && function_exists('getSetting')) {
            $url = trim(getSetting('tr_api_url', ''));
        }
        return [
            ['label' => 'GameApi', 'ok' => $url !== '', 'optional' => false],
        ];
    },
];
