<?php
// GET /api/hidden-creatures/state?page=<slug> — returns active spots for the requested page and marks them seen in session.
require_once dirname(__DIR__) . '/inc/functions.php';

$page = preg_replace('/[^a-z0-9_-]/', '', strtolower(trim((string)($_GET['page'] ?? 'index'))));
if ($page === '' || $page === 'home') {
    $page = 'index';
}

$uiLang = getUiLang();
$userId = kcCurrentUserId();
$finds = $userId > 0 ? hcUserFinds($userId) : [];
$cfg = hcConfig();
$creatures = $cfg['creatures'] ?? [];
$spotsOut = [];

foreach (($cfg['spots'] ?? []) as $spotId => $spot) {
    $pages = (array)($spot['pages'] ?? []);
    if (!in_array($page, $pages, true) && !in_array('*', $pages, true)) {
        continue;
    }
    hcMarkSeen((string)$spotId);
    $cid = (string)($spot['creature'] ?? '');
    $c = $creatures[$cid] ?? null;
    if (!$c) {
        continue;
    }
    $normal = (string)($c['normal'] ?? '');
    $click = (string)($c['click'] ?? '');
    $spotsOut[] = [
        'id'       => (string)$spotId,
        'when'     => (string)($spot['when'] ?? 'load'),
        'found'    => isset($finds[$spotId]),
        'creature' => [
            'id'        => $cid,
            'name'      => (string)($uiLang === 'fr' ? ($c['name_fr'] ?: $c['name_en']) : ($c['name_en'] ?: $c['name_fr'])),
            'normalUrl' => $normal !== '' ? BASE_URL . '/' . ltrim($normal, '/') : '',
            'clickUrl'  => $click !== '' ? BASE_URL . '/' . ltrim($click, '/') : '',
        ],
    ];
}

apiReply(200, [
    'loggedIn'   => $userId > 0,
    'totalSpots' => count(hcSpotIds()),
    'found'      => array_keys($finds),
    'spots'      => $spotsOut,
]);
