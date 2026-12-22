<?php
/**
 * HTML content sanitization — applied to rich-text fields before saving (ADM-006).
 *
 * Uses a zero-dependency DOMDocument allowlist sanitizer preserving legitimate
 * TinyMCE / CMS markup and `[shortcodes]`, stripping dangerous tags/attributes/URIs,
 * and filtering inline `style="..."` declarations (including `$INLINE_STYLE_STRIP`).
 */

// rules

/**
 * Inline style properties to strip when their value matches the regex fragment.
 * Format: 'css-property' => 'unanchored PCRE fragment WITHOUT outer delimiters'
 *
 * Add a new line here to strip another property/value combination.
 */
$INLINE_STYLE_STRIP = [

    // Black text color injected by copy-paste from Google Docs / Word.
    // Breaks dark theme (hardcoded black on dark background = invisible text).
    'color' => '#000(?:000)?|black|rgb\(\s*0\s*,\s*0\s*,\s*0\s*\)',

    // White background injected by copy-paste — breaks dark theme backgrounds.
    // 'background-color' => '#fff(?:fff)?|white|rgb\(\s*255\s*,\s*255\s*,\s*255\s*\)',

    // Explicit font-family from copy-paste — overrides site font stack.
    // 'font-family' => '.+',

];

// internal helpers

/**
 * Normalize a rule pattern in `$INLINE_STYLE_STRIP` (tolerates accidental `/.../i` delimiters).
 */
function _acNormalizeStyleRulePattern(string $pattern): string {
    if (preg_match('#^/(.+)/[imsuxADSUXJ]*$#s', $pattern, $m)) {
        return $m[1];
    }
    return $pattern;
}

/**
 * Decode CSS backslash escapes (e.g. `\6a ` -> `j`) for dangerous-keyword detection.
 */
function _acDecodeCssEscapes(string $css): string {
    $decoded = preg_replace_callback('/\\\\([0-9a-fA-F]{1,6})\s?/', static function (array $m): string {
        $cp = (int)hexdec($m[1]);
        if ($cp <= 0 || $cp > 0x10FFFF) {
            return '';
        }
        return function_exists('mb_chr') ? (mb_chr($cp, 'UTF-8') ?: '') : ($cp < 128 ? chr($cp) : '');
    }, $css);
    $decoded = $decoded ?? $css;
    return preg_replace('/\\\\([^\r\n\f0-9a-fA-F])/', '$1', $decoded) ?? $decoded;
}

/**
 * Sanitize an inline CSS `style` attribute value.
 * Removes dangerous constructs (`expression()`, `url(javascript:)`, `-moz-binding`,
 * `@import`, `behavior`, non-safe `url()`) and applies `$INLINE_STYLE_STRIP`.
 */
function _acSanitizeInlineStyle(string $rawStyle): string {
    global $INLINE_STYLE_STRIP;

    // Strip CSS comments and NUL bytes first.
    $clean = str_replace("\0", '', $rawStyle);
    $clean = preg_replace('#/\*.*?\*/#s', '', $clean) ?? '';

    $rules = is_array($INLINE_STYLE_STRIP) ? $INLINE_STYLE_STRIP : [];
    $kept  = [];

    foreach (explode(';', $clean) as $decl) {
        $decl = trim($decl);
        if ($decl === '' || strpos($decl, ':') === false) {
            continue;
        }
        [$propRaw, $valRaw] = explode(':', $decl, 2);
        $prop = strtolower(trim($propRaw));
        $val  = trim($valRaw);
        if ($prop === '' || $val === '') {
            continue;
        }
        if (!preg_match('/^(?:--[a-z0-9-]+|[a-z][a-z0-9-]*)$/', $prop)) {
            continue;
        }
        if (in_array($prop, ['behavior', '-moz-binding', 'binding', '-o-link', '-o-link-source'], true)) {
            continue;
        }

        // Decode CSS escapes on a copy to detect obfuscated dangerous expressions.
        $check = strtolower(_acDecodeCssEscapes($val));
        $check = preg_replace('/[\x00-\x1F\x7F]/', '', $check) ?? $check;
        if (preg_match('/(?:expression\s*\(|javascript\s*:|vbscript\s*:|-moz-binding|@import|behavior\s*:)/i', $check)) {
            continue;
        }
        // Validate any url(...) references strictly (only http://, https://, or single-slash /).
        if (preg_match_all('/url\s*\(([^)]*)\)/i', $check, $urlMatches)) {
            $badUrl = false;
            foreach ($urlMatches[1] as $u) {
                $u = trim($u, " \t\r\n\"'");
                if ($u === '' || !preg_match('#^(?:https?://|/(?![/\\\\]))#i', $u)) {
                    $badUrl = true;
                    break;
                }
            }
            if ($badUrl) {
                continue;
            }
        } elseif (stripos($check, 'url(') !== false || preg_match('/\burl\s*\(/i', $check)) {
            // Unclosed url(
            continue;
        }

        // Apply configured $INLINE_STYLE_STRIP property/value removals.
        if (isset($rules[$prop]) && is_string($rules[$prop])) {
            $frag = _acNormalizeStyleRulePattern($rules[$prop]);
            $re   = '/^(?:' . str_replace('/', '\/', $frag) . ')(?:\s*!important)?$/i';
            $hit  = @preg_match($re, $val);
            if ($hit === 1) {
                continue;
            }
        }

        $kept[] = $prop . ': ' . $val;
    }

    return implode('; ', $kept);
}

/**
 * Validate a URL attribute value inside rich HTML content.
 */
function _acSanitizeHtmlUrl(string $rawUrl, string $context = 'href'): ?string {
    $url = trim($rawUrl);
    if ($url === '') {
        return null;
    }
    // Strip control chars/whitespace when inspecting scheme (browsers ignore ASCII tabs/newlines in schemes).
    $schemeProbe = preg_replace('/[\x00-\x20\x7F]+/', '', $url) ?? $url;

    if ($context === 'iframe') {
        if (preg_match('#^https://www\.youtube(?:-nocookie)?\.com/embed/[a-zA-Z0-9_-]{6,64}(?:\?[a-zA-Z0-9_=&;.%+-]*)?$#', $url)) {
            return $url;
        }
        return null;
    }

    if ($context === 'img') {
        if (preg_match('#^data:image/(?:png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=\s]+$#i', $url)) {
            return $url;
        }
    }

    if (preg_match('/[\x00-\x1F\x7F]/', $url)) {
        return null;
    }

    if ($context === 'href') {
        if ($url[0] === '#') {
            return $url;
        }
        if (preg_match('/^mailto:[^\s]+$/i', $schemeProbe)) {
            return $url;
        }
        if (preg_match('/^tel:[+0-9().\s-]+$/i', $url)) {
            return $url;
        }
    }

    // Safe single-slash relative path (reject protocol-relative `//` and `/\`).
    if (preg_match('#^/(?![/\\\\])#', $url)) {
        return $url;
    }

    // Reject any relative URI containing a colon before the first `/`, `?`, or `#` (e.g. javascript:, vbscript:, data:).
    if (preg_match('/^([a-zA-Z][a-zA-Z0-9+.-]*):/', $schemeProbe, $sm)) {
        $scheme = strtolower($sm[1]);
        if ($scheme !== 'http' && $scheme !== 'https') {
            return null;
        }
        $parts = parse_url($url);
        if (!is_array($parts) || empty($parts['host'])) {
            return null;
        }
        return $url;
    }

    // Plain relative path without leading slash (e.g. `uploads/editor/foo.webp`) — reject `..` traversal.
    if (strpos($url, '\\') !== false || strpos($url, '..') !== false) {
        return null;
    }
    return $url;
}

/**
 * Sanitize an HTML `srcset` attribute value (comma-separated URL + optional descriptor).
 */
function _acSanitizeSrcset(string $raw): ?string {
    $out = [];
    foreach (explode(',', $raw) as $part) {
        $part = trim($part);
        if ($part === '') {
            continue;
        }
        $tokens = preg_split('/\s+/', $part, 2);
        if (!$tokens || $tokens[0] === '') {
            continue;
        }
        $safeUrl = _acSanitizeHtmlUrl($tokens[0], 'img');
        if ($safeUrl === null) {
            continue;
        }
        if (isset($tokens[1]) && $tokens[1] !== '') {
            $desc = trim($tokens[1]);
            if (!preg_match('/^[0-9]+(?:\.[0-9]+)?[wx]$/', $desc)) {
                continue;
            }
            $out[] = $safeUrl . ' ' . $desc;
        } else {
            $out[] = $safeUrl;
        }
    }
    return $out !== [] ? implode(', ', $out) : null;
}

/**
 * Determine whether `<script>` elements are permitted for the current request.
 */
function _acCanAllowScriptTags(?bool $allowScripts): bool {
    if ($allowScripts === false) {
        return false;
    }
    $validSa = function_exists('adminSessionIsValid')
        ? adminSessionIsValid()
        : !empty($_SESSION['admin_logged_in']);
    $isTrueSa = $validSa
        && (!function_exists('saIsPreviewingGroup') || !saIsPreviewingGroup());
    return $isTrueSa
        && defined('ALLOW_ADMIN_PHP_EDITOR')
        && ALLOW_ADMIN_PHP_EDITOR === true;
}

/**
 * Markup that `sanitizeHtmlContent()` or TinyMCE removes from a page, with the number of times it occurs
 * (e.g. `['<style>' => 1, '<canvas>' => 4]`). Only pages with "Allow raw HTML" can keep it.
 *
 * @return array<string, int>
 */
function rawHtmlMarkup(string $html): array {
    $found = [];
    preg_match_all('/<(style|script|canvas|svg|form|input|select|textarea|link|object|embed)\b/i', $html, $m);
    foreach ($m[1] as $tag) {
        $label = '<' . strtolower($tag) . '>';
        $found[$label] = ($found[$label] ?? 0) + 1;
    }
    $handlers = preg_match_all('/<[a-z][^<>]*\son[a-z]+\s*=/i', $html);
    if ($handlers > 0) {
        $found['onclick, onchange…'] = $handlers;
    }
    return $found;
}

/**
 * Raw markup present in `$before` and gone, in whole or in part, from `$after`.
 *
 * @return string[]
 */
function rawHtmlLost(string $before, string $after): array {
    $kept = rawHtmlMarkup($after);
    return array_keys(array_filter(
        rawHtmlMarkup($before),
        static fn(int $n, string $label): bool => ($kept[$label] ?? 0) < $n,
        ARRAY_FILTER_USE_BOTH
    ));
}

// engine

/**
 * Sanitize rich HTML content using a strict DOMDocument allowlist while keeping
 * legitimate TinyMCE/CMS markup and `[shortcodes]` intact.
 *
 * `<script>` tags are stripped everywhere unless the caller is a true Super Admin
 * with `ALLOW_ADMIN_PHP_EDITOR === true` (and `$allowScripts` is not explicitly `false`).
 */
function sanitizeHtmlContent(string $html, ?bool $allowScripts = null): string {
    if ($html === '' || trim($html) === '') {
        return $html;
    }

    $canScript = _acCanAllowScriptTags($allowScripts);

    if (!class_exists('DOMDocument')) {
        $stripped = preg_replace('#<(script|style|object|embed|svg|iframe|form)\b[^>]*>.*?</\1>#is', '', $html) ?? '';
        return strip_tags($stripped, '<p><br><hr><h1><h2><h3><h4><h5><h6><ul><ol><li><strong><em><b><i><u><s><sub><sup><blockquote><pre><code><a><table><thead><tbody><tfoot><tr><th><td><div><span>');
    }

    $allowedTags = [
        'h1' => true, 'h2' => true, 'h3' => true, 'h4' => true, 'h5' => true, 'h6' => true,
        'p' => true, 'div' => true, 'span' => true, 'section' => true, 'article' => true,
        'header' => true, 'footer' => true, 'nav' => true, 'aside' => true, 'main' => true,
        'a' => true, 'img' => true, 'figure' => true, 'figcaption' => true, 'picture' => true,
        'ul' => true, 'ol' => true, 'li' => true, 'dl' => true, 'dt' => true, 'dd' => true,
        'table' => true, 'thead' => true, 'tbody' => true, 'tfoot' => true,
        'caption' => true, 'colgroup' => true, 'col' => true, 'tr' => true, 'th' => true, 'td' => true,
        'blockquote' => true, 'pre' => true, 'code' => true, 'kbd' => true, 'samp' => true, 'var' => true,
        'strong' => true, 'em' => true, 'b' => true, 'i' => true, 'u' => true, 's' => true,
        'del' => true, 'ins' => true, 'sub' => true, 'sup' => true, 'br' => true, 'hr' => true,
        'small' => true, 'mark' => true, 'abbr' => true, 'cite' => true, 'q' => true,
        'time' => true, 'address' => true, 'wbr' => true,
        'details' => true, 'summary' => true,
        'video' => true, 'source' => true, 'audio' => true, 'track' => true,
        'button' => true, 'iframe' => true,
    ];
    if ($canScript) {
        $allowedTags['script'] = true;
    }

    // Tags dropped completely along with their subtree (text + children).
    // Note: `embed` is an HTML5 void element that libxml2's HTML4 parser does not
    // auto-close, so leaving it out of $dropSubtreeTags lets it be removed while
    // recursively sanitizing & preserving any sibling markup that follows it.
    $dropSubtreeTags = [
        'script' => !$canScript,
        'style' => true, 'object' => true, 'applet' => true,
        'form' => true, 'input' => true, 'textarea' => true, 'select' => true,
        'option' => true, 'optgroup' => true, 'fieldset' => true,
        'meta' => true, 'link' => true, 'base' => true, 'svg' => true, 'math' => true,
        'template' => true, 'noscript' => true, 'title' => true, 'head' => true,
        'frame' => true, 'frameset' => true, 'portal' => true, 'plaintext' => true, 'xmp' => true,
    ];

    $globalAttrs = [
        'class' => true, 'id' => true, 'title' => true, 'lang' => true, 'dir' => true,
        'style' => true, 'role' => true, 'tabindex' => true, 'hidden' => true,
    ];

    $tagAttrs = [
        'a'          => ['href' => true, 'target' => true, 'rel' => true, 'download' => true, 'hreflang' => true, 'type' => true],
        'img'        => ['src' => true, 'srcset' => true, 'sizes' => true, 'alt' => true, 'width' => true, 'height' => true, 'loading' => true, 'decoding' => true, 'referrerpolicy' => true],
        'video'      => ['src' => true, 'poster' => true, 'width' => true, 'height' => true, 'controls' => true, 'autoplay' => true, 'loop' => true, 'muted' => true, 'playsinline' => true, 'preload' => true],
        'audio'      => ['src' => true, 'controls' => true, 'autoplay' => true, 'loop' => true, 'muted' => true, 'preload' => true],
        'source'     => ['src' => true, 'srcset' => true, 'sizes' => true, 'type' => true, 'media' => true],
        'track'      => ['src' => true, 'kind' => true, 'srclang' => true, 'label' => true, 'default' => true],
        'iframe'     => ['src' => true, 'width' => true, 'height' => true, 'title' => true, 'allow' => true, 'allowfullscreen' => true, 'loading' => true, 'referrerpolicy' => true, 'frameborder' => true],
        'table'      => ['border' => true, 'cellpadding' => true, 'cellspacing' => true, 'width' => true],
        'th'         => ['colspan' => true, 'rowspan' => true, 'scope' => true, 'headers' => true, 'align' => true, 'valign' => true, 'width' => true, 'height' => true],
        'td'         => ['colspan' => true, 'rowspan' => true, 'scope' => true, 'headers' => true, 'align' => true, 'valign' => true, 'width' => true, 'height' => true],
        'col'        => ['span' => true, 'width' => true],
        'colgroup'   => ['span' => true, 'width' => true],
        'ol'         => ['start' => true, 'reversed' => true, 'type' => true],
        'li'         => ['value' => true],
        'details'    => ['open' => true],
        'time'       => ['datetime' => true],
        'blockquote' => ['cite' => true],
        'q'          => ['cite' => true],
        'del'        => ['cite' => true, 'datetime' => true],
        'ins'        => ['cite' => true, 'datetime' => true],
        'button'     => ['type' => true, 'disabled' => true, 'name' => true, 'value' => true],
        'script'     => ['src' => true, 'type' => true, 'defer' => true, 'async' => true, 'nomodule' => true, 'crossorigin' => true, 'integrity' => true, 'referrerpolicy' => true],
    ];

    $prevErrors = libxml_use_internal_errors(true);
    try {
        $doc = new DOMDocument('1.0', 'UTF-8');
        $doc->substituteEntities = false;
        $doc->resolveExternals   = false;

        // Protect UTF-8 bytes and isolate fragment inside a wrapper <div>.
        $wrapped = '<!DOCTYPE html><html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8"></head>'
            . '<body><div id="__ac_sanitize_root__">' . str_replace("\0", '', $html) . '</div></body></html>';

        $flags = LIBXML_NONET | LIBXML_COMPACT;
        if (defined('LIBXML_BIGLINES')) {
            $flags |= LIBXML_BIGLINES;
        }
        if (!$doc->loadHTML($wrapped, $flags)) {
            return '';
        }

        $root = $doc->getElementById('__ac_sanitize_root__');
        if (!$root) {
            return '';
        }

        $walk = static function (DOMNode $parent) use (&$walk, $allowedTags, $dropSubtreeTags, $globalAttrs, $tagAttrs): void {
            // Snapshot children since we mutate during traversal.
            $children = [];
            foreach ($parent->childNodes as $child) {
                $children[] = $child;
            }

            foreach ($children as $node) {
                if ($node->nodeType === XML_TEXT_NODE) {
                    continue;
                }
                if ($node->nodeType === XML_COMMENT_NODE || $node->nodeType === XML_PI_NODE) {
                    $parent->removeChild($node);
                    continue;
                }
                if (!($node instanceof DOMElement)) {
                    $parent->removeChild($node);
                    continue;
                }

                $tag = strtolower($node->tagName);

                if (!empty($dropSubtreeTags[$tag])) {
                    $parent->removeChild($node);
                    continue;
                }

                if (empty($allowedTags[$tag])) {
                    // Unwrap unknown non-dangerous inline/legacy tag while sanitizing its children.
                    $walk($node);
                    while ($node->firstChild !== null) {
                        $parent->insertBefore($node->firstChild, $node);
                    }
                    $parent->removeChild($node);
                    continue;
                }

                // Special strict gate for <iframe>: allow ONLY YouTube embed URLs.
                if ($tag === 'iframe') {
                    $iframeSrc = _acSanitizeHtmlUrl($node->getAttribute('src'), 'iframe');
                    if ($iframeSrc === null) {
                        $parent->removeChild($node);
                        continue;
                    }
                    $node->setAttribute('src', $iframeSrc);
                }

                // Sanitize attributes (snapshot names first).
                $attrNames = [];
                if ($node->hasAttributes()) {
                    foreach ($node->attributes as $attr) {
                        $attrNames[] = $attr->name;
                    }
                }
                $allowedForTag = $tagAttrs[$tag] ?? [];
                foreach ($attrNames as $origName) {
                    $name = strtolower($origName);
                    // Always block all inline event handlers and XML namespace tricks.
                    if (strpos($name, 'on') === 0 || strpos($name, ':') !== false) {
                        $node->removeAttribute($origName);
                        continue;
                    }
                    $isAria = strpos($name, 'aria-') === 0 && preg_match('/^aria-[a-z0-9-]+$/', $name) === 1;
                    $isData = strpos($name, 'data-') === 0 && preg_match('/^data-[a-z0-9_.-]+$/', $name) === 1;
                    if (!$isAria && !$isData && empty($globalAttrs[$name]) && empty($allowedForTag[$name])) {
                        $node->removeAttribute($origName);
                        continue;
                    }

                    $val = $node->getAttribute($origName);
                    if ($name === 'style') {
                        $safeStyle = _acSanitizeInlineStyle($val);
                        if ($safeStyle === '') {
                            $node->removeAttribute($origName);
                        } else {
                            $node->setAttribute('style', $safeStyle);
                        }
                    } elseif ($name === 'href' || $name === 'cite') {
                        $safe = _acSanitizeHtmlUrl($val, 'href');
                        if ($safe === null) {
                            $node->removeAttribute($origName);
                        } else {
                            $node->setAttribute($name, $safe);
                        }
                    } elseif ($name === 'src' || $name === 'poster') {
                        $ctx  = $tag === 'iframe' ? 'iframe' : ($tag === 'img' || $name === 'poster' ? 'img' : 'media');
                        $safe = _acSanitizeHtmlUrl($val, $ctx);
                        if ($safe === null) {
                            $node->removeAttribute($origName);
                        } else {
                            $node->setAttribute($name, $safe);
                        }
                    } elseif ($name === 'srcset') {
                        $safe = _acSanitizeSrcset($val);
                        if ($safe === null) {
                            $node->removeAttribute($origName);
                        } else {
                            $node->setAttribute('srcset', $safe);
                        }
                    } elseif ($name === 'target') {
                        $t = strtolower(trim($val));
                        if (!in_array($t, ['_blank', '_self', '_parent', '_top'], true)) {
                            $node->removeAttribute($origName);
                        } else {
                            $node->setAttribute('target', $t);
                        }
                    } elseif ($name === 'tabindex') {
                        $ti = trim($val);
                        if ($ti !== '0' && $ti !== '-1') {
                            $node->removeAttribute($origName);
                        }
                    } elseif ($tag === 'button' && $name === 'type') {
                        $node->setAttribute('type', 'button');
                    } elseif ($name === 'loading') {
                        $lv = strtolower(trim($val));
                        if (!in_array($lv, ['lazy', 'eager'], true)) {
                            $node->removeAttribute($origName);
                        } else {
                            $node->setAttribute('loading', $lv);
                        }
                    } elseif ($name === 'decoding') {
                        $dv = strtolower(trim($val));
                        if (!in_array($dv, ['async', 'sync', 'auto'], true)) {
                            $node->removeAttribute($origName);
                        } else {
                            $node->setAttribute('decoding', $dv);
                        }
                    }
                    if ($origName !== $name && $node->hasAttribute($origName)) {
                        $cur = $node->getAttribute($origName);
                        $node->removeAttribute($origName);
                        $node->setAttribute($name, $cur);
                    }
                }

                // Ensure links opening in a new tab carry noopener noreferrer.
                if ($tag === 'a' && $node->getAttribute('target') === '_blank') {
                    $relParts = array_filter(preg_split('/\s+/', strtolower(trim($node->getAttribute('rel')))) ?: []);
                    foreach (['noopener', 'noreferrer'] as $reqRel) {
                        if (!in_array($reqRel, $relParts, true)) {
                            $relParts[] = $reqRel;
                        }
                    }
                    $node->setAttribute('rel', implode(' ', $relParts));
                }

                // Force safe button type when omitted.
                if ($tag === 'button' && !$node->hasAttribute('type')) {
                    $node->setAttribute('type', 'button');
                }

                if ($tag !== 'script') {
                    $walk($node);
                }
            }
        };

        $walk($root);

        $out = '';
        foreach ($root->childNodes as $child) {
            $out .= $doc->saveHTML($child);
        }
        return $out;
    } finally {
        libxml_clear_errors();
        libxml_use_internal_errors($prevErrors);
    }
}
