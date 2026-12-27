//! Article HTML transformation for email clients mirroring `newsletterEmailContent()`,
//! `newsletterAbsUrl()`, `newsletterIsSafeUrl()`, and `newsletterButton()` in
//! `includes/newsletter_email.php`.

use std::fs::File;
use std::io::Read;
use std::path::Path;
use std::sync::LazyLock;

use regex::Regex;

use crate::dom::{self, Handle, Node, NodeData};
use crate::html_util::{
    decode_html_entities, escape_go_template, escape_shortcode_html, parse_php_int,
    youtube_video_id,
};
use crate::newsletter::{NEWSLETTER_CONTENT_WIDTH, NewsletterConfig, NewsletterLang};
use crate::shortcodes::{ShortcodeMatch, parse_shortcode_attrs, scan_shortcodes};

static REL_SKIP_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^(?:[a-z][a-z0-9+.-]*:|//|#|\{\{)").expect("valid regex"));
static CTRL_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[\x00-\x1F\x7F]").expect("valid regex"));
static HTTP_PREFIX_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^https?://").expect("valid regex"));
static MAILTO_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^mailto:[^\s]+$").expect("valid regex"));
static COMPACT_STRIP_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[\x00-\x20]+").expect("valid regex"));
static DANGEROUS_STYLE_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(?:javascript:|vbscript:|data:|expression\(|@import|behavior:|-moz-binding)")
        .expect("valid regex")
});

const DROP_ELEMENTS: &[&str] = &[
    "script", "style", "form", "noscript", "link", "meta", "svg", "object", "embed", "base",
    "applet", "input", "button", "textarea", "select",
];

const UNSAFE_ATTRS: &[&str] = &["srcdoc", "formaction", "xlink:href", "dynsrc", "lowsrc"];
const URL_ATTRS: &[&str] = &["href", "src", "poster", "background", "cite", "action"];

/// Inline CSS rules applied to article HTML tags (existing inline styles win).
///
/// Mirrors `newsletterContentStyles()` in `includes/newsletter_email.php`.
pub const CONTENT_TAG_STYLES: &[(&str, &str)] = &[
    (
        "h1",
        "margin:24px 0 12px 0; font-size:22px; line-height:28px; font-weight:800; color:{c:text};",
    ),
    (
        "h2",
        "margin:26px 0 12px 0; padding-left:10px; border-left:4px solid {c:primary}; font-size:18px; line-height:23px; font-weight:800; color:{c:text};",
    ),
    (
        "h3",
        "margin:22px 0 8px 0; font-size:16px; line-height:21px; font-weight:800; color:{c:text};",
    ),
    (
        "h4",
        "margin:18px 0 6px 0; font-size:15px; line-height:20px; font-weight:800; color:{c:text};",
    ),
    (
        "p",
        "margin:0 0 14px 0; font-size:15px; line-height:23px; color:{c:text};",
    ),
    ("ul", "margin:0 0 14px 0; padding-left:22px;"),
    ("ol", "margin:0 0 14px 0; padding-left:22px;"),
    (
        "li",
        "margin:0 0 6px 0; font-size:15px; line-height:23px; color:{c:text};",
    ),
    ("a", "color:{c:primary}; font-weight:600;"),
    ("strong", "color:{c:text};"),
    ("b", "color:{c:text};"),
    (
        "blockquote",
        "margin:0 0 14px 0; padding:10px 14px; background-color:{c:primary-soft}; border-left:4px solid {c:primary-border}; color:{c:text};",
    ),
    (
        "hr",
        "margin:24px 0; border:0; border-top:1px solid {c:border}; height:0;",
    ),
    (
        "img",
        "display:block; max-width:100%; height:auto; border:0; border-radius:8px;",
    ),
    ("table", "border-collapse:collapse; max-width:100%;"),
    (
        "td",
        "padding:6px 8px; border:1px solid {c:border}; font-size:14px; line-height:20px; color:{c:text};",
    ),
    (
        "th",
        "padding:6px 8px; border:1px solid {c:border}; font-size:14px; line-height:20px; color:{c:text}; background-color:{c:subtle};",
    ),
];

/// Extract the path relative to the site root for a same-site URL (`'/x'`, `'x'`, `'../x'`), or
/// `None` for external / scheme / fragment / Go-template URLs.
///
/// Mirrors `newsletterRelPath()` in `includes/newsletter_email.php`.
pub fn newsletter_rel_path(url: &str, base_path: &str) -> Option<String> {
    let url = url.trim();
    if url.is_empty() || REL_SKIP_RE.is_match(url) {
        return None;
    }
    let mut path = url.trim_start_matches('/').to_string();
    let bp = base_path.trim_end_matches('/');
    if !bp.is_empty() {
        let prefixed = format!("/{path}");
        let needle = format!("{bp}/");
        if prefixed.starts_with(&needle) {
            path = prefixed[needle.len()..].to_string();
        }
    }
    while let Some(stripped) = path.strip_prefix("../") {
        path = stripped.to_string();
    }
    Some(path)
}

/// Convert a relative path or upload (`"uploads/x.png"`, `"/pages/news"`, `"//cdn..."`, `"https://..."`)
/// into an absolute URL.
///
/// Mirrors `newsletterAbsUrl()` in `includes/newsletter_email.php`.
pub fn newsletter_abs_url(url: &str, site_url: &str, base_path: &str) -> String {
    let trimmed = url.trim();
    let site = site_url.trim_end_matches('/');
    if trimmed.is_empty() {
        return format!("{site}/");
    }
    match newsletter_rel_path(trimmed, base_path) {
        None => {
            if trimmed.starts_with("//") {
                format!("https:{trimmed}")
            } else {
                trimmed.to_string()
            }
        }
        Some(path) => format!("{site}/{path}"),
    }
}

/// Build an absolute site URL with `?lang=` (or `&lang=`) so the reader lands on the email's language.
///
/// Mirrors `newsletterSiteLink()` in `includes/newsletter_email.php`.
pub fn newsletter_site_link(
    path: &str,
    lang: NewsletterLang,
    site_url: &str,
    base_path: &str,
) -> String {
    let abs = newsletter_abs_url(path, site_url, base_path);
    let sep = if abs.contains('?') { '&' } else { '?' };
    format!("{abs}{sep}lang={}", lang.as_str())
}

/// Allow only safe `http://`, `https://`, single-slash `/`, `#`, and optional `mailto:` URIs.
///
/// Mirrors `newsletterIsSafeUrl()` in `includes/newsletter_email.php`.
pub fn newsletter_is_safe_url(url: &str, allow_mailto: bool) -> bool {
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
    if allow_mailto && MAILTO_RE.is_match(url) {
        return true;
    }
    false
}

/// Render an Outlook-safe CTA table button for a `[btn]` shortcode inside a newsletter email.
///
/// Mirrors `newsletterButton()` in `includes/newsletter_email.php`.
pub fn newsletter_button(url: &str, label: &str, config: &NewsletterConfig) -> String {
    let abs = newsletter_abs_url(url, &config.site_url, &config.base_path);
    if !newsletter_is_safe_url(&abs, true) {
        return String::new();
    }
    format!(
        concat!(
            r#"<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 16px 0;"><tr>"#,
            r#"<td align="center" bgcolor="{primary}" style="background-color:{primary}; border:1px solid {primary}; border-radius:6px;">"#,
            r#"<a href="{href}" style="display:inline-block; padding:10px 24px; font-size:14px; font-weight:700; color:{on_primary}; text-decoration:none;">"#,
            r#"{label}</a></td></tr></table>"#
        ),
        primary = config.palette.primary,
        on_primary = config.palette.on_primary,
        href = escape_shortcode_html(&abs),
        label = escape_shortcode_html(label),
    )
}

/// Transform article HTML (TinyMCE output) into email-safe inline-styled HTML:
/// - `[btn]` -> email CTA button, `[section-title]` -> `<h2>`, card shortcodes stripped.
/// - Dangerous elements (`<script>`, `<style>`, `<form>`, `<svg>`, `<object>`, `<embed>`, etc.) dropped.
/// - `<iframe>` -> clickable YouTube thumbnail or safe link (replacing lone `<p>` parent).
/// - `<a href>` / `<img src>` made absolute and validated; `on*` handlers and unsafe CSS stripped.
/// - Per-tag inline styles applied (excluding `<table role="presentation">` buttons); `class` stripped.
/// - Literal `{{` escaped once at the end so Listmonk's Go template engine never executes article text.
///
/// Mirrors `newsletterEmailContent()` in `includes/newsletter_email.php`.
pub fn render_newsletter_content(html: &str, config: &NewsletterConfig) -> String {
    // 1. Expand email-compatible shortcodes & drop card shortcodes in a single HTML-aware pass.
    let expanded = scan_shortcodes(html, |tag_lower, _raw, has_space, attr_str| {
        if !has_space {
            return ShortcodeMatch::NotMatched;
        }
        match tag_lower {
            "btn" if !attr_str.is_empty() => {
                let attrs = parse_shortcode_attrs(attr_str);
                let url = attrs.get("url").map(String::as_str).unwrap_or("");
                if url.is_empty() {
                    return ShortcodeMatch::Replaced(String::new());
                }
                let raw_text = attrs.get("text").map(String::as_str).unwrap_or(url);
                let label = decode_html_entities(raw_text);
                ShortcodeMatch::Replaced(newsletter_button(url, &label, config))
            }
            "section-title" if !attr_str.is_empty() => {
                let attrs = parse_shortcode_attrs(attr_str);
                let text = decode_html_entities(attrs.get("text").map(String::as_str).unwrap_or(""));
                ShortcodeMatch::Replaced(format!("<h2>{}</h2>", escape_shortcode_html(&text)))
            }
            "card" | "altered-card" | "altered-card-unique" => {
                ShortcodeMatch::Replaced(String::new())
            }
            _ => ShortcodeMatch::NotMatched,
        }
    });

    // 2. Parse HTML fragment into DOM.
    let root = dom::parse_html_fragment(&expanded);

    // 3. Remove forbidden elements and their subtrees.
    remove_forbidden_elements(&root);

    // 4. Rewrite <iframe> embeds (YouTube -> clickable thumbnail, safe http(s) -> plain link).
    rewrite_iframes(&root, config);

    // 5. Rewrite <a href> and <img> attributes.
    rewrite_links_and_images(&root, config);

    // 6. Strip all on*, unsafe attributes, dangerous styles, and unsafe URL attributes.
    sanitize_all_attributes(&root);

    // 7. Apply inline styles per tag (skipping <table role="presentation"> and descendants)
    //    and strip `class` attributes.
    let resolved_styles: Vec<(&str, String)> = CONTENT_TAG_STYLES
        .iter()
        .map(|(tag, style)| (*tag, config.palette.apply(style)))
        .collect();
    apply_inline_styles_and_strip_classes(&root, false, &resolved_styles);

    // 8. Serialize inner HTML and escape Go template delimiters once.
    let out = dom::serialize_children(&root);
    escape_go_template(&out)
}

fn remove_forbidden_elements(parent: &Handle) {
    let children: Vec<Handle> = parent.children.borrow().clone();
    for node in children {
        if let Some(tag) = node.tag_name() {
            let lower = tag.to_ascii_lowercase();
            if DROP_ELEMENTS.contains(&lower.as_str()) {
                dom::detach(&node);
                continue;
            }
        }
        remove_forbidden_elements(&node);
    }
}

fn rewrite_iframes(root: &Handle, config: &NewsletterConfig) {
    let mut iframes = Vec::new();
    collect_elements_by_tag(root, "iframe", &mut iframes);

    for iframe in iframes {
        let Some(parent) = iframe.parent_node() else {
            continue;
        };
        let src = iframe.get_attr("src").unwrap_or_default();
        let yt = youtube_video_id(&src);
        let href = match &yt {
            Some(id) => format!("https://www.youtube.com/watch?v={id}"),
            None => newsletter_abs_url(&src, &config.site_url, &config.base_path),
        };
        if yt.is_none() && !newsletter_is_safe_url(&href, false) {
            dom::detach(&iframe);
            continue;
        }

        let repl = Node::new_element("div", vec![("style", "margin:0 0 14px 0;")]);
        let a = Node::new_element("a", vec![("href", &href)]);
        if let Some(id) = yt {
            let thumb = format!("https://img.youtube.com/vi/{id}/hqdefault.jpg");
            let width_str = NEWSLETTER_CONTENT_WIDTH.to_string();
            let img = Node::new_element(
                "img",
                vec![
                    ("src", &thumb),
                    ("alt", "YouTube"),
                    ("width", &width_str),
                ],
            );
            Node::append_child(&a, img);
        } else {
            Node::append_child(&a, Node::new_text(&src));
        }
        Node::append_child(&repl, a);

        // An embed alone in its paragraph replaces the paragraph (no <div> inside <p>).
        let is_lone_p = parent.tag_name().is_some_and(|t| t.eq_ignore_ascii_case("p"))
            && parent.text_content().trim().is_empty()
            && parent.children.borrow().len() <= 3;

        if is_lone_p && let Some(grandparent) = parent.parent_node() {
            Node::replace_child(&grandparent, &parent, repl);
        } else {
            Node::replace_child(&parent, &iframe, repl);
        }
    }
}

fn rewrite_links_and_images(parent: &Handle, config: &NewsletterConfig) {
    let children: Vec<Handle> = parent.children.borrow().clone();
    for node in children {
        if let Some(tag) = node.tag_name() {
            if tag.eq_ignore_ascii_case("a") {
                if let Some(href) = node.get_attr("href") {
                    let abs = newsletter_abs_url(&href, &config.site_url, &config.base_path);
                    if newsletter_is_safe_url(&abs, true) {
                        node.set_attr("href", &abs);
                    } else {
                        node.remove_attr("href");
                    }
                }
                node.remove_attr("target");
            } else if tag.eq_ignore_ascii_case("img") {
                let src = node.get_attr("src").unwrap_or_default();
                let abs = newsletter_abs_url(&src, &config.site_url, &config.base_path);
                if !newsletter_is_safe_url(&abs, false) {
                    dom::detach(&node);
                    continue;
                }
                let mut width = parse_php_int(node.get_attr("width").as_deref(), 0);
                if width <= 0
                    && let Some(uploads_root) = &config.uploads_root
                    && let Some(rel) = newsletter_rel_path(&src, &config.base_path)
                {
                    let rel_no_query = rel.split('?').next().unwrap_or("");
                    if let Some(detected) = probe_local_image_width(uploads_root, rel_no_query) {
                        width = detected as i32;
                    }
                }
                if width > 0 {
                    let clamped = (width as u32).min(NEWSLETTER_CONTENT_WIDTH);
                    node.set_attr("width", &clamped.to_string());
                }
                node.remove_attr("height");
                node.remove_attr("loading");
                node.remove_attr("srcset");
                node.set_attr("src", &abs);
            }
        }
        rewrite_links_and_images(&node, config);
    }
}

fn sanitize_all_attributes(parent: &Handle) {
    let children: Vec<Handle> = parent.children.borrow().clone();
    for node in children {
        if let NodeData::Element { attrs, .. } = &node.data {
            attrs.borrow_mut().retain(|attr| {
                let name = str::to_ascii_lowercase(&attr.name.local);
                let val = attr.value.as_ref();

                if name.starts_with("on") || UNSAFE_ATTRS.contains(&name.as_str()) {
                    return false;
                }
                if name == "style" {
                    let lowered = val.to_ascii_lowercase();
                    let compact = COMPACT_STRIP_RE.replace_all(&lowered, "");
                    if val.contains('\\') || DANGEROUS_STYLE_RE.is_match(&compact) {
                        return false;
                    }
                    return true;
                }
                if URL_ATTRS.contains(&name.as_str()) {
                    return newsletter_is_safe_url(val, name == "href");
                }
                true
            });
        }
        sanitize_all_attributes(&node);
    }
}

fn apply_inline_styles_and_strip_classes(
    parent: &Handle,
    in_presentation_table: bool,
    styles: &[(&str, String)],
) {
    let parent_is_li = parent
        .tag_name()
        .is_some_and(|t| t.eq_ignore_ascii_case("li"));
    let children: Vec<Handle> = parent.children.borrow().clone();

    for node in children {
        let mut child_in_pres = in_presentation_table;
        if let Some(tag) = node.tag_name() {
            let lower = tag.to_ascii_lowercase();
            if lower == "table"
                && node
                    .get_attr("role")
                    .is_some_and(|r| r.eq_ignore_ascii_case("presentation"))
            {
                child_in_pres = true;
            }

            if !child_in_pres
                && let Some((_, default_style)) = styles.iter().find(|(t, _)| *t == lower)
            {
                let tag_style = if (lower == "ul" || lower == "ol") && parent_is_li {
                    "margin:6px 0 0 0; padding-left:22px;"
                } else {
                    default_style.as_str()
                };
                let own = node.get_attr("style").unwrap_or_default();
                let own_trimmed = own.trim();
                let merged = if own_trimmed.is_empty() {
                    tag_style.to_string()
                } else {
                    format!("{tag_style} {own_trimmed}")
                };
                node.set_attr("style", &merged);
            }

            node.remove_attr("class");
        }

        apply_inline_styles_and_strip_classes(&node, child_in_pres, styles);
    }
}

fn collect_elements_by_tag(parent: &Handle, target: &str, out: &mut Vec<Handle>) {
    let children: Vec<Handle> = parent.children.borrow().clone();
    for node in children {
        if node
            .tag_name()
            .is_some_and(|t| t.eq_ignore_ascii_case(target))
        {
            out.push(node.clone());
        }
        collect_elements_by_tag(&node, target, out);
    }
}

/// Zero-dependency image width probe (PNG, GIF, JPEG, WebP) for local uploads so Outlook gets a
/// bounded `width` attribute without decoding full images. Rejects path traversal outside `root`.
fn probe_local_image_width(root: &Path, rel: &str) -> Option<u32> {
    if rel.is_empty() || rel.contains("..") || rel.contains('\\') || rel.starts_with('/') {
        return None;
    }
    let root_canon = root.canonicalize().ok()?;
    let candidate = root.join(rel).canonicalize().ok()?;
    if !candidate.starts_with(&root_canon) || !candidate.is_file() {
        return None;
    }

    let mut f = File::open(candidate).ok()?;
    let mut header = [0u8; 32];
    let n = f.read(&mut header).ok()?;
    if n < 10 {
        return None;
    }

    // PNG: 8-byte signature + IHDR width at bytes 16..20 (big-endian).
    if n >= 24 && &header[0..8] == b"\x89PNG\r\n\x1a\n" {
        return Some(u32::from_be_bytes([header[16], header[17], header[18], header[19]]));
    }

    // GIF87a / GIF89a: width at bytes 6..8 (little-endian).
    if (&header[0..6] == b"GIF87a" || &header[0..6] == b"GIF89a") && n >= 10 {
        return Some(u16::from_le_bytes([header[6], header[7]]) as u32);
    }

    // WebP (RIFF....WEBP): VP8 / VP8L / VP8X.
    if n >= 30 && &header[0..4] == b"RIFF" && &header[8..12] == b"WEBP" {
        let chunk = &header[12..16];
        if chunk == b"VP8X" {
            let w_minus_1 = u32::from_le_bytes([header[24], header[25], header[26], 0]);
            return Some(w_minus_1 + 1);
        }
        if chunk == b"VP8 " && header[23] == 0x9d && header[24] == 0x01 && header[25] == 0x2a {
            let w = u16::from_le_bytes([header[26], header[27]]) & 0x3fff;
            return Some(w as u32);
        }
        if chunk == b"VP8L" && header[20] == 0x2f {
            let bits = u32::from_le_bytes([header[21], header[22], header[23], header[24]]);
            return Some((bits & 0x3fff) + 1);
        }
    }

    // JPEG: scan SOF0..SOF3 markers inside the first 64 KiB.
    if header[0] == 0xff && header[1] == 0xd8 {
        let mut buf = Vec::with_capacity(n + 65536);
        buf.extend_from_slice(&header[..n]);
        let _ = f.take(65536).read_to_end(&mut buf);
        let mut idx = 2;
        while idx + 4 < buf.len() {
            if buf[idx] != 0xff {
                idx += 1;
                continue;
            }
            while idx < buf.len() && buf[idx] == 0xff {
                idx += 1;
            }
            if idx >= buf.len() {
                break;
            }
            let marker = buf[idx];
            idx += 1;
            if marker == 0xd9 || marker == 0xda {
                break;
            }
            if idx + 2 > buf.len() {
                break;
            }
            let seg_len = u16::from_be_bytes([buf[idx], buf[idx + 1]]) as usize;
            if seg_len < 2 || idx + seg_len > buf.len() {
                break;
            }
            if matches!(marker, 0xc0..=0xc3 | 0xc5..=0xc7 | 0xc9..=0xcb | 0xcd..=0xcf)
                && seg_len >= 7
            {
                let w = u16::from_be_bytes([buf[idx + 5], buf[idx + 6]]);
                return Some(w as u32);
            }
            idx += seg_len;
        }
    }

    None
}
