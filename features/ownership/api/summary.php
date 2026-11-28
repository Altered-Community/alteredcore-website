<?php
// GET /api/ownership/summary — overview state for /pages/ownership hub.
require_once __DIR__ . '/../includes/functions.php';

$enabled  = defined('OWNERSHIP_API_URL') && OWNERSHIP_API_URL !== '';
$userId   = kcCurrentUserId();
$loggedIn = $userId > 0;
$importUrl = (defined('OWNERSHIP_WEB_URL') && OWNERSHIP_WEB_URL)
    ? rtrim((string)OWNERSHIP_WEB_URL, '/') . '/'
    : '';

apiReply(200, [
    'enabled'      => $enabled,
    'loggedIn'     => $loggedIn,
    'boosterCount' => ($enabled && $loggedIn) ? ownGetBoosterCount($userId) : null,
    'importUrl'    => $importUrl,
]);
