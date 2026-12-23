//! FeaturePolicy link-blocking abstraction and `<a href="...">` unwrapper matching
//! `includes/FeaturePolicy.php` (`isUrlBlocked`, `extractUrlPageSlug`, `sanitizeHtmlLinks`).

use std::collections::HashSet;
use std::sync::LazyLock;

use regex::Regex;
use url::Url;

use crate::html_util::decode_html_entities;

static NON_PAGE_SCHEME_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^(?:mailto|tel|javascript):").expect("valid regex"));
static PAGES_SLUG_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^/pages/([a-z0-9_-]+)(?:\.php)?(?:/|$)").expect("valid regex"));

/// Abstraction over AlteredCore's server-side `FeaturePolicy` so `content-html` remains decoupled
/// from database / settings storage while `backend/server` can plug in its real `FeaturePolicy`.
pub trait FeatureLinkPolicy: Send + Sync {
    /// Returns `true` if links to `url` should be stripped/neutralized because the target feature
    /// or page is disabled or hidden.
    fn is_url_blocked(&self, url: &str) -> bool;

    /// Returns `true` if `path` is enabled (defaults to `!self.is_url_blocked(path)`).
    fn is_path_enabled(&self, path: &str) -> bool {
        !self.is_url_blocked(path)
    }

    /// Returns `true` if the named feature module is enabled (defaults to `true`).
    fn is_feature_enabled(&self, _feature_id: &str) -> bool {
        true
    }
}

/// No-op policy that permits all URLs and features.
#[derive(Debug, Default, Clone, Copy)]
pub struct AllowAllPolicy;

impl FeatureLinkPolicy for AllowAllPolicy {
    fn is_url_blocked(&self, _url: &str) -> bool {
        false
    }
}

/// Closure-backed [`FeatureLinkPolicy`] for ergonomic integration in callers and tests.
pub struct FnLinkPolicy<F>
where
    F: Fn(&str) -> bool + Send + Sync,
{
    is_blocked: F,
}

impl<F> FnLinkPolicy<F>
where
    F: Fn(&str) -> bool + Send + Sync,
{
    /// Wrap a predicate `is_blocked(url) -> bool`.
    pub fn new(is_blocked: F) -> Self {
        Self { is_blocked }
    }
}

impl<F> FeatureLinkPolicy for FnLinkPolicy<F>
where
    F: Fn(&str) -> bool + Send + Sync,
{
    fn is_url_blocked(&self, url: &str) -> bool {
        (self.is_blocked)(url)
    }
}

/// Standalone slug-blocklist policy implementing `FeaturePolicy::extractUrlPageSlug` and alias
/// expansion from `includes/FeaturePolicy.php`.
#[derive(Debug, Clone, Default)]
pub struct SlugBlocklistPolicy {
    blocked_slugs: HashSet<String>,
    disabled_features: HashSet<String>,
    base_url: String,
    server_host: String,
}

impl SlugBlocklistPolicy {
    /// Create a policy blocking the given page slugs (case-insensitive).
    pub fn new<I, S>(blocked_slugs: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        let blocked_slugs = blocked_slugs
            .into_iter()
            .map(|s| s.into().trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty())
            .collect();
        Self {
            blocked_slugs,
            disabled_features: HashSet::new(),
            base_url: String::new(),
            server_host: String::new(),
        }
    }

    /// Expand blocked slugs using bidirectional slug alias groups (e.g. `[["decks", "rebuilder"]]`).
    pub fn with_alias_groups<G, S>(mut self, alias_groups: G) -> Self
    where
        G: IntoIterator<Item = Vec<S>>,
        S: AsRef<str>,
    {
        for group in alias_groups {
            let lowered: Vec<String> = group
                .iter()
                .map(|s| s.as_ref().trim().to_ascii_lowercase())
                .filter(|s| !s.is_empty())
                .collect();
            if lowered.iter().any(|s| self.blocked_slugs.contains(s)) {
                for alias in lowered {
                    self.blocked_slugs.insert(alias);
                }
            }
        }
        self
    }

    /// Mark feature IDs as disabled for [`FeatureLinkPolicy::is_feature_enabled`].
    pub fn with_disabled_features<I, S>(mut self, feature_ids: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.disabled_features = feature_ids
            .into_iter()
            .map(|s| s.into().trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        self
    }

    /// Set the site's `BASE_URL` (e.g. `""`, `"/sub"`, or `"https://altered.re/sub"`).
    pub fn with_base_url(mut self, base_url: impl Into<String>) -> Self {
        self.base_url = base_url.into().trim_end_matches('/').to_string();
        self
    }

    /// Set the current server host (without port) for recognizing absolute same-site links.
    pub fn with_server_host(mut self, server_host: impl Into<String>) -> Self {
        let host = server_host.into();
        let trimmed = host.trim();
        let without_port = trimmed
            .rsplit_once(':')
            .filter(|(_, p)| p.chars().all(|c| c.is_ascii_digit()))
            .map(|(h, _)| h)
            .unwrap_or(trimmed);
        self.server_host = without_port.to_ascii_lowercase();
        self
    }

    /// Return the resolved set of blocked page slugs.
    pub fn blocked_slugs(&self) -> &HashSet<String> {
        &self.blocked_slugs
    }
}

impl FeatureLinkPolicy for SlugBlocklistPolicy {
    fn is_url_blocked(&self, url: &str) -> bool {
        if self.blocked_slugs.is_empty() {
            return false;
        }
        extract_url_page_slug(url, &self.base_url, &self.server_host)
            .is_some_and(|slug| self.blocked_slugs.contains(&slug))
    }

    fn is_feature_enabled(&self, feature_id: &str) -> bool {
        !self.disabled_features.contains(feature_id)
    }
}

/// Extract the `/pages/<slug>` slug from a same-site URL, or `None` for external / non-page URLs.
///
/// Mirrors `FeaturePolicy::extractUrlPageSlug()` in `includes/FeaturePolicy.php`.
pub fn extract_url_page_slug(url: &str, base_url: &str, server_host: &str) -> Option<String> {
    let url = url.trim();
    if url.is_empty() || url == "#" || NON_PAGE_SCHEME_RE.is_match(url) {
        return None;
    }

    let base = base_url.trim_end_matches('/');
    let lower = url.to_ascii_lowercase();
    let path: String = if lower.starts_with("http://")
        || lower.starts_with("https://")
        || url.starts_with("//")
    {
        let parse_target = if url.starts_with("//") {
            format!("https:{url}")
        } else {
            url.to_string()
        };
        let parsed = Url::parse(&parse_target).ok()?;
        let url_host = parsed.host_str()?.to_ascii_lowercase();
        if url_host.is_empty() {
            return None;
        }

        let mut allowed_hosts = HashSet::new();
        if !base.is_empty()
            && (base.to_ascii_lowercase().starts_with("http://")
                || base.to_ascii_lowercase().starts_with("https://"))
            && let Ok(parsed_base) = Url::parse(base)
            && let Some(bh) = parsed_base.host_str()
            && !bh.is_empty()
        {
            allowed_hosts.insert(bh.to_ascii_lowercase());
        }
        let srv = server_host.trim();
        let srv_host = srv
            .rsplit_once(':')
            .filter(|(_, p)| p.chars().all(|c| c.is_ascii_digit()))
            .map(|(h, _)| h)
            .unwrap_or(srv)
            .to_ascii_lowercase();
        if !srv_host.is_empty() {
            allowed_hosts.insert(srv_host);
        }
        if !allowed_hosts.contains(&url_host) {
            return None;
        }

        let mut p = parsed.path().to_string();
        if let Ok(parsed_base) = Url::parse(base) {
            let base_path = parsed_base.path().trim_end_matches('/');
            if !base_path.is_empty() && p.starts_with(&format!("{base_path}/")) {
                p = p[base_path.len()..].to_string();
            }
        }
        p
    } else {
        let mut p = url
            .split(['?', '#'])
            .next()
            .unwrap_or("")
            .to_string();
        if !base.is_empty() && p.starts_with(&format!("{base}/")) {
            p = p[base.len()..].to_string();
        }
        if !p.is_empty() && !p.starts_with('/') {
            p.insert(0, '/');
        }
        p
    };

    PAGES_SLUG_RE
        .captures(&path)
        .map(|caps| caps[1].to_ascii_lowercase())
}

/// Unwrap `<a href="/pages/<blocked>">...</a>` anchors in rendered CMS HTML so prose stays intact
/// while dead links to disabled features disappear.
///
/// Ignores `data-href` and other prefixed attributes (WPC-018), matching
/// `FeaturePolicy::sanitizeHtmlLinks()` in `includes/FeaturePolicy.php`.
pub fn sanitize_html_links(html: &str, policy: &dyn FeatureLinkPolicy) -> String {
    if html.is_empty() {
        return String::new();
    }

    let bytes = html.as_bytes();
    let len = bytes.len();
    let mut out = String::with_capacity(len);
    let mut i = 0;

    while i < len {
        // Look for `<a` followed by ASCII whitespace (an `<a ...>` with attributes).
        if bytes[i] == b'<'
            && i + 2 < len
            && (bytes[i + 1] == b'a' || bytes[i + 1] == b'A')
            && bytes[i + 2].is_ascii_whitespace()
            && let Some((open_end, href_opt)) = parse_anchor_open_tag(html, i)
            && let Some((close_start, close_end)) = find_anchor_close_tag(html, open_end)
        {
            if let Some(raw_href) = href_opt {
                let decoded_href = decode_html_entities(&raw_href);
                if policy.is_url_blocked(&decoded_href) {
                    // Unwrap: emit inner content (recursively sanitizing any nested anchors if any).
                    out.push_str(&html[open_end..close_start]);
                    i = close_end;
                    continue;
                }
            }
            out.push_str(&html[i..close_end]);
            i = close_end;
            continue;
        }

        let ch = html[i..].chars().next().expect("valid utf-8");
        out.push(ch);
        i += ch.len_utf8();
    }

    out
}

/// Parse an opening `<a ...>` tag starting at `start` (pointing at `<`).
/// Returns `(index_after_gt, Option<raw_href_value>)`.
fn parse_anchor_open_tag(html: &str, start: usize) -> Option<(usize, Option<String>)> {
    let bytes = html.as_bytes();
    let len = bytes.len();
    let mut pos = start + 2; // skip `<a`
    let mut href: Option<String> = None;

    while pos < len {
        // Skip whitespace between attributes.
        while pos < len && bytes[pos].is_ascii_whitespace() {
            pos += 1;
        }
        if pos >= len {
            return None;
        }
        if bytes[pos] == b'>' {
            return Some((pos + 1, href));
        }
        if bytes[pos] == b'/' && pos + 1 < len && bytes[pos + 1] == b'>' {
            return Some((pos + 2, href));
        }

        // Read attribute name.
        let name_start = pos;
        while pos < len
            && !bytes[pos].is_ascii_whitespace()
            && bytes[pos] != b'='
            && bytes[pos] != b'>'
            && bytes[pos] != b'/'
        {
            pos += 1;
        }
        let attr_name = &html[name_start..pos];

        // Skip whitespace after attribute name.
        while pos < len && bytes[pos].is_ascii_whitespace() {
            pos += 1;
        }

        let mut attr_val: Option<&str> = None;
        if pos < len && bytes[pos] == b'=' {
            pos += 1;
            while pos < len && bytes[pos].is_ascii_whitespace() {
                pos += 1;
            }
            if pos >= len {
                return None;
            }
            if bytes[pos] == b'"' || bytes[pos] == b'\'' {
                let quote = bytes[pos];
                pos += 1;
                let val_start = pos;
                while pos < len && bytes[pos] != quote {
                    pos += 1;
                }
                if pos >= len {
                    return None;
                }
                attr_val = Some(&html[val_start..pos]);
                pos += 1; // skip closing quote
            } else {
                let val_start = pos;
                while pos < len
                    && !bytes[pos].is_ascii_whitespace()
                    && !matches!(bytes[pos], b'>' | b'"' | b'\'' | b'<' | b'=' | b'`')
                {
                    pos += 1;
                }
                attr_val = Some(&html[val_start..pos]);
            }
        }

        // Only match exact `href` attribute (never `data-href`, `xlink:href`, etc.).
        if attr_name.eq_ignore_ascii_case("href")
            && href.is_none()
            && let Some(val) = attr_val
        {
            href = Some(val.to_string());
        }

        // Guard against stalled loop on unexpected characters.
        if pos == name_start {
            pos += 1;
        }
    }

    None
}

/// Find the next case-insensitive `</a>` closing tag starting from `from`.
/// Returns `(start_of_closing_tag, index_after_closing_tag)`.
fn find_anchor_close_tag(html: &str, from: usize) -> Option<(usize, usize)> {
    let bytes = html.as_bytes();
    let len = bytes.len();
    let mut pos = from;
    while pos + 3 < len {
        if bytes[pos] == b'<'
            && bytes[pos + 1] == b'/'
            && (bytes[pos + 2] == b'a' || bytes[pos + 2] == b'A')
        {
            let mut end = pos + 3;
            while end < len && bytes[end].is_ascii_whitespace() {
                end += 1;
            }
            if end < len && bytes[end] == b'>' {
                return Some((pos, end + 1));
            }
        }
        pos += 1;
    }
    None
}
