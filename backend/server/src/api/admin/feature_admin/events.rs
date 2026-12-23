use std::path::PathBuf;
use std::time::UNIX_EPOCH;

use axum::Json;
use axum::body::{Body, Bytes};
use axum::extract::{Multipart, Path};
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::Response;
use chrono::Utc;
use events_sync::{
    BGA_ADMIN_PACE_OPTIONS, BGA_UPLOAD_MAX_BYTES, BgaAdminAddInput, BrandSource, EventBrand,
    EventBrandInput, FrontierSeasonInput, add_bga_tournament_from_admin,
    bga_tournaments_download_json, collect_bga_admin_deck_format_options,
    collect_bga_admin_tournament_format_options, delete_event_brand, delete_frontier_season,
    load_bga_json_raw, load_bga_tournaments_from_path, load_event_brands_json,
    load_frontier_seasons_json, save_bga_tournaments_json_file, serialize_event_brands_json,
    serialize_frontier_seasons_json, upsert_event_brand, upsert_frontier_season,
};
use rand::RngCore;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::api::admin::{
    AdminRead, AdminWrite, UPLOAD_MAX_SIZE, admin_error, admin_validation_error, cap,
    multipart_error_to_admin, parse_admin_json, section, validate_raster_image,
};
use crate::api::features::events::{
    EVENTS_BRANDS_REL_DIR, FRONTIER_LOGO_LEGACY_SETTING_KEY, FRONTIER_LOGO_SETTING_KEY,
    resolve_events_logo_url, resolve_frontier_logo_setting,
};
use crate::auth::session::unix_now;
use crate::error::AppError;
use crate::state::HostState;

use super::{format_mtime, is_feature_active_now};

// ---------------------------------------------------------------------------
// Events Admin (ATT API Key, BGA JSON, Frontier Seasons, Logos & Brands)
// ---------------------------------------------------------------------------

fn events_brands_dir(state: &HostState) -> PathBuf {
    let rel = EVENTS_BRANDS_REL_DIR
        .strip_prefix("uploads/")
        .unwrap_or(EVENTS_BRANDS_REL_DIR);
    state.config.uploads_dir.join(rel)
}

fn events_logo_url(state: &HostState, filename: &str) -> String {
    let trimmed = filename.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        return trimmed.to_string();
    }
    let base_name = std::path::Path::new(trimmed)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    if base_name.is_empty() {
        return String::new();
    }
    let abs = events_brands_dir(state).join(base_name);
    if !abs.is_file() {
        return String::new();
    }
    let v = std::fs::metadata(&abs)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or_else(|| unix_now().max(0) as u64);
    let url = resolve_events_logo_url(&state.config.base_url, base_name);
    if url.is_empty() {
        String::new()
    } else {
        format!("{url}?v={v}")
    }
}

fn delete_events_logo_file(state: &HostState, filename: &str) {
    let base_name = std::path::Path::new(filename)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    if base_name.is_empty() || !base_name.contains('.') {
        return;
    }
    let abs = events_brands_dir(state).join(base_name);
    if abs.is_file() {
        let _ = std::fs::remove_file(&abs);
    }
}

fn store_events_logo(state: &HostState, bytes: &[u8], prefix: &str) -> Result<String, String> {
    let (_img, _fmt, ext) = validate_raster_image(bytes)?;
    let dir = events_brands_dir(state);
    std::fs::create_dir_all(&dir)
        .map_err(|_| "Could not create brands upload directory.".to_string())?;
    let safe_prefix: String = prefix
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect();
    let safe_prefix = if safe_prefix.is_empty() {
        "logo".to_string()
    } else {
        safe_prefix
    };
    let mut rnd = [0u8; 3];
    rand::thread_rng().fill_bytes(&mut rnd);
    let filename = format!("{safe_prefix}_{}.{ext}", hex::encode(rnd));
    std::fs::write(dir.join(&filename), bytes)
        .map_err(|_| "Could not save uploaded logo.".to_string())?;
    Ok(filename)
}

fn brand_to_api_json(state: &HostState, b: &EventBrand) -> Value {
    json!({
        "id": b.id,
        "name": b.name,
        "matchName": b.match_name,
        "matchSeries": b.match_series,
        "source": match b.source {
            BrandSource::All => "all",
            BrandSource::Bga => "bga",
            BrandSource::Physical => "physical",
        },
        "showEveryWeekday": b.show_every_weekday,
        "logoUrl": events_logo_url(state, &b.logo_file),
    })
}

pub(super) async fn get_events_settings(
    admin: AdminRead<section::EventsSettings>,
) -> Result<Json<Value>, AppError> {
    let settings = admin.state.settings.all().await;
    let feature_active = is_feature_active_now(&admin.state, &admin.ctx, "events").await;
    let db_key = settings
        .get("re_api_key")
        .map(String::as_str)
        .unwrap_or("")
        .trim();
    let api_key_configured =
        !db_key.is_empty() || !admin.state.config.services.att_api_key.trim().is_empty();

    let bga_path = admin.state.config.bga_tournaments_path();
    let bga_loaded = load_bga_tournaments_from_path(&bga_path);
    let bga_raw_doc = load_bga_json_raw(&bga_path);
    let bga_count = bga_loaded.tournaments.len();
    let bga_exported_at = bga_loaded.exported_at.clone();
    let bga_uploaded_at = settings
        .get("re_bga_uploaded_at")
        .filter(|s| !s.trim().is_empty())
        .cloned()
        .or_else(|| {
            std::fs::metadata(&bga_path)
                .ok()
                .and_then(|m| format_mtime(&m))
        });
    let format_options = collect_bga_admin_tournament_format_options(&bga_raw_doc);
    let deck_options = collect_bga_admin_deck_format_options(&bga_raw_doc);
    let pace_options: Vec<&str> = BGA_ADMIN_PACE_OPTIONS.to_vec();

    let seasons_raw = settings
        .get("re_frontier_seasons")
        .map(String::as_str)
        .unwrap_or("");
    let seasons = load_frontier_seasons_json(seasons_raw);
    let frontier_seasons: Vec<Value> = seasons
        .iter()
        .map(|s| {
            json!({
                "id": s.id,
                "name": s.name,
                "startDate": s.start_date,
                "endDate": s.end_date,
                "color": s.color,
            })
        })
        .collect();

    let frontier_logo_file = resolve_frontier_logo_setting(&admin.state, &settings).await;
    let frontier_logo_url = events_logo_url(&admin.state, &frontier_logo_file);
    let frontier_logo_custom = !frontier_logo_url.is_empty();

    let brands_raw = settings
        .get("re_event_brands")
        .map(String::as_str)
        .unwrap_or("");
    let brands = load_event_brands_json(brands_raw, |f| events_logo_url(&admin.state, f));
    let event_brands: Vec<Value> = brands
        .iter()
        .map(|b| brand_to_api_json(&admin.state, b))
        .collect();

    Ok(Json(json!({
        "featureActive": feature_active,
        "apiKeyConfigured": api_key_configured,
        "bga": {
            "count": bga_count,
            "exportedAt": bga_exported_at,
            "uploadedAt": bga_uploaded_at,
            "formatOptions": format_options,
            "deckOptions": deck_options,
            "paceOptions": pace_options,
        },
        "frontierSeasons": frontier_seasons,
        "frontierLogoUrl": frontier_logo_url,
        "frontierLogoCustom": frontier_logo_custom,
        "eventBrands": event_brands,
    })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EventsApiKeyPayload {
    #[serde(default)]
    api_key: Option<String>,
    #[serde(default)]
    clear: bool,
}

pub(super) async fn save_events_api_key(
    admin: AdminWrite<section::EventsSettings, cap::Edit>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let payload: EventsApiKeyPayload = parse_admin_json(&body)?;

    if payload.clear {
        if let Err(err) = admin.state.settings.set("re_api_key", Some("")).await {
            tracing::warn!(error = %err, "clear re_api_key setting failed");
            return Err(admin_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not save API key setting.",
                "save_failed",
            ));
        }
    } else if let Some(ref k) = payload.api_key {
        let trimmed = k.trim();
        if trimmed.bytes().any(|b| b <= 0x1f || b == 0x7f) {
            return Err(admin_validation_error(vec![
                "API key contains invalid control characters.".to_string(),
            ]));
        }
        if !trimmed.is_empty()
            && let Err(err) = admin.state.settings.set("re_api_key", Some(trimmed)).await
        {
            tracing::warn!(error = %err, "save re_api_key setting failed");
            return Err(admin_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not save API key setting.",
                "save_failed",
            ));
        }
    }

    let stored = admin.state.settings.get("re_api_key", "").await;
    let configured =
        !stored.trim().is_empty() || !admin.state.config.services.att_api_key.trim().is_empty();
    Ok(Json(json!({ "apiKeyConfigured": configured })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EventsApiKeyTestPayload {
    #[serde(default)]
    api_key: Option<String>,
}

pub(super) async fn test_events_api_key(
    admin: AdminWrite<section::EventsSettings, cap::Edit>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let payload: EventsApiKeyTestPayload = parse_admin_json(&body)?;

    let submitted = payload.api_key.as_deref().unwrap_or("").trim();
    let stored = admin.state.settings.get("re_api_key", "").await;
    let key_to_test = if !submitted.is_empty() {
        submitted.to_string()
    } else if !stored.trim().is_empty() {
        stored.trim().to_string()
    } else {
        admin.state.config.services.att_api_key.trim().to_string()
    };

    if key_to_test.is_empty() {
        return Ok(Json(json!({
            "ok": false,
            "message": "Please enter an API key first."
        })));
    }

    match admin
        .state
        .events()
        .att()
        .test_connection(Some(&key_to_test))
        .await
    {
        Ok(true) => Ok(Json(json!({
            "ok": true,
            "message": "API connection successful!"
        }))),
        _ => Ok(Json(json!({
            "ok": false,
            "message": "API connection failed. Please check your API key."
        }))),
    }
}

pub(super) async fn upload_events_bga(
    admin: AdminWrite<section::EventsSettings, cap::Edit>,
    mut multipart: Multipart,
) -> Result<Json<Value>, AppError> {
    let mut raw_bytes: Option<Vec<u8>> = None;
    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(multipart_error_to_admin)?
    {
        if field.name() == Some("file") || field.name() == Some("bga_json") {
            let b = field.bytes().await.map_err(multipart_error_to_admin)?;
            if b.len() > BGA_UPLOAD_MAX_BYTES {
                return Err(admin_error(
                    StatusCode::PAYLOAD_TOO_LARGE,
                    "JSON file is too large (maximum 2 MB).",
                    "file_too_large",
                ));
            }
            raw_bytes = Some(b.to_vec());
        }
    }

    let Some(bytes) = raw_bytes.filter(|b| !b.is_empty()) else {
        return Err(admin_validation_error(vec![
            "No file selected.".to_string(),
        ]));
    };
    let Ok(raw_str) = std::str::from_utf8(&bytes) else {
        return Err(admin_validation_error(vec![
            "Invalid JSON file (not UTF-8).".to_string(),
        ]));
    };

    let bga_path = admin.state.config.bga_tournaments_path();
    let count = save_bga_tournaments_json_file(raw_str, &bga_path, Some(BGA_UPLOAD_MAX_BYTES))
        .map_err(|err| admin_validation_error(vec![err.to_string()]))?;
    let uploaded_at = Utc::now().format("%Y-%m-%d %H:%M:%S").to_string();
    let _ = admin
        .state
        .settings
        .set("re_bga_uploaded_at", Some(&uploaded_at))
        .await;
    let loaded = load_bga_tournaments_from_path(&bga_path);
    let exported_at = loaded.exported_at;
    Ok(Json(json!({
        "count": count,
        "exportedAt": exported_at,
        "uploadedAt": uploaded_at,
    })))
}

pub(super) async fn download_events_bga(
    admin: AdminRead<section::EventsSettings>,
) -> Result<Response, AppError> {
    let raw = bga_tournaments_download_json(&admin.state.config.bga_tournaments_path(), Utc::now());
    let mut resp = Response::new(Body::from(raw));
    *resp.status_mut() = StatusCode::OK;
    resp.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json; charset=utf-8"),
    );
    resp.headers_mut().insert(
        header::CONTENT_DISPOSITION,
        HeaderValue::from_static("attachment; filename=\"bga-tournaments.json\""),
    );
    Ok(resp)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BgaTournamentAddPayload {
    #[serde(default)]
    id: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    series: String,
    #[serde(default)]
    start_date: String,
    #[serde(default)]
    start_time: String,
    #[serde(default)]
    tournament_format: String,
    #[serde(default)]
    deck_format: String,
    #[serde(default)]
    game_mode: String,
    #[serde(default)]
    game_pace: String,
    #[serde(default)]
    allow_undo: String,
    #[serde(default)]
    players_max: Option<i64>,
    #[serde(default)]
    url: String,
}

pub(super) async fn add_events_bga_tournament(
    admin: AdminWrite<section::EventsSettings, cap::Create>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    let payload: BgaTournamentAddPayload = parse_admin_json(&body)?;

    let input = BgaAdminAddInput {
        id: payload.id,
        name: payload.name,
        series: payload.series,
        start_date: payload.start_date,
        start_time: payload.start_time,
        tournament_format: payload.tournament_format,
        deck_format: payload.deck_format,
        deck_format_detail: String::new(),
        game_mode: payload.game_mode,
        game_pace: payload.game_pace,
        game_duration: String::new(),
        allow_undo: payload.allow_undo,
        players_max: payload
            .players_max
            .map(|n| n.to_string())
            .unwrap_or_default(),
        url: payload.url,
    };

    let bga_path = admin.state.config.bga_tournaments_path();
    match add_bga_tournament_from_admin(&input, &bga_path, Utc::now()) {
        Ok(count) => Ok((StatusCode::CREATED, Json(json!({ "count": count })))),
        Err(err) => {
            let status = if err.code() == "duplicate_id" {
                StatusCode::CONFLICT
            } else {
                StatusCode::BAD_REQUEST
            };
            Err(admin_error(status, &err.to_string(), err.code()))
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FrontierSeasonWritePayload {
    #[serde(default)]
    name: String,
    #[serde(default)]
    start_date: String,
    #[serde(default)]
    end_date: String,
    #[serde(default)]
    color: String,
}

async fn save_frontier_season_impl(
    state: &HostState,
    id: Option<String>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    let payload: FrontierSeasonWritePayload = parse_admin_json(&body)?;

    let raw = state.settings.get("re_frontier_seasons", "").await;
    let current = load_frontier_seasons_json(&raw);

    let generated_id = id.clone().unwrap_or_else(|| {
        let mut rnd = [0u8; 8];
        rand::thread_rng().fill_bytes(&mut rnd);
        hex::encode(rnd)
    });
    let input = FrontierSeasonInput {
        id: Some(generated_id.clone()),
        name: payload.name,
        start_date: payload.start_date,
        end_date: payload.end_date,
        color: Some(payload.color),
    };
    let next = upsert_frontier_season(&current, &input)
        .map_err(|err| admin_validation_error(vec![err.to_string()]))?;

    let encoded = serialize_frontier_seasons_json(&next).map_err(|err| {
        admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            &err.to_string(),
            "save_failed",
        )
    })?;
    let _ = state
        .settings
        .set("re_frontier_seasons", Some(&encoded))
        .await;

    let saved = next
        .iter()
        .find(|s| s.id == generated_id)
        .or_else(|| next.last());
    let season_json = saved.map(|s| {
        json!({
            "id": s.id,
            "name": s.name,
            "startDate": s.start_date,
            "endDate": s.end_date,
            "color": s.color,
        })
    });
    let status = if id.is_some() {
        StatusCode::OK
    } else {
        StatusCode::CREATED
    };
    Ok((status, Json(json!({ "season": season_json }))))
}

pub(super) async fn create_frontier_season(
    admin: AdminWrite<section::EventsSettings, cap::Create>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_frontier_season_impl(&admin.state, None, body).await
}

pub(super) async fn update_frontier_season(
    admin: AdminWrite<section::EventsSettings, cap::Edit>,
    Path(id): Path<String>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_frontier_season_impl(&admin.state, Some(id), body).await
}

pub(super) async fn remove_frontier_season(
    admin: AdminWrite<section::EventsSettings, cap::Delete>,
    Path(id): Path<String>,
) -> Result<Json<Value>, AppError> {
    let raw = admin.state.settings.get("re_frontier_seasons", "").await;
    let current = load_frontier_seasons_json(&raw);
    let next = delete_frontier_season(&current, &id)
        .map_err(|err| admin_error(StatusCode::NOT_FOUND, &err.to_string(), "not_found"))?;
    if let Ok(encoded) = serialize_frontier_seasons_json(&next) {
        let _ = admin
            .state
            .settings
            .set("re_frontier_seasons", Some(&encoded))
            .await;
    }
    Ok(Json(json!({ "ok": true })))
}

pub(super) async fn upload_frontier_logo(
    admin: AdminWrite<section::EventsSettings, cap::Edit>,
    mut multipart: Multipart,
) -> Result<Json<Value>, AppError> {
    let mut file_bytes: Option<Vec<u8>> = None;
    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(multipart_error_to_admin)?
    {
        if field.name() == Some("file") || field.name() == Some("frontier_logo") {
            let b = field.bytes().await.map_err(multipart_error_to_admin)?;
            if b.len() <= UPLOAD_MAX_SIZE {
                file_bytes = Some(b.to_vec());
            } else {
                return Err(admin_error(
                    StatusCode::PAYLOAD_TOO_LARGE,
                    "Image too large (max 5 MB).",
                    "file_too_large",
                ));
            }
        }
    }
    let Some(bytes) = file_bytes.filter(|b| !b.is_empty()) else {
        return Err(admin_validation_error(vec![
            "Choose an image file to upload.".to_string(),
        ]));
    };

    let filename = store_events_logo(&admin.state, &bytes, "frontier")
        .map_err(|msg| admin_validation_error(vec![msg]))?;

    let previous = admin.state.settings.get(FRONTIER_LOGO_SETTING_KEY, "").await;
    let _ = admin
        .state
        .settings
        .set(FRONTIER_LOGO_SETTING_KEY, Some(&filename))
        .await;
    if !previous.is_empty() && previous != filename {
        delete_events_logo_file(&admin.state, &previous);
    }

    let url = events_logo_url(&admin.state, &filename);
    Ok(Json(json!({
        "frontierLogoUrl": url,
        "frontierLogoCustom": !url.is_empty(),
    })))
}

pub(super) async fn delete_frontier_logo(
    admin: AdminWrite<section::EventsSettings, cap::Delete>,
) -> Result<Json<Value>, AppError> {
    let previous = admin.state.settings.get(FRONTIER_LOGO_SETTING_KEY, "").await;
    let legacy_previous = admin
        .state
        .settings
        .get(FRONTIER_LOGO_LEGACY_SETTING_KEY, "")
        .await;
    let mut logo_updates = vec![(FRONTIER_LOGO_SETTING_KEY, Some(""))];
    if !legacy_previous.is_empty() {
        logo_updates.push((FRONTIER_LOGO_LEGACY_SETTING_KEY, Some("")));
    }
    if let Err(err) = admin.state.settings.set_many(&logo_updates).await {
        tracing::warn!(error = %err, "clear frontier logo settings failed");
        return Err(admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not update logo setting.",
            "save_failed",
        ));
    }
    if !previous.is_empty() {
        delete_events_logo_file(&admin.state, &previous);
    }
    if !legacy_previous.is_empty() && legacy_previous != previous {
        delete_events_logo_file(&admin.state, &legacy_previous);
    }
    Ok(Json(json!({
        "frontierLogoUrl": "",
        "frontierLogoCustom": false,
    })))
}

async fn save_event_brand_impl(
    state: &HostState,
    id: Option<String>,
    mut multipart: Multipart,
) -> Result<(StatusCode, Json<Value>), AppError> {
    let mut name = String::new();
    let mut match_name = String::new();
    let mut match_series = String::new();
    let mut source = "all".to_string();
    let mut show_every_weekday = false;
    let mut file_bytes: Option<Vec<u8>> = None;

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(multipart_error_to_admin)?
    {
        let fname = field.name().unwrap_or("").to_string();
        match fname.as_str() {
            "name" => name = field.text().await.map_err(multipart_error_to_admin)?,
            "matchName" | "match_name" => {
                match_name = field.text().await.map_err(multipart_error_to_admin)?;
            }
            "matchSeries" | "match_series" => {
                match_series = field.text().await.map_err(multipart_error_to_admin)?;
            }
            "source" => source = field.text().await.map_err(multipart_error_to_admin)?,
            "showEveryWeekday" | "show_every_weekday" => {
                let t = field.text().await.map_err(multipart_error_to_admin)?;
                show_every_weekday =
                    matches!(t.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes");
            }
            "file" | "brand_logo" => {
                let b = field.bytes().await.map_err(multipart_error_to_admin)?;
                if b.len() <= UPLOAD_MAX_SIZE {
                    if !b.is_empty() {
                        file_bytes = Some(b.to_vec());
                    }
                } else {
                    return Err(admin_error(
                        StatusCode::PAYLOAD_TOO_LARGE,
                        "Logo image too large (max 5 MB).",
                        "file_too_large",
                    ));
                }
            }
            _ => {}
        }
    }

    let raw = state.settings.get("re_event_brands", "").await;
    let current = load_event_brands_json(&raw, |f| events_logo_url(state, f));
    let existing = id
        .as_deref()
        .and_then(|bid| current.iter().find(|b| b.id == bid));
    if id.is_some() && existing.is_none() {
        return Err(admin_error(
            StatusCode::NOT_FOUND,
            "Event brand not found.",
            "not_found",
        ));
    }
    if existing.is_none() && file_bytes.is_none() {
        return Err(admin_validation_error(vec![
            "Choose an image file to upload.".to_string(),
        ]));
    }

    let brand_id = id.clone().unwrap_or_else(|| {
        let mut rnd = [0u8; 6];
        rand::thread_rng().fill_bytes(&mut rnd);
        format!("b{}", hex::encode(rnd))
    });
    let prev_logo = existing.map(|b| b.logo_file.clone()).unwrap_or_default();

    let (new_logo_file, uploaded_new) = if let Some(ref bytes) = file_bytes {
        let fname = store_events_logo(state, bytes, &format!("brand_{brand_id}"))
            .map_err(|msg| admin_validation_error(vec![msg]))?;
        (fname, true)
    } else {
        (prev_logo.clone(), false)
    };

    let input = EventBrandInput {
        id: Some(brand_id.clone()),
        name,
        match_name,
        match_series,
        source: Some(source),
        show_every_weekday,
        show_every_monday: false,
        logo_file: Some(new_logo_file.clone()),
        logo_url: None,
    };
    let next = match upsert_event_brand(
        &current,
        &input,
        uploaded_new.then_some(new_logo_file.as_str()),
    ) {
        Ok(list) => list,
        Err(err) => {
            if uploaded_new {
                delete_events_logo_file(state, &new_logo_file);
            }
            return Err(admin_validation_error(vec![err.to_string()]));
        }
    };

    let encoded = match serialize_event_brands_json(&next) {
        Ok(j) => j,
        Err(err) => {
            if uploaded_new {
                delete_events_logo_file(state, &new_logo_file);
            }
            return Err(admin_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                &err.to_string(),
                "save_failed",
            ));
        }
    };
    if let Err(err) = state.settings.set("re_event_brands", Some(&encoded)).await {
        tracing::warn!(error = %err, "save re_event_brands failed");
        return Err(admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not save event brands.",
            "save_failed",
        ));
    }
    if uploaded_new && !prev_logo.is_empty() && prev_logo != new_logo_file {
        delete_events_logo_file(state, &prev_logo);
    }

    let saved = next
        .iter()
        .find(|b| b.id == brand_id)
        .or_else(|| next.last());
    let brand_json = saved.map(|b| brand_to_api_json(state, b));
    let status = if id.is_some() {
        StatusCode::OK
    } else {
        StatusCode::CREATED
    };
    Ok((status, Json(json!({ "brand": brand_json }))))
}

pub(super) async fn create_event_brand(
    admin: AdminWrite<section::EventsSettings, cap::Create>,
    multipart: Multipart,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_event_brand_impl(&admin.state, None, multipart).await
}

pub(super) async fn update_event_brand(
    admin: AdminWrite<section::EventsSettings, cap::Edit>,
    Path(id): Path<String>,
    multipart: Multipart,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_event_brand_impl(&admin.state, Some(id), multipart).await
}

pub(super) async fn remove_event_brand(
    admin: AdminWrite<section::EventsSettings, cap::Delete>,
    Path(id): Path<String>,
) -> Result<Json<Value>, AppError> {
    let raw = admin.state.settings.get("re_event_brands", "").await;
    let current = load_event_brands_json(&raw, |f| events_logo_url(&admin.state, f));
    let (next, removed) = delete_event_brand(&current, &id)
        .map_err(|err| admin_error(StatusCode::NOT_FOUND, &err.to_string(), "not_found"))?;
    let encoded = serialize_event_brands_json(&next).map_err(|err| {
        admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            &err.to_string(),
            "save_failed",
        )
    })?;
    if let Err(err) = admin
        .state
        .settings
        .set("re_event_brands", Some(&encoded))
        .await
    {
        tracing::warn!(error = %err, "save re_event_brands on delete failed");
        return Err(admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not save event brands.",
            "save_failed",
        ));
    }
    if !removed.logo_file.is_empty() {
        delete_events_logo_file(&admin.state, &removed.logo_file);
    }
    Ok(Json(json!({ "ok": true })))
}
