use std::sync::{Arc, OnceLock};

use axum::Router;
use axum::body::Body;
use axum::extract::{OriginalUri, Path, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::any;
use regex::Regex;
use serde_json::json;

use crate::auth::extractors::{OptionalConnectInfo, SessionContext};
use crate::auth::keycloak;
use crate::auth::session::unix_now;
use crate::error::ApiError;
use crate::policy::maintenance::is_maintenance_enabled;
use crate::state::HostState;

pub const SERVICE_PROXY_MAX_BODY: usize = 1_048_576; // 1 MiB
const SERVICE_PROXY_MAX_RESPONSE_BYTES: usize = 16 * 1024 * 1024; // 16 MiB
const SANDBOX_CSP: &str = "default-src 'none'; frame-ancestors 'none'; sandbox";

pub fn router() -> Router<Arc<HostState>> {
    Router::new().route("/api/v1/services/{service}/{*path}", any(handle_service_proxy))
}

/// Validate proxied upstream path segments (exact port of `api/v1/services/proxy.php`):
/// - Must start with `api/` and have at least 2 segments
/// - Every segment must match `^[A-Za-z0-9._~-]+$` and never be `.` or `..` (no `%`)
/// - Must not target `api/(admin|internal|metrics|health)`
pub fn is_valid_proxy_path(path: &str) -> bool {
    let segments: Vec<&str> = path.split('/').collect();
    if segments.len() < 2 || segments[0] != "api" {
        return false;
    }
    static SEG_RE: OnceLock<Regex> = OnceLock::new();
    let seg_re = SEG_RE.get_or_init(|| Regex::new(r"^[A-Za-z0-9._~-]+$").unwrap());
    for seg in &segments {
        if !seg_re.is_match(seg) || *seg == "." || *seg == ".." {
            return false;
        }
    }
    static BLOCKED_PREFIX_RE: OnceLock<Regex> = OnceLock::new();
    !BLOCKED_PREFIX_RE
        .get_or_init(|| Regex::new(r"(?i)^api/(?:admin|internal|metrics|health)(?:/|$)").unwrap())
        .is_match(path)
}

/// Exact port of `api/v1/services/proxy.php` with ordering preserved:
/// service allowlist -> feature availability -> path validation -> method check ->
/// maintenance check -> CSRF check -> fail-closed auth -> 1 MiB body limit -> upstream relay + 401 retry.
async fn handle_service_proxy(
    State(state): State<Arc<HostState>>,
    Path((raw_service, raw_path)): Path<(String, String)>,
    method: Method,
    OriginalUri(uri): OriginalUri,
    headers: HeaderMap,
    connect_info: OptionalConnectInfo,
    body: axum::body::Bytes,
) -> Response {
    let wrap = |mut resp: Response| -> Response {
        let h = resp.headers_mut();
        h.insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("no-store, max-age=0"),
        );
        h.insert(
            header::X_CONTENT_TYPE_OPTIONS,
            HeaderValue::from_static("nosniff"),
        );
        h.insert(
            header::CONTENT_SECURITY_POLICY,
            HeaderValue::from_static(SANDBOX_CSP),
        );
        resp
    };

    let service: String = raw_service
        .chars()
        .filter(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == '-')
        .collect();

    let Some(upstream_base) = state.config.services.proxy_target(&service) else {
        return wrap(ApiError::not_found("unknown_service").into_response());
    };

    let settings = state.settings.all().await;
    let mut ctx = SessionContext::load(&state, &headers, connect_info, None).await;
    let is_admin = ctx.admin.can_view_admin_panel_effective();
    let policy = state
        .features()
        .evaluate(&settings, is_admin, &state.config.base_url, &ctx.meta.host);
    if !policy.is_service_available(&service) {
        let mut resp = wrap(ApiError::not_found("feature_disabled").into_response());
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    }

    if !is_valid_proxy_path(&raw_path) {
        let mut resp = wrap(ApiError::bad_request("bad_path").into_response());
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    }

    if !matches!(
        method,
        Method::GET | Method::POST | Method::PUT | Method::PATCH | Method::DELETE
    ) {
        let mut resp = wrap(
            ApiError::method_not_allowed("GET, POST, PUT, PATCH, DELETE").into_response(),
        );
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    }

    if is_maintenance_enabled(&settings) && !is_admin {
        let mut resp = wrap(ApiError::maintenance().into_response());
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    }

    // CSRF check runs BEFORE auth fail-closed (matches ServiceProxySecurityTest 3b)
    if method != Method::GET {
        let csrf = headers.get("x-csrf-token").and_then(|v| v.to_str().ok());
        if !ctx.data.csrf_valid(csrf) {
            let mut resp = wrap(ApiError::forbidden("csrf").into_response());
            ctx.commit(&state, resp.headers_mut()).await;
            return resp;
        }
    }

    let kc_mode = state.config.keycloak.is_enabled();
    let is_logged_in = ctx.is_logged_in();
    let user_id = if is_logged_in && kc_mode {
        ctx.user_id()
    } else {
        0
    };
    let allow_anon = state
        .features()
        .allows_anonymous_proxy_get(&service, method.as_str(), &raw_path);

    // Fail closed BEFORE checking body / calling upstream
    if user_id <= 0 && !allow_anon {
        let mut resp = wrap(ApiError::unauthenticated(kc_mode).into_response());
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    }

    if method != Method::GET && body.len() > SERVICE_PROXY_MAX_BODY {
        let mut resp = wrap(
            ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "body_too_large").into_response(),
        );
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    }

    // Acquire Keycloak access token if logged in
    let now = unix_now();
    let mut bearer: Option<String> = None;
    let mut token_expired = false;
    if user_id > 0 {
        let global_logout = ctx.meta.cookie("ac_global_logout").map(str::to_string);
        let has_rem = ctx.meta.cookie("kc_remember").is_some();
        let is_https = ctx.meta.is_https;
        bearer = keycloak::get_access_token(
            &state,
            keycloak::AccessTokenRequest {
                session: &mut ctx.data,
                user_id,
                force_refresh: false,
                global_logout_cookie: global_logout.as_deref(),
                has_remember_cookie: has_rem,
                is_https,
                pending_cookies: &mut ctx.pending_cookies,
                dirty: &mut ctx.dirty,
                now,
            },
        )
        .await;
        if bearer.is_none() && !allow_anon {
            let mut resp = wrap(ApiError::unauthenticated(kc_mode).into_response());
            ctx.commit(&state, resp.headers_mut()).await;
            return resp;
        }
    }

    let target_url = match uri.query() {
        Some(q) if !q.is_empty() => format!("{upstream_base}/{raw_path}?{q}"),
        _ => format!("{upstream_base}/{raw_path}"),
    };

    let mut upstream_res =
        send_proxy_upstream(&state.http, &method, &target_url, &headers, &body, bearer.as_deref())
            .await;

    // Single automatic 401 refresh-and-retry
    if let Ok(ref res) = upstream_res
        && res.status == StatusCode::UNAUTHORIZED
        && user_id > 0
    {
        if bearer.is_some() {
            let global_logout = ctx.meta.cookie("ac_global_logout").map(str::to_string);
            let has_rem = ctx.meta.cookie("kc_remember").is_some();
            let is_https = ctx.meta.is_https;
            let renewed = keycloak::get_access_token(
                &state,
                keycloak::AccessTokenRequest {
                    session: &mut ctx.data,
                    user_id,
                    force_refresh: true,
                    global_logout_cookie: global_logout.as_deref(),
                    has_remember_cookie: has_rem,
                    is_https,
                    pending_cookies: &mut ctx.pending_cookies,
                    dirty: &mut ctx.dirty,
                    now,
                },
            )
            .await;
            if let Some(ref fresh) = renewed {
                upstream_res = send_proxy_upstream(
                    &state.http,
                    &method,
                    &target_url,
                    &headers,
                    &body,
                    Some(fresh.as_str()),
                )
                .await;
            } else if allow_anon {
                upstream_res =
                    send_proxy_upstream(&state.http, &method, &target_url, &headers, &body, None)
                        .await;
                if upstream_res
                    .as_ref()
                    .is_ok_and(|r| r.status == StatusCode::UNAUTHORIZED)
                {
                    token_expired = true;
                }
            } else {
                token_expired = true;
            }
        } else {
            token_expired = true;
        }
    }

    let upstream = match upstream_res {
        Ok(r) => r,
        Err(_) => {
            let mut resp = wrap(
                ApiError::with_body(
                    StatusCode::BAD_GATEWAY,
                    json!({ "error": "service_unreachable", "service": service }),
                )
                .into_response(),
            );
            ctx.commit(&state, resp.headers_mut()).await;
            return resp;
        }
    };

    let mut resp = if upstream.status == StatusCode::NO_CONTENT
        || upstream.status == StatusCode::NOT_MODIFIED
    {
        Response::builder()
            .status(upstream.status)
            .body(Body::empty())
            .unwrap_or_else(|_| StatusCode::NO_CONTENT.into_response())
    } else {
        let mut r = Response::new(Body::from(upstream.body));
        *r.status_mut() = upstream.status;
        let ct = if upstream.content_type.is_empty() {
            "application/json"
        } else {
            upstream.content_type.as_str()
        };
        if let Ok(v) = HeaderValue::from_str(ct) {
            r.headers_mut().insert(header::CONTENT_TYPE, v);
        }
        r
    };

    if upstream.status == StatusCode::UNAUTHORIZED && kc_mode && (!is_logged_in || token_expired) {
        resp.headers_mut().insert(
            header::HeaderName::from_static("x-ac-auth-state"),
            HeaderValue::from_static("unauthenticated"),
        );
    }

    let mut resp = wrap(resp);
    ctx.commit(&state, resp.headers_mut()).await;
    resp
}

struct UpstreamPayload {
    status: StatusCode,
    content_type: String,
    body: axum::body::Bytes,
}

async fn send_proxy_upstream(
    client: &reqwest::Client,
    method: &Method,
    url: &str,
    incoming_headers: &HeaderMap,
    body: &axum::body::Bytes,
    bearer: Option<&str>,
) -> Result<UpstreamPayload, safe_http::SafeHttpError> {
    let mut req = client.request(method.clone(), url);
    for hdr_name in [header::ACCEPT, header::CONTENT_TYPE, header::ACCEPT_LANGUAGE] {
        if let Some(val) = incoming_headers.get(&hdr_name)
            && let Ok(s) = val.to_str()
            && !s.bytes().any(|b| b == b'\r' || b == b'\n' || b == 0)
        {
            req = req.header(hdr_name, s);
        }
    }
    if let Some(tok) = bearer
        && !tok.is_empty()
        && !tok.bytes().any(|b| b == b'\r' || b == b'\n' || b == 0)
    {
        req = req.bearer_auth(tok);
    }
    if method != Method::GET {
        req = req.body(body.clone());
    }
    let resp = req
        .send()
        .await
        .map_err(safe_http::SafeHttpError::Transport)?;
    let status = resp.status();
    let content_type = resp
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let bytes = safe_http::read_capped_bytes(resp, SERVICE_PROXY_MAX_RESPONSE_BYTES).await?;
    Ok(UpstreamPayload {
        status,
        content_type,
        body: axum::body::Bytes::from(bytes),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn proxy_path_validator_matches_security_regressions() {
        assert!(is_valid_proxy_path("api/decks"));
        assert!(is_valid_proxy_path("api/decks/public"));
        assert!(is_valid_proxy_path("api/decks/01a1-b2c3.v1_~"));
        assert!(!is_valid_proxy_path("api"));
        assert!(!is_valid_proxy_path("other/decks"));
        assert!(!is_valid_proxy_path("api/../secret"));
        assert!(!is_valid_proxy_path("api/decks/%2e%2e/admin"));
        assert!(!is_valid_proxy_path("api/admin/users"));
        assert!(!is_valid_proxy_path("api/internal/config"));
        assert!(!is_valid_proxy_path("api/metrics"));
        assert!(!is_valid_proxy_path("api/health"));
    }
}
