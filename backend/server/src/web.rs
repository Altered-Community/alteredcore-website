pub mod health;
pub mod pwa;
pub mod rss;
pub mod security;
pub mod seo_files;
pub mod spa;
pub mod static_files;

use std::sync::Arc;

use axum::extract::{OriginalUri, Path, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};

use crate::auth::extractors::{OptionalConnectInfo, OptionalSessionSlot};
use crate::policy::maintenance::strip_base_url;
use crate::state::HostState;

/// Emit an HTTP `302 Found` redirect (POST-redirect-GET safe, matching PHP `Location` 302).
pub fn redirect_302(location: &str) -> Response {
    build_redirect(StatusCode::FOUND, location)
}

/// Emit an HTTP `301 Moved Permanently` redirect (matching `.htaccess` `[R=301]`).
pub fn redirect_301(location: &str) -> Response {
    build_redirect(StatusCode::MOVED_PERMANENTLY, location)
}

fn build_redirect(status: StatusCode, location: &str) -> Response {
    let mut resp = status.into_response();
    let header_val = HeaderValue::from_str(location)
        .unwrap_or_else(|_| HeaderValue::from_static("/"));
    resp.headers_mut().insert(header::LOCATION, header_val);
    resp
}

/// Health endpoints mounted unconditionally.
pub fn health_router() -> Router<Arc<HostState>> {
    Router::new()
        .route("/healthz/live", get(health::live))
        .route("/healthz/ready", get(health::ready))
}

/// Public web routes:
/// PWA, RSS, static file dirs, and the Angular 22 SPA shell (`/` + `/pages/*` + `/admin/*`).
pub fn web_router() -> Router<Arc<HostState>> {
    Router::new()
        // PWA & feeds
        .route("/sw.js", get(pwa::service_worker))
        .route("/sw.php", get(pwa::service_worker))
        .route("/offline", get(pwa::offline_page))
        .route("/offline.php", get(pwa::offline_page))
        .route("/assets/favicon/manifest.php", get(pwa::web_manifest))
        .route("/manifest.webmanifest", get(pwa::web_manifest))
        .route("/pages/rss", get(rss::rss_feed))
        .route("/pages/rss.php", get(rss::rss_feed))
        // Crawler directives & sitemap
        .route("/robots.txt", get(seo_files::robots_txt))
        .route("/sitemap.xml", get(seo_files::sitemap_xml))
        // Legacy rules plugin asset path redirect (301 to /assets/rules/*)
        .route("/plugins/rules/assets/{*rest}", get(legacy_rules_assets_redirect))
        // Static files
        .route("/uploads/{*path}", get(static_files::serve_uploads))
        .route("/assets/{*path}", get(static_files::serve_assets))
        .route("/design-system/{*path}", get(static_files::serve_design_system))
        .route("/css/{*path}", get(static_files::serve_css))
        .route("/js/{*path}", get(static_files::serve_js))
        .route("/frontend/dist/{*path}", get(static_files::serve_frontend_dist))
        .route(
            "/features/ownership/assets/boosters/{*path}",
            get(static_files::serve_ownership_boosters),
        )
        .route("/docker/stack/reunion-logo.png", get(static_files::serve_stack_logo))
        // Unified Angular 22 SPA shell (public + admin routes)
        .route("/", get(spa::handle_spa_entry))
        .route("/index.php", get(spa::handle_spa_entry))
        .route("/decks", get(decks_redirect))
        .route("/decks/", get(decks_redirect))
        .route("/pages", get(spa::handle_spa_entry))
        .route("/pages/{*rest}", get(spa::handle_spa_entry))
        .route("/admin", get(spa::handle_spa_entry))
        .route("/admin/", get(spa::handle_spa_entry))
        .route("/admin/{*rest}", get(spa::handle_spa_entry))
        .fallback(unmatched_fallback)
}

async fn decks_redirect(
    State(state): State<Arc<HostState>>,
    OriginalUri(uri): OriginalUri,
) -> Response {
    let base = state.config.base_url.trim_end_matches('/');
    let target = match uri.query() {
        Some(q) if !q.is_empty() => format!("{base}/pages/decks?{q}"),
        _ => format!("{base}/pages/decks"),
    };
    redirect_302(&target)
}

async fn unmatched_fallback(
    State(state): State<Arc<HostState>>,
    method: Method,
    OriginalUri(uri): OriginalUri,
    headers: HeaderMap,
    connect_info: OptionalConnectInfo,
    slot: OptionalSessionSlot,
) -> Response {
    let rel = format!(
        "/{}",
        strip_base_url(uri.path(), &state.config.base_url).trim_start_matches('/')
    );
    let is_non_html_namespace = matches!(rel.as_str(), "/api" | "/papi" | "/auth" | "/healthz")
        || rel.starts_with("/api/")
        || rel.starts_with("/papi/")
        || rel.starts_with("/auth/")
        || rel.starts_with("/healthz/");
    if is_non_html_namespace {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "not_found" })),
        )
            .into_response();
    }
    if method == Method::GET || method == Method::HEAD {
        return spa::handle_spa_entry(
            State(state),
            method,
            OriginalUri(uri),
            headers,
            connect_info,
            slot,
        )
        .await;
    }
    (
        StatusCode::NOT_FOUND,
        [(
            header::CONTENT_TYPE,
            HeaderValue::from_static("text/plain; charset=utf-8"),
        )],
        "Not Found",
    )
        .into_response()
}

async fn legacy_rules_assets_redirect(
    State(state): State<Arc<HostState>>,
    Path(rest): Path<String>,
) -> Response {
    let trimmed = rest.trim_start_matches('/');
    if trimmed.is_empty()
        || trimmed.contains('\\')
        || trimmed.contains('\0')
        || trimmed.split('/').any(|seg| seg.is_empty() || seg == "." || seg == "..")
    {
        return StatusCode::NOT_FOUND.into_response();
    }
    let base = state.config.base_url.trim_end_matches('/');
    redirect_301(&format!("{base}/assets/rules/{trimmed}"))
}
