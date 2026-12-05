<?php
// Local stack only: copies the public content of production (https://altered.re) into the local
// database, so the local site shows what production shows. Reads the public pages, in English and
// French, the way a visitor sees them; the server itself (database, config.local.php) stays out of
// reach, so anything only an admin or a logged-in user can see is not copied.
//
//   docker compose exec web php docker/stack/mirror-prod.php            # once (skipped if done)
//   docker compose exec web php docker/stack/mirror-prod.php --force    # again, replacing the copy
//   … --source=https://website-preprod.altered.re                        # another environment
//
// Also run by docker/entrypoint.sh when AC_STACK_MIRROR=1.
//
// Copied: site settings (description, logo, footer columns, home
// page text, privacy policy), home banner, news categories and articles, content pages (the admin
// "Pages" of type content, e.g. /pages/faq-like pages and interactive report/rules pages), side
// menu, footer links. Images under /uploads/ are downloaded into uploads/ (ignored by git), and
// page-specific /plugins/... assets (like Quick Rules CSS/images) into uploads/_mirror/plugins/.
// Not copied: the main menu (docker/stack/seed.php), announcements, projects, users, feature data
// and feature settings (events JSON, GameApi URL…), what needs a production login.

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit("CLI only.\n");
}

require_once dirname(__DIR__, 2) . '/includes/functions.php';

const MIRROR_VERSION = '2';

$opts   = getopt('', ['force', 'source::']);
$source = rtrim($opts['source'] ?? getenv('AC_STACK_MIRROR_SOURCE') ?: 'https://altered.re', '/');
$force  = isset($opts['force']);
$root   = dirname(__DIR__, 2);

if (!$force && getSetting('stack_mirror_version') === MIRROR_VERSION . '@' . $source) {
    echo "[mirror] already applied from $source (--force to copy again)\n";
    exit(0);
}

// ---- HTTP + DOM helpers --------------------------------------------------------------------

function fetchPage(string $url): ?string {
    static $cache = [];
    if (array_key_exists($url, $cache)) return $cache[$url];
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => false, CURLOPT_TIMEOUT => 30,
        CURLOPT_USERAGENT => 'AlteredCore local stack mirror',
    ]);
    $body = curl_exec($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    return $cache[$url] = ($code === 200 && is_string($body)) ? $body : null;
}

function fetchRawHtml(string $path, string $lang): ?string {
    global $source;
    $url = $source . $path . (strpos($path, '?') === false ? '?' : '&') . 'lang=' . $lang;
    return fetchPage($url);
}

/**
 * Parses HTML with DOMDocument while protecting `<script>` bodies from libxml2's HTML4 parser
 * (which otherwise mangles closing tags like `'</span></div>'` inside JavaScript string literals).
 */
function parseDom(string $html, ?array &$scriptStore = null): DOMXPath {
    if ($scriptStore !== null) {
        $html = (string)preg_replace_callback('#<script\b[^>]*>.*?</script>#is', function ($m) use (&$scriptStore) {
            $idx = count($scriptStore);
            $scriptStore[$idx] = $m[0];
            return '<script data-ac-mirror-script="' . $idx . '"></script>';
        }, $html);
    }
    $doc = new DOMDocument();
    libxml_use_internal_errors(true);
    $doc->loadHTML('<?xml encoding="UTF-8">' . $html, LIBXML_NOERROR | LIBXML_NOWARNING);
    libxml_clear_errors();
    return new DOMXPath($doc);
}

function page(string $path, string $lang): ?DOMXPath {
    $html = fetchRawHtml($path, $lang);
    return $html !== null ? parseDom($html) : null;
}

function one(DOMXPath $x, string $query, ?DOMNode $ctx = null): ?DOMElement {
    $n = $x->query($query, $ctx);
    return ($n && $n->length) ? $n->item(0) : null;
}

function cls(string $name): string {
    return "contains(concat(' ', normalize-space(@class), ' '), ' $name ')";
}

function text(?DOMNode $n): string {
    return $n ? trim(preg_replace('/\s+/u', ' ', $n->textContent)) : '';
}

function inner(?DOMNode $n): string {
    if (!$n) return '';
    $html = '';
    foreach ($n->childNodes as $c) $html .= $n->ownerDocument->saveHTML($c);
    return trim($html);
}

function isShellScriptTag(string $scriptHtml): bool {
    if (preg_match('#\bsrc\s*=\s*["\'][^"\']*(?:/js/pwa\.js|/plugins/card-scan/|bootstrap(?:\.bundle)?\.min\.js)#i', $scriptHtml)) {
        return true;
    }
    if (preg_match('/\b(?:window\.acSpinner|window\.acPwaConfig|showCookieModal|sc-card-lightbox|alteredcore_consent|Altered-Card-Renderer)\b/', $scriptHtml)) {
        return true;
    }
    return false;
}

function restoreProtectedScripts(string $html, array $scriptStore): string {
    return (string)preg_replace_callback(
        '#<script\b[^>]*data-ac-mirror-script="(\d+)"[^>]*></script>#i',
        function ($m) use ($scriptStore) {
            $raw = $scriptStore[(int)$m[1]] ?? '';
            return ($raw === '' || isShellScriptTag($raw)) ? '' : $raw;
        },
        $html
    );
}

/** Children of <main> without scripts and the loading overlay (used for home page scanning). */
function mainNodes(DOMXPath $x): array {
    $main = one($x, '//main');
    $out  = [];
    if (!$main) return $out;
    foreach ($main->childNodes as $c) {
        if ($c instanceof DOMElement && ($c->tagName === 'script' || $c->getAttribute('id') === 'ac-spinner')) continue;
        if ($c instanceof DOMText && trim($c->textContent) === '') continue;
        $out[] = $c;
    }
    return $out;
}

/**
 * Extracts clean `<main>` content for a CMS page:
 * - Slices raw `<main>...</main>` before parsing so unclosed `<div>` tags never swallow `<footer>` or toasts.
 * - Protects `<script>` bodies so libxml2 never corrupts HTML tags inside JS string literals.
 * - Preserves page-specific `<script>` tags (Chart.js, tabs, dashboards) and `<link href="/plugins/...">`.
 * - Drops shell chrome (`footer`, `#ac-spinner`, `#ac-pwa-toast`, `#sc-card-lightbox`, `#cookieModal`, shell scripts).
 *
 * @return array{title: string, html: string, pluginCss: string[]}
 */
function extractContentPage(string $rawHtml): array {
    $headTitle = '';
    if (preg_match('#<title[^>]*>(.*?)</title>#is', $rawHtml, $tm)) {
        $headTitle = trim(preg_replace('/\s+—\s+[^—]+$/u', '', html_entity_decode(strip_tags($tm[1]), ENT_QUOTES | ENT_HTML5, 'UTF-8')));
    }

    // Collect page-specific plugin stylesheets from <head> (e.g. /plugins/rules/assets/style.css).
    $pluginCss = [];
    if (preg_match('~<head\b[^>]*>(.*?)</head>~is', $rawHtml, $hm)) {
        if (preg_match_all('~<link\b[^>]*href=["\']((?:https?://[^"\']+)?/plugins/[^"\'?#]+\.css)(?:\?[^"\']*)?["\'][^>]*>~i', $hm[1], $lm)) {
            foreach ($lm[1] as $href) {
                $path = (string)(parse_url($href, PHP_URL_PATH) ?: '');
                if ($path !== '' && strpos($path, '/plugins/card-scan/') !== 0) {
                    $pluginCss[$path] = true;
                }
            }
        }
    }

    // Slice raw <main>...</main> before DOM parsing so unclosed <div> tags cannot pull in <footer> / toasts.
    $mainSlice = $rawHtml;
    if (preg_match('#<main\b[^>]*>(.*)</main>#is', $rawHtml, $mm)) {
        $mainSlice = $mm[1];
    } else {
        // Fallback: cut before site footer / lightbox / PWA toast if </main> was absent.
        $mainSlice = (string)preg_replace('#<(?:footer\b[^>]*site-footer|div\b[^>]*id=["\'](?:sc-card-lightbox|ac-pwa-toast|cookieModal)["\']).*$#is', '', $mainSlice);
    }

    $scriptStore = [];
    $x = parseDom('<div id="__ac_mirror_root">' . $mainSlice . '</div>', $scriptStore);
    $wrapper = one($x, '//div[@id="__ac_mirror_root"]');
    if (!$wrapper) {
        return ['title' => $headTitle, 'html' => '', 'pluginCss' => array_keys($pluginCss)];
    }

    // Strip any shell chrome nodes that may live inside <main>.
    foreach ([
        './/*[@id="ac-spinner"]',
        './/*[@id="ac-pwa-toast"]',
        './/*[' . cls('ac-pwa-toast') . ']',
        './/*[@id="sc-card-lightbox"]',
        './/*[@id="cookieModal"]',
        './/footer[' . cls('site-footer') . ']',
    ] as $q) {
        $found = $x->query($q, $wrapper);
        if (!$found) continue;
        foreach (iterator_to_array($found) as $node) {
            if ($node->parentNode) $node->parentNode->removeChild($node);
        }
    }

    // Remove the duplicate page heading (.section-title) rendered by ContentPage's own <h1>.
    $title = $headTitle;
    $firstSectionTitle = one($x, './/*[' . cls('section-title') . ']', $wrapper);
    if ($firstSectionTitle) {
        $secText = text($firstSectionTitle);
        if ($secText !== '' && ($secText === $headTitle || stripos($secText, $headTitle) !== false || $headTitle === '')) {
            $title = $secText;
            $drop = ($firstSectionTitle->parentNode instanceof DOMElement
                && preg_match('/\bd-flex\b/', $firstSectionTitle->parentNode->getAttribute('class'))
                && $firstSectionTitle->parentNode->childNodes->length <= 3)
                ? $firstSectionTitle->parentNode
                : $firstSectionTitle;
            if ($drop->parentNode) $drop->parentNode->removeChild($drop);
        }
    }

    $nodes = [];
    foreach ($wrapper->childNodes as $c) {
        if ($c instanceof DOMText && trim($c->textContent) === '') continue;
        $nodes[] = $c;
    }

    $blocks = array_values(array_filter($nodes, function ($n) {
        return !($n instanceof DOMElement && in_array($n->tagName, ['style', 'link', 'script'], true));
    }));
    $plain = count($blocks) === 1
        && $blocks[0] instanceof DOMElement
        && preg_match('/^container(?:\s+py-4)?$/', trim($blocks[0]->getAttribute('class')));

    $parts = [];
    foreach (array_keys($pluginCss) as $cssPath) {
        $parts[] = '<link rel="stylesheet" href="' . htmlspecialchars($cssPath, ENT_QUOTES, 'UTF-8') . '">';
    }
    foreach ($nodes as $n) {
        $parts[] = ($plain && $n === $blocks[0]) ? inner($n) : $n->ownerDocument->saveHTML($n);
    }

    $html = restoreProtectedScripts(implode("\n", $parts), $scriptStore);
    return ['title' => $title, 'html' => trim($html), 'pluginCss' => array_keys($pluginCss)];
}

/** Upload path ("uploads/…") from a URL of the source site, or null. */
function uploadPath(string $url): ?string {
    global $source;
    $url = preg_replace('#^' . preg_quote($source, '#') . '#', '', html_entity_decode($url));
    return preg_match('#^/?(uploads/[^"\'\s)?]+)#', $url, $m) ? rawurldecode($m[1]) : null;
}

// ---- Collect -------------------------------------------------------------------------------

$langs = ['en', 'fr'];
$home  = [];
foreach ($langs as $l) {
    $home[$l] = page('/', $l);
    if (!$home[$l]) { fwrite(STDERR, "[mirror] $source is unreachable\n"); exit(1); }
}
$settings = [];

// Head: description, keywords, author, og image (colours and fonts are the design system's).
foreach ($langs as $l) {
    $d = one($home[$l], '//meta[@name="description"]');
    if ($d) $settings['meta_description_' . $l] = $d->getAttribute('content');
}
foreach (['keywords' => 'meta_keywords', 'author' => 'meta_author', 'twitter:site' => 'twitter_handle'] as $meta => $key) {
    $m = one($home['en'], '//meta[@name="' . $meta . '"]');
    if ($m && $m->getAttribute('content') !== '') $settings[$key] = $m->getAttribute('content');
}
$og = one($home['en'], '//meta[@property="og:image"]');
if ($og && ($p = uploadPath($og->getAttribute('content')))) $settings['og_image'] = $p;

// Logo.
$logo = one($home['en'], '//img[' . cls('navbar-logo-custom') . ']');
if ($logo && ($p = uploadPath($logo->getAttribute('src')))) $settings['logo_path'] = $p;

// Home banner.
$banner = [];
foreach ($langs as $l) {
    $hero = one($home[$l], '//section[' . cls('hero') . ']');
    if (!$hero) continue;
    $banner['title_' . $l]     = text(one($home[$l], './/h1', $hero));
    $banner['subtitle_' . $l]  = text(one($home[$l], './/p', $hero));
    $btn = one($home[$l], './/a[' . cls('btn-hero') . ']', $hero);
    $banner['btn_label_' . $l] = text($btn);
    $banner['btn_url']         = $btn ? $btn->getAttribute('href') : '';
    $banner['bg_image']        = preg_match('#url\(([^)]+)\)#', $hero->getAttribute('style'), $m) ? uploadPath($m[1]) : null;
}

// Home page text: the last section of <main> (pages/home.php), when it is not the news block.
foreach ($langs as $l) {
    $sections = array_values(array_filter(mainNodes($home[$l]), function ($n) {
        return $n instanceof DOMElement && $n->tagName === 'section';
    }));
    $last = end($sections);
    if ($last && !one($home[$l], './/*[' . cls('news-card') . ']', $last) && !one($home[$l], './/form', $last)) {
        $settings['homepage_content_' . $l] = inner($last);
    }
}

// Footer: column titles and contents, links.
$footerLinks = [];
foreach ($langs as $l) {
    $footer = one($home[$l], '//footer');
    if (!$footer) continue;
    $row = one($home[$l], './/div[' . cls('row') . ']', $footer);
    $col = 0;
    foreach ($row ? $row->childNodes : [] as $c) {
        if (!$c instanceof DOMElement) continue;
        $col++;
        $title   = one($home[$l], './/div[' . cls('footer-col-title') . ']', $c);
        $content = one($home[$l], './/div[' . cls('footer-col-content') . ']', $c);
        $settings["footer_col{$col}_title_$l"]   = text($title);
        $settings["footer_col{$col}_content_$l"] = inner($content);
        foreach ($home[$l]->query('.//ul/li/a', $c) as $i => $a) {
            $icon = one($home[$l], './/i', $a);
            $footerLinks[$col . '.' . $i]['label_' . $l] = text($a);
            $footerLinks[$col . '.' . $i] += [
                'url' => $a->getAttribute('href'), 'column_num' => $col, 'sort_order' => $i + 1,
                'icon' => $icon ? trim(str_replace('me-1', '', $icon->getAttribute('class'))) : null,
            ];
        }
    }
}

// Side menu.
$sidebar = [];
foreach ($langs as $l) {
    $i = 0;
    foreach ($home[$l]->query('//aside[@id="site-sidebar"]//nav/*') as $n) {
        $i++;
        $item = &$sidebar[$i];
        if (preg_match('/sidebar-section-title/', $n->getAttribute('class'))) {
            $item['label_' . $l] = text($n);
            $item += ['url' => '#', 'icon' => '', 'is_section_header' => 1, 'is_separator' => 0, 'is_blank' => 0];
        } elseif (preg_match('/sidebar-sep|sidebar-divider/', $n->getAttribute('class')) || $n->tagName === 'hr') {
            $item += ['label_' . $l => '', 'url' => '#', 'icon' => '', 'is_section_header' => 0, 'is_separator' => 1, 'is_blank' => 0];
        } else {
            $icon = one($home[$l], './/i', $n);
            $item['label_' . $l] = text($n);
            $item += [
                'url' => $n->getAttribute('href'), 'icon' => $icon ? $icon->getAttribute('class') : '',
                'is_section_header' => 0, 'is_separator' => 0, 'is_blank' => $n->getAttribute('target') === '_blank' ? 1 : 0,
            ];
        }
        unset($item);
    }
}

// News categories (the filter on /pages/news) and articles (every page of the list).
$categories = [];
$news       = [];
foreach ($langs as $l) {
    $list = page('/pages/news', $l);
    foreach ($list ? $list->query('//div[' . cls('cat-filter') . ']/a[contains(@href, "cat=")]') : [] as $i => $a) {
        if (!preg_match('/cat=(\d+)/', $a->getAttribute('href'), $m)) continue;
        $categories[(int)$m[1]]['name_' . $l] = text($a);
    }
}
foreach ($langs as $l) {
    for ($p = 1; $p <= 50; $p++) {
        $list = page('/pages/news?p=' . $p, $l);
        $new  = 0;
        foreach ($list ? $list->query('//div[' . cls('news-card-title') . ']/a') : [] as $a) {
            $href = $a->getAttribute('href');
            if (!preg_match('/news-detail\?slug=([^&]+)/', $href, $m) || isset($news[$m[1]]['excerpt_' . $l])) continue;
            $card = $a->parentNode->parentNode;
            $news[$m[1]]['excerpt_' . $l] = text(one($list, './/div[' . cls('news-card-excerpt') . ']', $card));
            $new++;
        }
        if ($new === 0) break;
    }
}
$dates = [];  // RSS: exact publication times
$rss = fetchPage($source . '/pages/rss?lang=en');
if ($rss && ($xml = @simplexml_load_string($rss))) {
    foreach ($xml->channel->item ?? [] as $item) {
        if (preg_match('/slug=([^&]+)/', (string)$item->link, $m)) $dates[$m[1]] = date('Y-m-d H:i:s', strtotime((string)$item->pubDate));
    }
}
foreach (array_keys($news) as $slug) {
    foreach ($langs as $l) {
        $d = page('/pages/news-detail?slug=' . rawurlencode($slug), $l);
        if (!$d) continue;
        $news[$slug]['title_' . $l]   = text(one($d, '//h1[' . cls('news-detail-title') . ']'));
        $news[$slug]['content_' . $l] = inner(one($d, '//div[' . cls('news-detail-content') . ']'));
        if ($l === 'en') {
            $cat = one($d, '//div[' . cls('news-detail-header') . ']//a[contains(@href, "cat=")]');
            $img = one($d, '//img[' . cls('news-detail-image') . ']');
            $yt  = one($d, '//article//iframe[contains(@src, "youtube")]');
            $news[$slug]['category_id'] = ($cat && preg_match('/cat=(\d+)/', $cat->getAttribute('href'), $m)) ? (int)$m[1] : null;
            $news[$slug]['image']       = $img ? uploadPath($img->getAttribute('src')) : null;
            $news[$slug]['youtube_url'] = $yt ? $yt->getAttribute('src') : null;
            $meta = text(one($d, '//span[' . cls('news-detail-meta') . ']'));
            $news[$slug]['published_at'] = $dates[$slug]
                ?? ((preg_match('/[A-Z][a-z]+ \d{1,2}, \d{4}/', $meta, $dm) && ($t = strtotime($dm[0]))) ? date('Y-m-d 12:00:00', $t) : date('Y-m-d H:i:s'));
        }
    }
    if (($news[$slug]['category_id'] ?? null) && !isset($categories[$news[$slug]['category_id']])) {
        $categories[$news[$slug]['category_id']] = ['name_en' => 'Category ' . $news[$slug]['category_id'], 'is_hidden' => 1];
    }
}

// Privacy policy.
foreach ($langs as $l) {
    $rawPrivacy = fetchRawHtml('/pages/privacy', $l);
    if (!$rawPrivacy) continue;
    $pp = parseDom($rawPrivacy);
    $c  = one($pp, '//main//div[' . cls('news-detail-content') . ']')
       ?: one($pp, '//main//*[' . cls('ac-prose') . ']');
    if ($c) {
        $settings['privacy_content_' . $l] = inner($c);
    } else {
        $extracted = extractContentPage($rawPrivacy);
        if ($extracted['html'] !== '') {
            $settings['privacy_content_' . $l] = $extracted['html'];
        }
    }
}

// Content pages: internal /pages/<slug> links that no core/feature SPA route provides.
$codeSlugs = [
    'home', 'index', 'news', 'news-detail', 'projects', 'discover', 'login', 'register', 'account',
    'feedback', 'privacy', 'iframe', 'design-system', 'maintenance', '404', 'rss',
];
foreach (glob($root . '/pages/*.php') ?: [] as $f) {
    $codeSlugs[] = basename($f, '.php');
}
require_once $root . '/includes/features.php';
foreach (featureAllPages() as $pg) {
    $codeSlugs[] = $pg['slug'] ?? '';
}
$codeSlugs = array_values(array_unique(array_filter($codeSlugs)));

$slugs = [];
$collectSlug = function (string $href) use (&$slugs, $codeSlugs): void {
    $path = (string)(parse_url(html_entity_decode($href), PHP_URL_PATH) ?: '');
    if (preg_match('#^/pages/([a-z0-9-]+)$#', $path, $m) && !in_array($m[1], $codeSlugs, true)) {
        $slugs[$m[1]] = true;
    }
};

foreach ($home['en']->query('//a[@href]') as $a) {
    $collectSlug($a->getAttribute('href'));
}
foreach ($sidebar as $si) {
    $collectSlug((string)($si['url'] ?? ''));
}
foreach ($news as $n) {
    foreach ([$n['content_en'] ?? '', $n['content_fr'] ?? ''] as $html) {
        if (preg_match_all('#href=["\']([^"\']*?/pages/[a-z0-9-]+)["\']#i', $html, $ms)) {
            foreach ($ms[1] as $href) $collectSlug($href);
        }
    }
}
// Keep already-known content pages in the local DB refreshed as well.
try {
    foreach (getDB()->query(q("SELECT slug FROM {pages} WHERE type = 'content'"))->fetchAll(PDO::FETCH_COLUMN) as $existingSlug) {
        $collectSlug('/pages/' . (string)$existingSlug);
    }
} catch (Throwable $e) {
    // DB table may be empty on first run.
}

$pages = [];
$pluginAssets = [];
foreach (array_keys($slugs) as $slug) {
    foreach ($langs as $l) {
        $raw = fetchRawHtml('/pages/' . $slug, $l);
        if ($raw === null) continue;
        $extracted = extractContentPage($raw);
        $pages[$slug]['title_' . $l]   = $extracted['title'] ?: $slug;
        $pages[$slug]['content_' . $l] = $extracted['html'];
        foreach ($extracted['pluginCss'] as $cssPath) {
            $pluginAssets[ltrim($cssPath, '/')] = true;
        }
    }
}

// ---- Download plugin assets (/plugins/...) into uploads/_mirror/plugins/... (gitignored) ----

$pagesBlob = json_encode($pages, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
if (preg_match_all('#(?:' . preg_quote($source, '#') . ')?/(plugins/[A-Za-z0-9_./%-]+\.(?:css|png|jpe?g|webp|gif|svg|avif|pdf|woff2?))#i', (string)$pagesBlob, $pm)) {
    foreach ($pm[1] as $rel) {
        $pluginAssets[rawurldecode($rel)] = true;
    }
}

$gotPlugins = 0;
$seenPlugin = [];
$pluginQueue = array_keys($pluginAssets);
while ($pluginQueue) {
    $rel = array_shift($pluginQueue);
    $rel = ltrim(str_replace('\\', '/', $rel), '/');
    if (isset($seenPlugin[$rel]) || strpos($rel, '..') !== false) continue;
    $seenPlugin[$rel] = true;

    $dest = $root . '/uploads/_mirror/' . $rel;
    $data = fetchPage($source . '/' . str_replace('%2F', '/', rawurlencode($rel)));
    if ($data === null) continue;

    // Also pull relative or /plugins/ assets referenced inside mirrored CSS files.
    if (preg_match('/\.css$/i', $rel)) {
        if (preg_match_all('/url\((["\']?)([^)"\']+)\1\)/i', $data, $um)) {
            $dir = dirname($rel);
            foreach ($um[2] as $refUrl) {
                $refUrl = trim(preg_replace('/[?#].*$/', '', $refUrl));
                if ($refUrl === '' || preg_match('#^(?:data:|https?://)#i', $refUrl)) continue;
                if ($refUrl[0] === '/' && strpos($refUrl, '/plugins/') === 0) {
                    $pluginQueue[] = ltrim($refUrl, '/');
                } elseif ($refUrl[0] !== '/') {
                    $pluginQueue[] = $dir . '/' . $refUrl;
                }
            }
        }
        $data = str_replace('/plugins/', '/uploads/_mirror/plugins/', $data);
    }

    if (!is_dir(dirname($dest))) mkdir(dirname($dest), 0775, true);
    file_put_contents($dest, $data);
    $gotPlugins++;
}

// Rewrite mirrored /plugins/ URLs in page HTML to /uploads/_mirror/plugins/ (served statically, gitignored).
foreach ($pages as &$p) {
    foreach (['content_en', 'content_fr'] as $field) {
        if (!isset($p[$field])) continue;
        $p[$field] = preg_replace(
            '#(?:' . preg_quote($source, '#') . ')?/plugins/#i',
            '/uploads/_mirror/plugins/',
            $p[$field]
        );
    }
}
unset($p);

// ---- Write ---------------------------------------------------------------------------------

$db = getDB();
$db->beginTransaction();
$db->exec('SET foreign_key_checks = 0');

foreach ($settings as $k => $v) saveSetting($k, $v);

if ($banner) {
    $db->exec(q('DELETE FROM {banner}'));
    $b = $banner + ['title_en' => '', 'title_fr' => '', 'subtitle_en' => '', 'subtitle_fr' => '', 'btn_label_en' => '', 'btn_label_fr' => '',
                    'btn_url' => '', 'bg_image' => null];
    $db->prepare(q('INSERT INTO {banner} (id, title_en, title_fr, subtitle_en, subtitle_fr, btn_label_en, btn_label_fr, btn_url, bg_image)
                    VALUES (1, :title_en, :title_fr, :subtitle_en, :subtitle_fr, :btn_label_en, :btn_label_fr, :btn_url, :bg_image)'))
       ->execute($b);
}

if ($categories) {
    $db->exec(q('DELETE FROM {news_categories}'));
    $ins = $db->prepare(q('INSERT INTO {news_categories} (id, name_en, name_fr, slug, is_hidden, sort_order) VALUES (?, ?, ?, ?, ?, ?)'));
    foreach ($categories as $id => $c) {
        $slug = trim(preg_replace('/[^a-z0-9]+/', '-', strtolower($c['name_en'] ?? 'category')), '-') . '-' . $id;
        $ins->execute([$id, $c['name_en'] ?? '', $c['name_fr'] ?? ($c['name_en'] ?? ''), $slug, $c['is_hidden'] ?? 0, $c['sort_order'] ?? 99]);
    }
}

if ($news) {
    $db->exec(q('DELETE FROM {news}'));
    $ins = $db->prepare(q('INSERT INTO {news} (category_id, slug, title_en, title_fr, content_en, content_fr, excerpt_en, excerpt_fr, image, youtube_url, published_at, is_published)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)'));
    foreach ($news as $slug => $n) {
        // The list shortens long excerpts on display: drop its ellipsis, the site adds it back.
        $excerpt = function (string $l) use ($n) { return trim(preg_replace('/(…|\.\.\.)$/u', '', $n['excerpt_' . $l] ?? '')) ?: null; };
        $ins->execute([$n['category_id'] ?? null, $slug, $n['title_en'] ?? $slug, $n['title_fr'] ?? ($n['title_en'] ?? $slug),
                       $n['content_en'] ?? '', $n['content_fr'] ?? ($n['content_en'] ?? ''), $excerpt('en'), $excerpt('fr'),
                       $n['image'] ?? null, $n['youtube_url'] ?? null, $n['published_at'] ?? date('Y-m-d H:i:s')]);
    }
}

if ($sidebar) {
    $db->exec(q('DELETE FROM {sidebar_items}'));
    $ins = $db->prepare(q('INSERT INTO {sidebar_items} (label_en, label_fr, url, icon, sort_order, is_visible, is_separator, is_section_header, is_blank) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)'));
    foreach (array_values($sidebar) as $i => $s) {
        $ins->execute([$s['label_en'] ?? '', $s['label_fr'] ?? ($s['label_en'] ?? ''), $s['url'], $s['icon'], ($i + 1) * 10, $s['is_separator'], $s['is_section_header'], $s['is_blank']]);
    }
}

if ($footerLinks) {
    $db->exec(q('DELETE FROM {footer_links}'));
    $ins = $db->prepare(q('INSERT INTO {footer_links} (label_en, label_fr, url, icon, column_num, sort_order) VALUES (?, ?, ?, ?, ?, ?)'));
    foreach ($footerLinks as $f) {
        $ins->execute([$f['label_en'] ?? '', $f['label_fr'] ?? ($f['label_en'] ?? ''), $f['url'], $f['icon'], $f['column_num'], $f['sort_order']]);
    }
}

$ins = $db->prepare(q("INSERT INTO {pages} (slug, type, title_en, title_fr, content_en, content_fr, is_visible)
                       VALUES (:slug, 'content', :ten, :tfr, :cen, :cfr, 1)
                       ON DUPLICATE KEY UPDATE type = 'content', title_en = VALUES(title_en), title_fr = VALUES(title_fr),
                                               content_en = VALUES(content_en), content_fr = VALUES(content_fr), is_visible = 1"));
foreach ($pages as $slug => $p) {
    $ins->execute([':slug' => $slug, ':ten' => $p['title_en'] ?? $slug, ':tfr' => $p['title_fr'] ?? ($p['title_en'] ?? $slug),
                   ':cen' => $p['content_en'] ?? '', ':cfr' => $p['content_fr'] ?? ($p['content_en'] ?? '')]);
}

$db->exec('SET foreign_key_checks = 1');
saveSetting('stack_mirror_version', MIRROR_VERSION . '@' . $source);
$db->commit();

// ---- Images --------------------------------------------------------------------------------

$blob = json_encode([$settings, $banner, $news, $pages, $sidebar, $footerLinks], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
preg_match_all('#(?:' . preg_quote($source, '#') . ')?/(uploads/[A-Za-z0-9_./%-]+\.(?:png|jpe?g|webp|gif|svg|avif|pdf))#i', (string)$blob, $m);
$files = array_unique(array_merge($m[1], array_filter(array_merge(array_values($settings), [$banner['bg_image'] ?? null], array_column($news, 'image')), function ($v) {
    return is_string($v) && strpos($v, 'uploads/') === 0;
})));
$got = 0;
foreach ($files as $rel) {
    $rel  = rawurldecode($rel);
    if (strpos($rel, 'uploads/_mirror/') === 0) continue;
    $dest = $root . '/' . $rel;
    if (is_file($dest)) continue;
    $data = fetchPage($source . '/' . str_replace('%2F', '/', rawurlencode($rel)));
    if ($data === null) continue;
    if (!is_dir(dirname($dest))) mkdir(dirname($dest), 0775, true);
    file_put_contents($dest, $data);
    $got++;
}

printf("[mirror] from %s: %d settings, banner, %d news in %d categories, %d content pages (%s), %d side menu items, %d footer links, %d images + %d plugin assets downloaded\n",
    $source, count($settings), count($news), count($categories), count($pages), implode(', ', array_keys($pages)), count($sidebar), count($footerLinks), $got, $gotPlugins);
