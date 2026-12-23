use std::collections::HashMap;
use std::sync::Arc;

use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use chrono::Utc;
use events_sync::{
    BgaLoadedData, EventsDataError, EventsStateContext, EventsStateQuery, event_brands_for_js,
    load_bga_tournaments_from_path, load_event_brands_json, load_frontier_seasons_json,
};
use serde_json::json;
use sqlx::Row;

use crate::api::features::MultiQuery;
use crate::api::site::asset_url;
use crate::auth::extractors::SessionContext;
use crate::error::ApiError;
use crate::state::HostState;

pub const EVENTS_BRANDS_REL_DIR: &str = "uploads/p_reunion-events/brands";
pub const FRONTIER_LOGO_SETTING_KEY: &str = "re_frontier_logo_file";
pub const FRONTIER_LOGO_LEGACY_SETTING_KEY: &str = "re_frontier_logo";
pub const FRONTIER_LOGO_PLUGIN_LEGACY_KEY: &str = "frontier_logo";

/// Resolve a Frontier or Event Brand logo setting/filename into a public asset URL.
/// Bare filenames (without `/`) resolve inside `uploads/p_reunion-events/brands/<file>`.
pub fn resolve_events_logo_url(base_url: &str, raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        return trimmed.to_string();
    }
    if trimmed.contains("..")
        || trimmed.contains('\\')
        || trimmed.bytes().any(|b| b <= 0x1f || b == 0x7f)
    {
        return String::new();
    }
    if trimmed.contains('/') {
        return asset_url(base_url, trimmed);
    }
    if trimmed.starts_with('.') {
        return String::new();
    }
    asset_url(base_url, &format!("{EVENTS_BRANDS_REL_DIR}/{trimmed}"))
}

/// Load the Frontier logo setting, reading `re_frontier_logo_file` first and falling back
/// to the legacy `re_frontier_logo` site setting (and plugin table `frontier_logo`).
pub async fn resolve_frontier_logo_setting(
    state: &HostState,
    settings: &HashMap<String, String>,
) -> String {
    if let Some(v) = settings
        .get(FRONTIER_LOGO_SETTING_KEY)
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
    {
        return v.to_string();
    }
    load_re_setting(
        state,
        settings,
        FRONTIER_LOGO_LEGACY_SETTING_KEY,
        FRONTIER_LOGO_PLUGIN_LEGACY_KEY,
    )
    .await
}

/// Resolve ATT API key (env `ATT_API_KEY` -> `site_settings.re_api_key` -> legacy `{plugin_re_settings}`).
async fn resolve_att_api_key(state: &HostState, settings: &HashMap<String, String>) -> Option<String> {
    let env_key = state.config.services.att_api_key.trim();
    if !env_key.is_empty() {
        return Some(env_key.to_string());
    }
    if let Some(k) = settings
        .get("re_api_key")
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
    {
        return Some(k.to_string());
    }
    if let Some(ref db) = state.db {
        let sql = db.q("SELECT `value` FROM {plugin_re_settings} WHERE `key` = 'api_key' LIMIT 1");
        if let Ok(Some(val)) = sqlx::query_scalar::<_, Option<String>>(&sql)
            .fetch_optional(db.pool())
            .await
            && let Some(k) = val.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
        {
            return Some(k);
        }
    }
    None
}

async fn load_re_setting(
    state: &HostState,
    settings: &HashMap<String, String>,
    site_key: &str,
    legacy_key: &str,
) -> String {
    if let Some(v) = settings
        .get(site_key)
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
    {
        return v.to_string();
    }
    if let Some(ref db) = state.db {
        let sql = db.q("SELECT `value` FROM {plugin_re_settings} WHERE `key` = ? LIMIT 1");
        if let Ok(Some(row)) = sqlx::query(&sql)
            .bind(legacy_key)
            .fetch_optional(db.pool())
            .await
            && let Some(v) = row.try_get::<Option<String>, _>(0).ok().flatten()
            && !v.trim().is_empty()
        {
            return v;
        }
    }
    String::new()
}

/// `GET /api/events/events` — exact port of `features/events/api/data.php`.
pub async fn handle_events_data(
    state: &Arc<HostState>,
    ctx: SessionContext,
    settings: &HashMap<String, String>,
) -> Response {
    let api_key = resolve_att_api_key(state, settings).await;
    if api_key.is_none() {
        let mut resp = ApiError::with_body(
            StatusCode::SERVICE_UNAVAILABLE,
            json!({
                "error": "API key not configured",
                "code": "NO_API_KEY",
            }),
        )
        .into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }

    match state
        .events()
        .fetch_events_data_with_key(50, 0, api_key.as_deref())
        .await
    {
        Ok(data) => {
            let mut resp = (StatusCode::OK, axum::Json(data)).into_response();
            ctx.commit(state, resp.headers_mut()).await;
            resp
        }
        Err(EventsDataError::NoApiKey) => {
            let mut resp = ApiError::with_body(
                StatusCode::SERVICE_UNAVAILABLE,
                json!({
                    "error": "API key not configured",
                    "code": "NO_API_KEY",
                }),
            )
            .into_response();
            ctx.commit(state, resp.headers_mut()).await;
            resp
        }
        Err(EventsDataError::UpstreamError) => {
            let mut resp = ApiError::bad_gateway("Upstream API error").into_response();
            ctx.commit(state, resp.headers_mut()).await;
            resp
        }
    }
}

/// `GET /api/events/state` — exact port of `features/events/api/state.php` via `events-sync`.
pub async fn handle_events_state(
    state: &Arc<HostState>,
    ctx: SessionContext,
    settings: &HashMap<String, String>,
    query: &MultiQuery,
) -> Response {
    let ui_lang = ctx.ui_lang().to_string();
    let api_key = resolve_att_api_key(state, settings).await;

    let bga_path = state.config.bga_tournaments_path();
    let bga_data = if bga_path.is_file() {
        load_bga_tournaments_from_path(&bga_path)
    } else {
        BgaLoadedData::default()
    };

    let seasons_json =
        load_re_setting(state, settings, "re_frontier_seasons", "frontier_seasons").await;
    let frontier_seasons = if seasons_json.is_empty() {
        Vec::new()
    } else {
        load_frontier_seasons_json(&seasons_json)
    };

    let raw_logo = resolve_frontier_logo_setting(state, settings).await;
    let frontier_logo_url = resolve_events_logo_url(&state.config.base_url, &raw_logo);

    let brands_json = load_re_setting(state, settings, "re_event_brands", "event_brands").await;
    let base = state.config.base_url.clone();
    let raw_brands = if brands_json.is_empty() {
        Vec::new()
    } else {
        load_event_brands_json(&brands_json, |p| resolve_events_logo_url(&base, p))
    };
    let event_brands = event_brands_for_js(&raw_brands);

    let state_query = EventsStateQuery {
        lang: ui_lang,
        city: query.scalar("city").map(str::to_string),
        radius: query
            .scalar("radius")
            .and_then(|s| s.trim().parse::<i32>().ok()),
        date_from: query
            .scalar("dateFrom")
            .or_else(|| query.scalar("date_from"))
            .map(str::to_string),
        date_to: query
            .scalar("dateTo")
            .or_else(|| query.scalar("date_to"))
            .map(str::to_string),
        lat: query.scalar("lat").and_then(|s| s.trim().parse::<f64>().ok()),
        lon: query.scalar("lon").and_then(|s| s.trim().parse::<f64>().ok()),
        client_ip: Some(ctx.meta.client_ip_hash.clone()),
    };

    let context = EventsStateContext {
        bga_data,
        frontier_seasons,
        frontier_logo_url,
        event_brands,
    };

    let payload = state
        .events()
        .build_events_state_with_key(&state_query, &context, Utc::now(), api_key.as_deref())
        .await;

    let mut resp = (StatusCode::OK, axum::Json(payload)).into_response();
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    ctx.commit(state, resp.headers_mut()).await;
    resp
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_events_logo_url_handles_bare_filenames_and_paths() {
        assert_eq!(resolve_events_logo_url("", ""), "");
        assert_eq!(
            resolve_events_logo_url("", "frontier_abc123.png"),
            "/uploads/p_reunion-events/brands/frontier_abc123.png"
        );
        assert_eq!(
            resolve_events_logo_url("/sub", "brand_1.webp"),
            "/sub/uploads/p_reunion-events/brands/brand_1.webp"
        );
        assert_eq!(
            resolve_events_logo_url("", "uploads/custom/logo.png"),
            "/uploads/custom/logo.png"
        );
        assert_eq!(
            resolve_events_logo_url("", "https://cdn.example/logo.png"),
            "https://cdn.example/logo.png"
        );
        assert_eq!(resolve_events_logo_url("", "../secret.png"), "");
    }
}
