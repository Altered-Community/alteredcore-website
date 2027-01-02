use std::collections::{HashMap, HashSet};

use axum::Json;
use axum::body::Bytes;
use axum::extract::Path;
use axum::http::StatusCode;
use serde::Deserialize;
use serde_json::{Value, json};
use sql_macros::sql;

use crate::auth::extractors::SessionContext;
use crate::db::Database;
use crate::error::AppError;
use crate::repositories::menus::{
    list_nav_rows, list_sidebar_items, list_sidebar_sort_order, list_user_menu_items,
    list_user_menu_sort_order, load_nav_item, load_sidebar_item, load_user_menu_item,
    nav_row_to_json,
};

use super::super::{
    AdminReadDb, AdminWriteDb, MoveDirectionRequest, admin_error, admin_validation_error, cap,
    clamp_sort_order, is_safe_http_url, is_safe_url, parse_admin_json, row_bool, row_i64,
    row_opt_i64, section, swap_sort_order,
};

const MENU_LABEL_MAX_CHARS: usize = 100;
const MENU_URL_MAX_CHARS: usize = 500;
const MENU_ICON_MAX_CHARS: usize = 100;

struct NavValidationInput<'a> {
    label_en: &'a str,
    label_fr: &'a str,
    url: &'a str,
    icon: &'a str,
    is_sep: bool,
    is_hdr: bool,
    is_sidebar_toggle: bool,
    is_iframe: bool,
}

fn validate_nav_fields(input: &NavValidationInput<'_>, errors: &mut Vec<String>) {
    if !input.is_sep && input.label_en.is_empty() {
        errors.push("English label is required.".to_string());
    } else if input.label_en.chars().count() > MENU_LABEL_MAX_CHARS {
        errors.push(format!(
            "English label: {MENU_LABEL_MAX_CHARS} characters at most."
        ));
    }
    if !input.is_sep && input.label_fr.is_empty() {
        errors.push("French label is required.".to_string());
    } else if input.label_fr.chars().count() > MENU_LABEL_MAX_CHARS {
        errors.push(format!(
            "French label: {MENU_LABEL_MAX_CHARS} characters at most."
        ));
    }
    if !input.is_sep && !input.is_hdr && !input.is_sidebar_toggle && !input.url.is_empty() {
        if input.is_iframe {
            if !is_safe_http_url(input.url) {
                errors.push("Iframe URL must be a valid http(s) URL.".to_string());
            } else if input.url.chars().count() > MENU_URL_MAX_CHARS {
                errors.push(format!("URL: {MENU_URL_MAX_CHARS} characters at most."));
            }
        } else if !is_safe_url(input.url, true, true, false) {
            errors.push(
                "URL must be an http(s) URL, a safe relative path starting with \"/\", or \"#\"."
                    .to_string(),
            );
        } else if input.url.chars().count() > MENU_URL_MAX_CHARS {
            errors.push(format!("URL: {MENU_URL_MAX_CHARS} characters at most."));
        }
    }
    if input.icon.chars().count() > MENU_ICON_MAX_CHARS {
        errors.push(format!("Icon: {MENU_ICON_MAX_CHARS} characters at most."));
    }
}

struct SidebarValidationInput<'a> {
    label_en: &'a str,
    label_fr: &'a str,
    url: &'a str,
    icon: &'a str,
    is_sep: bool,
    is_hdr: bool,
}

fn validate_sidebar_fields(input: &SidebarValidationInput<'_>, errors: &mut Vec<String>) {
    if !input.is_sep && input.label_en.is_empty() {
        errors.push("English label is required.".to_string());
    } else if input.label_en.chars().count() > MENU_LABEL_MAX_CHARS {
        errors.push(format!(
            "English label: {MENU_LABEL_MAX_CHARS} characters at most."
        ));
    }
    if !input.is_sep && input.label_fr.is_empty() {
        errors.push("French label is required.".to_string());
    } else if input.label_fr.chars().count() > MENU_LABEL_MAX_CHARS {
        errors.push(format!(
            "French label: {MENU_LABEL_MAX_CHARS} characters at most."
        ));
    }
    if !input.is_sep && !input.is_hdr {
        if !is_safe_url(input.url, true, true, false) {
            errors.push(
                "URL must be an http(s) URL, a safe relative path starting with \"/\", or \"#\"."
                    .to_string(),
            );
        } else if input.url.chars().count() > MENU_URL_MAX_CHARS {
            errors.push(format!("URL: {MENU_URL_MAX_CHARS} characters at most."));
        }
    }
    if input.icon.chars().count() > MENU_ICON_MAX_CHARS {
        errors.push(format!("Icon: {MENU_ICON_MAX_CHARS} characters at most."));
    }
}

fn validate_user_menu_fields(
    label_en: &str,
    label_fr: &str,
    url: &str,
    icon: &str,
    errors: &mut Vec<String>,
) {
    if label_en.is_empty() {
        errors.push("English label is required.".to_string());
    } else if label_en.chars().count() > MENU_LABEL_MAX_CHARS {
        errors.push(format!(
            "English label: {MENU_LABEL_MAX_CHARS} characters at most."
        ));
    }
    if label_fr.chars().count() > MENU_LABEL_MAX_CHARS {
        errors.push(format!(
            "French label: {MENU_LABEL_MAX_CHARS} characters at most."
        ));
    }
    if !url.is_empty() {
        if !is_safe_url(url, true, true, false) {
            errors.push(
                "URL must be an http(s) URL, a safe relative path starting with \"/\", or \"#\"."
                    .to_string(),
            );
        } else if url.chars().count() > MENU_URL_MAX_CHARS {
            errors.push(format!("URL: {MENU_URL_MAX_CHARS} characters at most."));
        }
    }
    if icon.chars().count() > MENU_ICON_MAX_CHARS {
        errors.push(format!("Icon: {MENU_ICON_MAX_CHARS} characters at most."));
    }
}

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------

pub(super) async fn list_nav(admin: AdminReadDb<section::Nav>) -> Result<Json<Value>, AppError> {
    let rows = list_nav_rows(admin.db()).await?;

    // Build hierarchical order matching `admin/nav.php`: each top-level followed by its children.
    let mut top_level: Vec<&sqlx::mysql::MySqlRow> = Vec::new();
    let mut by_parent: HashMap<i64, Vec<&sqlx::mysql::MySqlRow>> = HashMap::new();
    for r in &rows {
        match row_opt_i64(r, "parent_id") {
            None => top_level.push(r),
            Some(pid) => by_parent.entry(pid).or_default().push(r),
        }
    }

    let mut items = Vec::with_capacity(rows.len());
    let mut visited_parents = HashSet::new();
    for parent in &top_level {
        let pid = row_i64(parent, "id");
        visited_parents.insert(pid);
        items.push(nav_row_to_json(parent, Some(0)));
        if let Some(children) = by_parent.get(&pid) {
            for child in children {
                items.push(nav_row_to_json(child, Some(1)));
            }
        }
    }
    for (pid, children) in &by_parent {
        if !visited_parents.contains(pid) {
            for child in children {
                items.push(nav_row_to_json(child, Some(1)));
            }
        }
    }

    Ok(Json(json!({ "items": items })))
}

pub(super) async fn get_nav(
    admin: AdminReadDb<section::Nav>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    match load_nav_item(admin.db(), id).await? {
        Some(item) => Ok(Json(json!({ "item": item }))),
        None => Err(admin_error(
            StatusCode::NOT_FOUND,
            "Navigation item not found.",
            "not_found",
        )),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct NavWritePayload {
    #[serde(default)]
    parent_id: Option<i64>,
    #[serde(default)]
    item_type: String,
    #[serde(default)]
    label_en: String,
    #[serde(default)]
    label_fr: String,
    #[serde(default)]
    description_en: String,
    #[serde(default)]
    description_fr: String,
    #[serde(default)]
    url: String,
    #[serde(default)]
    icon: String,
    #[serde(default)]
    sort_order: i32,
    #[serde(default)]
    is_visible: bool,
    #[serde(default)]
    is_iframe: bool,
    #[serde(default)]
    is_blank: bool,
    #[serde(default)]
    is_fullwidth: bool,
    #[serde(default)]
    hide_label: bool,
}

async fn save_nav_impl(
    db: &Database,
    ctx: &SessionContext,
    id: Option<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    let payload: NavWritePayload = parse_admin_json(&body)?;

    let is_sidebar_toggle = if let Some(nid) = id {
        let sel = db.q(sql!("SELECT is_sidebar_toggle FROM {nav_items} WHERE id = ? LIMIT 1"));
        let row = sqlx::query(&sel).bind(nid).fetch_optional(db.pool()).await?;
        match row {
            Some(r) => row_bool(&r, "is_sidebar_toggle"),
            None => {
                return Err(admin_error(
                    StatusCode::NOT_FOUND,
                    "Navigation item not found.",
                    "not_found",
                ));
            }
        }
    } else {
        false
    };

    let is_sep = payload.item_type == "separator";
    let is_hdr = payload.item_type == "section_header";
    let desc_en: String = if is_sep || is_hdr {
        String::new()
    } else {
        payload.description_en.trim().chars().take(160).collect()
    };
    let desc_fr: String = if is_sep || is_hdr {
        String::new()
    } else {
        payload.description_fr.trim().chars().take(160).collect()
    };
    let label_en = payload.label_en.trim().to_string();
    let label_fr = payload.label_fr.trim().to_string();
    let url = if is_sep || is_hdr || is_sidebar_toggle {
        "#".to_string()
    } else {
        payload.url.trim().to_string()
    };
    let icon = payload.icon.trim().to_string();
    let sort_order = clamp_sort_order(payload.sort_order);
    let is_visible = ctx.admin.can_publish("nav") && payload.is_visible;
    let is_iframe = !is_sep && !is_hdr && payload.is_iframe;
    let is_blank = !is_sep && !is_hdr && payload.is_blank;
    let is_fullwidth = !is_sep && !is_hdr && payload.is_fullwidth;
    let hide_label = !is_sep && payload.hide_label;

    // Validate parentId belongs to an existing top-level item and is not self
    let top_sql = db.q(sql!("SELECT id FROM {nav_items} WHERE parent_id IS NULL"));
    let top_ids: Vec<i64> = sqlx::query(&top_sql)
        .fetch_all(db.pool())
        .await
        .unwrap_or_default()
        .iter()
        .map(|r| row_i64(r, "id"))
        .collect();
    let parent_id = payload
        .parent_id
        .filter(|pid| Some(*pid) != id && top_ids.contains(pid));

    let mut errors = Vec::new();
    validate_nav_fields(
        &NavValidationInput {
            label_en: &label_en,
            label_fr: &label_fr,
            url: &url,
            icon: &icon,
            is_sep,
            is_hdr,
            is_sidebar_toggle,
            is_iframe,
        },
        &mut errors,
    );
    if !errors.is_empty() {
        return Err(admin_validation_error(errors));
    }

    let saved_id = if let Some(nid) = id {
        let sql = db.q(sql!(
            "UPDATE {nav_items} SET parent_id = ?, label_en = ?, label_fr = ?, \
             description_en = ?, description_fr = ?, url = ?, icon = ?, sort_order = ?, \
             is_visible = ?, is_iframe = ?, is_blank = ?, is_fullwidth = ?, hide_label = ?, \
             is_separator = ?, is_section_header = ? WHERE id = ?"
        ));
        sqlx::query(&sql)
            .bind(parent_id)
            .bind(&label_en)
            .bind(&label_fr)
            .bind(&desc_en)
            .bind(&desc_fr)
            .bind(&url)
            .bind(&icon)
            .bind(sort_order)
            .bind(i8::from(is_visible))
            .bind(i8::from(is_iframe))
            .bind(i8::from(is_blank))
            .bind(i8::from(is_fullwidth))
            .bind(i8::from(hide_label))
            .bind(i8::from(is_sep))
            .bind(i8::from(is_hdr))
            .bind(nid)
            .execute(db.pool())
            .await?;
        nid
    } else {
        let sql = db.q(sql!(
            "INSERT INTO {nav_items} \
             (parent_id, label_en, label_fr, description_en, description_fr, url, icon, \
              sort_order, is_visible, is_iframe, is_blank, is_fullwidth, hide_label, \
              is_separator, is_section_header) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ));
        sqlx::query(&sql)
            .bind(parent_id)
            .bind(&label_en)
            .bind(&label_fr)
            .bind(&desc_en)
            .bind(&desc_fr)
            .bind(&url)
            .bind(&icon)
            .bind(sort_order)
            .bind(i8::from(is_visible))
            .bind(i8::from(is_iframe))
            .bind(i8::from(is_blank))
            .bind(i8::from(is_fullwidth))
            .bind(i8::from(hide_label))
            .bind(i8::from(is_sep))
            .bind(i8::from(is_hdr))
            .execute(db.pool())
            .await?
            .last_insert_id() as i64
    };

    let item = load_nav_item(db, saved_id)
        .await?
        .unwrap_or_else(|| json!({ "id": saved_id }));
    let status = if id.is_some() {
        StatusCode::OK
    } else {
        StatusCode::CREATED
    };
    Ok((status, Json(json!({ "item": item }))))
}

pub(super) async fn create_nav(
    admin: AdminWriteDb<section::Nav, cap::Create>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_nav_impl(admin.db(), &admin.ctx, None, body).await
}

pub(super) async fn update_nav(
    admin: AdminWriteDb<section::Nav, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_nav_impl(admin.db(), &admin.ctx, Some(id), body).await
}

pub(super) async fn toggle_nav(
    admin: AdminWriteDb<section::Nav, cap::Publish>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let upd = db.q(sql!("UPDATE {nav_items} SET is_visible = 1 - is_visible WHERE id = ?"));
    let r = sqlx::query(&upd).bind(id).execute(db.pool()).await?;
    if r.rows_affected() == 0 {
        return Err(admin_error(
            StatusCode::NOT_FOUND,
            "Navigation item not found.",
            "not_found",
        ));
    }
    let sel = db.q(sql!("SELECT is_visible FROM {nav_items} WHERE id = ?"));
    let vis = sqlx::query_scalar::<_, i8>(&sel)
        .bind(id)
        .fetch_optional(db.pool())
        .await
        .ok()
        .flatten()
        .unwrap_or(0)
        != 0;
    Ok(Json(json!({ "id": id, "isVisible": vis })))
}

pub(super) async fn move_nav(
    admin: AdminWriteDb<section::Nav, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let req: MoveDirectionRequest = parse_admin_json(&body)?;
    let is_up = req.is_up()?;

    let p_sql = db.q(sql!("SELECT parent_id FROM {nav_items} WHERE id = ? LIMIT 1"));
    let Some(prow) = sqlx::query(&p_sql)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
    else {
        return Err(admin_error(
            StatusCode::NOT_FOUND,
            "Navigation item not found.",
            "not_found",
        ));
    };
    let parent_id = row_opt_i64(&prow, "parent_id");

    let rows = match parent_id {
        None => {
            let s = db.q(sql!(
                "SELECT id, sort_order FROM {nav_items} WHERE parent_id IS NULL ORDER BY sort_order, id"
            ));
            sqlx::query(&s).fetch_all(db.pool()).await?
        }
        Some(pid) => {
            let s = db.q(sql!(
                "SELECT id, sort_order FROM {nav_items} WHERE parent_id = ? ORDER BY sort_order, id"
            ));
            sqlx::query(&s).bind(pid).fetch_all(db.pool()).await?
        }
    };
    let list: Vec<(i64, i64)> = rows
        .into_iter()
        .map(|r| (row_i64(&r, "id"), row_i64(&r, "sort_order")))
        .collect();
    let upd = db.q(sql!("UPDATE {nav_items} SET sort_order = ? WHERE id = ?"));
    swap_sort_order(db, &upd, &list, id, is_up).await?;
    Ok(Json(json!({ "ok": true })))
}

pub(super) async fn delete_nav(
    admin: AdminWriteDb<section::Nav, cap::Delete>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let chk = db.q(sql!("SELECT is_sidebar_toggle FROM {nav_items} WHERE id = ? LIMIT 1"));
    let Some(row) = sqlx::query(&chk).bind(id).fetch_optional(db.pool()).await? else {
        return Err(admin_error(
            StatusCode::NOT_FOUND,
            "Navigation item not found.",
            "not_found",
        ));
    };
    if row_bool(&row, "is_sidebar_toggle") {
        return Err(admin_error(
            StatusCode::BAD_REQUEST,
            "The sidebar button cannot be deleted. Manage it from the Sidebar admin page.",
            "sidebar_toggle_protected",
        ));
    }
    let del = db.q(sql!("DELETE FROM {nav_items} WHERE id = ?"));
    sqlx::query(&del).bind(id).execute(db.pool()).await?;
    Ok(Json(json!({ "ok": true })))
}

// ---------------------------------------------------------------------------
// Sidebar
// ---------------------------------------------------------------------------

pub(super) async fn list_sidebar(
    admin: AdminReadDb<section::Sidebar>,
) -> Result<Json<Value>, AppError> {
    let items = list_sidebar_items(admin.db()).await?;
    Ok(Json(json!({ "items": items })))
}

pub(super) async fn get_sidebar(
    admin: AdminReadDb<section::Sidebar>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    match load_sidebar_item(admin.db(), id).await? {
        Some(item) => Ok(Json(json!({ "item": item }))),
        None => Err(admin_error(
            StatusCode::NOT_FOUND,
            "Sidebar item not found.",
            "not_found",
        )),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SidebarWritePayload {
    #[serde(default)]
    item_type: String,
    #[serde(default)]
    label_en: String,
    #[serde(default)]
    label_fr: String,
    #[serde(default)]
    url: String,
    #[serde(default)]
    icon: String,
    #[serde(default)]
    sort_order: i32,
    #[serde(default)]
    is_visible: bool,
    #[serde(default)]
    is_blank: bool,
}

async fn save_sidebar_impl(
    db: &Database,
    ctx: &SessionContext,
    id: Option<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    let payload: SidebarWritePayload = parse_admin_json(&body)?;

    let is_sep = payload.item_type == "separator";
    let is_hdr = !is_sep && payload.item_type == "section_header";
    let label_en = payload.label_en.trim().to_string();
    let label_fr = payload.label_fr.trim().to_string();
    let url = if is_sep || is_hdr {
        "#".to_string()
    } else {
        let u = payload.url.trim();
        if u.is_empty() {
            "#".to_string()
        } else {
            u.to_string()
        }
    };
    let icon = payload.icon.trim().to_string();
    let sort_order = clamp_sort_order(payload.sort_order);
    let is_visible = ctx.admin.can_publish("sidebar") && payload.is_visible;

    let mut errors = Vec::new();
    validate_sidebar_fields(
        &SidebarValidationInput {
            label_en: &label_en,
            label_fr: &label_fr,
            url: &url,
            icon: &icon,
            is_sep,
            is_hdr,
        },
        &mut errors,
    );
    if !errors.is_empty() {
        return Err(admin_validation_error(errors));
    }

    let saved_id = if let Some(sid) = id {
        let sql = db.q(sql!(
            "UPDATE {sidebar_items} \
             SET label_en = ?, label_fr = ?, url = ?, icon = ?, sort_order = ?, \
                 is_visible = ?, is_separator = ?, is_section_header = ?, is_blank = ? \
             WHERE id = ?"
        ));
        sqlx::query(&sql)
            .bind(&label_en)
            .bind(&label_fr)
            .bind(&url)
            .bind(&icon)
            .bind(sort_order)
            .bind(i8::from(is_visible))
            .bind(i8::from(is_sep))
            .bind(i8::from(is_hdr))
            .bind(i8::from(payload.is_blank))
            .bind(sid)
            .execute(db.pool())
            .await?;
        sid
    } else {
        let sql = db.q(sql!(
            "INSERT INTO {sidebar_items} \
             (label_en, label_fr, url, icon, sort_order, is_visible, is_separator, is_section_header, is_blank) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ));
        sqlx::query(&sql)
            .bind(&label_en)
            .bind(&label_fr)
            .bind(&url)
            .bind(&icon)
            .bind(sort_order)
            .bind(i8::from(is_visible))
            .bind(i8::from(is_sep))
            .bind(i8::from(is_hdr))
            .bind(i8::from(payload.is_blank))
            .execute(db.pool())
            .await?
            .last_insert_id() as i64
    };

    let item = load_sidebar_item(db, saved_id)
        .await?
        .ok_or_else(|| admin_error(StatusCode::NOT_FOUND, "Sidebar item not found.", "not_found"))?;
    let status = if id.is_some() {
        StatusCode::OK
    } else {
        StatusCode::CREATED
    };
    Ok((status, Json(json!({ "item": item }))))
}

pub(super) async fn create_sidebar(
    admin: AdminWriteDb<section::Sidebar, cap::Create>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_sidebar_impl(admin.db(), &admin.ctx, None, body).await
}

pub(super) async fn update_sidebar(
    admin: AdminWriteDb<section::Sidebar, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_sidebar_impl(admin.db(), &admin.ctx, Some(id), body).await
}

pub(super) async fn toggle_sidebar(
    admin: AdminWriteDb<section::Sidebar, cap::Publish>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let upd = db.q(sql!("UPDATE {sidebar_items} SET is_visible = 1 - is_visible WHERE id = ?"));
    let r = sqlx::query(&upd).bind(id).execute(db.pool()).await?;
    if r.rows_affected() == 0 {
        return Err(admin_error(
            StatusCode::NOT_FOUND,
            "Sidebar item not found.",
            "not_found",
        ));
    }
    let sel = db.q(sql!("SELECT is_visible FROM {sidebar_items} WHERE id = ?"));
    let vis = sqlx::query_scalar::<_, i8>(&sel)
        .bind(id)
        .fetch_optional(db.pool())
        .await
        .ok()
        .flatten()
        .unwrap_or(0)
        != 0;
    Ok(Json(json!({ "id": id, "isVisible": vis })))
}

pub(super) async fn move_sidebar(
    admin: AdminWriteDb<section::Sidebar, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let req: MoveDirectionRequest = parse_admin_json(&body)?;
    let is_up = req.is_up()?;

    let list = list_sidebar_sort_order(db).await?;
    let upd = db.q(sql!("UPDATE {sidebar_items} SET sort_order = ? WHERE id = ?"));
    swap_sort_order(db, &upd, &list, id, is_up).await?;
    Ok(Json(json!({ "ok": true })))
}

pub(super) async fn delete_sidebar(
    admin: AdminWriteDb<section::Sidebar, cap::Delete>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let del = db.q(sql!("DELETE FROM {sidebar_items} WHERE id = ?"));
    let r = sqlx::query(&del).bind(id).execute(db.pool()).await?;
    if r.rows_affected() > 0 {
        Ok(Json(json!({ "ok": true })))
    } else {
        Err(admin_error(
            StatusCode::NOT_FOUND,
            "Sidebar item not found.",
            "not_found",
        ))
    }
}

// ---------------------------------------------------------------------------
// User Menu
// ---------------------------------------------------------------------------

pub(super) async fn list_user_menu(
    admin: AdminReadDb<section::UserMenu>,
) -> Result<Json<Value>, AppError> {
    let items = list_user_menu_items(admin.db()).await?;
    Ok(Json(json!({ "items": items })))
}

pub(super) async fn get_user_menu(
    admin: AdminReadDb<section::UserMenu>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    match load_user_menu_item(admin.db(), id).await? {
        Some(item) => Ok(Json(json!({ "item": item }))),
        None => Err(admin_error(
            StatusCode::NOT_FOUND,
            "User menu item not found.",
            "not_found",
        )),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UserMenuWritePayload {
    #[serde(default)]
    r#type: Option<String>,
    #[serde(default)]
    label_en: String,
    #[serde(default)]
    label_fr: String,
    #[serde(default)]
    url: String,
    #[serde(default)]
    icon: String,
    #[serde(default)]
    sort_order: Option<i32>,
    #[serde(default)]
    admin_only: bool,
}

pub(super) async fn create_user_menu(
    admin: AdminWriteDb<section::UserMenu, cap::Create>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    let db = admin.db();
    let payload: UserMenuWritePayload = parse_admin_json(&body)?;

    let kind = payload.r#type.as_deref().unwrap_or("link");
    let max_sql = db.q(sql!("SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM {user_menu_items}"));
    let next_order = sqlx::query_scalar::<_, i64>(&max_sql)
        .fetch_one(db.pool())
        .await
        .unwrap_or(0) as i32
        + 10;

    let saved_id = if kind == "separator" {
        let sql = db.q(sql!("INSERT INTO {user_menu_items} (type, sort_order) VALUES ('separator', ?)"));
        sqlx::query(&sql)
            .bind(clamp_sort_order(payload.sort_order.unwrap_or(next_order)))
            .execute(db.pool())
            .await?
            .last_insert_id() as i64
    } else {
        let label_en = payload.label_en.trim().to_string();
        let label_fr = payload.label_fr.trim().to_string();
        let url = payload.url.trim().to_string();
        let icon = payload.icon.trim().to_string();
        let sort_order = clamp_sort_order(payload.sort_order.unwrap_or(next_order));

        let mut errors = Vec::new();
        validate_user_menu_fields(&label_en, &label_fr, &url, &icon, &mut errors);
        if !errors.is_empty() {
            return Err(admin_validation_error(errors));
        }
        let sql = db.q(sql!(
            "INSERT INTO {user_menu_items} \
             (type, label_en, label_fr, url, icon, sort_order, admin_only) \
             VALUES ('link', ?, ?, ?, ?, ?, ?)"
        ));
        sqlx::query(&sql)
            .bind(&label_en)
            .bind(&label_fr)
            .bind(&url)
            .bind(&icon)
            .bind(sort_order)
            .bind(i8::from(payload.admin_only))
            .execute(db.pool())
            .await?
            .last_insert_id() as i64
    };

    let item = load_user_menu_item(db, saved_id)
        .await?
        .unwrap_or_else(|| json!({ "id": saved_id }));
    Ok((StatusCode::CREATED, Json(json!({ "item": item }))))
}

pub(super) async fn update_user_menu(
    admin: AdminWriteDb<section::UserMenu, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let payload: UserMenuWritePayload = parse_admin_json(&body)?;

    let chk = db.q(sql!("SELECT type FROM {user_menu_items} WHERE id = ? LIMIT 1"));
    let Some(existing_type) = sqlx::query_scalar::<_, String>(&chk)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
    else {
        return Err(admin_error(
            StatusCode::NOT_FOUND,
            "User menu item not found.",
            "not_found",
        ));
    };
    if existing_type != "link" {
        return Err(admin_error(
            StatusCode::BAD_REQUEST,
            "System items and separators cannot be edited.",
            "system_item_protected",
        ));
    }

    let label_en = payload.label_en.trim().to_string();
    let label_fr = payload.label_fr.trim().to_string();
    let url = payload.url.trim().to_string();
    let icon = payload.icon.trim().to_string();
    let sort_order = clamp_sort_order(payload.sort_order.unwrap_or(0));

    let mut errors = Vec::new();
    validate_user_menu_fields(&label_en, &label_fr, &url, &icon, &mut errors);
    if !errors.is_empty() {
        return Err(admin_validation_error(errors));
    }

    let upd = db.q(sql!(
        "UPDATE {user_menu_items} \
         SET label_en = ?, label_fr = ?, url = ?, icon = ?, sort_order = ?, admin_only = ? \
         WHERE id = ? AND type = 'link'"
    ));
    sqlx::query(&upd)
        .bind(&label_en)
        .bind(&label_fr)
        .bind(&url)
        .bind(&icon)
        .bind(sort_order)
        .bind(i8::from(payload.admin_only))
        .bind(id)
        .execute(db.pool())
        .await?;

    let item = load_user_menu_item(db, id)
        .await?
        .unwrap_or_else(|| json!({ "id": id }));
    Ok(Json(json!({ "item": item })))
}

pub(super) async fn toggle_user_menu(
    admin: AdminWriteDb<section::UserMenu, cap::Publish>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let upd = db.q(sql!("UPDATE {user_menu_items} SET is_visible = 1 - is_visible WHERE id = ?"));
    let r = sqlx::query(&upd).bind(id).execute(db.pool()).await?;
    if r.rows_affected() == 0 {
        return Err(admin_error(
            StatusCode::NOT_FOUND,
            "User menu item not found.",
            "not_found",
        ));
    }
    let sel = db.q(sql!("SELECT is_visible FROM {user_menu_items} WHERE id = ?"));
    let vis = sqlx::query_scalar::<_, i8>(&sel)
        .bind(id)
        .fetch_optional(db.pool())
        .await
        .ok()
        .flatten()
        .unwrap_or(0)
        != 0;
    Ok(Json(json!({ "id": id, "isVisible": vis })))
}

pub(super) async fn move_user_menu(
    admin: AdminWriteDb<section::UserMenu, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let req: MoveDirectionRequest = parse_admin_json(&body)?;
    let is_up = req.is_up()?;

    let list = list_user_menu_sort_order(db).await?;
    let upd = db.q(sql!("UPDATE {user_menu_items} SET sort_order = ? WHERE id = ?"));
    swap_sort_order(db, &upd, &list, id, is_up).await?;
    Ok(Json(json!({ "ok": true })))
}

pub(super) async fn delete_user_menu(
    admin: AdminWriteDb<section::UserMenu, cap::Delete>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let chk = db.q(sql!("SELECT type FROM {user_menu_items} WHERE id = ? LIMIT 1"));
    let Some(item_type) = sqlx::query_scalar::<_, String>(&chk)
        .bind(id)
        .fetch_optional(db.pool())
        .await?
    else {
        return Err(admin_error(
            StatusCode::NOT_FOUND,
            "User menu item not found.",
            "not_found",
        ));
    };
    if item_type == "system" {
        return Err(admin_error(
            StatusCode::BAD_REQUEST,
            "System user menu items cannot be deleted.",
            "system_item_protected",
        ));
    }
    let del = db.q(sql!("DELETE FROM {user_menu_items} WHERE id = ? AND type != 'system'"));
    sqlx::query(&del).bind(id).execute(db.pool()).await?;
    Ok(Json(json!({ "ok": true })))
}

#[cfg(test)]
mod tests {
    use super::{
        MENU_ICON_MAX_CHARS, MENU_LABEL_MAX_CHARS, MENU_URL_MAX_CHARS, NavValidationInput,
        SidebarValidationInput, validate_nav_fields, validate_sidebar_fields,
        validate_user_menu_fields,
    };

    #[test]
    fn validate_nav_sidebar_and_user_menu_enforce_column_limits() {
        let ok_label = "L".repeat(MENU_LABEL_MAX_CHARS);
        let ok_url = format!("/{}", "a".repeat(MENU_URL_MAX_CHARS - 1));
        let ok_icon = "i".repeat(MENU_ICON_MAX_CHARS);
        let long_label = "L".repeat(MENU_LABEL_MAX_CHARS + 1);
        let long_url = format!("/{}", "a".repeat(MENU_URL_MAX_CHARS));
        let long_icon = "i".repeat(MENU_ICON_MAX_CHARS + 1);

        let mut errs = Vec::new();
        validate_nav_fields(
            &NavValidationInput {
                label_en: &ok_label,
                label_fr: &ok_label,
                url: &ok_url,
                icon: &ok_icon,
                is_sep: false,
                is_hdr: false,
                is_sidebar_toggle: false,
                is_iframe: false,
            },
            &mut errs,
        );
        assert!(errs.is_empty(), "nav ok failed: {errs:?}");

        validate_nav_fields(
            &NavValidationInput {
                label_en: &long_label,
                label_fr: &long_label,
                url: &long_url,
                icon: &long_icon,
                is_sep: false,
                is_hdr: false,
                is_sidebar_toggle: false,
                is_iframe: false,
            },
            &mut errs,
        );
        assert_eq!(errs.len(), 4, "nav overlong: {errs:?}");

        let mut sb_errs = Vec::new();
        validate_sidebar_fields(
            &SidebarValidationInput {
                label_en: &long_label,
                label_fr: &long_label,
                url: &long_url,
                icon: &long_icon,
                is_sep: false,
                is_hdr: false,
            },
            &mut sb_errs,
        );
        assert_eq!(sb_errs.len(), 4, "sidebar overlong: {sb_errs:?}");

        let mut um_ok = Vec::new();
        validate_user_menu_fields(&ok_label, &ok_label, &ok_url, &ok_icon, &mut um_ok);
        assert!(um_ok.is_empty(), "user menu ok failed: {um_ok:?}");

        let mut um_errs = Vec::new();
        validate_user_menu_fields(&long_label, &long_label, &long_url, &long_icon, &mut um_errs);
        assert_eq!(um_errs.len(), 4, "user menu overlong: {um_errs:?}");
    }
}
