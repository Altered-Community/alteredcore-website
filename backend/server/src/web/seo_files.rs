use std::collections::HashSet;
use std::sync::Arc;

use axum::extract::State;
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use chrono::SecondsFormat;
use content_html::raw_url_encode;
use sql_macros::sql;
use sqlx::Row;

use crate::auth::extractors::{OptionalConnectInfo, RequestMeta};
use crate::policy::features::FeaturePolicy;
use crate::repositories::{row_bool, row_datetime_opt};
use crate::state::HostState;
use crate::web::rss::{RssArticle, load_rss_articles, parse_rss_datetime, xml_escape};

/// Core SPA routes that are public and indexable (excludes `home` which maps to `/` and all
/// `noindex` routes such as `login`, `register`, `account`, `feedback`, `design-system`, `iframe`).
pub const PUBLIC_CORE_SLUGS: &[&str] = &["news", "projects", "discover", "privacy"];

/// Public landing pages owned by feature modules (still gated by active `FeaturePolicy` and
/// `plugin_pages_hidden`; excludes auth-gated user pages, parameterized detail views, aliases,
/// and `raw_php`/`admin_only` pages).
pub const PUBLIC_FEATURE_SLUGS: &[&str] = &[
    "cards",
    "decks",
    "hero-tier-list",
    "events",
    "tournaments",
    "deck-vote",
    "rules",
];

const NON_INDEXABLE_SLUGS: &[&str] = &[
    "home",
    "index",
    "design-system",
    "login",
    "register",
    "account",
    "feedback",
    "iframe",
    "maintenance",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SitemapUrl {
    pub loc: String,
    pub lastmod: Option<String>,
}

#[derive(Debug, Clone)]
pub struct SitemapCmsPage {
    pub slug: String,
    pub page_type: String,
    pub is_visible: bool,
    pub updated_at: Option<String>,
}

/// Pure `/robots.txt` body generator.
///
/// Only the private namespaces are disallowed. The public `/api/` must stay crawlable: search
/// engines render the Angular pages, whose content comes from `/api/v1/*` and `/api/{domain}/*`,
/// and link-preview bots that honour `robots.txt` fetch `og:image` from `/api/cards/deck-image`.
pub fn render_robots_txt(site_url: &str, base_url: &str) -> String {
    let base = base_url.trim_end_matches('/');
    let site = site_url.trim_end_matches('/');
    format!(
        "User-agent: *\n\
         Allow: /\n\
         Disallow: {base}/admin/\n\
         Disallow: {base}/auth/\n\
         Disallow: {base}/api/admin/\n\
         Disallow: {base}/api/v1/admin/\n\
         \n\
         Sitemap: {site}/sitemap.xml\n"
    )
}

/// Format an optional MySQL/RFC3339 timestamp into W3C Datetime (`YYYY-MM-DDTHH:MM:SSZ`) for `<lastmod>`.
fn format_lastmod(raw: Option<&str>) -> Option<String> {
    let dt = parse_rss_datetime(raw?)?;
    Some(dt.to_rfc3339_opts(SecondsFormat::Secs, true))
}

/// Collect public, indexable sitemap entries without duplicates, drafts, or hidden/disabled routes.
pub fn build_sitemap_urls(
    site_url: &str,
    policy: &FeaturePolicy,
    custom_pages: &[SitemapCmsPage],
    news_articles: &[RssArticle],
) -> Vec<SitemapUrl> {
    let site = site_url.trim_end_matches('/');
    let mut out = Vec::new();
    let mut seen = HashSet::new();

    let mut push_unique = |loc: String, lastmod: Option<String>| {
        if seen.insert(loc.clone()) {
            out.push(SitemapUrl { loc, lastmod });
        }
    };

    // 1. Homepage
    push_unique(format!("{site}/"), None);

    // 2. Public indexable core SPA routes
    for slug in PUBLIC_CORE_SLUGS {
        if !policy.is_page_blocked(slug) {
            push_unique(format!("{site}/pages/{slug}"), None);
        }
    }

    // 3. Active, non-hidden public feature landing pages
    for fp in policy.all_pages() {
        if !fp.feature_active || fp.raw_php || fp.admin_only {
            continue;
        }
        let slug_lower = fp.slug.trim().to_ascii_lowercase();
        if PUBLIC_FEATURE_SLUGS.contains(&slug_lower.as_str())
            && !policy.is_page_blocked(&slug_lower)
        {
            push_unique(format!("{site}/pages/{slug_lower}"), None);
        }
    }

    // 4. Published visible custom CMS content pages
    for page in custom_pages {
        if !page.is_visible || page.page_type != "content" {
            continue;
        }
        let slug = page.slug.trim();
        let slug_lower = slug.to_ascii_lowercase();
        if slug.is_empty()
            || NON_INDEXABLE_SLUGS.contains(&slug_lower.as_str())
            || policy.is_page_blocked(&slug_lower)
        {
            continue;
        }
        let encoded = raw_url_encode(slug);
        push_unique(
            format!("{site}/pages/{encoded}"),
            format_lastmod(page.updated_at.as_deref()),
        );
    }

    // 5. Published native news articles (already filtered to published + non-hidden categories)
    for article in news_articles {
        let slug = article.slug.trim();
        if slug.is_empty() {
            continue;
        }
        let encoded = raw_url_encode(slug);
        let lastmod = format_lastmod(
            article
                .published_at
                .as_deref()
                .or(article.created_at.as_deref()),
        );
        push_unique(format!("{site}/pages/news-detail?slug={encoded}"), lastmod);
    }

    out
}

/// Pure Sitemap 0.9 XML serializer with strict XML 1.0 escaping.
pub fn render_sitemap_xml(urls: &[SitemapUrl]) -> String {
    let mut xml = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
         <urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n",
    );
    let mut seen: HashSet<&str> = HashSet::new();
    for entry in urls {
        let loc = entry.loc.trim();
        if loc.is_empty()
            || (!loc.starts_with("http://") && !loc.starts_with("https://"))
            || !seen.insert(loc)
        {
            continue;
        }
        xml.push_str("  <url>\n");
        xml.push_str(&format!("    <loc>{}</loc>\n", xml_escape(loc)));
        if let Some(ref lm) = entry.lastmod {
            let trimmed = lm.trim();
            if !trimmed.is_empty() {
                xml.push_str(&format!("    <lastmod>{}</lastmod>\n", xml_escape(trimmed)));
            }
        }
        xml.push_str("  </url>\n");
    }
    xml.push_str("</urlset>\n");
    xml
}

fn resolve_public_site_url(
    state: &HostState,
    headers: &HeaderMap,
    connect_info: OptionalConnectInfo,
) -> (String, String, bool) {
    let meta = RequestMeta::from_headers(&state.config, headers, connect_info);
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
    let site_url = format!(
        "{}{}",
        meta.canonical_origin.trim_end_matches('/'),
        state.config.base_url.trim_end_matches('/')
    );
    (site_url, meta.host, has_configured_site_url)
}

/// `GET /robots.txt` — crawler directives and canonical sitemap pointer.
pub async fn robots_txt(
    State(state): State<Arc<HostState>>,
    headers: HeaderMap,
    connect_info: OptionalConnectInfo,
) -> Response {
    let (site_url, _host, has_configured_site_url) =
        resolve_public_site_url(&state, &headers, connect_info);
    let body = render_robots_txt(&site_url, &state.config.base_url);

    let mut resp = (StatusCode::OK, body).into_response();
    resp.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("text/plain; charset=UTF-8"),
    );
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=3600"),
    );
    if !has_configured_site_url {
        resp.headers_mut()
            .insert(header::VARY, HeaderValue::from_static("Host"));
    }
    resp
}

/// `GET /sitemap.xml` — public Sitemap 0.9 XML of active public routes, visible CMS pages, and
/// published native news articles.
pub async fn sitemap_xml(
    State(state): State<Arc<HostState>>,
    headers: HeaderMap,
    connect_info: OptionalConnectInfo,
) -> Response {
    let (site_url, host, has_configured_site_url) =
        resolve_public_site_url(&state, &headers, connect_info);
    let settings = state.settings.all().await;
    let policy = state
        .features()
        .evaluate(&settings, false, &state.config.base_url, &host);

    let custom_pages = load_cms_pages_for_sitemap(state.db.as_ref()).await;
    let news_articles = load_rss_articles(state.db.as_ref(), "en").await;
    let urls = build_sitemap_urls(&site_url, &policy, &custom_pages, &news_articles);
    let xml = render_sitemap_xml(&urls);

    let mut resp = (StatusCode::OK, xml).into_response();
    resp.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/xml; charset=UTF-8"),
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

async fn load_cms_pages_for_sitemap(db: Option<&crate::db::Database>) -> Vec<SitemapCmsPage> {
    let Some(db) = db else {
        return Vec::new();
    };
    let sql = db.q(sql!(
        "SELECT id, slug, type, title_en, title_fr, is_visible, sort_order, updated_at \
         FROM {pages} ORDER BY sort_order ASC, slug ASC"
    ));
    let Ok(rows) = sqlx::query(&sql).fetch_all(db.pool()).await else {
        return Vec::new();
    };
    rows.into_iter()
        .map(|r| SitemapCmsPage {
            slug: r.try_get::<String, _>("slug").unwrap_or_default(),
            page_type: r
                .try_get::<String, _>("type")
                .unwrap_or_else(|_| "content".into()),
            is_visible: row_bool(&r, "is_visible"),
            updated_at: row_datetime_opt(&r, "updated_at"),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::policy::features::FeatureRegistry;

    #[test]
    fn render_robots_txt_disallows_private_namespaces_and_points_to_sitemap() {
        let body = render_robots_txt("https://altered.re", "");
        assert!(body.contains("User-agent: *\n"));
        assert!(body.contains("Disallow: /admin/\n"));
        assert!(body.contains("Disallow: /auth/\n"));
        assert!(body.contains("Disallow: /api/admin/\n"));
        assert!(body.contains("Disallow: /api/v1/admin/\n"));
        assert!(body.contains("Sitemap: https://altered.re/sitemap.xml\n"));

        let sub = render_robots_txt("https://altered.re/sub", "/sub");
        assert!(sub.contains("Disallow: /sub/admin/\n"));
        assert!(sub.contains("Disallow: /sub/api/v1/admin/\n"));
        assert!(sub.contains("Sitemap: https://altered.re/sub/sitemap.xml\n"));
    }

    #[test]
    fn robots_txt_keeps_page_data_and_link_previews_crawlable() {
        let body = render_robots_txt("https://altered.re", "");
        let disallowed: Vec<&str> = body
            .lines()
            .filter_map(|line| line.strip_prefix("Disallow: "))
            .collect();
        for path in [
            "/pages/decks",
            "/api/v1/site/bootstrap",
            "/api/v1/services/decks/api/decks/public",
            "/api/cards/deck-image?id=1&lang=en&v=2",
            "/api/cards/deck-oembed?id=1&lang=en",
        ] {
            assert!(
                !disallowed.iter().any(|prefix| path.starts_with(prefix)),
                "{path} must stay crawlable"
            );
        }
    }

    #[test]
    fn sitemap_excludes_drafts_disabled_hidden_private_and_xml_escapes_cleanly() {
        let reg = FeatureRegistry::embedded_default();
        let policy = reg.from_snapshot(
            &["events".into()],
            &["deck-vote".into()],
            false,
            "",
            "altered.re",
        );

        let cms_pages = vec![
            SitemapCmsPage {
                slug: "faq".into(),
                page_type: "content".into(),
                is_visible: true,
                updated_at: Some("2026-06-01 12:30:00".into()),
            },
            SitemapCmsPage {
                slug: "secret-draft".into(),
                page_type: "content".into(),
                is_visible: false,
                updated_at: Some("2026-06-01 12:30:00".into()),
            },
            SitemapCmsPage {
                slug: "code-internal".into(),
                page_type: "code".into(),
                is_visible: true,
                updated_at: None,
            },
            SitemapCmsPage {
                slug: "login".into(),
                page_type: "content".into(),
                is_visible: true,
                updated_at: None,
            },
        ];

        let news = vec![RssArticle {
            slug: "patch-1&2<test>".into(),
            title: "Patch".into(),
            excerpt: String::new(),
            content: String::new(),
            image: None,
            published_at: Some("2026-06-02 10:00:00".into()),
            created_at: None,
            category_name: None,
        }];

        let urls = build_sitemap_urls("https://altered.re", &policy, &cms_pages, &news);
        let xml = render_sitemap_xml(&urls);

        assert!(xml.starts_with("<?xml version=\"1.0\" encoding=\"UTF-8\"?>"));
        assert!(xml.contains("<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">"));
        assert!(xml.contains("<loc>https://altered.re/</loc>"));
        assert!(xml.contains("<loc>https://altered.re/pages/news</loc>"));
        assert!(xml.contains("<loc>https://altered.re/pages/cards</loc>"));
        assert!(xml.contains("<loc>https://altered.re/pages/decks</loc>"));
        assert!(xml.contains("<loc>https://altered.re/pages/faq</loc>"));
        assert!(xml.contains("<lastmod>2026-06-01T12:30:00Z</lastmod>"));
        assert!(xml.contains("<loc>https://altered.re/pages/news-detail?slug=patch-1%262%3Ctest%3E</loc>"));
        assert!(xml.contains("<lastmod>2026-06-02T10:00:00Z</lastmod>"));

        // Excluded: disabled features, hidden features, raw_php/admin_only, private/auth, drafts
        assert!(!xml.contains("/pages/events"));
        assert!(!xml.contains("/pages/deck-vote"));
        assert!(!xml.contains("/pages/re-bga-json-download"));
        assert!(!xml.contains("/pages/secret-draft"));
        assert!(!xml.contains("/pages/code-internal"));
        assert!(!xml.contains("/pages/login"));
        assert!(!xml.contains("/pages/account"));
        assert!(!xml.contains("/pages/ownership"));
        assert!(!xml.contains("/pages/collection"));
        assert!(!xml.contains("/admin"));
        assert!(!xml.contains("localhost"));

        // Direct render_sitemap_xml XML-escapes `&`, `<`, `>` in query params & strips control chars
        let escaped_xml = render_sitemap_xml(&[SitemapUrl {
            loc: "https://altered.re/pages/news-detail?slug=a&lang=en\x00".into(),
            lastmod: Some("2026-06-01".into()),
        }]);
        assert!(escaped_xml.contains("<loc>https://altered.re/pages/news-detail?slug=a&amp;lang=en</loc>"));
        assert!(!escaped_xml.contains('\x00'));
    }
}
