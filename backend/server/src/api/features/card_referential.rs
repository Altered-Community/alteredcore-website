use std::sync::{Arc, OnceLock};
use std::time::Duration;

use axum::extract::Multipart;
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use content_html::raw_url_encode;
use regex::Regex;
use reqwest::multipart::{Form, Part};
use serde_json::{Map, Value, json};
use tracing::warn;

use crate::api::features::MultiQuery;
use crate::auth::extractors::SessionContext;
use crate::auth::keycloak::extract_csrf_from_body_or_header;
use crate::auth::rbac::{AdminAccess, UserGroup};
use crate::auth::session::unix_now;
use crate::state::HostState;

const MAX_WRITE_BODY_BYTES: usize = 1_048_576; // 1 MiB
const SOURCE_ART_MAX_BYTES: usize = 20_971_520; // 20 MiB
const UPLOAD_MAX_SIZE: usize = 5 * 1024 * 1024; // 5 MiB
const UPLOAD_MAX_SIZE_SVG: usize = 2 * 1024 * 1024; // 2 MiB

const PNG_MAGIC: &[u8] = b"\x89PNG\r\n\x1a\n";
const JPEG_MAGIC: &[u8] = b"\xFF\xD8\xFF";

const HISTORY_READ_SECTIONS: &[&str] = &[
    "cardref-history",
    "cardref-cards",
    "cardref-effects",
    "cardref-catalog",
    "cardref-releases",
    "cardref-lore",
    "cardref-rulings",
    "cardref-formats",
    "cardref-banlists",
];

const DOMAIN_TO_SECTION: &[(&str, &str)] = &[
    ("cards", "cardref-cards"),
    ("effects", "cardref-effects"),
    ("catalog", "cardref-catalog"),
    ("lore", "cardref-lore"),
    ("rulings", "cardref-rulings"),
    ("banlists", "cardref-banlists"),
    ("formats", "cardref-formats"),
];

const UPLOAD_IMAGE_FILE_KEYS: &[&str] = &[
    "sd_en", "sd_fr", "sd_es", "sd_de", "sd_it", "hd_en", "hd_fr", "hd_es", "hd_de", "hd_it",
    "asset", "hero", "source",
];

#[derive(Debug, Clone)]
pub struct CardRefRouteRule {
    pub section: &'static str,
    pub any_of_sections: Option<&'static [&'static str]>,
    pub write: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ActorCapabilities {
    pub readable: Vec<&'static str>,
    pub editable: Vec<&'static str>,
    pub can_publish_cards: bool,
}

pub fn cr_error_response(status: StatusCode, code: &str, detail: &str) -> Response {
    let mut resp = (status, axum::Json(json!({ "error": code, "detail": detail }))).into_response();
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

fn multipart_error_response(err: axum::extract::multipart::MultipartError) -> Response {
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

fn is_configured(state: &HostState) -> bool {
    !state.config.services.cardapi_url.trim().is_empty()
        && !state.config.services.cardapi_admin_key.trim().is_empty()
}

fn cr_header_value(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            let code = c as u32;
            if code < 0x20 || code == 0x7f { ' ' } else { c }
        })
        .collect();
    cleaned.trim().chars().take(100).collect()
}

fn is_valid_print_ref(r: &str) -> bool {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^[A-Za-z0-9_-]{3,80}\z").unwrap())
        .is_match(r)
}

fn is_valid_set_ref(r: &str) -> bool {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^[A-Z][A-Z0-9]{1,23}\z").unwrap())
        .is_match(r)
}

fn is_valid_uniques_format_id(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 64
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// Evaluate the actor's readable & editable CardApi business domains plus `canPublishCards`
/// (`crProxyEvaluateActorCapabilities`).
pub fn evaluate_actor_capabilities(admin: &AdminAccess) -> ActorCapabilities {
    let all_domains: Vec<&'static str> = DOMAIN_TO_SECTION.iter().map(|(d, _)| *d).collect();
    if admin.is_super_admin && !admin.is_previewing {
        return ActorCapabilities {
            readable: all_domains.clone(),
            editable: all_domains,
            can_publish_cards: true,
        };
    }
    let Some(ref g) = admin.effective_group else {
        return ActorCapabilities {
            readable: Vec::new(),
            editable: Vec::new(),
            can_publish_cards: false,
        };
    };
    if !g.can_access_admin {
        return ActorCapabilities {
            readable: Vec::new(),
            editable: Vec::new(),
            can_publish_cards: false,
        };
    }
    let has_full_history = g
        .sections
        .iter()
        .any(|s| s == "cardref-history" || s == "cardref-releases");
    let mut readable = Vec::new();
    let mut editable = Vec::new();
    for &(domain, section) in DOMAIN_TO_SECTION {
        let has_sec = g.sections.iter().any(|s| s == section);
        if has_sec || has_full_history || g.can_readonly_all {
            readable.push(domain);
        }
        if g.can_edit && has_sec {
            editable.push(domain);
        }
    }
    let can_publish_cards =
        g.can_edit && g.can_publish && g.sections.iter().any(|s| s == "cardref-cards");
    ActorCapabilities {
        readable,
        editable,
        can_publish_cards,
    }
}

/// Format `X-Actor-*` capability headers — ALWAYS emits `'none'` sentinel when empty so
/// CardApi never treats a missing/empty header as unrestricted!
pub fn format_capability_headers(
    caps: &ActorCapabilities,
    include_editable: bool,
) -> Vec<(&'static str, String)> {
    let readable = if caps.readable.is_empty() {
        "none".to_string()
    } else {
        caps.readable.join(",")
    };
    let mut out = vec![("X-Actor-Readable-Domains", readable)];
    if include_editable {
        let editable = if caps.editable.is_empty() {
            "none".to_string()
        } else {
            caps.editable.join(",")
        };
        out.push(("X-Actor-Editable-Domains", editable));
        out.push((
            "X-Actor-Can-Publish-Cards",
            if caps.can_publish_cards { "true" } else { "false" }.to_string(),
        ));
    }
    out
}

fn evaluate_write_perm(group: Option<&UserGroup>, is_true_super: bool, section: &str, publish: bool) -> bool {
    if is_true_super {
        return true;
    }
    let Some(g) = group else {
        return false;
    };
    if !g.can_access_admin || !g.can_edit || section.is_empty() {
        return false;
    }
    if !g.sections.iter().any(|s| s == section) {
        return false;
    }
    if publish { g.can_publish } else { true }
}

fn can_edit_any_domain(admin: &AdminAccess) -> bool {
    if admin.is_super_admin && !admin.is_previewing {
        return true;
    }
    let Some(ref g) = admin.effective_group else {
        return false;
    };
    if !g.can_access_admin || !g.can_edit {
        return false;
    }
    g.sections
        .iter()
        .any(|sec| DOMAIN_TO_SECTION.iter().any(|(_, s)| *s == sec))
}

/// Exact port of `crProxyMatchRoute()` covering all 26 GET read routes and 26 write routes.
pub fn match_cardapi_route(method: &Method, path: &str) -> Option<CardRefRouteRule> {
    if path.is_empty() || !path.starts_with('/') || path.contains("..") || path.contains('\0') {
        return None;
    }

    if *method == Method::GET {
        struct ReadPattern {
            re: Regex,
            section: &'static str,
            any_of: Option<&'static [&'static str]>,
        }
        static READS: OnceLock<Vec<ReadPattern>> = OnceLock::new();
        let reads = READS.get_or_init(|| {
            const ALL_10: &[&str] = &[
                "cardref-cards", "cardref-effects", "cardref-catalog", "cardref-lore",
                "cardref-rulings", "cardref-history", "cardref-releases", "cardref-index",
                "cardref-formats", "cardref-banlists",
            ];
            const ARTISTS_SECS: &[&str] = &["cardref-cards", "cardref-effects", "cardref-catalog", "cardref-history"];
            const FAMILIES_SECS: &[&str] = &["cardref-cards", "cardref-lore", "cardref-rulings", "cardref-history"];
            const FAMILY_ID_SECS: &[&str] = &["cardref-cards", "cardref-lore", "cardref-rulings", "cardref-history", "cardref-releases"];
            const CARD_REF_SECS: &[&str] = &["cardref-cards", "cardref-history", "cardref-releases"];
            const STALE_SECS: &[&str] = &["cardref-cards", "cardref-releases"];
            const EFFECTS_SECS: &[&str] = &["cardref-cards", "cardref-effects"];
            const FORMATS_SECS: &[&str] = &["cardref-formats", "cardref-banlists"];
            const RELEASES_SECS: &[&str] = &["cardref-cards", "cardref-history", "cardref-releases", "cardref-index"];
            const INDEX_SECS: &[&str] = &["cardref-cards", "cardref-index", "cardref-releases"];
            const INDEX_ID_SECS: &[&str] = &["cardref-cards", "cardref-index"];

            let specs: &[(&str, &'static str, Option<&'static [&'static str]>)] = &[
                (r"^/api/referentials\z", "cardref-cards", Some(ALL_10)),
                (r"^/api/artists\z", "cardref-cards", Some(ARTISTS_SECS)),
                (r"^/api/families\z", "cardref-cards", Some(FAMILIES_SECS)),
                (r"^/api/families/\d+\z", "cardref-cards", Some(FAMILY_ID_SECS)),
                (r"^/api/cards/[A-Za-z0-9_-]{3,80}\z", "cardref-cards", Some(CARD_REF_SECS)),
                (r"^/api/admin/sets/[A-Z][A-Z0-9]{1,23}/next-number\z", "cardref-cards", None),
                (r"^/api/admin/prints/stale\z", "cardref-cards", Some(STALE_SECS)),
                (r"^/api/admin/effect-fragments\z", "cardref-effects", Some(EFFECTS_SECS)),
                (r"^/api/admin/effect-fragments/-?\d+/usage\z", "cardref-effects", Some(EFFECTS_SECS)),
                (r"^/api/admin/lore\z", "cardref-lore", None),
                (r"^/api/admin/lore/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\z", "cardref-lore", None),
                (r"^/api/admin/rulings\z", "cardref-rulings", None),
                (r"^/api/admin/rulings/scope-choices\z", "cardref-rulings", None),
                (r"^/api/admin/rulings/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\z", "cardref-rulings", None),
                (r"^/api/formats\z", "cardref-formats", Some(FORMATS_SECS)),
                (r"^/api/admin/allowlists\z", "cardref-formats", None),
                (r"^/api/admin/deckfmt/plan\z", "cardref-formats", None),
                (r"^/api/admin/formats/publication\z", "cardref-formats", Some(FORMATS_SECS)),
                (r"^/api/admin/deckfmt/publication\z", "cardref-formats", None),
                (r"^/api/admin/formats/banlist-entries\z", "cardref-banlists", None),
                (r"^/api/admin/history\z", "cardref-history", Some(HISTORY_READ_SECTIONS)),
                (r"^/api/admin/history/changes/[1-9]\d{0,18}\z", "cardref-history", Some(HISTORY_READ_SECTIONS)),
                (r"^/api/admin/history/batches/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\z", "cardref-history", Some(HISTORY_READ_SECTIONS)),
                (r"^/api/admin/releases\z", "cardref-cards", Some(RELEASES_SECS)),
                (r"^/api/admin/search-index\z", "cardref-cards", Some(INDEX_SECS)),
                (r"^/api/admin/search-index/\d+\z", "cardref-cards", Some(INDEX_ID_SECS)),
            ];
            specs
                .iter()
                .map(|&(pat, sec, any_of)| ReadPattern {
                    re: Regex::new(pat).expect("valid cardref read regex"),
                    section: sec,
                    any_of,
                })
                .collect()
        });

        for r in reads {
            if r.re.is_match(path) {
                return Some(CardRefRouteRule {
                    section: r.section,
                    any_of_sections: r.any_of,
                    write: false,
                });
            }
        }
        return None;
    }

    struct WritePattern {
        method: Method,
        re: Regex,
        section: &'static str,
    }
    static WRITES: OnceLock<Vec<WritePattern>> = OnceLock::new();
    let writes = WRITES.get_or_init(|| {
        let specs: &[(Method, &str, &'static str)] = &[
            (Method::POST, r"^/api/admin/families\z", "cardref-cards"),
            (Method::PATCH, r"^/api/admin/families/\d+\z", "cardref-cards"),
            (Method::POST, r"^/api/admin/families/\d+/variants\z", "cardref-cards"),
            (Method::PUT, r"^/api/admin/families/\d+/variants/[A-Za-z0-9]+\z", "cardref-cards"),
            (Method::POST, r"^/api/admin/prints\z", "cardref-cards"),
            (Method::PATCH, r"^/api/admin/prints/[A-Za-z0-9_-]{3,80}\z", "cardref-cards"),
            (Method::PATCH, r"^/api/admin/effect-fragments/-?\d+\z", "cardref-effects"),
            (Method::POST, r"^/api/admin/organizations\z", "cardref-catalog"),
            (Method::PATCH, r"^/api/admin/organizations/[A-Za-z0-9_]+\z", "cardref-catalog"),
            (Method::POST, r"^/api/admin/sets\z", "cardref-catalog"),
            (Method::PATCH, r"^/api/admin/sets/[A-Z][A-Z0-9]{1,23}\z", "cardref-catalog"),
            (Method::POST, r"^/api/admin/artists\z", "cardref-catalog"),
            (Method::PATCH, r"^/api/admin/artists/\d+\z", "cardref-catalog"),
            (Method::POST, r"^/api/admin/lore\z", "cardref-lore"),
            (Method::PUT, r"^/api/admin/lore/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\z", "cardref-lore"),
            (Method::DELETE, r"^/api/admin/lore/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\z", "cardref-lore"),
            (Method::POST, r"^/api/admin/rulings\z", "cardref-rulings"),
            (Method::PUT, r"^/api/admin/rulings/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\z", "cardref-rulings"),
            (Method::DELETE, r"^/api/admin/rulings/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\z", "cardref-rulings"),
            (Method::POST, r"^/api/admin/formats/publish\z", "cardref-formats"),
            (Method::POST, r"^/api/admin/deckfmt/publish\z", "cardref-formats"),
            (Method::POST, r"^/api/admin/formats/[A-Za-z0-9_-]{1,40}/seasons/[A-Za-z0-9_-]{1,40}/activate\z", "cardref-formats"),
            (Method::POST, r"^/api/admin/banlist-groups/[A-Za-z0-9_-]{1,40}/banlist\z", "cardref-banlists"),
            (Method::POST, r"^/api/admin/formats/[A-Za-z0-9_-]{1,40}/banlist\z", "cardref-banlists"),
            (Method::POST, r"^/api/admin/releases\z", "cardref-releases"),
            (Method::POST, r"^/api/admin/search-index\z", "cardref-index"),
        ];
        specs
            .iter()
            .map(|(m, pat, sec)| WritePattern {
                method: m.clone(),
                re: Regex::new(pat).expect("valid cardref write regex"),
                section: sec,
            })
            .collect()
    });

    for w in writes {
        if w.method == *method && w.re.is_match(path) {
            return Some(CardRefRouteRule {
                section: w.section,
                any_of_sections: None,
                write: true,
            });
        }
    }
    None
}

/// Recursively detect `isPublic = true` (case-insensitive key) at any nesting depth.
pub fn payload_requests_publish(val: &Value) -> bool {
    match val {
        Value::Object(map) => map.iter().any(|(k, v)| {
            (k.eq_ignore_ascii_case("ispublic") && v.as_bool() == Some(true))
                || payload_requests_publish(v)
        }),
        Value::Array(arr) => arr.iter().any(payload_requests_publish),
        _ => false,
    }
}

/// Recursively detect any non-null `isPublic` (true OR false, case-insensitive) at any nesting depth.
pub fn payload_touches_public_flag(val: &Value) -> bool {
    match val {
        Value::Object(map) => map.iter().any(|(k, v)| {
            (k.eq_ignore_ascii_case("ispublic") && !v.is_null())
                || payload_touches_public_flag(v)
        }),
        Value::Array(arr) => arr.iter().any(payload_touches_public_flag),
        _ => false,
    }
}

fn write_requires_publish(method: &Method, path: &str, req_pub: bool, touches_pub: bool) -> bool {
    if req_pub {
        return true;
    }
    if !touches_pub {
        return false;
    }
    static PATCH_PRINT_RE: OnceLock<Regex> = OnceLock::new();
    *method == Method::PATCH
        && PATCH_PRINT_RE
            .get_or_init(|| Regex::new(r"^/api/admin/prints/[A-Za-z0-9_-]{3,80}\z").unwrap())
            .is_match(path)
}

fn actor_headers(ctx: &SessionContext) -> Vec<(&'static str, String)> {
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

fn detect_image_magic_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(PNG_MAGIC) {
        Some("image/png")
    } else if bytes.starts_with(JPEG_MAGIC) {
        Some("image/jpeg")
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("image/webp")
    } else {
        None
    }
}

/// Fail-closed allowlist SVG validator delegating directly to `crate::api::admin::validate_svg_upload`
/// (exact port of PHP `validateSvgUpload()`, rejecting `<svg/onload=...>`, `<?xml-stylesheet?>`,
/// external `<use href>`, `@import`, entity-encoded `javascript:`, DTD/XXE, etc.).
pub fn validate_safe_svg(bytes: &[u8]) -> bool {
    crate::api::admin::validate_svg_upload(bytes)
}

fn is_json_content_type(ct: &str) -> bool {
    let mime = ct.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    mime == "application/json" || (mime.starts_with("application/") && mime.ends_with("+json"))
}

fn normalize_source_art_mime(ct: &str) -> Option<&'static str> {
    match ct.split(';').next().unwrap_or("").trim().to_ascii_lowercase().as_str() {
        "image/png" => Some("image/png"),
        "image/jpeg" => Some("image/jpeg"),
        "image/webp" => Some("image/webp"),
        _ => None,
    }
}

fn normalize_source_color_space(raw: &str) -> Option<&'static str> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "adobe-rgb" => Some("adobe-rgb"),
        "srgb" => Some("srgb"),
        _ => None,
    }
}

async fn call_cardapi_json(
    state: &HostState,
    ctx: &SessionContext,
    method: Method,
    path: &str,
    query_pairs: &[(String, String)],
    raw_json_body: Option<&str>,
    extra_headers: &[(&'static str, String)],
) -> Result<(u16, String, String), String> {
    let base = state.config.services.cardapi_url.trim().trim_end_matches('/');
    let mut url = format!("{base}{path}");
    if !query_pairs.is_empty() {
        let qs: Vec<String> = query_pairs
            .iter()
            .map(|(k, v)| {
                format!(
                    "{}={}",
                    raw_url_encode(k),
                    raw_url_encode(v)
                )
            })
            .collect();
        url.push('?');
        url.push_str(&qs.join("&"));
    }

    let mut req = state
        .http
        .request(method, &url)
        .timeout(Duration::from_secs(30))
        .header(header::ACCEPT, "application/json")
        .header("X-Api-Key", state.config.services.cardapi_admin_key.trim());
    for (k, v) in actor_headers(ctx) {
        req = req.header(k, v);
    }
    for (k, v) in extra_headers {
        req = req.header(*k, v.as_str());
    }
    if let Some(body) = raw_json_body
        && !body.is_empty()
    {
        req = req
            .header(header::CONTENT_TYPE, "application/json")
            .body(body.to_string());
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Unable to reach CardApi: {e}"))?;
    let status = resp.status().as_u16();
    let ct = resp
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let body = resp.text().await.unwrap_or_default();
    Ok((status, ct, body))
}

fn relay_cardapi_json(result: Result<(u16, String, String), String>) -> Response {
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
        (http_status, axum::Json(json!({ "error": format!("HTTP {status}") }))).into_response()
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

// ─── Route Handlers ──────────────────────────────────────────────────────────

/// `GET/POST/PATCH/PUT/DELETE /api/card-referential/cardapi?path=/api/...`
pub async fn handle_cardapi(
    state: &Arc<HostState>,
    ctx: SessionContext,
    method: &Method,
    headers: &HeaderMap,
    query: &MultiQuery,
    body: &[u8],
) -> Response {
    let path = query.scalar("path").unwrap_or("");
    let Some(rule) = match_cardapi_route(method, path) else {
        let mut resp = cr_error_response(
            StatusCode::NOT_FOUND,
            "route_not_allowed",
            "Unsupported CardApi proxy path or method.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };

    let has_sec = match rule.any_of_sections {
        Some(list) => list.iter().any(|s| ctx.admin.has_section(s)),
        None => ctx.admin.has_section(rule.section),
    };
    if !has_sec {
        let mut resp = cr_error_response(
            StatusCode::FORBIDDEN,
            "forbidden",
            "You do not have access to this section.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }

    let is_true_super = ctx.admin.is_super_admin && !ctx.admin.is_previewing;
    let mut reencoded_body: Option<String> = None;
    let mut extra_headers: Vec<(&'static str, String)> = Vec::new();

    if rule.write {
        if body.len() > MAX_WRITE_BODY_BYTES {
            let mut resp = cr_error_response(
                StatusCode::PAYLOAD_TOO_LARGE,
                "payload_too_large",
                "Request body exceeds the 1 MiB limit.",
            );
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        }
        let csrf = extract_csrf_from_body_or_header(headers, body);
        if !ctx.data.csrf_valid(csrf.as_deref()) {
            let mut resp =
                cr_error_response(StatusCode::FORBIDDEN, "csrf", "Invalid CSRF token.");
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        }
        if !evaluate_write_perm(ctx.admin.effective_group.as_ref(), is_true_super, rule.section, false) {
            let mut resp = cr_error_response(
                StatusCode::FORBIDDEN,
                "forbidden",
                "You do not have permission to edit this section.",
            );
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        }
        if !body.is_empty() {
            let decoded: Value = match serde_json::from_slice::<Value>(body) {
                Ok(v) if v.is_object() || v.is_array() => v,
                _ => {
                    let mut resp = cr_error_response(
                        StatusCode::BAD_REQUEST,
                        "invalid_json",
                        "Expected a valid JSON object or array body.",
                    );
                    ctx.commit(state, resp.headers_mut()).await;
                    return resp;
                }
            };
            let req_pub = payload_requests_publish(&decoded);
            let touches_pub = payload_touches_public_flag(&decoded);
            if write_requires_publish(method, path, req_pub, touches_pub)
                && !evaluate_write_perm(
                    ctx.admin.effective_group.as_ref(),
                    is_true_super,
                    rule.section,
                    true,
                )
            {
                let detail = if req_pub {
                    "Publishing (isPublic = true) requires publish permission."
                } else {
                    "Changing publication status (isPublic) requires publish permission."
                };
                let mut resp =
                    cr_error_response(StatusCode::FORBIDDEN, "publish_forbidden", detail);
                ctx.commit(state, resp.headers_mut()).await;
                return resp;
            }
            reencoded_body = serde_json::to_string(&decoded).ok();
        }
        let caps = evaluate_actor_capabilities(&ctx.admin);
        extra_headers = format_capability_headers(&caps, true);
    } else if *method == Method::GET && path.starts_with("/api/admin/history") {
        let caps = evaluate_actor_capabilities(&ctx.admin);
        extra_headers = format_capability_headers(&caps, false);
    }

    if !is_configured(state) {
        let mut resp = cr_error_response(
            StatusCode::SERVICE_UNAVAILABLE,
            "not_configured",
            "CardApi is not configured on this server.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }

    let fwd_query: Vec<(String, String)> = query
        .raw_pairs
        .iter()
        .filter(|(k, _)| !matches!(k.as_str(), "_domain" | "_plugin" | "_endpoint" | "path"))
        .cloned()
        .collect();

    let res = call_cardapi_json(
        state,
        &ctx,
        method.clone(),
        path,
        &fwd_query,
        reencoded_body.as_deref(),
        &extra_headers,
    )
    .await;

    // Immediately align `uniques_frontier_format` setting when activating a Frontier season!
    static ACTIVATE_FRONTIER_RE: OnceLock<Regex> = OnceLock::new();
    let is_frontier_activate = *method == Method::POST
        && ACTIVATE_FRONTIER_RE
            .get_or_init(|| {
                Regex::new(r"^/api/admin/formats/frontier/seasons/[A-Za-z0-9_-]{1,40}/activate\z")
                    .unwrap()
            })
            .is_match(path);
    if is_frontier_activate
        && let Ok((status, _, ref body_str)) = res
        && (200..300).contains(&status)
        && let Ok(val) = serde_json::from_str::<Value>(body_str)
        && let Some(pool) = val.get("allowlistId").and_then(Value::as_str)
        && is_valid_uniques_format_id(pool)
    {
        if let Err(err) = state
            .settings
            .set("uniques_frontier_format", Some(pool))
            .await
        {
            warn!(error = %err, "failed to sync uniques_frontier_format setting");
        }
        let now_str = unix_now().to_string();
        let _ = state
            .settings
            .set("uniques_frontier_format_synced_at", Some(&now_str))
            .await;
    }

    let mut resp = relay_cardapi_json(res);
    ctx.commit(state, resp.headers_mut()).await;
    resp
}

/// `GET /api/card-referential/context` — exact port of `features/card-referential/api/context.php`.
pub async fn handle_context(state: &Arc<HostState>, ctx: SessionContext) -> Response {
    let is_true_super = ctx.admin.is_super_admin && !ctx.admin.is_previewing;
    let actor_sub = ctx
        .data
        .kc_sub
        .as_deref()
        .map(cr_header_value)
        .unwrap_or_default();
    let actor_name = ctx
        .data
        .kc_username
        .as_deref()
        .filter(|s| !s.is_empty())
        .or_else(|| ctx.data.admin_username.as_deref().filter(|s| !s.is_empty()))
        .or_else(|| ctx.data.admin_logged_in.then_some("local-admin"))
        .unwrap_or("")
        .to_string();

    let mut sections = Map::new();
    for (key, slug) in [
        ("cards", "cardref-cards"),
        ("effects", "cardref-effects"),
        ("catalog", "cardref-catalog"),
        ("lore", "cardref-lore"),
        ("rulings", "cardref-rulings"),
        ("history", "cardref-history"),
        ("releases", "cardref-releases"),
        ("index", "cardref-index"),
        ("formats", "cardref-formats"),
        ("banlists", "cardref-banlists"),
    ] {
        let access = ctx.admin.has_section(slug);
        let can_edit = access
            && evaluate_write_perm(ctx.admin.effective_group.as_ref(), is_true_super, slug, false);
        let mut entry = Map::new();
        entry.insert("access".to_string(), Value::Bool(access));
        entry.insert("canEdit".to_string(), Value::Bool(can_edit));
        if key == "cards" {
            let can_publish = access
                && evaluate_write_perm(
                    ctx.admin.effective_group.as_ref(),
                    is_true_super,
                    slug,
                    true,
                );
            entry.insert("canPublish".to_string(), Value::Bool(can_publish));
        }
        sections.insert(key.to_string(), Value::Object(entry));
    }

    let cdn_url = state.config.services.public_cdn();
    let community_cdn_url = state.config.services.public_community_cdn();
    let repo_url = state
        .config
        .services
        .cardapi_cardsdata_repo_url
        .trim()
        .trim_end_matches('/');

    let mut resp = (
        StatusCode::OK,
        axum::Json(json!({
            "configured": is_configured(state),
            "lang": ctx.ui_lang(),
            "actor": actor_name,
            "actorId": actor_sub,
            "cdnUrl": cdn_url,
            "communityCdnUrl": community_cdn_url,
            "cardsDataRepoUrl": repo_url,
            "sections": Value::Object(sections),
        })),
    )
        .into_response();
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    ctx.commit(state, resp.headers_mut()).await;
    resp
}

/// `POST /api/card-referential/revert` — exact port of `features/card-referential/api/revert.php`.
pub async fn handle_revert(
    state: &Arc<HostState>,
    ctx: SessionContext,
    headers: &HeaderMap,
    body: &[u8],
) -> Response {
    if !HISTORY_READ_SECTIONS.iter().any(|s| ctx.admin.has_section(s)) {
        let mut resp = cr_error_response(
            StatusCode::FORBIDDEN,
            "forbidden",
            "History section access required.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    if !can_edit_any_domain(&ctx.admin) {
        let mut resp = cr_error_response(
            StatusCode::FORBIDDEN,
            "forbidden",
            "Edit permission required to revert changes.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    let parsed: Value = match serde_json::from_slice::<Value>(body) {
        Ok(v) if v.is_object() => v,
        _ => {
            let mut resp = cr_error_response(
                StatusCode::BAD_REQUEST,
                "invalid_json",
                "Expected a JSON body.",
            );
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        }
    };
    let csrf = extract_csrf_from_body_or_header(headers, body);
    if !ctx.data.csrf_valid(csrf.as_deref()) {
        let mut resp = cr_error_response(StatusCode::FORBIDDEN, "csrf", "Invalid CSRF token.");
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }

    let kind = parsed.get("kind").and_then(Value::as_str).unwrap_or("");
    let id = match parsed.get("id") {
        Some(Value::String(s)) => s.trim_matches([' ', '\t']).to_string(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    };
    let dry_run = parsed.get("dryRun").and_then(Value::as_bool) == Some(true);

    let expected_mode = match parsed.get("expectedMode") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) => {
            let t = s.trim();
            if t.is_empty() {
                None
            } else if t == "discard_draft" || t == "create_revert_draft" {
                Some(t.to_string())
            } else {
                let mut resp = cr_error_response(
                    StatusCode::BAD_REQUEST,
                    "invalid_mode",
                    "Expected expectedMode to be discard_draft or create_revert_draft.",
                );
                ctx.commit(state, resp.headers_mut()).await;
                return resp;
            }
        }
        _ => {
            let mut resp = cr_error_response(
                StatusCode::BAD_REQUEST,
                "invalid_mode",
                "Expected expectedMode to be a string or null.",
            );
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        }
    };

    let reason = match parsed.get("reason") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) => {
            let t = s.trim();
            if t.is_empty() {
                None
            } else if t.chars().count() > 500 {
                let mut resp = cr_error_response(
                    StatusCode::BAD_REQUEST,
                    "invalid_reason",
                    "Reason must not exceed 500 characters.",
                );
                ctx.commit(state, resp.headers_mut()).await;
                return resp;
            } else {
                Some(t.to_string())
            }
        }
        _ => {
            let mut resp = cr_error_response(
                StatusCode::BAD_REQUEST,
                "invalid_reason",
                "Expected reason to be a string or null.",
            );
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        }
    };

    static POS_ID_RE: OnceLock<Regex> = OnceLock::new();
    static UUID_RE: OnceLock<Regex> = OnceLock::new();
    let target_path = if kind == "change"
        && POS_ID_RE
            .get_or_init(|| Regex::new(r"^[1-9]\d{0,18}\z").unwrap())
            .is_match(&id)
    {
        format!("/api/admin/history/changes/{id}/revert")
    } else if kind == "batch"
        && UUID_RE
            .get_or_init(|| {
                Regex::new(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\z")
                    .unwrap()
            })
            .is_match(&id)
    {
        format!("/api/admin/history/batches/{id}/revert")
    } else {
        let mut resp = cr_error_response(
            StatusCode::BAD_REQUEST,
            "invalid_target",
            "Expected kind=change with positive numeric id or kind=batch with UUID id.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };

    if !is_configured(state) {
        let mut resp = cr_error_response(
            StatusCode::SERVICE_UNAVAILABLE,
            "not_configured",
            "CardApi is not configured on this server.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }

    let payload = json!({
        "dryRun": dry_run,
        "reason": reason,
        "expectedMode": expected_mode,
    })
    .to_string();
    let caps = evaluate_actor_capabilities(&ctx.admin);
    let cap_headers = format_capability_headers(&caps, true);

    let res = call_cardapi_json(
        state,
        &ctx,
        Method::POST,
        &target_path,
        &[],
        Some(&payload),
        &cap_headers,
    )
    .await;
    let mut resp = relay_cardapi_json(res);
    ctx.commit(state, resp.headers_mut()).await;
    resp
}

/// `GET /api/card-referential/source-art?reference=REF` — streaming up to 20 MiB + color space header.
pub async fn handle_source_art(
    state: &Arc<HostState>,
    ctx: SessionContext,
    query: &MultiQuery,
) -> Response {
    if !ctx.admin.has_section("cardref-cards") && !ctx.admin.has_section("cardref-releases") {
        let mut resp = cr_error_response(
            StatusCode::FORBIDDEN,
            "forbidden",
            "Card or Releases section access required.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    if !is_configured(state) {
        let mut resp = cr_error_response(
            StatusCode::SERVICE_UNAVAILABLE,
            "not_configured",
            "CardApi is not configured on this server.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }

    let reference = query.scalar("reference").map(str::trim).unwrap_or("");
    if !is_valid_print_ref(reference) {
        let mut resp = cr_error_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "invalid_reference",
            "Invalid print reference.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }

    let base = state.config.services.cardapi_url.trim().trim_end_matches('/');
    let enc_ref = raw_url_encode(reference);
    let url = format!("{base}/api/admin/prints/{enc_ref}/source-art");

    let mut req = state
        .http
        .get(&url)
        .timeout(Duration::from_secs(30))
        .header("X-Api-Key", state.config.services.cardapi_admin_key.trim());
    for (k, v) in actor_headers(&ctx) {
        req = req.header(k, v);
    }
    let caps = evaluate_actor_capabilities(&ctx.admin);
    for (k, v) in format_capability_headers(&caps, false) {
        req = req.header(k, v);
    }
    let mut upstream = match req.send().await {
        Ok(r) => r,
        Err(err) => {
            let mut resp = cr_error_response(
                StatusCode::BAD_GATEWAY,
                "cardapi_unreachable",
                &format!("Unable to reach CardApi: {err}"),
            );
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        }
    };

    let status = upstream.status().as_u16();
    let ct = upstream
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let color_space = upstream
        .headers()
        .get("x-source-color-space")
        .and_then(|v| v.to_str().ok())
        .and_then(normalize_source_color_space);

    let mut buf: Vec<u8> = Vec::new();
    while let Ok(Some(chunk)) = upstream.chunk().await {
        if buf.len() + chunk.len() > SOURCE_ART_MAX_BYTES {
            let mut resp = cr_error_response(
                StatusCode::BAD_GATEWAY,
                "upstream_too_large",
                "Upstream source-art response exceeded the maximum allowed size.",
            );
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        }
        buf.extend_from_slice(&chunk);
    }

    if !(200..300).contains(&status) {
        let body_str = String::from_utf8_lossy(&buf).into_owned();
        let mut resp = relay_cardapi_json(Ok((status, ct, body_str)));
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }

    let Some(safe_mime) = normalize_source_art_mime(&ct) else {
        let mut resp = cr_error_response(
            StatusCode::BAD_GATEWAY,
            "invalid_upstream_media_type",
            "Upstream source-art returned an unsupported Content-Type.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };

    let mut resp = (StatusCode::OK, buf).into_response();
    resp.headers_mut()
        .insert(header::CONTENT_TYPE, HeaderValue::from_static(safe_mime));
    if let Some(cs) = color_space {
        resp.headers_mut()
            .insert("x-source-color-space", HeaderValue::from_static(cs));
    }
    resp.headers_mut().insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-store"),
    );
    ctx.commit(state, resp.headers_mut()).await;
    resp
}

/// `POST /api/card-referential/upload-images?reference=REF` — multipart PNG/JPEG/WebP proxy.
pub async fn handle_upload_images(
    state: &Arc<HostState>,
    ctx: SessionContext,
    headers: &HeaderMap,
    query: &MultiQuery,
    mut multipart: Multipart,
) -> Response {
    if !ctx.admin.has_section("cardref-cards") && !ctx.admin.has_section("cardref-releases") {
        let mut resp = cr_error_response(
            StatusCode::FORBIDDEN,
            "forbidden",
            "Card or Releases section access required.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }

    let is_true_super = ctx.admin.is_super_admin && !ctx.admin.is_previewing;
    let can_edit_cards =
        evaluate_write_perm(ctx.admin.effective_group.as_ref(), is_true_super, "cardref-cards", false);
    let can_edit_releases = evaluate_write_perm(
        ctx.admin.effective_group.as_ref(),
        is_true_super,
        "cardref-releases",
        false,
    );
    if !can_edit_cards && !can_edit_releases {
        let mut resp = cr_error_response(
            StatusCode::FORBIDDEN,
            "forbidden",
            "You do not have permission to edit cards or publish releases.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }

    let mut csrf_token = headers
        .get("x-csrf-token")
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let mut reference = query
        .scalar("reference")
        .map(|s| s.trim().to_string())
        .unwrap_or_default();
    let mut art_config: Option<String> = None;
    let mut reason: Option<String> = None;
    let mut files: Vec<(String, String, &'static str, Vec<u8>)> = Vec::new();

    loop {
        let field = match multipart.next_field().await {
            Ok(Some(f)) => f,
            Ok(None) => break,
            Err(err) => {
                let mut resp = multipart_error_response(err);
                ctx.commit(state, resp.headers_mut()).await;
                return resp;
            }
        };
        let Some(name) = field.name().map(str::to_string) else {
            continue;
        };
        if name == "csrf_token" {
            let t = match field.text().await {
                Ok(t) => t,
                Err(err) => {
                    let mut resp = multipart_error_response(err);
                    ctx.commit(state, resp.headers_mut()).await;
                    return resp;
                }
            };
            if csrf_token.is_none() {
                csrf_token = Some(t);
            }
            continue;
        }
        if name == "reference" {
            let t = match field.text().await {
                Ok(t) => t,
                Err(err) => {
                    let mut resp = multipart_error_response(err);
                    ctx.commit(state, resp.headers_mut()).await;
                    return resp;
                }
            };
            if reference.is_empty() {
                reference = t.trim().to_string();
            }
            continue;
        }
        if name == "artConfig" {
            let t = match field.text().await {
                Ok(t) => t,
                Err(err) => {
                    let mut resp = multipart_error_response(err);
                    ctx.commit(state, resp.headers_mut()).await;
                    return resp;
                }
            };
            let tr = t.trim().to_string();
            if !tr.is_empty() {
                if !can_edit_cards {
                    let mut resp = cr_error_response(
                        StatusCode::FORBIDDEN,
                        "forbidden",
                        "Updating artConfig requires cardref-cards edit permission.",
                    );
                    ctx.commit(state, resp.headers_mut()).await;
                    return resp;
                }
                art_config = Some(tr);
            }
            continue;
        }
        if name == "reason" {
            let t = match field.text().await {
                Ok(t) => t,
                Err(err) => {
                    let mut resp = multipart_error_response(err);
                    ctx.commit(state, resp.headers_mut()).await;
                    return resp;
                }
            };
            reason = Some(t);
            continue;
        }
        if !UPLOAD_IMAGE_FILE_KEYS.contains(&name.as_str()) {
            continue;
        }
        if name == "source" && !can_edit_cards {
            let mut resp = cr_error_response(
                StatusCode::FORBIDDEN,
                "forbidden",
                "Uploading raw source artwork requires cardref-cards edit permission.",
            );
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        }
        let fname = field
            .file_name()
            .and_then(|f| std::path::Path::new(f).file_name())
            .and_then(|n| n.to_str())
            .unwrap_or("upload.bin")
            .to_string();
        let bytes = match field.bytes().await {
            Ok(b) => b,
            Err(err) => {
                let mut resp = multipart_error_response(err);
                ctx.commit(state, resp.headers_mut()).await;
                return resp;
            }
        };
        if bytes.is_empty() || bytes.len() > UPLOAD_MAX_SIZE {
            let mut resp = cr_error_response(
                StatusCode::UNPROCESSABLE_ENTITY,
                "upload_error",
                &format!("Uploaded file for {name} must be non-empty and within 5 MiB."),
            );
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        }
        let Some(mime) = detect_image_magic_mime(&bytes) else {
            let mut resp = cr_error_response(
                StatusCode::UNPROCESSABLE_ENTITY,
                "unsupported_media_type",
                &format!("Unsupported image format for {name}. Expected PNG, JPEG, or WebP."),
            );
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        };
        files.push((name, fname, mime, bytes.to_vec()));
    }

    if !ctx.data.csrf_valid(csrf_token.as_deref()) {
        let mut resp = cr_error_response(StatusCode::FORBIDDEN, "csrf", "Invalid CSRF token.");
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    if !is_valid_print_ref(&reference) {
        let mut resp = cr_error_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "invalid_reference",
            "Invalid print reference.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    if files.is_empty() && art_config.is_none() {
        let mut resp = cr_error_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "empty_upload",
            "No files or artConfig supplied.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    if !is_configured(state) {
        let mut resp = cr_error_response(
            StatusCode::SERVICE_UNAVAILABLE,
            "not_configured",
            "CardApi is not configured on this server.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }

    let mut form = Form::new();
    if let Some(ac) = art_config {
        form = form.text("artConfig", ac);
    }
    if let Some(r) = reason {
        form = form.text("reason", r);
    }
    for (field_name, file_name, mime, bytes) in files {
        let Ok(part) = Part::bytes(bytes).file_name(file_name).mime_str(mime) else {
            continue;
        };
        form = form.part(field_name, part);
    }

    let base = state.config.services.cardapi_url.trim().trim_end_matches('/');
    let enc_ref = raw_url_encode(&reference);
    let url = format!("{base}/api/admin/prints/{enc_ref}/images");
    let mut req = state
        .http
        .post(&url)
        .timeout(Duration::from_secs(30))
        .header(header::ACCEPT, "application/json")
        .header("X-Api-Key", state.config.services.cardapi_admin_key.trim())
        .multipart(form);
    for (k, v) in actor_headers(&ctx) {
        req = req.header(k, v);
    }
    let caps = evaluate_actor_capabilities(&ctx.admin);
    for (k, v) in format_capability_headers(&caps, true) {
        req = req.header(k, v);
    }

    let res = match req.send().await {
        Ok(r) => {
            let st = r.status().as_u16();
            let ct = r
                .headers()
                .get(header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .unwrap_or("")
                .to_string();
            let b = r.text().await.unwrap_or_default();
            Ok((st, ct, b))
        }
        Err(e) => Err(format!("Unable to reach CardApi: {e}")),
    };
    let mut resp = relay_cardapi_json(res);
    ctx.commit(state, resp.headers_mut()).await;
    resp
}

/// `POST /api/card-referential/upload-logo?reference=SET` — multipart SVG/PNG set logo proxy.
pub async fn handle_upload_logo(
    state: &Arc<HostState>,
    ctx: SessionContext,
    headers: &HeaderMap,
    query: &MultiQuery,
    mut multipart: Multipart,
) -> Response {
    if !ctx.admin.has_section("cardref-catalog") {
        let mut resp = cr_error_response(
            StatusCode::FORBIDDEN,
            "forbidden",
            "Catalog section access required.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    let is_true_super = ctx.admin.is_super_admin && !ctx.admin.is_previewing;
    if !evaluate_write_perm(
        ctx.admin.effective_group.as_ref(),
        is_true_super,
        "cardref-catalog",
        false,
    ) {
        let mut resp = cr_error_response(
            StatusCode::FORBIDDEN,
            "forbidden",
            "You do not have permission to edit catalog sets.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }

    let mut csrf_token = headers
        .get("x-csrf-token")
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let mut reference = query
        .scalar("reference")
        .map(|s| s.trim().to_ascii_uppercase())
        .unwrap_or_default();
    let mut reason: Option<String> = None;
    let mut logo_file: Option<(String, Vec<u8>)> = None;

    loop {
        let field = match multipart.next_field().await {
            Ok(Some(f)) => f,
            Ok(None) => break,
            Err(err) => {
                let mut resp = multipart_error_response(err);
                ctx.commit(state, resp.headers_mut()).await;
                return resp;
            }
        };
        let Some(name) = field.name().map(str::to_string) else {
            continue;
        };
        if name == "csrf_token" {
            let t = match field.text().await {
                Ok(t) => t,
                Err(err) => {
                    let mut resp = multipart_error_response(err);
                    ctx.commit(state, resp.headers_mut()).await;
                    return resp;
                }
            };
            if csrf_token.is_none() {
                csrf_token = Some(t);
            }
            continue;
        }
        if name == "reference" {
            let t = match field.text().await {
                Ok(t) => t,
                Err(err) => {
                    let mut resp = multipart_error_response(err);
                    ctx.commit(state, resp.headers_mut()).await;
                    return resp;
                }
            };
            if reference.is_empty() {
                reference = t.trim().to_ascii_uppercase();
            }
            continue;
        }
        if name == "reason" {
            let t = match field.text().await {
                Ok(t) => t,
                Err(err) => {
                    let mut resp = multipart_error_response(err);
                    ctx.commit(state, resp.headers_mut()).await;
                    return resp;
                }
            };
            let tr = t.trim().to_string();
            if !tr.is_empty() {
                reason = Some(tr);
            }
            continue;
        }
        if matches!(name.as_str(), "logo" | "file") && logo_file.is_none() {
            let fname = field
                .file_name()
                .and_then(|f| std::path::Path::new(f).file_name())
                .and_then(|n| n.to_str())
                .unwrap_or("logo.png")
                .to_string();
            let bytes = match field.bytes().await {
                Ok(b) => b,
                Err(err) => {
                    let mut resp = multipart_error_response(err);
                    ctx.commit(state, resp.headers_mut()).await;
                    return resp;
                }
            };
            logo_file = Some((fname, bytes.to_vec()));
        }
    }

    if !ctx.data.csrf_valid(csrf_token.as_deref()) {
        let mut resp = cr_error_response(StatusCode::FORBIDDEN, "csrf", "Invalid CSRF token.");
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    if !is_valid_set_ref(&reference) {
        let mut resp = cr_error_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "invalid_reference",
            "Invalid set reference.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    let Some((fname, bytes)) = logo_file else {
        let mut resp = cr_error_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "upload_error",
            "Logo file is required.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };
    if bytes.is_empty() || bytes.len() > UPLOAD_MAX_SIZE {
        let mut resp = cr_error_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "upload_error",
            "Logo file must be non-empty and under 5 MiB.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }

    let is_png = bytes.starts_with(PNG_MAGIC);
    let ext_svg = fname.to_ascii_lowercase().ends_with(".svg");
    let looks_svg = !is_png
        && (ext_svg
            || std::str::from_utf8(&bytes)
                .is_ok_and(|t| t.to_ascii_lowercase().contains("<svg")));

    let send_mime = if looks_svg {
        if bytes.len() > UPLOAD_MAX_SIZE_SVG {
            let mut resp = cr_error_response(
                StatusCode::UNPROCESSABLE_ENTITY,
                "svg_too_large",
                "SVG logo exceeds the maximum allowed size.",
            );
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        }
        if !validate_safe_svg(&bytes) {
            let mut resp = cr_error_response(
                StatusCode::UNPROCESSABLE_ENTITY,
                "unsafe_svg",
                "SVG contains disallowed elements or attributes.",
            );
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        }
        "image/svg+xml"
    } else if is_png {
        "image/png"
    } else {
        let mut resp = cr_error_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "unsupported_format",
            "Only SVG or PNG set logos are supported.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };

    if !is_configured(state) {
        let mut resp = cr_error_response(
            StatusCode::SERVICE_UNAVAILABLE,
            "not_configured",
            "CardApi is not configured on this server.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }

    let Ok(part) = Part::bytes(bytes).file_name(fname).mime_str(send_mime) else {
        let mut resp = cr_error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            "upload_error",
            "Failed to build multipart payload.",
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };
    let mut form = Form::new().part("file", part);
    if let Some(r) = reason {
        form = form.text("reason", r);
    }

    let base = state.config.services.cardapi_url.trim().trim_end_matches('/');
    let enc_ref = raw_url_encode(&reference);
    let url = format!("{base}/api/admin/sets/{enc_ref}/logo");
    let mut req = state
        .http
        .post(&url)
        .timeout(Duration::from_secs(30))
        .header(header::ACCEPT, "application/json")
        .header("X-Api-Key", state.config.services.cardapi_admin_key.trim())
        .multipart(form);
    for (k, v) in actor_headers(&ctx) {
        req = req.header(k, v);
    }
    let caps = evaluate_actor_capabilities(&ctx.admin);
    for (k, v) in format_capability_headers(&caps, true) {
        req = req.header(k, v);
    }

    let res = match req.send().await {
        Ok(r) => {
            let st = r.status().as_u16();
            let ct = r
                .headers()
                .get(header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .unwrap_or("")
                .to_string();
            let b = r.text().await.unwrap_or_default();
            Ok((st, ct, b))
        }
        Err(e) => Err(format!("Unable to reach CardApi: {e}")),
    };
    let mut resp = relay_cardapi_json(res);
    ctx.commit(state, resp.headers_mut()).await;
    resp
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn publish_guard_detects_nested_case_insensitive_is_public() {
        assert!(payload_requests_publish(&json!({ "isPublic": true })));
        assert!(payload_touches_public_flag(&json!({ "isPublic": true })));
        assert!(!payload_requests_publish(&json!({ "ISPUBLIC": false })));
        assert!(payload_touches_public_flag(&json!({ "ISPUBLIC": false })));
        assert!(payload_touches_public_flag(&json!({
            "items": [{ "nested": { "ispublic": false } }]
        })));
        assert!(!payload_touches_public_flag(&json!({
            "name": "test",
            "public": true
        })));
        assert!(write_requires_publish(
            &Method::PATCH,
            "/api/admin/prints/ALT_CORE_B_AX_01_C",
            false,
            true
        ));
    }

    #[test]
    fn cardapi_route_allowlist_and_svg_sanitizer_work() {
        assert!(match_cardapi_route(&Method::GET, "/api/cards/ALT_CORE_B_AX_01_C").is_some());
        assert!(
            match_cardapi_route(&Method::PATCH, "/api/admin/prints/ALT_CORE_B_AX_01_C").is_some()
        );
        assert!(
            match_cardapi_route(&Method::DELETE, "/api/admin/prints/ALT_CORE_B_AX_01_C").is_none()
        );
        assert!(match_cardapi_route(&Method::GET, "/api/admin/secret").is_none());

        // Capability header formatter must emit 'none' sentinel when empty (never omit/empty string).
        let empty_caps = ActorCapabilities {
            readable: Vec::new(),
            editable: Vec::new(),
            can_publish_cards: false,
        };
        let hdrs = format_capability_headers(&empty_caps, true);
        assert!(hdrs.contains(&("X-Actor-Readable-Domains", "none".to_string())));
        assert!(hdrs.contains(&("X-Actor-Editable-Domains", "none".to_string())));
        assert!(hdrs.contains(&("X-Actor-Can-Publish-Cards", "false".to_string())));

        let clean_svg = b"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 10 10\"><circle cx=\"5\" cy=\"5\" r=\"4\"/></svg>";
        assert!(validate_safe_svg(clean_svg));

        let xss_svg = b"<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>";
        assert!(!validate_safe_svg(xss_svg));

        let event_svg = b"<svg xmlns=\"http://www.w3.org/2000/svg\" onload=\"alert(1)\"></svg>";
        assert!(!validate_safe_svg(event_svg));

        let slash_bypass = b"<svg/onload=alert(1)>";
        assert!(!validate_safe_svg(slash_bypass));

        let xml_pi = b"<?xml-stylesheet type=\"text/xsl\" href=\"https://evil.example/x.xsl\"?><svg xmlns=\"http://www.w3.org/2000/svg\"/>";
        assert!(!validate_safe_svg(xml_pi));

        let external_use = b"<svg xmlns=\"http://www.w3.org/2000/svg\"><use href=\"https://evil.example/a.svg#x\"/></svg>";
        assert!(!validate_safe_svg(external_use));
    }
}
