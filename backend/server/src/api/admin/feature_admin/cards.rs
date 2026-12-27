use std::path::PathBuf;
use std::sync::OnceLock;
use std::time::Duration;

use axum::Json;
use axum::body::Bytes;
use axum::extract::Query;
use axum::http::{StatusCode, header};
use chrono::Utc;
use regex::Regex;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::api::admin::{
    AdminRead, AdminWrite, admin_error, admin_validation_error, cap, parse_admin_json, section,
    write_file_atomic,
};
use crate::error::AppError;
use crate::state::HostState;

use super::{format_mtime, is_feature_active_now};

const CARDS_JSON_ALLOWLIST: &[&str] = &["altered.json", "keyword_codes.json"];
const CARDS_JSON_MAX_BYTES: usize = 2 * 1024 * 1024; // 2 MiB

// ---------------------------------------------------------------------------
// Cards JSON (`altered.json` / `keyword_codes.json`)
// ---------------------------------------------------------------------------

#[derive(Debug, Default, Deserialize)]
pub(super) struct CardsJsonQuery {
    file: Option<String>,
}

fn cards_data_path(state: &HostState, file: &str) -> Option<PathBuf> {
    if !CARDS_JSON_ALLOWLIST.contains(&file) {
        return None;
    }
    Some(
        state
            .config
            .site_root
            .join("features")
            .join("cards")
            .join("data")
            .join(file),
    )
}

pub(super) async fn get_cards_json(
    admin: AdminRead<section::AlteredJson>,
    Query(query): Query<CardsJsonQuery>,
) -> Result<Json<Value>, AppError> {
    let selected = query.file.as_deref().unwrap_or("altered.json").trim();
    let Some(path) = cards_data_path(&admin.state, selected) else {
        return Err(admin_validation_error(vec![
            "Unsupported file (allowed: altered.json, keyword_codes.json).".to_string(),
        ]));
    };

    let content = std::fs::read_to_string(&path).unwrap_or_else(|_| "{}".to_string());
    let (size_bytes, modified_at) = match std::fs::metadata(&path) {
        Ok(m) => (m.len(), format_mtime(&m)),
        Err(_) => (content.len() as u64, None),
    };
    let feature_active = is_feature_active_now(&admin.state, &admin.ctx, "cards").await;

    Ok(Json(json!({
        "availableFiles": CARDS_JSON_ALLOWLIST,
        "selectedFile": selected,
        "content": content,
        "sizeBytes": size_bytes,
        "modifiedAt": modified_at,
        "featureActive": feature_active,
    })))
}

#[derive(Debug, Deserialize)]
struct CardsJsonWritePayload {
    #[serde(default)]
    file: String,
    #[serde(default)]
    content: String,
}

pub(super) async fn save_cards_json(
    admin: AdminWrite<section::AlteredJson, cap::Edit>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    if body.len() > CARDS_JSON_MAX_BYTES + 4096 {
        return Err(admin_error(
            StatusCode::PAYLOAD_TOO_LARGE,
            "JSON payload exceeds 2 MiB limit.",
            "payload_too_large",
        ));
    }
    let payload: CardsJsonWritePayload = serde_json::from_slice(&body).map_err(|_| {
        admin_error(
            StatusCode::BAD_REQUEST,
            "Invalid JSON payload.",
            "invalid_json",
        )
    })?;

    let selected = payload.file.trim();
    let Some(path) = cards_data_path(&admin.state, selected) else {
        return Err(admin_validation_error(vec![
            "Unsupported file (allowed: altered.json, keyword_codes.json).".to_string(),
        ]));
    };
    if payload.content.len() > CARDS_JSON_MAX_BYTES {
        return Err(admin_error(
            StatusCode::PAYLOAD_TOO_LARGE,
            "JSON content exceeds 2 MiB limit.",
            "payload_too_large",
        ));
    }
    let parsed: Value = serde_json::from_str(&payload.content)
        .map_err(|err| admin_validation_error(vec![format!("Invalid JSON syntax: {err}")]))?;
    if !parsed.is_object() {
        return Err(admin_validation_error(vec![
            "Top-level JSON value must be an object.".to_string(),
        ]));
    }

    if let Err(err) = write_file_atomic(&path, payload.content.as_bytes()) {
        tracing::warn!(error = %err, file = selected, "write cards JSON failed");
        return Err(admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not write JSON file.",
            "fs_error",
        ));
    }

    let modified_at = std::fs::metadata(&path)
        .ok()
        .and_then(|m| format_mtime(&m))
        .unwrap_or_else(|| Utc::now().format("%Y-%m-%d %H:%M:%S").to_string());

    Ok(Json(json!({
        "file": selected,
        "sizeBytes": payload.content.len(),
        "modifiedAt": modified_at,
    })))
}

// ---------------------------------------------------------------------------
// Uniques Frontier Format
// ---------------------------------------------------------------------------

fn is_valid_uniques_format_id(id: &str) -> bool {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^[A-Za-z0-9_.-]{1,32}$").unwrap())
        .is_match(id)
}

async fn fetch_formats_manifest(state: &HostState) -> Option<Vec<Value>> {
    let url = state.config.services.formats_manifest_url.trim();
    if url.is_empty() {
        return None;
    }
    let resp = state
        .http
        .get(url)
        .header(header::ACCEPT, "application/json")
        .timeout(Duration::from_secs(5))
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let data: Value = resp.json().await.ok()?;
    let arr = data.as_array()?;
    let mut entries = Vec::new();
    for item in arr {
        let Some(obj) = item.as_object() else {
            continue;
        };
        let id = obj.get("id").and_then(Value::as_str).unwrap_or("");
        if !is_valid_uniques_format_id(id) {
            continue;
        }
        let name = obj
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or(id)
            .to_string();
        let version = obj.get("version").and_then(Value::as_i64);
        entries.push(json!({ "id": id, "name": name, "version": version }));
    }
    Some(entries)
}

pub(super) async fn get_uniques_format(
    admin: AdminRead<section::UniquesFormat>,
) -> Result<Json<Value>, AppError> {
    let settings = admin.state.settings.all().await;
    let resolved = admin
        .state
        .resolve_uniques_frontier_format(&settings)
        .await;
    let current = if let Some(id) = resolved {
        id
    } else {
        let raw = settings
            .get("uniques_frontier_format")
            .map(String::as_str)
            .unwrap_or("frontier");
        if is_valid_uniques_format_id(raw.trim()) {
            raw.trim().to_string()
        } else {
            "frontier".to_string()
        }
    };
    let card_api_drives = !admin.state.config.services.cardapi_url.trim().is_empty();
    let deck_api_configured = !admin.state.config.services.decks_api_url.trim().is_empty()
        && !admin
            .state
            .config
            .services
            .decks_api_maintenance_key
            .trim()
            .is_empty();
    let manifest_url = admin.state.config.services.public_formats_manifest_url();
    let manifest = fetch_formats_manifest(&admin.state).await;
    let in_manifest = manifest.as_ref().is_some_and(|list| {
        list.iter()
            .any(|e| e.get("id").and_then(Value::as_str) == Some(current.as_str()))
    });
    let feature_active = is_feature_active_now(&admin.state, &admin.ctx, "cards").await;

    Ok(Json(json!({
        "current": current,
        "isDefault": current == "frontier",
        "cardApiDrives": card_api_drives,
        "deckApiMaintenanceConfigured": deck_api_configured,
        "manifestUrl": manifest_url,
        "manifest": manifest,
        "inManifest": in_manifest,
        "featureActive": feature_active,
    })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UniquesFormatWritePayload {
    #[serde(default)]
    format_id: String,
}

pub(super) async fn save_uniques_format(
    admin: AdminWrite<section::UniquesFormat, cap::Edit>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    if !admin.state.config.services.cardapi_url.trim().is_empty() {
        return Err(admin_error(
            StatusCode::CONFLICT,
            "Frontier format is driven by CardApi when CARDAPI_URL is configured.",
            "cardapi_drives_frontier",
        ));
    }
    let payload: UniquesFormatWritePayload = parse_admin_json(&body)?;

    let format_id = payload.format_id.trim();
    if !is_valid_uniques_format_id(format_id) {
        return Err(admin_validation_error(vec![
            "Format ID must match ^[A-Za-z0-9_.-]{1,32}$.".to_string(),
        ]));
    }

    if let Err(err) = admin
        .state
        .settings
        .set("uniques_frontier_format", Some(format_id))
        .await
    {
        tracing::warn!(error = %err, "save uniques_frontier_format failed");
        return Err(admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not save Frontier format.",
            "save_failed",
        ));
    }

    // Optional relay to DeckApi maintenance endpoint
    let deck_base = admin
        .state
        .config
        .services
        .decks_api_url
        .trim()
        .trim_end_matches('/');
    let deck_key = admin.state.config.services.decks_api_maintenance_key.trim();
    let deck_api = if !deck_base.is_empty() && !deck_key.is_empty() {
        let url = format!("{deck_base}/api/admin/formats/season");
        match admin
            .state
            .http
            .post(&url)
            .header("X-Api-Key", deck_key)
            .header(header::ACCEPT, "application/json")
            .json(&json!({ "formatId": format_id }))
            .timeout(Duration::from_secs(20))
            .send()
            .await
        {
            Ok(resp) => {
                let ok = resp.status().is_success();
                let status = resp.status().as_u16();
                let data: Option<Value> = resp.json().await.ok();
                if ok {
                    let season = data
                        .as_ref()
                        .and_then(|v| v.get("season"))
                        .and_then(Value::as_str);
                    json!({ "ok": true, "season": season, "error": Value::Null })
                } else {
                    let err_msg = data
                        .as_ref()
                        .and_then(|v| v.get("error").or_else(|| v.get("detail")))
                        .and_then(Value::as_str)
                        .map(str::to_string)
                        .unwrap_or_else(|| format!("HTTP {status}"));
                    json!({ "ok": false, "season": Value::Null, "error": err_msg })
                }
            }
            Err(err) => {
                tracing::warn!(error = %err, "DeckApi Frontier season sync failed");
                json!({
                    "ok": false,
                    "season": Value::Null,
                    "error": "Unable to reach DeckApi.",
                })
            }
        }
    } else {
        Value::Null
    };

    Ok(Json(json!({ "formatId": format_id, "deckApi": deck_api })))
}
