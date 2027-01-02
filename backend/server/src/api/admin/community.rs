use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::{Path, Query};
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{Value, json};
use sql_macros::sql;
use sqlx::Row;

use crate::auth::extractors::SessionContext;
use crate::db::Database;
use crate::error::AppError;
use crate::repositories::community::{
    builder_row_to_json, list_community_builder_sort_order,
    list_project_categories as fetch_project_categories, list_project_category_sort_order,
    list_project_sort_order, load_community_builder, load_project_category_item, load_project_item,
    project_row_to_json,
};
use crate::state::HostState;

use super::{
    ADMIN_UPLOAD_IMAGE_EXTS, AdminPanel, AdminReadDb, AdminWriteDb, MoveDirectionRequest,
    admin_validation_error, cap, clamp_sort_order, escape_like_pattern, is_safe_http_url,
    parse_admin_json, require_any_section_read, row_bool, safe_unlink_upload, section, slugify,
    swap_sort_order, validate_upload_path,
};

const PROJECT_CATEGORY_NAME_MAX_CHARS: usize = 100;
const PROJECT_CATEGORY_SLUG_MAX_CHARS: usize = 100;
const PROJECT_TITLE_MAX_CHARS: usize = 255;
const PROJECT_DESC_MAX_BYTES: usize = 65_535;
const PROJECT_URL_MAX_CHARS: usize = 500;
const PROJECT_SUBMITTED_BY_MAX_CHARS: usize = 255;
const BUILDER_TITLE_MAX_CHARS: usize = 255;
const BUILDER_DESC_MAX_CHARS: usize = 500;
const BUILDER_URL_MAX_CHARS: usize = 500;

fn validate_project_category_fields(
    name_en: &str,
    name_fr: &str,
    slug: &str,
    errors: &mut Vec<String>,
) {
    if name_en.is_empty() {
        errors.push("English name is required.".to_string());
    } else if name_en.chars().count() > PROJECT_CATEGORY_NAME_MAX_CHARS {
        errors.push(format!(
            "English name: {PROJECT_CATEGORY_NAME_MAX_CHARS} characters at most."
        ));
    }
    if name_fr.is_empty() {
        errors.push("French name is required.".to_string());
    } else if name_fr.chars().count() > PROJECT_CATEGORY_NAME_MAX_CHARS {
        errors.push(format!(
            "French name: {PROJECT_CATEGORY_NAME_MAX_CHARS} characters at most."
        ));
    }
    if slug.is_empty() {
        errors.push("Slug is required.".to_string());
    } else if slug.chars().count() > PROJECT_CATEGORY_SLUG_MAX_CHARS {
        errors.push(format!(
            "Slug: {PROJECT_CATEGORY_SLUG_MAX_CHARS} characters at most."
        ));
    }
}

struct ProjectValidationInput<'a> {
    title: &'a str,
    description: Option<&'a str>,
    url: &'a str,
    image: Option<&'a str>,
    submitted_by: Option<&'a str>,
}

fn validate_project_fields(input: &ProjectValidationInput<'_>, errors: &mut Vec<String>) {
    if input.title.is_empty() {
        errors.push("Title is required.".to_string());
    } else if input.title.chars().count() > PROJECT_TITLE_MAX_CHARS {
        errors.push(format!(
            "Title: {PROJECT_TITLE_MAX_CHARS} characters at most."
        ));
    }
    if input
        .description
        .is_some_and(|d| d.len() > PROJECT_DESC_MAX_BYTES)
    {
        errors.push(format!(
            "Description exceeds the maximum size ({PROJECT_DESC_MAX_BYTES} bytes)."
        ));
    }
    if input.url.is_empty() || !is_safe_http_url(input.url) {
        errors.push("A valid http(s) URL is required.".to_string());
    } else if input.url.chars().count() > PROJECT_URL_MAX_CHARS {
        errors.push(format!("URL: {PROJECT_URL_MAX_CHARS} characters at most."));
    }
    if input
        .image
        .is_some_and(|i| i.chars().count() > PROJECT_URL_MAX_CHARS)
    {
        errors.push(format!(
            "Image path: {PROJECT_URL_MAX_CHARS} characters at most."
        ));
    }
    if input
        .submitted_by
        .is_some_and(|s| s.chars().count() > PROJECT_SUBMITTED_BY_MAX_CHARS)
    {
        errors.push(format!(
            "Submitted by: {PROJECT_SUBMITTED_BY_MAX_CHARS} characters at most."
        ));
    }
}

struct BuilderValidationInput<'a> {
    title: &'a str,
    desc_en: Option<&'a str>,
    desc_fr: Option<&'a str>,
    url: &'a str,
    image: Option<&'a str>,
    deckbuilder_url: Option<&'a str>,
    deckbuilder_logo: Option<&'a str>,
}

fn validate_community_builder_fields(input: &BuilderValidationInput<'_>, errors: &mut Vec<String>) {
    if input.title.is_empty() {
        errors.push("Title is required.".to_string());
    } else if input.title.chars().count() > BUILDER_TITLE_MAX_CHARS {
        errors.push(format!(
            "Title: {BUILDER_TITLE_MAX_CHARS} characters at most."
        ));
    }
    if input
        .desc_en
        .is_some_and(|d| d.chars().count() > BUILDER_DESC_MAX_CHARS)
    {
        errors.push(format!(
            "English description: {BUILDER_DESC_MAX_CHARS} characters at most."
        ));
    }
    if input
        .desc_fr
        .is_some_and(|d| d.chars().count() > BUILDER_DESC_MAX_CHARS)
    {
        errors.push(format!(
            "French description: {BUILDER_DESC_MAX_CHARS} characters at most."
        ));
    }
    if input.url.is_empty() || !is_safe_http_url(input.url) {
        errors.push("A valid http(s) URL is required.".to_string());
    } else if input.url.chars().count() > BUILDER_URL_MAX_CHARS {
        errors.push(format!("URL: {BUILDER_URL_MAX_CHARS} characters at most."));
    }
    if input
        .image
        .is_some_and(|i| i.chars().count() > BUILDER_URL_MAX_CHARS)
    {
        errors.push(format!(
            "Image path: {BUILDER_URL_MAX_CHARS} characters at most."
        ));
    }
    if let Some(db_url) = input.deckbuilder_url {
        let probe = db_url.replace("{deck_id}", "00000000-0000-0000-0000-000000000000");
        if !is_safe_http_url(&probe) {
            errors.push("Deck editor URL must be a valid http(s) URL.".to_string());
        } else if db_url.chars().count() > BUILDER_URL_MAX_CHARS {
            errors.push(format!(
                "Deck editor URL: {BUILDER_URL_MAX_CHARS} characters at most."
            ));
        }
    }
    if input
        .deckbuilder_logo
        .is_some_and(|l| l.chars().count() > BUILDER_URL_MAX_CHARS)
    {
        errors.push(format!(
            "Deck editor logo path: {BUILDER_URL_MAX_CHARS} characters at most."
        ));
    }
}

pub fn router() -> Router<Arc<HostState>> {
    Router::new()
        // Projects
        .route("/api/v1/admin/projects", get(list_projects).post(create_project))
        .route(
            "/api/v1/admin/projects/{id}",
            get(get_project).put(update_project).delete(delete_project),
        )
        .route(
            "/api/v1/admin/projects/{id}/toggle-visible",
            post(toggle_project_visible),
        )
        .route(
            "/api/v1/admin/projects/{id}/toggle-approved",
            post(toggle_project_approved),
        )
        .route("/api/v1/admin/projects/{id}/move", post(move_project))
        // Project Categories
        .route(
            "/api/v1/admin/project-categories",
            get(list_project_categories).post(create_project_category),
        )
        .route(
            "/api/v1/admin/project-categories/{id}",
            get(get_project_category)
                .put(update_project_category)
                .delete(delete_project_category),
        )
        .route(
            "/api/v1/admin/project-categories/{id}/move",
            post(move_project_category),
        )
        // Community Builders
        .route(
            "/api/v1/admin/community-builders",
            get(list_community_builders).post(create_community_builder),
        )
        .route(
            "/api/v1/admin/community-builders/{id}",
            get(get_community_builder)
                .put(update_community_builder)
                .delete(delete_community_builder),
        )
        .route(
            "/api/v1/admin/community-builders/{id}/toggle-visible",
            post(toggle_community_builder_visible),
        )
        .route(
            "/api/v1/admin/community-builders/{id}/move",
            post(move_community_builder),
        )
}

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProjectsListQuery {
    q: Option<String>,
    source: Option<String>,
    status: Option<String>,
    cat: Option<String>,
    page: Option<i64>,
    page_size: Option<i64>,
}

async fn list_projects(
    admin: AdminReadDb<section::Projects>,
    Query(query): Query<ProjectsListQuery>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();

    let page_size = query.page_size.unwrap_or(20).clamp(1, 100);
    let req_page = query.page.unwrap_or(1).max(1);
    let search = query.q.as_deref().unwrap_or("").trim().to_string();
    let source = query.source.as_deref().unwrap_or("").trim().to_string();
    let status = query.status.as_deref().unwrap_or("").trim().to_string();
    let cat = query.cat.as_deref().unwrap_or("").trim().to_string();

    let mut str_binds = if search.is_empty() {
        Vec::new()
    } else {
        vec![format!("%{}%", escape_like_pattern(&search)); 3]
    };
    let by_source = source == "user" || source == "admin";
    if by_source {
        str_binds.push(source);
    }
    let cat_id_bind = cat.parse::<i64>().ok();

    macro_rules! filtered {
        ($sql:literal) => {
            db.q(sql!(
                $sql,
                search = if search.is_empty() {
                    ""
                } else {
                    " AND (p.title LIKE ? OR p.url LIKE ? OR p.submitted_by LIKE ?)"
                },
                source = if by_source { " AND p.source = ?" } else { "" },
                status = match status.as_str() {
                    "pending" => " AND p.is_approved = 0",
                    "hidden" => " AND p.is_visible = 0",
                    _ => "",
                },
                category = match cat.as_str() {
                    "none" => " AND p.category_id IS NULL",
                    _ if cat_id_bind.is_some() => " AND p.category_id = ?",
                    _ => "",
                }
            ))
        };
    }

    let count_sql = filtered!("SELECT COUNT(*) AS n FROM {projects} p WHERE 1 = 1{search}{source}{status}{category}");
    let mut count_q = sqlx::query_scalar::<_, i64>(&count_sql);
    for b in &str_binds {
        count_q = count_q.bind(b);
    }
    if let Some(cid) = cat_id_bind {
        count_q = count_q.bind(cid);
    }
    let total = count_q.fetch_one(db.pool()).await?;
    let total_pages = ((total + page_size - 1) / page_size).max(1);
    let page = req_page.min(total_pages);
    let offset = (page - 1) * page_size;

    let list_sql = filtered!(
        "SELECT p.*, c.name_en AS category_name \
         FROM {projects} p \
         LEFT JOIN {project_categories} c ON c.id = p.category_id \
         WHERE 1 = 1{search}{source}{status}{category} \
         ORDER BY p.sort_order ASC, p.created_at DESC \
         LIMIT ? OFFSET ?"
    );
    let mut list_q = sqlx::query(&list_sql);
    for b in &str_binds {
        list_q = list_q.bind(b);
    }
    if let Some(cid) = cat_id_bind {
        list_q = list_q.bind(cid);
    }
    let rows = list_q
        .bind(page_size)
        .bind(offset)
        .fetch_all(db.pool())
        .await?;
    let pending_sql = db.q(sql!("SELECT COUNT(*) AS n FROM {projects} WHERE is_approved = 0"));
    let pending_count = sqlx::query_scalar::<_, i64>(&pending_sql)
        .fetch_one(db.pool())
        .await
        .unwrap_or(0);

    let items: Vec<Value> = rows.iter().map(project_row_to_json).collect();
    Ok(Json(json!({
        "items": items,
        "total": total,
        "page": page,
        "pageSize": page_size,
        "totalPages": total_pages,
        "pendingCount": pending_count,
    })))
}

async fn get_project(
    admin: AdminReadDb<section::Projects>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let Some(item) = load_project_item(admin.db(), id).await? else {
        return Err(AppError::admin_not_found("Project not found."));
    };
    Ok(Json(json!({ "item": item })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProjectWritePayload {
    #[serde(default)]
    category_id: Option<i64>,
    #[serde(default)]
    title: String,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    url: String,
    #[serde(default)]
    image: Option<String>,
    #[serde(default)]
    submitted_by: Option<String>,
    #[serde(default)]
    source: String,
    #[serde(default)]
    is_approved: bool,
    #[serde(default)]
    is_visible: bool,
    #[serde(default)]
    sort_order: i32,
}

async fn save_project_impl(
    state: &HostState,
    ctx: &SessionContext,
    db: &Database,
    id: Option<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    let payload: ProjectWritePayload = parse_admin_json(&body)?;

    let old_image: Option<String> = if let Some(pid) = id {
        let sql = db.q(sql!("SELECT image FROM {projects} WHERE id = ? LIMIT 1"));
        let Some(r) = sqlx::query(&sql)
            .bind(pid)
            .fetch_optional(db.pool())
            .await?
        else {
            return Err(AppError::admin_not_found("Project not found."));
        };
        r.try_get::<Option<String>, _>("image").ok().flatten()
    } else {
        None
    };

    let mut errors = Vec::new();
    let raw_image = payload.image.as_deref().unwrap_or("").trim();
    let new_image = if !raw_image.is_empty() {
        match validate_upload_path(
            raw_image,
            &state.config.uploads_dir,
            &["projects"],
            ADMIN_UPLOAD_IMAGE_EXTS,
            true,
        ) {
            Some(v) => Some(v),
            None => {
                errors.push("Invalid image path.".to_string());
                None
            }
        }
    } else if old_image.as_deref().is_some_and(|s| !s.is_empty())
        && !ctx.admin.can_delete("projects")
    {
        old_image
    } else {
        None
    };

    let title = payload.title.trim().to_string();
    let description = payload
        .description
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let url = payload.url.trim().to_string();
    let submitted_by = payload
        .submitted_by
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let source = if payload.source == "user" {
        "user"
    } else {
        "admin"
    };
    let is_approved = ctx.admin.can_publish("projects") && payload.is_approved;
    let is_visible = payload.is_visible;
    let sort_order = clamp_sort_order(payload.sort_order);

    validate_project_fields(
        &ProjectValidationInput {
            title: &title,
            description: description.as_deref(),
            url: &url,
            image: new_image.as_deref(),
            submitted_by: submitted_by.as_deref(),
        },
        &mut errors,
    );
    if let Some(cat_id) = payload.category_id
        && (cat_id <= 0 || load_project_category_item(db, cat_id).await?.is_none())
    {
        errors.push("Selected category does not exist.".to_string());
    }
    if !errors.is_empty() {
        return Err(admin_validation_error(errors));
    }

    let saved_id = if let Some(pid) = id {
        let sql = db.q(sql!(
            "UPDATE {projects} \
             SET category_id = ?, title = ?, description = ?, url = ?, image = ?, \
                 submitted_by = ?, source = ?, is_approved = ?, is_visible = ?, sort_order = ? \
             WHERE id = ?"
        ));
        sqlx::query(&sql)
            .bind(payload.category_id)
            .bind(&title)
            .bind(&description)
            .bind(&url)
            .bind(&new_image)
            .bind(&submitted_by)
            .bind(source)
            .bind(i8::from(is_approved))
            .bind(i8::from(is_visible))
            .bind(sort_order)
            .bind(pid)
            .execute(db.pool())
            .await?;
        pid
    } else {
        let sql = db.q(sql!(
            "INSERT INTO {projects} \
             (category_id, title, description, url, image, submitted_by, source, is_approved, is_visible, sort_order) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ));
        sqlx::query(&sql)
            .bind(payload.category_id)
            .bind(&title)
            .bind(&description)
            .bind(&url)
            .bind(&new_image)
            .bind(&submitted_by)
            .bind(source)
            .bind(i8::from(is_approved))
            .bind(i8::from(is_visible))
            .bind(sort_order)
            .execute(db.pool())
            .await?
            .last_insert_id() as i64
    };

    let item = load_project_item(db, saved_id)
        .await?
        .unwrap_or_else(|| json!({ "id": saved_id }));
    let status = if id.is_some() {
        StatusCode::OK
    } else {
        StatusCode::CREATED
    };
    Ok((status, Json(json!({ "item": item }))))
}

async fn create_project(
    admin: AdminWriteDb<section::Projects, cap::Create>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_project_impl(&admin.state, &admin.ctx, admin.db(), None, body).await
}

async fn update_project(
    admin: AdminWriteDb<section::Projects, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_project_impl(&admin.state, &admin.ctx, admin.db(), Some(id), body).await
}

async fn toggle_project_visible(
    admin: AdminWriteDb<section::Projects, cap::Publish>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let upd = db.q(sql!("UPDATE {projects} SET is_visible = 1 - is_visible WHERE id = ?"));
    let res = sqlx::query(&upd).bind(id).execute(db.pool()).await?;
    if res.rows_affected() == 0 {
        return Err(AppError::admin_not_found("Project not found."));
    }
    let sel = db.q(sql!("SELECT is_visible FROM {projects} WHERE id = ?"));
    let vis = sqlx::query_scalar::<_, i8>(&sel)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
        .unwrap_or(0)
        != 0;
    Ok(Json(json!({ "id": id, "isVisible": vis })))
}

async fn toggle_project_approved(
    admin: AdminWriteDb<section::Projects, cap::Publish>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    // Evaluate is_visible BEFORE flipping is_approved (MySQL evaluates SET left-to-right, ADM-019).
    let upd = db.q(sql!(
        "UPDATE {projects} \
         SET is_visible = CASE WHEN is_approved = 0 THEN 1 ELSE is_visible END, \
             is_approved = 1 - is_approved \
         WHERE id = ?"
    ));
    let res = sqlx::query(&upd).bind(id).execute(db.pool()).await?;
    if res.rows_affected() == 0 {
        return Err(AppError::admin_not_found("Project not found."));
    }
    let sel = db.q(sql!("SELECT is_approved, is_visible FROM {projects} WHERE id = ?"));
    let (approved, visible) = sqlx::query(&sel)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
        .map(|r| (row_bool(&r, "is_approved"), row_bool(&r, "is_visible")))
        .unwrap_or((false, false));
    Ok(Json(json!({
        "id": id,
        "isApproved": approved,
        "isVisible": visible,
    })))
}

async fn move_project(
    admin: AdminWriteDb<section::Projects, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let req: MoveDirectionRequest = parse_admin_json(&body)?;
    let is_up = req.is_up()?;

    let list = list_project_sort_order(db).await?;
    let upd = db.q(sql!("UPDATE {projects} SET sort_order = ? WHERE id = ?"));
    swap_sort_order(db, &upd, &list, id, is_up).await?;
    Ok(Json(json!({ "ok": true })))
}

async fn delete_project(
    admin: AdminWriteDb<section::Projects, cap::Delete>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();

    let sel = db.q(sql!("SELECT image FROM {projects} WHERE id = ? LIMIT 1"));
    let Some(r) = sqlx::query(&sel)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
    else {
        return Err(AppError::admin_not_found("Project not found."));
    };
    let img: Option<String> = r.try_get::<Option<String>, _>("image").ok().flatten();
    if let Some(ref rel) = img
        && !rel.is_empty()
    {
        safe_unlink_upload(
            rel,
            &admin.state.config.uploads_dir,
            &["projects"],
            ADMIN_UPLOAD_IMAGE_EXTS,
        );
    }

    let del = db.q(sql!("DELETE FROM {projects} WHERE id = ?"));
    sqlx::query(&del).bind(id).execute(db.pool()).await?;
    Ok(Json(json!({ "ok": true })))
}

// ---------------------------------------------------------------------------
// Project Categories
// ---------------------------------------------------------------------------

async fn list_project_categories(admin: AdminPanel) -> Result<Json<Value>, AppError> {
    require_any_section_read(&admin.ctx, &["project-categories", "projects"])?;
    let items = fetch_project_categories(admin.db()?).await?;
    Ok(Json(json!({ "items": items })))
}

async fn get_project_category(
    admin: AdminReadDb<section::ProjectCategories>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let Some(item) = load_project_category_item(admin.db(), id).await? else {
        return Err(AppError::admin_not_found("Project category not found."));
    };
    Ok(Json(json!({ "item": item })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProjectCategoryWritePayload {
    #[serde(default)]
    name_en: String,
    #[serde(default)]
    name_fr: String,
    #[serde(default)]
    slug: String,
    #[serde(default)]
    is_hidden: bool,
}

async fn save_project_category_impl(
    db: &Database,
    id: Option<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    let payload: ProjectCategoryWritePayload = parse_admin_json(&body)?;

    let name_en = payload.name_en.trim().to_string();
    let name_fr = payload.name_fr.trim().to_string();
    let slug = if payload.slug.trim().is_empty() {
        slugify(&name_en)
    } else {
        slugify(payload.slug.trim())
    };
    let mut errors = Vec::new();
    validate_project_category_fields(&name_en, &name_fr, &slug, &mut errors);
    if !errors.is_empty() {
        return Err(admin_validation_error(errors));
    }

    let dup_sql = db.q(sql!("SELECT id FROM {project_categories} WHERE slug = ? AND id != ? LIMIT 1"));
    if sqlx::query(&dup_sql)
        .bind(&slug)
        .bind(id.unwrap_or(0))
        .fetch_optional(db.pool())
        .await?
        .is_some()
    {
        return Err(AppError::conflict(
            "This slug is already in use.",
            "duplicate_slug",
        ));
    }

    let saved_id = if let Some(cid) = id {
        let sql = db.q(sql!(
            "UPDATE {project_categories} SET name_en = ?, name_fr = ?, slug = ?, is_hidden = ? WHERE id = ?"
        ));
        sqlx::query(&sql)
            .bind(&name_en)
            .bind(&name_fr)
            .bind(&slug)
            .bind(i8::from(payload.is_hidden))
            .bind(cid)
            .execute(db.pool())
            .await?;
        cid
    } else {
        let sql = db.q(sql!(
            "INSERT INTO {project_categories} (name_en, name_fr, slug, is_hidden) VALUES (?, ?, ?, ?)"
        ));
        sqlx::query(&sql)
            .bind(&name_en)
            .bind(&name_fr)
            .bind(&slug)
            .bind(i8::from(payload.is_hidden))
            .execute(db.pool())
            .await?
            .last_insert_id() as i64
    };

    let Some(item) = load_project_category_item(db, saved_id).await? else {
        return Err(AppError::admin_not_found("Project category not found."));
    };
    let status = if id.is_some() {
        StatusCode::OK
    } else {
        StatusCode::CREATED
    };
    Ok((status, Json(json!({ "item": item }))))
}

async fn create_project_category(
    admin: AdminWriteDb<section::ProjectCategories, cap::Create>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_project_category_impl(admin.db(), None, body).await
}

async fn update_project_category(
    admin: AdminWriteDb<section::ProjectCategories, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_project_category_impl(admin.db(), Some(id), body).await
}

async fn move_project_category(
    admin: AdminWriteDb<section::ProjectCategories, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let req: MoveDirectionRequest = parse_admin_json(&body)?;
    let is_up = req.is_up()?;

    let list = list_project_category_sort_order(db).await?;
    let upd = db.q(sql!("UPDATE {project_categories} SET sort_order = ? WHERE id = ?"));
    swap_sort_order(db, &upd, &list, id, is_up).await?;
    Ok(Json(json!({ "ok": true })))
}

async fn delete_project_category(
    admin: AdminWriteDb<section::ProjectCategories, cap::Delete>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let del = db.q(sql!("DELETE FROM {project_categories} WHERE id = ?"));
    let res = sqlx::query(&del).bind(id).execute(db.pool()).await?;
    if res.rows_affected() == 0 {
        return Err(AppError::admin_not_found("Project category not found."));
    }
    Ok(Json(json!({ "ok": true })))
}

// ---------------------------------------------------------------------------
// Community Builders
// ---------------------------------------------------------------------------

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BuildersListQuery {
    q: Option<String>,
    page: Option<i64>,
    page_size: Option<i64>,
}

async fn list_community_builders(
    admin: AdminReadDb<section::CommunityBuilders>,
    Query(query): Query<BuildersListQuery>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();

    let page_size = query.page_size.unwrap_or(20).clamp(1, 100);
    let req_page = query.page.unwrap_or(1).max(1);
    let search = query.q.as_deref().unwrap_or("").trim().to_string();

    let pat = (!search.is_empty()).then(|| format!("%{}%", escape_like_pattern(&search)));

    let count_sql = db.q(sql!(
        "SELECT COUNT(*) AS n FROM {community_builders} {filter}",
        filter = if pat.is_some() { "WHERE (title LIKE ? OR url LIKE ?)" } else { "" },
    ));
    let mut count_q = sqlx::query_scalar::<_, i64>(&count_sql);
    if let Some(ref p) = pat {
        count_q = count_q.bind(p).bind(p);
    }
    let total = count_q.fetch_one(db.pool()).await?;
    let total_pages = ((total + page_size - 1) / page_size).max(1);
    let page = req_page.min(total_pages);
    let offset = (page - 1) * page_size;

    let list_sql = db.q(sql!(
        "SELECT * FROM {community_builders} {filter} \
         ORDER BY sort_order ASC, created_at DESC LIMIT ? OFFSET ?",
        filter = if pat.is_some() { "WHERE (title LIKE ? OR url LIKE ?)" } else { "" },
    ));
    let mut list_q = sqlx::query(&list_sql);
    if let Some(ref p) = pat {
        list_q = list_q.bind(p).bind(p);
    }
    let rows = list_q
        .bind(page_size)
        .bind(offset)
        .fetch_all(db.pool())
        .await?;

    let settings = admin.state.settings.all().await;
    let policy = admin.state.features().evaluate(
        &settings,
        admin.ctx.admin.can_view_admin_panel_effective(),
        &admin.state.config.base_url,
        &admin.ctx.meta.host,
    );
    let feature_active = policy.is_core_admin_section_active("community-builders");

    let items: Vec<Value> = rows.iter().map(builder_row_to_json).collect();
    Ok(Json(json!({
        "items": items,
        "total": total,
        "page": page,
        "pageSize": page_size,
        "totalPages": total_pages,
        "featureActive": feature_active,
    })))
}

async fn get_community_builder(
    admin: AdminReadDb<section::CommunityBuilders>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let Some(item) = load_community_builder(admin.db(), id).await? else {
        return Err(AppError::admin_not_found("Entry not found."));
    };
    Ok(Json(json!({ "item": item })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BuilderWritePayload {
    #[serde(default)]
    title: String,
    #[serde(default)]
    desc_en: Option<String>,
    #[serde(default)]
    desc_fr: Option<String>,
    #[serde(default)]
    url: String,
    #[serde(default)]
    image: Option<String>,
    #[serde(default)]
    deckbuilder_url: Option<String>,
    #[serde(default)]
    deckbuilder_logo: Option<String>,
    #[serde(default)]
    deckbuilder_enabled: bool,
    #[serde(default)]
    is_visible: bool,
    #[serde(default)]
    sort_order: i32,
}

async fn save_community_builder_impl(
    state: &HostState,
    ctx: &SessionContext,
    db: &Database,
    id: Option<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    let payload: BuilderWritePayload = parse_admin_json(&body)?;

    let existing: Option<(Option<String>, Option<String>)> = if let Some(bid) = id {
        let sql = db.q(sql!("SELECT image, deckbuilder_logo FROM {community_builders} WHERE id = ? LIMIT 1"));
        let Some(r) = sqlx::query(&sql)
            .bind(bid)
            .fetch_optional(db.pool())
            .await?
        else {
            return Err(AppError::admin_not_found("Entry not found."));
        };
        Some((
            r.try_get::<Option<String>, _>("image").ok().flatten(),
            r.try_get::<Option<String>, _>("deckbuilder_logo")
                .ok()
                .flatten(),
        ))
    } else {
        None
    };

    let mut errors = Vec::new();
    let old_img = existing.as_ref().and_then(|(i, _)| i.clone());
    let old_logo = existing.as_ref().and_then(|(_, l)| l.clone());
    let can_del = ctx.admin.can_delete("community-builders");

    let raw_img = payload.image.as_deref().unwrap_or("").trim();
    let new_image = if !raw_img.is_empty() {
        match validate_upload_path(
            raw_img,
            &state.config.uploads_dir,
            &["community-builders"],
            ADMIN_UPLOAD_IMAGE_EXTS,
            true,
        ) {
            Some(v) => Some(v),
            None => {
                errors.push("Invalid image path.".to_string());
                None
            }
        }
    } else if old_img.as_deref().is_some_and(|s| !s.is_empty()) && !can_del {
        old_img
    } else {
        None
    };

    let raw_logo = payload.deckbuilder_logo.as_deref().unwrap_or("").trim();
    let new_logo = if !raw_logo.is_empty() {
        match validate_upload_path(
            raw_logo,
            &state.config.uploads_dir,
            &["community-builders"],
            ADMIN_UPLOAD_IMAGE_EXTS,
            true,
        ) {
            Some(v) => Some(v),
            None => {
                errors.push("Invalid deckbuilder logo path.".to_string());
                None
            }
        }
    } else if old_logo.as_deref().is_some_and(|s| !s.is_empty()) && !can_del {
        old_logo
    } else {
        None
    };

    let title = payload.title.trim().to_string();
    let desc_en = payload
        .desc_en
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let desc_fr = payload
        .desc_fr
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let url = payload.url.trim().to_string();
    let deckbuilder_url = payload
        .deckbuilder_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let is_visible = ctx.admin.can_publish("community-builders") && payload.is_visible;
    let sort_order = clamp_sort_order(payload.sort_order);

    validate_community_builder_fields(
        &BuilderValidationInput {
            title: &title,
            desc_en: desc_en.as_deref(),
            desc_fr: desc_fr.as_deref(),
            url: &url,
            image: new_image.as_deref(),
            deckbuilder_url: deckbuilder_url.as_deref(),
            deckbuilder_logo: new_logo.as_deref(),
        },
        &mut errors,
    );
    if !errors.is_empty() {
        return Err(admin_validation_error(errors));
    }

    let saved_id = if let Some(bid) = id {
        let sql = db.q(sql!(
            "UPDATE {community_builders} \
             SET title = ?, desc_en = ?, desc_fr = ?, url = ?, image = ?, \
                 deckbuilder_url = ?, deckbuilder_logo = ?, deckbuilder_enabled = ?, \
                 is_visible = ?, sort_order = ? \
             WHERE id = ?"
        ));
        sqlx::query(&sql)
            .bind(&title)
            .bind(&desc_en)
            .bind(&desc_fr)
            .bind(&url)
            .bind(&new_image)
            .bind(&deckbuilder_url)
            .bind(&new_logo)
            .bind(i8::from(payload.deckbuilder_enabled))
            .bind(i8::from(is_visible))
            .bind(sort_order)
            .bind(bid)
            .execute(db.pool())
            .await?;
        bid
    } else {
        let sql = db.q(sql!(
            "INSERT INTO {community_builders} \
             (title, desc_en, desc_fr, url, image, deckbuilder_url, deckbuilder_logo, \
              deckbuilder_enabled, is_visible, sort_order) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ));
        sqlx::query(&sql)
            .bind(&title)
            .bind(&desc_en)
            .bind(&desc_fr)
            .bind(&url)
            .bind(&new_image)
            .bind(&deckbuilder_url)
            .bind(&new_logo)
            .bind(i8::from(payload.deckbuilder_enabled))
            .bind(i8::from(is_visible))
            .bind(sort_order)
            .execute(db.pool())
            .await?
            .last_insert_id() as i64
    };

    let item = load_community_builder(db, saved_id)
        .await?
        .unwrap_or_else(|| json!({ "id": saved_id }));
    let status = if id.is_some() {
        StatusCode::OK
    } else {
        StatusCode::CREATED
    };
    Ok((status, Json(json!({ "item": item }))))
}

async fn create_community_builder(
    admin: AdminWriteDb<section::CommunityBuilders, cap::Create>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_community_builder_impl(&admin.state, &admin.ctx, admin.db(), None, body).await
}

async fn update_community_builder(
    admin: AdminWriteDb<section::CommunityBuilders, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_community_builder_impl(&admin.state, &admin.ctx, admin.db(), Some(id), body).await
}

async fn toggle_community_builder_visible(
    admin: AdminWriteDb<section::CommunityBuilders, cap::Publish>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let upd = db.q(sql!("UPDATE {community_builders} SET is_visible = 1 - is_visible WHERE id = ?"));
    let res = sqlx::query(&upd).bind(id).execute(db.pool()).await?;
    if res.rows_affected() == 0 {
        return Err(AppError::admin_not_found("Entry not found."));
    }
    let sel = db.q(sql!("SELECT is_visible FROM {community_builders} WHERE id = ?"));
    let vis = sqlx::query_scalar::<_, i8>(&sel)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
        .unwrap_or(0)
        != 0;
    Ok(Json(json!({ "id": id, "isVisible": vis })))
}

async fn move_community_builder(
    admin: AdminWriteDb<section::CommunityBuilders, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let req: MoveDirectionRequest = parse_admin_json(&body)?;
    let is_up = req.is_up()?;

    let list = list_community_builder_sort_order(db).await?;
    let upd = db.q(sql!("UPDATE {community_builders} SET sort_order = ? WHERE id = ?"));
    swap_sort_order(db, &upd, &list, id, is_up).await?;
    Ok(Json(json!({ "ok": true })))
}

async fn delete_community_builder(
    admin: AdminWriteDb<section::CommunityBuilders, cap::Delete>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let sel = db.q(sql!("SELECT image FROM {community_builders} WHERE id = ? LIMIT 1"));
    let Some(r) = sqlx::query(&sel)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
    else {
        return Err(AppError::admin_not_found("Entry not found."));
    };
    let img: Option<String> = r.try_get::<Option<String>, _>("image").ok().flatten();
    if let Some(ref rel) = img
        && !rel.is_empty()
    {
        safe_unlink_upload(
            rel,
            &admin.state.config.uploads_dir,
            &["community-builders"],
            ADMIN_UPLOAD_IMAGE_EXTS,
        );
    }
    let del = db.q(sql!("DELETE FROM {community_builders} WHERE id = ?"));
    sqlx::query(&del).bind(id).execute(db.pool()).await?;
    Ok(Json(json!({ "ok": true })))
}

#[cfg(test)]
mod tests {
    use super::{
        BUILDER_DESC_MAX_CHARS, BUILDER_TITLE_MAX_CHARS, BUILDER_URL_MAX_CHARS,
        BuilderValidationInput, PROJECT_CATEGORY_NAME_MAX_CHARS, PROJECT_CATEGORY_SLUG_MAX_CHARS,
        PROJECT_DESC_MAX_BYTES, PROJECT_SUBMITTED_BY_MAX_CHARS, PROJECT_TITLE_MAX_CHARS,
        PROJECT_URL_MAX_CHARS, ProjectValidationInput, escape_like_pattern,
        validate_community_builder_fields, validate_project_category_fields,
        validate_project_fields,
    };

    #[test]
    fn validate_project_category_fields_enforces_column_limits() {
        let ok_name = "P".repeat(PROJECT_CATEGORY_NAME_MAX_CHARS);
        let ok_slug = "p".repeat(PROJECT_CATEGORY_SLUG_MAX_CHARS);
        let mut ok_errs = Vec::new();
        validate_project_category_fields(&ok_name, &ok_name, &ok_slug, &mut ok_errs);
        assert!(ok_errs.is_empty(), "expected no errors, got {ok_errs:?}");

        let long_name = "P".repeat(PROJECT_CATEGORY_NAME_MAX_CHARS + 1);
        let long_slug = "p".repeat(PROJECT_CATEGORY_SLUG_MAX_CHARS + 1);
        let mut errs = Vec::new();
        validate_project_category_fields(&long_name, &long_name, &long_slug, &mut errs);
        assert_eq!(errs.len(), 3, "expected 3 length errors, got {errs:?}");
    }

    #[test]
    fn validate_project_fields_enforces_column_limits() {
        let ok_title = "T".repeat(PROJECT_TITLE_MAX_CHARS);
        let ok_url = format!("https://altered.re/{}", "a".repeat(PROJECT_URL_MAX_CHARS - 19));
        let ok_sub = "S".repeat(PROJECT_SUBMITTED_BY_MAX_CHARS);
        let mut ok_errs = Vec::new();
        validate_project_fields(
            &ProjectValidationInput {
                title: &ok_title,
                description: Some("desc"),
                url: &ok_url,
                image: Some("uploads/projects/p.webp"),
                submitted_by: Some(&ok_sub),
            },
            &mut ok_errs,
        );
        assert!(ok_errs.is_empty(), "expected no errors, got {ok_errs:?}");

        let long_title = "T".repeat(PROJECT_TITLE_MAX_CHARS + 1);
        let long_desc = "x".repeat(PROJECT_DESC_MAX_BYTES + 1);
        let long_url = format!("https://altered.re/{}", "a".repeat(PROJECT_URL_MAX_CHARS));
        let long_img = format!("uploads/projects/{}", "a".repeat(PROJECT_URL_MAX_CHARS));
        let long_sub = "S".repeat(PROJECT_SUBMITTED_BY_MAX_CHARS + 1);
        let mut errs = Vec::new();
        validate_project_fields(
            &ProjectValidationInput {
                title: &long_title,
                description: Some(&long_desc),
                url: &long_url,
                image: Some(&long_img),
                submitted_by: Some(&long_sub),
            },
            &mut errs,
        );
        assert_eq!(errs.len(), 5, "expected 5 length errors, got {errs:?}");
    }

    #[test]
    fn validate_community_builder_fields_enforces_column_limits() {
        let ok_title = "B".repeat(BUILDER_TITLE_MAX_CHARS);
        let ok_desc = "D".repeat(BUILDER_DESC_MAX_CHARS);
        let ok_url = format!("https://altered.re/{}", "a".repeat(BUILDER_URL_MAX_CHARS - 19));
        let mut ok_errs = Vec::new();
        validate_community_builder_fields(
            &BuilderValidationInput {
                title: &ok_title,
                desc_en: Some(&ok_desc),
                desc_fr: Some(&ok_desc),
                url: &ok_url,
                image: Some("uploads/community-builders/a.webp"),
                deckbuilder_url: Some("https://builder.example/deck/{deck_id}"),
                deckbuilder_logo: Some("uploads/community-builders/logo.webp"),
            },
            &mut ok_errs,
        );
        assert!(ok_errs.is_empty(), "expected no errors, got {ok_errs:?}");

        let long_title = "B".repeat(BUILDER_TITLE_MAX_CHARS + 1);
        let long_desc = "D".repeat(BUILDER_DESC_MAX_CHARS + 1);
        let long_url = format!("https://altered.re/{}", "a".repeat(BUILDER_URL_MAX_CHARS));
        let long_img = format!("uploads/community-builders/{}", "a".repeat(BUILDER_URL_MAX_CHARS));
        let long_db_url = format!("https://builder.example/{}/{{deck_id}}", "a".repeat(BUILDER_URL_MAX_CHARS));
        let mut errs = Vec::new();
        validate_community_builder_fields(
            &BuilderValidationInput {
                title: &long_title,
                desc_en: Some(&long_desc),
                desc_fr: Some(&long_desc),
                url: &long_url,
                image: Some(&long_img),
                deckbuilder_url: Some(&long_db_url),
                deckbuilder_logo: Some(&long_img),
            },
            &mut errs,
        );
        assert_eq!(errs.len(), 7, "expected 7 length errors, got {errs:?}");
    }

    #[test]
    fn escape_like_pattern_neutralizes_wildcards_for_community_search() {
        assert_eq!(escape_like_pattern("%"), "\\%");
        assert_eq!(escape_like_pattern("_"), "\\_");
        assert_eq!(escape_like_pattern("100%_test\\x"), "100\\%\\_test\\\\x");
    }
}
