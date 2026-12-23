use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::Path;
use std::sync::OnceLock;

use chrono::{DateTime, NaiveDate, NaiveDateTime, Utc};
use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, percent_decode_str, utf8_percent_encode};
use quick_xml::Reader;
use quick_xml::events::Event;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::{Result, StackToolsError};
use crate::mirror::assets::{decode_minimal_html_entities, extract_upload_path};

pub const MIRROR_LANGS: [&str; 2] = ["en", "fr"];
pub const MAX_NEWS_PAGES: usize = 50;

const CORE_CODE_SLUGS: &[&str] = &[
    "home",
    "index",
    "news",
    "news-detail",
    "projects",
    "discover",
    "login",
    "register",
    "account",
    "feedback",
    "privacy",
    "iframe",
    "design-system",
    "maintenance",
    "404",
    "rss",
];

const QUERY_ENCODE_SET: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'_')
    .remove(b'.')
    .remove(b'~');

/// Complete mirrored snapshot ready to be persisted into MySQL and have assets downloaded.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct MirrorSiteData {
    pub settings: BTreeMap<String, String>,
    pub banner: Option<MirrorBanner>,
    pub footer_links: Vec<MirrorFooterLink>,
    pub sidebar: Vec<MirrorSidebarItem>,
    pub categories: BTreeMap<i32, MirrorNewsCategory>,
    pub news: BTreeMap<String, MirrorNewsArticle>,
    pub pages: BTreeMap<String, MirrorContentPage>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct MirrorBanner {
    pub title_en: String,
    pub title_fr: String,
    pub subtitle_en: String,
    pub subtitle_fr: String,
    pub btn_label_en: String,
    pub btn_label_fr: String,
    pub btn_url: String,
    pub bg_image: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct MirrorFooterLink {
    pub label_en: String,
    pub label_fr: String,
    pub url: String,
    pub icon: Option<String>,
    pub column_num: i8,
    pub sort_order: i16,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct MirrorSidebarItem {
    pub label_en: String,
    pub label_fr: String,
    pub url: String,
    pub icon: String,
    pub is_separator: bool,
    pub is_section_header: bool,
    pub is_blank: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct MirrorNewsCategory {
    pub name_en: String,
    pub name_fr: String,
    pub is_hidden: bool,
    pub sort_order: i16,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct MirrorNewsArticle {
    pub category_id: Option<i32>,
    pub title_en: String,
    pub title_fr: String,
    pub content_en: String,
    pub content_fr: String,
    pub excerpt_en: String,
    pub excerpt_fr: String,
    pub image: Option<String>,
    pub youtube_url: Option<String>,
    pub published_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct MirrorContentPage {
    pub title_en: String,
    pub title_fr: String,
    pub content_en: String,
    pub content_fr: String,
    /// `Some(bool)` when explicitly returned by the API; `None` triggers `<script>` fallback detection.
    pub allow_scripts: Option<bool>,
}

/// Build the set of built-in/feature SPA page slugs that must NOT be mirrored as CMS content pages.
pub fn load_code_slugs(
    features_manifest_path: Option<&Path>,
    extra_code_slugs: &[String],
) -> HashSet<String> {
    let mut slugs: HashSet<String> = CORE_CODE_SLUGS.iter().map(|s| (*s).to_string()).collect();

    if let Some(manifest_path) = features_manifest_path
        && let Ok(raw) = std::fs::read_to_string(manifest_path)
        && let Ok(val) = serde_json::from_str::<Value>(&raw)
        && let Some(features) = val.get("features").and_then(Value::as_object)
    {
        for feat in features.values() {
            if let Some(pages) = feat.get("pages").and_then(Value::as_array) {
                for pg in pages {
                    if let Some(s) = pg.get("slug").and_then(Value::as_str)
                        && !s.is_empty()
                    {
                        slugs.insert(s.to_string());
                    }
                }
            }
            if let Some(aliases) = feat.get("slug_aliases").and_then(Value::as_array) {
                for pair in aliases {
                    if let Some(arr) = pair.as_array() {
                        for item in arr {
                            if let Some(s) = item.as_str()
                                && !s.is_empty()
                            {
                                slugs.insert(s.to_string());
                            }
                        }
                    }
                }
            }
        }
    }

    for extra in extra_code_slugs {
        if !extra.is_empty() {
            slugs.insert(extra.clone());
        }
    }

    slugs
}

/// Extract SEO `<meta>` tags and `og:image` from a `/` HTML shell response
/// (matches `$collectHeadMeta` in `mirror-prod.php`).
pub fn extract_head_meta(
    html: &str,
    lang: &str,
    source_base: &str,
    settings: &mut BTreeMap<String, String>,
) {
    static META_TAG_RE: OnceLock<Regex> = OnceLock::new();
    let tag_re =
        META_TAG_RE.get_or_init(|| Regex::new(r"(?is)<meta\b[^>]*>").expect("valid meta regex"));

    let mut name_map: HashMap<String, String> = HashMap::new();
    let mut prop_map: HashMap<String, String> = HashMap::new();

    for m in tag_re.find_iter(html) {
        let tag = m.as_str();
        let Some(content) = extract_html_attr(tag, "content") else {
            continue;
        };
        if let Some(name) = extract_html_attr(tag, "name") {
            name_map
                .entry(name.to_ascii_lowercase())
                .or_insert_with(|| content.clone());
        }
        if let Some(prop) = extract_html_attr(tag, "property") {
            prop_map
                .entry(prop.to_ascii_lowercase())
                .or_insert(content);
        }
    }

    if let Some(desc) = name_map.get("description") {
        settings.insert(format!("meta_description_{lang}"), desc.clone());
    }
    if lang == "en" {
        for (meta_key, setting_key) in [
            ("keywords", "meta_keywords"),
            ("author", "meta_author"),
            ("twitter:site", "twitter_handle"),
        ] {
            if let Some(val) = name_map.get(meta_key)
                && !val.is_empty()
            {
                settings.insert(setting_key.to_string(), val.clone());
            }
        }
        if let Some(og) = prop_map.get("og:image")
            && let Some(upload) = extract_upload_path(og, source_base)
        {
            settings.insert("og_image".to_string(), upload);
        }
    }
}

fn extract_html_attr(tag: &str, attr_name: &str) -> Option<String> {
    let pattern = format!(
        r#"(?is)(?:^|[\s<]){}\s*=\s*(?:"([^"]*)"|'([^']*)')"#,
        regex::escape(attr_name)
    );
    let re = Regex::new(&pattern).ok()?;
    let caps = re.captures(tag)?;
    let raw = caps.get(1).or_else(|| caps.get(2))?.as_str();
    Some(decode_minimal_html_entities(raw))
}

/// Parse RSS `<item>` publication dates keyed by news `slug` from `/pages/rss?lang=en`
/// (rejects DOCTYPE/ENTITY declarations to guard against XXE).
pub fn parse_rss_pub_dates(xml: &str) -> HashMap<String, String> {
    let mut dates = HashMap::new();
    let upper = xml.to_ascii_uppercase();
    if upper.contains("<!DOCTYPE") || upper.contains("<!ENTITY") {
        return dates;
    }

    static SLUG_RE: OnceLock<Regex> = OnceLock::new();
    let slug_re = SLUG_RE.get_or_init(|| Regex::new(r"slug=([^&]+)").expect("valid slug regex"));

    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(true);
    let mut buf = Vec::new();

    let mut in_item = false;
    let mut current_tag: Option<String> = None;
    let mut item_link = String::new();
    let mut item_pub_date = String::new();

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => {
                let name = String::from_utf8_lossy(e.local_name().as_ref()).to_ascii_lowercase();
                if name == "item" {
                    in_item = true;
                    item_link.clear();
                    item_pub_date.clear();
                } else if in_item && (name == "link" || name == "pubdate") {
                    current_tag = Some(name);
                }
            }
            Ok(Event::Text(t)) if in_item => {
                if let Some(ref tag) = current_tag
                    && let Ok(text) = t.unescape()
                {
                    if tag == "link" {
                        item_link.push_str(&text);
                    } else if tag == "pubdate" {
                        item_pub_date.push_str(&text);
                    }
                }
            }
            Ok(Event::CData(c)) if in_item => {
                if let Some(ref tag) = current_tag {
                    let text = String::from_utf8_lossy(c.as_ref());
                    if tag == "link" {
                        item_link.push_str(&text);
                    } else if tag == "pubdate" {
                        item_pub_date.push_str(&text);
                    }
                }
            }
            Ok(Event::End(e)) => {
                let name = String::from_utf8_lossy(e.local_name().as_ref()).to_ascii_lowercase();
                if name == "item" && in_item {
                    in_item = false;
                    if let Some(caps) = slug_re.captures(&item_link)
                        && let Ok(slug) = percent_decode_str(&caps[1]).decode_utf8()
                        && let Ok(dt) = DateTime::parse_from_rfc2822(item_pub_date.trim())
                    {
                        dates.insert(
                            slug.into_owned(),
                            dt.with_timezone(&Utc).format("%Y-%m-%d %H:%M:%S").to_string(),
                        );
                    }
                } else if current_tag.as_deref() == Some(name.as_str()) {
                    current_tag = None;
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }

    dates
}

/// Format a news article's `published_at` datetime string (`YYYY-MM-DD HH:MM:SS`),
/// preferring RSS timestamp, then ISO-8601 `dateIso`, then UTC now.
pub fn format_published_at(rss_date: Option<&str>, date_iso: Option<&str>) -> String {
    if let Some(d) = rss_date
        && !d.is_empty()
    {
        return d.to_string();
    }
    if let Some(iso) = date_iso.map(str::trim).filter(|s| !s.is_empty()) {
        if let Ok(dt) = DateTime::parse_from_rfc3339(iso) {
            return dt.with_timezone(&Utc).format("%Y-%m-%d %H:%M:%S").to_string();
        }
        if let Ok(ndt) = NaiveDateTime::parse_from_str(iso, "%Y-%m-%d %H:%M:%S") {
            return ndt.format("%Y-%m-%d %H:%M:%S").to_string();
        }
        if let Ok(ndt) = NaiveDateTime::parse_from_str(iso, "%Y-%m-%dT%H:%M:%S") {
            return ndt.format("%Y-%m-%d %H:%M:%S").to_string();
        }
        if let Ok(nd) = NaiveDate::parse_from_str(iso, "%Y-%m-%d") {
            return format!("{} 00:00:00", nd.format("%Y-%m-%d"));
        }
    }
    Utc::now().format("%Y-%m-%d %H:%M:%S").to_string()
}

/// Strip trailing ellipsis (`…` or `...`) from news excerpts before storing
/// (matches `mirror-prod.php` line 942).
pub fn clean_excerpt(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let stripped = trimmed
        .strip_suffix('…')
        .or_else(|| trimmed.strip_suffix("..."))
        .unwrap_or(trimmed)
        .trim();
    if stripped.is_empty() {
        None
    } else {
        Some(stripped.to_string())
    }
}

/// Generate a category slug matching `mirror-prod.php` line 931:
/// `trim(preg_replace('/[^a-z0-9]+/', '-', strtolower($name_en)), '-') . '-' . $id`.
pub fn category_slug(name_en: &str, id: i32) -> String {
    let lower = if name_en.is_empty() {
        "category".to_string()
    } else {
        name_en.to_ascii_lowercase()
    };
    let mut slug = String::new();
    let mut prev_dash = false;
    for ch in lower.chars() {
        if ch.is_ascii_lowercase() || ch.is_ascii_digit() {
            slug.push(ch);
            prev_dash = false;
        } else if !prev_dash {
            slug.push('-');
            prev_dash = true;
        }
    }
    let clean = slug.trim_matches('-');
    format!("{clean}-{id}")
}

/// Determine `allow_scripts` for a mirrored content page (matches `mirror-prod.php` lines 973–975).
pub fn should_allow_scripts(
    slug: &str,
    api_flag: Option<bool>,
    content_en: &str,
    content_fr: &str,
) -> bool {
    if slug == "privacy" {
        return false;
    }
    if let Some(flag) = api_flag {
        return flag;
    }
    static SCRIPT_RE: OnceLock<Regex> = OnceLock::new();
    let re = SCRIPT_RE
        .get_or_init(|| Regex::new(r"(?i)<script(?:[\s>]|$)").expect("valid script tag regex"));
    re.is_match(content_en) || re.is_match(content_fr)
}

/// Extract a content page slug if `href` points to `/pages/<slug>` and `<slug>` is not a code slug.
pub fn collect_slug_from_href(
    href: &str,
    code_slugs: &HashSet<String>,
    out: &mut BTreeSet<String>,
) {
    let decoded = decode_minimal_html_entities(href);
    let path = if let Ok(parsed) = url::Url::parse(&decoded) {
        parsed.path().to_string()
    } else {
        decoded
            .split(['?', '#'])
            .next()
            .unwrap_or("")
            .to_string()
    };

    static PAGE_PATH_RE: OnceLock<Regex> = OnceLock::new();
    let re = PAGE_PATH_RE
        .get_or_init(|| Regex::new(r"^/pages/([a-z0-9-]+)$").expect("valid page path regex"));
    if let Some(caps) = re.captures(&path) {
        let slug = &caps[1];
        if !code_slugs.contains(slug) {
            out.insert(slug.to_string());
        }
    }
}

/// Scan HTML for `href=".../pages/<slug>"` links and collect non-code content slugs.
pub fn collect_slugs_from_html(
    html: &str,
    code_slugs: &HashSet<String>,
    out: &mut BTreeSet<String>,
) {
    if html.is_empty() {
        return;
    }
    static HREF_RE: OnceLock<Regex> = OnceLock::new();
    let re = HREF_RE.get_or_init(|| {
        Regex::new(r#"(?i)href=["']([^"']*?/pages/[a-z0-9-]+)["']"#).expect("valid href regex")
    });
    for caps in re.captures_iter(html) {
        collect_slug_from_href(&caps[1], code_slugs, out);
    }
}

fn walk_nav_slugs(items: &[Value], code_slugs: &HashSet<String>, out: &mut BTreeSet<String>) {
    for item in items {
        if let Some(url) = item.get("url").and_then(Value::as_str) {
            collect_slug_from_href(url, code_slugs, out);
        }
        if let Some(children) = item.get("children").and_then(Value::as_array) {
            walk_nav_slugs(children, code_slugs, out);
        }
    }
}

/// Fetch a single text response via `client` (HTTP 200 only, with size cap and in-memory cache).
pub(crate) async fn fetch_text_cached(
    client: &reqwest::Client,
    cache: &mut HashMap<String, Option<String>>,
    url: &str,
    max_bytes: usize,
) -> Option<String> {
    if let Some(cached) = cache.get(url) {
        return cached.clone();
    }
    let result = fetch_bytes(client, url, max_bytes)
        .await
        .and_then(|bytes| String::from_utf8(bytes).ok());
    cache.insert(url.to_string(), result.clone());
    result
}

/// Fetch raw bytes via `client` (HTTP 200 only, streaming with `max_bytes` cap via `safe-http`).
pub(crate) async fn fetch_bytes(
    client: &reqwest::Client,
    url: &str,
    max_bytes: usize,
) -> Option<Vec<u8>> {
    let resp = client.get(url).send().await.ok()?;
    if resp.status().as_u16() != 200 {
        return None;
    }
    safe_http::read_capped_bytes(resp, max_bytes).await.ok()
}

async fn fetch_json_lang(
    client: &reqwest::Client,
    cache: &mut HashMap<String, Option<String>>,
    source: &str,
    path: &str,
    lang: &str,
    max_bytes: usize,
) -> Option<Value> {
    let sep = if path.contains('?') { '&' } else { '?' };
    let url = format!(
        "{source}{path}{sep}lang={}",
        utf8_percent_encode(lang, QUERY_ENCODE_SET)
    );
    let raw = fetch_text_cached(client, cache, &url, max_bytes).await?;
    if raw.is_empty() {
        return None;
    }
    serde_json::from_str::<Value>(&raw).ok()
}

/// Fetch all public site data from `/api/v1/site/{bootstrap,home,news,news-detail,page}`
/// (plus `/` SEO meta tags and `/pages/rss?lang=en` dates) for `en` and `fr`.
pub async fn collect_site_data_from_api(
    client: &reqwest::Client,
    source_base: &str,
    code_slugs: &HashSet<String>,
    existing_db_slugs: &[String],
    max_bytes: usize,
) -> Result<MirrorSiteData> {
    let source = source_base.trim_end_matches('/');
    let mut cache: HashMap<String, Option<String>> = HashMap::new();

    let boot_en = fetch_json_lang(
        client,
        &mut cache,
        source,
        "/api/v1/site/bootstrap",
        "en",
        max_bytes,
    )
    .await;

    let valid_boot = boot_en.as_ref().is_some_and(|b| {
        b.get("version").is_some()
            && b.get("footer").is_some_and(Value::is_object)
            && b.get("sidebar").is_some_and(Value::is_array)
    });
    if !valid_boot {
        return Err(StackToolsError::MirrorInvalidPayload {
            source_url: source.to_string(),
            endpoint: "/api/v1/site/bootstrap?lang=en".to_string(),
        });
    }
    let boot_en = boot_en.expect("checked valid");

    let boot_fr = fetch_json_lang(
        client,
        &mut cache,
        source,
        "/api/v1/site/bootstrap",
        "fr",
        max_bytes,
    )
    .await
    .filter(Value::is_object)
    .ok_or_else(|| StackToolsError::MirrorInvalidPayload {
        source_url: source.to_string(),
        endpoint: "/api/v1/site/bootstrap?lang=fr".to_string(),
    })?;

    let mut data = MirrorSiteData::default();

    // 1. Optional SPA shell `<head>` SEO meta tags & `og:image`.
    for lang in MIRROR_LANGS {
        let home_url = format!("{source}/?lang={lang}");
        if let Some(html) = fetch_text_cached(client, &mut cache, &home_url, max_bytes).await {
            extract_head_meta(&html, lang, source, &mut data.settings);
        }
    }

    // 2. Logo from bootstrap.
    if let Some(logo) = boot_en.get("logoPath").and_then(Value::as_str)
        && let Some(rel) = extract_upload_path(logo, source)
    {
        data.settings.insert("logo_path".to_string(), rel);
    }

    // 3. Home banner and homepage HTML content.
    let mut home_htmls: Vec<String> = Vec::new();
    let mut banner_acc = MirrorBanner::default();
    let mut has_banner = false;

    for lang in MIRROR_LANGS {
        let Some(hj) = fetch_json_lang(
            client,
            &mut cache,
            source,
            "/api/v1/site/home",
            lang,
            max_bytes,
        )
        .await
        else {
            continue;
        };

        if let Some(b) = hj.get("banner").and_then(Value::as_object)
            && !b.is_empty()
        {
            has_banner = true;
            let title = b.get("title").and_then(Value::as_str).unwrap_or("").to_string();
            let subtitle = b
                .get("subtitle")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let btn_label = b
                .get("btnLabel")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();

            if lang == "en" {
                banner_acc.title_en = title;
                banner_acc.subtitle_en = subtitle;
                banner_acc.btn_label_en = btn_label;
                banner_acc.btn_url = b.get("btnUrl").and_then(Value::as_str).unwrap_or("").to_string();
                let bg = b.get("bgImageUrl").and_then(Value::as_str).unwrap_or("");
                banner_acc.bg_image = if bg.is_empty() {
                    None
                } else {
                    extract_upload_path(bg, source)
                };
            } else {
                banner_acc.title_fr = title;
                banner_acc.subtitle_fr = subtitle;
                banner_acc.btn_label_fr = btn_label;
                if banner_acc.btn_url.is_empty() {
                    banner_acc.btn_url =
                        b.get("btnUrl").and_then(Value::as_str).unwrap_or("").to_string();
                }
                if banner_acc.bg_image.is_none() {
                    let bg = b.get("bgImageUrl").and_then(Value::as_str).unwrap_or("");
                    if !bg.is_empty() {
                        banner_acc.bg_image = extract_upload_path(bg, source);
                    }
                }
            }
        }

        if let Some(content_html) = hj.get("contentHtml").and_then(Value::as_str) {
            let trimmed = content_html.trim();
            if !trimmed.is_empty() {
                data.settings
                    .insert(format!("homepage_content_{lang}"), trimmed.to_string());
                home_htmls.push(content_html.to_string());
            }
        }
    }
    if has_banner {
        data.banner = Some(banner_acc);
    }

    // 4. Footer columns & links (ordered deterministically by (col, sort_order)).
    let mut footer_map: BTreeMap<(i8, i16), MirrorFooterLink> = BTreeMap::new();
    for (lang, boot) in [("en", &boot_en), ("fr", &boot_fr)] {
        let Some(cols) = boot
            .get("footer")
            .and_then(|f| f.get("columns"))
            .and_then(Value::as_array)
        else {
            continue;
        };
        for (idx, col_val) in cols.iter().enumerate() {
            let col = (idx + 1) as i8;
            let title = col_val
                .get("title")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let content = col_val
                .get("content")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            data.settings
                .insert(format!("footer_col{col}_title_{lang}"), title);
            data.settings
                .insert(format!("footer_col{col}_content_{lang}"), content);

            if let Some(links) = col_val.get("links").and_then(Value::as_array) {
                for (i, lnk) in links.iter().enumerate() {
                    let sort_order = (i + 1) as i16;
                    let entry =
                        footer_map
                            .entry((col, sort_order))
                            .or_insert_with(|| MirrorFooterLink {
                                label_en: String::new(),
                                label_fr: String::new(),
                                url: lnk
                                    .get("url")
                                    .and_then(Value::as_str)
                                    .unwrap_or("")
                                    .to_string(),
                                icon: lnk
                                    .get("icon")
                                    .and_then(Value::as_str)
                                    .map(str::trim)
                                    .filter(|s| !s.is_empty())
                                    .map(str::to_string),
                                column_num: col,
                                sort_order,
                            });
                    let label = lnk
                        .get("label")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();
                    if lang == "en" {
                        entry.label_en = label;
                    } else {
                        entry.label_fr = label;
                    }
                }
            }
        }
    }
    data.footer_links = footer_map.into_values().collect();

    // 5. Sidebar items.
    let mut sidebar_map: BTreeMap<usize, MirrorSidebarItem> = BTreeMap::new();
    for (lang, boot) in [("en", &boot_en), ("fr", &boot_fr)] {
        let Some(items) = boot.get("sidebar").and_then(Value::as_array) else {
            continue;
        };
        for (idx, si) in items.iter().enumerate() {
            let entry = sidebar_map.entry(idx).or_insert_with(|| MirrorSidebarItem {
                label_en: String::new(),
                label_fr: String::new(),
                url: si
                    .get("url")
                    .and_then(Value::as_str)
                    .unwrap_or("#")
                    .to_string(),
                icon: si
                    .get("icon")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string(),
                is_section_header: json_truthy(si.get("isSectionHeader")),
                is_separator: json_truthy(si.get("isSeparator")),
                is_blank: json_truthy(si.get("isBlank")),
            });
            let label = si
                .get("label")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            if lang == "en" {
                entry.label_en = label;
            } else {
                entry.label_fr = label;
            }
        }
    }
    data.sidebar = sidebar_map.into_values().collect();

    // 6. News categories & paginated news listing.
    for lang in MIRROR_LANGS {
        let mut seen_slugs = HashSet::new();
        for page in 1..=MAX_NEWS_PAGES {
            let path = format!("/api/v1/site/news?limit=48&page={page}");
            let Some(list) =
                fetch_json_lang(client, &mut cache, source, &path, lang, max_bytes).await
            else {
                break;
            };

            if page == 1
                && let Some(cats) = list.get("categories").and_then(Value::as_array)
            {
                for (sort_idx, cat) in cats.iter().enumerate() {
                    let Some(cid) = cat.get("id").and_then(Value::as_i64).and_then(|v| i32::try_from(v).ok()) else {
                        continue;
                    };
                    if cid == 0 {
                        continue;
                    }
                    let entry = data
                        .categories
                        .entry(cid)
                        .or_insert_with(|| MirrorNewsCategory {
                            name_en: String::new(),
                            name_fr: String::new(),
                            is_hidden: false,
                            sort_order: (sort_idx + 1) as i16,
                        });
                    let name = cat
                        .get("name")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();
                    if lang == "en" {
                        entry.name_en = name;
                    } else {
                        entry.name_fr = name;
                    }
                }
            }

            let mut new_count = 0usize;
            if let Some(items) = list.get("items").and_then(Value::as_array) {
                for item in items {
                    let slug = item
                        .get("slug")
                        .and_then(Value::as_str)
                        .map(str::trim)
                        .unwrap_or("");
                    if slug.is_empty() || !seen_slugs.insert(slug.to_string()) {
                        continue;
                    }
                    let entry = data.news.entry(slug.to_string()).or_default();
                    let excerpt = item
                        .get("excerpt")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();
                    if lang == "en" {
                        entry.excerpt_en = excerpt;
                    } else {
                        entry.excerpt_fr = excerpt;
                    }
                    new_count += 1;
                }
            }

            let total_pages = list
                .get("totalPages")
                .and_then(Value::as_u64)
                .unwrap_or(1) as usize;
            if new_count == 0 || page >= total_pages {
                break;
            }
        }
    }

    // 7. Best-effort RSS dates & per-article news-detail.
    let rss_url = format!("{source}/pages/rss?lang=en");
    let rss_dates = fetch_text_cached(client, &mut cache, &rss_url, max_bytes)
        .await
        .map(|xml| parse_rss_pub_dates(&xml))
        .unwrap_or_default();

    let news_slugs: Vec<String> = data.news.keys().cloned().collect();
    for slug in news_slugs {
        let encoded_slug = utf8_percent_encode(&slug, QUERY_ENCODE_SET).to_string();
        let path = format!("/api/v1/site/news-detail?slug={encoded_slug}");

        for lang in MIRROR_LANGS {
            let Some(detail) =
                fetch_json_lang(client, &mut cache, source, &path, lang, max_bytes).await
            else {
                continue;
            };
            let entry = data.news.entry(slug.clone()).or_default();
            let title = detail
                .get("title")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let content = detail
                .get("contentHtml")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();

            if lang == "en" {
                entry.title_en = title;
                entry.content_en = content;
                if entry.excerpt_en.is_empty()
                    && let Some(ex) = detail.get("excerpt").and_then(Value::as_str)
                {
                    entry.excerpt_en = ex.to_string();
                }
                entry.category_id = detail
                    .get("categoryId")
                    .and_then(Value::as_i64)
                    .filter(|v| *v > 0)
                    .and_then(|v| i32::try_from(v).ok());
                let img = detail.get("imageUrl").and_then(Value::as_str).unwrap_or("");
                entry.image = if img.is_empty() {
                    None
                } else {
                    extract_upload_path(img, source)
                };
                let yt = detail
                    .get("youtubeEmbedUrl")
                    .and_then(Value::as_str)
                    .unwrap_or("");
                entry.youtube_url = if yt.is_empty() {
                    None
                } else {
                    Some(yt.to_string())
                };
                let iso = detail.get("dateIso").and_then(Value::as_str);
                entry.published_at =
                    format_published_at(rss_dates.get(&slug).map(String::as_str), iso);
            } else {
                entry.title_fr = title;
                entry.content_fr = content;
                if entry.excerpt_fr.is_empty()
                    && let Some(ex) = detail.get("excerpt").and_then(Value::as_str)
                {
                    entry.excerpt_fr = ex.to_string();
                }
            }
        }

        if let Some(cid) = data.news.get(&slug).and_then(|a| a.category_id) {
            data.categories
                .entry(cid)
                .or_insert_with(|| MirrorNewsCategory {
                    name_en: format!("Category {cid}"),
                    name_fr: format!("Category {cid}"),
                    is_hidden: true,
                    sort_order: 99,
                });
        }
    }

    // 8. Privacy policy page content -> settings.
    for lang in MIRROR_LANGS {
        if let Some(pp) = fetch_json_lang(
            client,
            &mut cache,
            source,
            "/api/v1/site/page?slug=privacy",
            lang,
            max_bytes,
        )
        .await
            && let Some(html) = pp.get("contentHtml").and_then(Value::as_str)
            && !html.trim().is_empty()
        {
            data.settings
                .insert(format!("privacy_content_{lang}"), html.to_string());
        }
    }

    // 9. Discover CMS content page slugs from nav, footer, sidebar, home HTML, news HTML, and local DB.
    let mut page_slugs = BTreeSet::new();
    if let Some(nav) = boot_en.get("nav").and_then(Value::as_array) {
        walk_nav_slugs(nav, code_slugs, &mut page_slugs);
    }
    for fl in &data.footer_links {
        collect_slug_from_href(&fl.url, code_slugs, &mut page_slugs);
    }
    for si in &data.sidebar {
        collect_slug_from_href(&si.url, code_slugs, &mut page_slugs);
    }
    for html in &home_htmls {
        collect_slugs_from_html(html, code_slugs, &mut page_slugs);
    }
    for article in data.news.values() {
        collect_slugs_from_html(&article.content_en, code_slugs, &mut page_slugs);
        collect_slugs_from_html(&article.content_fr, code_slugs, &mut page_slugs);
    }
    for existing in existing_db_slugs {
        collect_slug_from_href(&format!("/pages/{existing}"), code_slugs, &mut page_slugs);
    }

    for slug in page_slugs {
        let encoded = utf8_percent_encode(&slug, QUERY_ENCODE_SET).to_string();
        let path = format!("/api/v1/site/page?slug={encoded}");

        for lang in MIRROR_LANGS {
            let Some(pg) =
                fetch_json_lang(client, &mut cache, source, &path, lang, max_bytes).await
            else {
                continue;
            };
            if pg.get("type").and_then(Value::as_str) != Some("content") {
                continue;
            }
            let entry = data.pages.entry(slug.clone()).or_default();
            let title = pg
                .get("title")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(&slug)
                .to_string();
            let content = pg
                .get("contentHtml")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();

            if lang == "en" {
                entry.title_en = title;
                entry.content_en = content;
            } else {
                entry.title_fr = title;
                entry.content_fr = content;
            }

            if let Some(raw_allow) = pg.get("allowScripts") {
                let flag = slug != "privacy" && json_truthy(Some(raw_allow));
                entry.allow_scripts = Some(entry.allow_scripts.unwrap_or(false) || flag);
            }
        }
    }

    Ok(data)
}

fn json_truthy(val: Option<&Value>) -> bool {
    match val {
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_i64().is_some_and(|i| i != 0),
        Some(Value::String(s)) => !s.is_empty() && s != "0" && !s.eq_ignore_ascii_case("false"),
        _ => false,
    }
}
