use serde_json::{Value, json};
use sql_macros::sql;
use sqlx::Row;

use crate::db::Database;
use crate::repositories::{row_bool, row_i64};

/// Load a single CMS page detail JSON object by ID, decorating `isCoreSpa` via caller predicate.
pub async fn load_page_detail(
    db: &Database,
    id: i64,
    is_core_spa: fn(&str) -> bool,
) -> Result<Option<Value>, sqlx::Error> {
    let sql = db.q(sql!(
        "SELECT id, slug, type, title_en, title_fr, content_en, content_fr, is_visible, sort_order \
         FROM {pages} WHERE id = ? LIMIT 1"
    ));
    let Some(r) = sqlx::query(&sql).bind(id).fetch_optional(db.pool()).await? else {
        return Ok(None);
    };
    let slug: String = r.try_get("slug").unwrap_or_default();
    let slug_lower = slug.to_ascii_lowercase();
    Ok(Some(json!({
        "id": row_i64(&r, "id"),
        "slug": slug,
        "type": r.try_get::<String, _>("type").unwrap_or_else(|_| "content".into()),
        "titleEn": r.try_get::<String, _>("title_en").unwrap_or_default(),
        "titleFr": r.try_get::<String, _>("title_fr").unwrap_or_default(),
        "contentEn": r.try_get::<Option<String>, _>("content_en").ok().flatten().unwrap_or_default(),
        "contentFr": r.try_get::<Option<String>, _>("content_fr").ok().flatten().unwrap_or_default(),
        "isVisible": row_bool(&r, "is_visible"),
        "sortOrder": row_i64(&r, "sort_order"),
        "isCoreSpa": is_core_spa(&slug_lower),
    })))
}

/// Check if a CMS page slug already exists (optionally excluding `exclude_id`).
pub async fn page_slug_exists(
    db: &Database,
    slug: &str,
    exclude_id: Option<i64>,
) -> Result<bool, sqlx::Error> {
    let row = if let Some(eid) = exclude_id {
        let sql = db.q(sql!("SELECT id FROM {pages} WHERE slug = ? AND id != ? LIMIT 1"));
        sqlx::query_scalar::<_, i64>(&sql)
            .bind(slug)
            .bind(eid)
            .fetch_optional(db.pool())
            .await?
    } else {
        let sql = db.q(sql!("SELECT id FROM {pages} WHERE slug = ? LIMIT 1"));
        sqlx::query_scalar::<_, i64>(&sql)
            .bind(slug)
            .fetch_optional(db.pool())
            .await?
    };
    Ok(row.is_some())
}
