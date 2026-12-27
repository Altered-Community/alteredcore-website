//! Shortcode expansion matching `includes/shortcodes.php` and `data/tinymce_shortcodes.json`.
//!
//! Supports the 5 built-in shortcodes (`[btn]`, `[card]`, `[section-title]`, `[altered-card]`,
//! `[altered-card-unique]`), dynamic JSON/programmatic custom shortcodes via [`ShortcodeRegistry`],
//! and [`FeatureLinkPolicy`] link stripping.

pub mod policy;
pub mod registry;

use std::collections::BTreeMap;
use std::sync::LazyLock;

use regex::Regex;

use crate::html_util::{decode_html_entities, escape_shortcode_html, parse_php_int, raw_url_encode};
use crate::icons::IconRegistry;

pub use self::policy::{
    AllowAllPolicy, FeatureLinkPolicy, FnLinkPolicy, SlugBlocklistPolicy, extract_url_page_slug,
    sanitize_html_links,
};
pub use self::registry::{
    ShortcodeCatalog, ShortcodeDefinition, ShortcodeHandler, ShortcodeInvocation, ShortcodeParam,
    ShortcodeRegistry, ShortcodeSelectItem, validate_shortcode_definition,
};

static CTRL_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[\x00-\x1F\x7F]").expect("valid regex"));
static HTTP_PREFIX_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^https?://").expect("valid regex"));
static MAILTO_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^mailto:[^\s]+$").expect("valid regex"));
static CARD_REF_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[A-Za-z0-9_-]+$").expect("valid regex"));
static ATTR_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(\w+)=(?:"([^"]*)"|'([^']*)'|(\S+))"#).expect("valid regex")
});

const CARD_LANGS: &[&str] = &["en", "fr", "de", "it", "es"];
const MIN_CARD_DIM: i32 = 16;
const MAX_CARD_DIM: i32 = 1200;

/// Outcome of attempting to expand a `[tag ...]` shortcode candidate in [`scan_shortcodes`].
pub(crate) enum ShortcodeMatch {
    /// Recognized shortcode expanded to HTML (emitted verbatim, never re-scanned).
    Replaced(String),
    /// Recognized shortcode whose arguments were missing/invalid; keep raw `[...]` intact.
    KeepRaw,
    /// Tag was not recognized; emit `[` and continue scanning at the next byte.
    NotMatched,
}

/// Runtime context supplied when expanding shortcodes.
#[derive(Clone, Copy)]
pub struct ShortcodeContext<'a> {
    /// Site `BASE_URL` prefix (e.g. `""` or `"/altered"`). No trailing slash required.
    pub base_url: &'a str,
    /// Card CDN origin (e.g. `"https://cdn.alteredcore.org"`).
    pub cdn_url: &'a str,
    /// Current page/site language (equivalent to PHP's `getLang()`, e.g. `"en"` or `"fr"`).
    pub lang: &'a str,
    /// Optional feature policy for blocking `[btn]` CTAs, clearing card `data-url`, and unwrapping
    /// `<a href="...">` tags pointing to disabled/hidden features.
    pub policy: Option<&'a dyn FeatureLinkPolicy>,
    /// Optional icon registry for `[btn icon="..."]` (defaults to [`IconRegistry::builtin`]).
    pub icons: Option<&'a IconRegistry>,
}

impl Default for ShortcodeContext<'static> {
    fn default() -> Self {
        Self {
            base_url: "",
            cdn_url: "https://cdn.alteredcore.org",
            lang: "en",
            policy: None,
            icons: None,
        }
    }
}

impl<'a> ShortcodeContext<'a> {
    /// Create a context with explicit `base_url`, `cdn_url`, and `lang`.
    pub fn new(base_url: &'a str, cdn_url: &'a str, lang: &'a str) -> Self {
        Self {
            base_url: base_url.trim_end_matches('/'),
            cdn_url: cdn_url.trim_end_matches('/'),
            lang,
            policy: None,
            icons: None,
        }
    }

    /// Attach a [`FeatureLinkPolicy`].
    pub fn with_policy(mut self, policy: &'a dyn FeatureLinkPolicy) -> Self {
        self.policy = Some(policy);
        self
    }

    /// Attach a custom [`IconRegistry`].
    pub fn with_icons(mut self, icons: &'a IconRegistry) -> Self {
        self.icons = Some(icons);
        self
    }

    fn effective_icons(&self) -> &IconRegistry {
        self.icons.unwrap_or_else(|| IconRegistry::builtin())
    }
}

/// Render the 5 built-in shortcodes in a single HTML-aware pass and apply [`FeatureLinkPolicy`]
/// HTML anchor stripping.
///
/// Mirrors `renderShortcodes()` in `includes/shortcodes.php`.
pub fn render_shortcodes(html: &str, ctx: &ShortcodeContext<'_>) -> String {
    let mut out = render_builtin_shortcodes(html, ctx);
    if let Some(policy) = ctx.policy {
        out = sanitize_html_links(&out, policy);
    }
    out
}

pub(crate) fn render_builtin_shortcodes(html: &str, ctx: &ShortcodeContext<'_>) -> String {
    scan_shortcodes(html, |tag_lower, _raw, has_space, attr_str| {
        expand_builtin_tag(tag_lower, has_space, attr_str, ctx)
    })
}

pub(crate) fn expand_builtin_tag(
    tag_lower: &str,
    has_space: bool,
    attr_str: &str,
    ctx: &ShortcodeContext<'_>,
) -> ShortcodeMatch {
    if !has_space || attr_str.is_empty() {
        return ShortcodeMatch::NotMatched;
    }
    match tag_lower {
        "btn" => expand_btn(attr_str, ctx),
        "card" => expand_card(attr_str, ctx),
        "section-title" => expand_section_title(attr_str),
        "altered-card" => expand_altered_card(attr_str, ctx),
        "altered-card-unique" => expand_altered_card_unique(attr_str, ctx),
        _ => ShortcodeMatch::NotMatched,
    }
}

/// Single-pass HTML-aware shortcode scanner.
///
/// Copies HTML comments, raw-text elements (`<script>`, `<style>`, `<textarea>`, `<title>`), and
/// HTML tags/attributes verbatim without expanding shortcodes inside them, and expands recognized
/// `[tag ...]` shortcodes in one left-to-right pass so HTML emitted by one shortcode can never be
/// re-parsed by another shortcode pass. Runs in guaranteed linear time even on adversarial unclosed
/// `<` or `[` sequences.
pub(crate) fn scan_shortcodes<F>(html: &str, mut expand: F) -> String
where
    F: FnMut(&str, &str, bool, &str) -> ShortcodeMatch,
{
    let bytes = html.as_bytes();
    let len = bytes.len();
    let mut out = String::with_capacity(len);
    let mut i = 0;

    let mut next_close_bracket: Option<Option<usize>> = None;
    let mut no_more_gt = false;

    while i < len {
        // 1. Skip HTML comments, raw-text elements, and HTML tags (respecting quoted attributes).
        if bytes[i] == b'<' && !no_more_gt {
            if bytes[i..].starts_with(b"<!--") {
                if let Some(rel_end) = find_bytes(&bytes[i + 4..], b"-->") {
                    let end = i + 4 + rel_end + 3;
                    out.push_str(&html[i..end]);
                    i = end;
                    continue;
                }
                out.push_str(&html[i..]);
                break;
            }

            if starts_html_tag(bytes, i) {
                if let Some(tag_end) = find_html_tag_end(bytes, i) {
                    if let Some(raw_tag) = raw_text_open_tag_name(&bytes[i..tag_end]) {
                        let end = find_raw_text_close_end(bytes, tag_end, raw_tag).unwrap_or(len);
                        out.push_str(&html[i..end]);
                        i = end;
                        continue;
                    }
                    out.push_str(&html[i..tag_end]);
                    i = tag_end;
                    continue;
                }
                if bytes[i + 1..].contains(&b'>') {
                    // A quote left open swallows everything up to the end of the document, exactly
                    // as in a browser: keep it verbatim. Carrying on from the next `<` would scan
                    // the same tail again and again (quadratic on `<a <a <a ... ">`).
                    out.push_str(&html[i..]);
                    break;
                }
                no_more_gt = true;
            }
        }

        // 2. Candidate shortcode `[tag ...]` in HTML text content.
        if bytes[i] == b'[' {
            let close_opt = match next_close_bracket {
                Some(Some(pos)) if pos > i => Some(pos),
                Some(None) => None,
                _ => {
                    let found = bytes[i + 1..]
                        .iter()
                        .position(|&b| b == b']')
                        .map(|off| i + 1 + off);
                    next_close_bracket = Some(found);
                    found
                }
            };

            if let Some(close_idx) = close_opt {
                let inner = &html[i + 1..close_idx];
                if let Some((tag_lower, has_space, attr_str)) = split_shortcode_head(inner) {
                    let raw = &html[i..=close_idx];
                    match expand(&tag_lower, raw, has_space, attr_str) {
                        ShortcodeMatch::Replaced(rendered) => {
                            out.push_str(&rendered);
                            i = close_idx + 1;
                            continue;
                        }
                        ShortcodeMatch::KeepRaw => {
                            out.push_str(raw);
                            i = close_idx + 1;
                            continue;
                        }
                        ShortcodeMatch::NotMatched => {}
                    }
                }
            }

            out.push('[');
            i += 1;
            continue;
        }

        // 3. Copy plain text up to the next `<` or `[`.
        // ASCII `<` (0x3C) and `[` (0x5B) never appear inside multi-byte UTF-8 sequences, so
        // `start` and `i` are always valid UTF-8 boundaries.
        let start = i;
        i += 1;
        while i < len && bytes[i] != b'<' && bytes[i] != b'[' {
            i += 1;
        }
        out.push_str(&html[start..i]);
    }

    out
}

fn find_bytes(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

fn starts_html_tag(bytes: &[u8], pos: usize) -> bool {
    let Some(&next) = bytes.get(pos + 1) else {
        return false;
    };
    if next.is_ascii_alphabetic() || next == b'!' || next == b'?' {
        return true;
    }
    next == b'/'
        && bytes
            .get(pos + 2)
            .is_some_and(|b| b.is_ascii_alphabetic())
}

fn find_html_tag_end(bytes: &[u8], start: usize) -> Option<usize> {
    let len = bytes.len();
    let is_close = bytes.get(start + 1) == Some(&b'/');
    let mut p = start + 1;
    while p < len {
        let b = bytes[p];
        if !is_close && (b == b'"' || b == b'\'') {
            let quote = b;
            p += 1;
            while p < len && bytes[p] != quote {
                p += 1;
            }
            if p >= len {
                return None;
            }
            p += 1;
            continue;
        }
        if b == b'>' {
            return Some(p + 1);
        }
        p += 1;
    }
    None
}

fn raw_text_open_tag_name(tag_bytes: &[u8]) -> Option<&'static [u8]> {
    if tag_bytes.len() < 4 || tag_bytes[0] != b'<' || !tag_bytes[1].is_ascii_alphabetic() {
        return None;
    }
    // Self-closing tag (`<script ... />`) has no raw body.
    if tag_bytes.len() >= 3 && tag_bytes[tag_bytes.len() - 2] == b'/' {
        return None;
    }
    let mut name_end = 1;
    while name_end < tag_bytes.len() && tag_bytes[name_end].is_ascii_alphanumeric() {
        name_end += 1;
    }
    let name = &tag_bytes[1..name_end];
    if name.eq_ignore_ascii_case(b"script") {
        Some(b"script")
    } else if name.eq_ignore_ascii_case(b"style") {
        Some(b"style")
    } else if name.eq_ignore_ascii_case(b"textarea") {
        Some(b"textarea")
    } else if name.eq_ignore_ascii_case(b"title") {
        Some(b"title")
    } else {
        None
    }
}

fn find_raw_text_close_end(bytes: &[u8], from: usize, tag_name: &[u8]) -> Option<usize> {
    let len = bytes.len();
    let mut p = from;
    while p + 2 + tag_name.len() < len {
        if bytes[p] == b'<'
            && bytes[p + 1] == b'/'
            && bytes[p + 2..p + 2 + tag_name.len()].eq_ignore_ascii_case(tag_name)
        {
            let mut end = p + 2 + tag_name.len();
            while end < len && bytes[end].is_ascii_whitespace() {
                end += 1;
            }
            if end < len && bytes[end] == b'>' {
                return Some(end + 1);
            }
        }
        p += 1;
    }
    None
}

fn split_shortcode_head(inner: &str) -> Option<(String, bool, &str)> {
    let bytes = inner.as_bytes();
    if bytes.is_empty() || !bytes[0].is_ascii_alphabetic() {
        return None;
    }
    let mut tag_end = 1;
    while tag_end < bytes.len()
        && (bytes[tag_end].is_ascii_alphanumeric()
            || bytes[tag_end] == b'_'
            || bytes[tag_end] == b'-')
    {
        tag_end += 1;
    }
    let tag_lower = inner[..tag_end].to_ascii_lowercase();
    let rest = &inner[tag_end..];
    if rest.is_empty() {
        return Some((tag_lower, false, ""));
    }
    let mut chars = rest.chars();
    let first = chars.next()?;
    if first.is_whitespace() {
        Some((tag_lower, true, chars.as_str()))
    } else {
        None
    }
}

/// Strict URI allowlist for `[btn url="..."]` shortcodes:
/// `http://`, `https://`, single-slash relative `/` (excluding `//` and `/\`), `#`, or `mailto:`.
///
/// Mirrors `_sc_is_safe_url()` in `includes/shortcodes.php`.
pub fn is_safe_shortcode_url(url: &str) -> bool {
    let url = url.trim();
    if url.is_empty() || CTRL_RE.is_match(url) {
        return false;
    }
    if HTTP_PREFIX_RE.is_match(url) {
        return true;
    }
    if url.starts_with('/') {
        return !url.starts_with("//") && !url.starts_with("/\\");
    }
    if url.starts_with('#') {
        return true;
    }
    if MAILTO_RE.is_match(url) {
        return true;
    }
    false
}

/// Parse a shortcode attribute list (`name="value" name='value' name=value`), decoding HTML
/// entities first so TinyMCE-encoded quotes (`&quot;`, `&#34;`) and obfuscated schemes (`&#106;`)
/// are handled faithfully.
///
/// Mirrors `_sc_attrs()` in `includes/shortcodes.php`.
pub fn parse_shortcode_attrs(raw: &str) -> BTreeMap<String, String> {
    let mut attrs = BTreeMap::new();
    let decoded = decode_html_entities(raw);
    for caps in ATTR_RE.captures_iter(&decoded) {
        let name = caps[1].to_string();
        let val = caps
            .get(2)
            .or_else(|| caps.get(3))
            .or_else(|| caps.get(4))
            .map(|m| m.as_str().to_string())
            .unwrap_or_default();
        attrs.insert(name, val);
    }
    attrs
}

fn expand_btn(attr_str: &str, ctx: &ShortcodeContext<'_>) -> ShortcodeMatch {
    let attrs = parse_shortcode_attrs(attr_str);
    let url = attrs.get("url").map(String::as_str).unwrap_or("").trim();
    if url.is_empty() {
        return ShortcodeMatch::KeepRaw;
    }
    if !is_safe_shortcode_url(url) {
        return ShortcodeMatch::Replaced(String::new());
    }
    if ctx.policy.is_some_and(|p| p.is_url_blocked(url)) {
        return ShortcodeMatch::Replaced(String::new());
    }

    let raw_text = attrs.get("text").map(String::as_str).unwrap_or(url);
    let text = decode_html_entities(raw_text);
    let style = attrs
        .get("style")
        .map(String::as_str)
        .unwrap_or("primary_sm");
    let icon_cls = attrs.get("icon").map(String::as_str).unwrap_or("").trim();
    let iconpos = attrs.get("iconpos").map(String::as_str).unwrap_or("after");
    let newtab = attrs.get("newtab").is_some_and(|v| v != "0");

    let cls = match style {
        "primary_sm" => "btn btn-primary-altered btn-sm",
        "primary" => "btn btn-primary-altered",
        "secondary_sm" => "btn btn-outline-secondary btn-sm",
        "secondary" => "btn btn-outline-secondary",
        "danger_sm" => "btn btn-outline-danger btn-sm",
        "none" => "",
        _ => "btn btn-primary-altered btn-sm",
    };
    let cls_attr = if !cls.is_empty() {
        format!(r#" class="{}""#, escape_shortcode_html(cls))
    } else {
        String::new()
    };
    let tgt_attr = if newtab {
        r#" target="_blank" rel="noopener noreferrer""#
    } else {
        ""
    };
    let icon_html = if !icon_cls.is_empty() {
        let margin = if iconpos == "after" { "ms-1" } else { "me-1" };
        ctx.effective_icons()
            .render(icon_cls, margin, None)
            .replace('[', "&#91;")
            .replace(']', "&#93;")
    } else {
        String::new()
    };
    let escaped_text = escape_shortcode_html(&text);
    let content = if iconpos == "before" {
        format!("{icon_html}{escaped_text}")
    } else {
        format!("{escaped_text}{icon_html}")
    };

    ShortcodeMatch::Replaced(format!(
        r#"<a href="{}"{cls_attr}{tgt_attr}>{content}</a>"#,
        escape_shortcode_html(url)
    ))
}

/// Expand `[btn url="..." text="..." style="..." icon="..." iconpos="..." newtab="1"]`.
pub fn render_btn(html: &str, ctx: &ShortcodeContext<'_>) -> String {
    scan_shortcodes(html, |tag_lower, _raw, has_space, attr_str| {
        if tag_lower == "btn" && has_space && !attr_str.is_empty() {
            expand_btn(attr_str, ctx)
        } else {
            ShortcodeMatch::NotMatched
        }
    })
}

fn expand_section_title(attr_str: &str) -> ShortcodeMatch {
    let attrs = parse_shortcode_attrs(attr_str);
    let raw_text = attrs.get("text").map(String::as_str).unwrap_or("").trim();
    let text = decode_html_entities(raw_text);
    if text.is_empty() {
        return ShortcodeMatch::KeepRaw;
    }
    let size = attrs.get("size").map(String::as_str).unwrap_or("md");
    let style = match size {
        "xs" => "font-size:.8rem",
        "sm" => "font-size:.95rem",
        "md" => "",
        "lg" => "font-size:1.3rem",
        "xl" => "font-size:1.6rem",
        _ => "",
    };
    let style_attr = if !style.is_empty() {
        format!(r#" style="{style}""#)
    } else {
        String::new()
    };
    ShortcodeMatch::Replaced(format!(
        r#"<div class="section-title mb-0"{style_attr}><span>{}</span></div>"#,
        escape_shortcode_html(&text)
    ))
}

/// Expand `[section-title text="Latest news" size="md"]`.
pub fn render_section_title(html: &str) -> String {
    scan_shortcodes(html, |tag_lower, _raw, has_space, attr_str| {
        if tag_lower == "section-title" && has_space && !attr_str.is_empty() {
            expand_section_title(attr_str)
        } else {
            ShortcodeMatch::NotMatched
        }
    })
}

fn card_detail_url(card_ref: &str, lang: &str, ctx: &ShortcodeContext<'_>) -> String {
    let base = ctx.base_url.trim_end_matches('/');
    let url = format!("{base}/pages/card?ref={}&card_lang={lang}", raw_url_encode(card_ref));
    if ctx.policy.is_some_and(|p| p.is_url_blocked(&url)) {
        String::new()
    } else {
        url
    }
}

fn expand_card(attr_str: &str, ctx: &ShortcodeContext<'_>) -> ShortcodeMatch {
    let cdn = ctx.cdn_url.trim_end_matches('/');
    let attrs = parse_shortcode_attrs(attr_str);
    let card_ref = attrs.get("ref").map(String::as_str).unwrap_or("").trim();
    if !CARD_REF_RE.is_match(card_ref) {
        return ShortcodeMatch::KeepRaw;
    }
    let parts: Vec<&str> = card_ref.split('_').collect();
    let set = parts.get(1).copied().unwrap_or("");
    if set.is_empty() {
        return ShortcodeMatch::KeepRaw;
    }
    let lang = attrs
        .get("lang")
        .map(String::as_str)
        .filter(|l| CARD_LANGS.contains(l))
        .unwrap_or("en");

    let unique = if parts
        .get(5)
        .and_then(|s| s.as_bytes().first())
        .is_some_and(|&b| b == b'U')
    {
        "1"
    } else {
        "0"
    };
    let img_url = format!("{cdn}/cards/{lang}/{set}/{card_ref}.webp");
    let det_url = card_detail_url(card_ref, lang, ctx);

    ShortcodeMatch::Replaced(format!(
        concat!(
            r#"<span class="altered-card-embed" role="button" tabindex="0""#,
            r#" data-ref="{ref_e}" data-unique="{unique}" data-lang="{lang_e}" data-url="{det_e}""#,
            r#" style="display:inline-block;max-width:180px;cursor:pointer;vertical-align:bottom">"#,
            r#"<img src="{img_e}" alt="{ref_e}" style="width:100%;border-radius:8px;display:block" loading="lazy">"#,
            r#"</span>"#
        ),
        ref_e = escape_shortcode_html(card_ref),
        unique = unique,
        lang_e = escape_shortcode_html(lang),
        det_e = escape_shortcode_html(&det_url),
        img_e = escape_shortcode_html(&img_url),
    ))
}

/// Expand `[card ref="ALT_CORE_B_AX_01_C" lang="en"]`.
pub fn render_card(html: &str, ctx: &ShortcodeContext<'_>) -> String {
    scan_shortcodes(html, |tag_lower, _raw, has_space, attr_str| {
        if tag_lower == "card" && has_space && !attr_str.is_empty() {
            expand_card(attr_str, ctx)
        } else {
            ShortcodeMatch::NotMatched
        }
    })
}

fn expand_altered_card(attr_str: &str, ctx: &ShortcodeContext<'_>) -> ShortcodeMatch {
    let cdn = ctx.cdn_url.trim_end_matches('/');
    let attrs = parse_shortcode_attrs(attr_str);
    let card_ref = attrs.get("ref").map(String::as_str).unwrap_or("").trim();
    if !CARD_REF_RE.is_match(card_ref) {
        return ShortcodeMatch::KeepRaw;
    }
    let set = card_ref.split('_').nth(1).unwrap_or("");
    if set.is_empty() {
        return ShortcodeMatch::KeepRaw;
    }
    let width = parse_php_int(attrs.get("width").map(String::as_str), 166)
        .clamp(MIN_CARD_DIM, MAX_CARD_DIM);
    let height = parse_php_int(attrs.get("height").map(String::as_str), 230)
        .clamp(MIN_CARD_DIM, MAX_CARD_DIM);
    let img_url = format!("{cdn}/cards/{}/{set}/{card_ref}.webp", ctx.lang);

    ShortcodeMatch::Replaced(format!(
        concat!(
            r#"<img src="{img_e}" alt="{ref_e}""#,
            r#" style="width:{width}px;height:{height}px;object-fit:contain;border-radius:8px;display:inline-block;vertical-align:bottom""#,
            r#" loading="lazy">"#
        ),
        img_e = escape_shortcode_html(&img_url),
        ref_e = escape_shortcode_html(card_ref),
        width = width,
        height = height,
    ))
}

/// Expand `[altered-card ref="ALT_CORE_B_01_C" width="166" height="230"]`.
pub fn render_altered_card(html: &str, ctx: &ShortcodeContext<'_>) -> String {
    scan_shortcodes(html, |tag_lower, _raw, has_space, attr_str| {
        if tag_lower == "altered-card" && has_space && !attr_str.is_empty() {
            expand_altered_card(attr_str, ctx)
        } else {
            ShortcodeMatch::NotMatched
        }
    })
}

fn expand_altered_card_unique(attr_str: &str, ctx: &ShortcodeContext<'_>) -> ShortcodeMatch {
    let cdn = ctx.cdn_url.trim_end_matches('/');
    let attrs = parse_shortcode_attrs(attr_str);
    let card_ref = attrs.get("ref").map(String::as_str).unwrap_or("").trim();
    if !CARD_REF_RE.is_match(card_ref) {
        return ShortcodeMatch::KeepRaw;
    }
    let set = card_ref.split('_').nth(1).unwrap_or("");
    if set.is_empty() {
        return ShortcodeMatch::KeepRaw;
    }
    let width = parse_php_int(attrs.get("width").map(String::as_str), 166)
        .clamp(MIN_CARD_DIM, MAX_CARD_DIM);
    let height = parse_php_int(attrs.get("height").map(String::as_str), 230)
        .clamp(MIN_CARD_DIM, MAX_CARD_DIM);
    let img_url = format!("{cdn}/cards/{}/{set}/{card_ref}.webp", ctx.lang);
    let det_url = card_detail_url(card_ref, ctx.lang, ctx);

    ShortcodeMatch::Replaced(format!(
        concat!(
            r#"<span class="altered-card-embed" role="button" tabindex="0""#,
            r#" data-ref="{ref_e}" data-unique="1" data-lang="{lang_e}" data-url="{det_e}""#,
            r#" style="display:inline-block;width:{width}px;height:{height}px;cursor:pointer;vertical-align:bottom">"#,
            r#"<img src="{img_e}" alt="{ref_e}" style="width:100%;height:100%;object-fit:contain;border-radius:8px;display:block" loading="lazy">"#,
            r#"</span>"#
        ),
        ref_e = escape_shortcode_html(card_ref),
        lang_e = escape_shortcode_html(ctx.lang),
        det_e = escape_shortcode_html(&det_url),
        width = width,
        height = height,
        img_e = escape_shortcode_html(&img_url),
    ))
}

/// Expand `[altered-card-unique ref="ALT_CORE_B_01_U_1" width="166" height="230"]`.
pub fn render_altered_card_unique(html: &str, ctx: &ShortcodeContext<'_>) -> String {
    scan_shortcodes(html, |tag_lower, _raw, has_space, attr_str| {
        if tag_lower == "altered-card-unique" && has_space && !attr_str.is_empty() {
            expand_altered_card_unique(attr_str, ctx)
        } else {
            ShortcodeMatch::NotMatched
        }
    })
}
