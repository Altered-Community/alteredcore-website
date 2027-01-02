use std::time::Duration;

use axum::http::{HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use content_html::raw_url_encode;
use reqwest::multipart::Form;
use serde_json::json;

use crate::auth::extractors::SessionContext;
use crate::state::HostState;

const PNG_MAGIC: &[u8] = b"\x89PNG\r\n\x1a\n";
const JPEG_MAGIC: &[u8] = b"\xFF\xD8\xFF";
const CARDAPI_TIMEOUT: Duration = Duration::from_secs(30);

pub fn cr_error_response(status: StatusCode, code: &str, detail: &str) -> Response {
    let mut resp = (
        status,
        axum::Json(json!({ "error": code, "detail": detail })),
    )
        .into_response();
    resp.headers_mut().insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    resp
}

pub fn multipart_error_response(err: axum::extract::multipart::MultipartError) -> Response {
    if err.status() == StatusCode::PAYLOAD_TOO_LARGE {
        cr_error_response(
            StatusCode::PAYLOAD_TOO_LARGE,
            "payload_too_large",
            "Upload payload exceeds maximum allowed size.",
        )
    } else {
        cr_error_response(
            StatusCode::BAD_REQUEST,
            "malformed_multipart",
            "Malformed multipart upload payload.",
        )
    }
}

pub fn cr_header_value(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            let code = c as u32;
            if code < 0x20 || code == 0x7f { ' ' } else { c }
        })
        .collect();
    cleaned.trim().chars().take(100).collect()
}

pub fn actor_headers(ctx: &SessionContext) -> Vec<(&'static str, String)> {
    let sub = ctx
        .data
        .kc_sub
        .as_deref()
        .map(cr_header_value)
        .filter(|s| !s.is_empty());
    if let Some(sub) = sub {
        let pseudo = ctx
            .data
            .kc_username
            .as_deref()
            .map(cr_header_value)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| sub.clone());
        return vec![("X-Actor-Id", sub), ("X-Actor", pseudo)];
    }
    if ctx.data.admin_logged_in {
        vec![("X-Actor", "local-admin".to_string())]
    } else {
        Vec::new()
    }
}

pub fn is_png_bytes(bytes: &[u8]) -> bool {
    bytes.starts_with(PNG_MAGIC)
}

pub fn detect_image_magic_mime(bytes: &[u8]) -> Option<&'static str> {
    if is_png_bytes(bytes) {
        Some("image/png")
    } else if bytes.starts_with(JPEG_MAGIC) {
        Some("image/jpeg")
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("image/webp")
    } else {
        None
    }
}

pub fn is_json_content_type(ct: &str) -> bool {
    let mime = ct
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    mime == "application/json" || (mime.starts_with("application/") && mime.ends_with("+json"))
}

pub fn normalize_source_art_mime(ct: &str) -> Option<&'static str> {
    match ct
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase()
        .as_str()
    {
        "image/png" => Some("image/png"),
        "image/jpeg" => Some("image/jpeg"),
        "image/webp" => Some("image/webp"),
        _ => None,
    }
}

pub fn normalize_source_color_space(raw: &str) -> Option<&'static str> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "adobe-rgb" => Some("adobe-rgb"),
        "srgb" => Some("srgb"),
        _ => None,
    }
}

pub fn build_cardapi_request(
    state: &HostState,
    ctx: &SessionContext,
    method: Method,
    url: &str,
    extra_headers: &[(&'static str, String)],
) -> reqwest::RequestBuilder {
    let mut req = state
        .http
        .request(method, url)
        .timeout(CARDAPI_TIMEOUT)
        .header("X-Api-Key", state.config.services.cardapi_admin_key.trim());
    for (k, v) in actor_headers(ctx) {
        req = req.header(k, v);
    }
    for (k, v) in extra_headers {
        req = req.header(*k, v.as_str());
    }
    req
}

fn content_type_header(resp: &reqwest::Response) -> String {
    resp.headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string()
}

pub async fn call_cardapi_json(
    state: &HostState,
    ctx: &SessionContext,
    method: Method,
    path: &str,
    query_pairs: &[(String, String)],
    raw_json_body: Option<&str>,
    extra_headers: &[(&'static str, String)],
) -> Result<(u16, String, String), String> {
    let base = state
        .config
        .services
        .cardapi_url
        .trim()
        .trim_end_matches('/');
    let mut url = format!("{base}{path}");
    if !query_pairs.is_empty() {
        let qs: Vec<String> = query_pairs
            .iter()
            .map(|(k, v)| format!("{}={}", raw_url_encode(k), raw_url_encode(v)))
            .collect();
        url.push('?');
        url.push_str(&qs.join("&"));
    }

    let mut req = build_cardapi_request(state, ctx, method, &url, extra_headers)
        .header(header::ACCEPT, "application/json");
    if let Some(body) = raw_json_body
        && !body.is_empty()
    {
        req = req
            .header(header::CONTENT_TYPE, "application/json")
            .body(body.to_string());
    }

    let resp = req.send().await.map_err(|e| {
        tracing::warn!(error = %e, path, "CardApi JSON request failed");
        "Unable to reach CardApi".to_string()
    })?;
    let status = resp.status().as_u16();
    let ct = content_type_header(&resp);
    let body = resp.text().await.unwrap_or_default();
    Ok((status, ct, body))
}

pub async fn send_cardapi_multipart(
    state: &HostState,
    ctx: &SessionContext,
    path: &str,
    form: Form,
    extra_headers: &[(&'static str, String)],
) -> Result<(u16, String, String), String> {
    let base = state
        .config
        .services
        .cardapi_url
        .trim()
        .trim_end_matches('/');
    let url = format!("{base}{path}");
    let resp = build_cardapi_request(state, ctx, Method::POST, &url, extra_headers)
        .header(header::ACCEPT, "application/json")
        .multipart(form)
        .send()
        .await
        .map_err(|e| {
            tracing::warn!(error = %e, path, "CardApi multipart request failed");
            "Unable to reach CardApi".to_string()
        })?;
    let status = resp.status().as_u16();
    let ct = content_type_header(&resp);
    let body = resp.text().await.unwrap_or_default();
    Ok((status, ct, body))
}

pub fn relay_cardapi_json(result: Result<(u16, String, String), String>) -> Response {
    let (status, ct, body) = match result {
        Ok(r) => r,
        Err(msg) => {
            return cr_error_response(StatusCode::BAD_GATEWAY, "cardapi_unreachable", &msg);
        }
    };
    let http_status = StatusCode::from_u16(status).unwrap_or(StatusCode::BAD_GATEWAY);
    let mut resp = if !body.is_empty() && is_json_content_type(&ct) {
        (http_status, body).into_response()
    } else if body.is_empty() && status == 204 {
        StatusCode::NO_CONTENT.into_response()
    } else {
        (
            http_status,
            axum::Json(json!({ "error": format!("HTTP {status}") })),
        )
            .into_response()
    };
    if status != 204 {
        resp.headers_mut().insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("application/json; charset=UTF-8"),
        );
    }
    resp.headers_mut().insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    resp
}
