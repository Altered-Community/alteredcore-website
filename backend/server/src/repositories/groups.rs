use serde_json::{Value, json};
use sql_macros::sql;
use sqlx::Row;

use crate::auth::rbac::UserGroup;
use crate::db::Database;
use crate::repositories::{row_bool, row_i64};

/// Load all user groups with their granted section keys ordered by `g.id ASC`.
pub async fn fetch_all_groups_with_sections(db: &Database) -> Result<Vec<UserGroup>, sqlx::Error> {
    let sql = db.q(sql!(
        "SELECT g.id, g.name, g.slug, g.color, g.icon, \
                g.can_access_admin, g.can_delete, g.can_publish, g.can_create, \
                g.can_edit, g.can_readonly_all, g.can_preview, \
                CAST(GROUP_CONCAT(p.section SEPARATOR ',') AS CHAR) AS sections \
         FROM {user_groups} g \
         LEFT JOIN {group_permissions} p ON p.group_id = g.id \
         GROUP BY g.id \
         ORDER BY g.id ASC"
    ));
    let rows = sqlx::query(&sql).fetch_all(db.pool()).await?;
    Ok(rows
        .into_iter()
        .map(|row| {
            let sections_raw: Option<String> = row
                .try_get::<Option<String>, _>("sections")
                .ok()
                .flatten()
                .or_else(|| {
                    row.try_get::<Option<Vec<u8>>, _>("sections")
                        .ok()
                        .flatten()
                        .and_then(|b| String::from_utf8(b).ok())
                });
            let sections = sections_raw
                .map(|s| {
                    s.split(',')
                        .map(|x| x.trim().to_string())
                        .filter(|x| !x.is_empty())
                        .collect()
                })
                .unwrap_or_default();
            UserGroup {
                id: row_i64(&row, "id"),
                name: row.try_get("name").unwrap_or_default(),
                slug: row.try_get("slug").unwrap_or_default(),
                color: row
                    .try_get("color")
                    .unwrap_or_else(|_| "#6b7280".to_string()),
                icon: row.try_get("icon").unwrap_or_default(),
                can_access_admin: row_bool(&row, "can_access_admin"),
                can_delete: row_bool(&row, "can_delete"),
                can_publish: row_bool(&row, "can_publish"),
                can_create: row_bool(&row, "can_create"),
                can_edit: row_bool(&row, "can_edit"),
                can_readonly_all: row_bool(&row, "can_readonly_all"),
                can_preview: row_bool(&row, "can_preview"),
                sections,
            }
        })
        .collect())
}

/// Load lightweight group summaries for the admin group-preview dropdown.
pub async fn fetch_preview_groups(db: &Database) -> Vec<Value> {
    let sql = db.q(sql!("SELECT id, name, color, icon FROM {user_groups} ORDER BY id ASC"));
    sqlx::query(&sql)
        .fetch_all(db.pool())
        .await
        .unwrap_or_default()
        .into_iter()
        .map(|r| {
            json!({
                "id": row_i64(&r, "id"),
                "name": r.try_get::<String, _>("name").unwrap_or_default(),
                "color": r.try_get::<String, _>("color").unwrap_or_else(|_| "#6b7280".into()),
                "icon": r.try_get::<String, _>("icon").unwrap_or_default(),
            })
        })
        .collect()
}

/// Count users assigned to `group_id`.
pub async fn count_users_in_group(db: &Database, group_id: i64) -> Result<i64, sqlx::Error> {
    let sql = db.q(sql!("SELECT COUNT(*) AS n FROM {users} WHERE group_id = ?"));
    sqlx::query_scalar::<_, i64>(&sql)
        .bind(group_id)
        .fetch_one(db.pool())
        .await
}

/// Delete a user group row (permissions are expected to cascade or be cleared inside tx).
pub async fn delete_group_by_id(db: &Database, group_id: i64) -> Result<u64, sqlx::Error> {
    let sql = db.q(sql!("DELETE FROM {user_groups} WHERE id = ?"));
    Ok(sqlx::query(&sql)
        .bind(group_id)
        .execute(db.pool())
        .await?
        .rows_affected())
}
