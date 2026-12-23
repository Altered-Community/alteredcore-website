use std::sync::OnceLock;

use regex::Regex;
use sqlx::MySql;

use crate::error::{Result, StackToolsError};

/// Validate that a MySQL table prefix matches `^[a-zA-Z0-9_]*$`,
/// preventing SQL injection through dynamic table names.
pub fn validate_table_prefix(prefix: &str) -> Result<()> {
    if !prefix
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'_')
    {
        return Err(StackToolsError::InvalidPrefix(prefix.to_string()));
    }
    Ok(())
}

/// Validate a bare snake_case table name (`^[a-z0-9_]+$`) and format `` `<prefix><table>` ``.
pub fn prefixed_table(prefix: &str, table: &str) -> Result<String> {
    validate_table_prefix(prefix)?;
    if table.is_empty()
        || !table
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
    {
        return Err(StackToolsError::InvalidTableName(table.to_string()));
    }
    Ok(format!("`{prefix}{table}`"))
}

/// Replace literal `{prefix}` tokens inside migration/schema SQL scripts
/// (matches `str_replace('{prefix}', DB_PREFIX, $sql)` in `sql/migrate.php` and `sql/bootstrap.php`).
pub fn apply_prefix(sql: &str, prefix: &str) -> Result<String> {
    validate_table_prefix(prefix)?;
    Ok(sql.replace("{prefix}", prefix))
}

/// Rewrite `{tablename}` placeholders to `` `<prefix>tablename` ``
/// (matches PHP `includes/db.php::q()` and `alteredcore-server`).
pub fn rewrite_table_placeholders(sql: &str, prefix: &str) -> Result<String> {
    validate_table_prefix(prefix)?;
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| Regex::new(r"\{([a-z_]+)\}").expect("valid placeholder regex"));
    Ok(re
        .replace_all(sql, |caps: &regex::Captures<'_>| {
            format!("`{prefix}{}`", &caps[1])
        })
        .into_owned())
}

/// Read a single key from `{prefix}site_settings`.
pub async fn get_setting<'e, E>(exec: E, prefix: &str, key: &str) -> Result<Option<String>>
where
    E: sqlx::Executor<'e, Database = MySql>,
{
    let tbl = prefixed_table(prefix, "site_settings")?;
    let query = format!("SELECT `value` FROM {tbl} WHERE `key` = ? LIMIT 1");
    let value: Option<Option<String>> = sqlx::query_scalar(&query)
        .bind(key)
        .fetch_optional(exec)
        .await
        .map_err(|source| StackToolsError::Database {
            context: format!("read site_settings[{key}]"),
            source,
        })?;
    Ok(value.flatten())
}

/// Insert or update a single key in `{prefix}site_settings`.
pub async fn save_setting<'e, E>(exec: E, prefix: &str, key: &str, value: &str) -> Result<()>
where
    E: sqlx::Executor<'e, Database = MySql>,
{
    let tbl = prefixed_table(prefix, "site_settings")?;
    let query = format!(
        "INSERT INTO {tbl} (`key`, `value`) VALUES (?, ?) \
         ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)"
    );
    sqlx::query(&query)
        .bind(key)
        .bind(value)
        .execute(exec)
        .await
        .map_err(|source| StackToolsError::Database {
            context: format!("upsert site_settings[{key}]"),
            source,
        })?;
    Ok(())
}
