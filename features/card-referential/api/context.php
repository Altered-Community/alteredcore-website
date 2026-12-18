<?php
/**
 * GET /papi/card-referential/context
 * Returns admin permissions, actor info, CardApi status, and public CDN URL for the Angular SPA.
 */
require_once dirname(__DIR__) . '/includes/proxy.php';

crProxyRequireAdminSession();
if (session_status() === PHP_SESSION_NONE) session_start();

$cdnUrl = function_exists('spaPublicServiceUrl') ? spaPublicServiceUrl('CDN') : '';
$communityCdnUrl = '';
foreach (['COMMUNITY_CDN_PUBLIC_URL', 'COMMUNITY_CDN_URL'] as $_cConst) {
    if (defined($_cConst) && (string) constant($_cConst) !== '') {
        $communityCdnUrl = rtrim((string) constant($_cConst), '/');
        break;
    }
}
if ($communityCdnUrl === '') {
    $communityCdnUrl = $cdnUrl;
}
$actorSub = crActorId();
$actorName = '';
if (!empty($_SESSION['kc_username'])) {
    $actorName = (string) $_SESSION['kc_username'];
} elseif (!empty($_SESSION['admin_username'])) {
    $actorName = (string) $_SESSION['admin_username'];
} elseif (function_exists('adminSessionIsValid') && adminSessionIsValid()) {
    $actorName = 'local-admin';
}

echo json_encode([
    'configured' => crConfigured(),
    'lang'       => function_exists('getUiLang') ? getUiLang() : 'en',
    'actor'           => $actorName,
    'actorId'         => $actorSub,
    'cdnUrl'          => $cdnUrl,
    'communityCdnUrl' => $communityCdnUrl,
    'csrf'            => function_exists('csrfToken') ? csrfToken() : '',
    'sections'   => [
        'cards' => [
            'access'     => adminHasSection('cardref-cards'),
            'canEdit'    => adminHasSection('cardref-cards') && crProxyHasWritePerm('cardref-cards', false),
            'canPublish' => adminHasSection('cardref-cards') && crProxyHasWritePerm('cardref-cards', true),
        ],
        'effects' => [
            'access'     => adminHasSection('cardref-effects'),
            'canEdit'    => adminHasSection('cardref-effects') && crProxyHasWritePerm('cardref-effects', false),
            'canPublish' => adminHasSection('cardref-effects') && crProxyHasWritePerm('cardref-effects', true),
        ],
        'catalog' => [
            'access'     => adminHasSection('cardref-catalog'),
            'canEdit'    => adminHasSection('cardref-catalog') && crProxyHasWritePerm('cardref-catalog', false),
            'canPublish' => adminHasSection('cardref-catalog') && crProxyHasWritePerm('cardref-catalog', true),
        ],
        'lore' => [
            'access'  => adminHasSection('cardref-lore'),
            'canEdit' => adminHasSection('cardref-lore') && crProxyHasWritePerm('cardref-lore', false),
        ],
        'rulings' => [
            'access'  => adminHasSection('cardref-rulings'),
            'canEdit' => adminHasSection('cardref-rulings') && crProxyHasWritePerm('cardref-rulings', false),
        ],
        'history' => [
            'access'  => adminHasSection('cardref-history'),
            'canEdit' => adminHasSection('cardref-history') && crProxyHasWritePerm('cardref-history', false),
        ],
        'releases' => [
            'access'  => adminHasSection('cardref-releases'),
            'canEdit' => adminHasSection('cardref-releases') && crProxyHasWritePerm('cardref-releases', false),
        ],
        'index' => [
            'access'  => adminHasSection('cardref-index'),
            'canEdit' => adminHasSection('cardref-index') && crProxyHasWritePerm('cardref-index', false),
        ],
        'formats' => [
            'access'  => adminHasSection('cardref-formats'),
            'canEdit' => adminHasSection('cardref-formats') && crProxyHasWritePerm('cardref-formats', false),
        ],
        'banlists' => [
            'access'  => adminHasSection('cardref-banlists'),
            'canEdit' => adminHasSection('cardref-banlists') && crProxyHasWritePerm('cardref-banlists', false),
        ],
    ],
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
