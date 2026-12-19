<?php
require_once dirname(__DIR__, 3) . '/includes/shortcodes.php';
require_once __DIR__ . '/_helpers.php';
initLang();

$uiLang       = getUiLang();
$hasAccountEmail = kcIsLoggedIn()
    && filter_var((string)(kcUser()['email'] ?? ''), FILTER_VALIDATE_EMAIL) !== false;
if (session_status() === PHP_SESSION_ACTIVE) {
    session_write_close();
}

$policy       = FeaturePolicy::current();
$banner       = $policy->sanitizeBanner(getBanner());
$announcement = $policy->sanitizeAnnouncement(getAnnouncement($uiLang));
$newsCount    = defined('HOME_NEWS_COUNT') ? (int)HOME_NEWS_COUNT : 6;
$newsList     = array_map('spaSerializeNewsItem', getNewsList($newsCount));

$homeHtml = $uiLang === 'fr'
    ? (getSetting('homepage_content_fr') ?: getSetting('homepage_content_en') ?: '')
    : (getSetting('homepage_content_en') ?: '');

spaReplyAndRefreshRss(200, [
    'banner' => [
        'title'      => (string)($banner['title'] ?? ''),
        'subtitle'   => (string)($banner['subtitle'] ?? ''),
        'btnLabel'   => (string)($banner['btn_label'] ?? ''),
        'btnUrl'     => (string)($banner['btn_url'] ?? ''),
        'bgImageUrl' => !empty($banner['bg_image']) ? BASE_URL . '/' . ltrim((string)$banner['bg_image'], '/') : null,
    ],
    'announcement' => $announcement ? [
        'color'      => (string)($announcement['color'] ?? 'info'),
        'icon'       => (string)($announcement['icon'] ?? ''),
        'title'      => (string)($announcement['title'] ?? ''),
        'text'       => (string)($announcement['text'] ?? ''),
        'linkUrl'    => (string)($announcement['link_url'] ?? ''),
        'linkLabel'  => (string)($announcement['link_label'] ?? ''),
        'linkTarget' => (string)($announcement['link_target'] ?? '_self'),
    ] : null,
    'shop' => [
        'imageUrl' => BASE_URL . '/assets/img/shop/woollyback.jpg',
        'url'      => $uiLang === 'fr' ? 'https://shop.altered.re/fr' : 'https://shop.altered.re',
    ],
    'news'            => $newsList,
    'perRow'          => defined('NEWS_PER_ROW') ? (int)NEWS_PER_ROW : 3,
    'contentHtml'     => $homeHtml !== '' ? renderShortcodes($homeHtml) : '',
    'showNewsletter'  => defined('SHOW_NEWSLETTER') && (bool)SHOW_NEWSLETTER,
    'hasAccountEmail' => $hasAccountEmail,
]);
