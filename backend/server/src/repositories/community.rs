use serde_json::{Value, json};
use sql_macros::sql;
use sqlx::Row;
use sqlx::mysql::MySqlRow;

use crate::db::Database;
use crate::repositories::{fetch_sort_order_list, row_bool, row_datetime_opt, row_i64, row_opt_i64};

/// Convert a project DB row (joined with `category_name`) to API JSON.
pub fn project_row_to_json(r: &MySqlRow) -> Value {
    json!({
        "id": row_i64(r, "id"),
        "categoryId": row_opt_i64(r, "category_id"),
        "categoryName": r.try_get::<Option<String>, _>("category_name").ok().flatten(),
        "title": r.try_get::<String, _>("title").unwrap_or_default(),
        "description": r.try_get::<Option<String>, _>("description").ok().flatten(),
        "url": r.try_get::<String, _>("url").unwrap_or_default(),
        "image": r.try_get::<Option<String>, _>("image").ok().flatten(),
        "submittedBy": r.try_get::<Option<String>, _>("submitted_by").ok().flatten(),
        "source": r.try_get::<String, _>("source").unwrap_or_else(|_| "admin".into()),
        "isApproved": row_bool(r, "is_approved"),
        "isVisible": row_bool(r, "is_visible"),
        "sortOrder": row_i64(r, "sort_order"),
        "createdAt": row_datetime_opt(r, "created_at"),
    })
}

pub async fn load_project_item(db: &Database, id: i64) -> Result<Option<Value>, sqlx::Error> {
    let sql = db.q(sql!(
        "SELECT p.*, c.name_en AS category_name \
         FROM {projects} p \
         LEFT JOIN {project_categories} c ON c.id = p.category_id \
         WHERE p.id = ? LIMIT 1"
    ));
    Ok(sqlx::query(&sql)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
        .as_ref()
        .map(project_row_to_json))
}

pub async fn list_project_sort_order(db: &Database) -> Result<Vec<(i64, i64)>, sqlx::Error> {
    let sql = db.q(sql!("SELECT id, sort_order FROM {projects} ORDER BY sort_order ASC, created_at DESC"));
    fetch_sort_order_list(db, &sql).await
}

fn project_category_row_to_json(r: &MySqlRow) -> Value {
    json!({
        "id": row_i64(r, "id"),
        "nameEn": r.try_get::<String, _>("name_en").unwrap_or_default(),
        "nameFr": r.try_get::<String, _>("name_fr").unwrap_or_default(),
        "slug": r.try_get::<String, _>("slug").unwrap_or_default(),
        "isHidden": row_bool(r, "is_hidden"),
        "sortOrder": row_i64(r, "sort_order"),
        "projectCount": row_i64(r, "project_count"),
    })
}

pub async fn list_project_categories(db: &Database) -> Result<Vec<Value>, sqlx::Error> {
    let sql = db.q(sql!(
        "SELECT c.id, c.name_en, c.name_fr, c.slug, c.is_hidden, c.sort_order, \
                COUNT(p.id) AS project_count \
         FROM {project_categories} c \
         LEFT JOIN {projects} p ON p.category_id = c.id \
         GROUP BY c.id \
         ORDER BY c.sort_order, c.name_en"
    ));
    let rows = sqlx::query(&sql).fetch_all(db.pool()).await?;
    Ok(rows.iter().map(project_category_row_to_json).collect())
}

pub async fn load_project_category_item(
    db: &Database,
    id: i64,
) -> Result<Option<Value>, sqlx::Error> {
    let sql = db.q(sql!(
        "SELECT c.id, c.name_en, c.name_fr, c.slug, c.is_hidden, c.sort_order, \
                COUNT(p.id) AS project_count \
         FROM {project_categories} c \
         LEFT JOIN {projects} p ON p.category_id = c.id \
         WHERE c.id = ? GROUP BY c.id"
    ));
    Ok(sqlx::query(&sql)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
        .as_ref()
        .map(project_category_row_to_json))
}

pub async fn list_project_category_sort_order(
    db: &Database,
) -> Result<Vec<(i64, i64)>, sqlx::Error> {
    let sql =
        db.q(sql!("SELECT id, sort_order FROM {project_categories} ORDER BY sort_order, name_en, id"));
    fetch_sort_order_list(db, &sql).await
}

/// Convert a community builder DB row into API JSON.
pub fn builder_row_to_json(r: &MySqlRow) -> Value {
    json!({
        "id": row_i64(r, "id"),
        "title": r.try_get::<String, _>("title").unwrap_or_default(),
        "descEn": r.try_get::<Option<String>, _>("desc_en").ok().flatten(),
        "descFr": r.try_get::<Option<String>, _>("desc_fr").ok().flatten(),
        "url": r.try_get::<String, _>("url").unwrap_or_default(),
        "image": r.try_get::<Option<String>, _>("image").ok().flatten(),
        "deckbuilderUrl": r.try_get::<Option<String>, _>("deckbuilder_url").ok().flatten(),
        "deckbuilderLogo": r.try_get::<Option<String>, _>("deckbuilder_logo").ok().flatten(),
        "deckbuilderEnabled": row_bool(r, "deckbuilder_enabled"),
        "isVisible": row_bool(r, "is_visible"),
        "sortOrder": row_i64(r, "sort_order"),
        "createdAt": row_datetime_opt(r, "created_at"),
    })
}

pub async fn load_community_builder(db: &Database, id: i64) -> Result<Option<Value>, sqlx::Error> {
    let sql = db.q(sql!("SELECT * FROM {community_builders} WHERE id = ? LIMIT 1"));
    Ok(sqlx::query(&sql)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
        .as_ref()
        .map(builder_row_to_json))
}

pub async fn list_community_builder_sort_order(
    db: &Database,
) -> Result<Vec<(i64, i64)>, sqlx::Error> {
    let sql = db.q(sql!(
        "SELECT id, sort_order FROM {community_builders} ORDER BY sort_order ASC, created_at DESC"
    ));
    fetch_sort_order_list(db, &sql).await
}
