<?php
require_once dirname(__DIR__, 3) . '/includes/shortcodes.php';
initLang();

$lang = getLang();
$uiLang = getUiLang();
$slug = trim((string)($_GET['slug'] ?? ''));
$navId = (int)($_GET['nav'] ?? 0);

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
    apiReply(200, [
        'type'        => 'iframe',
        'navId'       => $navId,
        'title'       => (string)($navItem['label_' . $lang] ?? $navItem['label_en'] ?? ''),
        'iframeUrl'   => resolveUrlLang((string)($navItem['url'] ?? '')),
        'isFullwidth' => !empty($navItem['is_fullwidth']),
    ]);
}

$slug = preg_replace('/[^a-z0-9_-]/', '', $slug);
if ($slug === '') {
    apiReply(404, ['error' => 'Page not found.']);
}

try {
    $stmt = getDB()->prepare(q(
        "SELECT title_en, title_fr, content_en, content_fr, is_visible FROM {pages} WHERE slug = :slug AND type = 'content' LIMIT 1"
    ));
    $stmt->execute([':slug' => $slug]);
    $cp = $stmt->fetch();
} catch (Exception $e) {
    $cp = null;
}

$canViewDraft = function_exists('canViewAdminPanelEffective')
    ? canViewAdminPanelEffective()
    : (canViewAdminPanel() && !saIsPreviewingGroup());
if (!$cp || ((int)$cp['is_visible'] === 0 && !$canViewDraft)) {
    apiReply(404, ['error' => 'Page not found.']);
}

$title = ($cp['title_' . $uiLang] ?? '') ?: ($cp['title_en'] ?? '');
$content = ($cp['content_' . $uiLang] ?? '') ?: ($cp['content_en'] ?? '');

apiReply(200, [
    'type'        => 'content',
    'slug'        => $slug,
    'title'       => (string)$title,
    'contentHtml' => renderShortcodes((string)$content),
]);
