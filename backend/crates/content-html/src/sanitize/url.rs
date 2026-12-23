use std::sync::LazyLock;

use regex::Regex;
use url::Url;

static SCHEME_PROBE_STRIP_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[\x00-\x20\x7F]+").expect("valid regex"));
static CTRL_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[\x00-\x1F\x7F]").expect("valid regex"));
static YOUTUBE_IFRAME_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"^https://www\.youtube(?:-nocookie)?\.com/embed/[a-zA-Z0-9_-]{6,64}(?:\?[a-zA-Z0-9_=&;.%+-]*)?$",
    )
    .expect("valid regex")
});
static DATA_IMAGE_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^data:image/(?:png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=\s]+$")
        .expect("valid regex")
});
static MAILTO_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^mailto:[^\s]+$").expect("valid regex"));
static TEL_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^tel:[+0-9().\s-]+$").expect("valid regex"));
static SCHEME_PREFIX_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^([a-zA-Z][a-zA-Z0-9+.-]*):").expect("valid regex"));
static SRCSET_DESC_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[0-9]+(?:\.[0-9]+)?[wx]$").expect("valid regex"));

/// Context in which an HTML URL attribute is being validated.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UrlContext {
    /// `<a href>`, `<blockquote cite>`, `<q cite>`, `<del cite>`, `<ins cite>`.
    Href,
    /// `<img src>`, `<img srcset>`, `<video poster>`.
    Img,
    /// `<video src>`, `<audio src>`, `<source src>`, `<track src>`, `<script src>`.
    Media,
    /// `<iframe src>` — strictly restricted to YouTube embed URLs.
    Iframe,
}

/// Validate a URL attribute value inside rich HTML content.
///
/// Mirrors `_acSanitizeHtmlUrl()` in `admin/includes/content-sanitize.php`, and additionally
/// explicitly rejects protocol-relative `//` and `/\` URLs.
pub fn sanitize_html_url(raw_url: &str, context: UrlContext) -> Option<String> {
    let url = raw_url.trim();
    if url.is_empty() {
        return None;
    }

    // Strip control chars/whitespace when inspecting scheme (browsers ignore ASCII tabs/newlines).
    let scheme_probe = SCHEME_PROBE_STRIP_RE.replace_all(url, "");

    if context == UrlContext::Iframe {
        return YOUTUBE_IFRAME_RE.is_match(url).then(|| url.to_string());
    }

    if context == UrlContext::Img && DATA_IMAGE_RE.is_match(url) {
        return Some(url.to_string());
    }

    if CTRL_RE.is_match(url) {
        return None;
    }

    if context == UrlContext::Href {
        if url.starts_with('#') {
            return Some(url.to_string());
        }
        if MAILTO_RE.is_match(&scheme_probe) {
            return Some(url.to_string());
        }
        if TEL_RE.is_match(url) {
            return Some(url.to_string());
        }
    }

    // Reject protocol-relative `//` and `/\` explicitly before relative path checks.
    if url.starts_with("//") || url.starts_with("/\\") {
        return None;
    }

    // Safe single-slash relative path.
    if url.starts_with('/') {
        return Some(url.to_string());
    }

    // Check explicit URI scheme (reject javascript:, vbscript:, data:, file:, ftp:, etc.).
    if let Some(caps) = SCHEME_PREFIX_RE.captures(&scheme_probe) {
        let scheme = caps[1].to_ascii_lowercase();
        if scheme != "http" && scheme != "https" {
            return None;
        }
        // Require a valid http(s) URL with non-empty host (rejects `http:/evil`, `https://`, etc.).
        if !url.to_ascii_lowercase().starts_with(&format!("{scheme}://")) {
            return None;
        }
        let parsed = Url::parse(url).ok()?;
        if parsed.host_str().is_none_or(str::is_empty) {
            return None;
        }
        return Some(url.to_string());
    }

    // Plain relative path without leading slash (e.g. `uploads/editor/foo.webp`) — reject traversal.
    if url.contains('\\') || url.contains("..") {
        return None;
    }

    Some(url.to_string())
}

/// Sanitize an HTML `srcset` attribute value (comma-separated URL + optional width/density descriptor).
///
/// Mirrors `_acSanitizeSrcset()` in `admin/includes/content-sanitize.php`.
pub fn sanitize_srcset(raw: &str) -> Option<String> {
    let mut out = Vec::new();
    for part in raw.split(',') {
        let part = part.trim();
        if part.is_empty() {
            continue;
        }
        let mut iter = part.splitn(2, char::is_whitespace);
        let url_part = iter.next().unwrap_or("");
        if url_part.is_empty() {
            continue;
        }
        let Some(safe_url) = sanitize_html_url(url_part, UrlContext::Img) else {
            continue;
        };
        if let Some(rest) = iter.next() {
            let desc = rest.trim();
            if desc.is_empty() {
                out.push(safe_url);
            } else if SRCSET_DESC_RE.is_match(desc) {
                out.push(format!("{safe_url} {desc}"));
            } else {
                continue;
            }
        } else {
            out.push(safe_url);
        }
    }
    (!out.is_empty()).then(|| out.join(", "))
}
