use serde_json::{Value, json};
use sql_macros::sql;
use sqlx::Row;
use sqlx::mysql::MySqlRow;

use crate::db::Database;
use crate::repositories::{fetch_sort_order_list, row_bool, row_datetime_opt, row_i64, row_opt_i64};

/// Load a single news article detail JSON object by ID.
pub async fn load_news_detail(db: &Database, id: i64) -> Result<Option<Value>, sqlx::Error> {
    let sql = db.q(sql!(
        "SELECT id, category_id, slug, title_en, title_fr, excerpt_en, excerpt_fr, \
                content_en, content_fr, image, youtube_url, authors, translators, \
                published_at, is_published, is_pinned \
         FROM {news} WHERE id = ? LIMIT 1"
    ));
    let Some(r) = sqlx::query(&sql).bind(id).fetch_optional(db.pool()).await? else {
        return Ok(None);
    };
    Ok(Some(json!({
        "id": row_i64(&r, "id"),
        "categoryId": row_opt_i64(&r, "category_id"),
        "slug": r.try_get::<Option<String>, _>("slug").ok().flatten(),
        "titleEn": r.try_get::<String, _>("title_en").unwrap_or_default(),
        "titleFr": r.try_get::<String, _>("title_fr").unwrap_or_default(),
        "excerptEn": r.try_get::<Option<String>, _>("excerpt_en").ok().flatten(),
        "excerptFr": r.try_get::<Option<String>, _>("excerpt_fr").ok().flatten(),
        "contentEn": r.try_get::<String, _>("content_en").unwrap_or_default(),
        "contentFr": r.try_get::<String, _>("content_fr").unwrap_or_default(),
        "image": r.try_get::<Option<String>, _>("image").ok().flatten(),
        "youtubeUrl": r.try_get::<Option<String>, _>("youtube_url").ok().flatten(),
        "authors": r.try_get::<Option<String>, _>("authors").ok().flatten(),
        "translators": r.try_get::<Option<String>, _>("translators").ok().flatten(),
        "publishedAt": row_datetime_opt(&r, "published_at").unwrap_or_default(),
        "isPublished": row_bool(&r, "is_published"),
        "isPinned": row_bool(&r, "is_pinned"),
    })))
}

fn category_row_to_json(r: &MySqlRow) -> Value {
    json!({
        "id": row_i64(r, "id"),
        "nameEn": r.try_get::<String, _>("name_en").unwrap_or_default(),
        "nameFr": r.try_get::<String, _>("name_fr").unwrap_or_default(),
        "slug": r.try_get::<String, _>("slug").unwrap_or_default(),
        "isHidden": row_bool(r, "is_hidden"),
        "sortOrder": row_i64(r, "sort_order"),
        "newsCount": row_i64(r, "news_count"),
    })
}

/// List all news categories with article counts ordered by `sort_order, name_en`.
pub async fn list_news_categories(db: &Database) -> Result<Vec<Value>, sqlx::Error> {
    let sql = db.q(sql!(
        "SELECT c.id, c.name_en, c.name_fr, c.slug, c.is_hidden, c.sort_order, \
                COUNT(n.id) AS news_count \
         FROM {news_categories} c \
         LEFT JOIN {news} n ON n.category_id = c.id \
         GROUP BY c.id \
         ORDER BY c.sort_order, c.name_en"
    ));
    let rows = sqlx::query(&sql).fetch_all(db.pool()).await?;
    Ok(rows.iter().map(category_row_to_json).collect())
}

/// Load a single news category JSON object with article count.
pub async fn load_category_item(db: &Database, id: i64) -> Result<Option<Value>, sqlx::Error> {
    let sql = db.q(sql!(
        "SELECT c.id, c.name_en, c.name_fr, c.slug, c.is_hidden, c.sort_order, \
                COUNT(n.id) AS news_count \
         FROM {news_categories} c \
         LEFT JOIN {news} n ON n.category_id = c.id \
         WHERE c.id = ? GROUP BY c.id"
    ));
    Ok(sqlx::query(&sql)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
        .as_ref()
        .map(category_row_to_json))
}

/// Ordered `(id, sort_order)` list for news category reordering.
pub async fn list_category_sort_order(db: &Database) -> Result<Vec<(i64, i64)>, sqlx::Error> {
    let sql = db.q(sql!("SELECT id, sort_order FROM {news_categories} ORDER BY sort_order, name_en, id"));
    fetch_sort_order_list(db, &sql).await
}

/// Convert an RSS feed DB row (joined with `category_name`) to API JSON.
pub fn rss_row_to_json(r: &MySqlRow) -> Value {
    json!({
        "id": row_i64(r, "id"),
        "name": r.try_get::<String, _>("name").unwrap_or_default(),
        "url": r.try_get::<String, _>("url").unwrap_or_default(),
        "urlFr": r.try_get::<Option<String>, _>("url_fr").ok().flatten(),
        "categoryId": row_opt_i64(r, "category_id"),
        "categoryName": r.try_get::<Option<String>, _>("category_name").ok().flatten(),
        "refreshMinutes": row_i64(r, "refresh_minutes"),
        "mapTitle": r.try_get::<String, _>("map_title").unwrap_or_else(|_| "title".into()),
        "mapLink": r.try_get::<String, _>("map_link").unwrap_or_else(|_| "link".into()),
        "mapDescription": r.try_get::<String, _>("map_description").unwrap_or_else(|_| "description".into()),
        "mapImage": r.try_get::<String, _>("map_image").unwrap_or_default(),
        "mapDate": r.try_get::<String, _>("map_date").unwrap_or_else(|_| "pubDate".into()),
        "isVisible": row_bool(r, "is_visible"),
        "sortOrder": row_i64(r, "sort_order"),
        "lastFetchedAt": row_datetime_opt(r, "last_fetched_at"),
    })
}

/// List all RSS feeds ordered by `sort_order, id`.
pub async fn list_rss_items(db: &Database) -> Result<Vec<Value>, sqlx::Error> {
    let sql = db.q(sql!(
        "SELECT f.*, c.name_en AS category_name \
         FROM {rss_feeds} f \
         LEFT JOIN {news_categories} c ON c.id = f.category_id \
         ORDER BY f.sort_order ASC, f.id ASC"
    ));
    let rows = sqlx::query(&sql).fetch_all(db.pool()).await?;
    Ok(rows.iter().map(rss_row_to_json).collect())
}

/// Load a single RSS feed item JSON object by ID.
pub async fn load_rss_item(db: &Database, id: i64) -> Result<Option<Value>, sqlx::Error> {
    let sql = db.q(sql!(
        "SELECT f.*, c.name_en AS category_name \
         FROM {rss_feeds} f \
         LEFT JOIN {news_categories} c ON c.id = f.category_id \
         WHERE f.id = ? LIMIT 1"
    ));
    Ok(sqlx::query(&sql)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
        .as_ref()
        .map(rss_row_to_json))
}

/// Ordered `(id, sort_order)` list for RSS feed reordering.
pub async fn list_rss_sort_order(db: &Database) -> Result<Vec<(i64, i64)>, sqlx::Error> {
    let sql = db.q(sql!("SELECT id, sort_order FROM {rss_feeds} ORDER BY sort_order ASC, id ASC"));
    fetch_sort_order_list(db, &sql).await
}
