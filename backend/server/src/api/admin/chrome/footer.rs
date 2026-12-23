use std::collections::HashMap;

use axum::Json;
use axum::body::Bytes;
use axum::extract::Path;
use axum::http::StatusCode;
use content_html::sanitize_html_content;
use serde::Deserialize;
use serde_json::{Value, json};
use sql_macros::sql;
use sqlx::Row;

use crate::db::Database;
use crate::error::AppError;

use super::super::{
    AdminRead, AdminWrite, AdminWriteDb, MoveDirectionRequest, admin_error, admin_validation_error,
    cap, clamp_sort_order, is_safe_url, parse_admin_json, row_i64, section, swap_sort_order,
};

pub(super) async fn get_footer(
    admin: AdminRead<section::Footer>,
) -> Result<Json<Value>, AppError> {
    let settings = admin.state.settings.all().await;
    let get_s = |k: &str| settings.get(k).cloned().unwrap_or_default();

    let mut links_by_col: HashMap<i64, Vec<Value>> = HashMap::new();
    if let Some(ref db) = admin.state.db {
        let sql = db.q(sql!("SELECT * FROM {footer_links} ORDER BY column_num, sort_order, id"));
        if let Ok(rows) = sqlx::query(&sql).fetch_all(db.pool()).await {
            for r in rows {
                let col = row_i64(&r, "column_num").clamp(1, 4);
                links_by_col.entry(col).or_default().push(json!({
                    "id": row_i64(&r, "id"),
                    "labelEn": r.try_get::<String, _>("label_en").unwrap_or_default(),
                    "labelFr": r.try_get::<String, _>("label_fr").unwrap_or_default(),
                    "url": r.try_get::<String, _>("url").unwrap_or_default(),
                    "icon": r.try_get::<Option<String>, _>("icon").ok().flatten(),
                    "columnNum": col,
                    "sortOrder": row_i64(&r, "sort_order"),
                }));
            }
        }
    }

    let columns: Vec<Value> = (1..=4)
        .map(|num| {
            json!({
                "num": num,
                "titleEn": get_s(&format!("footer_col{num}_title_en")),
                "titleFr": get_s(&format!("footer_col{num}_title_fr")),
                "contentEn": get_s(&format!("footer_col{num}_content_en")),
                "contentFr": get_s(&format!("footer_col{num}_content_fr")),
                "links": links_by_col.remove(&num).unwrap_or_default(),
            })
        })
        .collect();

    Ok(Json(json!({
        "tagline": {
            "en": get_s("footer_tagline_en"),
            "fr": get_s("footer_tagline_fr"),
        },
        "legal": {
            "rightsEn": get_s("footer_rights_en"),
            "rightsFr": get_s("footer_rights_fr"),
            "fanLabelEn": get_s("footer_fan_label_en"),
            "fanLabelFr": get_s("footer_fan_label_fr"),
            "unofficialEn": get_s("footer_unofficial_en"),
            "unofficialFr": get_s("footer_unofficial_fr"),
        },
        "columns": columns,
    })))
}

#[derive(Debug, Deserialize)]
struct FooterTaglinePayload {
    #[serde(default)]
    en: String,
    #[serde(default)]
    fr: String,
}

pub(super) async fn save_footer_tagline(
    admin: AdminWrite<section::Footer, cap::Edit>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let payload: FooterTaglinePayload = parse_admin_json(&body)?;
    let _ = admin
        .state
        .settings
        .set("footer_tagline_en", Some(payload.en.trim()))
        .await;
    let _ = admin
        .state
        .settings
        .set("footer_tagline_fr", Some(payload.fr.trim()))
        .await;
    Ok(Json(json!({ "ok": true })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FooterLegalPayload {
    #[serde(default)]
    rights_en: String,
    #[serde(default)]
    rights_fr: String,
    #[serde(default)]
    fan_label_en: String,
    #[serde(default)]
    fan_label_fr: String,
    #[serde(default)]
    unofficial_en: String,
    #[serde(default)]
    unofficial_fr: String,
}

pub(super) async fn save_footer_legal(
    admin: AdminWrite<section::Footer, cap::Edit>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let payload: FooterLegalPayload = parse_admin_json(&body)?;
    let pairs: &[(&str, Option<&str>)] = &[
        ("footer_rights_en", Some(payload.rights_en.trim())),
        ("footer_rights_fr", Some(payload.rights_fr.trim())),
        ("footer_fan_label_en", Some(payload.fan_label_en.trim())),
        ("footer_fan_label_fr", Some(payload.fan_label_fr.trim())),
        ("footer_unofficial_en", Some(payload.unofficial_en.trim())),
        ("footer_unofficial_fr", Some(payload.unofficial_fr.trim())),
    ];
    if let Err(err) = admin.state.settings.set_many(pairs).await {
        tracing::warn!(error = %err, "save footer legal settings failed");
        return Err(admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not save footer settings.",
            "save_failed",
        ));
    }
    Ok(Json(json!({ "ok": true })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FooterColumnTitleEntry {
    num: u8,
    #[serde(default)]
    title_en: String,
    #[serde(default)]
    title_fr: String,
}

#[derive(Debug, Deserialize)]
struct FooterColumnTitlesPayload {
    #[serde(default)]
    columns: Vec<FooterColumnTitleEntry>,
}

pub(super) async fn save_footer_column_titles(
    admin: AdminWrite<section::Footer, cap::Edit>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let payload: FooterColumnTitlesPayload = parse_admin_json(&body)?;
    for col in payload.columns {
        if !(1..=4).contains(&col.num) {
            continue;
        }
        let _ = admin
            .state
            .settings
            .set(
                &format!("footer_col{}_title_en", col.num),
                Some(col.title_en.trim()),
            )
            .await;
        let _ = admin
            .state
            .settings
            .set(
                &format!("footer_col{}_title_fr", col.num),
                Some(col.title_fr.trim()),
            )
            .await;
    }
    Ok(Json(json!({ "ok": true })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FooterColumnContentEntry {
    num: u8,
    #[serde(default)]
    content_en: String,
    #[serde(default)]
    content_fr: String,
}

#[derive(Debug, Deserialize)]
struct FooterColumnContentPayload {
    #[serde(default)]
    columns: Vec<FooterColumnContentEntry>,
}

pub(super) async fn save_footer_column_content(
    admin: AdminWrite<section::Footer, cap::Edit>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let payload: FooterColumnContentPayload = parse_admin_json(&body)?;
    for col in payload.columns {
        if !(1..=4).contains(&col.num) {
            continue;
        }
        let safe_en = sanitize_html_content(&col.content_en);
        let safe_fr = sanitize_html_content(&col.content_fr);
        let _ = admin
            .state
            .settings
            .set(&format!("footer_col{}_content_en", col.num), Some(&safe_en))
            .await;
        let _ = admin
            .state
            .settings
            .set(&format!("footer_col{}_content_fr", col.num), Some(&safe_fr))
            .await;
    }
    Ok(Json(json!({ "ok": true })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FooterLinkWritePayload {
    #[serde(default)]
    label_en: String,
    #[serde(default)]
    label_fr: String,
    #[serde(default)]
    url: String,
    #[serde(default)]
    icon: Option<String>,
    #[serde(default = "default_footer_col")]
    column_num: i32,
    #[serde(default)]
    sort_order: i32,
}

fn default_footer_col() -> i32 {
    1
}

async fn save_footer_link_impl(
    db: &Database,
    id: Option<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    let payload: FooterLinkWritePayload = parse_admin_json(&body)?;

    let label_en = payload.label_en.trim().to_string();
    let label_fr = payload.label_fr.trim().to_string();
    let url = payload.url.trim().to_string();
    let icon = payload
        .icon
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let column_num = payload.column_num.clamp(1, 4);
    let sort_order = clamp_sort_order(payload.sort_order);

    let mut errors = Vec::new();
    if label_en.is_empty() {
        errors.push("English label is required.".to_string());
    }
    if label_fr.is_empty() {
        errors.push("French label is required.".to_string());
    }
    if url.is_empty() || !is_safe_url(&url, true, true, true) {
        errors.push(
            "URL must be an http(s) URL, a mailto: link, a relative path starting with \"/\", or \"#\"."
                .to_string(),
        );
    }
    if !errors.is_empty() {
        return Err(admin_validation_error(errors));
    }

    let saved_id = if let Some(lid) = id {
        let sql = db.q(sql!(
            "UPDATE {footer_links} \
             SET label_en = ?, label_fr = ?, url = ?, icon = ?, column_num = ?, sort_order = ? \
             WHERE id = ?"
        ));
        sqlx::query(&sql)
            .bind(&label_en)
            .bind(&label_fr)
            .bind(&url)
            .bind(&icon)
            .bind(column_num)
            .bind(sort_order)
            .bind(lid)
            .execute(db.pool())
            .await?;
        lid
    } else {
        let sql = db.q(sql!(
            "INSERT INTO {footer_links} (label_en, label_fr, url, icon, column_num, sort_order) \
             VALUES (?, ?, ?, ?, ?, ?)"
        ));
        sqlx::query(&sql)
            .bind(&label_en)
            .bind(&label_fr)
            .bind(&url)
            .bind(&icon)
            .bind(column_num)
            .bind(sort_order)
            .execute(db.pool())
            .await?
            .last_insert_id() as i64
    };

    let status = if id.is_some() {
        StatusCode::OK
    } else {
        StatusCode::CREATED
    };
    Ok((
        status,
        Json(json!({
            "item": {
                "id": saved_id,
                "labelEn": label_en,
                "labelFr": label_fr,
                "url": url,
                "icon": icon,
                "columnNum": column_num,
                "sortOrder": sort_order,
            }
        })),
    ))
}

pub(super) async fn create_footer_link(
    admin: AdminWriteDb<section::Footer, cap::Create>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_footer_link_impl(admin.db(), None, body).await
}

pub(super) async fn update_footer_link(
    admin: AdminWriteDb<section::Footer, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_footer_link_impl(admin.db(), Some(id), body).await
}

pub(super) async fn move_footer_link(
    admin: AdminWriteDb<section::Footer, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let req: MoveDirectionRequest = parse_admin_json(&body)?;
    let is_up = req.is_up()?;

    let col_sql = db.q(sql!("SELECT column_num FROM {footer_links} WHERE id = ? LIMIT 1"));
    let Some(col_num) = sqlx::query_scalar::<_, i32>(&col_sql)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
    else {
        return Err(admin_error(
            StatusCode::NOT_FOUND,
            "Footer link not found.",
            "not_found",
        ));
    };

    let sel = db.q(sql!(
        "SELECT id, sort_order FROM {footer_links} WHERE column_num = ? ORDER BY sort_order, id"
    ));
    let rows = sqlx::query(&sel).bind(col_num).fetch_all(db.pool()).await?;
    let list: Vec<(i64, i64)> = rows
        .into_iter()
        .map(|r| (row_i64(&r, "id"), row_i64(&r, "sort_order")))
        .collect();
    let upd = db.q(sql!("UPDATE {footer_links} SET sort_order = ? WHERE id = ?"));
    swap_sort_order(db, &upd, &list, id, is_up).await?;
    Ok(Json(json!({ "ok": true })))
}

pub(super) async fn delete_footer_link(
    admin: AdminWriteDb<section::Footer, cap::Delete>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let del = db.q(sql!("DELETE FROM {footer_links} WHERE id = ?"));
    let r = sqlx::query(&del).bind(id).execute(db.pool()).await?;
    if r.rows_affected() > 0 {
        Ok(Json(json!({ "ok": true })))
    } else {
        Err(admin_error(
            StatusCode::NOT_FOUND,
            "Footer link not found.",
            "not_found",
        ))
    }
}
