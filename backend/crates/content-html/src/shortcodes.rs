//! Shortcode expansion matching `includes/shortcodes.php` and `data/tinymce_shortcodes.json`.
//!
//! Supports the 5 built-in shortcodes (`[btn]`, `[card]`, `[section-title]`, `[altered-card]`,
//! `[altered-card-unique]`), dynamic JSON/programmatic custom shortcodes via [`ShortcodeRegistry`],
//! and [`FeatureLinkPolicy`] link stripping.

pub mod policy;
pub mod registry;

use std::collections::BTreeMap;
use std::sync::LazyLock;

use regex::{Captures, Regex};

use crate::html_util::{decode_html_entities, escape_html, parse_php_int, raw_url_encode};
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

static BTN_SC_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\[btn\s([^\]]+)\]").expect("valid regex"));
static SECTION_TITLE_SC_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\[section-title\s([^\]]+)\]").expect("valid regex"));
static CARD_SC_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\[card\s([^\]]+)\]").expect("valid regex"));
static ALTERED_CARD_SC_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\[altered-card\s([^\]]+)\]").expect("valid regex"));
static ALTERED_CARD_UNIQUE_SC_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\[altered-card-unique\s([^\]]+)\]").expect("valid regex"));
static ATTR_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(\w+)=(?:"([^"]*)"|'([^']*)'|(\S+))"#).expect("valid regex")
});

const CARD_LANGS: &[&str] = &["en", "fr", "de", "it", "es"];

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

/// Render the 5 built-in shortcodes and apply [`FeatureLinkPolicy`] HTML anchor stripping.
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
    let out = render_btn(html, ctx);
    let out = render_card(&out, ctx);
    let out = render_section_title(&out);
    let out = render_altered_card(&out, ctx);
    render_altered_card_unique(&out, ctx)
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

/// Expand `[btn url="..." text="..." style="..." icon="..." iconpos="..." newtab="1"]`.
pub fn render_btn(html: &str, ctx: &ShortcodeContext<'_>) -> String {
    BTN_SC_RE
        .replace_all(html, |caps: &Captures<'_>| {
            let attrs = parse_shortcode_attrs(&caps[1]);
            let url = attrs.get("url").map(String::as_str).unwrap_or("").trim();
            if url.is_empty() {
                return caps[0].to_string();
            }
            if !is_safe_shortcode_url(url) {
                return String::new();
            }
            if ctx.policy.is_some_and(|p| p.is_url_blocked(url)) {
                return String::new();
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
                format!(r#" class="{}""#, escape_html(cls))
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
                ctx.effective_icons().render(icon_cls, margin, None)
            } else {
                String::new()
            };
            let escaped_text = escape_html(&text);
            let content = if iconpos == "before" {
                format!("{icon_html}{escaped_text}")
            } else {
                format!("{escaped_text}{icon_html}")
            };

            format!(r#"<a href="{}"{cls_attr}{tgt_attr}>{content}</a>"#, escape_html(url))
        })
        .into_owned()
}

/// Expand `[section-title text="Latest news" size="md"]`.
pub fn render_section_title(html: &str) -> String {
    SECTION_TITLE_SC_RE
        .replace_all(html, |caps: &Captures<'_>| {
            let attrs = parse_shortcode_attrs(&caps[1]);
            let raw_text = attrs.get("text").map(String::as_str).unwrap_or("").trim();
            let text = decode_html_entities(raw_text);
            if text.is_empty() {
                return caps[0].to_string();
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
            format!(
                r#"<div class="section-title mb-0"{style_attr}><span>{}</span></div>"#,
                escape_html(&text)
            )
        })
        .into_owned()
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

/// Expand `[card ref="ALT_CORE_B_AX_01_C" lang="en"]`.
pub fn render_card(html: &str, ctx: &ShortcodeContext<'_>) -> String {
    let cdn = ctx.cdn_url.trim_end_matches('/');
    CARD_SC_RE
        .replace_all(html, |caps: &Captures<'_>| {
            let attrs = parse_shortcode_attrs(&caps[1]);
            let card_ref = attrs.get("ref").map(String::as_str).unwrap_or("").trim();
            if !CARD_REF_RE.is_match(card_ref) {
                return caps[0].to_string();
            }
            let lang = attrs
                .get("lang")
                .map(String::as_str)
                .filter(|l| CARD_LANGS.contains(l))
                .unwrap_or("en");

            let parts: Vec<&str> = card_ref.split('_').collect();
            let set = parts.get(1).copied().unwrap_or("");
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

            format!(
                concat!(
                    r#"<span class="altered-card-embed" role="button" tabindex="0""#,
                    r#" data-ref="{ref_e}" data-unique="{unique}" data-lang="{lang_e}" data-url="{det_e}""#,
                    r#" style="display:inline-block;max-width:180px;cursor:pointer;vertical-align:bottom">"#,
                    r#"<img src="{img_e}" alt="{ref_e}" style="width:100%;border-radius:8px;display:block" loading="lazy">"#,
                    r#"</span>"#
                ),
                ref_e = escape_html(card_ref),
                unique = unique,
                lang_e = escape_html(lang),
                det_e = escape_html(&det_url),
                img_e = escape_html(&img_url),
            )
        })
        .into_owned()
}

/// Expand `[altered-card ref="ALT_CORE_B_01_C" width="166" height="230"]`.
pub fn render_altered_card(html: &str, ctx: &ShortcodeContext<'_>) -> String {
    let cdn = ctx.cdn_url.trim_end_matches('/');
    ALTERED_CARD_SC_RE
        .replace_all(html, |caps: &Captures<'_>| {
            let attrs = parse_shortcode_attrs(&caps[1]);
            let card_ref = attrs.get("ref").map(String::as_str).unwrap_or("").trim();
            if !CARD_REF_RE.is_match(card_ref) {
                return caps[0].to_string();
            }
            let set = card_ref.split('_').nth(1).unwrap_or("");
            if set.is_empty() {
                return caps[0].to_string();
            }
            let width = parse_php_int(attrs.get("width").map(String::as_str), 166).max(1);
            let height = parse_php_int(attrs.get("height").map(String::as_str), 230).max(1);
            let img_url = format!("{cdn}/cards/{}/{set}/{card_ref}.webp", ctx.lang);

            format!(
                concat!(
                    r#"<img src="{img_e}" alt="{ref_e}""#,
                    r#" style="width:{width}px;height:{height}px;object-fit:contain;border-radius:8px;display:inline-block;vertical-align:bottom""#,
                    r#" loading="lazy">"#
                ),
                img_e = escape_html(&img_url),
                ref_e = escape_html(card_ref),
                width = width,
                height = height,
            )
        })
        .into_owned()
}

/// Expand `[altered-card-unique ref="ALT_CORE_B_01_U_1" width="166" height="230"]`.
pub fn render_altered_card_unique(html: &str, ctx: &ShortcodeContext<'_>) -> String {
    let cdn = ctx.cdn_url.trim_end_matches('/');
    ALTERED_CARD_UNIQUE_SC_RE
        .replace_all(html, |caps: &Captures<'_>| {
            let attrs = parse_shortcode_attrs(&caps[1]);
            let card_ref = attrs.get("ref").map(String::as_str).unwrap_or("").trim();
            if !CARD_REF_RE.is_match(card_ref) {
                return caps[0].to_string();
            }
            let set = card_ref.split('_').nth(1).unwrap_or("");
            if set.is_empty() {
                return caps[0].to_string();
            }
            let width = parse_php_int(attrs.get("width").map(String::as_str), 166).max(1);
            let height = parse_php_int(attrs.get("height").map(String::as_str), 230).max(1);
            let img_url = format!("{cdn}/cards/{}/{set}/{card_ref}.webp", ctx.lang);
            let det_url = card_detail_url(card_ref, ctx.lang, ctx);

            format!(
                concat!(
                    r#"<span class="altered-card-embed" role="button" tabindex="0""#,
                    r#" data-ref="{ref_e}" data-unique="1" data-lang="{lang_e}" data-url="{det_e}""#,
                    r#" style="display:inline-block;width:{width}px;height:{height}px;cursor:pointer;vertical-align:bottom">"#,
                    r#"<img src="{img_e}" alt="{ref_e}" style="width:100%;height:100%;object-fit:contain;border-radius:8px;display:block" loading="lazy">"#,
                    r#"</span>"#
                ),
                ref_e = escape_html(card_ref),
                lang_e = escape_html(ctx.lang),
                det_e = escape_html(&det_url),
                width = width,
                height = height,
                img_e = escape_html(&img_url),
            )
        })
        .into_owned()
}
