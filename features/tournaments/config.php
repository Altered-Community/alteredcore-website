<?php
// Configuration for features/tournaments.

// GameApi's base URL. Reads (GET /api/tournaments, GET /api/tournaments/{id}/players)
// use the logged-in viewer's own Keycloak session, not this constant/key —
// see inc/functions.php's module docblock.
// When left empty here, configure it via Admin → Tournament Settings.
// A non-empty constant in config.local.php takes precedence and locks the admin field.
if (!defined('TOURNAMENTS_API_URL')) {
    define('TOURNAMENTS_API_URL', '');
}

// GameApi's adjustment API key (its ApiKeys:Adjustment secret) — only used
// for POST .../adjustment, the one write this feature makes.
// When left empty here, configure it via Admin → Tournament Settings.
// A non-empty constant in config.local.php takes precedence and locks the admin field.
if (!defined('TOURNAMENTS_API_KEY')) {
    define('TOURNAMENTS_API_KEY', '');
}

// Base URL for feature assets (images, JS, CSS).
$trAssetsUrl = BASE_URL . '/features/tournaments/assets';
