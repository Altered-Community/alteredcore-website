<?php
// GET /api/hidden-creatures/state?page=<slug> — returns active spots for the requested page and marks them seen in session.
require_once dirname(__DIR__) . '/inc/functions.php';
require_once dirname(__DIR__, 3) . '/includes/FeaturePolicy.php';

if (session_status() === PHP_SESSION_NONE && !headers_sent()) {
    session_start();
}

$rawPage = is_string($_GET['page'] ?? null) ? strtolower(trim($_GET['page'])) : 'index';
$page = $rawPage === '' || $rawPage === 'home' ? 'index' : $rawPage;
$pageValid = preg_match('/^[a-z0-9_-]+$/', $page) === 1
    && !FeaturePolicy::current()->isPageBlocked($page);

$uiLang = getUiLang();
$userId = kcCurrentUserId();
$finds = $userId > 0 ? hcUserFinds($userId) : [];
$cfg = hcConfig();
$creatures = $cfg['creatures'] ?? [];
$spotsOut = [];

if ($pageValid) {
    foreach (($cfg['spots'] ?? []) as $spotId => $spot) {
        $pages = (array)($spot['pages'] ?? []);
        if (!in_array($page, $pages, true) && !in_array('*', $pages, true)) {
            continue;
        }
        $cid = (string)($spot['creature'] ?? '');
        $c = $creatures[$cid] ?? null;
        if (!$c) {
            continue;
        }
        hcMarkSeen((string)$spotId);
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
}

apiReply(200, [
    'loggedIn'   => $userId > 0,
    'totalSpots' => count(hcSpotIds()),
    'found'      => array_keys($finds),
    'spots'      => $spotsOut,
]);
