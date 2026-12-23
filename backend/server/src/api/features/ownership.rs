use std::path::Path;
use std::sync::Arc;

use axum::http::{HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use content_html::raw_url_encode;
use serde_json::{Value, json};

use crate::api::features::{authed_service_request, relay_service_json};
use crate::api::{API_JSON_MAX_BODY, decode_json_body};
use crate::auth::extractors::SessionContext;
use crate::error::ApiError;
use crate::state::HostState;

/// `GET /api/ownership/boosters-list` — exact port of `features/ownership/api/boosters-list.php`.
pub async fn handle_boosters_list(state: &Arc<HostState>, mut ctx: SessionContext) -> Response {
    if !state.config.keycloak.is_enabled() {
        let mut resp = ApiError::unauthenticated(false).into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    let Some(base) = state.config.services.proxy_target("ownership") else {
        let mut resp = ApiError::service_unavailable("Ownership API not configured").into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };

    let url = format!("{base}/api/boosters");
    let res = authed_service_request(state, &mut ctx, Method::GET, &url, None, 15).await;
    if res.status == 401 {
        let mut resp = ApiError::unauthenticated(res.auth_expired).into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    if res.status == 204 {
        let mut resp = (StatusCode::OK, axum::Json(json!([]))).into_response();
        resp.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("private, no-store"),
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }

    let Some(body) = res.body.filter(|_| !res.unreachable && (200..300).contains(&res.status))
    else {
        let mut resp = ApiError::bad_gateway("Ownership API error").into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };
    let Ok(Value::Array(mut items)) = serde_json::from_str::<Value>(&body) else {
        let mut resp = ApiError::bad_gateway("Ownership API error").into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };

    let boosters_dir = state
        .config
        .site_root
        .join("features")
        .join("ownership")
        .join("assets")
        .join("boosters");
    for item in &mut items {
        if let Some(obj) = item.as_object_mut() {
            let file = obj
                .get("imagePath")
                .and_then(Value::as_str)
                .and_then(|raw| Path::new(raw).file_name())
                .and_then(|n| n.to_str())
                .filter(|n| !n.is_empty() && !n.contains('/') && !n.contains('\\'))
                .map(str::to_string);
            let resolved = file.and_then(|fname| {
                boosters_dir.join(&fname).is_file().then(|| {
                    let enc = raw_url_encode(&fname);
                    format!(
                        "{}/features/ownership/assets/boosters/{enc}",
                        state.config.base_url
                    )
                })
            });
            obj.insert(
                "imagePath".to_string(),
                resolved.map(Value::String).unwrap_or(Value::Null),
            );
        }
    }

    let mut resp = (StatusCode::OK, axum::Json(Value::Array(items))).into_response();
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    ctx.commit(state, resp.headers_mut()).await;
    resp
}

/// `POST /api/ownership/boosters-open` — exact port of `features/ownership/api/boosters-open.php`.
pub async fn handle_boosters_open(
    state: &Arc<HostState>,
    mut ctx: SessionContext,
    body: &[u8],
) -> Response {
    if !state.config.keycloak.is_enabled() {
        let mut resp = ApiError::unauthenticated(false).into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    let Some(base) = state.config.services.proxy_target("ownership") else {
        let mut resp = ApiError::service_unavailable("Ownership API not configured").into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };

    let parsed = match decode_json_body(body, API_JSON_MAX_BODY) {
        Ok(v) => v,
        Err(err) => {
            let mut resp = err.into_response();
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        }
    };

    let booster_key = parsed
        .get("boosterTypeKey")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if booster_key.is_empty() {
        let mut resp = ApiError::bad_request("Missing boosterTypeKey").into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    if booster_key.len() > 80
        || !booster_key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        let mut resp = ApiError::bad_request("Invalid boosterTypeKey").into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }

    let quantity = parsed
        .get("quantity")
        .and_then(Value::as_i64)
        .unwrap_or(1)
        .clamp(1, 100);
    let locale = parsed
        .get("locale")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| ctx.ui_lang());

    let enc_key = raw_url_encode(booster_key);
    let enc_loc = raw_url_encode(locale);
    let url = format!("{base}/api/boosters/{enc_key}/open?locale={enc_loc}");
    let payload = json!({ "quantity": quantity });

    let res = authed_service_request(state, &mut ctx, Method::POST, &url, Some(&payload), 15).await;
    let mut resp = relay_service_json(res, "Ownership API error");
    ctx.commit(state, resp.headers_mut()).await;
    resp
}
