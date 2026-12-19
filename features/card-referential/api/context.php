<?php
/**
 * GET /papi/card-referential/context
 * Returns admin permissions, actor info, CardApi status, and public CDN URLs for the Angular SPA.
 */
require_once dirname(__DIR__) . '/includes/proxy.php';

crProxyRequireAdminSession();

$cdnUrl          = function_exists('spaPublicServiceUrl') ? spaPublicServiceUrl('CDN') : '';
$communityCdnUrl = (function_exists('spaPublicServiceUrl') ? spaPublicServiceUrl('COMMUNITY_CDN') : '') ?: $cdnUrl;
$actorSub        = crActorId();
$actorName       = '';
if (!empty($_SESSION['kc_username'])) {
    $actorName = (string) $_SESSION['kc_username'];
} elseif (!empty($_SESSION['admin_username'])) {
    $actorName = (string) $_SESSION['admin_username'];
} elseif (function_exists('adminSessionIsValid') && adminSessionIsValid()) {
    $actorName = 'local-admin';
}

$actor = crProxyCurrentActor();
$sectionSlugs = [
    'cards'    => 'cardref-cards',
    'effects'  => 'cardref-effects',
    'catalog'  => 'cardref-catalog',
    'lore'     => 'cardref-lore',
    'rulings'  => 'cardref-rulings',
    'history'  => 'cardref-history',
    'releases' => 'cardref-releases',
    'index'    => 'cardref-index',
    'formats'  => 'cardref-formats',
    'banlists' => 'cardref-banlists',
];
$sections = [];
foreach ($sectionSlugs as $key => $slug) {
    $access = adminHasSection($slug);
    $entry = [
        'access'  => $access,
        'canEdit' => $access && ($actor['isSuper'] || crProxyEvaluateWritePerm($actor['group'], $slug, false)),
    ];
    if ($key === 'cards') {
        $entry['canPublish'] = $access && ($actor['isSuper'] || crProxyEvaluateWritePerm($actor['group'], $slug, true));
    }
    $sections[$key] = $entry;
}

crProxySendJsonHeaders();
echo json_encode([
    'configured'       => crConfigured(),
    'lang'             => function_exists('getUiLang') ? getUiLang() : 'en',
    'actor'            => $actorName,
    'actorId'          => $actorSub,
    'cdnUrl'           => $cdnUrl,
    'communityCdnUrl'  => $communityCdnUrl,
    'cardsDataRepoUrl' => crCardsDataRepoUrl(),
    'sections'         => $sections,
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
