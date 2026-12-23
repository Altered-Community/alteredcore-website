use sql_macros::sql;
use sqlx::Row;
use sqlx::mysql::MySqlRow;

use crate::db::Database;
use crate::repositories::{row_bool, row_i64};

/// Load a user row joined with group metadata by primary key.
pub async fn fetch_user_with_group(
    db: &Database,
    id: i64,
) -> Result<Option<MySqlRow>, sqlx::Error> {
    let sql = db.q(sql!(
        "SELECT u.*, g.name AS group_name, g.color AS group_color, g.icon AS group_icon \
         FROM {users} u \
         LEFT JOIN {user_groups} g ON g.id = u.group_id \
         WHERE u.id = ? LIMIT 1"
    ));
    sqlx::query(&sql).bind(id).fetch_optional(db.pool()).await
}

/// Load a user row by primary key (without joins).
pub async fn fetch_user_by_id(db: &Database, id: i64) -> Result<Option<MySqlRow>, sqlx::Error> {
    let sql = db.q(sql!("SELECT * FROM {users} WHERE id = ? LIMIT 1"));
    sqlx::query(&sql).bind(id).fetch_optional(db.pool()).await
}

/// Return true if another user already owns `admin_username`.
pub async fn admin_username_exists(
    db: &Database,
    username: &str,
    exclude_id: Option<i64>,
) -> Result<bool, sqlx::Error> {
    let exists = if let Some(eid) = exclude_id {
        let sql = db.q(sql!("SELECT id FROM {users} WHERE admin_username = ? AND id != ? LIMIT 1"));
        sqlx::query_scalar::<_, i64>(&sql)
            .bind(username)
            .bind(eid)
            .fetch_optional(db.pool())
            .await?
    } else {
        let sql = db.q(sql!("SELECT id FROM {users} WHERE admin_username = ? LIMIT 1"));
        sqlx::query_scalar::<_, i64>(&sql)
            .bind(username)
            .fetch_optional(db.pool())
            .await?
    };
    Ok(exists.is_some())
}

/// Count users with `is_admin = 1` (optionally excluding `exclude_id`).
pub async fn count_super_admins(
    db: &Database,
    exclude_id: Option<i64>,
) -> Result<i64, sqlx::Error> {
    if let Some(eid) = exclude_id {
        let sql = db.q(sql!("SELECT COUNT(*) AS n FROM {users} WHERE is_admin = 1 AND id != ?"));
        sqlx::query_scalar::<_, i64>(&sql)
            .bind(eid)
            .fetch_one(db.pool())
            .await
    } else {
        let sql = db.q(sql!("SELECT COUNT(*) AS n FROM {users} WHERE is_admin = 1"));
        sqlx::query_scalar::<_, i64>(&sql)
            .fetch_one(db.pool())
            .await
    }
}

/// Delete a user row by primary key, returning rows affected.
pub async fn delete_user_by_id(db: &Database, id: i64) -> Result<u64, sqlx::Error> {
    let sql = db.q(sql!("DELETE FROM {users} WHERE id = ?"));
    Ok(sqlx::query(&sql)
        .bind(id)
        .execute(db.pool())
        .await?
        .rows_affected())
}

/// Helper summarizing `(id, is_admin)` from a user row.
pub fn user_is_admin(row: &MySqlRow) -> bool {
    row_bool(row, "is_admin")
}

/// Helper reading `group_id` as `i64` (defaulting to 0 if NULL).
pub fn user_group_id(row: &MySqlRow) -> i64 {
    row_i64(row, "group_id")
}

/// Helper reading optional `email`.
pub fn user_email(row: &MySqlRow) -> Option<String> {
    row.try_get::<Option<String>, _>("email").ok().flatten()
}
