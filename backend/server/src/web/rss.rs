use std::sync::Arc;

use axum::extract::{Query, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use chrono::{DateTime, Utc};
use integrations::rss::{
    OutboundRssChannel, OutboundRssLang, OutboundRssNewsItem, build_outbound_rss_xml,
    escape_xml_text,
};
use serde::Deserialize;
use sql_macros::sql;
use sqlx::Row;

use crate::auth::extractors::{OptionalConnectInfo, RequestMeta};
use crate::state::HostState;

#[derive(Debug, Clone)]
pub struct RssArticle {
    pub slug: String,
    pub title: String,
    pub excerpt: String,
    pub content: String,
    pub image: Option<String>,
    pub published_at: Option<String>,
    pub created_at: Option<String>,
    pub category_name: Option<String>,
}

/// Escape text for XML 1.0 (`ENT_QUOTES | ENT_XML1 | ENT_SUBSTITUTE`), stripping
/// illegal XML 1.0 control characters (`0x00..=0x08`, `0x0B`, `0x0C`, `0x0E..=0x1F`).
pub fn xml_escape(input: &str) -> String {
    escape_xml_text(input)
}

/// Pure RSS 2.0 + MRSS XML renderer matching `pages/rss.php` via `integrations::rss`.
pub fn render_rss_xml(
    site_name: &str,
    site_url: &str,
    lang: &str,
    items: &[RssArticle],
    now: DateTime<Utc>,
) -> String {
    let channel = OutboundRssChannel {
        site_name: site_name.to_string(),
        site_url: site_url.to_string(),
        lang: if lang == "fr" {
            OutboundRssLang::Fr
        } else {
            OutboundRssLang::En
        },
        build_date: now,
    };
    let mapped: Vec<OutboundRssNewsItem> = items
        .iter()
        .map(|a| OutboundRssNewsItem {
            slug: a.slug.clone(),
            title: a.title.clone(),
            excerpt: (!a.excerpt.trim().is_empty()).then(|| a.excerpt.clone()),
            content_html: (!a.content.trim().is_empty()).then(|| a.content.clone()),
            image: a.image.clone(),
            published_at: a.published_at.as_deref().and_then(parse_rss_datetime),
            created_at: a.created_at.as_deref().and_then(parse_rss_datetime),
            category_name: a.category_name.clone(),
        })
        .collect();
    build_outbound_rss_xml(&channel, &mapped)
}

pub(crate) fn parse_rss_datetime(raw: &str) -> Option<DateTime<Utc>> {
    let s = raw.trim();
    if s.is_empty() {
        return None;
    }
    if let Ok(dt) = DateTime::parse_from_rfc3339(s) {
        return Some(dt.with_timezone(&Utc));
    }
    chrono::NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M:%S")
        .or_else(|_| chrono::NaiveDateTime::parse_from_str(s, "%Y-%m-%dT%H:%M:%S"))
        .ok()
        .map(|n| n.and_utc())
}

#[derive(Debug, Deserialize)]
pub struct RssQuery {
    pub lang: Option<String>,
}

/// `GET /pages/rss` and `GET /pages/rss.php` — exact port of `pages/rss.php`.
pub async fn rss_feed(
    State(state): State<Arc<HostState>>,
    headers: HeaderMap,
    connect_info: OptionalConnectInfo,
    Query(query): Query<RssQuery>,
) -> Response {
    let lang = if query.lang.as_deref() == Some("fr") {
        "fr"
    } else {
        "en"
    };
    let meta = RequestMeta::from_headers(&state.config, &headers, connect_info);
    let has_configured_site_url = state
        .config
        .site_url
        .as_deref()
        .map(str::trim)
        .is_some_and(|s| {
            !s.is_empty()
                && (s.starts_with("http://") || s.starts_with("https://"))
                && url::Url::parse(s).is_ok()
        });
    let site_url = format!("{}{}", meta.canonical_origin, state.config.base_url);
    let site_name = state
        .settings
        .get("site_name", &state.config.site_name)
        .await;
    let site_name = if site_name.is_empty() {
        state.config.site_name.clone()
    } else {
        site_name
    };

    let items = load_rss_articles(state.db.as_ref(), lang).await;
    let xml = render_rss_xml(&site_name, &site_url, lang, &items, Utc::now());

    let mut resp = (StatusCode::OK, xml).into_response();
    resp.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/rss+xml; charset=UTF-8"),
    );
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=1800"),
    );
    if !has_configured_site_url {
        resp.headers_mut()
            .insert(header::VARY, HeaderValue::from_static("Host"));
    }
    resp
}

pub(crate) async fn load_rss_articles(db: Option<&crate::db::Database>, lang: &str) -> Vec<RssArticle> {
    let Some(db) = db else {
        return Vec::new();
    };
    let sql = db.q(sql!(
        "SELECT n.slug, n.title_{col} AS title, n.excerpt_{col} AS excerpt, \
                n.content_{col} AS content, n.image, \
                CAST(n.published_at AS CHAR) AS published_at, \
                CAST(n.created_at AS CHAR) AS created_at, \
                c.name_{col} AS category_name \
         FROM {news} n \
         LEFT JOIN {news_categories} c ON n.category_id = c.id \
         WHERE n.is_published = 1 \
           AND (n.published_at IS NULL OR n.published_at <= NOW()) \
           AND (c.is_hidden = 0 OR c.id IS NULL) \
         ORDER BY COALESCE(n.published_at, n.created_at) DESC \
         LIMIT 20",
        col = if lang == "fr" { "fr" } else { "en" },
    ));
    let Ok(rows) = sqlx::query(&sql).fetch_all(db.pool()).await else {
        return Vec::new();
    };
    rows.into_iter()
        .map(|r| RssArticle {
            slug: r
                .try_get::<Option<String>, _>("slug")
                .ok()
                .flatten()
                .unwrap_or_default(),
            title: r
                .try_get::<Option<String>, _>("title")
                .ok()
                .flatten()
                .unwrap_or_default(),
            excerpt: r
                .try_get::<Option<String>, _>("excerpt")
                .ok()
                .flatten()
                .unwrap_or_default(),
            content: r
                .try_get::<Option<String>, _>("content")
                .ok()
                .flatten()
                .unwrap_or_default(),
            image: r.try_get::<Option<String>, _>("image").ok().flatten(),
            published_at: r.try_get::<Option<String>, _>("published_at").ok().flatten(),
            created_at: r.try_get::<Option<String>, _>("created_at").ok().flatten(),
            category_name: r
                .try_get::<Option<String>, _>("category_name")
                .ok()
                .flatten(),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use chrono::TimeZone;

    use super::*;

    #[test]
    fn xml_escape_strips_illegal_control_chars_and_escapes_entities() {
        let input = "A & B <tag> \"q\" 'a'\x00\x07\x0B\x1F\n\t";
        assert_eq!(xml_escape(input), "A &amp; B &lt;tag&gt; &quot;q&quot; &apos;a&apos;\n\t");
    }

    #[test]
    fn render_rss_xml_emits_valid_rss2_and_mrss() {
        let now = Utc.with_ymd_and_hms(2026, 6, 1, 12, 0, 0).unwrap();
        let items = vec![RssArticle {
            slug: "hello-world".into(),
            title: "Hello & <World>".into(),
            excerpt: "".into(),
            content: "<p>Body &amp; text</p>".into(),
            image: Some("/uploads/pic.webp".into()),
            published_at: Some("2026-05-30 15:00:00".into()),
            created_at: None,
            category_name: Some("News".into()),
        }];
        let xml = render_rss_xml("AlteredCore", "https://altered.re", "en", &items, now);
        assert!(xml.contains("<?xml version=\"1.0\" encoding=\"UTF-8\"?>"));
        assert!(xml.contains("xmlns:media=\"http://search.yahoo.com/mrss/\""));
        assert!(xml.contains("<title>Hello &amp; &lt;World&gt;</title>"));
        assert!(xml.contains("<description>Body &amp; text</description>"));
        assert!(xml.contains("<media:content url=\"https://altered.re/uploads/pic.webp\" medium=\"image\"/>"));
        assert!(xml.contains("<category>News</category>"));
    }
}
