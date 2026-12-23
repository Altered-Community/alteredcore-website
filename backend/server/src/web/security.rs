use std::sync::Arc;

use axum::extract::{ConnectInfo, Request, State};
use axum::http::header::{self, HeaderName, HeaderValue};
use axum::middleware::Next;
use axum::response::Response;

use crate::auth::extractors::should_trust_forwarded;
use crate::state::HostState;

const CSP_REPORT_ONLY: &str = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; font-src 'self' https: data:; connect-src 'self' https:; frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'";
const PERMISSIONS_POLICY: &str =
    "camera=(self), microphone=(), geolocation=(), payment=(), usb=()";
const HSTS_VALUE: &str = "max-age=31536000; includeSubDomains";

/// Global HTTP security headers middleware matching `.htaccess` (`mod_headers`).
pub async fn security_headers_middleware(
    State(state): State<Arc<HostState>>,
    req: Request,
    next: Next,
) -> Response {
    let remote_ip = req
        .extensions()
        .get::<ConnectInfo<std::net::SocketAddr>>()
        .map(|ci| ci.0.ip().to_string());
    let trust_fwd = should_trust_forwarded(&state.config.trusted_proxies, remote_ip.as_deref());
    let is_https = state.config.force_https
        || (trust_fwd
            && (req
                .headers()
                .get("x-forwarded-proto")
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.split(',').next())
                .is_some_and(|p| p.trim().eq_ignore_ascii_case("https"))
                || req
                    .headers()
                    .get("x-forwarded-ssl")
                    .and_then(|v| v.to_str().ok())
                    .is_some_and(|s| s.trim().eq_ignore_ascii_case("on"))));

    let is_search_api_v2 = {
        let p = req.uri().path();
        p == "/api/v2" || p.starts_with("/api/v2/")
    };

    let mut resp = next.run(req).await;
    let headers = resp.headers_mut();

    // Always force X-Content-Type-Options: nosniff
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );

    // Scope HTML-only headers away from `/api/v2/*` JSON responses.
    if !is_search_api_v2 {
        headers
            .entry(header::REFERRER_POLICY)
            .or_insert_with(|| HeaderValue::from_static("strict-origin-when-cross-origin"));
        headers
            .entry(header::X_FRAME_OPTIONS)
            .or_insert_with(|| HeaderValue::from_static("SAMEORIGIN"));
        headers
            .entry(HeaderName::from_static("content-security-policy-report-only"))
            .or_insert_with(|| HeaderValue::from_static(CSP_REPORT_ONLY));
        headers
            .entry(HeaderName::from_static("permissions-policy"))
            .or_insert_with(|| HeaderValue::from_static(PERMISSIONS_POLICY));
    }

    if is_https {
        headers
            .entry(header::STRICT_TRANSPORT_SECURITY)
            .or_insert_with(|| HeaderValue::from_static(HSTS_VALUE));
    }

    resp
}
