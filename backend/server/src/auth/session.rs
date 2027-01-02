use std::collections::HashMap;
use std::sync::Arc;

use anyhow::{Context, Result};
use chrono::{DateTime, NaiveDateTime, TimeZone, Utc};
use cookie::{Cookie, SameSite};
use http::HeaderMap;
use serde::{Deserialize, Serialize};
use sql_macros::sql;
use sqlx::Row;
use tokio::sync::RwLock;
use tracing::warn;

use crate::auth::cipher::{AuthTokenCipher, constant_time_eq, random_hex, sha256_hex};
use crate::config::AppConfig;
use crate::db::Database;

pub const REMEMBER_TTL_SECS: i64 = 15 * 86_400;
pub const SESSION_CLEANUP_BATCH_SIZE: u64 = 1000;
pub const SESSION_CLEANUP_MAX_BATCHES: usize = 100;
pub const SESSION_CAS_MAX_RETRIES: usize = 6;

fn is_false(b: &bool) -> bool {
    !*b
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FlashMessage {
    pub msg: String,
    #[serde(rename = "type")]
    pub kind: String,
}

/// Complete per-session payload stored as JSON in `{prefix}sessions.data`.
/// Mirrors every key used by PHP `$_SESSION` across `includes/auth-session.php`,
/// `includes/functions.php`, and `auth/*.php`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionData {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub csrf_token: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lang: Option<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub lang_explicit: bool,

    // Primary user ID
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub user_id: Option<i64>,

    // Keycloak OIDC state
    #[serde(default)]
    pub kc_logged_in: bool,
    #[serde(default)]
    pub kc_logged_in_at: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kc_sub: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kc_email: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kc_username: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kc_id_token: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kc_access_token: Option<String>,
    #[serde(default)]
    pub kc_access_token_exp: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kc_state: Option<String>,
    #[serde(default)]
    pub kc_silent: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kc_return_url: Option<String>,

    // Local auth state
    #[serde(default)]
    pub local_logged_in: bool,
    #[serde(default)]
    pub local_logged_in_at: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_email: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_username: Option<String>,

    // Break-glass Super Admin session state
    #[serde(default)]
    pub admin_logged_in: bool,
    #[serde(default)]
    pub admin_logged_in_at: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub admin_username: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub admin_pw_fp: Option<String>,

    // Admin "View as..." group preview
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sa_preview_group_id: Option<i64>,

    // Flash message & form state
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub flash: Option<FlashMessage>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub login_fails: Vec<i64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub reg_attempts: Vec<i64>,
    #[serde(default, skip_serializing_if = "HashMap::is_empty")]
    pub rate_limits: HashMap<String, i64>,
}

impl SessionData {
    /// Ensure a 32-byte (64-char hex) per-session CSRF token exists and return it.
    pub fn ensure_csrf_token(&mut self) -> String {
        if let Some(ref tok) = self.csrf_token
            && !tok.is_empty()
        {
            return tok.clone();
        }
        let tok = random_hex(32);
        self.csrf_token = Some(tok.clone());
        tok
    }

    /// Constant-time verification of a submitted CSRF token against the session token.
    pub fn csrf_valid(&self, candidate: Option<&str>) -> bool {
        let Some(expected) = self.csrf_token.as_deref() else {
            return false;
        };
        let Some(provided) = candidate else {
            return false;
        };
        if expected.is_empty() || provided.is_empty() {
            return false;
        }
        constant_time_eq(expected, provided)
    }

    pub fn set_kc_access_token(&mut self, cipher: &AuthTokenCipher, token: Option<&str>) {
        self.kc_access_token = encrypt_session_token(cipher, token, "kc_access_token");
    }

    pub fn kc_access_token_plain(&self, cipher: &AuthTokenCipher) -> Option<String> {
        let stored = self.kc_access_token.as_deref()?;
        cipher.decrypt_authenticated(stored)
    }

    pub fn set_kc_id_token(&mut self, cipher: &AuthTokenCipher, token: Option<&str>) {
        self.kc_id_token = encrypt_session_token(cipher, token, "kc_id_token");
    }

    pub fn kc_id_token_plain(&self, cipher: &AuthTokenCipher) -> Option<String> {
        let stored = self.kc_id_token.as_deref()?;
        cipher.decrypt_authenticated(stored)
    }

    pub fn clear_kc(&mut self) {
        self.kc_logged_in = false;
        self.kc_logged_in_at = 0;
        self.kc_sub = None;
        self.kc_email = None;
        self.kc_username = None;
        self.kc_id_token = None;
        self.kc_access_token = None;
        self.kc_access_token_exp = 0;
        self.sa_preview_group_id = None;
        self.user_id = None;
    }

    pub fn clear_local(&mut self) {
        self.local_logged_in = false;
        self.local_logged_in_at = 0;
        self.local_email = None;
        self.local_username = None;
        self.sa_preview_group_id = None;
        self.user_id = None;
    }

    pub fn clear_admin(&mut self) {
        self.admin_logged_in = false;
        self.admin_logged_in_at = 0;
        self.admin_username = None;
        self.admin_pw_fp = None;
    }

    /// Exact port of `AuthSessionManager::clearAuthSession()`.
    pub fn clear_auth(&mut self) {
        self.clear_admin();
        self.clear_local();
        self.clear_kc();
        self.kc_return_url = None;
        self.csrf_token = None;
    }

    /// Check cross-installation `ac_global_logout` timestamp cookie against latest login time.
    pub fn global_logout_is_valid(&self, global_logout_cookie: Option<&str>) -> bool {
        let Some(raw) = global_logout_cookie else {
            return true;
        };
        let logout_at = raw.trim().parse::<i64>().unwrap_or(0);
        if logout_at <= 0 {
            return true;
        }
        let logged_in_at = self
            .kc_logged_in_at
            .max(self.local_logged_in_at)
            .max(self.admin_logged_in_at);
        logged_in_at > logout_at
    }

    pub fn set_flash(&mut self, msg: impl Into<String>, kind: impl Into<String>) {
        self.flash = Some(FlashMessage {
            msg: msg.into(),
            kind: kind.into(),
        });
    }

    pub fn take_flash(&mut self) -> Option<FlashMessage> {
        self.flash.take()
    }

    /// Merge field-level changes (`base -> desired`) onto a concurrently updated `latest` row
    /// so parallel requests touching independent session fields (e.g. `lang` vs `csrf_token` vs
    /// `flash` vs `kc_access_token`) never clobber each other.
    pub fn merge_diff(base: &SessionData, desired: &SessionData, latest: &SessionData) -> SessionData {
        macro_rules! pick {
            ($field:ident) => {
                if desired.$field != base.$field {
                    desired.$field.clone()
                } else {
                    latest.$field.clone()
                }
            };
        }

        let login_fails = if desired.login_fails != base.login_fails {
            if desired.login_fails.is_empty() {
                Vec::new()
            } else {
                let mut merged = latest.login_fails.clone();
                for ts in &desired.login_fails {
                    if !base.login_fails.contains(ts) && !merged.contains(ts) {
                        merged.push(*ts);
                    }
                }
                merged
            }
        } else {
            latest.login_fails.clone()
        };

        let reg_attempts = if desired.reg_attempts != base.reg_attempts {
            if desired.reg_attempts.is_empty() {
                Vec::new()
            } else {
                let mut merged = latest.reg_attempts.clone();
                for ts in &desired.reg_attempts {
                    if !base.reg_attempts.contains(ts) && !merged.contains(ts) {
                        merged.push(*ts);
                    }
                }
                merged
            }
        } else {
            latest.reg_attempts.clone()
        };

        let rate_limits = if desired.rate_limits != base.rate_limits {
            let mut merged = latest.rate_limits.clone();
            for (k, v) in &desired.rate_limits {
                if base.rate_limits.get(k) != Some(v) {
                    merged.insert(k.clone(), *v);
                }
            }
            for k in base.rate_limits.keys() {
                if !desired.rate_limits.contains_key(k) {
                    merged.remove(k);
                }
            }
            merged
        } else {
            latest.rate_limits.clone()
        };

        SessionData {
            csrf_token: pick!(csrf_token),
            lang: pick!(lang),
            lang_explicit: pick!(lang_explicit),
            user_id: pick!(user_id),
            kc_logged_in: pick!(kc_logged_in),
            kc_logged_in_at: pick!(kc_logged_in_at),
            kc_sub: pick!(kc_sub),
            kc_email: pick!(kc_email),
            kc_username: pick!(kc_username),
            kc_id_token: pick!(kc_id_token),
            kc_access_token: pick!(kc_access_token),
            kc_access_token_exp: pick!(kc_access_token_exp),
            kc_state: pick!(kc_state),
            kc_silent: pick!(kc_silent),
            kc_return_url: pick!(kc_return_url),
            local_logged_in: pick!(local_logged_in),
            local_logged_in_at: pick!(local_logged_in_at),
            local_email: pick!(local_email),
            local_username: pick!(local_username),
            admin_logged_in: pick!(admin_logged_in),
            admin_logged_in_at: pick!(admin_logged_in_at),
            admin_username: pick!(admin_username),
            admin_pw_fp: pick!(admin_pw_fp),
            sa_preview_group_id: pick!(sa_preview_group_id),
            flash: pick!(flash),
            login_fails,
            reg_attempts,
            rate_limits,
        }
    }
}

/// Encrypted payload stored inside the `kc_remember` cookie.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KcRememberPayload {
    pub uid: i64,
    pub exp: i64,
    #[serde(default)]
    pub iat: Option<i64>,
    #[serde(default)]
    pub rtf: Option<String>,
}

impl KcRememberPayload {
    pub fn encode(&self, cipher: &AuthTokenCipher) -> Result<String> {
        let json = serde_json::to_string(self)?;
        cipher.encrypt(&json)
    }

    /// Decrypts ONLY authenticated `v2:` AES-256-GCM cookies (rejects legacy CBC).
    pub fn decode(cipher: &AuthTokenCipher, cookie_val: &str) -> Option<Self> {
        let plaintext = cipher.decrypt_authenticated(cookie_val)?;
        serde_json::from_str(&plaintext).ok()
    }
}

/// Outcome of loading a session row from the store, distinguishing a missing/expired row
/// from a storage/MySQL failure or corrupted JSON payload.
#[derive(Debug, Clone)]
pub struct LoadedSession {
    pub data: SessionData,
    pub version: u64,
}

#[derive(Debug)]
pub enum SessionLoadOutcome {
    Found(Box<LoadedSession>),
    NotFound,
    StorageError(String),
}

#[derive(Debug, Clone)]
pub struct StoredSession {
    data: SessionData,
    expires_at: i64,
    version: u64,
}

/// Pluggable session storage: MySQL `{prefix}sessions` in production, in-memory map in tests.
#[derive(Debug, Clone)]
pub enum SessionStore {
    MySql(Database),
    Memory(Arc<RwLock<HashMap<String, StoredSession>>>),
}

impl SessionStore {
    pub fn mysql(db: Database) -> Self {
        Self::MySql(db)
    }

    pub fn in_memory() -> Self {
        Self::Memory(Arc::new(RwLock::new(HashMap::new())))
    }

    /// Hash raw session cookie token so DB rows never hold raw bearer cookie values.
    fn session_key(raw_token: &str) -> String {
        sha256_hex(raw_token)
    }

    pub fn generate_token() -> String {
        random_hex(32)
    }

    /// Load a session while distinguishing missing/expired rows from storage/decode errors.
    pub async fn load_with_version(&self, raw_token: &str, now: i64) -> SessionLoadOutcome {
        if raw_token.len() < 16 || raw_token.len() > 128 {
            return SessionLoadOutcome::NotFound;
        }
        let key = Self::session_key(raw_token);
        match self {
            Self::MySql(db) => {
                let sql = db.q(sql!(
                    "SELECT data, version FROM {sessions} WHERE id = ? AND expires_at > ? LIMIT 1"
                ));
                let row = match sqlx::query(&sql)
                    .bind(&key)
                    .bind(now.max(0) as u64)
                    .fetch_optional(db.pool())
                    .await
                {
                    Ok(Some(row)) => row,
                    Ok(None) => return SessionLoadOutcome::NotFound,
                    Err(err) => {
                        warn!(error = %err, "failed to load session row from MySQL");
                        return SessionLoadOutcome::StorageError(err.to_string());
                    }
                };
                let json: String = match row.try_get(0) {
                    Ok(val) => val,
                    Err(err) => {
                        warn!(error = %err, "failed to decode session data column from MySQL");
                        return SessionLoadOutcome::StorageError(err.to_string());
                    }
                };
                let version: u64 = row.try_get::<u64, _>(1).unwrap_or(1);
                match serde_json::from_str(&json) {
                    Ok(data) => SessionLoadOutcome::Found(Box::new(LoadedSession { data, version })),
                    Err(err) => {
                        warn!(error = %err, "failed to deserialize session JSON payload");
                        SessionLoadOutcome::StorageError(err.to_string())
                    }
                }
            }
            Self::Memory(map) => {
                let guard = map.read().await;
                let Some(entry) = guard.get(&key) else {
                    return SessionLoadOutcome::NotFound;
                };
                if entry.expires_at > now {
                    SessionLoadOutcome::Found(Box::new(LoadedSession {
                        data: entry.data.clone(),
                        version: entry.version,
                    }))
                } else {
                    SessionLoadOutcome::NotFound
                }
            }
        }
    }

    pub async fn load(&self, raw_token: &str, now: i64) -> Option<SessionData> {
        match self.load_with_version(raw_token, now).await {
            SessionLoadOutcome::Found(loaded) => Some(loaded.data),
            SessionLoadOutcome::NotFound | SessionLoadOutcome::StorageError(_) => None,
        }
    }

    pub async fn save(&self, raw_token: &str, data: &SessionData, expires_at: i64) -> Result<()> {
        let key = Self::session_key(raw_token);
        let json = serde_json::to_string(data).context("serialize session data")?;
        match self {
            Self::MySql(db) => {
                let sql = db.q(sql!(
                    "INSERT INTO {sessions} (id, user_id, data, expires_at, version) VALUES (?, ?, ?, ?, 1) \
                     ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), data = VALUES(data), \
                     expires_at = VALUES(expires_at), version = version + 1"
                ));
                sqlx::query(&sql)
                    .bind(&key)
                    .bind(data.user_id)
                    .bind(&json)
                    .bind(expires_at.max(0) as u64)
                    .execute(db.pool())
                    .await
                    .context("save session row")?;
                Ok(())
            }
            Self::Memory(map) => {
                let mut guard = map.write().await;
                let next_ver = guard.get(&key).map_or(1, |s| s.version.saturating_add(1));
                guard.insert(
                    key,
                    StoredSession {
                        data: data.clone(),
                        expires_at,
                        version: next_ver,
                    },
                );
                Ok(())
            }
        }
    }

    /// Optimistic concurrency save using `version` CAS + bounded merge/retry on conflict.
    /// Prevents concurrent requests on the same session cookie from silently clobbering
    /// each other's updates to independent fields.
    pub async fn save_cas(
        &self,
        raw_token: &str,
        base: &SessionData,
        desired: &SessionData,
        expected_version: Option<u64>,
        expires_at: i64,
        now: i64,
    ) -> Result<()> {
        let Some(mut version) = expected_version else {
            return self.save(raw_token, desired, expires_at).await;
        };

        let key = Self::session_key(raw_token);
        let mut candidate = desired.clone();

        match self {
            Self::MySql(db) => {
                let update_sql = db.q(sql!(
                    "UPDATE {sessions} \
                     SET user_id = ?, data = ?, expires_at = ?, version = version + 1 \
                     WHERE id = ? AND version = ?"
                ));
                for attempt in 0..SESSION_CAS_MAX_RETRIES {
                    let json = serde_json::to_string(&candidate).context("serialize session data")?;
                    let res = sqlx::query(&update_sql)
                        .bind(candidate.user_id)
                        .bind(&json)
                        .bind(expires_at.max(0) as u64)
                        .bind(&key)
                        .bind(version)
                        .execute(db.pool())
                        .await
                        .context("cas update session row")?;
                    if res.rows_affected() == 1 {
                        return Ok(());
                    }

                    // Row was updated concurrently or deleted (e.g. concurrent logout).
                    match self.load_with_version(raw_token, now).await {
                        SessionLoadOutcome::Found(latest) => {
                            candidate = SessionData::merge_diff(base, desired, &latest.data);
                            version = latest.version;
                        }
                        SessionLoadOutcome::NotFound => {
                            // Do not resurrect a session deleted by a concurrent logout.
                            tracing::debug!(
                                attempt,
                                "session row disappeared during CAS retry; skipping write to avoid resurrecting destroyed session"
                            );
                            return Ok(());
                        }
                        SessionLoadOutcome::StorageError(msg) => {
                            anyhow::bail!("session CAS reload failed: {msg}");
                        }
                    }
                }
                anyhow::bail!(
                    "session CAS conflict persisted after {SESSION_CAS_MAX_RETRIES} retries"
                )
            }
            Self::Memory(map) => {
                let mut guard = map.write().await;
                let Some(entry) = guard.get_mut(&key) else {
                    // Do not resurrect a destroyed session.
                    return Ok(());
                };
                if entry.version == version {
                    entry.data = candidate;
                } else {
                    entry.data = SessionData::merge_diff(base, desired, &entry.data);
                }
                entry.expires_at = expires_at;
                entry.version = entry.version.saturating_add(1);
                Ok(())
            }
        }
    }

    pub async fn delete(&self, raw_token: &str) -> Result<()> {
        let key = Self::session_key(raw_token);
        match self {
            Self::MySql(db) => {
                let sql = db.q(sql!("DELETE FROM {sessions} WHERE id = ?"));
                sqlx::query(&sql)
                    .bind(&key)
                    .execute(db.pool())
                    .await
                    .context("delete session row")?;
                Ok(())
            }
            Self::Memory(map) => {
                let mut guard = map.write().await;
                guard.remove(&key);
                Ok(())
            }
        }
    }

    /// Delete expired sessions in bounded batches of `SESSION_CLEANUP_BATCH_SIZE` rows
    /// until fewer than a full batch is deleted (or `SESSION_CLEANUP_MAX_BATCHES` is reached),
    /// yielding between batches so the table never stays locked.
    pub async fn cleanup_expired(&self, now: i64) -> Result<u64> {
        match self {
            Self::MySql(db) => {
                let sql = db.q(sql!("DELETE FROM {sessions} WHERE expires_at <= ? LIMIT 1000"));
                let cutoff = now.max(0) as u64;
                purge_in_batches(
                    SESSION_CLEANUP_BATCH_SIZE,
                    SESSION_CLEANUP_MAX_BATCHES,
                    || async {
                        let res = sqlx::query(&sql)
                            .bind(cutoff)
                            .execute(db.pool())
                            .await
                            .context("cleanup expired sessions")?;
                        Ok(res.rows_affected())
                    },
                )
                .await
            }
            Self::Memory(map) => {
                let mut guard = map.write().await;
                let before = guard.len();
                guard.retain(|_, v| v.expires_at > now);
                Ok((before - guard.len()) as u64)
            }
        }
    }
}

/// Repeatedly execute a bounded batch delete until fewer than `batch_size` rows are affected
/// or `max_batches` iterations complete, yielding cooperatively between batches.
pub async fn purge_in_batches<F, Fut>(
    batch_size: u64,
    max_batches: usize,
    mut delete_batch: F,
) -> Result<u64>
where
    F: FnMut() -> Fut,
    Fut: std::future::Future<Output = Result<u64>>,
{
    let mut total = 0u64;
    for batch in 0..max_batches {
        let affected = delete_batch().await?;
        total = total.saturating_add(affected);
        if affected < batch_size {
            break;
        }
        if batch + 1 < max_batches {
            tokio::task::yield_now().await;
        }
    }
    Ok(total)
}

/// Parse all `Cookie:` headers from an HTTP request into a map.
pub fn parse_request_cookies(headers: &HeaderMap) -> HashMap<String, String> {
    let mut out = HashMap::new();
    for val in headers.get_all(http::header::COOKIE) {
        if let Ok(raw) = val.to_str() {
            for part in raw.split(';') {
                let trimmed = part.trim();
                if let Some((k, v)) = trimmed.split_once('=') {
                    let key = k.trim();
                    if !key.is_empty() {
                        // Percent-decode cookie value if encoded; fall back to raw.
                        let decoded = percent_encoding::percent_decode_str(v.trim())
                            .decode_utf8()
                            .map(|c| c.into_owned())
                            .unwrap_or_else(|_| v.trim().to_string());
                        out.insert(key.to_string(), decoded);
                    }
                }
            }
        }
    }
    out
}

pub fn build_http_cookie(
    name: impl Into<String>,
    value: impl Into<String>,
    path: impl Into<String>,
    max_age_secs: Option<i64>,
    secure: bool,
    http_only: bool,
) -> String {
    let mut b = Cookie::build((name.into(), value.into()))
        .path(path.into())
        .same_site(SameSite::Lax)
        .secure(secure)
        .http_only(http_only);
    if let Some(secs) = max_age_secs {
        b = b.max_age(cookie::time::Duration::seconds(secs));
    }
    b.build().encoded().to_string()
}

pub fn build_session_set_cookie(cfg: &AppConfig, token: &str, secure: bool) -> String {
    let lifetime = (cfg.session_lifetime_days as i64) * 86_400;
    build_http_cookie(
        cfg.session_cookie_name(),
        token,
        cfg.session_cookie_path(),
        Some(lifetime),
        secure,
        true,
    )
}

pub fn build_expired_cookie(name: &str, path: &str, secure: bool) -> String {
    Cookie::build((name.to_string(), String::new()))
        .path(path.to_string())
        .same_site(SameSite::Lax)
        .secure(secure)
        .http_only(true)
        .max_age(cookie::time::Duration::seconds(0))
        .expires(cookie::time::OffsetDateTime::UNIX_EPOCH)
        .build()
        .to_string()
}

pub fn build_global_logout_cookie(now: i64, secure: bool) -> String {
    build_http_cookie(
        "ac_global_logout",
        now.to_string(),
        "/",
        Some(30 * 86_400),
        secure,
        true,
    )
}

/// Parse a persisted timestamp setting that may be stored either as a Unix epoch integer
/// string or a legacy `Y-m-d H:i:s` datetime string (matches `AuthSessionManager::parseTimestampSetting`).
pub fn parse_timestamp_setting(raw: &str) -> i64 {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return 0;
    }
    if trimmed.bytes().all(|b| b.is_ascii_digit()) {
        return trimmed.parse::<i64>().unwrap_or(0);
    }
    if let Ok(dt) = DateTime::parse_from_rfc3339(trimmed) {
        return dt.timestamp();
    }
    if let Ok(naive) = NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%d %H:%M:%S") {
        return Utc.from_utc_datetime(&naive).timestamp();
    }
    0
}

fn encrypt_session_token(
    cipher: &AuthTokenCipher,
    token: Option<&str>,
    field: &'static str,
) -> Option<String> {
    let raw = token.filter(|t| !t.is_empty())?;
    match cipher.encrypt(raw) {
        Ok(encrypted) => Some(encrypted),
        Err(err) => {
            warn!(error = %err, field, "failed to encrypt Keycloak session token; refusing to store plaintext");
            None
        }
    }
}

pub fn unix_now() -> i64 {
    Utc::now().timestamp()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn csrf_token_generation_and_constant_time_check() {
        let mut s = SessionData::default();
        assert!(!s.csrf_valid(Some("anything")));
        let tok = s.ensure_csrf_token();
        assert_eq!(tok.len(), 64);
        assert!(tok.bytes().all(|b| b.is_ascii_hexdigit()));
        assert_eq!(s.ensure_csrf_token(), tok);
        assert!(s.csrf_valid(Some(&tok)));
        assert!(!s.csrf_valid(Some("wrong")));
        assert!(!s.csrf_valid(None));
    }

    #[test]
    fn global_logout_validation() {
        let mut s = SessionData {
            kc_logged_in: true,
            kc_logged_in_at: 1000,
            ..Default::default()
        };
        assert!(s.global_logout_is_valid(None));
        assert!(s.global_logout_is_valid(Some("999")));
        assert!(!s.global_logout_is_valid(Some("1000")));
        assert!(!s.global_logout_is_valid(Some("1001")));
        s.admin_logged_in_at = 2000;
        assert!(s.global_logout_is_valid(Some("1500")));
    }

    #[test]
    fn parse_timestamp_setting_epoch_and_mysql_datetime() {
        assert_eq!(parse_timestamp_setting(""), 0);
        assert_eq!(parse_timestamp_setting("1700000000"), 1_700_000_000);
        assert_eq!(
            parse_timestamp_setting("2026-01-01 00:00:00"),
            1_767_225_600
        );
    }

    #[tokio::test]
    async fn memory_session_store_lifecycle_and_expiry_cleanup() {
        let store = SessionStore::in_memory();
        let tok = SessionStore::generate_token();
        let mut data = SessionData {
            user_id: Some(42),
            ..Default::default()
        };
        data.ensure_csrf_token();

        store.save(&tok, &data, 2000).await.unwrap();
        assert_eq!(store.load(&tok, 1500).await.unwrap().user_id, Some(42));
        assert!(store.load(&tok, 2000).await.is_none());

        let cleaned = store.cleanup_expired(2000).await.unwrap();
        assert_eq!(cleaned, 1);
    }

    #[test]
    fn kc_remember_cookie_roundtrip_rejects_legacy_cbc() {
        let cipher = AuthTokenCipher::new("4f3c2a1b0d9e8f70615243342536271809a1b2c3d4e5f60718293a4b5c6d7e8f");
        let payload = KcRememberPayload {
            uid: 7,
            exp: 2_000_000_000,
            iat: Some(1_999_000_000),
            rtf: Some("deadbeef".into()),
        };
        let encoded = payload.encode(&cipher).unwrap();
        let decoded = KcRememberPayload::decode(&cipher, &encoded).unwrap();
        assert_eq!(decoded.uid, 7);
        assert_eq!(decoded.rtf.as_deref(), Some("deadbeef"));

        // Legacy CBC vector must be rejected by decode()
        let legacy_cbc =
            "ABEiM0RVZneImaq7zN3u/zN1bGJocXZlV29rSExtYkZ5YWZraUIvbnE4NTZUTTY2ZkZXQ3kwQ1VqWkk9";
        assert!(KcRememberPayload::decode(&cipher, legacy_cbc).is_none());
    }

    #[tokio::test]
    async fn purge_in_batches_loops_until_short_batch_and_respects_cap() {
        let mut counts = std::collections::VecDeque::from([1000u64, 1000, 350]);
        let total = purge_in_batches(1000, 10, || {
            let next = counts.pop_front().unwrap_or(0);
            async move { Ok(next) }
        })
        .await
        .unwrap();
        assert_eq!(total, 2350);
        assert!(counts.is_empty());

        let mut calls = 0usize;
        let capped = purge_in_batches(1000, 3, || {
            calls += 1;
            async move { Ok(1000) }
        })
        .await
        .unwrap();
        assert_eq!(calls, 3);
        assert_eq!(capped, 3000);
    }

    #[test]
    fn kc_session_tokens_are_encrypted_with_v2_gcm_and_reject_plaintext() {
        let cipher =
            AuthTokenCipher::new("4f3c2a1b0d9e8f70615243342536271809a1b2c3d4e5f60718293a4b5c6d7e8f");
        let mut s = SessionData::default();
        s.set_kc_access_token(&cipher, Some("raw-access-jwt"));
        s.set_kc_id_token(&cipher, Some("raw-id-jwt"));

        assert!(
            s.kc_access_token
                .as_deref()
                .is_some_and(|v| v.starts_with(AuthTokenCipher::GCM_PREFIX))
        );
        assert!(
            s.kc_id_token
                .as_deref()
                .is_some_and(|v| v.starts_with(AuthTokenCipher::GCM_PREFIX))
        );
        assert_eq!(
            s.kc_access_token_plain(&cipher).as_deref(),
            Some("raw-access-jwt")
        );
        assert_eq!(s.kc_id_token_plain(&cipher).as_deref(), Some("raw-id-jwt"));

        let json = serde_json::to_string(&s).unwrap();
        assert!(!json.contains("raw-access-jwt"));
        assert!(!json.contains("raw-id-jwt"));

        // Plaintext values left over from pre-upgrade rows must be rejected on read.
        s.kc_access_token = Some("plaintext-legacy-at".into());
        s.kc_id_token = Some("plaintext-legacy-id".into());
        assert!(s.kc_access_token_plain(&cipher).is_none());
        assert!(s.kc_id_token_plain(&cipher).is_none());

        // Empty/None clears the stored field.
        s.set_kc_access_token(&cipher, Some(""));
        s.set_kc_id_token(&cipher, None);
        assert!(s.kc_access_token.is_none());
        assert!(s.kc_id_token.is_none());
    }

    #[test]
    fn merge_diff_preserves_independent_concurrent_mutations() {
        let mut base = SessionData {
            lang: Some("en".into()),
            csrf_token: Some("tok_initial".into()),
            ..Default::default()
        };
        base.rate_limits.insert("projects".into(), 100);

        // Writer A changes lang and records a newsletter cooldown.
        let mut desired_a = base.clone();
        desired_a.lang = Some("fr".into());
        desired_a.rate_limits.insert("newsletter".into(), 200);

        // Writer B concurrently sets a flash message and updates projects cooldown.
        let mut latest_b = base.clone();
        latest_b.set_flash("Saved!", "success");
        latest_b.rate_limits.insert("projects".into(), 150);

        let merged = SessionData::merge_diff(&base, &desired_a, &latest_b);
        assert_eq!(merged.lang.as_deref(), Some("fr"));
        assert_eq!(
            merged.flash.as_ref().map(|f| f.msg.as_str()),
            Some("Saved!")
        );
        assert_eq!(
            merged.flash.as_ref().map(|f| f.kind.as_str()),
            Some("success")
        );
        assert_eq!(merged.rate_limits.get("projects"), Some(&150));
        assert_eq!(merged.rate_limits.get("newsletter"), Some(&200));
    }

    #[tokio::test]
    async fn save_cas_in_memory_merges_concurrent_updates_and_respects_delete() {
        let store = SessionStore::in_memory();
        let tok = SessionStore::generate_token();
        let initial = SessionData {
            lang: Some("en".into()),
            user_id: Some(7),
            ..Default::default()
        };
        store.save(&tok, &initial, 5000).await.unwrap();

        let SessionLoadOutcome::Found(loaded_a) = store.load_with_version(&tok, 1000).await else {
            panic!("expected session A");
        };
        let SessionLoadOutcome::Found(loaded_b) = store.load_with_version(&tok, 1000).await else {
            panic!("expected session B");
        };
        assert_eq!(loaded_a.version, loaded_b.version);

        // A updates lang first (bumps version).
        let mut desired_a = loaded_a.data.clone();
        desired_a.lang = Some("fr".into());
        store
            .save_cas(&tok, &loaded_a.data, &desired_a, Some(loaded_a.version), 5000, 1000)
            .await
            .unwrap();

        // B updates flash from stale version; CAS must merge without clobbering lang="fr".
        let mut desired_b = loaded_b.data.clone();
        desired_b.set_flash("Hello", "info");
        store
            .save_cas(&tok, &loaded_b.data, &desired_b, Some(loaded_b.version), 5000, 1000)
            .await
            .unwrap();

        let SessionLoadOutcome::Found(after) = store.load_with_version(&tok, 1000).await else {
            panic!("expected merged session");
        };
        assert_eq!(after.data.lang.as_deref(), Some("fr"));
        assert_eq!(
            after.data.flash.as_ref().map(|f| f.msg.as_str()),
            Some("Hello")
        );
        assert!(after.version > loaded_a.version);

        // Delete session (concurrent logout), then try stale CAS write: must NOT resurrect it.
        store.delete(&tok).await.unwrap();
        let mut desired_c = after.data.clone();
        desired_c.lang = Some("de".into());
        store
            .save_cas(&tok, &after.data, &desired_c, Some(after.version), 5000, 1000)
            .await
            .unwrap();
        assert!(matches!(
            store.load_with_version(&tok, 1000).await,
            SessionLoadOutcome::NotFound
        ));
    }
}
