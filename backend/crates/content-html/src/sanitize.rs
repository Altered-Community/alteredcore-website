//! Rich-HTML content sanitization matching `admin/includes/content-sanitize.php`.
//!
//! Uses `ammonia` configured with the exact tag allowlist, drop-subtree tags, per-tag attributes,
//! `aria-*`/`data-*` attribute filtering, inline CSS sanitization, strict URL / `srcset` checks,
//! plus a DOM post-pass for strict YouTube-only `<iframe>` gating and `<a target="_blank">`
//! `rel="noopener noreferrer"` enforcement.

pub mod style;
pub mod url;

use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{Arc, LazyLock};

use ammonia::{Builder, UrlRelative};
use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::dom::{self, Handle, NodeData};
use crate::error::ContentHtmlError;

pub use self::style::{
    CompiledStyleStripRules, DEFAULT_BLACK_COLOR_RULE, decode_css_escapes,
    normalize_style_rule_pattern, sanitize_inline_style,
};
pub use self::url::{UrlContext, sanitize_html_url, sanitize_srcset};

static ARIA_ATTR_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^aria-[a-z0-9-]+$").expect("valid regex"));
static DATA_ATTR_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^data-[a-z0-9_.-]+$").expect("valid regex"));

const ALLOWED_TAGS: &[&str] = &[
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "p",
    "div",
    "span",
    "section",
    "article",
    "header",
    "footer",
    "nav",
    "aside",
    "main",
    "a",
    "img",
    "figure",
    "figcaption",
    "picture",
    "ul",
    "ol",
    "li",
    "dl",
    "dt",
    "dd",
    "table",
    "thead",
    "tbody",
    "tfoot",
    "caption",
    "colgroup",
    "col",
    "tr",
    "th",
    "td",
    "blockquote",
    "pre",
    "code",
    "kbd",
    "samp",
    "var",
    "strong",
    "em",
    "b",
    "i",
    "u",
    "s",
    "del",
    "ins",
    "sub",
    "sup",
    "br",
    "hr",
    "small",
    "mark",
    "abbr",
    "cite",
    "q",
    "time",
    "address",
    "wbr",
    "details",
    "summary",
    "video",
    "source",
    "audio",
    "track",
    "button",
    "iframe",
];

const DROP_SUBTREE_TAGS: &[&str] = &[
    "style",
    "object",
    "applet",
    "form",
    "input",
    "textarea",
    "select",
    "option",
    "optgroup",
    "fieldset",
    "meta",
    "link",
    "base",
    "svg",
    "math",
    "template",
    "noscript",
    "title",
    "head",
    "frame",
    "frameset",
    "portal",
    "plaintext",
    "xmp",
];

const GLOBAL_ATTRS: &[&str] = &[
    "class", "id", "title", "lang", "dir", "style", "role", "tabindex", "hidden",
];

const TAG_ATTRS: &[(&str, &[&str])] = &[
    ("a", &["href", "target", "rel", "download", "hreflang", "type"]),
    (
        "img",
        &[
            "src",
            "srcset",
            "sizes",
            "alt",
            "width",
            "height",
            "loading",
            "decoding",
            "referrerpolicy",
        ],
    ),
    (
        "video",
        &[
            "src",
            "poster",
            "width",
            "height",
            "controls",
            "autoplay",
            "loop",
            "muted",
            "playsinline",
            "preload",
        ],
    ),
    (
        "audio",
        &[
            "src", "controls", "autoplay", "loop", "muted", "preload",
        ],
    ),
    ("source", &["src", "srcset", "sizes", "type", "media"]),
    ("track", &["src", "kind", "srclang", "label", "default"]),
    (
        "iframe",
        &[
            "src",
            "width",
            "height",
            "title",
            "allow",
            "allowfullscreen",
            "loading",
            "referrerpolicy",
            "frameborder",
        ],
    ),
    ("table", &["border", "cellpadding", "cellspacing", "width"]),
    (
        "th",
        &[
            "colspan", "rowspan", "scope", "headers", "align", "valign", "width", "height",
        ],
    ),
    (
        "td",
        &[
            "colspan", "rowspan", "scope", "headers", "align", "valign", "width", "height",
        ],
    ),
    ("col", &["span", "width"]),
    ("colgroup", &["span", "width"]),
    ("ol", &["start", "reversed", "type"]),
    ("li", &["value"]),
    ("details", &["open"]),
    ("time", &["datetime"]),
    ("blockquote", &["cite"]),
    ("q", &["cite"]),
    ("del", &["cite", "datetime"]),
    ("ins", &["cite", "datetime"]),
    ("button", &["type", "disabled", "name", "value"]),
];

const SCRIPT_ATTRS: &[&str] = &[
    "src",
    "type",
    "defer",
    "async",
    "nomodule",
    "crossorigin",
    "integrity",
    "referrerpolicy",
];

/// Configuration options for [`HtmlSanitizer`].
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SanitizeOptions {
    /// Whether `<script>` tags are permitted (defaults to `false`; only ever enabled when a true
    /// Super Admin explicitly opts in).
    #[serde(default)]
    pub allow_scripts: bool,

    /// Inline CSS property/value strip rules (`property => regex fragment`).
    /// Defaults to stripping copy-pasted black text color (`#000`, `#000000`, `black`, `rgb(0,0,0)`).
    #[serde(default = "default_inline_style_strip")]
    pub inline_style_strip: BTreeMap<String, String>,
}

fn default_inline_style_strip() -> BTreeMap<String, String> {
    let mut map = BTreeMap::new();
    map.insert("color".to_string(), DEFAULT_BLACK_COLOR_RULE.to_string());
    map
}

impl Default for SanitizeOptions {
    fn default() -> Self {
        Self {
            allow_scripts: false,
            inline_style_strip: default_inline_style_strip(),
        }
    }
}

/// Reusable, thread-safe HTML sanitizer configured to match `admin/includes/content-sanitize.php`.
pub struct HtmlSanitizer {
    builder: Builder<'static>,
    allow_scripts: bool,
}

impl std::fmt::Debug for HtmlSanitizer {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("HtmlSanitizer")
            .field("allow_scripts", &self.allow_scripts)
            .finish()
    }
}

impl Default for HtmlSanitizer {
    fn default() -> Self {
        Self::new(SanitizeOptions::default()).expect("default sanitizer options must be valid")
    }
}

impl HtmlSanitizer {
    /// Construct a sanitizer with the given [`SanitizeOptions`].
    pub fn new(options: SanitizeOptions) -> Result<Self, ContentHtmlError> {
        let style_rules = Arc::new(CompiledStyleStripRules::compile(&options.inline_style_strip)?);
        let builder = build_ammonia(options.allow_scripts, style_rules);
        Ok(Self {
            builder,
            allow_scripts: options.allow_scripts,
        })
    }

    /// Sanitize rich HTML content, preserving safe TinyMCE/CMS markup and `[shortcodes]`.
    pub fn sanitize(&self, html: &str) -> String {
        if html.is_empty() || html.trim().is_empty() {
            return html.to_string();
        }

        let no_nul = html.replace('\0', "");
        let cleaned = self.builder.clean(&no_nul).to_string();

        if cleaned.contains("<iframe") || cleaned.contains("target=") {
            post_process_dom(&cleaned)
        } else {
            cleaned
        }
    }
}

static DEFAULT_SANITIZER: LazyLock<HtmlSanitizer> = LazyLock::new(HtmlSanitizer::default);

/// Sanitize rich HTML content using the default safe policy (`allow_scripts = false`,
/// default black-text inline-style stripping).
pub fn sanitize_html_content(html: &str) -> String {
    DEFAULT_SANITIZER.sanitize(html)
}

/// Sanitize rich HTML content with custom [`SanitizeOptions`].
pub fn sanitize_html_content_with_options(
    html: &str,
    options: SanitizeOptions,
) -> Result<String, ContentHtmlError> {
    let sanitizer = HtmlSanitizer::new(options)?;
    Ok(sanitizer.sanitize(html))
}

fn build_ammonia(
    allow_scripts: bool,
    style_rules: Arc<CompiledStyleStripRules>,
) -> Builder<'static> {
    let mut tags: HashSet<&'static str> = ALLOWED_TAGS.iter().copied().collect();
    let mut drop_tags: HashSet<&'static str> = DROP_SUBTREE_TAGS.iter().copied().collect();

    if allow_scripts {
        tags.insert("script");
    } else {
        drop_tags.insert("script");
    }

    let generic_attrs: HashSet<&'static str> = GLOBAL_ATTRS.iter().copied().collect();
    let generic_prefixes: HashSet<&'static str> = ["aria-", "data-"].into_iter().collect();

    let mut tag_attrs: HashMap<&'static str, HashSet<&'static str>> = TAG_ATTRS
        .iter()
        .map(|(tag, attrs)| (*tag, attrs.iter().copied().collect()))
        .collect();
    if allow_scripts {
        tag_attrs.insert("script", SCRIPT_ATTRS.iter().copied().collect());
    }

    // Permit http/https/mailto/tel/data at ammonia's scheme layer so `attribute_filter` can apply
    // context-sensitive validation (e.g. `data:image/*` ONLY on `img[src]`/`video[poster]`,
    // `mailto:`/`tel:` ONLY on `href`/`cite`, YouTube-only on `iframe[src]`).
    let url_schemes: HashSet<&'static str> = ["http", "https", "mailto", "tel", "data"]
        .into_iter()
        .collect();

    let mut builder = Builder::empty();
    builder
        .tags(tags)
        .clean_content_tags(drop_tags)
        .generic_attributes(generic_attrs)
        .generic_attribute_prefixes(generic_prefixes)
        .tag_attributes(tag_attrs)
        .url_schemes(url_schemes)
        .url_relative(UrlRelative::PassThrough)
        .link_rel(None)
        .strip_comments(true)
        .set_tag_attribute_value("button", "type", "button")
        .attribute_filter(move |element, attribute, value| {
            filter_attribute(element, attribute, value, &style_rules)
        });

    builder
}

fn filter_attribute<'v>(
    element: &str,
    attribute: &str,
    value: &'v str,
    style_rules: &CompiledStyleStripRules,
) -> Option<Cow<'v, str>> {
    // Defense-in-depth: block all inline event handlers and XML namespace attributes.
    if attribute.starts_with("on") || attribute.contains(':') {
        return None;
    }

    if attribute.starts_with("aria-") {
        return ARIA_ATTR_RE
            .is_match(attribute)
            .then_some(Cow::Borrowed(value));
    }

    if attribute.starts_with("data-") {
        return DATA_ATTR_RE
            .is_match(attribute)
            .then_some(Cow::Borrowed(value));
    }

    match attribute {
        "style" => {
            let safe = sanitize_inline_style(value, style_rules);
            (!safe.is_empty()).then_some(Cow::Owned(safe))
        }
        "href" | "cite" => sanitize_html_url(value, UrlContext::Href).map(Cow::Owned),
        "src" | "poster" => {
            let ctx = if element == "iframe" {
                UrlContext::Iframe
            } else if element == "img" || attribute == "poster" {
                UrlContext::Img
            } else {
                UrlContext::Media
            };
            sanitize_html_url(value, ctx).map(Cow::Owned)
        }
        "srcset" => sanitize_srcset(value).map(Cow::Owned),
        "target" => {
            let t = value.trim().to_ascii_lowercase();
            match t.as_str() {
                "_blank" | "_self" | "_parent" | "_top" => Some(Cow::Owned(t)),
                _ => None,
            }
        }
        "tabindex" => {
            let ti = value.trim();
            if ti == "0" || ti == "-1" {
                Some(Cow::Borrowed(ti))
            } else {
                None
            }
        }
        "type" if element == "button" => Some(Cow::Borrowed("button")),
        "loading" => {
            let lv = value.trim().to_ascii_lowercase();
            match lv.as_str() {
                "lazy" | "eager" => Some(Cow::Owned(lv)),
                _ => None,
            }
        }
        "decoding" => {
            let dv = value.trim().to_ascii_lowercase();
            match dv.as_str() {
                "async" | "sync" | "auto" => Some(Cow::Owned(dv)),
                _ => None,
            }
        }
        _ => Some(Cow::Borrowed(value)),
    }
}

/// DOM post-pass handling element-level invariants that `ammonia`'s attribute filter cannot
/// express on its own:
/// 1. Drop any `<iframe>` element completely if its `src` is absent or not an allowed YouTube embed.
/// 2. Ensure `<a target="_blank">` carries `noopener` and `noreferrer` in its `rel` attribute.
fn post_process_dom(html: &str) -> String {
    let root = dom::parse_html_fragment(html);
    walk_post_process(&root);
    dom::serialize_children(&root)
}

fn walk_post_process(parent: &Handle) {
    let children: Vec<Handle> = parent.children.borrow().clone();
    for node in children {
        let tag = match &node.data {
            NodeData::Element { name, .. } => name.local.to_string(),
            _ => continue,
        };

        if tag == "iframe" {
            let valid_src = node
                .get_attr("src")
                .and_then(|s| sanitize_html_url(&s, UrlContext::Iframe));
            match valid_src {
                Some(safe) => node.set_attr("src", &safe),
                None => {
                    dom::detach(&node);
                    continue;
                }
            }
        } else if tag == "a" && node.get_attr("target").as_deref() == Some("_blank") {
            let existing = node.get_attr("rel").unwrap_or_default();
            let mut parts: Vec<String> = existing
                .split_whitespace()
                .map(str::to_ascii_lowercase)
                .filter(|s| !s.is_empty())
                .collect();
            for req in ["noopener", "noreferrer"] {
                if !parts.iter().any(|p| p == req) {
                    parts.push(req.to_string());
                }
            }
            node.set_attr("rel", &parts.join(" "));
        }

        if tag != "script" {
            walk_post_process(&node);
        }
    }
}
