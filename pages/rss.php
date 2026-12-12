<?php
require_once dirname(__DIR__) . '/includes/functions.php';

// Language from URL only — no session, no side-effects
$lang = isset($_GET['lang']) && $_GET['lang'] === 'fr' ? 'fr' : 'en';

$db   = getDB();
$stmt = $db->prepare(q("
    SELECT n.slug,
           n.title_{$lang}   AS title,
           n.excerpt_{$lang} AS excerpt,
           n.content_{$lang} AS content,
           n.image,
           n.published_at,
           n.created_at,
           c.name_{$lang}    AS category_name
    FROM {news} n
    LEFT JOIN {news_categories} c ON n.category_id = c.id
    WHERE n.is_published = 1
      AND (n.published_at IS NULL OR n.published_at <= NOW())
      AND (c.is_hidden = 0 OR c.id IS NULL)
    ORDER BY COALESCE(n.published_at, n.created_at) DESC
    LIMIT 10
"));
$stmt->execute();
$items = $stmt->fetchAll();

$xmlEsc = static function (?string $value): string {
    $clean = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F]/', '', (string)($value ?? '')) ?? '';
    return htmlspecialchars($clean, ENT_QUOTES | ENT_XML1 | ENT_SUBSTITUTE, 'UTF-8');
};

$hasConfiguredSiteUrl = false;
$siteUrl = '';
if (defined('SITE_URL')) {
    $cfgSiteUrl = rtrim(trim((string)SITE_URL), '/');
    if ($cfgSiteUrl !== '' && preg_match('#^https?://#i', $cfgSiteUrl) === 1 && filter_var($cfgSiteUrl, FILTER_VALIDATE_URL) !== false) {
        $siteUrl = (BASE_URL !== '' && !str_ends_with($cfgSiteUrl, BASE_URL))
            ? $cfgSiteUrl . BASE_URL
            : $cfgSiteUrl;
        $hasConfiguredSiteUrl = true;
    }
}
if (!$hasConfiguredSiteUrl) {
    $scheme  = request_scheme();
    $rawHost = is_string($_SERVER['HTTP_HOST'] ?? null) ? trim($_SERVER['HTTP_HOST']) : '';
    $host    = preg_match('/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*|\[[0-9a-f:]+\])(?::\d{1,5})?$/i', $rawHost) === 1
        ? $rawHost
        : 'localhost';
    $siteUrl = $scheme . '://' . $host . BASE_URL;
}

$siteName  = getSiteName();
$feedTitle = $siteName . ' – News';
$feedDesc  = $lang === 'fr'
    ? 'Les dernières actualités de ' . $siteName
    : 'Latest news from ' . $siteName;
$feedLink  = $siteUrl . '/pages/rss?lang=' . $lang;

header('Content-Type: application/rss+xml; charset=UTF-8');
header('Cache-Control: public, max-age=1800');
header('X-Content-Type-Options: nosniff');
if (!$hasConfiguredSiteUrl) {
    header('Vary: Host');
}

echo '<?xml version="1.0" encoding="UTF-8"?>' . "\n";
?><rss version="2.0"
  xmlns:atom="http://www.w3.org/2005/Atom"
  xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title><?= $xmlEsc($feedTitle) ?></title>
    <link><?= $xmlEsc($siteUrl) ?></link>
    <description><?= $xmlEsc($feedDesc) ?></description>
    <language><?= $lang === 'fr' ? 'fr-FR' : 'en-US' ?></language>
    <lastBuildDate><?= date('r') ?></lastBuildDate>
    <ttl>30</ttl>
    <atom:link href="<?= $xmlEsc($feedLink) ?>" rel="self" type="application/rss+xml"/>
<?php foreach ($items as $news): ?>
<?php
    $description = trim((string)($news['excerpt'] ?? ''));
    if ($description === '') {
        $plain       = trim(html_entity_decode(strip_tags((string)($news['content'] ?? '')), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
        $description = mb_strlen($plain) > 300
            ? mb_substr($plain, 0, 300) . '…'
            : $plain;
    }

    $link    = $siteUrl . '/pages/news-detail?slug=' . rawurlencode((string) ($news['slug'] ?? ''));
    $pubRaw  = !empty($news['published_at']) ? (string)$news['published_at'] : (string)($news['created_at'] ?? '');
    $pubTs   = $pubRaw !== '' ? strtotime($pubRaw) : false;
    $pubDate = date('r', $pubTs !== false ? $pubTs : time());

    $rawImg   = trim((string)($news['image'] ?? ''));
    $imageUrl = $rawImg !== ''
        ? (preg_match('#^https?://#i', $rawImg) === 1 ? $rawImg : $siteUrl . '/' . ltrim($rawImg, '/'))
        : null;
?>
    <item>
      <title><?= $xmlEsc((string)($news['title'] ?? '')) ?></title>
      <link><?= $xmlEsc($link) ?></link>
      <description><?= $xmlEsc($description) ?></description>
      <pubDate><?= $pubDate ?></pubDate>
      <guid isPermaLink="true"><?= $xmlEsc($link) ?></guid>
<?php if (!empty($news['category_name'])): ?>
      <category><?= $xmlEsc((string)$news['category_name']) ?></category>
<?php endif; ?>
<?php if ($imageUrl): ?>
      <media:content url="<?= $xmlEsc($imageUrl) ?>" medium="image"/>
<?php endif; ?>
    </item>
<?php endforeach; ?>
  </channel>
</rss>
