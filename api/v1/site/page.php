<?php
require_once dirname(__DIR__, 3) . '/includes/shortcodes.php';
initLang();

$lang = getLang();
$uiLang = getUiLang();
$canViewDraft = function_exists('adminHasSection')
    ? (canViewAdminPanelEffective() && adminHasSection('pages'))
    : (function_exists('canViewAdminPanelEffective')
        ? canViewAdminPanelEffective()
        : (canViewAdminPanel() && !saIsPreviewingGroup()));
if (session_status() === PHP_SESSION_ACTIVE) {
    session_write_close();
}
$slug = is_string($_GET['slug'] ?? null) ? trim($_GET['slug']) : '';
$rawNav = $_GET['nav'] ?? 0;
$navId = is_scalar($rawNav) ? (int)$rawNav : 0;

if ($slug === 'privacy') {
    $content = getSetting('privacy_content_' . $lang)
        ?: getSetting('privacy_content_' . $uiLang)
        ?: getSetting('privacy_content_en');
    apiReply(200, [
        'type'        => 'privacy',
        'slug'        => 'privacy',
        'title'       => $uiLang === 'fr' ? 'Politique de confidentialité' : 'Privacy Policy',
        'contentHtml' => $content !== '' ? renderShortcodes($content) : '',
    ]);
}

if ($navId > 0 || $slug === 'iframe') {
    if ($navId <= 0) {
        apiReply(404, ['error' => 'Iframe page not found.']);
    }
    try {
        $stmt = getDB()->prepare(q("SELECT * FROM {nav_items} WHERE id = :id AND is_iframe = 1 AND is_visible = 1 LIMIT 1"));
        $stmt->execute([':id' => $navId]);
        $navItem = $stmt->fetch();
    } catch (Exception $e) {
        $navItem = null;
    }
    if (!$navItem) {
        apiReply(404, ['error' => 'Iframe page not found.']);
    }
    $iframeUrl = resolveUrlLang((string)($navItem['url'] ?? ''));
    if (class_exists('FeaturePolicy') && FeaturePolicy::current()->isUrlBlocked($iframeUrl)) {
        apiReply(404, ['error' => 'Iframe page not found.']);
    }
    $navTitle = ($navItem['label_' . $lang] ?? '') ?: ($navItem['label_en'] ?? '');
    apiReply(200, [
        'type'        => 'iframe',
        'navId'       => $navId,
        'title'       => (string)$navTitle,
        'iframeUrl'   => $iframeUrl,
        'isFullwidth' => !empty($navItem['is_fullwidth']),
    ]);
}

if ($slug === '' || !preg_match('/^[a-z0-9_-]+$/', $slug)) {
    apiReply(404, ['error' => 'Page not found.']);
}

try {
    $stmt = getDB()->prepare(q(
        "SELECT title_en, title_fr, content_en, content_fr, is_visible, allow_scripts FROM {pages} WHERE slug = :slug AND type = 'content' LIMIT 1"
    ));
    $stmt->execute([':slug' => $slug]);
    $cp = $stmt->fetch();
} catch (Exception $e) {
    $cp = null;
}

if (!$cp || ((int)$cp['is_visible'] === 0 && !$canViewDraft)) {
    apiReply(404, ['error' => 'Page not found.']);
}

$title = ($cp['title_' . $uiLang] ?? '') ?: ($cp['title_en'] ?? '');
$content = ($cp['content_' . $uiLang] ?? '') ?: ($cp['content_en'] ?? '');

apiReply(200, [
    'type'         => 'content',
    'slug'         => $slug,
    'title'        => (string)$title,
    'contentHtml'  => renderShortcodes((string)$content),
    'allowScripts' => $slug !== 'privacy' && !empty($cp['allow_scripts']),
]);
