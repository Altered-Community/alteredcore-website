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
    admin_validation_error, cap, clamp_sort_order, is_safe_http_url, parse_admin_json,
    require_any_section_read, row_bool, safe_unlink_upload, section, slugify, swap_sort_order,
    validate_upload_path,
};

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

    let mut str_binds = if search.is_empty() { Vec::new() } else { vec![format!("%{search}%"); 3] };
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

    if title.is_empty() {
        errors.push("Title is required.".to_string());
    }
    if url.is_empty() || !is_safe_http_url(&url) {
        errors.push("A valid http(s) URL is required.".to_string());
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
    if name_en.is_empty() {
        errors.push("English name is required.".to_string());
    }
    if name_fr.is_empty() {
        errors.push("French name is required.".to_string());
    }
    if slug.is_empty() {
        errors.push("Slug is required.".to_string());
    }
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

    let pat = (!search.is_empty()).then(|| format!("%{search}%"));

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

    if title.is_empty() {
        errors.push("Title is required.".to_string());
    }
    if url.is_empty() || !is_safe_http_url(&url) {
        errors.push("A valid http(s) URL is required.".to_string());
    }
    if let Some(ref db_url) = deckbuilder_url {
        let probe = db_url.replace("{deck_id}", "00000000-0000-0000-0000-000000000000");
        if !is_safe_http_url(&probe) {
            errors.push("Deck editor URL must be a valid http(s) URL.".to_string());
        }
    }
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
