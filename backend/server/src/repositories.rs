pub mod cms;
pub mod community;
pub mod groups;
pub mod menus;
pub mod news;
pub mod users;

use chrono::Utc;
use sqlx::Row;

use crate::db::Database;

/// Parse a MySQL datetime/timestamp column into `YYYY-MM-DD HH:MM:SS` string.
pub fn row_datetime_opt(row: &sqlx::mysql::MySqlRow, col: &str) -> Option<String> {
    if let Ok(Some(dt)) = row.try_get::<Option<chrono::NaiveDateTime>, _>(col) {
        return Some(dt.format("%Y-%m-%d %H:%M:%S").to_string());
    }
    if let Ok(Some(dt)) = row.try_get::<Option<chrono::DateTime<Utc>>, _>(col) {
        return Some(dt.format("%Y-%m-%d %H:%M:%S").to_string());
    }
    row.try_get::<Option<String>, _>(col)
        .ok()
        .flatten()
        .filter(|s| !s.is_empty())
}

/// Read an integer column tolerating signed/unsigned MySQL integer types.
pub fn row_i64(row: &sqlx::mysql::MySqlRow, col: &str) -> i64 {
    row.try_get::<i64, _>(col)
        .or_else(|_| row.try_get::<i32, _>(col).map(i64::from))
        .or_else(|_| row.try_get::<u32, _>(col).map(i64::from))
        .or_else(|_| row.try_get::<u64, _>(col).map(|v| v as i64))
        .or_else(|_| row.try_get::<i16, _>(col).map(i64::from))
        .or_else(|_| row.try_get::<i8, _>(col).map(i64::from))
        .unwrap_or(0)
}

pub fn row_opt_i64(row: &sqlx::mysql::MySqlRow, col: &str) -> Option<i64> {
    if let Ok(v) = row.try_get::<Option<i64>, _>(col) {
        return v;
    }
    if let Ok(v) = row.try_get::<Option<i32>, _>(col) {
        return v.map(i64::from);
    }
    if let Ok(v) = row.try_get::<Option<u32>, _>(col) {
        return v.map(i64::from);
    }
    None
}

pub fn row_bool(row: &sqlx::mysql::MySqlRow, col: &str) -> bool {
    row.try_get::<bool, _>(col)
        .or_else(|_| row.try_get::<i8, _>(col).map(|v| v != 0))
        .or_else(|_| row.try_get::<i32, _>(col).map(|v| v != 0))
        .or_else(|_| row.try_get::<u8, _>(col).map(|v| v != 0))
        .unwrap_or(false)
}

/// Atomically swap two adjacent rows' `sort_order` values (or re-index with step 10 when tied)
/// inside a single MySQL transaction. `update_sql` must be a pre-rewritten query of the form
/// ``UPDATE `<prefix>table` SET sort_order = ? WHERE id = ?``.
pub async fn swap_sort_order(
    db: &Database,
    update_sql: &str,
    list: &[(i64, i64)],
    id: i64,
    is_up: bool,
) -> Result<(), sqlx::Error> {
    let Some(pos) = list.iter().position(|(rid, _)| *rid == id) else {
        return Ok(());
    };
    let swap_pos = if is_up {
        pos.checked_sub(1)
    } else {
        (pos + 1 < list.len()).then_some(pos + 1)
    };
    let Some(sp) = swap_pos else {
        return Ok(());
    };

    let (swap_id, sort_b) = list[sp];
    let sort_a = list[pos].1;

    let mut tx = db.pool().begin().await?;
    if sort_a == sort_b {
        let mut reordered: Vec<i64> = list.iter().map(|(rid, _)| *rid).collect();
        reordered.swap(pos, sp);
        for (idx, rid) in reordered.iter().enumerate() {
            sqlx::query(update_sql)
                .bind(((idx + 1) * 10) as i64)
                .bind(*rid)
                .execute(&mut *tx)
                .await?;
        }
    } else {
        sqlx::query(update_sql)
            .bind(sort_b)
            .bind(id)
            .execute(&mut *tx)
            .await?;
        sqlx::query(update_sql)
            .bind(sort_a)
            .bind(swap_id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(())
}

/// Fetch `(id, sort_order)` pairs using a pre-rewritten `SELECT id, sort_order ...` query.
pub async fn fetch_sort_order_list(
    db: &Database,
    select_sql: &str,
) -> Result<Vec<(i64, i64)>, sqlx::Error> {
    let rows = sqlx::query(select_sql).fetch_all(db.pool()).await?;
    Ok(rows
        .into_iter()
        .map(|r| (row_i64(&r, "id"), row_i64(&r, "sort_order")))
        .collect())
}
