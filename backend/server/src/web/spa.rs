mod analytics;
mod manifest;
mod render;
mod seo;

use std::collections::HashMap;
use std::sync::Arc;

use axum::extract::{OriginalUri, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde_json::Value;

use crate::auth::extractors::{OptionalConnectInfo, SessionContext};
use crate::auth::keycloak;
use crate::policy::maintenance::{maintenance_content, should_enforce_maintenance, strip_base_url};
use crate::state::HostState;
use crate::web::{redirect_301, redirect_302};

use self::analytics::track_page_view;
use self::render::{SpaRenderParams, render_spa_html};
use self::seo::{
    extract_deck_id_for_meta, fetch_deck_route_meta, load_banner_bg_image, load_content_page_meta,
    load_news_meta,
};

pub use self::analytics::extract_tracked_page_slug;
pub use self::manifest::{
    AppManifest, PreloadLink, ds_component_files, ds_density_script, ds_token, ds_url,
    read_app_manifest, resolve_css_token, shell_preloads, spa_shell_document_stylesheets,
};
pub use self::render::{build_site_bootstrap_payload, default_user_menu_items};
pub use self::seo::{
    ContentPageMetaRow, NewsMetaRow, RouteMeta, RouteMetaInput, feature_redirect_url,
    legacy_301_redirect, resolve_nav_url, resolve_route_meta_pure, resolve_url_lang,
    subpath_is_valid,
};

pub const SPA_APP_CONTRACT_VERSION: u32 = 2;

/// HTML entity escaping matching PHP `h()` (`ENT_QUOTES | ENT_SUBSTITUTE`, `double_encode = true`).
pub fn html_escape(input: &str) -> String {
    content_html::escape_html_strict(input)
}

/// Serialize JSON safely for embedding inside `<script type="application/json">` or inline JS.
/// Matches PHP `JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS`.
pub fn safe_json_for_script(val: &Value) -> String {
    let raw = serde_json::to_string(val).unwrap_or_else(|_| "{}".to_string());
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        match ch {
            '<' => out.push_str("\\u003C"),
            '>' => out.push_str("\\u003E"),
            '&' => out.push_str("\\u0026"),
            '\'' => out.push_str("\\u0027"),
            '\u{2028}' => out.push_str("\\u2028"),
            '\u{2029}' => out.push_str("\\u2029"),
            other => out.push(other),
        }
    }
    out
}

/// Validate a relative manifest file path (rejects leading `/`, `..`, `\0`).
pub fn spa_shell_safe_path(path: &str) -> Option<String> {
    let norm = path.replace('\\', "/");
    if norm.is_empty() || norm.starts_with('/') || norm.contains("..") || norm.contains('\0') {
        return None;
    }
    Some(norm)
}

/// Main SPA shell entry handler (`/` and `/pages/*` and `/admin/*`), matching `spa-entry.php`.
pub async fn handle_spa_entry(
    State(state): State<Arc<HostState>>,
    method: Method,
    OriginalUri(uri): OriginalUri,
    headers: HeaderMap,
    connect_info: OptionalConnectInfo,
) -> Response {
    let request_path = uri.path();
    let raw_query = uri.query();

    // 1. Legacy 301 redirects (/pages/tr-card(.php) -> /pages/card, /pages/{slug}.php -> /pages/{slug})
    if let Some(target) = legacy_301_redirect(request_path, raw_query, &state.config.base_url) {
        return redirect_301(&target);
    }

    let query: HashMap<String, String> = raw_query
        .and_then(|q| serde_urlencoded::from_str::<Vec<(String, String)>>(q).ok())
        .map(|pairs| pairs.into_iter().collect())
        .unwrap_or_default();

    let mut ctx = SessionContext::load(
        &state,
        &headers,
        connect_info,
        query.get("lang").map(String::as_str),
    )
    .await;

    // 2. Server-side /admin/* auth gate (matches PHP `requireAdmin()` & `admin/login.php` 302 contract):
    //    unauthenticated visitors redirect immediately to Keycloak or local login without flashing
    //    the SPA shell; authenticated non-admins redirect to site home.
    let full_uri = match raw_query {
        Some(q) if !q.is_empty() => format!("{request_path}?{q}"),
        _ => request_path.to_string(),
    };
    let base = &state.config.base_url;
    let rel_path = format!(
        "/{}",
        strip_base_url(request_path, base).trim_start_matches('/')
    );
    let rel_trimmed = if rel_path == "/" {
        "/"
    } else {
        rel_path.trim_end_matches('/')
    };
    let is_admin_path = rel_trimmed == "/admin" || rel_trimmed.starts_with("/admin/");
    if is_admin_path {
        let is_admin_login =
            rel_trimmed == "/admin/login" || rel_trimmed == "/admin/login.php";
        let admin_home = format!("{base}/admin/");
        if is_admin_login {
            let loc = if ctx.admin.can_view_admin_panel() {
                admin_home
            } else {
                let encoded = content_html::raw_url_encode(&admin_home);
                if state.config.keycloak.is_enabled() {
                    format!("{base}/auth/keycloak-login?return={encoded}")
                } else {
                    format!("{base}/pages/login?redirect={encoded}")
                }
            };
            let mut resp = redirect_302(&loc);
            resp.headers_mut().insert(
                header::CACHE_CONTROL,
                HeaderValue::from_static("private, no-store"),
            );
            ctx.commit(&state, resp.headers_mut()).await;
            return resp;
        }
        if !ctx.admin.can_view_admin_panel() {
            let loc = if !ctx.is_logged_in() {
                let encoded = content_html::raw_url_encode(&full_uri);
                if state.config.keycloak.is_enabled() {
                    format!("{base}/auth/keycloak-login?return={encoded}")
                } else {
                    format!("{base}/pages/login?redirect={encoded}")
                }
            } else if base.is_empty() {
                "/".to_string()
            } else {
                format!("{base}/")
            };
            let mut resp = redirect_302(&loc);
            resp.headers_mut().insert(
                header::CACHE_CONTROL,
                HeaderValue::from_static("private, no-store"),
            );
            ctx.commit(&state, resp.headers_mut()).await;
            return resp;
        }
    }

    // 3. Silent SSO redirect (Keycloak prompt=none on browser top-level navigation)
    if let Some((loc, sso_cookie)) =
        keycloak::check_silent_sso_redirect(&state, &ctx, &method, &headers, &full_uri)
    {
        ctx.pending_cookies.push(sso_cookie);
        let mut resp = redirect_302(&loc);
        resp.headers_mut()
            .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    }

    let settings = state.settings.all().await;
    let ui_lang = ctx.ui_lang();
    let lang = ctx.lang.clone();
    let is_admin = ctx.admin.can_view_admin_panel_effective();
    let site_name = settings
        .get("site_name")
        .filter(|s| !s.is_empty())
        .cloned()
        .unwrap_or_else(|| state.config.site_name.clone());

    let maintenance_enforced = should_enforce_maintenance(
        &settings,
        is_admin || (is_admin_path && ctx.admin.can_view_admin_panel()),
        request_path,
        base,
    );

    let policy = state
        .features()
        .evaluate(&settings, is_admin, base, &ctx.meta.host);

    let route_meta = if maintenance_enforced {
        let mc = maintenance_content(&settings, ui_lang);
        RouteMeta {
            status: 503,
            title: mc.title,
            robots: "noindex, nofollow".to_string(),
            ..Default::default()
        }
    } else {
        let banner_bg = load_banner_bg_image(state.db.as_ref()).await;
        let deck_meta = if policy.is_feature_active("rebuilder") {
            if let Some(deck_id) = extract_deck_id_for_meta(request_path, &query, base) {
                fetch_deck_route_meta(&state, &deck_id, &lang).await
            } else {
                None
            }
        } else {
            None
        };

        let rel_slug = extract_tracked_page_slug(request_path, base);
        let news_row = if rel_slug == "news-detail" {
            let allow_preview = query.get("preview").is_some_and(|v| !v.is_empty() && v != "0")
                && ctx.admin.has_section("news");
            load_news_meta(
                state.db.as_ref(),
                query.get("slug").map(String::as_str),
                query.get("id").and_then(|s| s.parse::<i64>().ok()).unwrap_or(0),
                !allow_preview,
            )
            .await
        } else {
            None
        };

        let content_page = if rel_slug != "index" && rel_slug != "404" && rel_slug != "news-detail"
        {
            load_content_page_meta(state.db.as_ref(), &rel_slug).await
        } else {
            None
        };

        let feature_pages = policy.all_pages();
        let mc = maintenance_content(&settings, ui_lang);
        let cdn_pub = state.config.services.public_cdn();
        let can_view_drafts = is_admin && ctx.admin.has_section("pages");

        resolve_route_meta_pure(
            request_path,
            &query,
            &RouteMetaInput {
                lang: &lang,
                ui_lang,
                base_url: base,
                is_admin,
                can_view_draft_pages: can_view_drafts,
                maintenance_title: &mc.title,
                cdn_public_url: &cdn_pub,
                banner_bg_image: banner_bg.as_deref(),
                deck_meta,
                news_row,
                content_page,
                policy: &policy,
                feature_pages: &feature_pages,
                alias_groups: state.features().alias_groups(),
            },
        )
    };

    // 3. Page view tracking (non-maintenance, non-admin-path, non-bot)
    if !maintenance_enforced && !request_path.contains("/admin") {
        let tracked = if route_meta.status == 404 {
            "404".to_string()
        } else {
            extract_tracked_page_slug(request_path, base)
        };
        track_page_view(&state, &mut ctx, &tracked).await;
    }

    // 4. Feature redirect hooks (only when not maintenance and not 404)
    if !maintenance_enforced
        && route_meta.status != 404
        && let Some(target) = feature_redirect_url(request_path, &query, base, &policy)
    {
        let mut resp = redirect_302(&target);
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    }

    let bootstrap =
        build_site_bootstrap_payload(&state, &mut ctx, !maintenance_enforced, maintenance_enforced)
            .await;
    let manifest = state.cached_app_manifest();
    let preloads = shell_preloads(&manifest, ui_lang);

    let html = render_spa_html(
        &state,
        SpaRenderParams {
            settings: &settings,
            ctx: &ctx,
            request_path,
            query: &query,
            site_name: &site_name,
            route_meta: &route_meta,
            manifest: &manifest,
            preloads: &preloads,
            bootstrap: &bootstrap,
            is_admin,
        },
    );

    let status = StatusCode::from_u16(if maintenance_enforced {
        503
    } else {
        route_meta.status
    })
    .unwrap_or(StatusCode::OK);

    let mut resp = (status, html).into_response();
    let resp_headers = resp.headers_mut();
    resp_headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("text/html; charset=UTF-8"),
    );
    resp_headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store, max-age=0"),
    );
    if maintenance_enforced {
        resp_headers.insert(header::RETRY_AFTER, HeaderValue::from_static("3600"));
    }
    if route_meta.robots == "noindex, nofollow" {
        resp_headers.insert(
            header::HeaderName::from_static("x-robots-tag"),
            HeaderValue::from_static("noindex, nofollow"),
        );
    }
    ctx.commit(&state, resp_headers).await;
    resp
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn safe_json_for_script_prevents_script_breakout() {
        let s = safe_json_for_script(&json!({"html": "</script><script>alert('x&y')</script>"}));
        assert!(!s.contains("</script>"));
        assert!(s.contains("\\u003C/script\\u003E"));
        assert!(s.contains("\\u0026"));
        assert!(s.contains("\\u0027"));
    }
}
