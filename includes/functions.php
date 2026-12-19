<?php
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/url.php';
require_once __DIR__ . '/news-people.php';
require_once __DIR__ . '/service-client.php';
require_once __DIR__ . '/auth-session.php';

/**
 * Returns true when `$ip` matches any exact IP or CIDR entry in `$allowlist`.
 *
 * @param array<int, string> $allowlist
 */
function acIpMatchesAllowlist(string $ip, array $allowlist): bool {
    $ipBin = @inet_pton(trim($ip));
    if ($ipBin === false) {
        return false;
    }
    $ipLen = strlen($ipBin);
    foreach ($allowlist as $entry) {
        $entry = trim($entry);
        if ($entry === '') continue;
        if (strpos($entry, '/') === false) {
            $entryBin = @inet_pton($entry);
            if ($entryBin !== false && $entryBin === $ipBin) {
                return true;
            }
            continue;
        }
        [$net, $bitsStr] = explode('/', $entry, 2);
        if (!ctype_digit($bitsStr)) continue;
        $netBin = @inet_pton(trim($net));
        if ($netBin === false || strlen($netBin) !== $ipLen) continue;
        $bits = (int)$bitsStr;
        $maxBits = $ipLen * 8;
        if ($bits < 0 || $bits > $maxBits) continue;
        $fullBytes = intdiv($bits, 8);
        $remBits = $bits % 8;
        if ($fullBytes > 0 && substr($ipBin, 0, $fullBytes) !== substr($netBin, 0, $fullBytes)) {
            continue;
        }
        if ($remBits > 0) {
            $mask = (0xFF << (8 - $remBits)) & 0xFF;
            if ((ord($ipBin[$fullBytes]) & $mask) !== (ord($netBin[$fullBytes]) & $mask)) {
                continue;
            }
        }
        return true;
    }
    return false;
}

/**
 * Returns the configured `TRUSTED_PROXIES` list as normalized strings, or `[]` when unset/empty.
 *
 * @return array<int, string>
 */
function acTrustedProxies(): array {
    if (!defined('TRUSTED_PROXIES')) {
        return [];
    }
    $raw = is_array(TRUSTED_PROXIES)
        ? TRUSTED_PROXIES
        : explode(',', (string)TRUSTED_PROXIES);
    $out = [];
    foreach ($raw as $entry) {
        $trimmed = trim((string)$entry);
        if ($trimmed !== '') {
            $out[] = $trimmed;
        }
    }
    return $out;
}

/**
 * True when forwarding headers from `REMOTE_ADDR` may be trusted.
 * When `TRUSTED_PROXIES` is unset/empty, preserves legacy behavior (returns true).
 */
function acShouldTrustForwardedHeaders(?string $remoteAddr = null): bool {
    $proxies = acTrustedProxies();
    if ($proxies === []) {
        return true;
    }
    $ip = $remoteAddr ?? (is_string($_SERVER['REMOTE_ADDR'] ?? null) ? $_SERVER['REMOTE_ADDR'] : '');
    return $ip !== '' && acIpMatchesAllowlist($ip, $proxies);
}

/**
 * True when the *original* request is HTTPS, honouring a TLS-terminating reverse
 * proxy / load balancer (which makes PHP see a plain-HTTP connection).
 * Checks, in order: a FORCE_HTTPS config override, the direct HTTPS flag, the
 * X-Forwarded-Proto / X-Forwarded-Ssl proxy headers (gated by optional TRUSTED_PROXIES),
 * then the 443 port.
 *
 * Used to build correct absolute URLs (e.g. the Keycloak redirect_uri) and to set
 * the `secure` flag on cookies when behind a proxy.
 */
function request_is_https(): bool {
    if (defined('FORCE_HTTPS') && FORCE_HTTPS) {
        return true;
    }
    if (!empty($_SERVER['HTTPS']) && strtolower($_SERVER['HTTPS']) !== 'off') {
        return true;
    }
    if (acShouldTrustForwardedHeaders()) {
        $xfProto = $_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '';
        if ($xfProto !== '') {
            // May be a comma-separated chain ("https, http") — the first hop is the client's.
            if (strtolower(trim(explode(',', $xfProto)[0])) === 'https') {
                return true;
            }
        }
        if (strtolower($_SERVER['HTTP_X_FORWARDED_SSL'] ?? '') === 'on') {
            return true;
        }
    }
    return ($_SERVER['SERVER_PORT'] ?? '') === '443';
}

/** Scheme ('https' or 'http') of the original request — see request_is_https(). */
function request_scheme(): string {
    return request_is_https() ? 'https' : 'http';
}

/**
 * Canonical origin (`scheme://host[:port]`) safe against Host header injection.
 * Prefers validated `SITE_URL`, then validates `$_SERVER['HTTP_HOST']` against a strict
 * RFC host[:port] regex (and optional `TRUSTED_HOSTS` allowlist), falling back to `localhost`.
 */
function acCanonicalOrigin(): string {
    if (defined('SITE_URL')) {
        $cfg = trim((string)SITE_URL);
        if ($cfg !== '' && preg_match('#^(https?)://([^/?\#]+)#i', $cfg, $m) === 1 && filter_var($cfg, FILTER_VALIDATE_URL) !== false) {
            return strtolower($m[1]) . '://' . $m[2];
        }
    }
    $scheme  = request_scheme();
    $rawHost = is_string($_SERVER['HTTP_HOST'] ?? null) ? trim($_SERVER['HTTP_HOST']) : '';
    $hostOk  = $rawHost !== ''
        && preg_match('/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*|\[[0-9a-f:]+\])(?::(\d{1,5}))?$/i', $rawHost, $hm) === 1
        && (empty($hm[1]) || ((int)$hm[1] >= 1 && (int)$hm[1] <= 65535));
    if ($hostOk && defined('TRUSTED_HOSTS')) {
        $rawList = is_array(TRUSTED_HOSTS)
            ? TRUSTED_HOSTS
            : explode(',', (string)TRUSTED_HOSTS);
        $trusted = [];
        foreach ($rawList as $entry) {
            $e = strtolower(trim((string)$entry));
            if ($e !== '') {
                $trusted[] = $e;
            }
        }
        if ($trusted !== []) {
            $hostOnly = strtolower((string)preg_replace('/:\d+$/', '', $rawHost));
            $hostOk = in_array(strtolower($rawHost), $trusted, true) || in_array($hostOnly, $trusted, true);
        }
    }
    return $scheme . '://' . ($hostOk ? $rawHost : 'localhost');
}


// Legacy: THEME_SETTING_KEYS was removed — all settings now live in site_settings.
// Left as empty const so any third-party code that references it does not fatal.
const THEME_SETTING_KEYS = [
    'logo_path',
    'footer_rights_en', 'footer_rights_fr',
    'footer_col1_title_en', 'footer_col1_title_fr', 'footer_col1_content_en', 'footer_col1_content_fr',
    'footer_col2_title_en', 'footer_col2_title_fr', 'footer_col2_content_en', 'footer_col2_content_fr',
    'footer_col3_title_en', 'footer_col3_title_fr', 'footer_col3_content_en', 'footer_col3_content_fr',
    'footer_col4_title_en', 'footer_col4_title_fr', 'footer_col4_content_en', 'footer_col4_content_fr',
];

/**
 * Fetch all cards from CARDS_API, looping through pages when results exceed
 * CARDS_API_MAX_PER_PAGE. Returns the combined array of card objects.
 *
 * @param array $params  Query params (without page/itemsPerPage — added automatically)
 */


// Configure session cookie lifetime before any session_start()
if (session_status() === PHP_SESSION_NONE) {
    $__lifetime = defined('SESSION_LIFETIME_DAYS') ? SESSION_LIFETIME_DAYS * 86400 : 86400;
    $__basePath  = (defined('BASE_URL') && BASE_URL !== '') ? rtrim(BASE_URL, '/') . '/' : '/';
    // Namespace session per installation so two installs on the same domain don't share cookies
    session_name('AC_' . substr(md5((defined('DB_PREFIX') ? DB_PREFIX : '') . $__basePath), 0, 8));
    ini_set('session.gc_maxlifetime', $__lifetime);
    session_set_cookie_params([
        'lifetime' => $__lifetime,
        'path'     => $__basePath,
        'secure'   => request_is_https(),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

function trackPageView(?string $pageOverride = null): void {
    if (strpos($_SERVER['PHP_SELF'] ?? '', '/admin/') !== false) return;
    $ua = $_SERVER['HTTP_USER_AGENT'] ?? '';
    if (preg_match('/bot|crawl|spider|slurp|facebookexternalhit|Googlebot|bingbot/i', $ua)) return;

    // Anonymous visitor ID via cookie — only read/set after explicit cookie consent.
    $hasConsent = ($_COOKIE['alteredcore_consent'] ?? '') === '1';
    $visitorId  = '';
    if ($hasConsent) {
        $cookieName = '_acv';
        if (!empty($_COOKIE[$cookieName]) && is_string($_COOKIE[$cookieName])) {
            $visitorId = (string)preg_replace('/[^a-f0-9]/', '', $_COOKIE[$cookieName]);
            if (strlen($visitorId) !== 32) $visitorId = '';
        }
        if ($visitorId === '') {
            $visitorId = bin2hex(random_bytes(16));
            if (!headers_sent()) {
                $secure = request_is_https();
                setcookie($cookieName, $visitorId, [
                    'expires'  => time() + 365 * 86400,
                    'path'     => '/',
                    'secure'   => $secure,
                    'httponly' => true,
                    'samesite' => 'Lax',
                ]);
            }
        }
    }

    if ($pageOverride !== null && $pageOverride !== '') {
        $page = substr((string)preg_replace('/[^a-z0-9_-]/i', '', $pageOverride), 0, 100);
    } else {
        $page = basename($_SERVER['PHP_SELF'] ?? 'index', '.php');
    }
    if ($page === '') $page = 'index';
    try {
        $db = getDB();
        $db->prepare(q(
            "INSERT INTO {page_views} (page, date, views) VALUES (:p, CURDATE(), 1)
             ON DUPLICATE KEY UPDATE views = views + 1"
        ))->execute([':p' => $page]);
        if ($visitorId !== '') {
            $db->prepare(q(
                "INSERT IGNORE INTO {visitor_log} (visitor_id, date) VALUES (:v, CURDATE())"
            ))->execute([':v' => $visitorId]);
        }
    } catch (Exception $e) { /* tables may not exist yet */ }
}

/**
 * Localized maintenance title and message from site_settings with EN/FR defaults.
 *
 * @return array{title: string, text: string}
 */
function maintenanceContent(?string $uiLang = null): array {
    $lang  = $uiLang ?? getUiLang();
    $title = getSetting('maintenance_title_' . $lang)
          ?: ($lang === 'fr' ? 'Maintenance en cours' : 'Under Maintenance');
    $text  = getSetting('maintenance_text_' . $lang)
          ?: ($lang === 'fr'
              ? 'Le site est temporairement indisponible. Merci de revenir bientôt.'
              : 'The site is temporarily unavailable. Please come back soon.');
    return ['title' => $title, 'text' => $text];
}

/**
 * Enforce maintenance mode on standalone server-rendered PHP pages (503 + Retry-After).
 * Visitors with effective admin panel access bypass maintenance.
 */
function checkMaintenance(): void {
    if (getSetting('maintenance_enabled') !== '1') return;
    if (canViewAdminPanelEffective()) return;
    $lang     = getUiLang();
    $content  = maintenanceContent($lang);
    $title    = $content['title'];
    $text     = $content['text'];
    $siteName = getSiteName();
    $theme    = in_array($_COOKIE['ac_theme'] ?? '', ['light', 'dark'], true) ? $_COOKIE['ac_theme'] : 'light';
    http_response_code(503);
    header('Retry-After: 3600');
    header('Cache-Control: private, no-store, max-age=0');
    ?>
<!DOCTYPE html>
<html lang="<?= h($lang) ?>" data-theme="<?= h($theme) ?>">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title><?= h($title) ?> — <?= h($siteName) ?></title>
    <meta name="robots" content="noindex, nofollow">
    <script><?= dsDensityScript() ?></script>
    <script>(function(){try{var t=localStorage.getItem('acTheme');if(t==='dark'||t==='light')document.documentElement.setAttribute('data-theme',t);}catch(e){}}());</script>
    <?php foreach (dsDocumentStylesheets() as $_dsRel): ?>
    <link rel="stylesheet" href="<?= h(dsUrl($_dsRel)) ?>">
    <?php endforeach; ?>
</head>
<body>
    <main class="ac-page" style="padding-block: var(--ac-space-8); text-align: center;">
        <img src="<?= h(BASE_URL . '/assets/img/sadrobot.webp') ?>" alt="" style="max-width: 140px; margin: 0 auto var(--ac-space-4); display: block;" loading="lazy">
        <h1><?= h($title) ?></h1>
        <p style="color: var(--ac-color-text-muted); max-width: 36rem; margin: var(--ac-space-3) auto;"><?= nl2br(h($text)) ?></p>
        <p style="color: var(--ac-color-text-muted); font-size: var(--ac-font-size-small);"><?= h($siteName) ?></p>
    </main>
</body>
</html>
    <?php
    exit;
}

function validateImageUpload(array $file): ?string {
    if ($file['error'] !== UPLOAD_ERR_OK) {
        return 'Upload error (code ' . (int)$file['error'] . ').';
    }
    $maxSize = defined('UPLOAD_MAX_SIZE') ? UPLOAD_MAX_SIZE : 5 * 1024 * 1024;
    if ($file['size'] > $maxSize) {
        return 'Image too large (max ' . round($maxSize / (1024 * 1024)) . ' MB).';
    }
    $allowed = defined('UPLOAD_ALLOWED_MIME') ? UPLOAD_ALLOWED_MIME : ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    $finfo = finfo_open(FILEINFO_MIME_TYPE);
    $mime  = finfo_file($finfo, $file['tmp_name']);
    if (!in_array($mime, $allowed, true)) {
        return 'Unsupported format (JPG, PNG, WebP, GIF).';
    }
    return null;
}

function imageExtFromMime(string $tmpPath): string {
    static $map = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp', 'image/gif' => 'gif'];
    $finfo = finfo_open(FILEINFO_MIME_TYPE);
    $mime  = finfo_file($finfo, $tmpPath);
    return $map[$mime] ?? 'jpg';
}

function imageConvertToWebp(string $tmpPath, string $destDir, string $basename, int $maxWidth = 1400) {
    if (!function_exists('imagewebp')) return false;
    $finfo = finfo_open(FILEINFO_MIME_TYPE);
    $mime  = finfo_file($finfo, $tmpPath);
    if ($mime === 'image/jpeg')     $im = imagecreatefromjpeg($tmpPath);
    elseif ($mime === 'image/png')  $im = imagecreatefrompng($tmpPath);
    elseif ($mime === 'image/webp') $im = imagecreatefromwebp($tmpPath);
    elseif ($mime === 'image/gif')  $im = imagecreatefromgif($tmpPath);
    else return false;
    if (!$im) return false;
    $w = imagesx($im);
    $h = imagesy($im);
    if ($w > $maxWidth) {
        $newH  = (int)round($h * $maxWidth / $w);
        $newIm = imagecreatetruecolor($maxWidth, $newH);
        imagealphablending($newIm, false);
        imagesavealpha($newIm, true);
        imagefilledrectangle($newIm, 0, 0, $maxWidth - 1, $newH - 1,
            imagecolorallocatealpha($newIm, 0, 0, 0, 127));
        imagecopyresampled($newIm, $im, 0, 0, 0, 0, $maxWidth, $newH, $w, $h);
        $im = $newIm;
    }
    $filename = $basename . '.webp';
    $ok = imagewebp($im, $destDir . $filename, 85);
    return $ok ? $filename : false;
}

function validateSvgUpload(string $svg): bool {
    if ($svg === '' || strpos($svg, "\0") !== false) {
        return false;
    }
    $maxBytes = defined('UPLOAD_MAX_SIZE_SVG') ? (int)UPLOAD_MAX_SIZE_SVG : 2 * 1024 * 1024;
    if ($maxBytes > 0 && strlen($svg) > $maxBytes) {
        return false;
    }
    // Strip UTF-8 BOM if present.
    if (str_starts_with($svg, "\xEF\xBB\xBF")) {
        $svg = substr($svg, 3);
    }
    // Reject DTD declarations, XML entity definitions, and xml-stylesheet/custom PIs before parsing.
    if (preg_match('/<!\s*(?:DOCTYPE|ENTITY|ELEMENT|ATTLIST|NOTATION)\b/i', $svg) === 1) {
        return false;
    }
    if (!class_exists('DOMDocument')) {
        return false;
    }

    $prevErrors = libxml_use_internal_errors(true);
    libxml_clear_errors();
    $doc = new DOMDocument('1.0', 'UTF-8');
    $doc->resolveExternals = false;
    $doc->substituteEntities = false;
    $loaded = $doc->loadXML($svg, LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
    libxml_clear_errors();
    libxml_use_internal_errors($prevErrors);

    if (!$loaded || $doc->doctype !== null || !$doc->documentElement instanceof DOMElement) {
        return false;
    }

    $allowedNamespaces = [
        '',
        'http://www.w3.org/2000/svg',
        'http://www.w3.org/1999/xlink',
        'http://www.w3.org/XML/1998/namespace',
    ];
    $allowedTags = [
        'svg' => true, 'g' => true, 'defs' => true, 'symbol' => true,
        'title' => true, 'desc' => true, 'switch' => true, 'view' => true,
        'path' => true, 'circle' => true, 'ellipse' => true, 'rect' => true,
        'line' => true, 'polyline' => true, 'polygon' => true,
        'text' => true, 'tspan' => true, 'textpath' => true,
        'lineargradient' => true, 'radialgradient' => true, 'stop' => true,
        'pattern' => true, 'clippath' => true, 'mask' => true, 'marker' => true,
        'use' => true, 'image' => true,
        'filter' => true, 'fegaussianblur' => true, 'feoffset' => true,
        'feblend' => true, 'fecolormatrix' => true, 'fecomponenttransfer' => true,
        'fefuncr' => true, 'fefuncg' => true, 'fefuncb' => true, 'fefunca' => true,
        'fecomposite' => true, 'feconvolvematrix' => true, 'fediffuselighting' => true,
        'fedisplacementmap' => true, 'fedistantlight' => true, 'fedropshadow' => true,
        'feflood' => true, 'femerge' => true, 'femergenode' => true,
        'femorphology' => true, 'fepointlight' => true, 'fespecularlighting' => true,
        'fespotlight' => true, 'fetile' => true, 'feturbulence' => true,
    ];
    $uriAttrs = [
        'href' => true, 'src' => true, 'action' => true, 'formaction' => true,
        'from' => true, 'to' => true, 'values' => true, 'by' => true,
    ];
    $cssCheckAttrs = [
        'style' => true, 'fill' => true, 'stroke' => true, 'clip-path' => true,
        'mask' => true, 'filter' => true, 'marker-start' => true,
        'marker-mid' => true, 'marker-end' => true,
    ];
    $fragmentRe = '/^#[A-Za-z_][A-Za-z0-9_.:-]*$/';
    $safeRasterDataUriRe = '/^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+\/=\r\n\t ]+$/i';

    $root = $doc->documentElement;
    if (strtolower((string)$root->localName) !== 'svg') {
        return false;
    }
    $rootNs = (string)($root->namespaceURI ?? '');
    if ($rootNs !== '' && $rootNs !== 'http://www.w3.org/2000/svg') {
        return false;
    }

    $stack = [];
    foreach ($doc->childNodes as $topChild) {
        $stack[] = $topChild;
    }

    $isSafeCssValue = static function (string $val) use ($fragmentRe): bool {
        // Reject CSS backslash escapes that could obfuscate url()/javascript:/expression().
        if (strpos($val, '\\') !== false) {
            return false;
        }
        $compact = (string)preg_replace('/[\x00-\x20]+/', '', strtolower($val));
        if (preg_match('/(?:javascript:|vbscript:|data:|expression\(|@import|behavior:|-moz-binding)/i', $compact) === 1) {
            return false;
        }
        if (preg_match_all('/url\s*\(([^)]*)\)/i', $val, $urlMatches)) {
            foreach ($urlMatches[1] as $rawRef) {
                $ref = trim($rawRef, " \t\r\n\"'");
                if (preg_match($fragmentRe, $ref) !== 1) {
                    return false;
                }
            }
        }
        return true;
    };

    while ($stack !== []) {
        $node = array_pop($stack);
        $type = $node->nodeType;
        if ($type === XML_TEXT_NODE || $type === XML_CDATA_SECTION_NODE || $type === XML_COMMENT_NODE) {
            continue;
        }
        if ($type !== XML_ELEMENT_NODE || !$node instanceof DOMElement) {
            // Reject processing instructions (e.g. xml-stylesheet), entity refs, doctypes, notations.
            return false;
        }

        $ns = (string)($node->namespaceURI ?? '');
        if (!in_array($ns, $allowedNamespaces, true)) {
            return false;
        }
        $tag = strtolower((string)$node->localName);
        if (!isset($allowedTags[$tag])) {
            return false;
        }

        if ($node->hasAttributes()) {
            foreach ($node->attributes as $attr) {
                if (!$attr instanceof DOMAttr) {
                    return false;
                }
                $attrNs = (string)($attr->namespaceURI ?? '');
                if (!in_array($attrNs, $allowedNamespaces, true)) {
                    return false;
                }
                $attrName = strtolower((string)($attr->localName ?: $attr->name));
                if (str_starts_with($attrName, 'on') || $attrName === 'srcdoc' || $attrName === 'formaction') {
                    return false;
                }
                $attrVal = (string)$attr->value;
                $trimmed = trim((string)preg_replace('/[\x00-\x1F\x7F]+/', '', $attrVal));
                $compact = (string)preg_replace('/[\x00-\x20]+/', '', strtolower($trimmed));

                if ($attrName === 'href' || $attrName === 'src') {
                    if ($tag === 'image') {
                        if ($trimmed === '' || preg_match($safeRasterDataUriRe, $trimmed) !== 1) {
                            return false;
                        }
                    } else {
                        // <use>, <linearGradient>, <radialGradient>, <pattern>, <textPath>: same-document #id only.
                        if (preg_match($fragmentRe, $trimmed) !== 1) {
                            return false;
                        }
                    }
                    continue;
                }

                if (isset($uriAttrs[$attrName]) && preg_match('/^(?:javascript:|vbscript:|data:)/i', $compact) === 1) {
                    return false;
                }
                if (isset($cssCheckAttrs[$attrName]) && !$isSafeCssValue($attrVal)) {
                    return false;
                }
                if (preg_match('/(?:^|[\s:(,])(?:javascript|vbscript):/i', $compact) === 1) {
                    return false;
                }
                if (str_contains($compact, 'data:') && !($tag === 'image' && preg_match($safeRasterDataUriRe, $trimmed) === 1)) {
                    return false;
                }
            }
        }

        foreach ($node->childNodes as $child) {
            $stack[] = $child;
        }
    }

    return true;
}

function initLang(): void {
    if (session_status() === PHP_SESSION_NONE) session_start();

    // Validate the session first so stale session IDs neither read nor write DB preferences,
    // while a valid kc_remember/local_remember cookie restores $_SESSION['user_id'] in time.
    $userId     = kcCurrentUserId();
    $isLoggedIn = $userId > 0;

    // Explicit lang change via ?lang= (session-only on GET; DB persistence uses CSRF-protected POST /api/v1/site/lang or /account)
    if (isset($_GET['lang']) && in_array($_GET['lang'], ['en', 'fr', 'es', 'it', 'de'], true)) {
        $_SESSION['lang'] = $_GET['lang'];
        return;
    }

    if (isset($_SESSION['lang'])) return;

    // For logged-in users: load preference from DB (KC and local auth)
    if ($isLoggedIn) {
        try {
            $st = getDB()->prepare(q("SELECT lang_pref FROM {users} WHERE id = :id"));
            $st->execute([':id' => $userId]);
            $pref = $st->fetchColumn();
            if ($pref && in_array($pref, ['en', 'fr', 'es', 'it', 'de'], true)) {
                $_SESSION['lang'] = $pref;
                return;
            }
        } catch (Exception $e) { /* ignore */ }
    }

    // Fall back to browser language header (RFC 9110 q-weighted negotiation)
    $accept    = (string)($_SERVER['HTTP_ACCEPT_LANGUAGE'] ?? '');
    $supported = ['en', 'fr', 'es', 'it', 'de'];
    $bestLang  = DEFAULT_LANG;
    $bestQ     = -1.0;
    if ($accept !== '') {
        foreach (explode(',', $accept) as $part) {
            $part = trim($part);
            if ($part === '') continue;
            $pieces  = explode(';', $part);
            $primary = explode('-', strtolower(trim($pieces[0])))[0];
            $q       = 1.0;
            for ($i = 1, $n = count($pieces); $i < $n; $i++) {
                if (preg_match('/^\s*q\s*=\s*([0-9]+(?:\.[0-9]+)?)\s*$/i', $pieces[$i], $qm) === 1) {
                    $q = (float)$qm[1];
                    break;
                }
            }
            if ($q <= 0.0) continue;
            if (in_array($primary, $supported, true) && $q > $bestQ) {
                $bestQ    = $q;
                $bestLang = $primary;
            }
        }
    }
    $_SESSION['lang'] = $bestLang;
}

function getLang(): string {
    if (session_status() === PHP_SESSION_NONE) session_start();
    return $_SESSION['lang'] ?? DEFAULT_LANG;
}

// UI lang : falls back to 'en' for languages without translation files (es, it, de)
function getUiLang(): string {
    $lang = getLang();
    return in_array($lang, ['en', 'fr'], true) ? $lang : 'en';
}

function t(string $key): string {
    return $key;
}

function resolveUrlLang(string $url): string {
    $lang     = getLang();
    $fullMap  = ['en' => 'en-us', 'fr' => 'fr-fr', 'es' => 'es-es', 'it' => 'it-it', 'de' => 'de-de'];
    $langFull = isset($fullMap[$lang]) ? $fullMap[$lang] : 'en-us';
    $url = str_replace('{lang}',     $lang,                    $url);
    $url = str_replace('{LANG}',     strtoupper($lang),        $url);
    $url = str_replace('{langfull}', $langFull,                $url);
    $url = str_replace('{LANGFULL}', strtoupper($langFull),    $url);
    return $url;
}

// $lang: a page translated in more languages than the UI (es, it, de) passes getLang(); by default French or English.
function formatDate(string $date, ?string $lang = null): string {
    $own   = $lang !== null;
    $lang  = $lang ?? getLang();
    $ts    = $date !== '' ? strtotime($date) : false;
    if ($ts === false) {
        return '';
    }
    if ($lang === 'fr') {
        $months = ['janvier','février','mars','avril','mai','juin',
                   'juillet','août','septembre','octobre','novembre','décembre'];
        return date('j', $ts) . ' ' . $months[(int)date('n', $ts) - 1] . ' ' . date('Y', $ts);
    }
    if ($own && $lang === 'es') {
        $months = ['enero','febrero','marzo','abril','mayo','junio',
                   'julio','agosto','septiembre','octubre','noviembre','diciembre'];
        return date('j', $ts) . ' de ' . $months[(int)date('n', $ts) - 1] . ' de ' . date('Y', $ts);
    }
    if ($own && $lang === 'it') {
        $months = ['gennaio','febbraio','marzo','aprile','maggio','giugno',
                   'luglio','agosto','settembre','ottobre','novembre','dicembre'];
        return date('j', $ts) . ' ' . $months[(int)date('n', $ts) - 1] . ' ' . date('Y', $ts);
    }
    if ($own && $lang === 'de') {
        $months = ['Januar','Februar','März','April','Mai','Juni',
                   'Juli','August','September','Oktober','November','Dezember'];
        return date('j', $ts) . '. ' . $months[(int)date('n', $ts) - 1] . ' ' . date('Y', $ts);
    }
    return date('F j, Y', $ts);
}

function getNewsList(int $limit = 0, ?int $categoryId = null, int $offset = 0): array {
    $db   = getDB();
    $lang = getUiLang();

    $catN = $categoryId !== null ? " AND n.category_id = :cat_id_n" : "";
    $catR = $categoryId !== null ? " AND f.category_id = :cat_id_r" : "";
    $lim  = $limit > 0 ? " LIMIT :lim OFFSET :off" : "";

    $sql = "(SELECT n.id, n.slug, n.category_id,
                    n.title_{$lang} AS title, n.excerpt_{$lang} AS excerpt,
                    n.image, n.youtube_url, n.published_at, n.created_at,
                    c.name_{$lang} AS category_name, c.slug AS category_slug,
                    NULL AS rss_link, NULL AS source_name, 'native' AS source_type,
                    n.is_pinned
             FROM {news} n
             LEFT JOIN {news_categories} c ON n.category_id = c.id
             WHERE n.is_published = 1
               AND (n.published_at IS NULL OR n.published_at <= NOW())
               AND (c.is_hidden = 0 OR c.id IS NULL){$catN})
            UNION ALL
            (SELECT rc.id, NULL AS slug, f.category_id,
                    rc.title, rc.description AS excerpt,
                    rc.image, NULL AS youtube_url, rc.published_at, rc.fetched_at AS created_at,
                    c.name_{$lang} AS category_name, c.slug AS category_slug,
                    rc.link AS rss_link, f.name AS source_name, 'rss' AS source_type,
                    0 AS is_pinned
             FROM {rss_cache} rc
             JOIN {rss_feeds} f ON f.id = rc.feed_id AND f.is_visible = 1
             LEFT JOIN {news_categories} c ON c.id = f.category_id
             WHERE (rc.lang = '' OR rc.lang = :ui_lang)
               AND (c.is_hidden = 0 OR c.id IS NULL){$catR})
            ORDER BY is_pinned DESC, COALESCE(published_at, created_at) DESC{$lim}";

    try {
        $stmt = $db->prepare(q($sql));
        $stmt->bindValue(':ui_lang', $lang, PDO::PARAM_STR);
        if ($limit > 0) {
            $stmt->bindValue(':lim', $limit,  PDO::PARAM_INT);
            $stmt->bindValue(':off', $offset, PDO::PARAM_INT);
        }
        if ($categoryId !== null) {
            $stmt->bindValue(':cat_id_n', $categoryId, PDO::PARAM_INT);
            $stmt->bindValue(':cat_id_r', $categoryId, PDO::PARAM_INT);
        }
        $stmt->execute();
        return $stmt->fetchAll();
    } catch (\Exception $e) {
        // RSS tables may not exist — fall back to native news only
        return _getNewsListNative($lang, $limit, $categoryId, $offset);
    }
}

function _getNewsListNative(string $lang, int $limit, ?int $categoryId, int $offset): array {
    $db  = getDB();
    $sql = "SELECT n.id, n.slug, n.category_id,
                   n.title_{$lang} AS title, n.excerpt_{$lang} AS excerpt,
                   n.image, n.youtube_url, n.published_at, n.created_at,
                   c.name_{$lang} AS category_name, c.slug AS category_slug,
                   NULL AS rss_link, NULL AS source_name, 'native' AS source_type,
                   n.is_pinned
            FROM {news} n
            LEFT JOIN {news_categories} c ON n.category_id = c.id
            WHERE n.is_published = 1
              AND (n.published_at IS NULL OR n.published_at <= NOW())
              AND (c.is_hidden = 0 OR c.id IS NULL)";
    if ($categoryId !== null) $sql .= " AND n.category_id = :cat_id";
    $sql .= " ORDER BY n.is_pinned DESC, COALESCE(n.published_at, n.created_at) DESC";
    if ($limit > 0) $sql .= " LIMIT :lim OFFSET :off";

    $stmt = $db->prepare(q($sql));
    if ($limit > 0) {
        $stmt->bindValue(':lim', $limit,  PDO::PARAM_INT);
        $stmt->bindValue(':off', $offset, PDO::PARAM_INT);
    }
    if ($categoryId !== null) $stmt->bindValue(':cat_id', $categoryId, PDO::PARAM_INT);
    $stmt->execute();
    return $stmt->fetchAll();
}

function countNews(?int $categoryId = null): int {
    $db   = getDB();
    $catN = $categoryId !== null ? " AND n.category_id = :cat_id_n" : "";
    $catR = $categoryId !== null ? " AND f.category_id = :cat_id_r" : "";

    $sql = "SELECT COUNT(*) FROM (
                (SELECT 1 FROM {news} n
                 LEFT JOIN {news_categories} c ON n.category_id = c.id
                 WHERE n.is_published = 1
                   AND (n.published_at IS NULL OR n.published_at <= NOW())
                   AND (c.is_hidden = 0 OR c.id IS NULL){$catN})
                UNION ALL
                (SELECT 1 FROM {rss_cache} rc
                 JOIN {rss_feeds} f ON f.id = rc.feed_id AND f.is_visible = 1
                 LEFT JOIN {news_categories} c ON c.id = f.category_id
                 WHERE (rc.lang = '' OR rc.lang = :ui_lang)
                   AND (c.is_hidden = 0 OR c.id IS NULL){$catR})
            ) AS merged";

    try {
        $stmt = $db->prepare(q($sql));
        $stmt->bindValue(':ui_lang', getUiLang(), PDO::PARAM_STR);
        if ($categoryId !== null) {
            $stmt->bindValue(':cat_id_n', $categoryId, PDO::PARAM_INT);
            $stmt->bindValue(':cat_id_r', $categoryId, PDO::PARAM_INT);
        }
        $stmt->execute();
        return (int)$stmt->fetchColumn();
    } catch (\Exception $e) {
        $sql = "SELECT COUNT(*) FROM {news} n
                LEFT JOIN {news_categories} c ON n.category_id = c.id
                WHERE n.is_published = 1
                  AND (n.published_at IS NULL OR n.published_at <= NOW())
                  AND (c.is_hidden = 0 OR c.id IS NULL)";
        if ($categoryId !== null) $sql .= " AND n.category_id = :cat_id";
        $stmt = $db->prepare(q($sql));
        if ($categoryId !== null) $stmt->bindValue(':cat_id', $categoryId, PDO::PARAM_INT);
        $stmt->execute();
        return (int)$stmt->fetchColumn();
    }
}

function getNewsById(int $id, bool $publishedOnly = true): ?array {
    $db   = getDB();
    $lang = getUiLang();

    $sql  = "SELECT n.*, c.name_{$lang} AS category_name, c.slug AS category_slug
             FROM {news} n
             LEFT JOIN {news_categories} c ON n.category_id = c.id
             WHERE n.id = :id";
    if ($publishedOnly) {
        $sql .= " AND n.is_published = 1 AND (n.published_at IS NULL OR n.published_at <= NOW())"
              . " AND (c.is_hidden = 0 OR c.id IS NULL)";
    }

    $stmt = $db->prepare(q($sql));
    $stmt->execute([':id' => $id]);
    $row = $stmt->fetch();
    return $row ?: null;
}

function youtubeVideoId(string $url): ?string {
    $url = trim($url);
    if (preg_match('/[?&]v=([a-zA-Z0-9_-]{11})/', $url, $m)) return $m[1];
    if (preg_match('#youtu\.be/([a-zA-Z0-9_-]{11})#', $url, $m)) return $m[1];
    if (preg_match('#youtube\.com/embed/([a-zA-Z0-9_-]{11})#', $url, $m)) return $m[1];
    return null;
}

function youtubeEmbedUrl(string $url): ?string {
    $id = youtubeVideoId($url);
    if (!$id) return null;
    return 'https://www.youtube.com/embed/' . $id
         . '?autoplay=1&mute=1&controls=0&loop=1&playlist=' . $id . '&rel=0&modestbranding=1';
}

function slugify(string $text): string {
    // TRANSLIT converts accented chars before stripping (é→e, ç→c, œ→oe…)
    $text = iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $text);
    $text = strtolower(trim($text));
    $text = preg_replace('/[^a-z0-9]+/', '-', $text);
    $text = trim($text, '-');
    return $text !== '' ? $text : 'article';
}

function newsUrl(array $news): string {
    if (!empty($news['slug'])) {
        return BASE_URL . '/pages/news-detail?slug=' . rawurlencode((string)$news['slug']);
    }
    return BASE_URL . '/pages/news-detail?id=' . (int)$news['id'];
}

function getNewsBySlug(string $slug, bool $publishedOnly = true): ?array {
    $db   = getDB();
    $lang = getUiLang();
    $sql  = "SELECT n.*, c.name_{$lang} AS category_name, c.slug AS category_slug
             FROM {news} n
             LEFT JOIN {news_categories} c ON n.category_id = c.id
             WHERE n.slug = :slug";
    if ($publishedOnly) {
        $sql .= " AND n.is_published = 1 AND (n.published_at IS NULL OR n.published_at <= NOW())"
              . " AND (c.is_hidden = 0 OR c.id IS NULL)";
    }
    $stmt = $db->prepare(q($sql));
    $stmt->execute([':slug' => $slug]);
    $row = $stmt->fetch();
    return $row ?: null;
}

function getCategories(): array {
    $db   = getDB();
    $lang = getUiLang();
    $stmt = $db->query(q("SELECT id, name_{$lang} AS name, slug FROM {news_categories} WHERE is_hidden = 0 ORDER BY sort_order, name_{$lang}"));
    return $stmt->fetchAll();
}

function getProjectCategories(): array {
    $db   = getDB();
    $lang = getUiLang();
    $stmt = $db->query(q("SELECT id, name_{$lang} AS name, slug FROM {project_categories} WHERE is_hidden = 0 ORDER BY sort_order, name_{$lang}"));
    return $stmt->fetchAll();
}

function h(string $str): string {
    return htmlspecialchars($str, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8', false);
}

/**
 * Validate a local super-admin (`$_SESSION['admin_logged_in']`) session against
 * cross-installation `ac_global_logout`, `kc_force_logout_at`, and `{users}` DB state
 * (row exists, `is_admin = 1`, `admin_password_hash` non-null, optional `admin_pw_fp`).
 * Memoized per request; invalidated sessions are cleared immediately.
 */
function adminSessionIsValid(?callable $dbProvider = null, ?callable $settingReader = null, bool $resetCache = false): bool {
    static $cache = [];
    if ($resetCache) {
        $cache = [];
    }
    if (session_status() === PHP_SESSION_NONE && !headers_sent() && empty($_SESSION)) {
        session_start();
    }
    if (empty($_SESSION['admin_logged_in'])) {
        return false;
    }

    $loggedInAt = (int)($_SESSION['admin_logged_in_at'] ?? $_SESSION['local_logged_in_at'] ?? 0);
    if (!globalLogoutSessionIsValid()) {
        clearAuthSession();
        return false;
    }
    $globalLogoutAt = is_scalar($_COOKIE['ac_global_logout'] ?? null) ? (int)$_COOKIE['ac_global_logout'] : 0;
    if ($globalLogoutAt > 0 && $loggedInAt <= $globalLogoutAt) {
        clearAuthSession();
        return false;
    }

    $hasDefaultDb = defined('DB_HOST') && (string)DB_HOST !== '' && function_exists('getDB');
    if ($settingReader !== null) {
        $rawForceAt = (string)$settingReader('kc_force_logout_at', '');
    } elseif ($hasDefaultDb) {
        $rawForceAt = getSetting('kc_force_logout_at', '');
    } else {
        $rawForceAt = '';
    }
    $forceAt = AuthSessionManager::parseTimestampSetting($rawForceAt);
    if ($forceAt > 0 && $loggedInAt <= $forceAt) {
        clearAuthSession();
        return false;
    }

    // Preserve compatibility with DB-less unit tests mocking $_SESSION['admin_logged_in'].
    if ($dbProvider === null && !$hasDefaultDb) {
        return true;
    }

    $userId = (int)($_SESSION['user_id'] ?? 0);
    $adminUsername = is_string($_SESSION['admin_username'] ?? null) ? trim($_SESSION['admin_username']) : '';
    $pwFp = is_string($_SESSION['admin_pw_fp'] ?? null) ? $_SESSION['admin_pw_fp'] : '';
    if ($userId <= 0 && $adminUsername === '') {
        clearAuthSession();
        return false;
    }

    $cacheKey = $userId . '|' . $adminUsername . '|' . $loggedInAt . '|' . $pwFp;
    if ($dbProvider === null && array_key_exists($cacheKey, $cache)) {
        return $cache[$cacheKey];
    }

    try {
        $db = $dbProvider !== null ? $dbProvider() : getDB();
        if (!$db) {
            return false;
        }
        if ($userId > 0) {
            $stmt = $db->prepare(q("SELECT is_admin, admin_password_hash FROM {users} WHERE id = :id LIMIT 1"));
            $stmt->execute([':id' => $userId]);
        } else {
            $stmt = $db->prepare(q("SELECT is_admin, admin_password_hash FROM {users} WHERE admin_username = :u LIMIT 1"));
            $stmt->execute([':u' => $adminUsername]);
        }
        $row = $stmt->fetch();
    } catch (Throwable $e) {
        error_log('[admin-session] DB validation failed: ' . $e->getMessage());
        return false;
    }

    $hash = is_array($row) && is_string($row['admin_password_hash'] ?? null) ? $row['admin_password_hash'] : '';
    $valid = is_array($row)
        && (int)($row['is_admin'] ?? 0) === 1
        && $hash !== ''
        && ($pwFp === '' || hash_equals(substr(hash('sha256', $hash), 0, 16), $pwFp));

    if (!$valid) {
        clearAuthSession();
    }
    if ($dbProvider === null) {
        $cache[$cacheKey] = $valid;
    }
    return $valid;
}

function requireAdmin(): void {
    if (session_status() === PHP_SESSION_NONE) session_start();
    if (adminSessionIsValid()) return;
    if (kcCurrentUserId() > 0) {
        $g = adminGetRealUserGroup();
        if ($g && $g['can_access_admin']) return; // no group = no admin access
    }
    header('Location: ' . BASE_URL . '/admin/login');
    exit;
}

// group / permission helpers

/**
 * Liste toutes les sections admin disponibles pour la gestion des droits (admin/group-edit.php).
 *
 * Pour ajouter une nouvelle section admin :
 *   1. Créer la page  admin/ma-section.php  (avec $adminSection = 'ma-section')
 *   2. Ajouter la clé ici :  'ma-section' => 'Mon Label'
 *   3. Dans admin/includes/header.php, conditionner le lien nav avec adminHasSection('ma-section')
 *   4. Dans admin/group-edit.php, la section apparaît automatiquement dans le formulaire
 *      — aucune modif nécessaire côté formulaire.
 *
 * La clé (ex: 'ma-section') est stockée en base dans group_permissions.section.
 * Ne jamais renommer une clé existante sans migrer les données en base.
 */
function adminSections(): array {
    return [
        'dashboard'   => 'Dashboard',
        'news'        => 'News',
        'categories'  => 'News Categories',
        'rss'         => 'RSS Feeds',
        'banner'      => 'Banner',
        'announcement' => 'Announcement',
        'logo'        => 'Logo',
        'footer'      => 'Footer',
        'privacy'     => 'Privacy',
        'shortcodes'  => 'Shortcodes',
        'nav'         => 'Navigation',
        'sidebar'     => 'Sidebar',
        'user-menu'   => 'User Menu',
        'users'       => 'Users',
        'groups'      => 'Groups',
        'maintenance'  => 'Maintenance',
        'settings'     => 'Settings',
        'projects'           => 'Projects',
        'project-categories' => 'Project Categories',
        'community-builders' => 'Community Builders',
        'homepage'     => 'Homepage',
        'pages'        => 'Pages',
        'media'        => 'Media Library',
        'features'     => 'Features',
    ];
}

function adminAllSectionKeys(): array {
    return array_values(array_unique(array_merge(
        array_keys(adminSections()),
        array_column(featureAdminSections(), 'section')
    )));
}

function _adminSectionState(?string $set = null): string {
    static $s = '';
    if ($set !== null) {
        $s = $set;
    }
    return $s;
}

function adminSetSection(string $section): void {
    _adminSectionState($section);
}

function adminCurrentSection(): string {
    return _adminSectionState();
}

function adminNormalizeGroupRow(array $row): array {
    $row['sections']         = $row['sections'] ? explode(',', $row['sections']) : [];
    $row['can_access_admin'] = (bool)$row['can_access_admin'];
    $row['can_delete']       = (bool)$row['can_delete'];
    $row['can_publish']      = (bool)($row['can_publish']      ?? false);
    $row['can_create']       = (bool)($row['can_create']       ?? true);
    $row['can_edit']         = (bool)($row['can_edit']         ?? true);
    $row['can_readonly_all'] = (bool)($row['can_readonly_all'] ?? false);
    $row['can_preview']      = (bool)($row['can_preview']      ?? false);
    return $row;
}

function adminGetRealUserGroup(): ?array {
    static $cache = [];
    if (session_status() === PHP_SESSION_NONE) session_start();
    if (!kcIsLoggedIn()) return null;
    $userId = kcCurrentUserId();
    if (!$userId) return null;
    if (array_key_exists($userId, $cache)) return $cache[$userId];
    try {
        $stmt = getDB()->prepare(q(
            "SELECT g.id, g.name, g.slug, g.color, g.icon, g.can_access_admin, g.can_delete, g.can_publish, g.can_create, g.can_edit, g.can_readonly_all, g.can_preview,
                    GROUP_CONCAT(p.section SEPARATOR ',') AS sections
             FROM {users} u
             JOIN {user_groups} g ON g.id = u.group_id
             LEFT JOIN {group_permissions} p ON p.group_id = g.id
             WHERE u.id = :uid
             GROUP BY g.id"
        ));
        $stmt->execute([':uid' => $userId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        $cache[$userId] = $row ? adminNormalizeGroupRow($row) : null;
        return $cache[$userId];
    } catch (Exception $e) {
        return null;
    }
}

function canPreviewGroups(): bool {
    if (session_status() === PHP_SESSION_NONE) session_start();
    if (adminSessionIsValid()) return true;
    $g = adminGetRealUserGroup();
    return $g !== null && !empty($g['can_preview']);
}

function saIsPreviewingGroup(): bool {
    if (session_status() === PHP_SESSION_NONE) session_start();
    return canPreviewGroups() && !empty($_SESSION['sa_preview_group_id']);
}

/**
 * Intersect a previewed group with the caller's real group so a non-super-admin
 * with `can_preview` can never escalate permissions or sections via preview.
 */
function adminClampPreviewGroup(array $previewed, array $real): array {
    foreach ([
        'can_access_admin',
        'can_delete',
        'can_publish',
        'can_create',
        'can_edit',
        'can_readonly_all',
        'can_preview',
    ] as $cap) {
        $previewed[$cap] = !empty($previewed[$cap]) && !empty($real[$cap]);
    }
    $previewed['sections'] = array_values(array_intersect(
        (array)($previewed['sections'] ?? []),
        (array)($real['sections'] ?? [])
    ));
    return $previewed;
}

function adminGetUserGroup(): ?array {
    static $previewCache = [];
    if (session_status() === PHP_SESSION_NONE) session_start();
    $isSuperAdmin = adminSessionIsValid();
    if (!$isSuperAdmin && !kcIsLoggedIn()) return null;
    if (saIsPreviewingGroup()) {
        $gid = (int)$_SESSION['sa_preview_group_id'];
        if (!array_key_exists($gid, $previewCache)) {
            try {
                $stmt = getDB()->prepare(q(
                    "SELECT g.id, g.name, g.slug, g.color, g.icon, g.can_access_admin, g.can_delete, g.can_publish, g.can_create, g.can_edit, g.can_readonly_all, g.can_preview,
                            GROUP_CONCAT(p.section SEPARATOR ',') AS sections
                     FROM {user_groups} g
                     LEFT JOIN {group_permissions} p ON p.group_id = g.id
                     WHERE g.id = :gid
                     GROUP BY g.id"
                ));
                $stmt->execute([':gid' => $gid]);
                $row = $stmt->fetch(PDO::FETCH_ASSOC);
                $previewCache[$gid] = $row ? adminNormalizeGroupRow($row) : null;
            } catch (Exception $e) {
                return null;
            }
        }
        $previewed = $previewCache[$gid];
        if ($previewed === null) {
            return null;
        }
        if ($isSuperAdmin) {
            return $previewed;
        }
        $real = adminGetRealUserGroup();
        return $real ? adminClampPreviewGroup($previewed, $real) : null;
    }
    return adminGetRealUserGroup();
}

function adminCanDelete(): bool {
    if (session_status() === PHP_SESSION_NONE) session_start();
    if (adminSessionIsValid() && !saIsPreviewingGroup()) return true;
    $g = adminGetUserGroup();
    if (!$g || empty($g['can_access_admin'])) return false;
    $sec = adminCurrentSection();
    if ($sec === '' || !in_array($sec, $g['sections'], true)) return false;
    return (bool)($g['can_delete'] ?? false);
}

function adminCanPublish(): bool {
    if (session_status() === PHP_SESSION_NONE) session_start();
    if (adminSessionIsValid() && !saIsPreviewingGroup()) return true;
    $g = adminGetUserGroup();
    if (!$g || empty($g['can_access_admin'])) return false;
    $sec = adminCurrentSection();
    if ($sec === '' || !in_array($sec, $g['sections'], true)) return false;
    return (bool)($g['can_publish'] ?? false);
}

function adminCanCreate(): bool {
    if (session_status() === PHP_SESSION_NONE) session_start();
    if (adminSessionIsValid() && !saIsPreviewingGroup()) return true;
    $g = adminGetUserGroup();
    if (!$g || empty($g['can_access_admin'])) return false;
    $sec = adminCurrentSection();
    if ($sec === '' || !in_array($sec, $g['sections'], true)) return false;
    return (bool)($g['can_create'] ?? true);
}

function adminCanEdit(): bool {
    if (session_status() === PHP_SESSION_NONE) session_start();
    if (adminSessionIsValid() && !saIsPreviewingGroup()) return true;
    $g = adminGetUserGroup();
    if (!$g || empty($g['can_access_admin'])) return false;
    $sec = adminCurrentSection();
    if ($sec === '' || !in_array($sec, $g['sections'], true)) return false;
    return (bool)($g['can_edit'] ?? true);
}

function adminHasSection(string $section): bool {
    if (session_status() === PHP_SESSION_NONE) session_start();
    if (adminSessionIsValid() && !saIsPreviewingGroup()) return true;
    $g = adminGetUserGroup();
    if (!$g) return false; // no group assigned = no admin access
    if (!$g['can_access_admin']) return false;
    if ($g['can_readonly_all']) return true;
    return in_array($section, $g['sections'], true);
}

function canViewAdminPanel(): bool {
    if (session_status() === PHP_SESSION_NONE) session_start();
    if (adminSessionIsValid()) return true;
    if (kcCurrentUserId() > 0) {
        $g = adminGetRealUserGroup();
        if ($g) return $g['can_access_admin'];
        return false; // no group assigned = no admin access
    }
    return false;
}

/**
 * Effective admin panel access for public-site visibility and maintenance bypasses.
 * Respects SA / authorized group "View as..." preview: returns false when previewing
 * a group without `can_access_admin`.
 */
function canViewAdminPanelEffective(): bool {
    if (session_status() === PHP_SESSION_NONE) session_start();
    if (saIsPreviewingGroup()) {
        $g = adminGetUserGroup();
        return $g !== null && !empty($g['can_access_admin']);
    }
    return canViewAdminPanel();
}

function isAdminUser(): bool {
    static $cache = [];
    if (session_status() === PHP_SESSION_NONE) session_start();
    if (adminSessionIsValid()) return true;
    $userId = kcCurrentUserId();
    if ($userId > 0) {
        if (array_key_exists($userId, $cache)) return $cache[$userId];
        try {
            $stmt = getDB()->prepare(q("SELECT is_admin FROM {users} WHERE id = :id"));
            $stmt->execute([':id' => $userId]);
            $val = (bool)$stmt->fetchColumn();
            $cache[$userId] = $val;
            return $val;
        } catch (Exception $e) {}
    }
    return false;
}

/**
 * Safely extract a scalar string value from untrusted request data (returns $default for arrays/objects/null).
 *
 * @param mixed $value
 */
function acScalarStr($value, string $default = ''): string {
    return is_string($value) ? $value : (is_int($value) || is_float($value) ? (string)$value : $default);
}

function redirect(string $url): void {
    while (ob_get_level() > 0) ob_end_clean();
    header('Location: ' . $url);
    exit;
}

function flash(string $msg, string $type = 'success'): void {
    if (session_status() === PHP_SESSION_NONE) session_start();
    $_SESSION['flash'] = ['msg' => $msg, 'type' => $type];
}

function getFlash(): ?array {
    if (session_status() === PHP_SESSION_NONE) session_start();
    if (isset($_SESSION['flash'])) {
        $f = $_SESSION['flash'];
        unset($_SESSION['flash']);
        return $f;
    }
    return null;
}

function csrfToken(): string {
    if (session_status() === PHP_SESSION_NONE) session_start();
    if (empty($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf_token'];
}

function csrfValid(?string $token): bool {
    if (session_status() === PHP_SESSION_NONE) session_start();
    return !empty($_SESSION['csrf_token']) && !empty($token) && hash_equals($_SESSION['csrf_token'], $token);
}

// session helpers (thin procedural facades over AuthSessionManager)

function clearAuthSession(): void {
    AuthSessionManager::default()->clearAuthSession();
}

// cross-installation logout
// 'ac_global_logout' is set at path '/' so all installs on the same domain share
// it. Its value is the Unix timestamp of the last logout. Any session whose
// logged_in_at predates that timestamp is immediately invalidated.

function globalLogoutSessionIsValid(): bool {
    return AuthSessionManager::default()->globalLogoutSessionIsValid();
}

// keycloak authentication

function kcIsLoggedIn(): bool {
    return AuthSessionManager::default()->isLoggedIn();
}

function kcCurrentUserId(): int {
    return AuthSessionManager::default()->currentUserId();
}

function kcUser(): array {
    return AuthSessionManager::default()->currentUser();
}

/**
 * Silent sign-in on arrival (Keycloak mode): when the visitor is not signed in here, send the page
 * through Keycloak with prompt=none (auth/keycloak-login?silent=1). A Keycloak session still open
 * signs them in and comes back to the page; otherwise Keycloak answers login_required at once and the
 * callback comes back to the page as a guest. Called by includes/header.php before any output.
 *
 * Only for a browser's top-level page load (Sec-Fetch-Dest: document; no bot, iframe, prefetch, fetch or form
 * post), only when the browser already sent the session cookie (cookies work: the state check of the
 * callback needs them), and at most once per KC_SILENT_SSO_TTL seconds (cookie ac_sso_checked).
 */
function kcSilentSsoRedirect(): void {
    if (!defined('KC_URL') || KC_URL === '') return;
    $ttl = defined('KC_SILENT_SSO_TTL') ? (int)KC_SILENT_SSO_TTL : 3600;
    if ($ttl <= 0 || headers_sent()) return;
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') return;
    if (($_SERVER['HTTP_SEC_FETCH_DEST'] ?? '') !== 'document' || ($_SERVER['HTTP_SEC_FETCH_MODE'] ?? '') !== 'navigate') return;
    if (!empty($_SERVER['HTTP_SEC_PURPOSE']) || !empty($_SERVER['HTTP_PURPOSE'])) return; // prefetch / prerender
    if (!empty($_COOKIE['ac_sso_checked']) || empty($_COOKIE[session_name()])) return;
    if (adminSessionIsValid()) return;
    if (kcIsLoggedIn()) return;

    setcookie('ac_sso_checked', '1', [
        'expires'  => time() + $ttl,
        'path'     => '/',
        'secure'   => request_is_https(),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    $return = (string)($_SERVER['REQUEST_URI'] ?? (BASE_URL . '/'));
    header('Location: ' . BASE_URL . '/auth/keycloak-login?silent=1&return=' . rawurlencode($return), true, 302);
    header('Cache-Control: no-store');
    exit;
}

function loginRequired(): void {
    if (!kcIsLoggedIn()) {
        redirect(BASE_URL . '/pages/login');
    }
}

// local authentication

function localRestoreSession(): bool {
    return AuthSessionManager::default()->restoreLocalSession();
}

function assetUrl(string $path): string {
    if (empty($path)) return '';
    if (strpos($path, 'http://') === 0 || strpos($path, 'https://') === 0) return $path;
    return BASE_URL . '/' . ltrim($path, '/');
}

function &_siteSettingsCache(): ?array {
    static $cache = null;
    return $cache;
}

function getSetting(string $key, string $default = ''): string {
    $cache =& _siteSettingsCache();
    if ($cache === null) {
        try {
            $rows  = getDB()->query(q("SELECT `key`, `value` FROM {site_settings}"))->fetchAll();
            $cache = array_column($rows, 'value', 'key');
        } catch (Exception $e) {
            $cache = [];
        }
    }
    return isset($cache[$key]) ? (string)$cache[$key] : $default;
}

function saveSetting(string $key, ?string $value): void {
    getDB()->prepare(q(
        "INSERT INTO {site_settings} (`key`, `value`) VALUES (:k, :v)
         ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)"
    ))->execute([':k' => $key, ':v' => $value]);
    $cache =& _siteSettingsCache();
    if (is_array($cache)) {
        $cache[$key] = (string)$value;
    }
}

function getFooterLinks(): array {
    $lang = getUiLang();
    try {
        $rows = getDB()->query(q(
            "SELECT id, label_{$lang} AS label, url, icon, column_num FROM {footer_links} ORDER BY sort_order, id"
        ))->fetchAll();
        foreach ($rows as &$row) {
            $row['url'] = resolveUrlLang((string)$row['url']);
            $u = $row['url'];
            if (
                $u !== ''
                && $u[0] !== '#'
                && !preg_match('#^(?:https?://|mailto:|//)#i', $u)
                && (BASE_URL === '' || ($u !== BASE_URL && strpos($u, BASE_URL . '/') !== 0))
            ) {
                $row['url'] = BASE_URL . '/' . ltrim($u, '/');
            }
        }
        unset($row);
        return $rows;
    } catch (Exception $e) {
        return [];
    }
}

function getSiteName(): string {
    $name = getSetting('site_name');
    return $name !== '' ? $name : SITE_NAME;
}

function getAnnouncement(string $lang): ?array {
    try {
        $row = getDB()->query(q("SELECT * FROM {announcements} WHERE is_active = 1 LIMIT 1"))->fetch();
    } catch (Exception $e) {
        return null;
    }
    if (!$row) return null;
    $title     = ($row['title_' . $lang] ?? '') ?: ($row['title_en'] ?? '');
    $text      = ($row['text_'  . $lang] ?? '') ?: ($row['text_en']  ?? '');
    $linkLabel = ($row['link_label_' . $lang] ?? '') ?: ($row['link_label_en'] ?? '');
    if ($title === '' && $text === '') return null;
    return [
        'title'       => $title,
        'text'        => $text,
        'color'       => $row['color']       ?: 'info',
        'icon'        => $row['icon']        ?: '',
        'link_url'    => $row['link_url']    ?? '',
        'link_target' => $row['link_target'] ?? '_self',
        'link_label'  => $linkLabel,
    ];
}

function getBanner(): array {
    $lang = getUiLang();
    try {
        $row = getDB()->query(q("SELECT * FROM {banner} WHERE id = 1"))->fetch();
    } catch (Exception $e) {
        $row = null;
    }
    $_heroTitle    = $lang === 'fr' ? 'Explorez l\'inattendu'                                     : 'Explore the Unexpected';
    $_heroSubtitle = $lang === 'fr' ? 'Un jeu de cartes unique où chaque aventure est différente.' : 'A unique trading card game where no two journeys are the same.';
    $_heroCta      = $lang === 'fr' ? 'Découvrir Altered'                                         : 'Discover Altered';
    if (!$row) {
        return [
            'title'     => $_heroTitle,
            'subtitle'  => $_heroSubtitle,
            'btn_label' => $_heroCta,
            'btn_url'   => BASE_URL . '/pages/discover',
            'bg_image'  => null,
            'raw'       => [],
        ];
    }
    return [
        'title'     => $row['title_'     . $lang] ?: $_heroTitle,
        'subtitle'  => $row['subtitle_'  . $lang] ?: $_heroSubtitle,
        'btn_label' => $row['btn_label_' . $lang] ?: $_heroCta,
        'btn_url'   => $row['btn_url']
                          ? (preg_match('#^https?://#i', $row['btn_url'])
                                ? resolveUrlLang($row['btn_url'])
                                : BASE_URL . '/' . ltrim(resolveUrlLang($row['btn_url']), '/'))
                          : BASE_URL . '/pages/discover',
        'bg_image'  => $row['bg_image'],
        'raw'       => $row,
    ];
}

function getNavItems(): array {
    $lang = getUiLang();
    // Newest schema first; older queries are fallbacks for live DBs with pending migrations
    $queries = [
        "SELECT id, parent_id, label_{$lang} AS label, description_{$lang} AS description, url, icon, is_iframe, is_blank, is_fullwidth, hide_label, is_sidebar_toggle, is_separator, is_section_header
         FROM {nav_items} WHERE is_visible = 1 ORDER BY sort_order, id",
        "SELECT id, parent_id, label_{$lang} AS label, '' AS description, url, icon, is_iframe, is_blank, is_fullwidth, hide_label, is_sidebar_toggle, is_separator, is_section_header
         FROM {nav_items} WHERE is_visible = 1 ORDER BY sort_order, id",
        "SELECT id, parent_id, label_{$lang} AS label, '' AS description, url, icon, is_iframe,
                0 AS is_blank, 0 AS is_fullwidth, 0 AS hide_label, 0 AS is_sidebar_toggle,
                0 AS is_separator, 0 AS is_section_header
         FROM {nav_items} WHERE is_visible = 1 ORDER BY sort_order, id",
    ];
    $rows = null;
    foreach ($queries as $sql) {
        try {
            $rows = getDB()->query(q($sql))->fetchAll();
            break;
        } catch (Exception $e) {
            // try the next, older schema
        }
    }
    if ($rows === null) return [];
    $children = [];
    $parents  = [];
    foreach ($rows as $row) {
        if ($row['parent_id']) {
            $children[(int)$row['parent_id']][] = $row;
        } else {
            $parents[] = $row;
        }
    }
    foreach ($parents as &$p) {
        $p['children'] = $children[(int)$p['id']] ?? [];
    }
    return $parents;
}

function getSidebarItems(): array {
    $lang = getUiLang();
    try {
        return getDB()->query(q(
            "SELECT id, label_{$lang} AS label, url, icon, is_separator, is_section_header, is_blank
             FROM {sidebar_items} WHERE is_visible = 1 ORDER BY sort_order, id"
        ))->fetchAll();
    } catch (Exception $e) {
        return [];
    }
}

function acUserMenuHasAdminOnlyColumn(PDO $db): bool {
    static $cache = [];
    $key = spl_object_id($db);
    if (!array_key_exists($key, $cache)) {
        try {
            $stmt = $db->query(q("SHOW COLUMNS FROM {user_menu_items} LIKE 'admin_only'"));
            $cache[$key] = $stmt !== false && $stmt->fetch() !== false;
        } catch (Exception $e) {
            $cache[$key] = false;
        }
    }
    return $cache[$key];
}

function getUserMenuItems(): array {
    $lang = getUiLang();
    $queries = [
        "SELECT id, type, system_key, COALESCE(NULLIF(label_{$lang}, ''), label_en, '') AS label, url, icon, is_visible, admin_only
         FROM {user_menu_items} ORDER BY sort_order, id",
        "SELECT id, type, system_key, COALESCE(NULLIF(label_{$lang}, ''), label_en, '') AS label, url, icon, is_visible, 0 AS admin_only
         FROM {user_menu_items} ORDER BY sort_order, id",
        "SELECT id, type, system_key, COALESCE(NULLIF(label_{$lang}, ''), label_en, '') AS label, url, icon, 1 AS is_visible, 0 AS admin_only
         FROM {user_menu_items} ORDER BY sort_order, id",
    ];
    foreach ($queries as $sql) {
        try {
            $rows = getDB()->query(q($sql))->fetchAll();
            return acFinalizeUserMenuRows($rows, $lang);
        } catch (Exception $e) {
            // Try older schema fallback
        }
    }
    return acDefaultUserMenuItems($lang);
}
require_once __DIR__ . '/func.keycloak.php';
require_once __DIR__ . '/features.php';
require_once __DIR__ . '/frontier.php';
require_once __DIR__ . '/api.php';
require_once __DIR__ . '/spa-shell.php';
require_once __DIR__ . '/../design-system/php/ui.php';
