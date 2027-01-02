use std::collections::HashSet;
use std::sync::{Arc, OnceLock};

use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, Multipart, Path, Query};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use content_html::sanitize_html_content;
use regex::Regex;
use serde::Deserialize;
use serde_json::{Value, json};
use sql_macros::sql;
use sqlx::Row;

use crate::auth::extractors::SessionContext;
use crate::error::AppError;
use crate::repositories::cms::{load_page_detail, page_slug_exists};
use crate::state::HostState;

use super::{
    ADMIN_MULTIPART_MAX_BODY, ADMIN_UPLOAD_IMAGE_EXTS, AdminPanel, AdminRead, AdminReadDb,
    AdminWrite, AdminWriteDb, MEDIA_CAPABLE_SECTIONS, TINYMCE_SECTIONS, UPLOAD_MAX_SIZE,
    admin_error, admin_validation_error, asset_url, cap, clamp_sort_order, is_safe_filename,
    is_true_super_admin, is_valid_media_folder_name, multipart_error_to_admin, parse_admin_json,
    random_upload_basename, require_admin_csrf, require_any_section_create_or_edit,
    require_any_section_read, require_db, row_bool, row_datetime_opt, row_i64, safe_unlink_upload,
    section, validate_and_save_raster_webp, validate_svg_upload,
};

/// Core SPA page slugs routed unconditionally to the Angular SPA.
const CORE_SPA_SLUGS: &[&str] = &[
    "index",
    "home",
    "news",
    "news-detail",
    "projects",
    "discover",
    "login",
    "register",
    "account",
    "feedback",
    "privacy",
    "iframe",
    "design-system",
    "maintenance",
    "404",
];

/// All core protected page slugs (matches `includes/core-pages.php`).
const CORE_PROTECTED_SLUGS: &[&str] = &[
    "404",
    "account",
    "design-system",
    "discover",
    "feedback",
    "home",
    "iframe",
    "index",
    "login",
    "maintenance",
    "news",
    "news-detail",
    "privacy",
    "projects",
    "register",
    "rss",
    "template",
    "template_code",
];

/// Standard media library folders shown alongside any custom folders.
const DEFAULT_MEDIA_FOLDERS: &[&str] = &[
    "news",
    "banner",
    "logo",
    "projects",
    "community-builders",
    "editor",
    "general",
];

pub fn router() -> Router<Arc<HostState>> {
    Router::new()
        // Homepage
        .route("/api/v1/admin/homepage", get(get_homepage).put(save_homepage))
        // Pages (content-only, NO type='code', NO allow_scripts)
        .route("/api/v1/admin/pages", get(list_pages).post(create_page))
        .route(
            "/api/v1/admin/pages/feature-visibility",
            post(toggle_feature_page_visibility),
        )
        .route(
            "/api/v1/admin/pages/{id}",
            get(get_page).put(update_page).delete(delete_page),
        )
        .route("/api/v1/admin/pages/{id}/toggle", post(toggle_page_visible))
        // Media Library & Editor Upload
        .route(
            "/api/v1/admin/media/folders",
            get(list_media_folders).post(create_media_folder),
        )
        .route(
            "/api/v1/admin/media/files",
            get(list_media_files)
                .post(upload_media_file)
                .delete(delete_media_file)
                .layer(DefaultBodyLimit::max(ADMIN_MULTIPART_MAX_BODY)),
        )
        .route(
            "/api/v1/admin/media/editor-upload",
            post(editor_upload).layer(DefaultBodyLimit::max(ADMIN_MULTIPART_MAX_BODY)),
        )
}

// ---------------------------------------------------------------------------
// Homepage
// ---------------------------------------------------------------------------

async fn get_homepage(admin: AdminRead<section::Homepage>) -> Result<Json<Value>, AppError> {
    let content_en = admin.state.settings.get("homepage_content_en", "").await;
    let content_fr = admin.state.settings.get("homepage_content_fr", "").await;
    Ok(Json(json!({ "contentEn": content_en, "contentFr": content_fr })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BilingualHtmlPayload {
    #[serde(default)]
    content_en: String,
    #[serde(default)]
    content_fr: String,
}

async fn save_homepage(
    admin: AdminWrite<section::Homepage, cap::Edit>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let payload: BilingualHtmlPayload = parse_admin_json(&body)?;

    let safe_en = sanitize_html_content(&payload.content_en);
    let safe_fr = sanitize_html_content(&payload.content_fr);
    if let Err(err) = admin
        .state
        .settings
        .set("homepage_content_en", Some(&safe_en))
        .await
    {
        tracing::warn!(error = %err, "save homepage_content_en failed");
        return Err(admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not save homepage.",
            "save_failed",
        ));
    }
    if let Err(err) = admin
        .state
        .settings
        .set("homepage_content_fr", Some(&safe_fr))
        .await
    {
        tracing::warn!(error = %err, "save homepage_content_fr failed");
        return Err(admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not save homepage.",
            "save_failed",
        ));
    }

    Ok(Json(json!({ "contentEn": safe_en, "contentFr": safe_fr })))
}

// ---------------------------------------------------------------------------
// Pages (Content-only; raw PHP `type='code'` & `allow_scripts` permanently removed)
// ---------------------------------------------------------------------------

fn is_core_spa_slug(slug: &str) -> bool {
    CORE_SPA_SLUGS.contains(&slug)
}

fn is_core_protected_slug(slug: &str) -> bool {
    CORE_PROTECTED_SLUGS.contains(&slug)
}

const PAGE_SLUG_MAX_CHARS: usize = 100;
const PAGE_TITLE_MAX_CHARS: usize = 255;

fn validate_page_slug(
    state: &HostState,
    slug: &str,
    existing_id: Option<i64>,
    orig_slug: &str,
) -> Option<String> {
    if slug.chars().count() > PAGE_SLUG_MAX_CHARS {
        return Some(format!(
            "Slug must be {PAGE_SLUG_MAX_CHARS} characters at most."
        ));
    }
    static SLUG_RE: OnceLock<Regex> = OnceLock::new();
    let re = SLUG_RE.get_or_init(|| Regex::new(r"^[a-z0-9][a-z0-9-]*$").unwrap());
    if !re.is_match(slug) {
        return Some(
            "Slug must start with a letter or digit and contain only lowercase letters, numbers, and hyphens."
                .to_string(),
        );
    }
    if existing_id.is_some() && is_core_spa_slug(orig_slug) {
        return if slug == orig_slug {
            None
        } else {
            Some("Core SPA page slugs cannot be renamed.".to_string())
        };
    }
    if (existing_id.is_none() || slug != orig_slug)
        && (is_core_protected_slug(slug) || state.features().known_page_slugs().contains(slug))
    {
        return Some(format!(
            "Slug \"{slug}\" is reserved for a core or feature route and cannot be used."
        ));
    }
    None
}

#[derive(Debug, Default, Deserialize)]
struct PagesListQuery {
    q: Option<String>,
    status: Option<String>,
}

async fn list_pages(
    admin: AdminReadDb<section::Pages>,
    Query(query): Query<PagesListQuery>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();

    let q_lower = query.q.as_deref().unwrap_or("").trim().to_ascii_lowercase();
    let status_filter = query
        .status
        .as_deref()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();

    let sql = db.q(sql!(
        "SELECT id, slug, type, title_en, title_fr, is_visible, sort_order, updated_at \
         FROM {pages} ORDER BY sort_order ASC, slug ASC"
    ));
    let rows = sqlx::query(&sql).fetch_all(db.pool()).await?;

    let mut custom_pages = Vec::new();
    let mut core_pages = Vec::new();
    for r in rows {
        let slug: String = r.try_get("slug").unwrap_or_default();
        let slug_lower = slug.to_ascii_lowercase();
        let title_en: String = r.try_get("title_en").unwrap_or_default();
        let title_fr: String = r.try_get("title_fr").unwrap_or_default();
        let ptype: String = r
            .try_get::<String, _>("type")
            .unwrap_or_else(|_| "content".into());
        let is_visible = row_bool(&r, "is_visible");

        if !q_lower.is_empty()
            && !slug_lower.contains(&q_lower)
            && !title_en.to_ascii_lowercase().contains(&q_lower)
            && !title_fr.to_ascii_lowercase().contains(&q_lower)
        {
            continue;
        }
        match status_filter.as_str() {
            "visible" if !is_visible => continue,
            "hidden" if is_visible => continue,
            _ => {}
        }

        if is_core_protected_slug(&slug_lower) {
            core_pages.push(json!({
                "id": row_i64(&r, "id"),
                "slug": slug,
                "titleEn": title_en,
                "titleFr": title_fr,
                "isVisible": is_visible,
                "sortOrder": row_i64(&r, "sort_order"),
                "isCoreSpa": is_core_spa_slug(&slug_lower),
            }));
        } else {
            custom_pages.push(json!({
                "id": row_i64(&r, "id"),
                "slug": slug,
                "type": ptype,
                "titleEn": title_en,
                "titleFr": title_fr,
                "isVisible": is_visible,
                "sortOrder": row_i64(&r, "sort_order"),
                "updatedAt": row_datetime_opt(&r, "updated_at"),
            }));
        }
    }

    let settings = admin.state.settings.all().await;
    let policy = admin.state.features().evaluate(
        &settings,
        admin.ctx.admin.can_view_admin_panel_effective(),
        &admin.state.config.base_url,
        &admin.ctx.meta.host,
    );
    let mut feature_pages = Vec::new();
    for (fid, feat) in admin.state.features().definitions() {
        let feat_active = policy.is_feature_active(fid);
        for p in &feat.pages {
            let slug_lower = p.slug.to_ascii_lowercase();
            let hidden = policy.hidden_slug_set().contains(&slug_lower);
            if !q_lower.is_empty()
                && !slug_lower.contains(&q_lower)
                && !p.title_en.to_ascii_lowercase().contains(&q_lower)
                && !p.title_fr.to_ascii_lowercase().contains(&q_lower)
                && !feat.name.to_ascii_lowercase().contains(&q_lower)
            {
                continue;
            }
            match status_filter.as_str() {
                "visible" if hidden || !feat_active => continue,
                "hidden" if !hidden && feat_active => continue,
                _ => {}
            }
            feature_pages.push(json!({
                "slug": p.slug,
                "titleEn": p.title_en,
                "titleFr": p.title_fr,
                "featureId": fid,
                "featureName": feat.name,
                "featureIcon": feat.icon,
                "featureActive": feat_active,
                "adminOnly": p.admin_only,
                "hidden": hidden,
            }));
        }
    }

    Ok(Json(json!({
        "customPages": custom_pages,
        "featurePages": feature_pages,
        "corePages": core_pages,
    })))
}

async fn get_page(
    admin: AdminReadDb<section::Pages>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let Some(item) = load_page_detail(admin.db(), id, is_core_spa_slug).await? else {
        return Err(AppError::admin_not_found("Page not found."));
    };
    Ok(Json(json!({ "item": item })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PageWritePayload {
    #[serde(default)]
    slug: String,
    #[serde(default)]
    r#type: Option<String>,
    #[serde(default)]
    title_en: String,
    #[serde(default)]
    title_fr: String,
    #[serde(default)]
    content_en: String,
    #[serde(default)]
    content_fr: String,
    #[serde(default)]
    is_visible: bool,
    #[serde(default)]
    sort_order: i32,
    #[serde(default)]
    confirm_strip: bool,
}

fn detect_stripped_raw_markup(raw: &str, sanitized: &str) -> Vec<&'static str> {
    let raw_lower = raw.to_ascii_lowercase();
    let san_lower = sanitized.to_ascii_lowercase();
    let mut lost = Vec::new();
    for tag in ["script", "style", "form"] {
        let needle = format!("<{tag}");
        if raw_lower.matches(&needle).count() > san_lower.matches(&needle).count() {
            lost.push(tag);
        }
    }
    lost
}

async fn save_page_impl(
    state: &HostState,
    ctx: &SessionContext,
    id: Option<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    let payload: PageWritePayload = parse_admin_json(&body)?;

    // Permanently reject creating raw PHP code pages (spec Section 6.2).
    if payload
        .r#type
        .as_deref()
        .is_some_and(|t| t.eq_ignore_ascii_case("code"))
        && id.is_none()
    {
        return Err(admin_error(
            StatusCode::FORBIDDEN,
            "Raw PHP code pages are permanently removed in the Rust runtime.",
            "code_pages_removed",
        ));
    }

    let db = require_db(state)?;

    let existing: Option<(String, String, bool)> = if let Some(pid) = id {
        let sql = db.q(sql!("SELECT slug, type, allow_scripts FROM {pages} WHERE id = ? LIMIT 1"));
        let Some(r) = sqlx::query(&sql)
            .bind(pid)
            .fetch_optional(db.pool())
            .await?
        else {
            return Err(AppError::admin_not_found("Page not found."));
        };
        Some((
            r.try_get::<String, _>("slug").unwrap_or_default(),
            r.try_get::<String, _>("type")
                .unwrap_or_else(|_| "content".into()),
            row_bool(&r, "allow_scripts"),
        ))
    } else {
        None
    };

    let orig_slug = existing
        .as_ref()
        .map(|(s, _, _)| s.to_ascii_lowercase())
        .unwrap_or_default();
    let orig_type = existing
        .as_ref()
        .map(|(_, t, _)| t.clone())
        .unwrap_or_else(|| "content".to_string());
    let orig_allow_scripts = existing.as_ref().is_some_and(|(_, _, a)| *a);
    let is_editing_core_spa = id.is_some() && is_core_spa_slug(&orig_slug);

    if id.is_some() && is_core_protected_slug(&orig_slug) && !is_true_super_admin(ctx) {
        return Err(admin_error(
            StatusCode::FORBIDDEN,
            "This core page is protected and cannot be edited.",
            "protected_page",
        ));
    }

    // Reject editing non-core legacy `type='code'` rows or converting to `code`.
    if !is_editing_core_spa
        && (orig_type == "code"
            || payload
                .r#type
                .as_deref()
                .is_some_and(|t| t.eq_ignore_ascii_case("code")))
    {
        return Err(admin_error(
            StatusCode::FORBIDDEN,
            "Editing raw PHP code pages is permanently disabled.",
            "code_pages_removed",
        ));
    }

    let final_type = if is_editing_core_spa {
        orig_type.clone()
    } else {
        "content".to_string()
    };
    let slug = if is_editing_core_spa {
        orig_slug.clone()
    } else {
        payload.slug.trim().to_ascii_lowercase()
    };
    let title_en = payload.title_en.trim().to_string();
    let title_fr = payload.title_fr.trim().to_string();
    let is_visible = ctx.admin.can_publish("pages") && payload.is_visible;
    let sort_order = clamp_sort_order(payload.sort_order);

    let mut errors = Vec::new();
    if let Some(err) = validate_page_slug(state, &slug, id, &orig_slug) {
        errors.push(err);
    }
    if title_en.is_empty() {
        errors.push("English title is required.".to_string());
    } else if title_en.chars().count() > PAGE_TITLE_MAX_CHARS {
        errors.push(format!(
            "English title: {PAGE_TITLE_MAX_CHARS} characters at most."
        ));
    }
    if title_fr.chars().count() > PAGE_TITLE_MAX_CHARS {
        errors.push(format!(
            "French title: {PAGE_TITLE_MAX_CHARS} characters at most."
        ));
    }
    if !errors.is_empty() {
        return Err(admin_validation_error(errors));
    }

    if page_slug_exists(db, &slug, id).await? {
        return Err(AppError::conflict(
            "A page with this slug already exists.",
            "duplicate_slug",
        ));
    }

    // `allow_scripts` is ALWAYS false (0) and HTML is strictly sanitized via `content-html`.
    // Legacy `allow_scripts = 1` pages require explicit `confirmStrip: true` before stripping
    // `<script>`, `<style>`, or `<form>` markup so migrated prod pages are never silently wiped.
    let content_en = if final_type == "content" {
        sanitize_html_content(&payload.content_en)
    } else {
        String::new()
    };
    let content_fr = if final_type == "content" {
        sanitize_html_content(&payload.content_fr)
    } else {
        String::new()
    };
    if orig_allow_scripts && final_type == "content" && !payload.confirm_strip {
        let mut lost = detect_stripped_raw_markup(&payload.content_en, &content_en);
        for tag in detect_stripped_raw_markup(&payload.content_fr, &content_fr) {
            if !lost.contains(&tag) {
                lost.push(tag);
            }
        }
        if !lost.is_empty() {
            return Err(AppError::conflict(
                format!(
                    "Nothing was saved: this legacy raw-HTML page uses {}, which would be removed. Send confirmStrip: true to remove it.",
                    lost.join(", ")
                ),
                "raw_html_strip_confirmation_required",
            ));
        }
    }

    let saved_id = if let Some(pid) = id {
        let sql = db.q(sql!(
            "UPDATE {pages} \
             SET slug = ?, type = ?, title_en = ?, title_fr = ?, file_path = '', \
                 content_en = ?, content_fr = ?, is_visible = ?, allow_scripts = 0, \
                 sort_order = ?, updated_at = NOW() \
             WHERE id = ?"
        ));
        sqlx::query(&sql)
            .bind(&slug)
            .bind(&final_type)
            .bind(&title_en)
            .bind(&title_fr)
            .bind(&content_en)
            .bind(&content_fr)
            .bind(i8::from(is_visible))
            .bind(sort_order)
            .bind(pid)
            .execute(db.pool())
            .await?;
        pid
    } else {
        let sql = db.q(sql!(
            "INSERT INTO {pages} (slug, type, title_en, title_fr, file_path, content_en, content_fr, \
             is_visible, allow_scripts, sort_order) \
             VALUES (?, 'content', ?, ?, '', ?, ?, ?, 0, ?)"
        ));
        sqlx::query(&sql)
            .bind(&slug)
            .bind(&title_en)
            .bind(&title_fr)
            .bind(&content_en)
            .bind(&content_fr)
            .bind(i8::from(is_visible))
            .bind(sort_order)
            .execute(db.pool())
            .await?
            .last_insert_id() as i64
    };

    let item = load_page_detail(db, saved_id, is_core_spa_slug)
        .await?
        .unwrap_or_else(|| json!({ "id": saved_id }));
    let status = if id.is_some() {
        StatusCode::OK
    } else {
        StatusCode::CREATED
    };
    Ok((status, Json(json!({ "item": item }))))
}

async fn create_page(
    admin: AdminWrite<section::Pages, cap::Create>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_page_impl(&admin.state, &admin.ctx, None, body).await
}

async fn update_page(
    admin: AdminWrite<section::Pages, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_page_impl(&admin.state, &admin.ctx, Some(id), body).await
}

async fn toggle_page_visible(
    admin: AdminWriteDb<section::Pages, cap::Publish>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let sel = db.q(sql!("SELECT slug, is_visible FROM {pages} WHERE id = ? LIMIT 1"));
    let Some(row) = sqlx::query(&sel)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
    else {
        return Err(AppError::admin_not_found("Page not found."));
    };
    let slug: String = row.try_get("slug").unwrap_or_default();
    if is_core_protected_slug(&slug.to_ascii_lowercase()) && !is_true_super_admin(&admin.ctx) {
        return Err(admin_error(
            StatusCode::FORBIDDEN,
            "Core pages can only be toggled by a Super Admin.",
            "protected_page",
        ));
    }
    let next_visible = !row_bool(&row, "is_visible");
    let upd = db.q(sql!("UPDATE {pages} SET is_visible = ? WHERE id = ?"));
    sqlx::query(&upd)
        .bind(i8::from(next_visible))
        .bind(id)
        .execute(db.pool())
        .await?;
    Ok(Json(json!({ "id": id, "isVisible": next_visible })))
}

#[derive(Debug, Deserialize)]
struct FeatureVisibilityPayload {
    slug: String,
}

async fn toggle_feature_page_visibility(
    admin: AdminWrite<section::Pages, cap::Publish>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let payload: FeatureVisibilityPayload = parse_admin_json(&body)?;

    let slug = payload.slug.trim().to_ascii_lowercase();
    let current_raw = admin.state.settings.get("plugin_pages_hidden", "[]").await;
    let current: Vec<String> = serde_json::from_str(&current_raw).unwrap_or_default();
    let Some(next) = admin
        .state
        .features()
        .compute_toggled_hidden_slugs(&current, &slug)
    else {
        return Err(AppError::admin_not_found("Unknown feature page slug."));
    };
    let encoded = serde_json::to_string(&next).unwrap_or_else(|_| "[]".to_string());
    if let Err(err) = admin
        .state
        .settings
        .set("plugin_pages_hidden", Some(&encoded))
        .await
    {
        tracing::warn!(error = %err, "save plugin_pages_hidden failed");
        return Err(admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not update feature page visibility.",
            "save_failed",
        ));
    }

    let hidden = next.iter().any(|s| s == &slug);
    Ok(Json(json!({ "slug": slug, "hidden": hidden })))
}

async fn delete_page(
    admin: AdminWriteDb<section::Pages, cap::Delete>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let sel = db.q(sql!("SELECT slug FROM {pages} WHERE id = ? LIMIT 1"));
    let Some(slug) = sqlx::query_scalar::<_, String>(&sel)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
    else {
        return Err(AppError::admin_not_found("Page not found."));
    };
    if is_core_protected_slug(&slug.to_ascii_lowercase()) {
        return Err(admin_error(
            StatusCode::FORBIDDEN,
            "Core pages cannot be deleted.",
            "protected_page",
        ));
    }

    let del = db.q(sql!("DELETE FROM {pages} WHERE id = ?"));
    sqlx::query(&del).bind(id).execute(db.pool()).await?;
    Ok(Json(json!({ "ok": true })))
}

// ---------------------------------------------------------------------------
// Media Library & TinyMCE Editor Upload
// ---------------------------------------------------------------------------

fn count_images_in_dir(dir: &std::path::Path) -> usize {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    entries
        .flatten()
        .filter(|e| {
            let Ok(ft) = e.file_type() else {
                return false;
            };
            if !ft.is_file() {
                return false;
            }
            let name = e.file_name();
            let Some(name_s) = name.to_str() else {
                return false;
            };
            if name_s.starts_with('.') {
                return false;
            }
            name_s
                .rsplit_once('.')
                .map(|(_, ext)| {
                    let lower = ext.to_ascii_lowercase();
                    ADMIN_UPLOAD_IMAGE_EXTS.iter().any(|allowed| *allowed == lower)
                })
                .unwrap_or(false)
        })
        .count()
}

async fn list_media_folders(admin: AdminPanel) -> Result<Json<Value>, AppError> {
    require_any_section_read(&admin.ctx, MEDIA_CAPABLE_SECTIONS)?;

    let mut folder_names: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    for &def in DEFAULT_MEDIA_FOLDERS {
        if seen.insert(def.to_string()) {
            folder_names.push(def.to_string());
        }
    }
    if let Ok(entries) = std::fs::read_dir(&admin.state.config.uploads_dir) {
        let mut custom = Vec::new();
        for entry in entries.flatten() {
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if !ft.is_dir() {
                continue;
            }
            if let Some(name) = entry.file_name().to_str()
                && is_valid_media_folder_name(name)
                && seen.insert(name.to_string())
            {
                custom.push(name.to_string());
            }
        }
        custom.sort();
        folder_names.extend(custom);
    }

    let folders: Vec<Value> = folder_names
        .into_iter()
        .map(|name| {
            let count = count_images_in_dir(&admin.state.config.uploads_dir.join(&name));
            json!({ "name": name, "count": count })
        })
        .collect();

    Ok(Json(json!({ "folders": folders })))
}

#[derive(Debug, Deserialize)]
struct CreateMediaFolderPayload {
    #[serde(default)]
    folder: String,
}

async fn create_media_folder(
    admin: AdminPanel,
    headers: HeaderMap,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    require_any_section_create_or_edit(&admin.ctx, MEDIA_CAPABLE_SECTIONS)?;
    require_admin_csrf(&admin.ctx, &headers)?;
    let payload: CreateMediaFolderPayload = parse_admin_json(&body)?;

    let folder = payload.folder.trim().to_ascii_lowercase();
    if !is_valid_media_folder_name(&folder) {
        return Err(admin_validation_error(vec![
            "Invalid folder name (use lowercase letters, digits, hyphens, underscores; cannot start with \"p_\")."
                .to_string(),
        ]));
    }

    let dir = admin.state.config.uploads_dir.join(&folder);
    if let Err(err) = std::fs::create_dir_all(&dir) {
        tracing::warn!(error = %err, folder = %folder, "create media folder failed");
        return Err(admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not create folder.",
            "fs_error",
        ));
    }

    Ok((StatusCode::CREATED, Json(json!({ "folder": folder }))))
}

#[derive(Debug, Default, Deserialize)]
struct MediaFilesQuery {
    folder: Option<String>,
}

async fn list_media_files(
    admin: AdminPanel,
    Query(query): Query<MediaFilesQuery>,
) -> Result<Json<Value>, AppError> {
    require_any_section_read(&admin.ctx, MEDIA_CAPABLE_SECTIONS)?;
    let folder = query
        .folder
        .as_deref()
        .unwrap_or("general")
        .trim()
        .to_ascii_lowercase();
    if !is_valid_media_folder_name(&folder) {
        return Err(admin_validation_error(vec![
            "Invalid folder name.".to_string(),
        ]));
    }

    let dir = admin.state.config.uploads_dir.join(&folder);
    let mut files: Vec<(std::time::SystemTime, String, u64)> = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            if !meta.is_file() {
                continue;
            }
            let Some(name) = entry.file_name().to_str().map(str::to_string) else {
                continue;
            };
            if !is_safe_filename(&name) {
                continue;
            }
            let allowed = name
                .rsplit_once('.')
                .map(|(_, ext)| {
                    let l = ext.to_ascii_lowercase();
                    ADMIN_UPLOAD_IMAGE_EXTS.iter().any(|a| *a == l)
                })
                .unwrap_or(false);
            if !allowed {
                continue;
            }
            let mtime = meta.modified().unwrap_or(std::time::UNIX_EPOCH);
            files.push((mtime, name, meta.len()));
        }
    }
    files.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));

    let images: Vec<Value> = files
        .into_iter()
        .map(|(_, name, size)| {
            let rel_path = format!("uploads/{folder}/{name}");
            let url = asset_url(&admin.state.config.base_url, &rel_path);
            json!({
                "path": rel_path,
                "url": url,
                "name": name,
                "size": size,
            })
        })
        .collect();

    Ok(Json(json!({ "folder": folder, "images": images })))
}

async fn upload_media_file(
    admin: AdminPanel,
    headers: HeaderMap,
    mut multipart: Multipart,
) -> Result<(StatusCode, Json<Value>), AppError> {
    require_any_section_create_or_edit(&admin.ctx, MEDIA_CAPABLE_SECTIONS)?;
    require_admin_csrf(&admin.ctx, &headers)?;

    let mut folder = String::new();
    let mut file_bytes: Option<Vec<u8>> = None;
    let mut file_name = String::new();
    let mut content_type = String::new();

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(multipart_error_to_admin)?
    {
        let name = field.name().unwrap_or("").to_string();
        if name == "folder" {
            folder = field
                .text()
                .await
                .map_err(multipart_error_to_admin)?
                .trim()
                .to_ascii_lowercase();
        } else if name == "file" {
            file_name = field.file_name().unwrap_or("").to_string();
            content_type = field.content_type().unwrap_or("").to_ascii_lowercase();
            let b = field.bytes().await.map_err(multipart_error_to_admin)?;
            if b.len() > UPLOAD_MAX_SIZE {
                return Err(admin_error(
                    StatusCode::PAYLOAD_TOO_LARGE,
                    "File too large (max 5 MB).",
                    "file_too_large",
                ));
            }
            file_bytes = Some(b.to_vec());
        }
    }

    if folder.is_empty() {
        folder = "general".to_string();
    }
    if !is_valid_media_folder_name(&folder) {
        return Err(admin_validation_error(vec![
            "Invalid folder name.".to_string(),
        ]));
    }
    let Some(bytes) = file_bytes.filter(|b| !b.is_empty()) else {
        return Err(admin_validation_error(vec![
            "No file uploaded.".to_string(),
        ]));
    };

    let dest_dir = admin.state.config.uploads_dir.join(&folder);
    let is_default_folder = DEFAULT_MEDIA_FOLDERS.contains(&folder.as_str());
    if !is_default_folder && !dest_dir.is_dir() {
        return Err(AppError::admin_not_found(
            "Target media folder does not exist. Create it first via POST /api/v1/admin/media/folders.",
        ));
    }
    let basename = random_upload_basename();

    let is_svg_candidate = file_name.to_ascii_lowercase().ends_with(".svg")
        || content_type.contains("svg")
        || bytes.starts_with(b"<svg")
        || bytes.starts_with(b"<?xml")
        || bytes.starts_with(b"\xef\xbb\xbf<svg")
        || bytes.starts_with(b"\xef\xbb\xbf<?xml");

    let (saved_name, saved_size) = if is_svg_candidate {
        if !validate_svg_upload(&bytes) {
            return Err(admin_validation_error(vec![
                "Invalid or unsafe SVG file (scripts, external links, DTDs, and event handlers are blocked)."
                    .to_string(),
            ]));
        }
        if let Err(err) = std::fs::create_dir_all(&dest_dir) {
            tracing::warn!(error = %err, "create media upload dir failed");
            return Err(admin_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not create upload directory.",
                "fs_error",
            ));
        }
        let filename = format!("{basename}.svg");
        if let Err(err) = std::fs::write(dest_dir.join(&filename), &bytes) {
            tracing::warn!(error = %err, "write SVG upload failed");
            return Err(admin_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not save uploaded file.",
                "fs_error",
            ));
        }
        (filename, bytes.len())
    } else {
        match validate_and_save_raster_webp(bytes, dest_dir, basename).await {
            Ok(v) => v,
            Err((true, msg)) => return Err(admin_validation_error(vec![msg])),
            Err((false, msg)) => {
                return Err(admin_error(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    &msg,
                    "fs_error",
                ));
            }
        }
    };

    let rel_path = format!("uploads/{folder}/{saved_name}");
    let url = asset_url(&admin.state.config.base_url, &rel_path);
    Ok((
        StatusCode::CREATED,
        Json(json!({
            "path": rel_path,
            "url": url,
            "name": saved_name,
            "size": saved_size,
        })),
    ))
}

#[derive(Debug, Deserialize)]
struct DeleteMediaFilePayload {
    #[serde(default)]
    folder: String,
    #[serde(default)]
    file: String,
}

async fn delete_media_file(
    admin: AdminWrite<section::Media, cap::Delete>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let payload: DeleteMediaFilePayload = parse_admin_json(&body)?;

    let folder = payload.folder.trim().to_ascii_lowercase();
    let file = payload.file.trim();
    if !is_valid_media_folder_name(&folder) || !is_safe_filename(file) {
        return Err(admin_validation_error(vec![
            "Invalid media path.".to_string(),
        ]));
    }

    let rel_path = format!("uploads/{folder}/{file}");
    if !safe_unlink_upload(
        &rel_path,
        &admin.state.config.uploads_dir,
        &[folder.as_str()],
        ADMIN_UPLOAD_IMAGE_EXTS,
    ) {
        return Err(AppError::admin_not_found("File not found."));
    }

    Ok(Json(json!({ "ok": true })))
}

async fn editor_upload(
    admin: AdminPanel,
    headers: HeaderMap,
    mut multipart: Multipart,
) -> Result<Json<Value>, AppError> {
    let mut allowed_sections: Vec<&str> = TINYMCE_SECTIONS.to_vec();
    allowed_sections.push("media");
    require_any_section_create_or_edit(&admin.ctx, &allowed_sections)?;
    require_admin_csrf(&admin.ctx, &headers)?;

    let mut file_bytes: Option<Vec<u8>> = None;
    let mut file_name = String::new();
    let mut content_type = String::new();

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(multipart_error_to_admin)?
    {
        if field.name() == Some("file") {
            file_name = field.file_name().unwrap_or("").to_string();
            content_type = field.content_type().unwrap_or("").to_ascii_lowercase();
            let b = field.bytes().await.map_err(multipart_error_to_admin)?;
            if b.len() > UPLOAD_MAX_SIZE {
                return Err(admin_error(
                    StatusCode::PAYLOAD_TOO_LARGE,
                    "Image too large (max 5 MB).",
                    "file_too_large",
                ));
            }
            file_bytes = Some(b.to_vec());
        }
    }

    let Some(bytes) = file_bytes.filter(|b| !b.is_empty()) else {
        return Err(admin_validation_error(vec![
            "No image uploaded.".to_string(),
        ]));
    };

    // TinyMCE editor upload strictly disallows SVG (raster only: JPG, PNG, WebP, GIF).
    if file_name.to_ascii_lowercase().ends_with(".svg") || content_type.contains("svg") {
        return Err(admin_validation_error(vec![
            "SVG files are not permitted in rich-text editor uploads.".to_string(),
        ]));
    }

    let dest_dir = admin.state.config.uploads_dir.join("editor");
    let basename = random_upload_basename();
    let (saved_name, _) = match validate_and_save_raster_webp(bytes, dest_dir, basename).await {
        Ok(v) => v,
        Err((true, msg)) => return Err(admin_validation_error(vec![msg])),
        Err((false, msg)) => {
            return Err(admin_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                &msg,
                "fs_error",
            ));
        }
    };

    let location = asset_url(
        &admin.state.config.base_url,
        &format!("uploads/editor/{saved_name}"),
    );
    Ok(Json(json!({ "location": location })))
}

#[cfg(test)]
mod tests {
    use super::{PAGE_SLUG_MAX_CHARS, detect_stripped_raw_markup, validate_page_slug};
    use crate::config::AppConfig;
    use crate::db::settings::SettingsCache;
    use crate::state::HostState;
    use std::collections::HashMap;

    #[test]
    fn detect_stripped_raw_markup_reports_script_style_and_form() {
        assert_eq!(
            detect_stripped_raw_markup(
                "<style>.a{}</style><script>x()</script><form></form><p>ok</p>",
                "<p>ok</p>",
            ),
            vec!["script", "style", "form"]
        );
        assert!(detect_stripped_raw_markup("<p>Hello <b>world</b></p>", "<p>Hello <b>world</b></p>").is_empty());
    }

    #[test]
    fn validate_page_slug_enforces_db_length_limit() {
        let state = HostState::for_tests(
            AppConfig::from_map(&HashMap::new()).unwrap(),
            SettingsCache::from_in_memory(HashMap::new()),
        );
        let ok_slug = "a".repeat(PAGE_SLUG_MAX_CHARS);
        assert!(validate_page_slug(&state, &ok_slug, None, "").is_none());

        let long_slug = "a".repeat(PAGE_SLUG_MAX_CHARS + 1);
        let err = validate_page_slug(&state, &long_slug, None, "").expect("overlong slug must fail");
        assert!(err.contains("100"), "unexpected error: {err}");
    }
}
