<?php
// Site configuration with the real AlteredOwnership service (docker-compose.ownership.yml): the stack's, with the
// digital-ownership service of the overlay instead of the mock.
// Block direct HTTP access while still allowing include/require when mounted as config.local.php.
if (PHP_SAPI !== 'cli' && isset($_SERVER['SCRIPT_FILENAME']) && realpath($_SERVER['SCRIPT_FILENAME']) === __FILE__) {
    http_response_code(403);
    exit("Forbidden.\n");
}
define('OWNERSHIP_API_URL', 'http://ownership-real:8080');
require __DIR__ . '/docker/stack/config.stack.php';
