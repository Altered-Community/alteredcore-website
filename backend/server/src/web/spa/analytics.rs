use std::sync::OnceLock;

use regex::Regex;
use sql_macros::sql;

use crate::auth::cipher::random_hex;
use crate::auth::extractors::SessionContext;
use crate::auth::session::build_http_cookie;
use crate::policy::maintenance::strip_base_url;
use crate::state::HostState;

/// Derive tracked page slug for `{page_views}` from `REQUEST_URI`.
pub fn extract_tracked_page_slug(request_path: &str, base_url: &str) -> String {
    let rel = format!("/{}", strip_base_url(request_path, base_url).trim_start_matches('/'));
    let trimmed = if rel == "/" {
        "/"
    } else {
        rel.trim_end_matches('/')
    };
    if matches!(trimmed, "/" | "/index.php" | "/pages/index" | "/pages/home") {
        return "index".to_string();
    }
    static SLUG_RE: OnceLock<Regex> = OnceLock::new();
    let re = SLUG_RE.get_or_init(|| Regex::new(r"(?i)^/pages/([a-z0-9_-]+)(?:/|$)").unwrap());
    if let Some(caps) = re.captures(trimmed) {
        return caps[1].to_ascii_lowercase();
    }
    "404".to_string()
}

pub(super) async fn track_page_view(state: &HostState, ctx: &mut SessionContext, page_slug: &str) {
    let ua = &ctx.meta.user_agent;
    static BOT_RE: OnceLock<Regex> = OnceLock::new();
    if BOT_RE
        .get_or_init(|| {
            Regex::new(r"(?i)bot|crawl|spider|slurp|facebookexternalhit|Googlebot|bingbot").unwrap()
        })
        .is_match(ua)
    {
        return;
    }

    let mut visitor_id = String::new();
    if ctx.meta.cookie("alteredcore_consent") == Some("1") {
        if let Some(raw) = ctx.meta.cookie("_acv") {
            let cleaned: String = raw
                .chars()
                .filter(|c| matches!(c, '0'..='9' | 'a'..='f'))
                .collect();
            if cleaned.len() == 32 {
                visitor_id = cleaned;
            }
        }
        if visitor_id.is_empty() {
            visitor_id = random_hex(16);
            ctx.pending_cookies.push(build_http_cookie(
                "_acv",
                visitor_id.clone(),
                "/",
                Some(365 * 86_400),
                ctx.meta.is_https,
                true,
            ));
        }
    }

    let Some(ref db) = state.db else {
        return;
    };
    let clean_page: String = page_slug
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-'))
        .take(100)
        .collect();
    let page = if clean_page.is_empty() {
        "index"
    } else {
        clean_page.as_str()
    };

    let pv_sql = db.q(sql!(
        "INSERT INTO {page_views} (page, date, views) VALUES (?, CURDATE(), 1) \
         ON DUPLICATE KEY UPDATE views = views + 1"
    ));
    if let Err(err) = sqlx::query(&pv_sql).bind(page).execute(db.pool()).await {
        tracing::warn!(page, error = %err, "record page_view failed");
    }

    if !visitor_id.is_empty() {
        let vl_sql =
            db.q(sql!("INSERT IGNORE INTO {visitor_log} (visitor_id, date) VALUES (?, CURDATE())"));
        if let Err(err) = sqlx::query(&vl_sql)
            .bind(&visitor_id)
            .execute(db.pool())
            .await
        {
            tracing::warn!(error = %err, "record visitor_log failed");
        }
    }
}
