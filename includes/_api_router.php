<?php
// Feature API router — blocked from direct access by includes/.htaccess.
// Reached via: /api/{domain}/{endpoint}
// Rewritten by .htaccess with ?_domain=&_endpoint= query params.
require_once __DIR__ . '/functions.php';

header('Content-Type: application/json; charset=UTF-8');

$_domain   = preg_replace('/[^a-z0-9_-]/', '', $_GET['_domain']   ?? '');
$_endpoint = preg_replace('/[^a-z0-9_-]/', '', $_GET['_endpoint'] ?? '');

if ($_domain === '' || $_endpoint === '') {
    apiReply(400, ['error' => 'Bad request']);
}

$_apiEntry = featureFindApi($_domain, $_endpoint);
if ($_apiEntry === null) {
    apiReply(404, ['error' => 'API endpoint not found']);
}

$_denied = apiGuard($_apiEntry);
if ($_denied !== null) {
    [$_status, $_error, $_headers] = $_denied;
    apiReply($_status, ['error' => $_error], $_headers);
}

if (!empty($_apiEntry['no_store'])) {
    header('Cache-Control: private, no-store');
}

require_once __DIR__ . '/json-gzip.php';
jsonGzipStart();
include $_apiEntry['abs_file'];
