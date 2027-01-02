use std::collections::{HashMap, HashSet};
use std::sync::{Arc, OnceLock};

use axum::body::Bytes;
use axum::extract::{Path, Query};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, patch, post, put};
use axum::{Json, Router};
use integrations::listmonk::is_valid_email;
use regex::Regex;
use serde::Deserialize;
use serde_json::{Value, json};
use sql_macros::sql;
use sqlx::Row;

use crate::auth::cipher::sha256_hex;
use crate::auth::extractors::SessionContext;
use crate::auth::rbac::{CORE_ADMIN_SECTIONS, UserGroup, is_card_section, load_group_by_id};
use crate::auth::session::unix_now;
use crate::error::AppError;
use crate::repositories::groups::{
    count_users_in_group, delete_group_by_id, fetch_all_groups_with_sections,
};
use crate::repositories::users::{
    admin_username_exists, delete_user_by_id, fetch_user_by_id, user_email, user_is_admin,
};
use crate::state::HostState;

use super::{
    AdminPanel, AdminRead, AdminReadDb, AdminWrite, AdminWriteDb, admin_error,
    admin_validation_error, cap, escape_like_pattern, group_exceeds_caller, is_true_super_admin,
    parse_admin_json, require_admin_csrf, require_db, require_true_super_admin, row_datetime_opt,
    row_i64, row_opt_i64, section, slugify,
};

pub fn router() -> Router<Arc<HostState>> {
    Router::new()
        // Users
        .route("/api/v1/admin/users", get(list_users).post(create_user))
        .route(
            "/api/v1/admin/users/force-logout-all",
            post(force_logout_all_users),
        )
        .route(
            "/api/v1/admin/users/{id}",
            get(get_user).put(update_user).delete(delete_user),
        )
        .route("/api/v1/admin/users/{id}/group", patch(set_user_group))
        // Groups
        .route("/api/v1/admin/groups/schema", get(get_group_schema))
        .route("/api/v1/admin/groups", get(list_groups).post(create_group))
        .route(
            "/api/v1/admin/groups/{id}",
            get(get_group).put(update_group).delete(delete_group),
        )
        // Features
        .route("/api/v1/admin/features", get(list_features))
        .route("/api/v1/admin/features/{featureId}", put(set_feature_active))
}

// ---------------------------------------------------------------------------
// Password Policy & Privilege Hierarchy Helpers
// ---------------------------------------------------------------------------

/// Validate password policy: >= 8 Unicode chars AND <= 72 UTF-8 bytes (bcrypt limit).
pub fn validate_admin_password(password: &str) -> Result<(), String> {
    if password.chars().count() < 8 {
        return Err("Password must be at least 8 characters long.".to_string());
    }
    if password.len() > 72 {
        return Err("Password must be at most 72 UTF-8 bytes long.".to_string());
    }
    Ok(())
}

fn caller_can_manage_group(ctx: &SessionContext, target: &UserGroup) -> bool {
    if is_true_super_admin(ctx) {
        return true;
    }
    let Some(ref real) = ctx.admin.real_group else {
        return false;
    };
    !group_exceeds_caller(target, real)
}

fn caller_self_id(ctx: &SessionContext) -> i64 {
    if let Some(ref u) = ctx.resolved_user {
        u.id
    } else {
        ctx.data.user_id.unwrap_or(0)
    }
}

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UsersListQuery {
    q: Option<String>,
    group: Option<String>,
    page: Option<i64>,
    page_size: Option<i64>,
}

async fn list_users(
    admin: AdminReadDb<section::Users>,
    Query(query): Query<UsersListQuery>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();

    let all_groups = fetch_all_groups_with_sections(db).await?;
    let groups_by_id: HashMap<i64, &UserGroup> = all_groups.iter().map(|g| (g.id, g)).collect();
    let true_sa = is_true_super_admin(&admin.ctx);
    let self_id = caller_self_id(&admin.ctx);
    let can_edit_section = admin.ctx.admin.can_edit("users");
    let can_delete_section = admin.ctx.admin.can_delete("users");

    let page_size = query.page_size.unwrap_or(20).clamp(1, 100);
    let req_page = query.page.unwrap_or(1).max(1);
    let search = query.q.as_deref().unwrap_or("").trim().to_string();
    let group_filter = query.group.as_deref().unwrap_or("").trim().to_string();

    let str_binds = if search.is_empty() {
        Vec::new()
    } else {
        vec![format!("%{}%", escape_like_pattern(&search)); 3]
    };
    let gid_bind = group_filter.parse::<i64>().ok();

    macro_rules! filtered {
        ($sql:literal) => {
            db.q(sql!(
                $sql,
                search = if search.is_empty() {
                    ""
                } else {
                    " AND (u.username LIKE ? OR u.email LIKE ? OR u.admin_username LIKE ?)"
                },
                group = match group_filter.as_str() {
                    "none" => " AND u.group_id IS NULL",
                    "admin" => " AND u.is_admin = 1",
                    _ if gid_bind.is_some() => " AND u.group_id = ?",
                    _ => "",
                }
            ))
        };
    }

    let count_sql = filtered!("SELECT COUNT(*) AS n FROM {users} u WHERE 1 = 1{search}{group}");
    let mut count_q = sqlx::query_scalar::<_, i64>(&count_sql);
    for b in &str_binds {
        count_q = count_q.bind(b);
    }
    if let Some(gid) = gid_bind {
        count_q = count_q.bind(gid);
    }
    let total = count_q.fetch_one(db.pool()).await?;
    let total_pages = ((total + page_size - 1) / page_size).max(1);
    let page = req_page.min(total_pages);
    let offset = (page - 1) * page_size;

    let list_sql = filtered!(
        "SELECT u.id, u.kc_sub, u.email, u.username, u.is_admin, u.admin_username, \
                u.lang_pref, u.group_id, u.created_at, \
                g.name AS group_name, g.color AS group_color \
         FROM {users} u \
         LEFT JOIN {user_groups} g ON g.id = u.group_id \
         WHERE 1 = 1{search}{group} \
         ORDER BY u.id DESC \
         LIMIT ? OFFSET ?"
    );
    let mut list_q = sqlx::query(&list_sql);
    for b in &str_binds {
        list_q = list_q.bind(b);
    }
    if let Some(gid) = gid_bind {
        list_q = list_q.bind(gid);
    }
    let rows = list_q
        .bind(page_size)
        .bind(offset)
        .fetch_all(db.pool())
        .await?;

    let items: Vec<Value> = rows
        .into_iter()
        .map(|r| {
            let uid = row_i64(&r, "id");
            let is_admin = user_is_admin(&r);
            let gid = row_opt_i64(&r, "group_id");
            let is_self = uid > 0 && uid == self_id;
            let group_ok = gid
                .and_then(|g| groups_by_id.get(&g).copied())
                .map(|g| caller_can_manage_group(&admin.ctx, g))
                .unwrap_or(true);
            let within_hierarchy = true_sa || (!is_admin && group_ok);

            let can_edit = can_edit_section && within_hierarchy;
            let can_set_group = can_edit_section && within_hierarchy && (true_sa || !is_self);
            let can_delete = can_delete_section && within_hierarchy && !is_self;

            json!({
                "id": uid,
                "kcSub": r.try_get::<Option<String>, _>("kc_sub").ok().flatten(),
                "email": user_email(&r),
                "username": r.try_get::<Option<String>, _>("username").ok().flatten(),
                "isAdmin": is_admin,
                "adminUsername": r.try_get::<Option<String>, _>("admin_username").ok().flatten(),
                "langPref": r.try_get::<Option<String>, _>("lang_pref").ok().flatten(),
                "groupId": gid,
                "groupName": r.try_get::<Option<String>, _>("group_name").ok().flatten(),
                "groupColor": r.try_get::<Option<String>, _>("group_color").ok().flatten(),
                "createdAt": row_datetime_opt(&r, "created_at"),
                "isSelf": is_self,
                "canEdit": can_edit,
                "canSetGroup": can_set_group,
                "canDelete": can_delete,
            })
        })
        .collect();

    let groups_json: Vec<Value> = all_groups
        .iter()
        .map(|g| json!({ "id": g.id, "name": g.name, "color": g.color }))
        .collect();
    let assignable_json: Vec<Value> = all_groups
        .iter()
        .filter(|g| caller_can_manage_group(&admin.ctx, g))
        .map(|g| json!({ "id": g.id, "name": g.name, "color": g.color }))
        .collect();

    Ok(Json(json!({
        "items": items,
        "total": total,
        "page": page,
        "pageSize": page_size,
        "totalPages": total_pages,
        "groups": groups_json,
        "assignableGroups": assignable_json,
        "isTrueSuperAdmin": true_sa,
        "storeKcUserData": admin.state.config.keycloak.store_user_data,
    })))
}

async fn get_user(
    admin: AdminReadDb<section::Users>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();

    let Some(r) = fetch_user_by_id(db, id).await? else {
        return Err(AppError::admin_not_found("User not found."));
    };

    let true_sa = is_true_super_admin(&admin.ctx);
    let is_admin = user_is_admin(&r);
    let gid = row_opt_i64(&r, "group_id");
    let all_groups = fetch_all_groups_with_sections(db).await?;

    if !true_sa {
        if is_admin {
            return Err(admin_error(
                StatusCode::FORBIDDEN,
                "Only a Super Admin can manage an admin account.",
                "privilege_escalation",
            ));
        }
        if let Some(g) = gid.and_then(|gid| all_groups.iter().find(|grp| grp.id == gid))
            && !caller_can_manage_group(&admin.ctx, g)
        {
            return Err(admin_error(
                StatusCode::FORBIDDEN,
                "You cannot manage a user with higher privileges than your own.",
                "privilege_escalation",
            ));
        }
    }

    let kc_sub: Option<String> = r.try_get("kc_sub").ok().flatten();
    let admin_username: Option<String> = r.try_get("admin_username").ok().flatten();
    let kc_data_locked = !admin.state.config.keycloak.store_user_data && kc_sub.is_some();
    let show_admin_creds = true_sa && admin_username.as_deref().is_some_and(|s| !s.is_empty());
    let is_self = id > 0 && id == caller_self_id(&admin.ctx);

    let assignable: Vec<Value> = all_groups
        .iter()
        .filter(|g| caller_can_manage_group(&admin.ctx, g))
        .map(|g| json!({ "id": g.id, "name": g.name, "color": g.color }))
        .collect();

    Ok(Json(json!({
        "item": {
            "id": id,
            "kcSub": kc_sub,
            "email": user_email(&r),
            "username": r.try_get::<Option<String>, _>("username").ok().flatten(),
            "isAdmin": is_admin,
            "adminUsername": admin_username,
            "langPref": r.try_get::<Option<String>, _>("lang_pref").ok().flatten().unwrap_or_default(),
            "groupId": gid,
        },
        "kcDataLocked": kc_data_locked,
        "showAdminCreds": show_admin_creds,
        "isSelf": is_self,
        "assignableGroups": assignable,
    })))
}

const USER_USERNAME_MAX_CHARS: usize = 100;
const USER_EMAIL_MAX_CHARS: usize = 255;
const USER_ADMIN_LOGIN_MAX_CHARS: usize = 50;
const GROUP_NAME_MAX_CHARS: usize = 100;
const GROUP_ICON_MAX_CHARS: usize = 100;
const GROUP_SLUG_BASE_MAX_CHARS: usize = 85;

fn validate_group_fields(name: &str, icon: &str, errors: &mut Vec<String>) {
    if name.is_empty() {
        errors.push("Group name is required.".to_string());
    } else if name.chars().count() > GROUP_NAME_MAX_CHARS {
        errors.push(format!(
            "Group name: {GROUP_NAME_MAX_CHARS} characters at most."
        ));
    }
    if icon.chars().count() > GROUP_ICON_MAX_CHARS {
        errors.push(format!("Icon: {GROUP_ICON_MAX_CHARS} characters at most."));
    }
}

fn bounded_group_slug_base(name: &str) -> String {
    let raw = slugify(name);
    if raw.is_empty() {
        return "group".to_string();
    }
    if raw.len() <= GROUP_SLUG_BASE_MAX_CHARS {
        return raw;
    }
    let truncated = raw[..GROUP_SLUG_BASE_MAX_CHARS].trim_end_matches('-');
    if truncated.is_empty() {
        "group".to_string()
    } else {
        truncated.to_string()
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UserWritePayload {
    #[serde(default)]
    username: Option<String>,
    #[serde(default)]
    email: Option<String>,
    #[serde(default)]
    lang_pref: String,
    #[serde(default)]
    is_admin: Option<bool>,
    #[serde(default)]
    group_id: Option<i64>,
    #[serde(default)]
    admin_username: Option<String>,
    #[serde(default)]
    password: Option<String>,
    #[serde(default)]
    confirm_password: Option<String>,
}

async fn create_user(
    admin: AdminWrite<section::Users, cap::Create>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    if !is_true_super_admin(&admin.ctx) {
        return Err(admin_error(
            StatusCode::FORBIDDEN,
            "Only a Super Admin can create local admin accounts.",
            "privilege_escalation",
        ));
    }
    let payload: UserWritePayload = parse_admin_json(&body)?;

    let username = payload.username.as_deref().unwrap_or("").trim().to_string();
    let email = payload.email.as_deref().unwrap_or("").trim().to_string();
    let lang_pref = match payload.lang_pref.trim() {
        "en" | "fr" | "es" | "it" | "de" => payload.lang_pref.trim().to_string(),
        _ => String::new(),
    };
    let is_admin = payload.is_admin.unwrap_or(true);
    let admin_username = payload
        .admin_username
        .as_deref()
        .unwrap_or("")
        .trim()
        .to_string();
    let password = payload.password.as_deref().unwrap_or("");
    let confirm = payload.confirm_password.as_deref().unwrap_or(password);

    let mut errors = Vec::new();
    if username.is_empty() {
        errors.push("Username is required.".to_string());
    } else if username.chars().count() > USER_USERNAME_MAX_CHARS {
        errors.push(format!(
            "Username: {USER_USERNAME_MAX_CHARS} characters at most."
        ));
    }
    if email.is_empty() || !is_valid_email(&email) {
        errors.push("Please enter a valid email address.".to_string());
    } else if email.chars().count() > USER_EMAIL_MAX_CHARS {
        errors.push(format!(
            "Email: {USER_EMAIL_MAX_CHARS} characters at most."
        ));
    }
    if admin_username.is_empty() {
        errors.push("Admin login is required for new accounts.".to_string());
    } else if !(3..=USER_ADMIN_LOGIN_MAX_CHARS).contains(&admin_username.chars().count()) {
        errors.push("Admin login must be between 3 and 50 characters.".to_string());
    }
    if let Err(msg) = validate_admin_password(password) {
        errors.push(msg);
    }
    if password != confirm {
        errors.push("Passwords do not match.".to_string());
    }
    if !errors.is_empty() {
        return Err(admin_validation_error(errors));
    }

    let db = admin.db()?;

    if let Some(gid) = payload.group_id
        && load_group_by_id(db, gid).await.is_none()
    {
        return Err(admin_validation_error(vec![
            "Selected group does not exist.".to_string(),
        ]));
    }

    if admin_username_exists(db, &admin_username, None).await? {
        return Err(AppError::conflict(
            "This admin login is already in use.",
            "duplicate_admin_username",
        ));
    }

    let hash = crate::auth::local::hash_password_blocking(password.to_string())
        .await
        .map_err(|_| {
            admin_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Failed to hash password.",
                "hash_error",
            )
        })?;

    let lang_opt = (!lang_pref.is_empty()).then_some(lang_pref);
    let ins = db.q(sql!(
        "INSERT INTO {users} (username, email, lang_pref, is_admin, group_id, admin_username, admin_password_hash) \
         VALUES (?, ?, ?, ?, ?, ?, ?)"
    ));
    let id = sqlx::query(&ins)
        .bind(&username)
        .bind(&email)
        .bind(&lang_opt)
        .bind(i8::from(is_admin))
        .bind(payload.group_id)
        .bind(&admin_username)
        .bind(&hash)
        .execute(db.pool())
        .await?
        .last_insert_id() as i64;
    Ok((StatusCode::CREATED, Json(json!({ "id": id }))))
}

async fn update_user(
    mut admin: AdminWrite<section::Users, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let payload: UserWritePayload = parse_admin_json(&body)?;
    let db = admin.db()?;

    let Some(existing) = fetch_user_by_id(db, id).await? else {
        return Err(AppError::admin_not_found("User not found."));
    };

    let true_sa = is_true_super_admin(&admin.ctx);
    let orig_is_admin = user_is_admin(&existing);
    let orig_gid = row_opt_i64(&existing, "group_id");
    let orig_kc_sub: Option<String> = existing.try_get("kc_sub").ok().flatten();
    let orig_admin_username: Option<String> = existing.try_get("admin_username").ok().flatten();
    let is_self = id > 0 && id == caller_self_id(&admin.ctx);
    let kc_data_locked = !admin.state.config.keycloak.store_user_data && orig_kc_sub.is_some();

    // Privilege hierarchy checks for non-SA callers
    if !true_sa {
        if orig_is_admin {
            return Err(admin_error(
                StatusCode::FORBIDDEN,
                "Only a Super Admin can edit an admin account.",
                "privilege_escalation",
            ));
        }
        if let Some(og) = orig_gid
            && let Some(orig_grp) = load_group_by_id(db, og).await
            && !caller_can_manage_group(&admin.ctx, &orig_grp)
        {
            return Err(admin_error(
                StatusCode::FORBIDDEN,
                "You cannot edit a user with higher privileges than your own.",
                "privilege_escalation",
            ));
        }
        if payload.is_admin == Some(true)
            || payload.password.as_deref().is_some_and(|p| !p.is_empty())
            || payload
                .admin_username
                .as_deref()
                .is_some_and(|u| !u.trim().is_empty())
        {
            return Err(admin_error(
                StatusCode::FORBIDDEN,
                "Only a Super Admin can manage local admin credentials.",
                "privilege_escalation",
            ));
        }
        if is_self && payload.group_id != orig_gid {
            return Err(admin_error(
                StatusCode::FORBIDDEN,
                "You cannot change your own group.",
                "cannot_change_own_group",
            ));
        }
    }

    if let Some(gid) = payload.group_id {
        let Some(target_grp) = load_group_by_id(db, gid).await else {
            return Err(admin_validation_error(vec![
                "Selected group does not exist.".to_string(),
            ]));
        };
        if !true_sa && !caller_can_manage_group(&admin.ctx, &target_grp) {
            return Err(admin_error(
                StatusCode::FORBIDDEN,
                "Cannot assign a group exceeding your own privileges.",
                "privilege_escalation",
            ));
        }
    }

    let mut is_admin = if true_sa {
        payload.is_admin.unwrap_or(orig_is_admin)
    } else {
        orig_is_admin
    };
    // Prevent self-demotion
    if is_self && orig_is_admin {
        is_admin = true;
    }

    let lang_pref = match payload.lang_pref.trim() {
        "en" | "fr" | "es" | "it" | "de" => Some(payload.lang_pref.trim().to_string()),
        _ => None,
    };

    let username = if kc_data_locked {
        existing
            .try_get::<Option<String>, _>("username")
            .ok()
            .flatten()
    } else {
        Some(
            payload
                .username
                .as_deref()
                .unwrap_or("")
                .trim()
                .to_string(),
        )
    };
    let email = if kc_data_locked {
        user_email(&existing)
    } else {
        Some(payload.email.as_deref().unwrap_or("").trim().to_string())
    };

    let admin_username = if true_sa {
        let raw = payload
            .admin_username
            .as_deref()
            .unwrap_or_else(|| orig_admin_username.as_deref().unwrap_or(""))
            .trim();
        (!raw.is_empty()).then(|| raw.to_string())
    } else {
        orig_admin_username.clone()
    };

    let mut errors = Vec::new();
    if !kc_data_locked {
        let uname = username.as_deref().unwrap_or("");
        if uname.is_empty() {
            errors.push("Username is required.".to_string());
        } else if uname.chars().count() > USER_USERNAME_MAX_CHARS {
            errors.push(format!(
                "Username: {USER_USERNAME_MAX_CHARS} characters at most."
            ));
        }
        let em = email.as_deref().unwrap_or("");
        if em.is_empty() || !is_valid_email(em) {
            errors.push("Please enter a valid email address.".to_string());
        } else if em.chars().count() > USER_EMAIL_MAX_CHARS {
            errors.push(format!(
                "Email: {USER_EMAIL_MAX_CHARS} characters at most."
            ));
        }
    }
    if true_sa
        && let Some(ref au) = admin_username
        && !(3..=USER_ADMIN_LOGIN_MAX_CHARS).contains(&au.chars().count())
    {
        errors.push("Admin login must be between 3 and 50 characters.".to_string());
    }

    let new_pw = payload.password.as_deref().unwrap_or("");
    let new_pw_hash: Option<String> = if true_sa && !new_pw.is_empty() {
        if let Err(msg) = validate_admin_password(new_pw) {
            errors.push(msg);
        }
        if let Some(ref conf) = payload.confirm_password
            && conf != new_pw
        {
            errors.push("Passwords do not match.".to_string());
        }
        if errors.is_empty() {
            match crate::auth::local::hash_password_blocking(new_pw.to_string()).await {
                Ok(h) => Some(h),
                Err(_) => {
                    errors.push("Failed to hash password.".to_string());
                    None
                }
            }
        } else {
            None
        }
    } else {
        None
    };

    if !errors.is_empty() {
        return Err(admin_validation_error(errors));
    }

    if let Some(ref au) = admin_username
        && admin_username_exists(db, au, Some(id)).await?
    {
        return Err(AppError::conflict(
            "This admin login is already in use.",
            "duplicate_admin_username",
        ));
    }

    if let Some(ref hash) = new_pw_hash {
        let sql = db.q(sql!(
            "UPDATE {users} \
             SET username = ?, email = ?, lang_pref = ?, is_admin = ?, group_id = ?, \
                 admin_username = ?, admin_password_hash = ? \
             WHERE id = ?"
        ));
        sqlx::query(&sql)
            .bind(&username)
            .bind(&email)
            .bind(&lang_pref)
            .bind(i8::from(is_admin))
            .bind(payload.group_id)
            .bind(&admin_username)
            .bind(hash)
            .bind(id)
            .execute(db.pool())
            .await?;
    } else {
        let sql = db.q(sql!(
            "UPDATE {users} \
             SET username = ?, email = ?, lang_pref = ?, is_admin = ?, group_id = ?, \
                 admin_username = ? \
             WHERE id = ?"
        ));
        sqlx::query(&sql)
            .bind(&username)
            .bind(&email)
            .bind(&lang_pref)
            .bind(i8::from(is_admin))
            .bind(payload.group_id)
            .bind(&admin_username)
            .bind(id)
            .execute(db.pool())
            .await?;
    }

    // Keep current admin session's password fingerprint in sync when updating own password.
    if is_self
        && let Some(ref hash) = new_pw_hash
        && admin.ctx.data.admin_logged_in
    {
        admin.ctx.data.admin_pw_fp = Some(sha256_hex(hash)[..16].to_string());
        admin.ctx.dirty = true;
    }

    Ok(Json(json!({ "ok": true })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SetUserGroupPayload {
    group_id: Option<i64>,
}

async fn set_user_group(
    admin: AdminWrite<section::Users, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let payload: SetUserGroupPayload = parse_admin_json(&body)?;
    let db = admin.db()?;

    let Some(row) = fetch_user_by_id(db, id).await? else {
        return Err(AppError::admin_not_found("User not found."));
    };

    let true_sa = is_true_super_admin(&admin.ctx);
    let target_is_admin = user_is_admin(&row);
    let orig_gid = row_opt_i64(&row, "group_id");
    let is_self = id > 0 && id == caller_self_id(&admin.ctx);

    if !true_sa {
        if is_self {
            return Err(admin_error(
                StatusCode::FORBIDDEN,
                "You cannot change your own group.",
                "cannot_change_own_group",
            ));
        }
        if target_is_admin {
            return Err(admin_error(
                StatusCode::FORBIDDEN,
                "Only a Super Admin can change an admin account's group.",
                "privilege_escalation",
            ));
        }
        if let Some(og) = orig_gid
            && let Some(orig_grp) = load_group_by_id(db, og).await
            && !caller_can_manage_group(&admin.ctx, &orig_grp)
        {
            return Err(admin_error(
                StatusCode::FORBIDDEN,
                "You cannot modify a user with higher privileges than your own.",
                "privilege_escalation",
            ));
        }
    }

    if let Some(new_gid) = payload.group_id {
        let Some(target_grp) = load_group_by_id(db, new_gid).await else {
            return Err(admin_validation_error(vec![
                "Selected group does not exist.".to_string(),
            ]));
        };
        if !true_sa && !caller_can_manage_group(&admin.ctx, &target_grp) {
            return Err(admin_error(
                StatusCode::FORBIDDEN,
                "Cannot assign a group exceeding your own privileges.",
                "privilege_escalation",
            ));
        }
    }

    let upd = db.q(sql!("UPDATE {users} SET group_id = ? WHERE id = ?"));
    sqlx::query(&upd)
        .bind(payload.group_id)
        .bind(id)
        .execute(db.pool())
        .await?;
    Ok(Json(json!({ "id": id, "groupId": payload.group_id })))
}

async fn delete_user(
    admin: AdminWrite<section::Users, cap::Delete>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    if id > 0 && id == caller_self_id(&admin.ctx) {
        return Err(admin_error(
            StatusCode::BAD_REQUEST,
            "You cannot delete your own account.",
            "cannot_delete_self",
        ));
    }
    let db = admin.db()?;

    let Some(row) = fetch_user_by_id(db, id).await? else {
        return Err(AppError::admin_not_found("User not found."));
    };

    if !is_true_super_admin(&admin.ctx) {
        if user_is_admin(&row) {
            return Err(admin_error(
                StatusCode::FORBIDDEN,
                "Only a Super Admin can delete an admin account.",
                "privilege_escalation",
            ));
        }
        if let Some(gid) = row_opt_i64(&row, "group_id")
            && let Some(grp) = load_group_by_id(db, gid).await
            && !caller_can_manage_group(&admin.ctx, &grp)
        {
            return Err(admin_error(
                StatusCode::FORBIDDEN,
                "You cannot delete a user with higher privileges than your own.",
                "privilege_escalation",
            ));
        }
    }

    delete_user_by_id(db, id).await?;
    Ok(Json(json!({ "ok": true })))
}

async fn force_logout_all_users(
    admin: AdminPanel,
    headers: HeaderMap,
) -> Result<Json<Value>, AppError> {
    require_true_super_admin(&admin.ctx)?;
    require_admin_csrf(&admin.ctx, &headers)?;
    let now_str = unix_now().to_string();
    if let Err(err) = admin
        .state
        .settings
        .set("kc_force_logout_at", Some(&now_str))
        .await
    {
        tracing::warn!(error = %err, "save kc_force_logout_at failed");
        return Err(admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not force logout.",
            "save_failed",
        ));
    }
    if let Some(ref db) = admin.state.db {
        let sql = db.q(sql!("UPDATE {users} SET kc_refresh_token = NULL, kc_token_expiry = 0"));
        sqlx::query(&sql).execute(db.pool()).await?;
    }
    Ok(Json(json!({ "ok": true })))
}

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

async fn get_group_schema(admin: AdminRead<section::Groups>) -> Result<Json<Value>, AppError> {
    let true_sa = is_true_super_admin(&admin.ctx);
    let real_grp = admin.ctx.admin.real_group.as_ref();

    let can_grant_sec = |key: &str| -> bool {
        true_sa
            || real_grp
                .is_some_and(|g| g.can_access_admin && g.sections.iter().any(|s| s == key))
    };

    let core_sections: Vec<Value> = CORE_ADMIN_SECTIONS
        .iter()
        .map(|(k, label)| {
            json!({
                "key": k,
                "label": label,
                "grantable": can_grant_sec(k),
            })
        })
        .collect();

    let settings = admin.state.settings.all().await;
    let policy = admin.state.features().evaluate(
        &settings,
        admin.ctx.admin.can_view_admin_panel_effective(),
        &admin.state.config.base_url,
        &admin.ctx.meta.host,
    );
    let mut feature_groups = Vec::new();
    for (fid, feat) in admin.state.features().definitions() {
        if feat.admin.is_empty() {
            continue;
        }
        // The card sections come from Keycloak roles, not from these groups.
        let sections: Vec<Value> = feat
            .admin
            .iter()
            .filter(|sec| !is_card_section(&sec.section))
            .map(|sec| {
                json!({
                    "key": sec.section,
                    "labelEn": sec.label_en,
                    "labelFr": sec.label_fr,
                    "grantable": can_grant_sec(&sec.section),
                })
            })
            .collect();
        if sections.is_empty() {
            continue;
        }
        feature_groups.push(json!({
            "featureId": fid,
            "name": feat.name,
            "icon": feat.icon,
            "active": policy.is_feature_active(fid),
            "sections": sections,
        }));
    }

    let grantable_caps = if true_sa {
        json!({
            "canAccessAdmin": true,
            "canCreate": true,
            "canEdit": true,
            "canPublish": true,
            "canDelete": true,
            "canReadonlyAll": true,
            "canPreview": true,
        })
    } else if let Some(g) = real_grp {
        json!({
            "canAccessAdmin": g.can_access_admin,
            "canCreate": g.can_create,
            "canEdit": g.can_edit,
            "canPublish": g.can_publish,
            "canDelete": g.can_delete,
            "canReadonlyAll": g.can_readonly_all,
            "canPreview": g.can_preview,
        })
    } else {
        json!({
            "canAccessAdmin": false,
            "canCreate": false,
            "canEdit": false,
            "canPublish": false,
            "canDelete": false,
            "canReadonlyAll": false,
            "canPreview": false,
        })
    };

    Ok(Json(json!({
        "coreSections": core_sections,
        "featureGroups": feature_groups,
        "grantableCapabilities": grantable_caps,
    })))
}

async fn list_groups(admin: AdminReadDb<section::Groups>) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let groups = fetch_all_groups_with_sections(db).await?;

    let counts_sql =
        db.q(sql!("SELECT group_id, COUNT(*) AS cnt FROM {users} WHERE group_id IS NOT NULL GROUP BY group_id"));
    let mut user_counts: HashMap<i64, i64> = HashMap::new();
    for r in sqlx::query(&counts_sql).fetch_all(db.pool()).await? {
        if let Some(gid) = row_opt_i64(&r, "group_id") {
            user_counts.insert(gid, row_i64(&r, "cnt"));
        }
    }

    let true_sa = is_true_super_admin(&admin.ctx);
    let items: Vec<Value> = groups
        .into_iter()
        .map(|g| {
            let can_manage = caller_can_manage_group(&admin.ctx, &g);
            let ucount = user_counts.get(&g.id).copied().unwrap_or(0);
            json!({
                "id": g.id,
                "name": g.name,
                "slug": g.slug,
                "color": g.color,
                "icon": g.icon,
                "canAccessAdmin": g.can_access_admin,
                "canCreate": g.can_create,
                "canEdit": g.can_edit,
                "canPublish": g.can_publish,
                "canDelete": g.can_delete,
                "canReadonlyAll": g.can_readonly_all,
                "canPreview": g.can_preview,
                "sectionCount": g.sections.len(),
                "userCount": ucount,
                "canManage": can_manage,
            })
        })
        .collect();

    Ok(Json(json!({ "items": items, "isTrueSuperAdmin": true_sa })))
}

fn group_detail_json(g: &UserGroup) -> Value {
    json!({
        "id": g.id,
        "name": g.name,
        "slug": g.slug,
        "color": g.color,
        "icon": g.icon,
        "canAccessAdmin": g.can_access_admin,
        "canCreate": g.can_create,
        "canEdit": g.can_edit,
        "canPublish": g.can_publish,
        "canDelete": g.can_delete,
        "canReadonlyAll": g.can_readonly_all,
        "canPreview": g.can_preview,
        "sections": g.sections,
    })
}

async fn get_group(
    admin: AdminReadDb<section::Groups>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let Some(grp) = load_group_by_id(admin.db(), id).await else {
        return Err(AppError::admin_not_found("Group not found."));
    };
    let is_own = admin.ctx.admin.real_group.as_ref().is_some_and(|rg| rg.id == id);
    Ok(Json(json!({ "item": group_detail_json(&grp), "isOwnGroup": is_own })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GroupWritePayload {
    #[serde(default)]
    name: String,
    #[serde(default)]
    color: String,
    #[serde(default)]
    icon: String,
    #[serde(default)]
    can_access_admin: bool,
    #[serde(default)]
    can_create: bool,
    #[serde(default)]
    can_edit: bool,
    #[serde(default)]
    can_publish: bool,
    #[serde(default)]
    can_delete: bool,
    #[serde(default)]
    can_readonly_all: bool,
    #[serde(default)]
    can_preview: bool,
    #[serde(default)]
    sections: Vec<String>,
}

async fn save_group_impl(
    state: &HostState,
    ctx: &SessionContext,
    id: Option<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    let payload: GroupWritePayload = parse_admin_json(&body)?;

    let name = payload.name.trim().to_string();
    let icon = payload.icon.trim().to_string();
    let mut errors = Vec::new();
    validate_group_fields(&name, &icon, &mut errors);
    if !errors.is_empty() {
        return Err(admin_validation_error(errors));
    }

    static HEX_RE: OnceLock<Regex> = OnceLock::new();
    let hex_re = HEX_RE.get_or_init(|| Regex::new(r"^#[0-9a-fA-F]{6}$").unwrap());
    let color = if hex_re.is_match(payload.color.trim()) {
        payload.color.trim().to_string()
    } else {
        "#6b7280".to_string()
    };

    // Known section allowlist (core + manifest feature admin sections)
    let mut valid_sections: HashSet<String> = CORE_ADMIN_SECTIONS
        .iter()
        .map(|(k, _)| (*k).to_string())
        .collect();
    for s in state.features().all_feature_admin_section_keys() {
        if !is_card_section(&s) {
            valid_sections.insert(s);
        }
    }

    // Zero all 6 sub-capabilities and sections whenever `!canAccessAdmin`
    let (can_create, can_edit, can_publish, can_delete, can_readonly_all, can_preview, sections) =
        if payload.can_access_admin {
            let mut dedup = Vec::new();
            let mut seen = HashSet::new();
            for s in payload.sections {
                let t = s.trim().to_string();
                if valid_sections.contains(&t) && seen.insert(t.clone()) {
                    dedup.push(t);
                }
            }
            (
                payload.can_create,
                payload.can_edit,
                payload.can_publish,
                payload.can_delete,
                payload.can_readonly_all,
                payload.can_preview,
                dedup,
            )
        } else {
            (false, false, false, false, false, false, Vec::new())
        };

    let candidate = UserGroup {
        id: id.unwrap_or(0),
        name: name.clone(),
        slug: slugify(&name),
        color: color.clone(),
        icon: icon.clone(),
        can_access_admin: payload.can_access_admin,
        can_delete,
        can_publish,
        can_create,
        can_edit,
        can_readonly_all,
        can_preview,
        sections: sections.clone(),
    };

    if !caller_can_manage_group(ctx, &candidate) {
        return Err(admin_error(
            StatusCode::FORBIDDEN,
            "Cannot grant capabilities or sections that you do not hold.",
            "privilege_escalation",
        ));
    }

    let db = require_db(state)?;

    if let Some(gid) = id {
        let Some(existing) = load_group_by_id(db, gid).await else {
            return Err(AppError::admin_not_found("Group not found."));
        };
        if !caller_can_manage_group(ctx, &existing) {
            return Err(admin_error(
                StatusCode::FORBIDDEN,
                "You cannot edit a group with higher privileges than your own.",
                "privilege_escalation",
            ));
        }
    }

    // Generate unique slug (bounded to leave room for numeric suffixes inside VARCHAR(100))
    let base_slug = bounded_group_slug_base(&name);
    let mut slug = base_slug.clone();
    let mut suffix = 2u32;
    let dup_sql = db.q(sql!("SELECT 1 AS found FROM {user_groups} WHERE slug = ? AND id != ? LIMIT 1"));
    loop {
        let exists = sqlx::query_scalar::<_, i32>(&dup_sql)
            .bind(&slug)
            .bind(id.unwrap_or(0))
            .fetch_optional(db.pool())
            .await?
            .is_some();
        if !exists {
            break;
        }
        slug = format!("{base_slug}-{suffix}");
        suffix += 1;
    }

    let mut tx = db.pool().begin().await?;

    let saved_id = if let Some(gid) = id {
        let upd = db.q(sql!(
            "UPDATE {user_groups} \
             SET name = ?, slug = ?, color = ?, icon = ?, \
                 can_access_admin = ?, can_create = ?, can_edit = ?, can_publish = ?, \
                 can_delete = ?, can_readonly_all = ?, can_preview = ? \
             WHERE id = ?"
        ));
        sqlx::query(&upd)
            .bind(&name)
            .bind(&slug)
            .bind(&color)
            .bind(&icon)
            .bind(i8::from(payload.can_access_admin))
            .bind(i8::from(can_create))
            .bind(i8::from(can_edit))
            .bind(i8::from(can_publish))
            .bind(i8::from(can_delete))
            .bind(i8::from(can_readonly_all))
            .bind(i8::from(can_preview))
            .bind(gid)
            .execute(&mut *tx)
            .await?;
        let del_p = db.q(sql!("DELETE FROM {group_permissions} WHERE group_id = ?"));
        sqlx::query(&del_p).bind(gid).execute(&mut *tx).await?;
        gid
    } else {
        let ins = db.q(sql!(
            "INSERT INTO {user_groups} \
             (name, slug, color, icon, can_access_admin, can_create, can_edit, can_publish, \
              can_delete, can_readonly_all, can_preview) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        ));
        sqlx::query(&ins)
            .bind(&name)
            .bind(&slug)
            .bind(&color)
            .bind(&icon)
            .bind(i8::from(payload.can_access_admin))
            .bind(i8::from(can_create))
            .bind(i8::from(can_edit))
            .bind(i8::from(can_publish))
            .bind(i8::from(can_delete))
            .bind(i8::from(can_readonly_all))
            .bind(i8::from(can_preview))
            .execute(&mut *tx)
            .await?
            .last_insert_id() as i64
    };

    let ins_p = db.q(sql!("INSERT IGNORE INTO {group_permissions} (group_id, section) VALUES (?, ?)"));
    for sec in &sections {
        sqlx::query(&ins_p)
            .bind(saved_id)
            .bind(sec)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;

    let detail = load_group_by_id(db, saved_id)
        .await
        .map(|g| group_detail_json(&g))
        .unwrap_or_else(|| json!({ "id": saved_id }));
    let status = if id.is_some() {
        StatusCode::OK
    } else {
        StatusCode::CREATED
    };
    Ok((status, Json(json!({ "item": detail }))))
}

async fn create_group(
    admin: AdminWrite<section::Groups, cap::Create>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_group_impl(&admin.state, &admin.ctx, None, body).await
}

async fn update_group(
    admin: AdminWrite<section::Groups, cap::Edit>,
    Path(id): Path<i64>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), AppError> {
    save_group_impl(&admin.state, &admin.ctx, Some(id), body).await
}

async fn delete_group(
    admin: AdminWriteDb<section::Groups, cap::Delete>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();

    let Some(grp) = load_group_by_id(db, id).await else {
        return Err(AppError::admin_not_found("Group not found."));
    };
    if !caller_can_manage_group(&admin.ctx, &grp) {
        return Err(admin_error(
            StatusCode::FORBIDDEN,
            "You cannot delete a group with higher privileges than your own.",
            "privilege_escalation",
        ));
    }

    if count_users_in_group(db, id).await? > 0 {
        return Err(AppError::conflict(
            "Cannot delete a group that still has assigned users.",
            "group_in_use",
        ));
    }

    let del_p = db.q(sql!("DELETE FROM {group_permissions} WHERE group_id = ?"));
    sqlx::query(&del_p).bind(id).execute(db.pool()).await?;
    delete_group_by_id(db, id).await?;
    Ok(Json(json!({ "ok": true })))
}

// ---------------------------------------------------------------------------
// Features Management
// ---------------------------------------------------------------------------

#[derive(Debug, Default, Deserialize)]
struct FeaturesListQuery {
    q: Option<String>,
    status: Option<String>,
}

fn feature_api_count(feature_id: &str) -> usize {
    match feature_id {
        "cards" => 9,
        "ownership" => 2,
        "tournaments" => 2,
        "rebuilder" => 2,
        "events" => 2,
        "deck-vote" => 2,
        "card-referential" => 6,
        _ => 0,
    }
}

fn feature_service_statuses(
    state: &HostState,
    settings: &HashMap<String, String>,
    feature_id: &str,
    declared_services: &[String],
    optional_services: &[String],
) -> Vec<Value> {
    let mut out = Vec::new();
    for svc in declared_services {
        let (label, ok) = match svc.as_str() {
            "decks" => ("Decks API", !state.config.services.decks_api_url.trim().is_empty()),
            "collection" => (
                "Collection API",
                !state.config.services.collection_api_url.trim().is_empty(),
            ),
            "ownership" => (
                "Ownership API",
                !state.config.services.ownership_api_url.trim().is_empty(),
            ),
            other => (other, false),
        };
        out.push(json!({
            "id": svc,
            "label": label,
            "ok": ok,
            "optional": optional_services.iter().any(|o| o == svc),
        }));
    }

    // Operational status hooks matching `features/*/spa-hooks.php`
    match feature_id {
        "cards" => {
            let has_card_api = !state.config.services.cardapi_url.trim().is_empty();
            out.push(json!({
                "id": "search",
                "label": "Search API",
                "ok": true,
                "optional": false,
            }));
            out.push(json!({
                "id": "cards",
                "label": "Cards API",
                "ok": has_card_api,
                "optional": true,
            }));
        }
        "events" => {
            let att_key = settings
                .get("re_api_key")
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .or_else(|| {
                    let env_k = state.config.services.att_api_key.trim();
                    (!env_k.is_empty()).then_some(env_k)
                });
            out.push(json!({
                "id": "att",
                "label": "ATT API key",
                "ok": att_key.is_some(),
                "optional": true,
            }));
        }
        "tournaments" => {
            let url = if !state.config.services.tournaments_api_url.trim().is_empty() {
                state.config.services.tournaments_api_url.trim()
            } else {
                settings.get("tr_api_url").map(String::as_str).unwrap_or("").trim()
            };
            out.push(json!({
                "id": "gameapi",
                "label": "GameApi",
                "ok": !url.is_empty(),
                "optional": false,
            }));
        }
        _ => {}
    }

    out
}

async fn list_features(
    admin: AdminRead<section::Features>,
    Query(query): Query<FeaturesListQuery>,
) -> Result<Json<Value>, AppError> {
    let settings = admin.state.settings.all().await;
    let policy = admin.state.features().evaluate(
        &settings,
        admin.ctx.admin.can_view_admin_panel_effective(),
        &admin.state.config.base_url,
        &admin.ctx.meta.host,
    );

    let q_lower = query.q.as_deref().unwrap_or("").trim().to_ascii_lowercase();
    let status_filter = query
        .status
        .as_deref()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();

    let total_count = admin.state.features().definitions().len();
    let mut active_count = 0usize;
    let mut items = Vec::new();

    for (id, feat) in admin.state.features().definitions() {
        let active = policy.is_feature_active(id);
        if active {
            active_count += 1;
        }
        if !q_lower.is_empty()
            && !id.to_ascii_lowercase().contains(&q_lower)
            && !feat.name.to_ascii_lowercase().contains(&q_lower)
            && !feat.description_en.to_ascii_lowercase().contains(&q_lower)
            && !feat.description_fr.to_ascii_lowercase().contains(&q_lower)
        {
            continue;
        }
        match status_filter.as_str() {
            "active" if !active => continue,
            "inactive" if active => continue,
            _ => {}
        }

        let pages: Vec<Value> = feat
            .pages
            .iter()
            .map(|p| {
                json!({
                    "slug": p.slug,
                    "titleEn": p.title_en,
                    "titleFr": p.title_fr,
                    "adminOnly": p.admin_only,
                    "hidden": policy.hidden_slug_set().contains(&p.slug.to_ascii_lowercase()),
                })
            })
            .collect();
        let services = feature_service_statuses(
            &admin.state,
            &settings,
            id,
            &feat.services,
            &feat.optional_services,
        );
        let admin_sections: Vec<Value> = feat
            .admin
            .iter()
            .map(|sec| {
                json!({
                    "section": sec.section,
                    "labelEn": sec.label_en,
                    "labelFr": sec.label_fr,
                    "icon": sec.icon,
                    "accessible": admin.ctx.admin.has_section(&sec.section),
                })
            })
            .collect();

        items.push(json!({
            "id": id,
            "name": feat.name,
            "descriptionEn": feat.description_en,
            "descriptionFr": feat.description_fr,
            "icon": feat.icon,
            "core": feat.core,
            "active": active,
            "pages": pages,
            "apiCount": feature_api_count(id),
            "services": services,
            "adminSections": admin_sections,
        }));
    }

    Ok(Json(json!({
        "activeCount": active_count,
        "totalCount": total_count,
        "items": items,
    })))
}

#[derive(Debug, Deserialize)]
struct FeatureActivePayload {
    active: bool,
}

async fn set_feature_active(
    admin: AdminWrite<section::Features, cap::Edit>,
    Path(feature_id): Path<String>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    set_feature_active_by_id(admin, feature_id, body).await
}

/// Shared handler for `PUT /api/v1/admin/features/{featureId}` (also wired onto
/// static feature-admin routes `/features/{events,tournaments,deck-vote}` so Axum
/// static-route precedence never shadows feature toggling with 405).
pub(super) async fn set_feature_active_by_id(
    admin: AdminWrite<section::Features, cap::Edit>,
    feature_id: String,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    if !admin.state.features().definitions().contains_key(&feature_id) {
        return Err(AppError::admin_not_found("Feature not found."));
    }
    let payload: FeatureActivePayload = parse_admin_json(&body)?;

    let current_raw = admin.state.settings.get("features_disabled", "[]").await;
    let mut disabled: Vec<String> = serde_json::from_str(&current_raw).unwrap_or_default();
    if payload.active {
        disabled.retain(|id| id != &feature_id);
    } else if !disabled.contains(&feature_id) {
        disabled.push(feature_id.clone());
    }
    disabled.sort();
    disabled.dedup();
    let encoded = serde_json::to_string(&disabled).unwrap_or_else(|_| "[]".to_string());
    if let Err(err) = admin
        .state
        .settings
        .set("features_disabled", Some(&encoded))
        .await
    {
        tracing::warn!(error = %err, "save features_disabled failed");
        return Err(admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not update feature state.",
            "save_failed",
        ));
    }

    Ok(Json(json!({ "id": feature_id, "active": payload.active })))
}

#[cfg(test)]
mod tests {
    use super::{
        GROUP_ICON_MAX_CHARS, GROUP_NAME_MAX_CHARS, GROUP_SLUG_BASE_MAX_CHARS,
        bounded_group_slug_base, validate_group_fields,
    };

    #[test]
    fn validate_group_fields_enforces_column_limits() {
        let ok_name = "G".repeat(GROUP_NAME_MAX_CHARS);
        let ok_icon = "i".repeat(GROUP_ICON_MAX_CHARS);
        let mut ok_errors = Vec::new();
        validate_group_fields(&ok_name, &ok_icon, &mut ok_errors);
        assert!(ok_errors.is_empty(), "expected no errors, got {ok_errors:?}");

        let long_name = "G".repeat(GROUP_NAME_MAX_CHARS + 1);
        let long_icon = "i".repeat(GROUP_ICON_MAX_CHARS + 1);
        let mut errors = Vec::new();
        validate_group_fields(&long_name, &long_icon, &mut errors);
        assert_eq!(errors.len(), 2, "expected 2 errors, got {errors:?}");
        assert!(errors[0].contains("100"));
        assert!(errors[1].contains("100"));

        let mut empty_errors = Vec::new();
        validate_group_fields("", "", &mut empty_errors);
        assert_eq!(empty_errors.len(), 1);
    }

    #[test]
    fn bounded_group_slug_base_leaves_room_for_numeric_suffix() {
        let name = "team ".repeat(20);
        let slug = bounded_group_slug_base(&name);
        assert!(slug.len() <= GROUP_SLUG_BASE_MAX_CHARS);
        assert!(!slug.ends_with('-'));
        assert!(!slug.is_empty());
        assert_eq!(bounded_group_slug_base("!!!"), "group");
    }
}
