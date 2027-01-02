use std::sync::OnceLock;

use axum::Json;
use axum::body::Bytes;
use axum::extract::Path;
use axum::http::StatusCode;
use regex::Regex;
use serde::Deserialize;
use serde_json::{Value, json};
use sql_macros::sql;

use crate::db::Database;
use crate::error::AppError;
use crate::repositories::menus::{list_announcements as repo_list_announcements, load_announcement};

use super::super::{
    AdminReadDb, AdminWriteDb, admin_error, admin_validation_error, cap, clamp_sort_order,
    is_safe_url, parse_admin_json, section,
};

const ANNOUNCEMENT_COLORS: &[&str] = &[
    "primary",
    "secondary",
    "success",
    "danger",
    "warning",
    "info",
    "light",
    "dark",
];

pub(super) async fn list_announcements(
    admin: AdminReadDb<section::Announcement>,
) -> Result<Json<Value>, AppError> {
    let items = repo_list_announcements(admin.db()).await?;
    Ok(Json(json!({ "items": items })))
}

pub(super) async fn get_announcement(
    admin: AdminReadDb<section::Announcement>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    match load_announcement(admin.db(), id).await? {
        Some(item) => Ok(Json(json!({ "item": item }))),
        None => Err(admin_error(
            StatusCode::NOT_FOUND,
            "Announcement not found.",
            "not_found",
        )),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AnnouncementWritePayload {
    #[serde(default)]
    title_en: String,
    #[serde(default)]
    title_fr: String,
    #[serde(default)]
    text_en: String,
    #[serde(default)]
    text_fr: String,
    #[serde(default)]
    color: String,
    #[serde(default)]
    icon: String,
    #[serde(default)]
    sort_order: i32,
    #[serde(default)]
    link_url: Option<String>,
    #[serde(default)]
    link_target: String,
    #[serde(default)]
    link_label_en: Option<String>,
    #[serde(default)]
    link_label_fr: Option<String>,
}

const ANNOUNCEMENT_TITLE_MAX_CHARS: usize = 200;
const ANNOUNCEMENT_TEXT_MAX_BYTES: usize = 65_535;
const ANNOUNCEMENT_ICON_MAX_CHARS: usize = 100;
const ANNOUNCEMENT_LINK_URL_MAX_CHARS: usize = 500;
const ANNOUNCEMENT_LINK_LABEL_MAX_CHARS: usize = 200;

struct AnnouncementValidationInput<'a> {
    title_en: &'a str,
    title_fr: &'a str,
    text_en: &'a str,
    text_fr: &'a str,
    raw_icon: &'a str,
    link_url: Option<&'a str>,
    link_label_en: Option<&'a str>,
    link_label_fr: Option<&'a str>,
}

fn validate_announcement_fields(
    input: &AnnouncementValidationInput<'_>,
    errors: &mut Vec<String>,
) {
    if input.title_en.is_empty()
        && input.title_fr.is_empty()
        && input.text_en.is_empty()
        && input.text_fr.is_empty()
    {
        errors.push("At least one title or text field must be filled in.".to_string());
    }
    if input.title_en.chars().count() > ANNOUNCEMENT_TITLE_MAX_CHARS {
        errors.push(format!(
            "English title: {ANNOUNCEMENT_TITLE_MAX_CHARS} characters at most."
        ));
    }
    if input.title_fr.chars().count() > ANNOUNCEMENT_TITLE_MAX_CHARS {
        errors.push(format!(
            "French title: {ANNOUNCEMENT_TITLE_MAX_CHARS} characters at most."
        ));
    }
    if input.text_en.len() > ANNOUNCEMENT_TEXT_MAX_BYTES {
        errors.push(format!(
            "English text exceeds the maximum size ({ANNOUNCEMENT_TEXT_MAX_BYTES} bytes)."
        ));
    }
    if input.text_fr.len() > ANNOUNCEMENT_TEXT_MAX_BYTES {
        errors.push(format!(
            "French text exceeds the maximum size ({ANNOUNCEMENT_TEXT_MAX_BYTES} bytes)."
        ));
    }
    if input.raw_icon.chars().count() > ANNOUNCEMENT_ICON_MAX_CHARS {
        errors.push(format!(
            "Icon: {ANNOUNCEMENT_ICON_MAX_CHARS} characters at most."
        ));
    }
    if let Some(lu) = input.link_url {
        if !is_safe_url(lu, true, true, false) {
            errors.push(
                "Link URL must be an http(s) URL or a safe relative path starting with \"/\"."
                    .to_string(),
            );
        } else if lu.chars().count() > ANNOUNCEMENT_LINK_URL_MAX_CHARS {
            errors.push(format!(
                "Link URL: {ANNOUNCEMENT_LINK_URL_MAX_CHARS} characters at most."
            ));
        }
    }
    if input
        .link_label_en
        .is_some_and(|l| l.chars().count() > ANNOUNCEMENT_LINK_LABEL_MAX_CHARS)
    {
        errors.push(format!(
            "English link label: {ANNOUNCEMENT_LINK_LABEL_MAX_CHARS} characters at most."
        ));
    }
    if input
        .link_label_fr
        .is_some_and(|l| l.chars().count() > ANNOUNCEMENT_LINK_LABEL_MAX_CHARS)
    {
        errors.push(format!(
            "French link label: {ANNOUNCEMENT_LINK_LABEL_MAX_CHARS} characters at most."
        ));
    }
}

async fn save_announcement_impl(
    db: &Database,
    id: Option<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    let payload: AnnouncementWritePayload = parse_admin_json(&body)?;

    let color = if ANNOUNCEMENT_COLORS.contains(&payload.color.trim()) {
        payload.color.trim().to_string()
    } else {
        "info".to_string()
    };
    static ICON_RE: OnceLock<Regex> = OnceLock::new();
    let icon_re = ICON_RE.get_or_init(|| Regex::new(r"^[\w\s-]+$").unwrap());
    let raw_icon = payload.icon.trim();
    let icon = if raw_icon.is_empty() || icon_re.is_match(raw_icon) {
        raw_icon.to_string()
    } else {
        "info".to_string()
    };

    let title_en = payload.title_en.trim().to_string();
    let title_fr = payload.title_fr.trim().to_string();
    let text_en = payload.text_en.trim().to_string();
    let text_fr = payload.text_fr.trim().to_string();
    let link_url = payload
        .link_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let link_target = if payload.link_target.trim() == "_blank" {
        "_blank"
    } else {
        "_self"
    };
    let link_label_en = payload
        .link_label_en
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let link_label_fr = payload
        .link_label_fr
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let sort_order = clamp_sort_order(payload.sort_order);

    let mut errors = Vec::new();
    validate_announcement_fields(
        &AnnouncementValidationInput {
            title_en: &title_en,
            title_fr: &title_fr,
            text_en: &text_en,
            text_fr: &text_fr,
            raw_icon,
            link_url: link_url.as_deref(),
            link_label_en: link_label_en.as_deref(),
            link_label_fr: link_label_fr.as_deref(),
        },
        &mut errors,
    );
    if !errors.is_empty() {
        return Err(admin_validation_error(errors));
    }

    let saved_id = if let Some(aid) = id {
        let sql = db.q(sql!(
            "UPDATE {announcements} \
             SET title_en = ?, title_fr = ?, text_en = ?, text_fr = ?, color = ?, icon = ?, \
                 sort_order = ?, link_url = ?, link_target = ?, link_label_en = ?, link_label_fr = ? \
             WHERE id = ?"
        ));
        sqlx::query(&sql)
            .bind(&title_en)
            .bind(&title_fr)
            .bind(&text_en)
            .bind(&text_fr)
            .bind(&color)
            .bind(&icon)
            .bind(sort_order)
            .bind(&link_url)
            .bind(link_target)
            .bind(&link_label_en)
            .bind(&link_label_fr)
            .bind(aid)
            .execute(db.pool())
            .await?;
        aid
    } else {
        let sql = db.q(sql!(
            "INSERT INTO {announcements} \
             (title_en, title_fr, text_en, text_fr, color, icon, sort_order, \
              link_url, link_target, link_label_en, link_label_fr) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ));
        sqlx::query(&sql)
            .bind(&title_en)
            .bind(&title_fr)
            .bind(&text_en)
            .bind(&text_fr)
            .bind(&color)
            .bind(&icon)
            .bind(sort_order)
            .bind(&link_url)
            .bind(link_target)
            .bind(&link_label_en)
            .bind(&link_label_fr)
            .execute(db.pool())
            .await?
            .last_insert_id() as i64
    };

    let item = load_announcement(db, saved_id).await?.ok_or_else(|| {
        admin_error(
            StatusCode::NOT_FOUND,
            "Announcement not found.",
            "not_found",
        )
    })?;
    let status = if id.is_some() {
        StatusCode::OK
    } else {
        StatusCode::CREATED
    };
    Ok((status, Json(json!({ "item": item }))))
}

pub(super) async fn create_announcement(
    admin: AdminWriteDb<section::Announcement, cap::Create>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_announcement_impl(admin.db(), None, body).await
}

pub(super) async fn update_announcement(
    admin: AdminWriteDb<section::Announcement, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_announcement_impl(admin.db(), Some(id), body).await
}

pub(super) async fn toggle_announcement_active(
    admin: AdminWriteDb<section::Announcement, cap::Publish>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let sel = db.q(sql!("SELECT is_active FROM {announcements} WHERE id = ? LIMIT 1"));
    let Some(cur) = sqlx::query_scalar::<_, i8>(&sel)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
    else {
        return Err(admin_error(
            StatusCode::NOT_FOUND,
            "Announcement not found.",
            "not_found",
        ));
    };

    let next_active = cur == 0;
    if next_active {
        let mut tx = db.pool().begin().await?;
        let clear = db.q(sql!("UPDATE {announcements} SET is_active = 0"));
        sqlx::query(&clear).execute(&mut *tx).await?;
        let act = db.q(sql!("UPDATE {announcements} SET is_active = 1 WHERE id = ?"));
        sqlx::query(&act).bind(id).execute(&mut *tx).await?;
        tx.commit().await?;
    } else {
        let deact = db.q(sql!("UPDATE {announcements} SET is_active = 0 WHERE id = ?"));
        sqlx::query(&deact).bind(id).execute(db.pool()).await?;
    }
    Ok(Json(json!({ "id": id, "isActive": next_active })))
}

pub(super) async fn delete_announcement(
    admin: AdminWriteDb<section::Announcement, cap::Delete>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let del = db.q(sql!("DELETE FROM {announcements} WHERE id = ?"));
    let r = sqlx::query(&del).bind(id).execute(db.pool()).await?;
    if r.rows_affected() > 0 {
        Ok(Json(json!({ "ok": true })))
    } else {
        Err(admin_error(
            StatusCode::NOT_FOUND,
            "Announcement not found.",
            "not_found",
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::{
        ANNOUNCEMENT_ICON_MAX_CHARS, ANNOUNCEMENT_LINK_LABEL_MAX_CHARS,
        ANNOUNCEMENT_LINK_URL_MAX_CHARS, ANNOUNCEMENT_TEXT_MAX_BYTES, ANNOUNCEMENT_TITLE_MAX_CHARS,
        AnnouncementValidationInput, validate_announcement_fields,
    };

    #[test]
    fn validate_announcement_fields_enforces_column_limits() {
        let ok_title = "T".repeat(ANNOUNCEMENT_TITLE_MAX_CHARS);
        let ok_icon = "i".repeat(ANNOUNCEMENT_ICON_MAX_CHARS);
        let ok_url = format!("https://altered.re/{}", "a".repeat(ANNOUNCEMENT_LINK_URL_MAX_CHARS - 19));
        let ok_label = "L".repeat(ANNOUNCEMENT_LINK_LABEL_MAX_CHARS);
        let mut ok_errors = Vec::new();
        validate_announcement_fields(
            &AnnouncementValidationInput {
                title_en: &ok_title,
                title_fr: &ok_title,
                text_en: "hello",
                text_fr: "bonjour",
                raw_icon: &ok_icon,
                link_url: Some(&ok_url),
                link_label_en: Some(&ok_label),
                link_label_fr: Some(&ok_label),
            },
            &mut ok_errors,
        );
        assert!(ok_errors.is_empty(), "expected no errors, got {ok_errors:?}");

        let long_title = "T".repeat(ANNOUNCEMENT_TITLE_MAX_CHARS + 1);
        let long_text = "x".repeat(ANNOUNCEMENT_TEXT_MAX_BYTES + 1);
        let long_icon = "i".repeat(ANNOUNCEMENT_ICON_MAX_CHARS + 1);
        let long_url = format!("https://altered.re/{}", "a".repeat(ANNOUNCEMENT_LINK_URL_MAX_CHARS));
        let long_label = "L".repeat(ANNOUNCEMENT_LINK_LABEL_MAX_CHARS + 1);
        let mut errors = Vec::new();
        validate_announcement_fields(
            &AnnouncementValidationInput {
                title_en: &long_title,
                title_fr: &long_title,
                text_en: &long_text,
                text_fr: &long_text,
                raw_icon: &long_icon,
                link_url: Some(&long_url),
                link_label_en: Some(&long_label),
                link_label_fr: Some(&long_label),
            },
            &mut errors,
        );
        assert_eq!(errors.len(), 8, "expected 8 length errors, got {errors:?}");
    }
}
