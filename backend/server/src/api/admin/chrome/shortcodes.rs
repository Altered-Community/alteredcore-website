use std::sync::OnceLock;

use axum::Json;
use axum::body::Bytes;
use axum::extract::Path;
use axum::http::StatusCode;
use content_html::{ShortcodeCatalog, ShortcodeDefinition, ShortcodeParam};
use regex::Regex;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::error::AppError;
use crate::state::HostState;

use super::super::{
    AdminPanel, AdminRead, AdminWrite, TINYMCE_SECTIONS, admin_error, admin_validation_error, cap,
    parse_admin_json, require_any_section_read, section, write_file_atomic,
};

// ---------------------------------------------------------------------------
// Shortcodes (`data/tinymce_shortcodes.json`)
// ---------------------------------------------------------------------------

fn load_shortcodes_catalog(state: &HostState) -> Vec<ShortcodeDefinition> {
    let path = state.config.shortcodes_json_path();
    let Ok(raw) = std::fs::read_to_string(&path) else {
        return Vec::new();
    };
    serde_json::from_str::<ShortcodeCatalog>(&raw)
        .map(|c| c.shortcodes)
        .unwrap_or_default()
}

fn save_shortcodes_catalog(
    state: &HostState,
    defs: &[ShortcodeDefinition],
) -> Result<(), String> {
    let catalog = ShortcodeCatalog {
        shortcodes: defs.to_vec(),
    };
    let encoded = serde_json::to_string_pretty(&catalog)
        .map_err(|_| "Failed to serialize shortcodes JSON.".to_string())?;
    write_file_atomic(&state.config.shortcodes_json_path(), encoded.as_bytes())
        .map_err(|_| "Could not write shortcode definitions file.".to_string())?;
    state.invalidate_shortcode_registry();
    Ok(())
}

fn shortcode_to_api_json(def: &ShortcodeDefinition) -> Value {
    json!({
        "tag": def.tag,
        "buttonId": def.button_id,
        "label": def.label,
        "description": def.description,
        "mceIcon": def.mce_icon,
        "params": def.params,
    })
}

pub(super) async fn list_shortcodes(admin: AdminPanel) -> Result<Json<Value>, AppError> {
    let mut allowed: Vec<&str> = TINYMCE_SECTIONS.to_vec();
    allowed.push("shortcodes");
    require_any_section_read(&admin.ctx, &allowed)?;
    let defs = load_shortcodes_catalog(&admin.state);
    let shortcodes: Vec<Value> = defs.iter().map(shortcode_to_api_json).collect();
    Ok(Json(json!({ "shortcodes": shortcodes })))
}

pub(super) async fn get_shortcode(
    admin: AdminRead<section::Shortcodes>,
    Path(tag): Path<String>,
) -> Result<Json<Value>, AppError> {
    let defs = load_shortcodes_catalog(&admin.state);
    match defs.iter().find(|d| d.tag == tag) {
        Some(def) => Ok(Json(json!({ "item": shortcode_to_api_json(def) }))),
        None => Err(admin_error(
            StatusCode::NOT_FOUND,
            "Shortcode not found.",
            "not_found",
        )),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ShortcodeWritePayload {
    #[serde(default)]
    tag: String,
    #[serde(default)]
    button_id: String,
    #[serde(default)]
    label: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    mce_icon: String,
    #[serde(default)]
    params: Vec<ShortcodeParam>,
}

async fn save_shortcode_impl(
    state: &HostState,
    existing_tag: Option<String>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    let payload: ShortcodeWritePayload = parse_admin_json(&body)?;

    let tag = match existing_tag.as_deref() {
        Some(t) => t.trim().to_string(),
        None => payload.tag.trim().to_string(),
    };
    let label = payload.label.trim().to_string();
    let button_id = {
        let b = payload.button_id.trim();
        if b.is_empty() {
            format!("altered_{tag}")
        } else {
            b.to_string()
        }
    };

    static TAG_RE: OnceLock<Regex> = OnceLock::new();
    let tag_re = TAG_RE.get_or_init(|| Regex::new(r"^[a-z][a-z0-9_-]{0,39}$").unwrap());

    let mut errors = Vec::new();
    if !tag_re.is_match(&tag) {
        errors.push(
            "Tag must start with a letter and contain only lowercase letters, digits, hyphens, underscores (max 40 chars)."
                .to_string(),
        );
    }
    if label.is_empty() {
        errors.push("Label is required.".to_string());
    }
    if !errors.is_empty() {
        return Err(admin_validation_error(errors));
    }

    let _shortcodes_guard = state.shortcodes_lock.lock().await;
    let mut defs = load_shortcodes_catalog(state);
    let existing_template = existing_tag
        .as_deref()
        .and_then(|orig| defs.iter().find(|d| d.tag == orig))
        .and_then(|d| d.template.clone());

    let new_def = ShortcodeDefinition {
        tag: tag.clone(),
        button_id,
        label,
        description: payload.description.trim().to_string(),
        mce_icon: payload.mce_icon.trim().to_string(),
        params: payload.params,
        template: existing_template,
    };

    if let Some(ref orig_tag) = existing_tag {
        let Some(pos) = defs.iter().position(|d| &d.tag == orig_tag) else {
            return Err(admin_error(
                StatusCode::NOT_FOUND,
                "Shortcode not found.",
                "not_found",
            ));
        };
        defs[pos] = new_def.clone();
    } else {
        if defs.iter().any(|d| d.tag == tag) {
            return Err(admin_error(
                StatusCode::CONFLICT,
                "A shortcode with this tag already exists.",
                "duplicate_tag",
            ));
        }
        defs.push(new_def.clone());
    }

    if let Err(msg) = save_shortcodes_catalog(state, &defs) {
        return Err(admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            &msg,
            "fs_error",
        ));
    }

    let status = if existing_tag.is_some() {
        StatusCode::OK
    } else {
        StatusCode::CREATED
    };
    Ok((status, Json(json!({ "item": shortcode_to_api_json(&new_def) }))))
}

pub(super) async fn create_shortcode(
    admin: AdminWrite<section::Shortcodes, cap::Create>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_shortcode_impl(&admin.state, None, body).await
}

pub(super) async fn update_shortcode(
    admin: AdminWrite<section::Shortcodes, cap::Edit>,
    Path(tag): Path<String>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_shortcode_impl(&admin.state, Some(tag), body).await
}

pub(super) async fn delete_shortcode(
    admin: AdminWrite<section::Shortcodes, cap::Delete>,
    Path(tag): Path<String>,
) -> Result<Json<Value>, AppError> {
    let _shortcodes_guard = admin.state.shortcodes_lock.lock().await;
    let mut defs = load_shortcodes_catalog(&admin.state);
    let before = defs.len();
    defs.retain(|d| d.tag != tag);
    if defs.len() == before {
        return Err(admin_error(
            StatusCode::NOT_FOUND,
            "Shortcode not found.",
            "not_found",
        ));
    }
    if let Err(msg) = save_shortcodes_catalog(&admin.state, &defs) {
        return Err(admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            &msg,
            "fs_error",
        ));
    }
    Ok(Json(json!({ "ok": true })))
}
