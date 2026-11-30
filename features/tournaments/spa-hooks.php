<?php
/**
 * Operational service status hook contributed by features/tournaments.
 */

return [
    'service_status' => static function (): array {
        $url = function_exists('getSetting') ? trim(getSetting('tr_api_url', '')) : '';
        if ($url === '' && defined('TOURNAMENTS_API_URL')) {
            $url = trim((string)TOURNAMENTS_API_URL);
        }
        return [
            ['label' => 'GameApi', 'ok' => $url !== '', 'optional' => false],
        ];
    },
];
