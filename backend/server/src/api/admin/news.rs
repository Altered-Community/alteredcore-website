use std::collections::HashSet;
use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::{Path, Query};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::{NaiveDateTime, Utc};
use content_html::{
    NewsletterArticle, NewsletterConfig, NewsletterLatestItem, NewsletterPalette,
    build_bilingual_newsletter, sanitize_html_content,
};
use integrations::listmonk::SaveNewsCampaignRequest;
use integrations::rss::{RssFieldMapping, is_valid_map_field};
use integrations::translate::{MAX_TRANSLATE_BYTES, TranslateFormat, TranslateRequest};
use serde::Deserialize;
use serde_json::{Value, json};
use sql_macros::sql;
use sqlx::Row;

use crate::auth::extractors::SessionContext;
use crate::db::Database;
use crate::error::AppError;
use crate::repositories::news::{
    list_category_sort_order, list_news_categories, list_rss_items, list_rss_sort_order,
    load_category_item, load_news_detail, load_rss_item,
};
use crate::state::HostState;

use super::{
    ADMIN_UPLOAD_IMAGE_EXTS, AdminPanel, AdminReadDb, AdminWrite, AdminWriteDb,
    MoveDirectionRequest, admin_error, admin_validation_error, cap, clamp_sort_order,
    escape_like_pattern, import_external_images, is_safe_http_url, parse_admin_json,
    require_admin_csrf, require_any_section_create_or_edit, require_any_section_read, row_bool,
    row_datetime_opt, row_i64, row_opt_i64, section, slugify, swap_sort_order,
    validate_upload_path,
};

pub fn router() -> Router<Arc<HostState>> {
    Router::new()
        // News
        .route("/api/v1/admin/news", get(list_news).post(create_news))
        .route(
            "/api/v1/admin/news/{id}",
            get(get_news).put(update_news).delete(delete_news),
        )
        .route("/api/v1/admin/news/{id}/pin", post(toggle_news_pin))
        .route(
            "/api/v1/admin/news/{id}/newsletter",
            get(get_news_newsletter).post(save_news_newsletter),
        )
        .route("/api/v1/admin/translate", post(handle_translate))
        // News Categories
        .route(
            "/api/v1/admin/categories",
            get(list_categories).post(create_category),
        )
        .route(
            "/api/v1/admin/categories/{id}",
            get(get_category)
                .put(update_category)
                .delete(delete_category),
        )
        .route("/api/v1/admin/categories/{id}/move", post(move_category))
        // RSS Feeds
        .route("/api/v1/admin/rss", get(list_rss).post(create_rss))
        .route(
            "/api/v1/admin/rss/{id}",
            get(get_rss).put(update_rss).delete(delete_rss),
        )
        .route("/api/v1/admin/rss/{id}/toggle", post(toggle_rss))
        .route("/api/v1/admin/rss/{id}/move", post(move_rss))
        .route("/api/v1/admin/rss/{id}/refresh", post(refresh_rss))
}

// ---------------------------------------------------------------------------
// News CRUD, Pin, Newsletter & Translate
// ---------------------------------------------------------------------------

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct NewsListQuery {
    q: Option<String>,
    date: Option<String>,
    page: Option<i64>,
    page_size: Option<i64>,
}

async fn list_news(
    admin: AdminReadDb<section::News>,
    Query(query): Query<NewsListQuery>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();

    let page_size = query.page_size.unwrap_or(20).clamp(1, 100);
    let req_page = query.page.unwrap_or(1).max(1);
    let search = query.q.as_deref().unwrap_or("").trim().to_string();
    let date_q = query.date.as_deref().unwrap_or("").trim().to_string();

    let mut binds: Vec<String> = Vec::new();
    for term in [&search, &date_q] {
        if !term.is_empty() {
            binds.extend(vec![format!("%{}%", escape_like_pattern(term)); 2]);
        }
    }

    macro_rules! filtered {
        ($sql:literal) => {
            db.q(sql!(
                $sql,
                search = if search.is_empty() { "" } else { " AND (n.title_en LIKE ? OR n.title_fr LIKE ?)" },
                date = if date_q.is_empty() {
                    ""
                } else {
                    " AND (CAST(n.published_at AS CHAR) LIKE ? OR CAST(n.created_at AS CHAR) LIKE ?)"
                }
            ))
        };
    }

    let count_sql = filtered!("SELECT COUNT(*) AS n FROM {news} n WHERE 1 = 1{search}{date}");
    let mut count_q = sqlx::query_scalar::<_, i64>(&count_sql);
    for b in &binds {
        count_q = count_q.bind(b);
    }
    let total = count_q.fetch_one(db.pool()).await?;
    let total_pages = ((total + page_size - 1) / page_size).max(1);
    let page = req_page.min(total_pages);
    let offset = (page - 1) * page_size;

    let list_sql = filtered!(
        "SELECT n.id, n.slug, n.title_en, n.title_fr, n.category_id, \
                n.is_published, n.is_pinned, n.published_at, n.created_at, \
                c.name_en AS cat_en \
         FROM {news} n \
         LEFT JOIN {news_categories} c ON n.category_id = c.id \
         WHERE 1 = 1{search}{date} \
         ORDER BY n.is_pinned DESC, COALESCE(n.published_at, n.created_at) DESC \
         LIMIT ? OFFSET ?"
    );
    let mut list_q = sqlx::query(&list_sql);
    for b in &binds {
        list_q = list_q.bind(b);
    }
    let rows = list_q
        .bind(page_size)
        .bind(offset)
        .fetch_all(db.pool())
        .await?;

    let items: Vec<Value> = rows
        .into_iter()
        .map(|r| {
            json!({
                "id": row_i64(&r, "id"),
                "slug": r.try_get::<Option<String>, _>("slug").ok().flatten(),
                "titleEn": r.try_get::<String, _>("title_en").unwrap_or_default(),
                "titleFr": r.try_get::<String, _>("title_fr").unwrap_or_default(),
                "categoryId": row_opt_i64(&r, "category_id"),
                "categoryNameEn": r.try_get::<Option<String>, _>("cat_en").ok().flatten(),
                "isPublished": row_bool(&r, "is_published"),
                "isPinned": row_bool(&r, "is_pinned"),
                "publishedAt": row_datetime_opt(&r, "published_at"),
                "createdAt": row_datetime_opt(&r, "created_at").unwrap_or_default(),
            })
        })
        .collect();

    Ok(Json(json!({
        "items": items,
        "total": total,
        "page": page,
        "pageSize": page_size,
        "totalPages": total_pages,
    })))
}

async fn get_news(
    admin: AdminReadDb<section::News>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let Some(item) = load_news_detail(admin.db(), id).await? else {
        return Err(AppError::admin_not_found("News not found."));
    };
    Ok(Json(json!({ "item": item })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct NewsWritePayload {
    #[serde(default)]
    category_id: Option<i64>,
    #[serde(default)]
    title_en: String,
    #[serde(default)]
    title_fr: String,
    #[serde(default)]
    excerpt_en: Option<String>,
    #[serde(default)]
    excerpt_fr: Option<String>,
    #[serde(default)]
    content_en: String,
    #[serde(default)]
    content_fr: String,
    #[serde(default)]
    image: Option<String>,
    #[serde(default)]
    youtube_url: Option<String>,
    #[serde(default)]
    authors: Option<String>,
    #[serde(default)]
    translators: Option<String>,
    #[serde(default)]
    published_at: String,
    #[serde(default)]
    is_published: bool,
}

fn normalize_people_list(raw: Option<&str>) -> Option<String> {
    let input = raw?.trim();
    if input.is_empty() {
        return None;
    }
    let mut seen = HashSet::new();
    let mut names = Vec::new();
    for part in input.split([',', ';']) {
        let name = part.trim();
        if !name.is_empty() && seen.insert(name.to_string()) {
            names.push(name);
        }
    }
    if names.is_empty() {
        None
    } else {
        Some(names.join(", "))
    }
}

fn parse_publish_datetime(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(Utc::now().format("%Y-%m-%d %H:%M:%S").to_string());
    }
    for fmt in [
        "%Y-%m-%dT%H:%M:%S",
        "%Y-%m-%dT%H:%M",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%d %H:%M",
    ] {
        if let Ok(dt) = NaiveDateTime::parse_from_str(trimmed, fmt) {
            return Ok(dt.format("%Y-%m-%d %H:%M:%S").to_string());
        }
    }
    Err("Invalid publish date format.".to_string())
}

const NEWS_TITLE_MAX_CHARS: usize = 255;
const NEWS_EXCERPT_MAX_CHARS: usize = 500;
const NEWS_URL_MAX_CHARS: usize = 500;
const NEWS_PEOPLE_MAX_CHARS: usize = 500;
const NEWS_CONTENT_MAX_BYTES: usize = 65_535;
const NEWS_SLUG_BASE_MAX_CHARS: usize = 240;

struct NewsValidationInput<'a> {
    title_en: &'a str,
    title_fr: &'a str,
    content_en: &'a str,
    content_fr: &'a str,
    excerpt_en: Option<&'a str>,
    excerpt_fr: Option<&'a str>,
    youtube_url: Option<&'a str>,
    image: Option<&'a str>,
    authors: Option<&'a str>,
    translators: Option<&'a str>,
}

fn validate_news_fields(input: &NewsValidationInput<'_>, errors: &mut Vec<String>) {
    if input.title_en.is_empty() {
        errors.push("English title is required.".to_string());
    } else if input.title_en.chars().count() > NEWS_TITLE_MAX_CHARS {
        errors.push(format!(
            "English title: {NEWS_TITLE_MAX_CHARS} characters at most."
        ));
    }
    if input.title_fr.is_empty() {
        errors.push("French title is required.".to_string());
    } else if input.title_fr.chars().count() > NEWS_TITLE_MAX_CHARS {
        errors.push(format!(
            "French title: {NEWS_TITLE_MAX_CHARS} characters at most."
        ));
    }
    if input.content_en.trim().is_empty() {
        errors.push("English content is required.".to_string());
    } else if input.content_en.len() > NEWS_CONTENT_MAX_BYTES {
        errors.push(format!(
            "English content exceeds the maximum size ({NEWS_CONTENT_MAX_BYTES} bytes)."
        ));
    }
    if input.content_fr.trim().is_empty() {
        errors.push("French content is required.".to_string());
    } else if input.content_fr.len() > NEWS_CONTENT_MAX_BYTES {
        errors.push(format!(
            "French content exceeds the maximum size ({NEWS_CONTENT_MAX_BYTES} bytes)."
        ));
    }
    if input
        .excerpt_en
        .is_some_and(|e| e.chars().count() > NEWS_EXCERPT_MAX_CHARS)
    {
        errors.push(format!(
            "English excerpt: {NEWS_EXCERPT_MAX_CHARS} characters at most."
        ));
    }
    if input
        .excerpt_fr
        .is_some_and(|e| e.chars().count() > NEWS_EXCERPT_MAX_CHARS)
    {
        errors.push(format!(
            "French excerpt: {NEWS_EXCERPT_MAX_CHARS} characters at most."
        ));
    }
    if let Some(yt) = input.youtube_url {
        if !is_safe_http_url(yt) {
            errors.push("YouTube URL must be a valid http(s) URL.".to_string());
        } else if yt.chars().count() > NEWS_URL_MAX_CHARS {
            errors.push(format!(
                "YouTube URL: {NEWS_URL_MAX_CHARS} characters at most."
            ));
        }
    }
    if input
        .image
        .is_some_and(|i| i.chars().count() > NEWS_URL_MAX_CHARS)
    {
        errors.push(format!(
            "Image path: {NEWS_URL_MAX_CHARS} characters at most."
        ));
    }
    if input
        .authors
        .is_some_and(|a| a.chars().count() > NEWS_PEOPLE_MAX_CHARS)
    {
        errors.push(format!(
            "Authors: {NEWS_PEOPLE_MAX_CHARS} characters at most."
        ));
    }
    if input
        .translators
        .is_some_and(|t| t.chars().count() > NEWS_PEOPLE_MAX_CHARS)
    {
        errors.push(format!(
            "Translators: {NEWS_PEOPLE_MAX_CHARS} characters at most."
        ));
    }
}

fn bounded_news_slug_base(title_en: &str) -> String {
    let raw = slugify(title_en);
    if raw.is_empty() {
        return "news".to_string();
    }
    if raw.len() <= NEWS_SLUG_BASE_MAX_CHARS {
        return raw;
    }
    let truncated = raw[..NEWS_SLUG_BASE_MAX_CHARS].trim_end_matches('-');
    if truncated.is_empty() {
        "news".to_string()
    } else {
        truncated.to_string()
    }
}

async fn save_news_impl(
    state: &HostState,
    ctx: &SessionContext,
    db: &Database,
    id: Option<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    let payload: NewsWritePayload = parse_admin_json(&body)?;

    // Load existing row if updating
    let existing: Option<(Option<String>, Option<String>)> = if let Some(eid) = id {
        let sql = db.q(sql!("SELECT slug, image FROM {news} WHERE id = ? LIMIT 1"));
        let Some(row) = sqlx::query(&sql)
            .bind(eid)
            .fetch_optional(db.pool())
            .await?
        else {
            return Err(AppError::admin_not_found("News not found."));
        };
        Some((
            row.try_get::<Option<String>, _>("slug").ok().flatten(),
            row.try_get::<Option<String>, _>("image").ok().flatten(),
        ))
    } else {
        None
    };

    let mut errors = Vec::new();

    let old_image = existing.as_ref().and_then(|(_, img)| img.clone());
    let raw_image = payload.image.as_deref().unwrap_or("").trim();
    let new_image = if !raw_image.is_empty() {
        match validate_upload_path(
            raw_image,
            &state.config.uploads_dir,
            &["news"],
            ADMIN_UPLOAD_IMAGE_EXTS,
            true,
        ) {
            Some(v) => Some(v),
            None => {
                errors.push("Invalid image path.".to_string());
                None
            }
        }
    } else if old_image.as_deref().is_some_and(|s| !s.is_empty()) && !ctx.admin.can_delete("news") {
        old_image
    } else {
        None
    };

    let published_at = match parse_publish_datetime(&payload.published_at) {
        Ok(dt) => dt,
        Err(e) => {
            errors.push(e);
            String::new()
        }
    };

    let title_en = payload.title_en.trim().to_string();
    let title_fr = payload.title_fr.trim().to_string();
    let content_en_sanitized = sanitize_html_content(payload.content_en.trim());
    let content_fr_sanitized = sanitize_html_content(payload.content_fr.trim());
    let excerpt_en = payload
        .excerpt_en
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let excerpt_fr = payload
        .excerpt_fr
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let youtube_url = payload
        .youtube_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let authors = normalize_people_list(payload.authors.as_deref());
    let translators = normalize_people_list(payload.translators.as_deref());
    let is_published = if ctx.admin.can_publish("news") {
        payload.is_published
    } else {
        false
    };

    validate_news_fields(
        &NewsValidationInput {
            title_en: &title_en,
            title_fr: &title_fr,
            content_en: &content_en_sanitized,
            content_fr: &content_fr_sanitized,
            excerpt_en: excerpt_en.as_deref(),
            excerpt_fr: excerpt_fr.as_deref(),
            youtube_url: youtube_url.as_deref(),
            image: new_image.as_deref(),
            authors: authors.as_deref(),
            translators: translators.as_deref(),
        },
        &mut errors,
    );

    if let Some(cat_id) = payload.category_id
        && (cat_id <= 0 || load_category_item(db, cat_id).await?.is_none())
    {
        errors.push("Selected category does not exist.".to_string());
    }

    if !errors.is_empty() {
        return Err(admin_validation_error(errors));
    }

    // Import external / data: images pasted into TinyMCE into uploads/editor/
    let (content_en, content_fr, failed_images) = import_external_images(
        state,
        &ctx.meta.host,
        &content_en_sanitized,
        &content_fr_sanitized,
    )
    .await;

    let mut post_errors = Vec::new();
    if content_en.len() > NEWS_CONTENT_MAX_BYTES {
        post_errors.push(format!(
            "English content exceeds the maximum size ({NEWS_CONTENT_MAX_BYTES} bytes)."
        ));
    }
    if content_fr.len() > NEWS_CONTENT_MAX_BYTES {
        post_errors.push(format!(
            "French content exceeds the maximum size ({NEWS_CONTENT_MAX_BYTES} bytes)."
        ));
    }
    if !post_errors.is_empty() {
        return Err(admin_validation_error(post_errors));
    }

    let need_slug = !matches!(
        existing.as_ref().and_then(|(s, _)| s.as_deref()),
        Some(s) if !s.trim().is_empty()
    );

    let generated_slug = if need_slug {
        let base = bounded_news_slug_base(&title_en);
        let mut candidate = base.clone();
        let mut suffix = 2u32;
        let chk_sql = db.q(sql!("SELECT 1 AS found FROM {news} WHERE slug = ? AND id != ? LIMIT 1"));
        let self_id = id.unwrap_or(0);
        loop {
            let exists = sqlx::query_scalar::<_, i32>(&chk_sql)
                .bind(&candidate)
                .bind(self_id)
                .fetch_optional(db.pool())
                .await?
                .is_some();
            if !exists {
                break;
            }
            candidate = format!("{base}-{suffix}");
            suffix += 1;
        }
        Some(candidate)
    } else {
        None
    };

    let saved_id = if let Some(eid) = id {
        let sql = if generated_slug.is_some() {
            db.q(sql!(
                "UPDATE {news} SET category_id = ?, title_en = ?, title_fr = ?, \
                 content_en = ?, content_fr = ?, excerpt_en = ?, excerpt_fr = ?, \
                 image = ?, youtube_url = ?, authors = ?, translators = ?, \
                 published_at = ?, is_published = ?, slug = ? WHERE id = ?"
            ))
        } else {
            db.q(sql!(
                "UPDATE {news} SET category_id = ?, title_en = ?, title_fr = ?, \
                 content_en = ?, content_fr = ?, excerpt_en = ?, excerpt_fr = ?, \
                 image = ?, youtube_url = ?, authors = ?, translators = ?, \
                 published_at = ?, is_published = ? WHERE id = ?"
            ))
        };
        let mut q = sqlx::query(&sql)
            .bind(payload.category_id)
            .bind(&title_en)
            .bind(&title_fr)
            .bind(&content_en)
            .bind(&content_fr)
            .bind(&excerpt_en)
            .bind(&excerpt_fr)
            .bind(&new_image)
            .bind(&youtube_url)
            .bind(&authors)
            .bind(&translators)
            .bind(&published_at)
            .bind(i8::from(is_published));
        if let Some(ref slug) = generated_slug {
            q = q.bind(slug);
        }
        q.bind(eid).execute(db.pool()).await?;
        eid
    } else {
        let sql = db.q(sql!(
            "INSERT INTO {news} (category_id, slug, title_en, title_fr, content_en, content_fr, \
             excerpt_en, excerpt_fr, image, youtube_url, authors, translators, published_at, is_published) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ));
        sqlx::query(&sql)
            .bind(payload.category_id)
            .bind(generated_slug.as_deref().unwrap_or("news"))
            .bind(&title_en)
            .bind(&title_fr)
            .bind(&content_en)
            .bind(&content_fr)
            .bind(&excerpt_en)
            .bind(&excerpt_fr)
            .bind(&new_image)
            .bind(&youtube_url)
            .bind(&authors)
            .bind(&translators)
            .bind(&published_at)
            .bind(i8::from(is_published))
            .execute(db.pool())
            .await?
            .last_insert_id() as i64
    };

    let item = load_news_detail(db, saved_id)
        .await?
        .unwrap_or_else(|| json!({ "id": saved_id }));

    let status = if id.is_some() {
        StatusCode::OK
    } else {
        StatusCode::CREATED
    };
    Ok((
        status,
        Json(json!({ "item": item, "failedImages": failed_images })),
    ))
}

async fn create_news(
    admin: AdminWriteDb<section::News, cap::Create>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_news_impl(&admin.state, &admin.ctx, admin.db(), None, body).await
}

async fn update_news(
    admin: AdminWriteDb<section::News, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_news_impl(&admin.state, &admin.ctx, admin.db(), Some(id), body).await
}

async fn toggle_news_pin(
    admin: AdminWriteDb<section::News, cap::Edit>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let upd = db.q(sql!("UPDATE {news} SET is_pinned = 1 - is_pinned WHERE id = ?"));
    let res = sqlx::query(&upd).bind(id).execute(db.pool()).await?;
    if res.rows_affected() == 0 {
        return Err(AppError::admin_not_found("News not found."));
    }
    let sel = db.q(sql!("SELECT is_pinned FROM {news} WHERE id = ?"));
    let pinned = sqlx::query_scalar::<_, i8>(&sel)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
        .unwrap_or(0)
        != 0;
    Ok(Json(json!({ "id": id, "isPinned": pinned })))
}

async fn delete_news(
    admin: AdminWriteDb<section::News, cap::Delete>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let del = db.q(sql!("DELETE FROM {news} WHERE id = ?"));
    let res = sqlx::query(&del).bind(id).execute(db.pool()).await?;
    if res.rows_affected() == 0 {
        return Err(AppError::admin_not_found("News not found."));
    }
    Ok(Json(json!({ "ok": true })))
}

async fn load_newsletter_data(
    state: &HostState,
    ctx: &SessionContext,
    db: &Database,
    id: i64,
) -> Result<Option<(NewsletterArticle, Vec<NewsletterLatestItem>, NewsletterConfig, bool)>, sqlx::Error>
{
    let sql = db.q(sql!(
        "SELECT id, slug, title_en, title_fr, excerpt_en, excerpt_fr, \
                content_en, content_fr, image, youtube_url, published_at, created_at, is_published \
         FROM {news} WHERE id = ? LIMIT 1"
    ));
    let Some(r) = sqlx::query(&sql).bind(id).fetch_optional(db.pool()).await? else {
        return Ok(None);
    };
    let is_published = row_bool(&r, "is_published");
    let article = NewsletterArticle {
        id: row_i64(&r, "id"),
        slug: r.try_get::<Option<String>, _>("slug").ok().flatten(),
        title_en: r.try_get::<String, _>("title_en").unwrap_or_default(),
        title_fr: r.try_get::<Option<String>, _>("title_fr").ok().flatten(),
        excerpt_en: r.try_get::<Option<String>, _>("excerpt_en").ok().flatten(),
        excerpt_fr: r.try_get::<Option<String>, _>("excerpt_fr").ok().flatten(),
        content_en: r.try_get::<String, _>("content_en").unwrap_or_default(),
        content_fr: r.try_get::<Option<String>, _>("content_fr").ok().flatten(),
        image: r.try_get::<Option<String>, _>("image").ok().flatten(),
        youtube_url: r.try_get::<Option<String>, _>("youtube_url").ok().flatten(),
    };

    let latest_sql = db.q(sql!(
        "SELECT n.id, n.slug, n.title_en, n.title_fr, n.image, n.youtube_url, \
                n.published_at, n.created_at, \
                c.name_en AS category_en, c.name_fr AS category_fr \
         FROM {news} n \
         LEFT JOIN {news_categories} c ON c.id = n.category_id \
         WHERE n.is_published = 1 AND n.id != ? \
         ORDER BY COALESCE(n.published_at, n.created_at) DESC LIMIT 3"
    ));
    let latest_rows = sqlx::query(&latest_sql)
        .bind(id)
        .fetch_all(db.pool())
        .await
        .unwrap_or_default();
    let latest: Vec<NewsletterLatestItem> = latest_rows
        .into_iter()
        .map(|lr| NewsletterLatestItem {
            id: row_i64(&lr, "id"),
            slug: lr.try_get::<Option<String>, _>("slug").ok().flatten(),
            title_en: lr.try_get::<String, _>("title_en").unwrap_or_default(),
            title_fr: lr.try_get::<Option<String>, _>("title_fr").ok().flatten(),
            category_en: lr.try_get::<Option<String>, _>("category_en").ok().flatten(),
            category_fr: lr.try_get::<Option<String>, _>("category_fr").ok().flatten(),
            image: lr.try_get::<Option<String>, _>("image").ok().flatten(),
            youtube_url: lr.try_get::<Option<String>, _>("youtube_url").ok().flatten(),
            published_at: row_datetime_opt(&lr, "published_at"),
            created_at: row_datetime_opt(&lr, "created_at"),
        })
        .collect();

    let settings = state.settings.all().await;
    let site_name = settings
        .get("site_name")
        .filter(|s| !s.trim().is_empty())
        .cloned()
        .unwrap_or_else(|| state.config.site_name.clone());
    let site_url = if !state.config.services.newsletter_site_url.trim().is_empty() {
        state
            .config
            .services
            .newsletter_site_url
            .trim()
            .trim_end_matches('/')
            .to_string()
    } else {
        ctx.meta.canonical_origin.trim_end_matches('/').to_string()
    };
    let palette = std::fs::read_to_string(state.config.design_tokens_css_path())
        .map(|css| NewsletterPalette::from_tokens_css(&css))
        .unwrap_or_default();
    let mut cfg = NewsletterConfig::new(site_url, site_name);
    cfg.base_path = state.config.base_url.clone();
    cfg.tagline_en = settings
        .get("footer_tagline_en")
        .cloned()
        .unwrap_or_default();
    cfg.tagline_fr = settings
        .get("footer_tagline_fr")
        .cloned()
        .unwrap_or_default();
    cfg.logo_path = settings
        .get("logo_path")
        .filter(|s| !s.trim().is_empty())
        .cloned();
    cfg.palette = palette;
    cfg.uploads_root = Some(state.config.site_root.clone());

    Ok(Some((article, latest, cfg, is_published)))
}

async fn get_news_newsletter(
    admin: AdminReadDb<section::News>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let Some((article, latest, cfg, is_published)) =
        load_newsletter_data(&admin.state, &admin.ctx, admin.db(), id).await?
    else {
        return Err(AppError::admin_not_found("News not found."));
    };

    let built = build_bilingual_newsletter(&article, &latest, true, &cfg).map_err(|err| {
        tracing::warn!(error = %err, news_id = id, "newsletter preview render failed");
        admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Failed to build newsletter preview.",
            "newsletter_render_failed",
        )
    })?;
    let listmonk_enabled = admin.state.listmonk.is_some();
    let listmonk_url = admin
        .state
        .config
        .services
        .listmonk_url
        .trim()
        .trim_end_matches('/')
        .to_string();

    let can_save = listmonk_enabled && admin.ctx.admin.can_edit("news");
    Ok(Json(json!({
        "news": {
            "id": id,
            "titleEn": article.title_en,
            "titleFr": article.title_fr.unwrap_or_default(),
            "isPublished": is_published,
        },
        "canSave": can_save,
        "listmonkEnabled": listmonk_enabled,
        "listmonkUrl": listmonk_url,
        "lists": {
            "fr": admin.state.config.services.listmonk_list_fr,
            "en": admin.state.config.services.listmonk_list_en,
        },
        "previews": {
            "fr": built.fr.html,
            "en": built.en.html,
        },
    })))
}

#[derive(Debug, Deserialize)]
struct NewsletterSaveRequest {
    #[serde(default)]
    langs: Vec<String>,
}

async fn save_news_newsletter(
    admin: AdminWrite<section::News, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let Some(ref listmonk) = admin.state.listmonk else {
        return Err(admin_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "Listmonk newsletter integration is not configured.",
            "listmonk_disabled",
        ));
    };
    let db = admin.db()?;

    let req: NewsletterSaveRequest = parse_admin_json(&body)?;
    let langs: Vec<&str> = req
        .langs
        .iter()
        .filter_map(|l| match l.trim().to_ascii_lowercase().as_str() {
            "fr" => Some("fr"),
            "en" => Some("en"),
            _ => None,
        })
        .collect();
    if langs.is_empty() {
        return Err(admin_validation_error(vec![
            "Select at least one language (fr or en).".to_string(),
        ]));
    }

    let Some((article, latest, cfg, _)) =
        load_newsletter_data(&admin.state, &admin.ctx, db, id).await?
    else {
        return Err(AppError::admin_not_found("News not found."));
    };

    let built = build_bilingual_newsletter(&article, &latest, false, &cfg).map_err(|err| {
        tracing::warn!(error = %err, news_id = id, "newsletter build failed");
        admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Failed to build newsletter email.",
            "newsletter_render_failed",
        )
    })?;
    let mut saved = Vec::new();
    let mut errors = Vec::new();

    for lang in langs {
        let (list_id, rendered) = if lang == "fr" {
            (admin.state.config.services.listmonk_list_fr, &built.fr)
        } else {
            (admin.state.config.services.listmonk_list_en, &built.en)
        };
        if list_id == 0 {
            errors.push(json!({
                "lang": lang,
                "error": format!("No Listmonk list configured for {lang}."),
            }));
            continue;
        }
        let campaign_req = SaveNewsCampaignRequest {
            news_id: id as u64,
            lang: lang.to_string(),
            title: rendered.subject.clone(),
            list_id,
            body: rendered.html.clone(),
        };
        match listmonk.save_news_campaign(&campaign_req).await {
            Ok(outcome) => {
                saved.push(json!({
                    "lang": lang,
                    "number": outcome.number,
                    "updated": outcome.updated,
                }));
            }
            Err(err) => {
                errors.push(json!({
                    "lang": lang,
                    "error": err.to_string(),
                }));
            }
        }
    }

    Ok(Json(json!({ "saved": saved, "errors": errors })))
}

#[derive(Debug, Deserialize)]
struct TranslatePayload {
    #[serde(default)]
    content: String,
    #[serde(default)]
    source: String,
    #[serde(default)]
    target: String,
}

async fn handle_translate(
    admin: AdminPanel,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    require_any_section_create_or_edit(&admin.ctx, &["news"])?;
    require_admin_csrf(&admin.ctx, &headers)?;
    let Some(ref client) = admin.state.translate else {
        return Err(admin_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "Translation service is not configured.",
            "translate_disabled",
        ));
    };
    let payload: TranslatePayload = parse_admin_json(&body)?;

    let source = payload.source.trim().to_ascii_lowercase();
    let target = payload.target.trim().to_ascii_lowercase();
    if payload.content.trim().is_empty() {
        return Err(admin_validation_error(vec![
            "Content is required.".to_string(),
        ]));
    }
    if payload.content.len() > MAX_TRANSLATE_BYTES {
        return Err(admin_error(
            StatusCode::PAYLOAD_TOO_LARGE,
            "Content exceeds maximum translation length (200 KB).",
            "payload_too_large",
        ));
    }
    if !matches!(source.as_str(), "en" | "fr")
        || !matches!(target.as_str(), "en" | "fr")
        || source == target
    {
        return Err(admin_validation_error(vec![
            "Source and target must be distinct values in {en, fr}.".to_string(),
        ]));
    }

    let req = TranslateRequest {
        content: payload.content,
        source,
        target,
        format: TranslateFormat::Html,
    };
    let translated = client.translate(&req).await.map_err(|err| {
        let public_msg = match &err {
            integrations::TranslateError::Transport(_)
            | integrations::TranslateError::ClientInit(_) => {
                tracing::warn!(error = %err, "LibreTranslate request failed");
                "Translation service is currently unreachable.".to_string()
            }
            other => other.to_string(),
        };
        admin_error(StatusCode::BAD_GATEWAY, &public_msg, "translate_failed")
    })?;
    Ok(Json(json!({ "translated": translated })))
}

// ---------------------------------------------------------------------------
// News Categories CRUD & Move
// ---------------------------------------------------------------------------

async fn list_categories(admin: AdminPanel) -> Result<Json<Value>, AppError> {
    // News editors also need category dropdown list
    require_any_section_read(&admin.ctx, &["categories", "news"])?;
    let items = list_news_categories(admin.db()?).await?;
    Ok(Json(json!({ "items": items })))
}

async fn get_category(
    admin: AdminReadDb<section::Categories>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let Some(item) = load_category_item(admin.db(), id).await? else {
        return Err(AppError::admin_not_found("Category not found."));
    };
    Ok(Json(json!({ "item": item })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CategoryWritePayload {
    #[serde(default)]
    name_en: String,
    #[serde(default)]
    name_fr: String,
    #[serde(default)]
    slug: String,
    #[serde(default)]
    is_hidden: bool,
}

const CATEGORY_NAME_MAX_CHARS: usize = 100;
const CATEGORY_SLUG_MAX_CHARS: usize = 100;
const RSS_NAME_MAX_CHARS: usize = 255;
const RSS_URL_MAX_CHARS: usize = 1000;

fn validate_category_fields(
    name_en: &str,
    name_fr: &str,
    slug: &str,
    errors: &mut Vec<String>,
) {
    if name_en.is_empty() {
        errors.push("English name is required.".to_string());
    } else if name_en.chars().count() > CATEGORY_NAME_MAX_CHARS {
        errors.push(format!(
            "English name: {CATEGORY_NAME_MAX_CHARS} characters at most."
        ));
    }
    if name_fr.is_empty() {
        errors.push("French name is required.".to_string());
    } else if name_fr.chars().count() > CATEGORY_NAME_MAX_CHARS {
        errors.push(format!(
            "French name: {CATEGORY_NAME_MAX_CHARS} characters at most."
        ));
    }
    if slug.is_empty() {
        errors.push("Slug is required.".to_string());
    } else if slug.chars().count() > CATEGORY_SLUG_MAX_CHARS {
        errors.push(format!(
            "Slug: {CATEGORY_SLUG_MAX_CHARS} characters at most."
        ));
    }
}

struct RssValidationInput<'a> {
    name: &'a str,
    url: &'a str,
    url_fr: Option<&'a str>,
    map_title: &'a str,
    map_link: &'a str,
    map_description: &'a str,
    map_image: &'a str,
    map_date: &'a str,
}

fn validate_rss_fields(input: &RssValidationInput<'_>, errors: &mut Vec<String>) {
    if input.name.is_empty() {
        errors.push("Name is required.".to_string());
    } else if input.name.chars().count() > RSS_NAME_MAX_CHARS {
        errors.push(format!("Name: {RSS_NAME_MAX_CHARS} characters at most."));
    }
    if input.url.is_empty() || !is_safe_http_url(input.url) {
        errors.push("A valid http(s) URL with a valid host is required.".to_string());
    } else if input.url.chars().count() > RSS_URL_MAX_CHARS {
        errors.push(format!("Feed URL: {RSS_URL_MAX_CHARS} characters at most."));
    }
    if let Some(ufr) = input.url_fr {
        if !is_safe_http_url(ufr) {
            errors.push(
                "French feed URL must be a valid http(s) URL with a valid host.".to_string(),
            );
        } else if ufr.chars().count() > RSS_URL_MAX_CHARS {
            errors.push(format!(
                "French feed URL: {RSS_URL_MAX_CHARS} characters at most."
            ));
        }
    }
    for (label, val) in [
        ("Title field", input.map_title),
        ("Link field", input.map_link),
        ("Description field", input.map_description),
        ("Image field", input.map_image),
        ("Date field", input.map_date),
    ] {
        if !val.is_empty() && !is_valid_map_field(val) {
            errors.push(format!(
                "{label} contains invalid characters (allowed: letters, digits, _, :, -, max 64 chars)."
            ));
        }
    }
}

async fn save_category_impl(
    db: &Database,
    id: Option<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    let payload: CategoryWritePayload = parse_admin_json(&body)?;

    let name_en = payload.name_en.trim().to_string();
    let name_fr = payload.name_fr.trim().to_string();
    let slug_raw = payload.slug.trim();
    let slug = if slug_raw.is_empty() {
        slugify(&name_en)
    } else {
        slugify(slug_raw)
    };

    let mut errors = Vec::new();
    validate_category_fields(&name_en, &name_fr, &slug, &mut errors);
    if !errors.is_empty() {
        return Err(admin_validation_error(errors));
    }

    let dup_sql = db.q(sql!("SELECT id FROM {news_categories} WHERE slug = ? AND id != ? LIMIT 1"));
    let dup = sqlx::query(&dup_sql)
        .bind(&slug)
        .bind(id.unwrap_or(0))
        .fetch_optional(db.pool())
        .await?;
    if dup.is_some() {
        return Err(AppError::conflict(
            "This slug is already in use.",
            "duplicate_slug",
        ));
    }

    let saved_id = if let Some(cid) = id {
        let sql = db.q(sql!(
            "UPDATE {news_categories} SET name_en = ?, name_fr = ?, slug = ?, is_hidden = ? WHERE id = ?"
        ));
        let res = sqlx::query(&sql)
            .bind(&name_en)
            .bind(&name_fr)
            .bind(&slug)
            .bind(i8::from(payload.is_hidden))
            .bind(cid)
            .execute(db.pool())
            .await?;
        if res.rows_affected() == 0 {
            // Verify row exists (MySQL rows_affected can be 0 if values unchanged)
            let chk = db.q(sql!("SELECT 1 AS found FROM {news_categories} WHERE id = ? LIMIT 1"));
            if sqlx::query(&chk)
                .bind(cid)
                .fetch_optional(db.pool())
                .await?
                .is_none()
            {
                return Err(AppError::admin_not_found("Category not found."));
            }
        }
        cid
    } else {
        let sql = db.q(sql!(
            "INSERT INTO {news_categories} (name_en, name_fr, slug, is_hidden) VALUES (?, ?, ?, ?)"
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

    let item = load_category_item(db, saved_id)
        .await?
        .unwrap_or_else(|| json!({ "id": saved_id }));
    let status = if id.is_some() {
        StatusCode::OK
    } else {
        StatusCode::CREATED
    };
    Ok((status, Json(json!({ "item": item }))))
}

async fn create_category(
    admin: AdminWriteDb<section::Categories, cap::Create>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_category_impl(admin.db(), None, body).await
}

async fn update_category(
    admin: AdminWriteDb<section::Categories, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_category_impl(admin.db(), Some(id), body).await
}

async fn move_category(
    admin: AdminWriteDb<section::Categories, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let req: MoveDirectionRequest = parse_admin_json(&body)?;
    let is_up = req.is_up()?;

    let list = list_category_sort_order(db).await?;
    let upd = db.q(sql!("UPDATE {news_categories} SET sort_order = ? WHERE id = ?"));
    swap_sort_order(db, &upd, &list, id, is_up).await?;
    Ok(Json(json!({ "ok": true })))
}

async fn delete_category(
    admin: AdminWriteDb<section::Categories, cap::Delete>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let del = db.q(sql!("DELETE FROM {news_categories} WHERE id = ?"));
    let res = sqlx::query(&del).bind(id).execute(db.pool()).await?;
    if res.rows_affected() == 0 {
        return Err(AppError::admin_not_found("Category not found."));
    }
    Ok(Json(json!({ "ok": true })))
}

// ---------------------------------------------------------------------------
// RSS Feeds CRUD, Toggle, Move & SSRF-Safe Refresh
// ---------------------------------------------------------------------------

async fn list_rss(admin: AdminReadDb<section::Rss>) -> Result<Json<Value>, AppError> {
    let items = list_rss_items(admin.db()).await?;
    Ok(Json(json!({ "items": items })))
}

async fn get_rss(
    admin: AdminReadDb<section::Rss>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let Some(item) = load_rss_item(admin.db(), id).await? else {
        return Err(AppError::admin_not_found("RSS feed not found."));
    };
    Ok(Json(json!({ "item": item })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RssWritePayload {
    #[serde(default)]
    name: String,
    #[serde(default)]
    url: String,
    #[serde(default)]
    url_fr: Option<String>,
    #[serde(default)]
    category_id: Option<i64>,
    #[serde(default = "default_refresh_minutes")]
    refresh_minutes: i32,
    #[serde(default)]
    map_title: String,
    #[serde(default)]
    map_link: String,
    #[serde(default)]
    map_description: String,
    #[serde(default)]
    map_image: String,
    #[serde(default)]
    map_date: String,
    #[serde(default)]
    is_visible: bool,
    #[serde(default)]
    sort_order: i32,
}

fn default_refresh_minutes() -> i32 {
    60
}

async fn save_rss_impl(
    ctx: &SessionContext,
    db: &Database,
    id: Option<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    let payload: RssWritePayload = parse_admin_json(&body)?;

    let name = payload.name.trim().to_string();
    let url = payload.url.trim().to_string();
    let url_fr = payload
        .url_fr
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let refresh_minutes = payload.refresh_minutes.clamp(5, 1440);
    let map_title = non_empty_or(&payload.map_title, "title");
    let map_link = non_empty_or(&payload.map_link, "link");
    let map_description = non_empty_or(&payload.map_description, "description");
    let map_image = payload.map_image.trim().to_string();
    let map_date = non_empty_or(&payload.map_date, "pubDate");
    let is_visible = ctx.admin.can_publish("rss") && payload.is_visible;
    let sort_order = clamp_sort_order(payload.sort_order);

    let mut errors = Vec::new();
    validate_rss_fields(
        &RssValidationInput {
            name: &name,
            url: &url,
            url_fr: url_fr.as_deref(),
            map_title: &map_title,
            map_link: &map_link,
            map_description: &map_description,
            map_image: &map_image,
            map_date: &map_date,
        },
        &mut errors,
    );
    if let Some(cat_id) = payload.category_id
        && (cat_id <= 0 || load_category_item(db, cat_id).await?.is_none())
    {
        errors.push("Selected category does not exist.".to_string());
    }
    if !errors.is_empty() {
        return Err(admin_validation_error(errors));
    }

    let saved_id = if let Some(fid) = id {
        let sql = db.q(sql!(
            "UPDATE {rss_feeds} \
             SET name = ?, url = ?, url_fr = ?, category_id = ?, refresh_minutes = ?, \
                 map_title = ?, map_link = ?, map_description = ?, map_image = ?, map_date = ?, \
                 is_visible = ?, sort_order = ? \
             WHERE id = ?"
        ));
        sqlx::query(&sql)
            .bind(&name)
            .bind(&url)
            .bind(&url_fr)
            .bind(payload.category_id)
            .bind(refresh_minutes)
            .bind(&map_title)
            .bind(&map_link)
            .bind(&map_description)
            .bind(&map_image)
            .bind(&map_date)
            .bind(i8::from(is_visible))
            .bind(sort_order)
            .bind(fid)
            .execute(db.pool())
            .await?;
        fid
    } else {
        let sql = db.q(sql!(
            "INSERT INTO {rss_feeds} \
             (name, url, url_fr, category_id, refresh_minutes, \
              map_title, map_link, map_description, map_image, map_date, is_visible, sort_order) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ));
        sqlx::query(&sql)
            .bind(&name)
            .bind(&url)
            .bind(&url_fr)
            .bind(payload.category_id)
            .bind(refresh_minutes)
            .bind(&map_title)
            .bind(&map_link)
            .bind(&map_description)
            .bind(&map_image)
            .bind(&map_date)
            .bind(i8::from(is_visible))
            .bind(sort_order)
            .execute(db.pool())
            .await?
            .last_insert_id() as i64
    };

    let Some(item) = load_rss_item(db, saved_id).await? else {
        return Err(AppError::admin_not_found("RSS feed not found."));
    };
    let status = if id.is_some() {
        StatusCode::OK
    } else {
        StatusCode::CREATED
    };
    Ok((status, Json(json!({ "item": item }))))
}

fn non_empty_or(s: &str, default: &str) -> String {
    let t = s.trim();
    if t.is_empty() {
        default.to_string()
    } else {
        t.to_string()
    }
}

async fn create_rss(
    admin: AdminWriteDb<section::Rss, cap::Create>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_rss_impl(&admin.ctx, admin.db(), None, body).await
}

async fn update_rss(
    admin: AdminWriteDb<section::Rss, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_rss_impl(&admin.ctx, admin.db(), Some(id), body).await
}

async fn toggle_rss(
    admin: AdminWriteDb<section::Rss, cap::Publish>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let upd = db.q(sql!("UPDATE {rss_feeds} SET is_visible = 1 - is_visible WHERE id = ?"));
    let res = sqlx::query(&upd).bind(id).execute(db.pool()).await?;
    if res.rows_affected() == 0 {
        return Err(AppError::admin_not_found("RSS feed not found."));
    }
    let sel = db.q(sql!("SELECT is_visible FROM {rss_feeds} WHERE id = ?"));
    let visible = sqlx::query_scalar::<_, i8>(&sel)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
        .unwrap_or(0)
        != 0;
    Ok(Json(json!({ "id": id, "isVisible": visible })))
}

async fn move_rss(
    admin: AdminWriteDb<section::Rss, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let req: MoveDirectionRequest = parse_admin_json(&body)?;
    let is_up = req.is_up()?;

    let list = list_rss_sort_order(db).await?;
    let upd = db.q(sql!("UPDATE {rss_feeds} SET sort_order = ? WHERE id = ?"));
    swap_sort_order(db, &upd, &list, id, is_up).await?;
    Ok(Json(json!({ "ok": true })))
}

async fn refresh_rss(
    admin: AdminWriteDb<section::Rss, cap::Edit>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();

    let sel = db.q(sql!("SELECT * FROM {rss_feeds} WHERE id = ? LIMIT 1"));
    let Some(feed) = sqlx::query(&sel)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
    else {
        return Err(AppError::admin_not_found("RSS feed not found."));
    };

    let url: String = feed.try_get("url").unwrap_or_default();
    let url_fr: Option<String> = feed
        .try_get::<Option<String>, _>("url_fr")
        .ok()
        .flatten()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let refresh_minutes = row_i64(&feed, "refresh_minutes").clamp(5, 1440) as u16;
    let mapping = RssFieldMapping {
        map_title: feed
            .try_get::<String, _>("map_title")
            .unwrap_or_else(|_| "title".into()),
        map_link: feed
            .try_get::<String, _>("map_link")
            .unwrap_or_else(|_| "link".into()),
        map_description: feed
            .try_get::<String, _>("map_description")
            .unwrap_or_else(|_| "description".into()),
        map_image: feed.try_get::<String, _>("map_image").unwrap_or_default(),
        map_date: feed
            .try_get::<String, _>("map_date")
            .unwrap_or_else(|_| "pubDate".into()),
    };

    let target = crate::api::site::RssRefreshTarget {
        feed_id: id,
        url,
        url_fr,
        refresh_minutes,
        mapping,
    };
    let _guard = admin.state.rss_refresh_lock.lock().await;
    if crate::api::site::refresh_rss_feed(db, admin.state.rss_fetcher(), &target).await? {
        let now_str = Utc::now().format("%Y-%m-%d %H:%M:%S").to_string();
        Ok(Json(json!({ "ok": true, "lastFetchedAt": now_str })))
    } else {
        Ok(Json(json!({ "ok": false })))
    }
}

async fn delete_rss(
    admin: AdminWriteDb<section::Rss, cap::Delete>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let del = db.q(sql!("DELETE FROM {rss_feeds} WHERE id = ?"));
    let res = sqlx::query(&del).bind(id).execute(db.pool()).await?;
    if res.rows_affected() == 0 {
        return Err(AppError::admin_not_found("RSS feed not found."));
    }
    Ok(Json(json!({ "ok": true })))
}

#[cfg(test)]
mod tests {
    use super::{
        CATEGORY_NAME_MAX_CHARS, CATEGORY_SLUG_MAX_CHARS, NEWS_CONTENT_MAX_BYTES,
        NEWS_EXCERPT_MAX_CHARS, NEWS_SLUG_BASE_MAX_CHARS, NEWS_TITLE_MAX_CHARS,
        NewsValidationInput, RSS_NAME_MAX_CHARS, RSS_URL_MAX_CHARS, RssValidationInput,
        bounded_news_slug_base, validate_category_fields, validate_news_fields,
        validate_rss_fields,
    };

    #[test]
    fn validate_news_fields_rejects_overlong_columns_before_db_write() {
        let ok_title = "T".repeat(NEWS_TITLE_MAX_CHARS);
        let ok_excerpt = "E".repeat(NEWS_EXCERPT_MAX_CHARS);
        let mut ok_errors = Vec::new();
        validate_news_fields(
            &NewsValidationInput {
                title_en: &ok_title,
                title_fr: &ok_title,
                content_en: "<p>ok</p>",
                content_fr: "<p>ok</p>",
                excerpt_en: Some(&ok_excerpt),
                excerpt_fr: Some(&ok_excerpt),
                youtube_url: Some("https://www.youtube.com/watch?v=abc"),
                image: Some("uploads/news/a.webp"),
                authors: Some("Alice"),
                translators: Some("Bob"),
            },
            &mut ok_errors,
        );
        assert!(ok_errors.is_empty(), "expected no errors, got {ok_errors:?}");

        let long_title = "T".repeat(NEWS_TITLE_MAX_CHARS + 1);
        let long_excerpt = "E".repeat(NEWS_EXCERPT_MAX_CHARS + 1);
        let long_content = "x".repeat(NEWS_CONTENT_MAX_BYTES + 1);
        let long_youtube = format!("https://youtube.com/{}", "a".repeat(500));
        let mut errors = Vec::new();
        validate_news_fields(
            &NewsValidationInput {
                title_en: &long_title,
                title_fr: &long_title,
                content_en: &long_content,
                content_fr: &long_content,
                excerpt_en: Some(&long_excerpt),
                excerpt_fr: Some(&long_excerpt),
                youtube_url: Some(&long_youtube),
                image: None,
                authors: None,
                translators: None,
            },
            &mut errors,
        );
        assert_eq!(errors.len(), 7, "expected 7 length errors, got {errors:?}");
    }

    #[test]
    fn bounded_news_slug_base_never_exceeds_max_chars() {
        let title = "word ".repeat(80);
        let slug = bounded_news_slug_base(&title);
        assert!(slug.len() <= NEWS_SLUG_BASE_MAX_CHARS);
        assert!(!slug.ends_with('-'));
        assert!(!slug.is_empty());
    }

    #[test]
    fn validate_category_fields_enforces_column_limits() {
        let ok_name = "C".repeat(CATEGORY_NAME_MAX_CHARS);
        let ok_slug = "c".repeat(CATEGORY_SLUG_MAX_CHARS);
        let mut ok_errors = Vec::new();
        validate_category_fields(&ok_name, &ok_name, &ok_slug, &mut ok_errors);
        assert!(ok_errors.is_empty(), "expected no errors, got {ok_errors:?}");

        let long_name = "C".repeat(CATEGORY_NAME_MAX_CHARS + 1);
        let long_slug = "c".repeat(CATEGORY_SLUG_MAX_CHARS + 1);
        let mut errors = Vec::new();
        validate_category_fields(&long_name, &long_name, &long_slug, &mut errors);
        assert_eq!(errors.len(), 3, "expected 3 length errors, got {errors:?}");
    }

    #[test]
    fn validate_rss_fields_enforces_column_limits() {
        let ok_name = "R".repeat(RSS_NAME_MAX_CHARS);
        let ok_url = format!("https://example.org/{}", "a".repeat(RSS_URL_MAX_CHARS - 20));
        let mut ok_errors = Vec::new();
        validate_rss_fields(
            &RssValidationInput {
                name: &ok_name,
                url: &ok_url,
                url_fr: Some(&ok_url),
                map_title: "title",
                map_link: "link",
                map_description: "description",
                map_image: "",
                map_date: "pubDate",
            },
            &mut ok_errors,
        );
        assert!(ok_errors.is_empty(), "expected no errors, got {ok_errors:?}");

        let long_name = "R".repeat(RSS_NAME_MAX_CHARS + 1);
        let long_url = format!("https://example.org/{}", "a".repeat(RSS_URL_MAX_CHARS));
        let mut errors = Vec::new();
        validate_rss_fields(
            &RssValidationInput {
                name: &long_name,
                url: &long_url,
                url_fr: Some(&long_url),
                map_title: "title",
                map_link: "link",
                map_description: "description",
                map_image: "",
                map_date: "pubDate",
            },
            &mut errors,
        );
        assert_eq!(errors.len(), 3, "expected 3 length errors, got {errors:?}");
    }
}
