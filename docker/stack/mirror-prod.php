<?php
// Local stack only: copies the public content of production (https://altered.re) into the local
// database, so the local site shows what production shows. Reads the public pages, in English and
// French, the way a visitor sees them; the server itself (database, config.local.php) stays out of
// reach, so anything only an admin or a logged-in user can see is not copied.
//
//   docker compose exec web php docker/stack/mirror-prod.php            # once (skipped if done)
//   docker compose exec web php docker/stack/mirror-prod.php --force    # again, replacing the copy
//   … --source=https://website-preprod.altered.re                       # another environment
//   … --mode=auto|api|ssr                                               # default auto (tries /api/v1/site/* JSON first, falls back to SSR HTML DOM)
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

$opts   = getopt('', ['force', 'source::', 'mode::']);
$modeRaw = isset($opts['mode']) && is_string($opts['mode'])
    ? $opts['mode']
    : (getenv('AC_STACK_MIRROR_MODE') ?: 'auto');
$mode = strtolower(trim((string)$modeRaw));
if (!in_array($mode, ['auto', 'api', 'ssr'], true)) {
    fwrite(STDERR, "[mirror] invalid --mode='{$modeRaw}' (expected auto, api, or ssr)\n");
    exit(2);
}

require_once dirname(__DIR__, 2) . '/includes/functions.php';

const MIRROR_VERSION = '2';
const MIRROR_MAX_PLUGIN_QUEUE = 500;
const MIRROR_ALLOWED_EXTENSIONS = [
    'png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'avif', 'ico',
    'css', 'woff', 'woff2', 'ttf', 'otf', 'eot',
    'mp4', 'webm', 'pdf', 'json',
];

$source = rtrim((isset($opts['source']) && is_string($opts['source']) ? $opts['source'] : '') ?: (getenv('AC_STACK_MIRROR_SOURCE') ?: 'https://altered.re'), '/');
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
    return $cache[$url] = ($code === 200 && is_string($body)) ? $body : null;
}

function fetchJson(string $path, string $lang): ?array {
    global $source;
    $url = $source . $path . (strpos($path, '?') === false ? '?' : '&') . 'lang=' . rawurlencode($lang);
    $raw = fetchPage($url);
    if ($raw === null || $raw === '') {
        return null;
    }
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : null;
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

/**
 * Validates and normalizes a mirrored relative asset path under `$requiredPrefix`.
 * Rejects `..`, backslashes, null/control bytes, dotfiles (e.g. `.htaccess`),
 * and any extension outside MIRROR_ALLOWED_EXTENSIONS.
 */
function mirrorSafeRelativePath(string $raw, string $requiredPrefix): ?string {
    if ($raw === '' || strpos($raw, "\0") !== false || strpos($raw, '\\') !== false || strpos($raw, '..') !== false) {
        return null;
    }
    $rel = rawurldecode($raw);
    $twice = rawurldecode($rel);
    foreach ([$rel, $twice] as $candidate) {
        if (
            strpos($candidate, "\0") !== false
            || strpos($candidate, '\\') !== false
            || strpos($candidate, '..') !== false
            || preg_match('/[\x00-\x1f\x7f]/', $candidate)
        ) {
            return null;
        }
    }
    $rel = ltrim($rel, '/');
    if (strpos($rel, $requiredPrefix) !== 0) {
        return null;
    }
    $segments = explode('/', $rel);
    foreach ($segments as $seg) {
        if ($seg === '' || $seg === '.' || $seg === '..' || $seg[0] === '.') {
            return null;
        }
    }
    $ext = strtolower(pathinfo($segments[count($segments) - 1], PATHINFO_EXTENSION));
    if ($ext === '' || !in_array($ext, MIRROR_ALLOWED_EXTENSIONS, true)) {
        return null;
    }
    return $rel;
}

/**
 * Resolves a validated relative destination strictly inside `$baseDir` (and `$root`) via `realpath()`.
 * Rejects symlinks and optionally creates missing subdirectories safely one segment at a time.
 */
function mirrorResolveDest(string $root, string $baseDir, string $relUnderBase, bool $createDirs = false): ?string {
    $rootReal = realpath($root);
    if ($rootReal === false) {
        return null;
    }
    if (!is_dir($baseDir)) {
        if (!$createDirs || !mkdir($baseDir, 0775, true)) {
            return null;
        }
    }
    $baseReal = realpath($baseDir);
    if (
        $baseReal === false
        || ($baseReal !== $rootReal && strpos($baseReal, $rootReal . DIRECTORY_SEPARATOR) !== 0)
    ) {
        return null;
    }

    $segments = explode('/', ltrim($relUnderBase, '/'));
    $fileName = array_pop($segments);
    if ($fileName === null || $fileName === '' || $fileName === '.' || $fileName === '..' || $fileName[0] === '.') {
        return null;
    }

    $cursor = $baseReal;
    foreach ($segments as $seg) {
        if ($seg === '' || $seg === '.' || $seg === '..' || $seg[0] === '.') {
            return null;
        }
        $next = $cursor . DIRECTORY_SEPARATOR . $seg;
        if (is_link($next)) {
            return null;
        }
        if (!is_dir($next)) {
            if (!$createDirs) {
                return null;
            }
            if (!mkdir($next, 0775)) {
                return null;
            }
        }
        $nextReal = realpath($next);
        if (
            $nextReal === false
            || strpos($nextReal, $baseReal . DIRECTORY_SEPARATOR) !== 0
            || strpos($nextReal, $rootReal . DIRECTORY_SEPARATOR) !== 0
        ) {
            return null;
        }
        $cursor = $nextReal;
    }

    $dest = $cursor . DIRECTORY_SEPARATOR . $fileName;
    if (is_link($dest)) {
        return null;
    }
    return $dest;
}

/** Upload path ("uploads/…") from a URL of the source site, or null. */
function uploadPath(string $url): ?string {
    global $source;
    $url = preg_replace('#^' . preg_quote($source, '#') . '#', '', html_entity_decode($url));
    if (!preg_match('#^/?(uploads/[^"\'\s)?\#]+)#', $url, $m)) {
        return null;
    }
    return mirrorSafeRelativePath($m[1], 'uploads/');
}

// ---- Collect -------------------------------------------------------------------------------

$langs       = ['en', 'fr'];
$settings    = [];
$banner      = [];
$footerLinks = [];
$sidebar     = [];
$categories  = [];
$news        = [];
$pages       = [];
$pluginAssets = [];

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
$collectSlugsFromHtml = function (string $html) use ($collectSlug): void {
    if ($html !== '' && preg_match_all('#href=["\']([^"\']*?/pages/[a-z0-9-]+)["\']#i', $html, $ms)) {
        foreach ($ms[1] as $href) $collectSlug($href);
    }
};
$collectExistingDbSlugs = function () use ($collectSlug): void {
    try {
        foreach (getDB()->query(q("SELECT slug FROM {pages} WHERE type = 'content'"))->fetchAll(PDO::FETCH_COLUMN) as $existingSlug) {
            $collectSlug('/pages/' . (string)$existingSlug);
        }
    } catch (Throwable $e) {
        // DB table may be empty on first run.
    }
};
$collectRssDates = function () use ($source): array {
    $dates = [];
    $rss = fetchPage($source . '/pages/rss?lang=en');
    if ($rss && ($xml = @simplexml_load_string($rss))) {
        foreach ($xml->channel->item ?? [] as $item) {
            $ts = strtotime((string)$item->pubDate);
            if ($ts !== false && preg_match('/slug=([^&]+)/', (string)$item->link, $m)) {
                $dates[rawurldecode($m[1])] = date('Y-m-d H:i:s', $ts);
            }
        }
    }
    return $dates;
};
$collectHeadMeta = function (array $homeDocs) use (&$settings, $langs): void {
    foreach ($langs as $l) {
        if (empty($homeDocs[$l])) continue;
        $d = one($homeDocs[$l], '//meta[@name="description"]');
        if ($d) $settings['meta_description_' . $l] = $d->getAttribute('content');
    }
    if (!empty($homeDocs['en'])) {
        foreach (['keywords' => 'meta_keywords', 'author' => 'meta_author', 'twitter:site' => 'twitter_handle'] as $meta => $key) {
            $m = one($homeDocs['en'], '//meta[@name="' . $meta . '"]');
            if ($m && $m->getAttribute('content') !== '') $settings[$key] = $m->getAttribute('content');
        }
        $og = one($homeDocs['en'], '//meta[@property="og:image"]');
        if ($og && ($p = uploadPath($og->getAttribute('content')))) $settings['og_image'] = $p;
    }
};

$bootProbe = ($mode === 'auto' || $mode === 'api') ? fetchJson('/api/v1/site/bootstrap', 'en') : null;
$hasSiteApi = is_array($bootProbe)
    && isset($bootProbe['version'])
    && is_array($bootProbe['footer'] ?? null)
    && is_array($bootProbe['sidebar'] ?? null);

if ($mode === 'api' && !$hasSiteApi) {
    fwrite(STDERR, "[mirror] $source did not return a valid /api/v1/site/bootstrap payload (--mode=api)\n");
    exit(1);
}
$resolvedMode = $hasSiteApi ? 'api' : 'ssr';

if ($resolvedMode === 'api') {
    $boot = ['en' => $bootProbe, 'fr' => fetchJson('/api/v1/site/bootstrap', 'fr')];
    if (!is_array($boot['fr'])) {
        fwrite(STDERR, "[mirror] $source /api/v1/site/bootstrap?lang=fr is unreachable\n");
        exit(1);
    }

    // SPA shell <head> still exposes localized SEO meta tags and og:image.
    $homeDocs = [];
    foreach ($langs as $l) {
        $homeDocs[$l] = page('/', $l);
    }
    $collectHeadMeta($homeDocs);

    // Logo.
    if (!empty($boot['en']['logoPath']) && is_string($boot['en']['logoPath'])) {
        $p = uploadPath($boot['en']['logoPath']);
        if ($p !== null) $settings['logo_path'] = $p;
    }

    // Home banner and homepage text.
    $homeJson = [];
    foreach ($langs as $l) {
        $hj = fetchJson('/api/v1/site/home', $l);
        if (!is_array($hj)) continue;
        $homeJson[$l] = $hj;
        $b = is_array($hj['banner'] ?? null) ? $hj['banner'] : [];
        if ($b !== []) {
            $banner['title_' . $l]     = (string)($b['title'] ?? '');
            $banner['subtitle_' . $l]  = (string)($b['subtitle'] ?? '');
            $banner['btn_label_' . $l] = (string)($b['btnLabel'] ?? '');
            if ($l === 'en' || !isset($banner['btn_url'])) {
                $banner['btn_url']  = (string)($b['btnUrl'] ?? '');
                $bgUrl              = is_string($b['bgImageUrl'] ?? null) ? $b['bgImageUrl'] : '';
                $banner['bg_image'] = $bgUrl !== '' ? uploadPath($bgUrl) : null;
            }
        }
        $contentHtml = trim((string)($hj['contentHtml'] ?? ''));
        if ($contentHtml !== '') {
            $settings['homepage_content_' . $l] = $contentHtml;
        }
    }

    // Footer: column titles, contents, and links.
    foreach ($langs as $l) {
        $cols = $boot[$l]['footer']['columns'] ?? [];
        if (!is_array($cols)) continue;
        foreach (array_values($cols) as $idx => $c) {
            if (!is_array($c)) continue;
            $col = $idx + 1;
            $settings["footer_col{$col}_title_$l"]   = (string)($c['title'] ?? '');
            $settings["footer_col{$col}_content_$l"] = (string)($c['content'] ?? '');
            $links = is_array($c['links'] ?? null) ? $c['links'] : [];
            foreach (array_values($links) as $i => $lnk) {
                if (!is_array($lnk)) continue;
                $key = $col . '.' . $i;
                $footerLinks[$key]['label_' . $l] = (string)($lnk['label'] ?? '');
                $icon = trim((string)($lnk['icon'] ?? ''));
                $footerLinks[$key] += [
                    'url'        => (string)($lnk['url'] ?? ''),
                    'column_num' => $col,
                    'sort_order' => $i + 1,
                    'icon'       => $icon !== '' ? $icon : null,
                ];
            }
        }
    }

    // Side menu.
    foreach ($langs as $l) {
        $items = is_array($boot[$l]['sidebar'] ?? null) ? $boot[$l]['sidebar'] : [];
        foreach (array_values($items) as $i => $si) {
            if (!is_array($si)) continue;
            $idx = $i + 1;
            $item = &$sidebar[$idx];
            $item['label_' . $l] = (string)($si['label'] ?? '');
            $item += [
                'url'               => (string)($si['url'] ?? '#'),
                'icon'              => (string)($si['icon'] ?? ''),
                'is_section_header' => !empty($si['isSectionHeader']) ? 1 : 0,
                'is_separator'      => !empty($si['isSeparator']) ? 1 : 0,
                'is_blank'          => !empty($si['isBlank']) ? 1 : 0,
            ];
            unset($item);
        }
    }

    // News categories and articles.
    foreach ($langs as $l) {
        for ($p = 1; $p <= 50; $p++) {
            $list = fetchJson('/api/v1/site/news?limit=48&page=' . $p, $l);
            if (!is_array($list)) break;
            if ($p === 1 && is_array($list['categories'] ?? null)) {
                foreach ($list['categories'] as $sortIdx => $cat) {
                    if (!is_array($cat) || empty($cat['id'])) continue;
                    $cid = (int)$cat['id'];
                    $categories[$cid]['name_' . $l] = (string)($cat['name'] ?? '');
                    $categories[$cid] += ['sort_order' => $sortIdx + 1];
                }
            }
            $items = is_array($list['items'] ?? null) ? $list['items'] : [];
            $new = 0;
            foreach ($items as $it) {
                if (!is_array($it)) continue;
                $slug = trim((string)($it['slug'] ?? ''));
                if ($slug === '' || isset($news[$slug]['excerpt_' . $l])) continue;
                $news[$slug]['excerpt_' . $l] = (string)($it['excerpt'] ?? '');
                $new++;
            }
            $totalPages = (int)($list['totalPages'] ?? 1);
            if ($new === 0 || $p >= $totalPages) break;
        }
    }
    $dates = $collectRssDates();
    foreach (array_keys($news) as $slug) {
        foreach ($langs as $l) {
            $d = fetchJson('/api/v1/site/news-detail?slug=' . rawurlencode($slug), $l);
            if (!is_array($d)) continue;
            $news[$slug]['title_' . $l]   = (string)($d['title'] ?? '');
            $news[$slug]['content_' . $l] = (string)($d['contentHtml'] ?? '');
            if (($news[$slug]['excerpt_' . $l] ?? '') === '' && isset($d['excerpt'])) {
                $news[$slug]['excerpt_' . $l] = (string)$d['excerpt'];
            }
            if ($l === 'en') {
                $cid = !empty($d['categoryId']) ? (int)$d['categoryId'] : null;
                $img = is_string($d['imageUrl'] ?? null) ? $d['imageUrl'] : '';
                $yt  = is_string($d['youtubeEmbedUrl'] ?? null) ? $d['youtubeEmbedUrl'] : '';
                $iso = is_string($d['dateIso'] ?? null) ? $d['dateIso'] : '';
                $isoTs = $iso !== '' ? strtotime($iso) : false;
                $news[$slug]['category_id']  = $cid;
                $news[$slug]['image']        = $img !== '' ? uploadPath($img) : null;
                $news[$slug]['youtube_url']  = $yt !== '' ? $yt : null;
                $news[$slug]['published_at'] = $dates[$slug]
                    ?? ($isoTs !== false ? date('Y-m-d H:i:s', $isoTs) : date('Y-m-d H:i:s'));
            }
        }
        if (($news[$slug]['category_id'] ?? null) && !isset($categories[$news[$slug]['category_id']])) {
            $categories[$news[$slug]['category_id']] = ['name_en' => 'Category ' . $news[$slug]['category_id'], 'is_hidden' => 1];
        }
    }

    // Privacy policy.
    foreach ($langs as $l) {
        $pp = fetchJson('/api/v1/site/page?slug=privacy', $l);
        if (is_array($pp) && trim((string)($pp['contentHtml'] ?? '')) !== '') {
            $settings['privacy_content_' . $l] = (string)$pp['contentHtml'];
        }
    }

    // Discover content page slugs from nav, footer links, sidebar, homepage HTML, news HTML, and local DB.
    $walkNav = function (array $items) use (&$walkNav, $collectSlug): void {
        foreach ($items as $it) {
            if (!is_array($it)) continue;
            $collectSlug((string)($it['url'] ?? ''));
            if (!empty($it['children']) && is_array($it['children'])) {
                $walkNav($it['children']);
            }
        }
    };
    if (is_array($boot['en']['nav'] ?? null)) {
        $walkNav($boot['en']['nav']);
    }
    foreach ($footerLinks as $fl) {
        $collectSlug((string)($fl['url'] ?? ''));
    }
    foreach ($sidebar as $si) {
        $collectSlug((string)($si['url'] ?? ''));
    }
    foreach ($langs as $l) {
        $collectSlugsFromHtml((string)($homeJson[$l]['contentHtml'] ?? ''));
    }
    foreach ($news as $n) {
        $collectSlugsFromHtml((string)($n['content_en'] ?? ''));
        $collectSlugsFromHtml((string)($n['content_fr'] ?? ''));
    }
    $collectExistingDbSlugs();

    foreach (array_keys($slugs) as $slug) {
        foreach ($langs as $l) {
            $pg = fetchJson('/api/v1/site/page?slug=' . rawurlencode($slug), $l);
            if (!is_array($pg) || ($pg['type'] ?? '') !== 'content') continue;
            $pages[$slug]['title_' . $l]   = trim((string)($pg['title'] ?? '')) ?: $slug;
            $pages[$slug]['content_' . $l] = (string)($pg['contentHtml'] ?? '');
            if (array_key_exists('allowScripts', $pg)) {
                $pages[$slug]['allow_scripts'] = !empty($pages[$slug]['allow_scripts'])
                    || ($slug !== 'privacy' && !empty($pg['allowScripts']));
            }
        }
    }
} else {
    $home = [];
    foreach ($langs as $l) {
        $home[$l] = page('/', $l);
        if (!$home[$l]) { fwrite(STDERR, "[mirror] $source is unreachable\n"); exit(1); }
    }

    // Head: description, keywords, author, og image (colours and fonts are the design system's).
    $collectHeadMeta($home);

    // Logo.
    $logo = one($home['en'], '//img[' . cls('navbar-logo-custom') . ']');
    if ($logo && ($p = uploadPath($logo->getAttribute('src')))) $settings['logo_path'] = $p;

    // Home banner.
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
    $dates = $collectRssDates();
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

    foreach ($home['en']->query('//a[@href]') as $a) {
        $collectSlug($a->getAttribute('href'));
    }
    foreach ($sidebar as $si) {
        $collectSlug((string)($si['url'] ?? ''));
    }
    foreach ($news as $n) {
        $collectSlugsFromHtml((string)($n['content_en'] ?? ''));
        $collectSlugsFromHtml((string)($n['content_fr'] ?? ''));
    }
    $collectExistingDbSlugs();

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
}

// ---- Download plugin assets (/plugins/...) into uploads/_mirror/plugins/... (gitignored) ----

$pagesBlob = json_encode($pages, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
if (preg_match_all('#(?:' . preg_quote($source, '#') . ')?/(plugins/[A-Za-z0-9_./%-]+\.(?:css|png|jpe?g|webp|gif|svg|avif|ico|pdf|woff2?|ttf|otf|eot|mp4|webm|json))#i', (string)$pagesBlob, $pm)) {
    foreach ($pm[1] as $rel) {
        $safeRel = mirrorSafeRelativePath($rel, 'plugins/');
        if ($safeRel !== null) {
            $pluginAssets[$safeRel] = true;
        }
    }
}

$gotPlugins = 0;
$seenPlugin = [];
$pluginQueue = [];
foreach (array_keys($pluginAssets) as $candidate) {
    $safeRel = mirrorSafeRelativePath((string)$candidate, 'plugins/');
    if ($safeRel === null || count($pluginQueue) >= MIRROR_MAX_PLUGIN_QUEUE) {
        continue;
    }
    $pluginQueue[] = $safeRel;
}
$pluginBaseDir = $root . '/uploads/_mirror';
while ($pluginQueue && count($seenPlugin) < MIRROR_MAX_PLUGIN_QUEUE) {
    $rel = mirrorSafeRelativePath((string)array_shift($pluginQueue), 'plugins/');
    if ($rel === null || isset($seenPlugin[$rel])) {
        continue;
    }
    $seenPlugin[$rel] = true;

    $data = fetchPage($source . '/' . str_replace('%2F', '/', rawurlencode($rel)));
    if ($data === null) continue;

    // Also pull relative or /plugins/ assets referenced inside mirrored CSS files.
    if (preg_match('/\.css$/i', $rel)) {
        if (preg_match_all('/url\((["\']?)([^)"\']+)\1\)/i', $data, $um)) {
            $dir = dirname($rel);
            foreach ($um[2] as $refUrl) {
                if (count($seenPlugin) + count($pluginQueue) >= MIRROR_MAX_PLUGIN_QUEUE) {
                    fwrite(STDERR, "[mirror] WARNING: plugin asset queue capped at " . MIRROR_MAX_PLUGIN_QUEUE . " entries\n");
                    break;
                }
                $refUrl = trim(preg_replace('/[?#].*$/', '', $refUrl));
                if ($refUrl === '' || preg_match('#^(?:data:|https?://)#i', $refUrl)) continue;
                $candidate = null;
                if ($refUrl[0] === '/' && strpos($refUrl, '/plugins/') === 0) {
                    $candidate = ltrim($refUrl, '/');
                } elseif ($refUrl[0] !== '/') {
                    $candidate = $dir . '/' . $refUrl;
                }
                if ($candidate === null) continue;
                $safeCandidate = mirrorSafeRelativePath($candidate, 'plugins/');
                if ($safeCandidate !== null && !isset($seenPlugin[$safeCandidate])) {
                    $pluginQueue[] = $safeCandidate;
                }
            }
        }
        $data = str_replace('/plugins/', '/uploads/_mirror/plugins/', $data);
    }

    $dest = mirrorResolveDest($root, $pluginBaseDir, $rel, true);
    if ($dest === null) {
        fwrite(STDERR, "[mirror] WARNING: skipped unsafe plugin destination: {$rel}\n");
        continue;
    }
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

$ins = $db->prepare(q("INSERT INTO {pages} (slug, type, title_en, title_fr, content_en, content_fr, is_visible, allow_scripts)
                       VALUES (:slug, 'content', :ten, :tfr, :cen, :cfr, 1, :allow_scripts)
                       ON DUPLICATE KEY UPDATE type = 'content', title_en = VALUES(title_en), title_fr = VALUES(title_fr),
                                               content_en = VALUES(content_en), content_fr = VALUES(content_fr),
                                               is_visible = 1, allow_scripts = VALUES(allow_scripts)"));
foreach ($pages as $slug => $p) {
    $cen = $p['content_en'] ?? '';
    $cfr = $p['content_fr'] ?? $cen;
    $allowScripts = array_key_exists('allow_scripts', $p)
        ? (!empty($p['allow_scripts']) ? 1 : 0)
        : (($slug !== 'privacy' && preg_match('/<script(?:[\s>]|$)/i', $cen . $cfr) === 1) ? 1 : 0);
    $ins->execute([
        ':slug'          => $slug,
        ':ten'           => $p['title_en'] ?? $slug,
        ':tfr'           => $p['title_fr'] ?? ($p['title_en'] ?? $slug),
        ':cen'           => $cen,
        ':cfr'           => $cfr,
        ':allow_scripts' => $allowScripts,
    ]);
}

$db->exec('SET foreign_key_checks = 1');
saveSetting('stack_mirror_version', MIRROR_VERSION . '@' . $source);
$db->commit();

// ---- Images --------------------------------------------------------------------------------

$blob = json_encode([$settings, $banner, $news, $pages, $sidebar, $footerLinks], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
preg_match_all('#(?:' . preg_quote($source, '#') . ')?/(uploads/[A-Za-z0-9_./%-]+\.(?:png|jpe?g|webp|gif|svg|avif|ico|pdf|mp4|webm|css|woff2?|ttf|otf|eot|json))#i', (string)$blob, $m);
$files = array_unique(array_merge($m[1], array_filter(array_merge(array_values($settings), [$banner['bg_image'] ?? null], array_column($news, 'image')), function ($v) {
    return is_string($v) && strpos($v, 'uploads/') === 0;
})));
$got = 0;
$uploadsDir = $root . '/uploads';
foreach ($files as $rawRel) {
    $rel = mirrorSafeRelativePath((string)$rawRel, 'uploads/');
    if ($rel === null) {
        fwrite(STDERR, "[mirror] WARNING: skipped unsafe upload path: {$rawRel}\n");
        continue;
    }
    if (strpos($rel, 'uploads/_mirror/') === 0) continue;
    $relUnderUploads = substr($rel, strlen('uploads/'));
    $existingDest = mirrorResolveDest($root, $uploadsDir, $relUnderUploads, false);
    if ($existingDest !== null && is_file($existingDest)) continue;
    $data = fetchPage($source . '/' . str_replace('%2F', '/', rawurlencode($rel)));
    if ($data === null) continue;
    $dest = mirrorResolveDest($root, $uploadsDir, $relUnderUploads, true);
    if ($dest === null) {
        fwrite(STDERR, "[mirror] WARNING: skipped unsafe upload destination: {$rel}\n");
        continue;
    }
    file_put_contents($dest, $data);
    $got++;
}

printf("[mirror] mode=%s from %s: %d settings, banner, %d news in %d categories, %d content pages (%s), %d side menu items, %d footer links, %d images + %d plugin assets downloaded\n",
    $resolvedMode, $source, count($settings), count($news), count($categories), count($pages), implode(', ', array_keys($pages)), count($sidebar), count($footerLinks), $got, $gotPlugins);
