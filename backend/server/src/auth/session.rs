use std::collections::HashMap;
use std::sync::Arc;

use anyhow::{Context, Result};
use chrono::{DateTime, NaiveDateTime, TimeZone, Utc};
use cookie::{Cookie, SameSite};
use http::HeaderMap;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use tokio::sync::RwLock;
use tracing::warn;

use crate::auth::cipher::{AuthTokenCipher, constant_time_eq, random_hex, sha256_hex};
use crate::config::AppConfig;
use crate::db::Database;

pub const REMEMBER_TTL_SECS: i64 = 15 * 86_400;
pub const SESSION_CLEANUP_BATCH_SIZE: u64 = 1000;
pub const SESSION_CLEANUP_MAX_BATCHES: usize = 100;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FlashMessage {
    pub msg: String,
    #[serde(rename = "type")]
    pub kind: String,
}

/// Complete per-session payload stored as JSON in `{prefix}sessions.data`.
/// Mirrors every key used by PHP `$_SESSION` across `includes/auth-session.php`,
/// `includes/functions.php`, and `auth/*.php`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SessionData {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub csrf_token: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lang: Option<String>,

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

#[derive(Debug, Clone)]
pub struct StoredSession {
    data: SessionData,
    expires_at: i64,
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

    pub async fn load(&self, raw_token: &str, now: i64) -> Option<SessionData> {
        if raw_token.len() < 16 || raw_token.len() > 128 {
            return None;
        }
        let key = Self::session_key(raw_token);
        match self {
            Self::MySql(db) => {
                let sql = db.q(
                    "SELECT data FROM {sessions} WHERE id = ? AND expires_at > ? LIMIT 1",
                );
                let row = match sqlx::query(&sql)
                    .bind(&key)
                    .bind(now.max(0) as u64)
                    .fetch_optional(db.pool())
                    .await
                {
                    Ok(Some(row)) => row,
                    Ok(None) => return None,
                    Err(err) => {
                        warn!(error = %err, "failed to load session row from MySQL");
                        return None;
                    }
                };
                let json: String = match row.try_get(0) {
                    Ok(val) => val,
                    Err(err) => {
                        warn!(error = %err, "failed to decode session data column from MySQL");
                        return None;
                    }
                };
                match serde_json::from_str(&json) {
                    Ok(data) => Some(data),
                    Err(err) => {
                        warn!(error = %err, "failed to deserialize session JSON payload");
                        None
                    }
                }
            }
            Self::Memory(map) => {
                let guard = map.read().await;
                let entry = guard.get(&key)?;
                if entry.expires_at > now {
                    Some(entry.data.clone())
                } else {
                    None
                }
            }
        }
    }

    pub async fn save(&self, raw_token: &str, data: &SessionData, expires_at: i64) -> Result<()> {
        let key = Self::session_key(raw_token);
        let json = serde_json::to_string(data).context("serialize session data")?;
        match self {
            Self::MySql(db) => {
                let sql = db.q(
                    "INSERT INTO {sessions} (id, user_id, data, expires_at) VALUES (?, ?, ?, ?) \
                     ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), data = VALUES(data), expires_at = VALUES(expires_at)",
                );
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
                guard.insert(
                    key,
                    StoredSession {
                        data: data.clone(),
                        expires_at,
                    },
                );
                Ok(())
            }
        }
    }

    pub async fn delete(&self, raw_token: &str) -> Result<()> {
        let key = Self::session_key(raw_token);
        match self {
            Self::MySql(db) => {
                let sql = db.q("DELETE FROM {sessions} WHERE id = ?");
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
                let sql = db.q("DELETE FROM {sessions} WHERE expires_at <= ? LIMIT 1000");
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
}
