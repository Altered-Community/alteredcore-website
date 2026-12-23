use std::sync::Arc;

use axum::Json;
use axum::extract::State;
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde_json::json;

use crate::state::HostState;

/// `GET /healthz/live` — liveness probe (always 200 once HTTP listener is bound).
pub async fn live() -> Response {
    let mut resp = (StatusCode::OK, Json(json!({ "status": "ok" }))).into_response();
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-store, max-age=0"),
    );
    resp
}

/// `GET /healthz/ready` — readiness probe verifying MySQL (when `web` role active)
/// and embedded SearchApi index readiness (when `search` role active).
pub async fn ready(State(state): State<Arc<HostState>>) -> Response {
    let roles = state.config.roles;

    let db_status = if roles.web {
        match state.db.as_ref() {
            Some(db) => match db.ping().await {
                Ok(()) => "ok",
                Err(_) => "error",
            },
            None => "unconfigured",
        }
    } else {
        "disabled"
    };

    let search_status = if roles.search {
        if state.search.is_ready() {
            "ok"
        } else {
            "warming"
        }
    } else {
        "disabled"
    };

    let db_ok = !roles.web || db_status == "ok";
    let search_ok = !roles.search || search_status == "ok";
    let all_ready = db_ok && search_ok;

    let status_code = if all_ready {
        StatusCode::OK
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    };
    let mut resp = (
        status_code,
        Json(json!({
            "status": if all_ready { "ready" } else { "not_ready" },
            "roles": { "web": roles.web, "search": roles.search },
            "db": db_status,
            "search": search_status,
        })),
    )
        .into_response();
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-store, max-age=0"),
    );
    if !all_ready {
        resp.headers_mut()
            .insert(header::RETRY_AFTER, HeaderValue::from_static("2"));
    }
    resp
}
