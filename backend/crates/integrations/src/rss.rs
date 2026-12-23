//! SSRF-safe inbound RSS 2.0 / Atom aggregator and outbound RSS 2.0 + Media RSS builder.
//!
//! Direct Rust port of `includes/rss.php` and `pages/rss.php`.

use std::sync::{Arc, LazyLock, OnceLock};
use std::time::Duration;

use chrono::{DateTime, NaiveDate, NaiveDateTime, Utc};
use md5::{Digest as _, Md5};
use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, utf8_percent_encode};
use quick_xml::NsReader;
use quick_xml::events::Event;
use quick_xml::name::ResolveResult;
use regex::Regex;
use reqwest::Client;
use safe_http::{
    SafeClientConfig, SafeHttpError, SafeHttpPolicy, SafeResolvedUrl, build_pinned_client,
    build_safe_client, read_capped_bytes, validate_url_syntax,
};
use serde::{Deserialize, Serialize};
use url::Url;

use crate::error::RssError;
use crate::safe_url::{DnsResolver, ResolvedSafeUrl, is_public_ip_str, resolve_safe_url};

/// Default User-Agent for outbound RSS fetches (RAA-043: omits runtime version info).
pub const DEFAULT_RSS_USER_AGENT: &str = "alteredcore.org/rss-fetcher";
/// Default response size cap (2 MiB, matching `rssSafeHttpFetch`).
pub const DEFAULT_RSS_MAX_BYTES: usize = 2_097_152;
/// Default request timeout (10s, matching `rssSafeHttpFetch`).
pub const DEFAULT_RSS_TIMEOUT: Duration = Duration::from_secs(10);

const RSS_ACCEPT_HEADER: &str =
    "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.1";

const MEDIA_NAMESPACES: [&str; 4] = [
    "http://search.yahoo.com/mrss/",
    "http://search.yahoo.com/mrss",
    "http://video.search.yahoo.com/mrss/",
    "http://video.search.yahoo.com/mrss",
];

const CONTENT_NAMESPACE: &str = "http://purl.org/rss/1.0/modules/content/";

const RAWURLENCODE_SET: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'_')
    .remove(b'.')
    .remove(b'~');

static DOCTYPE_OR_ENTITY_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)<!\s*(?:DOCTYPE|ENTITY)\b").expect("valid regex"));
static IDENT_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[A-Za-z_][A-Za-z0-9_-]{0,63}$").expect("valid regex"));
static IMG_SRC_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?i)<img\b[^>]+\bsrc=["']([^"'>\s]+)["']"#).expect("valid regex")
});
static HTML_TAG_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?s)<[^>]*>").expect("valid regex"));

/// Configurable field mapping matching `{prefix}rss_feeds.map_*` columns.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RssFieldMapping {
    pub map_title: String,
    pub map_link: String,
    pub map_description: String,
    pub map_image: String,
    pub map_date: String,
}

impl Default for RssFieldMapping {
    fn default() -> Self {
        Self {
            map_title: "title".to_string(),
            map_link: "link".to_string(),
            map_description: "description".to_string(),
            map_image: String::new(),
            map_date: "pubDate".to_string(),
        }
    }
}

/// One normalized RSS/Atom entry ready to upsert into `{prefix}rss_cache`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RssFeedItem {
    pub guid: String,
    /// Lowercase 32-char MD5 hex of the untrimmed-length raw GUID (`md5($guid)` in PHP).
    pub guid_hash: String,
    pub title: String,
    pub link: String,
    pub description: Option<String>,
    pub image: Option<String>,
    pub published_at: DateTime<Utc>,
    /// `YYYY-MM-DD HH:MM:SS` UTC timestamp for MySQL `rss_cache.published_at`.
    pub published_at_mysql: String,
}

/// Configuration for [`RssFetcher`].
#[derive(Debug, Clone)]
pub struct RssFetcherConfig {
    pub user_agent: String,
    pub max_bytes: usize,
    pub timeout: Duration,
}

impl Default for RssFetcherConfig {
    fn default() -> Self {
        Self {
            user_agent: DEFAULT_RSS_USER_AGENT.to_string(),
            max_bytes: DEFAULT_RSS_MAX_BYTES,
            timeout: DEFAULT_RSS_TIMEOUT,
        }
    }
}

/// True only when `ip` is a globally routable public IPv4 or IPv6 address (`rssIsPublicIp`).
#[must_use]
pub fn rss_is_public_ip(ip: &str) -> bool {
    is_public_ip_str(ip)
}

/// Validate an RSS feed URL against SSRF and resolve its DNS fail-closed (`rssResolveSafeUrl`).
pub async fn rss_resolve_safe_url(
    url: &str,
    resolver: &dyn DnsResolver,
) -> Option<ResolvedSafeUrl> {
    resolve_safe_url(url, &["http", "https"], &[80, 443], false, resolver).await
}

/// Validate an RSS item `link` or `image` URL to allow only `http://` and `https://` (`rssSanitizeItemUrl`).
#[must_use]
pub fn rss_sanitize_item_url(url: Option<&str>) -> Option<String> {
    let trimmed = url?.trim();
    if trimmed.is_empty() || trimmed.bytes().any(|b| b <= 0x1f || b == 0x7f) {
        return None;
    }
    let parsed = Url::parse(trimmed).ok()?;
    let scheme = parsed.scheme();
    if !scheme.eq_ignore_ascii_case("http") && !scheme.eq_ignore_ascii_case("https") {
        return None;
    }
    Some(trimmed.to_string())
}

/// Compute the 32-char lowercase MD5 hash matching PHP `md5($guid)` for `rss_cache.guid_hash`.
#[must_use]
pub fn rss_guid_hash(guid: &str) -> String {
    let digest = Md5::digest(guid.as_bytes());
    let mut out = String::with_capacity(32);
    for byte in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{byte:02x}");
    }
    out
}

/// Validate an admin-configured `map_*` field selector (RAA-043 parity).
#[must_use]
pub fn is_valid_map_field(field_name: &str) -> bool {
    if field_name.is_empty() {
        return true;
    }
    if matches!(field_name, "link" | "enclosure" | "content:encoded") {
        return true;
    }
    if let Some(local) = field_name.strip_prefix("media:") {
        return IDENT_RE.is_match(local);
    }
    IDENT_RE.is_match(field_name)
}

/// Backoff offset (in minutes) subtracted from `NOW()` on feed fetch failure (`fetchRssFeed` RAA-008).
///
/// Backs off failed feeds for 5 minutes (or `refresh_minutes` if smaller).
#[must_use]
pub fn compute_failed_backoff_minutes(refresh_minutes: u16) -> u16 {
    refresh_minutes.max(1).saturating_sub(5)
}

/// SSRF-safe RSS/Atom HTTP fetcher with reusable DNS-pinning client (`safe-http`),
/// no redirects, and strict streaming response byte capping.
#[derive(Debug, Clone)]
pub struct RssFetcher {
    config: RssFetcherConfig,
    client: OnceLock<Client>,
}

impl Default for RssFetcher {
    fn default() -> Self {
        Self::new(RssFetcherConfig::default())
    }
}

impl RssFetcher {
    #[must_use]
    pub fn new(config: RssFetcherConfig) -> Self {
        Self {
            config,
            client: OnceLock::new(),
        }
    }

    fn shared_client(&self) -> Result<&Client, RssError> {
        if let Some(client) = self.client.get() {
            return Ok(client);
        }
        let timeout = self.config.timeout.max(Duration::from_secs(1));
        let client_cfg = SafeClientConfig {
            timeout,
            connect_timeout: timeout.min(Duration::from_secs(5)),
            user_agent: None,
            extra_ca_cert_pem: None,
            policy: SafeHttpPolicy::strict(),
        };
        let built = build_safe_client(&client_cfg, Arc::new(safe_http::SystemDnsResolver))
            .map_err(map_safe_http_err)?;
        let _ = self.client.set(built);
        Ok(self.client.get().expect("client initialized"))
    }

    /// Fetch raw feed XML safely using a reusable DNS-pinning `safe-http` client.
    pub async fn fetch_raw(&self, url: &str) -> Result<String, RssError> {
        let (_, clean_url, _, _) = validate_url_syntax(url, &SafeHttpPolicy::strict())
            .map_err(|_| RssError::UnsafeUrl(url.to_string()))?;
        let client = self.shared_client()?;
        self.send_capped_get(client, &clean_url).await
    }

    /// Fetch raw feed XML safely using an injectable [`DnsResolver`].
    pub async fn fetch_raw_with_resolver(
        &self,
        url: &str,
        resolver: &dyn DnsResolver,
    ) -> Result<String, RssError> {
        let resolved = rss_resolve_safe_url(url, resolver)
            .await
            .ok_or_else(|| RssError::UnsafeUrl(url.to_string()))?;

        self.fetch_pinned(&resolved).await
    }

    /// Fetch and parse a feed using system DNS and the supplied field mapping.
    pub async fn fetch_and_parse(
        &self,
        url: &str,
        mapping: &RssFieldMapping,
        now: DateTime<Utc>,
    ) -> Result<Vec<RssFeedItem>, RssError> {
        let raw = self.fetch_raw(url).await?;
        parse_feed_xml(&raw, mapping, now)
    }

    /// Execute an HTTP GET against a pre-validated [`ResolvedSafeUrl`] with pinned socket addresses.
    pub async fn fetch_pinned(&self, resolved: &ResolvedSafeUrl) -> Result<String, RssError> {
        let timeout = self.config.timeout.max(Duration::from_secs(1));
        let connect_timeout = timeout.min(Duration::from_secs(5));
        let parsed = Url::parse(&resolved.url).map_err(|_| RssError::UnsafeUrl(resolved.url.clone()))?;
        let safe_resolved = SafeResolvedUrl {
            url: parsed,
            raw_url: resolved.url.clone(),
            host: resolved.host.clone(),
            port: resolved.port,
            ips: resolved.ips.clone(),
        };
        let client = build_pinned_client(&safe_resolved, timeout, connect_timeout, None, None)
            .map_err(map_safe_http_err)?;
        self.send_capped_get(&client, &resolved.url).await
    }

    /// Low-level capped GET helper (shared with tests hitting local loopback servers).
    pub async fn send_capped_get(&self, client: &Client, url: &str) -> Result<String, RssError> {
        let resp = client
            .get(url)
            .header(reqwest::header::USER_AGENT, &self.config.user_agent)
            .header(reqwest::header::ACCEPT, RSS_ACCEPT_HEADER)
            .send()
            .await
            .map_err(RssError::Transport)?;

        let status = resp.status().as_u16();
        if !(200..300).contains(&status) {
            return Err(RssError::HttpStatus(status));
        }

        let max_bytes = self.config.max_bytes.max(1);
        let buf = read_capped_bytes(resp, max_bytes)
            .await
            .map_err(map_safe_http_err)?;

        let body = String::from_utf8_lossy(&buf).into_owned();
        if body.trim().is_empty() {
            return Err(RssError::EmptyResponse);
        }
        Ok(body)
    }
}

fn map_safe_http_err(err: SafeHttpError) -> RssError {
    match err {
        SafeHttpError::Blocked { url, .. } => RssError::UnsafeUrl(url),
        SafeHttpError::DnsFailure { host, .. } => RssError::UnsafeUrl(host),
        SafeHttpError::ClientInit(e) => RssError::ClientInit(e),
        SafeHttpError::Transport(e) => RssError::Transport(e),
        SafeHttpError::ResponseTooLarge { max_bytes } => RssError::ResponseTooLarge { max_bytes },
    }
}

/// Lightweight parsed XML child node inside an RSS `<item>` or Atom `<entry>`.
#[derive(Debug, Clone)]
struct XmlChild {
    namespace: Option<String>,
    local_name: String,
    attrs: Vec<(String, String)>,
    text: String,
}

impl XmlChild {
    fn attr(&self, name: &str) -> Option<&str> {
        self.attrs
            .iter()
            .find(|(k, _)| k == name)
            .map(|(_, v)| v.as_str())
    }
}

/// Parse RSS 2.0 (`<channel><item>`) or Atom (`<feed><entry>`) XML into normalized [`RssFeedItem`]s.
///
/// Rejects `<!DOCTYPE` and `<!ENTITY` declarations before parsing (RAA-004 / XXE protection).
pub fn parse_feed_xml(
    raw_xml: &str,
    mapping: &RssFieldMapping,
    now: DateTime<Utc>,
) -> Result<Vec<RssFeedItem>, RssError> {
    if DOCTYPE_OR_ENTITY_RE.is_match(raw_xml) {
        return Err(RssError::DisallowedXmlDeclaration);
    }

    let raw_items = extract_xml_items(raw_xml)?;
    let mut out = Vec::with_capacity(raw_items.len());

    for children in &raw_items {
        let mut guid = find_plain_text(children, "guid")
            .or_else(|| find_plain_text(children, "id"))
            .unwrap_or_default();
        if guid.is_empty() {
            guid = extract_field(children, &mapping.map_link).unwrap_or_default();
        }
        if guid.is_empty() {
            continue;
        }

        let guid_hash = rss_guid_hash(&guid);
        let guid_truncated = truncate_chars(&guid, 2048);

        let title_raw = extract_field(children, &mapping.map_title).unwrap_or_default();
        let title = truncate_chars(&title_raw, 500);

        let link_raw = extract_field(children, &mapping.map_link);
        let link = rss_sanitize_item_url(link_raw.as_deref())
            .map(|u| truncate_chars(&u, 2048))
            .unwrap_or_default();

        let description = extract_field(children, &mapping.map_description).map(|raw_desc| {
            let plain = strip_tags_and_decode(&raw_desc);
            truncate_chars(plain.trim(), 1000)
        });

        let image = if !mapping.map_image.is_empty() {
            extract_field(children, &mapping.map_image)
                .and_then(|u| rss_sanitize_item_url(Some(&u)))
                .map(|u| truncate_chars(&u, 2048))
        } else {
            None
        };

        let published_at = extract_field(children, &mapping.map_date)
            .and_then(|d| parse_feed_datetime(&d))
            .unwrap_or(now);

        let published_at_mysql = published_at.format("%Y-%m-%d %H:%M:%S").to_string();

        out.push(RssFeedItem {
            guid: guid_truncated,
            guid_hash,
            title,
            link,
            description,
            image,
            published_at,
            published_at_mysql,
        });
    }

    Ok(out)
}

fn extract_xml_items(raw_xml: &str) -> Result<Vec<Vec<XmlChild>>, RssError> {
    let mut reader = NsReader::from_str(raw_xml);
    reader.config_mut().trim_text(false);

    let mut items: Vec<Vec<XmlChild>> = Vec::new();
    let mut stack: Vec<String> = Vec::new();
    let mut in_item = false;
    let mut item_depth: usize = 0;
    let mut current_children: Vec<XmlChild> = Vec::new();
    let mut active_child: Option<XmlChild> = None;

    loop {
        let event = reader
            .read_resolved_event()
            .map_err(|e| RssError::XmlParse(e.to_string()))?;

        match event {
            (_, Event::Eof) => break,
            (ns, Event::Start(ref e)) => {
                let local = String::from_utf8_lossy(e.local_name().as_ref()).into_owned();
                let ns_str = resolve_ns(ns);
                let depth = stack.len();

                if !in_item && is_item_element(&stack, &local) {
                    in_item = true;
                    item_depth = depth;
                    current_children.clear();
                } else if in_item && depth == item_depth + 1 {
                    active_child = Some(XmlChild {
                        namespace: ns_str,
                        local_name: local.clone(),
                        attrs: collect_attrs(e, &reader),
                        text: String::new(),
                    });
                }

                stack.push(local);
            }
            (ns, Event::Empty(ref e)) => {
                let local = String::from_utf8_lossy(e.local_name().as_ref()).into_owned();
                let ns_str = resolve_ns(ns);
                let depth = stack.len();

                if in_item && depth == item_depth + 1 {
                    current_children.push(XmlChild {
                        namespace: ns_str,
                        local_name: local,
                        attrs: collect_attrs(e, &reader),
                        text: String::new(),
                    });
                }
            }
            (_, Event::Text(ref e)) => {
                if let Some(ref mut child) = active_child {
                    let unescaped = e
                        .unescape()
                        .map_err(|err| RssError::XmlParse(err.to_string()))?;
                    child.text.push_str(&unescaped);
                }
            }
            (_, Event::CData(ref e)) => {
                if let Some(ref mut child) = active_child {
                    child.text.push_str(&String::from_utf8_lossy(e.as_ref()));
                }
            }
            (_, Event::End(_)) => {
                stack.pop();
                let depth = stack.len();
                if in_item {
                    if depth == item_depth + 1 {
                        if let Some(child) = active_child.take() {
                            current_children.push(child);
                        }
                    } else if depth == item_depth {
                        items.push(std::mem::take(&mut current_children));
                        in_item = false;
                    }
                }
            }
            _ => {}
        }
    }

    Ok(items)
}

fn is_item_element(stack: &[String], local: &str) -> bool {
    // RSS 2.0: <rss><channel><item>
    if local == "item" && stack.len() == 2 && stack[1] == "channel" {
        return true;
    }
    // Atom: <feed><entry>
    if local == "entry" && stack.len() == 1 && stack[0] == "feed" {
        return true;
    }
    false
}

fn resolve_ns(ns: ResolveResult<'_>) -> Option<String> {
    match ns {
        ResolveResult::Bound(n) => Some(String::from_utf8_lossy(n.as_ref()).into_owned()),
        ResolveResult::Unbound | ResolveResult::Unknown(_) => None,
    }
}

fn collect_attrs(
    e: &quick_xml::events::BytesStart<'_>,
    reader: &NsReader<&[u8]>,
) -> Vec<(String, String)> {
    let mut attrs = Vec::new();
    for attr in e.attributes().flatten() {
        let key = String::from_utf8_lossy(attr.key.local_name().as_ref()).into_owned();
        if let Ok(val) = attr.decode_and_unescape_value(reader.decoder()) {
            attrs.push((key, val.into_owned()));
        }
    }
    attrs
}

fn find_plain_text(children: &[XmlChild], name: &str) -> Option<String> {
    children
        .iter()
        .find(|c| c.local_name == name && c.namespace.as_deref() != Some(CONTENT_NAMESPACE))
        .map(|c| c.text.trim().to_string())
        .filter(|s| !s.is_empty())
}

/// Extract a named field from parsed RSS/Atom item children, matching `extractRssField()`.
fn extract_field(children: &[XmlChild], field_name: &str) -> Option<String> {
    if field_name.is_empty() {
        return None;
    }

    // Atom <link href="..." rel="alternate"/> vs RSS <link>URL</link>
    if field_name == "link" {
        let mut first_href: Option<String> = None;
        for child in children.iter().filter(|c| c.local_name == "link") {
            if let Some(href) = child.attr("href").filter(|h| !h.is_empty()) {
                let rel = child.attr("rel").unwrap_or("alternate");
                if rel == "alternate" || rel.is_empty() {
                    return Some(href.to_string());
                }
                if first_href.is_none() {
                    first_href = Some(href.to_string());
                }
            }
        }
        if first_href.is_some() {
            return first_href;
        }
        return find_plain_text(children, "link");
    }

    // <enclosure url="..."/>
    if field_name == "enclosure" {
        return children
            .iter()
            .find(|c| c.local_name == "enclosure")
            .and_then(|c| c.attr("url"))
            .filter(|u| !u.is_empty())
            .map(ToOwned::to_owned);
    }

    // media:* (Yahoo Media RSS namespace)
    if let Some(local_name) = field_name.strip_prefix("media:") {
        if !IDENT_RE.is_match(local_name) {
            return None;
        }
        for uri in MEDIA_NAMESPACES {
            if let Some(child) = children
                .iter()
                .find(|c| c.local_name == local_name && c.namespace.as_deref() == Some(uri))
            {
                return child
                    .attr("url")
                    .filter(|u| !u.is_empty())
                    .map(ToOwned::to_owned);
            }
        }
        return None;
    }

    // content:encoded — extract first <img src> from HTML body
    if field_name == "content:encoded" {
        let child = children.iter().find(|c| {
            c.local_name == "encoded" && c.namespace.as_deref() == Some(CONTENT_NAMESPACE)
        })?;
        let caps = IMG_SRC_RE.captures(&child.text)?;
        let src = caps.get(1)?.as_str();
        return (!src.is_empty()).then(|| src.to_string());
    }

    // Regular text element — reject invalid characters/XPath expressions (RAA-043)
    if !IDENT_RE.is_match(field_name) {
        return None;
    }
    find_plain_text(children, field_name)
}

fn parse_feed_datetime(raw: &str) -> Option<DateTime<Utc>> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(dt) = DateTime::parse_from_rfc2822(trimmed) {
        return Some(dt.with_timezone(&Utc));
    }
    if let Ok(dt) = DateTime::parse_from_rfc3339(trimmed) {
        return Some(dt.with_timezone(&Utc));
    }
    // Common RSS/SQL formats without timezone offset (treat as UTC)
    for fmt in [
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%dT%H:%M:%S",
        "%a, %d %b %Y %H:%M:%S GMT",
        "%a, %d %b %Y %H:%M:%S UTC",
        "%d %b %Y %H:%M:%S %z",
    ] {
        if let Ok(dt) = DateTime::parse_from_str(trimmed, fmt) {
            return Some(dt.with_timezone(&Utc));
        }
        if let Ok(ndt) = NaiveDateTime::parse_from_str(trimmed, fmt) {
            return Some(ndt.and_utc());
        }
    }
    if let Ok(nd) = NaiveDate::parse_from_str(trimmed, "%Y-%m-%d") {
        return nd.and_hms_opt(0, 0, 0).map(|ndt| ndt.and_utc());
    }
    None
}

fn strip_tags_and_decode(input: &str) -> String {
    let stripped = HTML_TAG_RE.replace_all(input, "");
    html_escape::decode_html_entities(&stripped).into_owned()
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    s.chars().take(max_chars).collect()
}

// ── Outbound RSS 2.0 + Media RSS Builder (`pages/rss.php`) ───────────────────

/// Language selector for `/pages/rss?lang=en|fr`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OutboundRssLang {
    En,
    Fr,
}

impl OutboundRssLang {
    #[must_use]
    pub fn from_query(raw: Option<&str>) -> Self {
        if raw.is_some_and(|v| v == "fr") {
            Self::Fr
        } else {
            Self::En
        }
    }

    #[must_use]
    pub const fn code(self) -> &'static str {
        match self {
            Self::En => "en",
            Self::Fr => "fr",
        }
    }

    #[must_use]
    pub const fn rfc_language_tag(self) -> &'static str {
        match self {
            Self::En => "en-US",
            Self::Fr => "fr-FR",
        }
    }
}

/// Channel-level metadata for the outbound RSS 2.0 + MRSS feed.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OutboundRssChannel {
    /// Canonical origin + base path without trailing slash (e.g. `"https://alteredcore.org"`).
    pub site_url: String,
    pub site_name: String,
    pub lang: OutboundRssLang,
    pub build_date: DateTime<Utc>,
}

/// One news article row serialized into an outbound `<item>`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OutboundRssNewsItem {
    pub slug: String,
    pub title: String,
    #[serde(default)]
    pub excerpt: Option<String>,
    #[serde(default)]
    pub content_html: Option<String>,
    #[serde(default)]
    pub image: Option<String>,
    #[serde(default)]
    pub published_at: Option<DateTime<Utc>>,
    #[serde(default)]
    pub created_at: Option<DateTime<Utc>>,
    #[serde(default)]
    pub category_name: Option<String>,
}

/// XML 1.0 text/attribute escaping stripping illegal XML control chars (`ENT_QUOTES | ENT_XML1 | ENT_SUBSTITUTE`).
#[must_use]
pub fn escape_xml_text(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        let code = ch as u32;
        if (code <= 0x08) || code == 0x0B || code == 0x0C || (0x0E..=0x1F).contains(&code) {
            continue;
        }
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            _ => out.push(ch),
        }
    }
    out
}

/// Build the outbound RSS 2.0 + Media RSS XML document matching `pages/rss.php`.
#[must_use]
pub fn build_outbound_rss_xml(
    channel: &OutboundRssChannel,
    items: &[OutboundRssNewsItem],
) -> String {
    let site_url = channel.site_url.trim().trim_end_matches('/');
    let feed_title = format!("{} – News", channel.site_name);
    let feed_desc = match channel.lang {
        OutboundRssLang::Fr => format!("Les dernières actualités de {}", channel.site_name),
        OutboundRssLang::En => format!("Latest news from {}", channel.site_name),
    };
    let feed_link = format!("{site_url}/pages/rss?lang={}", channel.lang.code());
    let build_date = channel.build_date.to_rfc2822();

    let mut xml = String::with_capacity(1024 + items.len() * 512);
    xml.push_str("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n");
    xml.push_str(
        "<rss version=\"2.0\"\n  xmlns:atom=\"http://www.w3.org/2005/Atom\"\n  xmlns:media=\"http://search.yahoo.com/mrss/\">\n",
    );
    xml.push_str("  <channel>\n");
    xml.push_str(&format!(
        "    <title>{}</title>\n",
        escape_xml_text(&feed_title)
    ));
    xml.push_str(&format!("    <link>{}</link>\n", escape_xml_text(site_url)));
    xml.push_str(&format!(
        "    <description>{}</description>\n",
        escape_xml_text(&feed_desc)
    ));
    xml.push_str(&format!(
        "    <language>{}</language>\n",
        channel.lang.rfc_language_tag()
    ));
    xml.push_str(&format!("    <lastBuildDate>{build_date}</lastBuildDate>\n"));
    xml.push_str("    <ttl>30</ttl>\n");
    xml.push_str(&format!(
        "    <atom:link href=\"{}\" rel=\"self\" type=\"application/rss+xml\"/>\n",
        escape_xml_text(&feed_link)
    ));

    for news in items {
        let mut description = news
            .excerpt
            .as_deref()
            .unwrap_or("")
            .trim()
            .to_string();
        if description.is_empty() {
            let plain = strip_tags_and_decode(news.content_html.as_deref().unwrap_or(""));
            let trimmed = plain.trim();
            if trimmed.chars().count() > 300 {
                description = format!("{}…", truncate_chars(trimmed, 300));
            } else {
                description = trimmed.to_string();
            }
        }

        let encoded_slug = utf8_percent_encode(&news.slug, RAWURLENCODE_SET).to_string();
        let link = format!("{site_url}/pages/news-detail?slug={encoded_slug}");
        let pub_dt = news
            .published_at
            .or(news.created_at)
            .unwrap_or(channel.build_date);
        let pub_date = pub_dt.to_rfc2822();

        let image_url = news
            .image
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|raw| {
                let lower = raw.to_ascii_lowercase();
                if lower.starts_with("http://") || lower.starts_with("https://") {
                    raw.to_string()
                } else {
                    format!("{site_url}/{}", raw.trim_start_matches('/'))
                }
            });

        xml.push_str("    <item>\n");
        xml.push_str(&format!(
            "      <title>{}</title>\n",
            escape_xml_text(&news.title)
        ));
        xml.push_str(&format!("      <link>{}</link>\n", escape_xml_text(&link)));
        xml.push_str(&format!(
            "      <description>{}</description>\n",
            escape_xml_text(&description)
        ));
        xml.push_str(&format!("      <pubDate>{pub_date}</pubDate>\n"));
        xml.push_str(&format!(
            "      <guid isPermaLink=\"true\">{}</guid>\n",
            escape_xml_text(&link)
        ));
        if let Some(cat) = news
            .category_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            xml.push_str(&format!(
                "      <category>{}</category>\n",
                escape_xml_text(cat)
            ));
        }
        if let Some(img) = image_url {
            xml.push_str(&format!(
                "      <media:content url=\"{}\" medium=\"image\"/>\n",
                escape_xml_text(&img)
            ));
        }
        xml.push_str("    </item>\n");
    }

    xml.push_str("  </channel>\n");
    xml.push_str("</rss>");
    xml
}
