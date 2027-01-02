mod policy;
mod upstream;

pub use policy::{
    ActorCapabilities, CardRefRouteRule, evaluate_actor_capabilities, format_capability_headers,
    match_cardapi_route, payload_requests_publish, payload_touches_public_flag,
};
pub use upstream::cr_error_response;

use std::collections::HashSet;
use std::sync::Arc;

use axum::extract::Multipart;
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use content_html::raw_url_encode;
use reqwest::multipart::{Form, Part};
use serde_json::{Map, Value, json};
use tracing::warn;

use crate::api::features::MultiQuery;
use crate::auth::extractors::SessionContext;
use crate::auth::keycloak::extract_csrf_from_body_or_header;
use crate::auth::session::unix_now;
use crate::state::HostState;

use policy::{
    HISTORY_READ_SECTIONS, can_edit_any_domain, evaluate_write_perm, is_frontier_activate_path,
    is_valid_change_id, is_valid_print_ref, is_valid_set_ref, is_valid_uniques_format_id,
    is_valid_uuid, write_denial, write_requires_publish,
};
use upstream::{
    build_cardapi_request, call_cardapi_json, cr_header_value, detect_image_magic_mime,
    is_png_bytes, multipart_error_response, normalize_source_art_mime,
    normalize_source_color_space, relay_cardapi_json, send_cardapi_multipart,
};

const MAX_WRITE_BODY_BYTES: usize = 1_048_576; // 1 MiB
const SOURCE_ART_MAX_BYTES: usize = 20_971_520; // 20 MiB
const UPLOAD_MAX_SIZE: usize = 5 * 1024 * 1024; // 5 MiB
const UPLOAD_MAX_SIZE_SVG: usize = 2 * 1024 * 1024; // 2 MiB
const MAX_UPLOAD_MULTIPART_FIELDS: usize = 32;
const MAX_UPLOAD_TOTAL_BYTES: usize = 25 * 1024 * 1024; // 25 MiB

const UPLOAD_IMAGE_FILE_KEYS: &[&str] = &[
    "sd_en", "sd_fr", "sd_es", "sd_de", "sd_it", "hd_en", "hd_fr", "hd_es", "hd_de", "hd_it",
    "asset", "hero", "source",
];

fn is_configured(state: &HostState) -> bool {
    !state.config.services.cardapi_url.trim().is_empty()
        && !state.config.services.cardapi_admin_key.trim().is_empty()
}

/// Fail-closed allowlist SVG validator delegating directly to `crate::api::admin::validate_svg_upload`
/// (exact port of PHP `validateSvgUpload()`, rejecting `<svg/onload=...>`, `<?xml-stylesheet?>`,
/// external `<use href>`, `@import`, entity-encoded `javascript:`, DTD/XXE, etc.).
pub fn validate_safe_svg(bytes: &[u8]) -> bool {
    crate::api::admin::validate_svg_upload(bytes)
}

// ─── Route Handlers ──────────────────────────────────────────────────────────

/// `GET/POST/PATCH/PUT/DELETE /api/card-referential/cardapi?path=/api/...`
pub async fn handle_cardapi(
    state: &Arc<HostState>,
    ctx: &SessionContext,
    method: &Method,
    headers: &HeaderMap,
    query: &MultiQuery,
    body: &[u8],
) -> Response {
    let path = query.scalar("path").unwrap_or("");
    let Some(rule) = match_cardapi_route(method, path) else {
        return cr_error_response(
            StatusCode::NOT_FOUND,
            "route_not_allowed",
            "Unsupported CardApi proxy path or method.",
        );
    };

    let has_sec = match rule.any_of_sections {
        Some(list) => list.iter().any(|s| ctx.admin.has_section(s)),
        None => ctx.admin.has_section(rule.section),
    };
    if !has_sec {
        return cr_error_response(
            StatusCode::FORBIDDEN,
            "forbidden",
            "You do not have access to this section.",
        );
    }

    let is_true_super = ctx.admin.is_super_admin && !ctx.admin.is_previewing;
    let mut reencoded_body: Option<String> = None;

    let extra_headers: Vec<(&'static str, String)> = if rule.write {
        if body.len() > MAX_WRITE_BODY_BYTES {
            return cr_error_response(
                StatusCode::PAYLOAD_TOO_LARGE,
                "payload_too_large",
                "Request body exceeds the 1 MiB limit.",
            );
        }
        let csrf = extract_csrf_from_body_or_header(headers, body);
        if !ctx.data.csrf_valid(csrf.as_deref()) {
            return cr_error_response(StatusCode::FORBIDDEN, "csrf", "Invalid CSRF token.");
        }
        if let Some(detail) = write_denial(&rule, &ctx.admin) {
            return cr_error_response(StatusCode::FORBIDDEN, "forbidden", detail);
        }
        if !body.is_empty() {
            let decoded: Value = match serde_json::from_slice::<Value>(body) {
                Ok(v) if v.is_object() || v.is_array() => v,
                _ => {
                    return cr_error_response(
                        StatusCode::BAD_REQUEST,
                        "invalid_json",
                        "Expected a valid JSON object or array body.",
                    );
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
                return cr_error_response(StatusCode::FORBIDDEN, "publish_forbidden", detail);
            }
            reencoded_body = serde_json::to_string(&decoded).ok();
        }
        let caps = evaluate_actor_capabilities(&ctx.admin);
        format_capability_headers(&caps, true)
    } else {
        let caps = evaluate_actor_capabilities(&ctx.admin);
        format_capability_headers(&caps, false)
    };

    if !is_configured(state) {
        return cr_error_response(
            StatusCode::SERVICE_UNAVAILABLE,
            "not_configured",
            "CardApi is not configured on this server.",
        );
    }

    let fwd_query: Vec<(String, String)> = query
        .raw_pairs
        .iter()
        .filter(|(k, _)| !matches!(k.as_str(), "_domain" | "_plugin" | "_endpoint" | "path"))
        .cloned()
        .collect();

    let res = call_cardapi_json(
        state,
        ctx,
        method.clone(),
        path,
        &fwd_query,
        reencoded_body.as_deref(),
        &extra_headers,
    )
    .await;

    // Immediately align `uniques_frontier_format` setting when activating a Frontier season!
    if is_frontier_activate_path(method, path)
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
        state.set_cached_frontier_format(pool);
    }

    relay_cardapi_json(res)
}

/// `GET /api/card-referential/context` — exact port of `features/card-referential/api/context.php`.
pub async fn handle_context(state: &Arc<HostState>, ctx: &SessionContext) -> Response {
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
        if matches!(key, "cards" | "catalog") {
            let can_delete = can_edit && ctx.admin.can_delete(slug);
            entry.insert("canDelete".to_string(), Value::Bool(can_delete));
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
    resp
}

/// `POST /api/card-referential/revert` — exact port of `features/card-referential/api/revert.php`.
pub async fn handle_revert(
    state: &Arc<HostState>,
    ctx: &SessionContext,
    headers: &HeaderMap,
    body: &[u8],
) -> Response {
    if !HISTORY_READ_SECTIONS.iter().any(|s| ctx.admin.has_section(s)) {
        return cr_error_response(
            StatusCode::FORBIDDEN,
            "forbidden",
            "History section access required.",
        );
    }
    if !can_edit_any_domain(&ctx.admin) {
        return cr_error_response(
            StatusCode::FORBIDDEN,
            "forbidden",
            "Edit permission required to revert changes.",
        );
    }
    let parsed: Value = match serde_json::from_slice::<Value>(body) {
        Ok(v) if v.is_object() => v,
        _ => {
            return cr_error_response(
                StatusCode::BAD_REQUEST,
                "invalid_json",
                "Expected a JSON body.",
            );
        }
    };
    let csrf = extract_csrf_from_body_or_header(headers, body);
    if !ctx.data.csrf_valid(csrf.as_deref()) {
        return cr_error_response(StatusCode::FORBIDDEN, "csrf", "Invalid CSRF token.");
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
                return cr_error_response(
                    StatusCode::BAD_REQUEST,
                    "invalid_mode",
                    "Expected expectedMode to be discard_draft or create_revert_draft.",
                );
            }
        }
        _ => {
            return cr_error_response(
                StatusCode::BAD_REQUEST,
                "invalid_mode",
                "Expected expectedMode to be a string or null.",
            );
        }
    };

    let reason = match parsed.get("reason") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) => {
            let t = s.trim();
            if t.is_empty() {
                None
            } else if t.chars().count() > 500 {
                return cr_error_response(
                    StatusCode::BAD_REQUEST,
                    "invalid_reason",
                    "Reason must not exceed 500 characters.",
                );
            } else {
                Some(t.to_string())
            }
        }
        _ => {
            return cr_error_response(
                StatusCode::BAD_REQUEST,
                "invalid_reason",
                "Expected reason to be a string or null.",
            );
        }
    };

    let target_path = if kind == "change" && is_valid_change_id(&id) {
        format!("/api/admin/history/changes/{id}/revert")
    } else if kind == "batch" && is_valid_uuid(&id) {
        format!("/api/admin/history/batches/{id}/revert")
    } else {
        return cr_error_response(
            StatusCode::BAD_REQUEST,
            "invalid_target",
            "Expected kind=change with positive numeric id or kind=batch with UUID id.",
        );
    };

    if !is_configured(state) {
        return cr_error_response(
            StatusCode::SERVICE_UNAVAILABLE,
            "not_configured",
            "CardApi is not configured on this server.",
        );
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
        ctx,
        Method::POST,
        &target_path,
        &[],
        Some(&payload),
        &cap_headers,
    )
    .await;
    relay_cardapi_json(res)
}

/// `GET /api/card-referential/source-art?reference=REF` — streaming up to 20 MiB + color space header.
pub async fn handle_source_art(
    state: &Arc<HostState>,
    ctx: &SessionContext,
    query: &MultiQuery,
) -> Response {
    if !ctx.admin.has_section("cardref-cards") && !ctx.admin.has_section("cardref-releases") {
        return cr_error_response(
            StatusCode::FORBIDDEN,
            "forbidden",
            "Card or Releases section access required.",
        );
    }
    if !is_configured(state) {
        return cr_error_response(
            StatusCode::SERVICE_UNAVAILABLE,
            "not_configured",
            "CardApi is not configured on this server.",
        );
    }

    let reference = query.scalar("reference").map(str::trim).unwrap_or("");
    if !is_valid_print_ref(reference) {
        return cr_error_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "invalid_reference",
            "Invalid print reference.",
        );
    }

    let base = state.config.services.cardapi_url.trim().trim_end_matches('/');
    let enc_ref = raw_url_encode(reference);
    let url = format!("{base}/api/admin/prints/{enc_ref}/source-art");
    let caps = evaluate_actor_capabilities(&ctx.admin);
    let cap_headers = format_capability_headers(&caps, false);

    let mut upstream = match build_cardapi_request(state, ctx, Method::GET, &url, &cap_headers)
        .send()
        .await
    {
        Ok(r) => r,
        Err(err) => {
            tracing::warn!(error = %err, reference, "CardApi source-art request failed");
            return cr_error_response(
                StatusCode::BAD_GATEWAY,
                "cardapi_unreachable",
                "Unable to reach CardApi",
            );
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
            return cr_error_response(
                StatusCode::BAD_GATEWAY,
                "upstream_too_large",
                "Upstream source-art response exceeded the maximum allowed size.",
            );
        }
        buf.extend_from_slice(&chunk);
    }

    if !(200..300).contains(&status) {
        let body_str = String::from_utf8_lossy(&buf).into_owned();
        return relay_cardapi_json(Ok((status, ct, body_str)));
    }

    let Some(safe_mime) = normalize_source_art_mime(&ct) else {
        return cr_error_response(
            StatusCode::BAD_GATEWAY,
            "invalid_upstream_media_type",
            "Upstream source-art returned an unsupported Content-Type.",
        );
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
    resp
}

/// `POST /api/card-referential/upload-images?reference=REF` — multipart PNG/JPEG/WebP proxy.
pub async fn handle_upload_images(
    state: &Arc<HostState>,
    ctx: &SessionContext,
    headers: &HeaderMap,
    query: &MultiQuery,
    mut multipart: Multipart,
) -> Response {
    // Verify CSRF header BEFORE permission details or consuming/buffering any multipart fields.
    let csrf_token = headers.get("x-csrf-token").and_then(|v| v.to_str().ok());
    if !ctx.data.csrf_valid(csrf_token) {
        return cr_error_response(StatusCode::FORBIDDEN, "csrf", "Invalid CSRF token.");
    }

    if !ctx.admin.has_section("cardref-cards") && !ctx.admin.has_section("cardref-releases") {
        return cr_error_response(
            StatusCode::FORBIDDEN,
            "forbidden",
            "Card or Releases section access required.",
        );
    }

    let is_true_super = ctx.admin.is_super_admin && !ctx.admin.is_previewing;
    let can_edit_cards = evaluate_write_perm(
        ctx.admin.effective_group.as_ref(),
        is_true_super,
        "cardref-cards",
        false,
    );
    let can_edit_releases = evaluate_write_perm(
        ctx.admin.effective_group.as_ref(),
        is_true_super,
        "cardref-releases",
        false,
    );
    if !can_edit_cards && !can_edit_releases {
        return cr_error_response(
            StatusCode::FORBIDDEN,
            "forbidden",
            "You do not have permission to edit cards or publish releases.",
        );
    }

    let mut reference = query
        .scalar("reference")
        .map(|s| s.trim().to_string())
        .unwrap_or_default();
    if !reference.is_empty() && !is_valid_print_ref(&reference) {
        return cr_error_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "invalid_reference",
            "Invalid print reference.",
        );
    }

    let mut art_config: Option<String> = None;
    let mut reason: Option<String> = None;
    let mut files: Vec<(String, String, &'static str, Vec<u8>)> = Vec::new();
    let mut seen_file_keys: HashSet<String> = HashSet::new();
    let mut field_count: usize = 0;
    let mut total_file_bytes: usize = 0;

    loop {
        let field = match multipart.next_field().await {
            Ok(Some(f)) => f,
            Ok(None) => break,
            Err(err) => return multipart_error_response(err),
        };
        field_count += 1;
        if field_count > MAX_UPLOAD_MULTIPART_FIELDS {
            return cr_error_response(
                StatusCode::UNPROCESSABLE_ENTITY,
                "too_many_fields",
                "Too many multipart fields in upload payload.",
            );
        }
        let Some(name) = field.name().map(str::to_string) else {
            continue;
        };
        if name == "reference" {
            let t = match field.text().await {
                Ok(t) => t,
                Err(err) => return multipart_error_response(err),
            };
            if reference.is_empty() {
                reference = t.trim().to_string();
            }
            continue;
        }
        if name == "artConfig" {
            let t = match field.text().await {
                Ok(t) => t,
                Err(err) => return multipart_error_response(err),
            };
            let tr = t.trim().to_string();
            if !tr.is_empty() {
                if !can_edit_cards {
                    return cr_error_response(
                        StatusCode::FORBIDDEN,
                        "forbidden",
                        "Updating artConfig requires cardref-cards edit permission.",
                    );
                }
                art_config = Some(tr);
            }
            continue;
        }
        if name == "reason" {
            let t = match field.text().await {
                Ok(t) => t,
                Err(err) => return multipart_error_response(err),
            };
            reason = Some(t);
            continue;
        }
        if !UPLOAD_IMAGE_FILE_KEYS.contains(&name.as_str()) {
            continue;
        }
        if !seen_file_keys.insert(name.clone()) {
            return cr_error_response(
                StatusCode::UNPROCESSABLE_ENTITY,
                "duplicate_slot",
                &format!("Duplicate image slot key: {name}."),
            );
        }
        if name == "source" && !can_edit_cards {
            return cr_error_response(
                StatusCode::FORBIDDEN,
                "forbidden",
                "Uploading raw source artwork requires cardref-cards edit permission.",
            );
        }
        let fname = field
            .file_name()
            .and_then(|f| std::path::Path::new(f).file_name())
            .and_then(|n| n.to_str())
            .unwrap_or("upload.bin")
            .to_string();
        let bytes = match field.bytes().await {
            Ok(b) => b,
            Err(err) => return multipart_error_response(err),
        };
        if bytes.is_empty() || bytes.len() > UPLOAD_MAX_SIZE {
            return cr_error_response(
                StatusCode::UNPROCESSABLE_ENTITY,
                "upload_error",
                &format!("Uploaded file for {name} must be non-empty and within 5 MiB."),
            );
        }
        total_file_bytes = total_file_bytes.saturating_add(bytes.len());
        if total_file_bytes > MAX_UPLOAD_TOTAL_BYTES {
            return cr_error_response(
                StatusCode::PAYLOAD_TOO_LARGE,
                "payload_too_large",
                "Upload payload exceeds maximum allowed size.",
            );
        }
        let Some(mime) = detect_image_magic_mime(&bytes) else {
            return cr_error_response(
                StatusCode::UNPROCESSABLE_ENTITY,
                "unsupported_media_type",
                &format!("Unsupported image format for {name}. Expected PNG, JPEG, or WebP."),
            );
        };
        files.push((name, fname, mime, bytes.to_vec()));
    }

    if !is_valid_print_ref(&reference) {
        return cr_error_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "invalid_reference",
            "Invalid print reference.",
        );
    }
    if files.is_empty() && art_config.is_none() {
        return cr_error_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "empty_upload",
            "No files or artConfig supplied.",
        );
    }
    if !is_configured(state) {
        return cr_error_response(
            StatusCode::SERVICE_UNAVAILABLE,
            "not_configured",
            "CardApi is not configured on this server.",
        );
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

    let enc_ref = raw_url_encode(&reference);
    let path = format!("/api/admin/prints/{enc_ref}/images");
    let caps = evaluate_actor_capabilities(&ctx.admin);
    let cap_headers = format_capability_headers(&caps, true);
    let res = send_cardapi_multipart(state, ctx, &path, form, &cap_headers).await;
    relay_cardapi_json(res)
}

/// `POST /api/card-referential/upload-logo?reference=SET` — multipart SVG/PNG set logo proxy.
pub async fn handle_upload_logo(
    state: &Arc<HostState>,
    ctx: &SessionContext,
    headers: &HeaderMap,
    query: &MultiQuery,
    mut multipart: Multipart,
) -> Response {
    // Verify CSRF header BEFORE permission details or consuming/buffering any multipart fields.
    let csrf_token = headers.get("x-csrf-token").and_then(|v| v.to_str().ok());
    if !ctx.data.csrf_valid(csrf_token) {
        return cr_error_response(StatusCode::FORBIDDEN, "csrf", "Invalid CSRF token.");
    }

    if !ctx.admin.has_section("cardref-catalog") {
        return cr_error_response(
            StatusCode::FORBIDDEN,
            "forbidden",
            "Catalog section access required.",
        );
    }
    let is_true_super = ctx.admin.is_super_admin && !ctx.admin.is_previewing;
    if !evaluate_write_perm(
        ctx.admin.effective_group.as_ref(),
        is_true_super,
        "cardref-catalog",
        false,
    ) {
        return cr_error_response(
            StatusCode::FORBIDDEN,
            "forbidden",
            "You do not have permission to edit catalog sets.",
        );
    }

    let mut reference = query
        .scalar("reference")
        .map(|s| s.trim().to_ascii_uppercase())
        .unwrap_or_default();
    if !reference.is_empty() && !is_valid_set_ref(&reference) {
        return cr_error_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "invalid_reference",
            "Invalid set reference.",
        );
    }
    let mut reason: Option<String> = None;
    let mut logo_file: Option<(String, Vec<u8>)> = None;
    let mut field_count: usize = 0;

    loop {
        let field = match multipart.next_field().await {
            Ok(Some(f)) => f,
            Ok(None) => break,
            Err(err) => return multipart_error_response(err),
        };
        field_count += 1;
        if field_count > MAX_UPLOAD_MULTIPART_FIELDS {
            return cr_error_response(
                StatusCode::UNPROCESSABLE_ENTITY,
                "too_many_fields",
                "Too many multipart fields in upload payload.",
            );
        }
        let Some(name) = field.name().map(str::to_string) else {
            continue;
        };
        if name == "reference" {
            let t = match field.text().await {
                Ok(t) => t,
                Err(err) => return multipart_error_response(err),
            };
            if reference.is_empty() {
                reference = t.trim().to_ascii_uppercase();
            }
            continue;
        }
        if name == "reason" {
            let t = match field.text().await {
                Ok(t) => t,
                Err(err) => return multipart_error_response(err),
            };
            let tr = t.trim().to_string();
            if !tr.is_empty() {
                reason = Some(tr);
            }
            continue;
        }
        if matches!(name.as_str(), "logo" | "file") {
            if logo_file.is_some() {
                return cr_error_response(
                    StatusCode::UNPROCESSABLE_ENTITY,
                    "duplicate_slot",
                    "Duplicate logo file field.",
                );
            }
            let fname = field
                .file_name()
                .and_then(|f| std::path::Path::new(f).file_name())
                .and_then(|n| n.to_str())
                .unwrap_or("logo.png")
                .to_string();
            let bytes = match field.bytes().await {
                Ok(b) => b,
                Err(err) => return multipart_error_response(err),
            };
            logo_file = Some((fname, bytes.to_vec()));
        }
    }

    if !is_valid_set_ref(&reference) {
        return cr_error_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "invalid_reference",
            "Invalid set reference.",
        );
    }
    let Some((fname, bytes)) = logo_file else {
        return cr_error_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "upload_error",
            "Logo file is required.",
        );
    };
    if bytes.is_empty() || bytes.len() > UPLOAD_MAX_SIZE {
        return cr_error_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "upload_error",
            "Logo file must be non-empty and under 5 MiB.",
        );
    }

    let is_png = is_png_bytes(&bytes);
    let ext_svg = fname.to_ascii_lowercase().ends_with(".svg");
    let looks_svg = !is_png
        && (ext_svg
            || std::str::from_utf8(&bytes)
                .is_ok_and(|t| t.to_ascii_lowercase().contains("<svg")));

    let send_mime = if looks_svg {
        if bytes.len() > UPLOAD_MAX_SIZE_SVG {
            return cr_error_response(
                StatusCode::UNPROCESSABLE_ENTITY,
                "svg_too_large",
                "SVG logo exceeds the maximum allowed size.",
            );
        }
        if !validate_safe_svg(&bytes) {
            return cr_error_response(
                StatusCode::UNPROCESSABLE_ENTITY,
                "unsafe_svg",
                "SVG contains disallowed elements or attributes.",
            );
        }
        "image/svg+xml"
    } else if is_png {
        "image/png"
    } else {
        return cr_error_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "unsupported_format",
            "Only SVG or PNG set logos are supported.",
        );
    };

    if !is_configured(state) {
        return cr_error_response(
            StatusCode::SERVICE_UNAVAILABLE,
            "not_configured",
            "CardApi is not configured on this server.",
        );
    }

    let Ok(part) = Part::bytes(bytes).file_name(fname).mime_str(send_mime) else {
        return cr_error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            "upload_error",
            "Failed to build multipart payload.",
        );
    };
    let mut form = Form::new().part("file", part);
    if let Some(r) = reason {
        form = form.text("reason", r);
    }

    let enc_ref = raw_url_encode(&reference);
    let path = format!("/api/admin/sets/{enc_ref}/logo");
    let caps = evaluate_actor_capabilities(&ctx.admin);
    let cap_headers = format_capability_headers(&caps, true);
    let res = send_cardapi_multipart(state, ctx, &path, form, &cap_headers).await;
    relay_cardapi_json(res)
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
        // Deleting a card or a catalog entry takes the delete right; lore and rulings only editing.
        for (path, needs_delete) in [
            ("/api/admin/prints/ALT_CORE_B_AX_01_C", true),
            ("/api/admin/families/302", true),
            ("/api/admin/sets/CORE", true),
            ("/api/admin/artists/2", true),
            ("/api/admin/organizations/EQUINOX", true),
            ("/api/admin/lore/01a2a358-958f-7839-8803-cd3a46096de3", false),
        ] {
            let rule = match_cardapi_route(&Method::DELETE, path).expect(path);
            assert!(rule.write);
            assert_eq!(rule.needs_delete, needs_delete, "{path}");
        }
        let admin = |can_edit, can_delete| {
            let group = crate::auth::rbac::UserGroup {
                can_access_admin: true,
                can_edit,
                can_delete,
                sections: vec!["cardref-cards".into(), "cardref-lore".into()],
                ..Default::default()
            };
            crate::auth::rbac::AdminAccess::resolve(false, Some(group), None)
        };
        let denied = |path, admin| {
            let rule = match_cardapi_route(&Method::DELETE, path).expect(path);
            write_denial(&rule, &admin).is_some()
        };
        let lore = "/api/admin/lore/01a2a358-958f-7839-8803-cd3a46096de3";
        assert!(!denied("/api/admin/families/302", admin(true, true)));
        assert!(denied("/api/admin/families/302", admin(true, false)));
        assert!(denied("/api/admin/families/302", admin(false, true)));
        assert!(denied("/api/admin/sets/CORE", admin(true, true)), "section not granted");
        assert!(!denied(lore, admin(true, false)));
        assert!(match_cardapi_route(&Method::DELETE, "/api/admin/effect-fragments/1").is_none());
        assert!(match_cardapi_route(&Method::DELETE, "/api/admin/families/302/variants/C").is_none());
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
