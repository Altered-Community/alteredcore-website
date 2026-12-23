use serde_json::{Value, json};
use sql_macros::sql;
use sqlx::Row;
use sqlx::mysql::MySqlRow;

use crate::db::Database;
use crate::repositories::{fetch_sort_order_list, row_bool, row_datetime_opt, row_i64, row_opt_i64};

/// Convert an announcement DB row into API JSON.
pub fn announcement_row_to_json(r: &MySqlRow) -> Value {
    json!({
        "id": row_i64(r, "id"),
        "titleEn": r.try_get::<Option<String>, _>("title_en").ok().flatten().unwrap_or_default(),
        "titleFr": r.try_get::<Option<String>, _>("title_fr").ok().flatten().unwrap_or_default(),
        "textEn": r.try_get::<Option<String>, _>("text_en").ok().flatten().unwrap_or_default(),
        "textFr": r.try_get::<Option<String>, _>("text_fr").ok().flatten().unwrap_or_default(),
        "color": r.try_get::<String, _>("color").unwrap_or_else(|_| "info".into()),
        "icon": r.try_get::<Option<String>, _>("icon").ok().flatten().unwrap_or_default(),
        "linkUrl": r.try_get::<Option<String>, _>("link_url").ok().flatten(),
        "linkTarget": r.try_get::<Option<String>, _>("link_target").ok().flatten().unwrap_or_else(|| "_self".into()),
        "linkLabelEn": r.try_get::<Option<String>, _>("link_label_en").ok().flatten(),
        "linkLabelFr": r.try_get::<Option<String>, _>("link_label_fr").ok().flatten(),
        "isActive": row_bool(r, "is_active"),
        "sortOrder": row_i64(r, "sort_order"),
        "createdAt": row_datetime_opt(r, "created_at"),
    })
}

pub async fn list_announcements(db: &Database) -> Result<Vec<Value>, sqlx::Error> {
    let sql = db.q(sql!("SELECT * FROM {announcements} ORDER BY sort_order ASC, created_at DESC"));
    let rows = sqlx::query(&sql).fetch_all(db.pool()).await?;
    Ok(rows.iter().map(announcement_row_to_json).collect())
}

pub async fn load_announcement(db: &Database, id: i64) -> Result<Option<Value>, sqlx::Error> {
    let sql = db.q(sql!("SELECT * FROM {announcements} WHERE id = ? LIMIT 1"));
    Ok(sqlx::query(&sql)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
        .as_ref()
        .map(announcement_row_to_json))
}

/// Convert a navigation item DB row into API JSON.
pub fn nav_row_to_json(r: &MySqlRow, depth: Option<i32>) -> Value {
    let is_sep = row_bool(r, "is_separator");
    let is_hdr = row_bool(r, "is_section_header");
    let item_type = if is_sep {
        "separator"
    } else if is_hdr {
        "section_header"
    } else {
        "link"
    };
    let mut obj = json!({
        "id": row_i64(r, "id"),
        "parentId": row_opt_i64(r, "parent_id"),
        "itemType": item_type,
        "labelEn": r.try_get::<Option<String>, _>("label_en").ok().flatten().unwrap_or_default(),
        "labelFr": r.try_get::<Option<String>, _>("label_fr").ok().flatten().unwrap_or_default(),
        "descriptionEn": r.try_get::<Option<String>, _>("description_en").ok().flatten().unwrap_or_default(),
        "descriptionFr": r.try_get::<Option<String>, _>("description_fr").ok().flatten().unwrap_or_default(),
        "url": r.try_get::<Option<String>, _>("url").ok().flatten().unwrap_or_else(|| "#".into()),
        "icon": r.try_get::<Option<String>, _>("icon").ok().flatten().unwrap_or_default(),
        "sortOrder": row_i64(r, "sort_order"),
        "isVisible": row_bool(r, "is_visible"),
        "isIframe": row_bool(r, "is_iframe"),
        "isBlank": row_bool(r, "is_blank"),
        "isFullwidth": row_bool(r, "is_fullwidth"),
        "hideLabel": row_bool(r, "hide_label"),
        "isSidebarToggle": row_bool(r, "is_sidebar_toggle"),
        "isSeparator": is_sep,
        "isSectionHeader": is_hdr,
    });
    if let Some(d) = depth
        && let Some(map) = obj.as_object_mut()
    {
        map.insert("depth".to_string(), json!(d));
    }
    obj
}

pub async fn list_nav_rows(db: &Database) -> Result<Vec<MySqlRow>, sqlx::Error> {
    let sql = db.q(sql!("SELECT * FROM {nav_items} ORDER BY sort_order, id"));
    sqlx::query(&sql).fetch_all(db.pool()).await
}

pub async fn load_nav_item(db: &Database, id: i64) -> Result<Option<Value>, sqlx::Error> {
    let sql = db.q(sql!("SELECT * FROM {nav_items} WHERE id = ? LIMIT 1"));
    Ok(sqlx::query(&sql)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
        .as_ref()
        .map(|r| nav_row_to_json(r, None)))
}

/// Convert a sidebar item DB row into API JSON.
pub fn sidebar_row_to_json(r: &MySqlRow) -> Value {
    let is_sep = row_bool(r, "is_separator");
    let is_hdr = row_bool(r, "is_section_header");
    let item_type = if is_sep {
        "separator"
    } else if is_hdr {
        "section_header"
    } else {
        "link"
    };
    json!({
        "id": row_i64(r, "id"),
        "itemType": item_type,
        "labelEn": r.try_get::<Option<String>, _>("label_en").ok().flatten().unwrap_or_default(),
        "labelFr": r.try_get::<Option<String>, _>("label_fr").ok().flatten().unwrap_or_default(),
        "url": r.try_get::<Option<String>, _>("url").ok().flatten().unwrap_or_else(|| "#".into()),
        "icon": r.try_get::<Option<String>, _>("icon").ok().flatten().unwrap_or_default(),
        "sortOrder": row_i64(r, "sort_order"),
        "isVisible": row_bool(r, "is_visible"),
        "isSeparator": is_sep,
        "isSectionHeader": is_hdr,
        "isBlank": row_bool(r, "is_blank"),
    })
}

pub async fn list_sidebar_items(db: &Database) -> Result<Vec<Value>, sqlx::Error> {
    let sql = db.q(sql!("SELECT * FROM {sidebar_items} ORDER BY sort_order, id"));
    let rows = sqlx::query(&sql).fetch_all(db.pool()).await?;
    Ok(rows.iter().map(sidebar_row_to_json).collect())
}

pub async fn load_sidebar_item(db: &Database, id: i64) -> Result<Option<Value>, sqlx::Error> {
    let sql = db.q(sql!("SELECT * FROM {sidebar_items} WHERE id = ? LIMIT 1"));
    Ok(sqlx::query(&sql)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
        .as_ref()
        .map(sidebar_row_to_json))
}

pub async fn list_sidebar_sort_order(db: &Database) -> Result<Vec<(i64, i64)>, sqlx::Error> {
    let sql = db.q(sql!("SELECT id, sort_order FROM {sidebar_items} ORDER BY sort_order, id"));
    fetch_sort_order_list(db, &sql).await
}

/// Convert a user menu item DB row into API JSON.
pub fn user_menu_row_to_json(r: &MySqlRow) -> Value {
    let item_type: String = r.try_get("type").unwrap_or_else(|_| "link".into());
    let sys_key: Option<String> = r.try_get("system_key").ok().flatten();
    let admin_only = row_bool(r, "admin_only")
        || (item_type == "system" && sys_key.as_deref() == Some("admin"));
    json!({
        "id": row_i64(r, "id"),
        "type": item_type,
        "systemKey": sys_key,
        "labelEn": r.try_get::<Option<String>, _>("label_en").ok().flatten(),
        "labelFr": r.try_get::<Option<String>, _>("label_fr").ok().flatten(),
        "url": r.try_get::<Option<String>, _>("url").ok().flatten(),
        "icon": r.try_get::<Option<String>, _>("icon").ok().flatten(),
        "sortOrder": row_i64(r, "sort_order"),
        "isVisible": row_bool(r, "is_visible"),
        "adminOnly": admin_only,
    })
}

pub async fn list_user_menu_items(db: &Database) -> Result<Vec<Value>, sqlx::Error> {
    let sql = db.q(sql!("SELECT * FROM {user_menu_items} ORDER BY sort_order, id"));
    let rows = sqlx::query(&sql).fetch_all(db.pool()).await?;
    Ok(rows.iter().map(user_menu_row_to_json).collect())
}

pub async fn load_user_menu_item(db: &Database, id: i64) -> Result<Option<Value>, sqlx::Error> {
    let sql = db.q(sql!("SELECT * FROM {user_menu_items} WHERE id = ? LIMIT 1"));
    Ok(sqlx::query(&sql)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
        .as_ref()
        .map(user_menu_row_to_json))
}

pub async fn list_user_menu_sort_order(db: &Database) -> Result<Vec<(i64, i64)>, sqlx::Error> {
    let sql = db.q(sql!("SELECT id, sort_order FROM {user_menu_items} ORDER BY sort_order, id"));
    fetch_sort_order_list(db, &sql).await
}
