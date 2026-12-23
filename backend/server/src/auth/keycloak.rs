use std::collections::HashMap;
use std::sync::Arc;

use axum::Json;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::Row;
use tracing::warn;

use crate::auth::cipher::{constant_time_eq, random_hex};
use crate::auth::extractors::{OptionalConnectInfo, RequestMeta, ResolvedUser, SessionContext};
use crate::auth::session::{
    KcRememberPayload, REMEMBER_TTL_SECS, SessionData, build_expired_cookie,
    build_global_logout_cookie, build_http_cookie, parse_timestamp_setting, unix_now,
};
use crate::db::{AdvisoryLockGuard, Database};
use crate::policy::request_policy::safe_return_url;
use crate::state::HostState;
use crate::web::redirect_302;

const ALLOWED_KC_CALLBACK_ERRORS: &[&str] = &[
    "access_denied",
    "login_required",
    "interaction_required",
    "consent_required",
    "invalid_request",
    "invalid_scope",
    "unauthorized_client",
    "temporarily_unavailable",
    "server_error",
    "session_expired",
    "account_disabled",
    "invalid_state",
    "token_exchange_failed",
    "userinfo_failed",
];

/// Strict allowlist normalization matching `includes/func.keycloak.php::kcNormalizeCallbackError()`.
pub fn normalize_callback_error(raw: Option<&str>) -> &'static str {
    let code = raw.unwrap_or("").trim().to_ascii_lowercase();
    for &allowed in ALLOWED_KC_CALLBACK_ERRORS {
        if code == allowed {
            return allowed;
        }
    }
    "auth_failed"
}

#[derive(Debug, Clone, Deserialize)]
pub struct KcTokenResponse {
    pub access_token: Option<String>,
    pub expires_in: Option<i64>,
    pub refresh_token: Option<String>,
    pub refresh_expires_in: Option<i64>,
    pub id_token: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone)]
pub struct RefreshExchangeResult {
    pub tokens: Option<KcTokenResponse>,
    pub rejected: bool,
}

/// Exchange a Keycloak refresh token for new access/refresh tokens.
pub async fn exchange_refresh_token(
    state: &HostState,
    refresh_token: &str,
    include_scope: bool,
) -> RefreshExchangeResult {
    let mut form = vec![
        ("grant_type", "refresh_token".to_string()),
        ("client_id", state.config.keycloak.client_id.clone()),
        ("client_secret", state.config.keycloak.client_secret.clone()),
        ("refresh_token", refresh_token.to_string()),
    ];
    if include_scope && !state.config.keycloak.scopes.is_empty() {
        form.push(("scope", state.config.keycloak.scopes.clone()));
    }

    let url = state.config.keycloak.token_endpoint();
    let resp = match state.http.post(&url).form(&form).send().await {
        Ok(r) => r,
        Err(err) => {
            warn!(error = %err, "Keycloak refresh token HTTP error");
            return RefreshExchangeResult {
                tokens: None,
                rejected: false,
            };
        }
    };
    let status = resp.status().as_u16();
    if status >= 500 || status == 0 {
        return RefreshExchangeResult {
            tokens: None,
            rejected: false,
        };
    }
    let body = match resp.text().await {
        Ok(b) if !b.is_empty() => b,
        _ => {
            return RefreshExchangeResult {
                tokens: None,
                rejected: false,
            };
        }
    };
    let Ok(data) = serde_json::from_str::<KcTokenResponse>(&body) else {
        return RefreshExchangeResult {
            tokens: None,
            rejected: false,
        };
    };
    if data
        .access_token
        .as_deref()
        .is_none_or(|t| t.is_empty())
    {
        let rejected = matches!(
            data.error.as_deref(),
            Some("invalid_grant") | Some("invalid_token")
        );
        return RefreshExchangeResult {
            tokens: None,
            rejected,
        };
    }
    RefreshExchangeResult {
        tokens: Some(data),
        rejected: false,
    }
}

/// Persist tokens (access token in session, encrypted `v2:` refresh token in MySQL `{users}`).
/// Returns the encrypted refresh token stored in DB if one was written.
pub async fn save_tokens(
    state: &HostState,
    session: &mut SessionData,
    user_id: i64,
    tokens: &KcTokenResponse,
    now: i64,
) -> Option<String> {
    if let Some(ref db) = state.db {
        match db.pool().acquire().await {
            Ok(mut conn) => save_tokens_on_conn(state, session, user_id, tokens, now, db, &mut conn).await,
            Err(err) => {
                warn!(error = %err, user_id, "failed to acquire DB connection to save kc_refresh_token");
                save_tokens_on_session_only(state, session, tokens, now)
            }
        }
    } else {
        save_tokens_on_session_only(state, session, tokens, now)
    }
}

fn save_tokens_on_session_only(
    state: &HostState,
    session: &mut SessionData,
    tokens: &KcTokenResponse,
    now: i64,
) -> Option<String> {
    if let Some(ref at) = tokens.access_token
        && !at.is_empty()
    {
        session.set_kc_access_token(&state.cipher, Some(at));
        session.kc_access_token_exp = now + tokens.expires_in.unwrap_or(300);
    }
    let rt = tokens.refresh_token.as_deref().unwrap_or("");
    if rt.is_empty() {
        return None;
    }
    state.cipher.encrypt(rt).ok()
}

/// Persist tokens reusing caller's already-acquired MySQL connection so we never re-acquire
/// from the pool while holding a connection or advisory lock.
/// Also maintains the multi-device `kc_remember_epoch` (renewed only when `kc_refresh_token` or
/// `kc_remember_epoch` was NULL, so signing in on a second device keeps the first remembered).
pub async fn save_tokens_on_conn(
    state: &HostState,
    session: &mut SessionData,
    user_id: i64,
    tokens: &KcTokenResponse,
    now: i64,
    db: &Database,
    conn: &mut sqlx::MySqlConnection,
) -> Option<String> {
    if let Some(ref at) = tokens.access_token
        && !at.is_empty()
    {
        session.set_kc_access_token(&state.cipher, Some(at));
        session.kc_access_token_exp = now + tokens.expires_in.unwrap_or(300);
    }
    let rt = tokens.refresh_token.as_deref().unwrap_or("");
    if rt.is_empty() {
        return None;
    }
    let rt_exp = match tokens.refresh_expires_in {
        Some(secs) if secs > 0 => now + secs,
        _ => 0,
    };
    let encrypted = match state.cipher.encrypt(rt) {
        Ok(e) => e,
        Err(err) => {
            warn!(error = %err, "failed to encrypt Keycloak refresh token");
            return None;
        }
    };
    let new_epoch = random_hex(16);
    // Assign kc_remember_epoch before kc_refresh_token: MySQL reads kc_refresh_token's pre-UPDATE value.
    let sql = db.q(
        "UPDATE {users} \
         SET kc_remember_epoch = IF(kc_refresh_token IS NULL OR kc_remember_epoch IS NULL, ?, kc_remember_epoch), \
             kc_refresh_token = ?, kc_token_expiry = ? \
         WHERE id = ?",
    );
    if let Err(err) = sqlx::query(&sql)
        .bind(&new_epoch)
        .bind(&encrypted)
        .bind(rt_exp)
        .bind(user_id)
        .execute(conn)
        .await
    {
        warn!(error = %err, user_id, "failed to persist kc_refresh_token");
    }
    Some(encrypted)
}

/// Read the user's current `kc_remember_epoch` (empty/None when nobody is signed in).
pub async fn load_kc_remember_epoch_on_conn(
    db: &Database,
    conn: &mut sqlx::MySqlConnection,
    user_id: i64,
) -> Option<String> {
    if user_id <= 0 {
        return None;
    }
    let sql = db.q("SELECT kc_remember_epoch FROM {users} WHERE id = ? LIMIT 1");
    sqlx::query_scalar::<_, Option<String>>(&sql)
        .bind(user_id)
        .fetch_optional(conn)
        .await
        .ok()
        .flatten()
        .flatten()
        .filter(|s| !s.is_empty())
}

/// Read the user's current `kc_remember_epoch` from the pool.
pub async fn load_kc_remember_epoch(state: &HostState, user_id: i64) -> Option<String> {
    let db = state.db.as_ref()?;
    let mut conn = db.pool().acquire().await.ok()?;
    load_kc_remember_epoch_on_conn(db, &mut conn, user_id).await
}

/// Clear DB refresh token and session KC state (`AuthSessionManager::dropRefreshToken`).
pub async fn drop_refresh_token(
    state: &HostState,
    session: &mut SessionData,
    user_id: i64,
    is_https: bool,
    pending_cookies: &mut Vec<String>,
) {
    if user_id > 0
        && let Some(ref db) = state.db
    {
        match db.pool().acquire().await {
            Ok(mut conn) => {
                drop_refresh_token_on_conn(state, session, user_id, is_https, pending_cookies, db, &mut conn).await;
                return;
            }
            Err(err) => {
                warn!(error = %err, user_id, "dropRefreshToken DB acquire failed");
            }
        }
    }
    session.clear_kc();
    expire_kc_remember_cookies(state, is_https, pending_cookies);
}

/// Clear DB refresh token reusing caller's already-acquired MySQL connection.
pub async fn drop_refresh_token_on_conn(
    state: &HostState,
    session: &mut SessionData,
    user_id: i64,
    is_https: bool,
    pending_cookies: &mut Vec<String>,
    db: &Database,
    conn: &mut sqlx::MySqlConnection,
) {
    if user_id > 0 {
        let sql = db.q(
            "UPDATE {users} SET kc_refresh_token = NULL, kc_token_expiry = 0, kc_remember_epoch = NULL WHERE id = ?",
        );
        if let Err(err) = sqlx::query(&sql).bind(user_id).execute(conn).await {
            warn!(error = %err, user_id, "dropRefreshToken DB update failed");
        }
    }
    session.clear_kc();
    expire_kc_remember_cookies(state, is_https, pending_cookies);
}

fn expire_kc_remember_cookies(
    state: &HostState,
    is_https: bool,
    pending_cookies: &mut Vec<String>,
) {
    for path in state.config.remember_cookie_expire_paths() {
        pending_cookies.push(build_expired_cookie("kc_remember", &path, is_https));
    }
}

/// Issue an encrypted `v2:` `kc_remember` cookie bound to the user's shared `kc_remember_epoch`
/// fingerprint (falling back to nothing if `remember_epoch` is empty so unbound cookies are rejected).
pub fn build_kc_remember_cookie(
    state: &HostState,
    user_id: i64,
    remember_epoch: &str,
    global_logout_cookie: Option<&str>,
    is_https: bool,
    now: i64,
) -> Option<String> {
    let global_logout_at = global_logout_cookie
        .and_then(|s| s.trim().parse::<i64>().ok())
        .unwrap_or(0);
    let issued_at = now.max(global_logout_at + 1);
    let expires = issued_at + REMEMBER_TTL_SECS;

    let fp = state.cipher.remember_token_fingerprint(remember_epoch);
    let payload = KcRememberPayload {
        uid: user_id,
        exp: expires,
        iat: Some(issued_at),
        rtf: (!fp.is_empty()).then_some(fp),
    };
    let encoded = payload.encode(&state.cipher).ok()?;
    Some(build_http_cookie(
        "kc_remember",
        encoded,
        state.config.remember_cookie_path(),
        Some(REMEMBER_TTL_SECS),
        is_https,
        true,
    ))
}

/// Parameters for [`get_access_token`].
pub struct AccessTokenRequest<'a> {
    pub session: &'a mut SessionData,
    pub user_id: i64,
    pub force_refresh: bool,
    pub global_logout_cookie: Option<&'a str>,
    pub has_remember_cookie: bool,
    pub is_https: bool,
    pub pending_cookies: &'a mut Vec<String>,
    pub dirty: &'a mut bool,
    pub now: i64,
}

/// Retrieve a valid Keycloak access token for `req.user_id`, refreshing via the stored DB
/// refresh token if expired (or when `req.force_refresh` is true, e.g. on upstream 401 retry).
pub async fn get_access_token(
    state: &HostState,
    req: AccessTokenRequest<'_>,
) -> Option<String> {
    let AccessTokenRequest {
        session,
        user_id,
        force_refresh,
        global_logout_cookie,
        has_remember_cookie,
        is_https,
        pending_cookies,
        dirty,
        now,
    } = req;
    if !state.config.keycloak.is_enabled() || user_id <= 0 {
        return None;
    }
    if !force_refresh
        && let Some(at) = session.kc_access_token_plain(&state.cipher)
        && !at.is_empty()
        && session.kc_access_token_exp > now + 30
    {
        return Some(at);
    }

    let db = state.db.as_ref()?;
    let sql = db.q("SELECT kc_refresh_token, kc_token_expiry FROM {users} WHERE id = ? LIMIT 1");
    let row = sqlx::query(&sql)
        .bind(user_id)
        .fetch_optional(db.pool())
        .await
        .ok()??;
    let stored_rt: Option<String> = row.try_get(0).ok().flatten();
    let rt_exp: i64 = row.try_get::<i32, _>(1).map(i64::from).unwrap_or(0);

    let Some(stored_rt) = stored_rt.filter(|s| !s.is_empty()) else {
        session.clear_kc();
        expire_kc_remember_cookies(state, is_https, pending_cookies);
        *dirty = true;
        return None;
    };
    if rt_exp > 0 && rt_exp <= now {
        drop_refresh_token(state, session, user_id, is_https, pending_cookies).await;
        *dirty = true;
        return None;
    }
    let Some(refresh_token) = state.cipher.decrypt(&stored_rt, true) else {
        drop_refresh_token(state, session, user_id, is_https, pending_cookies).await;
        *dirty = true;
        return None;
    };

    let res = exchange_refresh_token(state, &refresh_token, true).await;
    let Some(tokens) = res.tokens else {
        if res.rejected {
            drop_refresh_token(state, session, user_id, is_https, pending_cookies).await;
            *dirty = true;
        }
        return None;
    };

    let new_stored_rt = save_tokens(state, session, user_id, &tokens, now).await;
    *dirty = true;
    if new_stored_rt.is_some()
        && has_remember_cookie
        && let Some(epoch) = load_kc_remember_epoch(state, user_id).await
        && let Some(cookie) = build_kc_remember_cookie(
            state,
            user_id,
            &epoch,
            global_logout_cookie,
            is_https,
            now,
        )
    {
        pending_cookies.push(cookie);
    }
    tokens.access_token
}

/// Validate an active Keycloak session or restore from a valid `v2:` `kc_remember` cookie.
pub async fn validate_or_restore_session(
    state: &Arc<HostState>,
    session: &mut SessionData,
    meta: &RequestMeta,
    force_logout_setting: &str,
    pending_cookies: &mut Vec<String>,
    dirty: &mut bool,
    now: i64,
) -> Option<ResolvedUser> {
    if !session.kc_logged_in {
        if let Some(rem) = meta.cookie("kc_remember") {
            return restore_kc_session(
                state,
                rem,
                RestoreKcCtx {
                    session,
                    meta,
                    force_logout_setting,
                    pending_cookies,
                    dirty,
                    now,
                },
            )
            .await;
        }
        return None;
    }

    let user_id = session.user_id.unwrap_or(0);
    if user_id <= 0 {
        session.clear_kc();
        expire_kc_remember_cookies(state, meta.is_https, pending_cookies);
        *dirty = true;
        return None;
    }

    let force_at = parse_timestamp_setting(force_logout_setting);
    if force_at > 0 && session.kc_logged_in_at <= force_at {
        session.clear_kc();
        expire_kc_remember_cookies(state, meta.is_https, pending_cookies);
        *dirty = true;
        return None;
    }
    if !session.global_logout_is_valid(meta.cookie("ac_global_logout")) {
        session.clear_kc();
        expire_kc_remember_cookies(state, meta.is_https, pending_cookies);
        *dirty = true;
        return None;
    }

    // When connected to DB, verify refresh token still exists and access token is fresh.
    if state.db.is_some() {
        let token = get_access_token(
            state,
            AccessTokenRequest {
                session,
                user_id,
                force_refresh: false,
                global_logout_cookie: meta.cookie("ac_global_logout"),
                has_remember_cookie: meta.cookie("kc_remember").is_some(),
                is_https: meta.is_https,
                pending_cookies,
                dirty,
                now,
            },
        )
        .await;
        token.as_ref()?;
    }

    Some(ResolvedUser {
        id: user_id,
        username: session.kc_username.clone().unwrap_or_default(),
        email: session.kc_email.clone().filter(|s| !s.is_empty()),
        sub: session.kc_sub.clone().filter(|s| !s.is_empty()),
    })
}

struct RestoreKcCtx<'a> {
    session: &'a mut SessionData,
    meta: &'a RequestMeta,
    force_logout_setting: &'a str,
    pending_cookies: &'a mut Vec<String>,
    dirty: &'a mut bool,
    now: i64,
}

async fn restore_kc_session(
    state: &Arc<HostState>,
    cookie_val: &str,
    ctx: RestoreKcCtx<'_>,
) -> Option<ResolvedUser> {
    let RestoreKcCtx {
        session,
        meta,
        force_logout_setting,
        pending_cookies,
        dirty,
        now,
    } = ctx;
    let Some(data) = KcRememberPayload::decode(&state.cipher, cookie_val) else {
        session.clear_kc();
        expire_kc_remember_cookies(state, meta.is_https, pending_cookies);
        *dirty = true;
        return None;
    };
    if data.uid <= 0 || data.exp < now {
        session.clear_kc();
        expire_kc_remember_cookies(state, meta.is_https, pending_cookies);
        *dirty = true;
        return None;
    }

    let token_iat = data.iat.unwrap_or(data.exp - REMEMBER_TTL_SECS);
    let global_logout_at = meta
        .cookie("ac_global_logout")
        .and_then(|s| s.trim().parse::<i64>().ok())
        .unwrap_or(0);
    if global_logout_at > 0 && token_iat <= global_logout_at {
        session.clear_kc();
        expire_kc_remember_cookies(state, meta.is_https, pending_cookies);
        *dirty = true;
        return None;
    }
    let force_at = parse_timestamp_setting(force_logout_setting);
    if force_at > 0 && token_iat <= force_at {
        session.clear_kc();
        expire_kc_remember_cookies(state, meta.is_https, pending_cookies);
        *dirty = true;
        return None;
    }
    let Some(expected_rtf) = data.rtf.as_deref().filter(|s| !s.is_empty()) else {
        session.clear_kc();
        expire_kc_remember_cookies(state, meta.is_https, pending_cookies);
        *dirty = true;
        return None;
    };

    let db = state.db.as_ref()?;
    // Serialize concurrent in-process restores per user without holding a MySQL connection
    // or advisory lock across the Keycloak token/userinfo HTTP round-trips.
    let _singleflight = state.kc_restore_locks.lock(data.uid).await;

    let read_sql = db.q(
        "SELECT kc_refresh_token, kc_token_expiry, kc_remember_epoch, kc_sub, email, username \
         FROM {users} WHERE id = ? LIMIT 1",
    );
    let row = sqlx::query(&read_sql)
        .bind(data.uid)
        .fetch_optional(db.pool())
        .await
        .ok()??;
    let stored_rt: Option<String> = row.try_get(0).ok().flatten();
    let rt_exp: i64 = row.try_get::<i32, _>(1).map(i64::from).unwrap_or(0);
    let stored_epoch: Option<String> = row.try_get(2).ok().flatten();
    let kc_sub: Option<String> = row.try_get(3).ok().flatten();
    let db_email: Option<String> = row.try_get(4).ok().flatten();
    let db_username: Option<String> = row.try_get(5).ok().flatten();

    let Some(stored_rt) = stored_rt.filter(|s| !s.is_empty()) else {
        session.clear_kc();
        expire_kc_remember_cookies(state, meta.is_https, pending_cookies);
        *dirty = true;
        return None;
    };
    let actual_rtf = stored_epoch
        .as_deref()
        .filter(|s| !s.is_empty())
        .map(|s| state.cipher.remember_token_fingerprint(s))
        .unwrap_or_default();
    if actual_rtf.is_empty() || !constant_time_eq(&actual_rtf, expected_rtf) {
        // Only clear caller's replayed cookie; NEVER drop victim's active DB refresh token (RAA-001).
        session.clear_kc();
        expire_kc_remember_cookies(state, meta.is_https, pending_cookies);
        *dirty = true;
        return None;
    }
    if rt_exp > 0 && rt_exp <= now {
        drop_refresh_token(state, session, data.uid, meta.is_https, pending_cookies).await;
        *dirty = true;
        return None;
    }
    let Some(refresh_token) = state.cipher.decrypt(&stored_rt, true) else {
        drop_refresh_token(state, session, data.uid, meta.is_https, pending_cookies).await;
        *dirty = true;
        return None;
    };

    // Perform Keycloak refresh HTTP exchange with zero DB connections held.
    let exchange = exchange_refresh_token(state, &refresh_token, false).await;
    let lock_name = format!("ac_auth_u_{}", data.uid);
    let Some(tokens) = exchange.tokens else {
        if exchange.rejected {
            // Re-check stored token under a short guarded advisory lock so we don't wipe
            // a freshly rotated token persisted concurrently by another replica.
            if let Ok(Some(mut guard)) = AdvisoryLockGuard::acquire(db.pool(), &lock_name, 5).await {
                let recheck_sql = db.q("SELECT kc_refresh_token FROM {users} WHERE id = ? LIMIT 1");
                let current_rt: Option<String> = sqlx::query_scalar::<_, Option<String>>(&recheck_sql)
                    .bind(data.uid)
                    .fetch_optional(guard.conn_mut())
                    .await
                    .ok()
                    .flatten()
                    .flatten();
                if current_rt.as_deref() == Some(stored_rt.as_str()) {
                    drop_refresh_token_on_conn(
                        state,
                        session,
                        data.uid,
                        meta.is_https,
                        pending_cookies,
                        db,
                        guard.conn_mut(),
                    )
                    .await;
                    *dirty = true;
                }
                guard.release().await;
            } else {
                session.clear_kc();
                expire_kc_remember_cookies(state, meta.is_https, pending_cookies);
                *dirty = true;
            }
        }
        return None;
    };

    // Persist rotated refresh token under a short guarded advisory lock, reusing its connection.
    let epoch_for_cookie = if let Ok(Some(mut guard)) = AdvisoryLockGuard::acquire(db.pool(), &lock_name, 5).await {
        let _ = save_tokens_on_conn(
            state,
            session,
            data.uid,
            &tokens,
            now,
            db,
            guard.conn_mut(),
        )
        .await;
        let ep = load_kc_remember_epoch_on_conn(db, guard.conn_mut(), data.uid).await;
        guard.release().await;
        ep
    } else {
        let _ = save_tokens_on_session_only(state, session, &tokens, now);
        stored_epoch.clone()
    };
    if let Some(ref ep) = epoch_for_cookie
        && let Some(cookie) = build_kc_remember_cookie(
            state,
            data.uid,
            ep,
            meta.cookie("ac_global_logout"),
            meta.is_https,
            now,
        )
    {
        pending_cookies.push(cookie);
    }

    // Perform optional Keycloak userinfo HTTP call with zero DB connections held.
    let (email, username) = if state.config.keycloak.store_user_data {
        (
            db_email.unwrap_or_default(),
            db_username.unwrap_or_default(),
        )
    } else {
        let at = tokens.access_token.as_deref().unwrap_or("");
        let info_url = state.config.keycloak.userinfo_endpoint();
        let info_res = state.http.get(&info_url).bearer_auth(at).send().await.ok()?;
        let info: Value = info_res.json().await.ok()?;
        if info.get("sub").and_then(Value::as_str).is_none_or(str::is_empty) {
            session.kc_access_token = None;
            session.kc_access_token_exp = 0;
            return None;
        }
        let em = info
            .get("email")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let un = extract_kc_username(&info, &em);
        (em, un)
    };

    // Clear pre-auth CSRF & admin flags on restore (RAA-029).
    session.csrf_token = None;
    session.clear_admin();
    session.kc_logged_in = true;
    session.kc_logged_in_at = now.max(global_logout_at + 1);
    session.user_id = Some(data.uid);
    session.kc_sub = kc_sub.clone();
    session.set_kc_id_token(&state.cipher, tokens.id_token.as_deref());
    session.kc_email = Some(email.clone());
    session.kc_username = Some(username.clone());
    *dirty = true;

    Some(ResolvedUser {
        id: data.uid,
        username,
        email: (!email.is_empty()).then_some(email),
        sub: kc_sub.filter(|s| !s.is_empty()),
    })
}

fn extract_kc_username(info: &Value, email: &str) -> String {
    for field in ["pseudo", "preferred_username", "name"] {
        if let Some(v) = info.get(field).and_then(Value::as_str)
            && !v.trim().is_empty()
        {
            return v.to_string();
        }
    }
    let fallback = if email.is_empty() { "user@x" } else { email };
    fallback.split('@').next().unwrap_or("user").to_string()
}

/// Evaluate whether a top-level document navigation should trigger a silent `prompt=none` SSO redirect.
/// Exact port of `includes/functions.php::kcSilentSsoRedirect()`.
pub fn check_silent_sso_redirect(
    state: &HostState,
    ctx: &SessionContext,
    method: &Method,
    headers: &HeaderMap,
    request_uri: &str,
) -> Option<(String, String)> {
    if !state.config.keycloak.is_enabled() {
        return None;
    }
    let ttl = state.config.keycloak.silent_sso_ttl_secs;
    if ttl == 0 || method != Method::GET {
        return None;
    }
    let dest = headers
        .get("sec-fetch-dest")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let mode = headers
        .get("sec-fetch-mode")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if dest != "document" || mode != "navigate" {
        return None;
    }
    if headers.contains_key("sec-purpose") || headers.contains_key("purpose") {
        return None;
    }
    if ctx.meta.cookie("ac_sso_checked").is_some() || !ctx.had_session_cookie {
        return None;
    }
    if ctx.admin.is_super_admin || ctx.is_logged_in() {
        return None;
    }

    let cookie = build_http_cookie(
        "ac_sso_checked",
        "1",
        "/",
        Some(ttl as i64),
        ctx.meta.is_https,
        true,
    );
    let encoded_return = content_html::raw_url_encode(request_uri);
    let location = format!(
        "{}/auth/keycloak-login?silent=1&return={encoded_return}",
        state.config.base_url
    );
    Some((location, cookie))
}

#[derive(Debug, Deserialize)]
pub struct KcLoginQuery {
    pub action: Option<String>,
    pub silent: Option<String>,
    #[serde(rename = "return")]
    pub return_url: Option<String>,
}

/// `GET /auth/keycloak-login` (exact port of `auth/keycloak-login.php`).
pub async fn handle_login(
    State(state): State<Arc<HostState>>,
    headers: HeaderMap,
    connect_info: OptionalConnectInfo,
    Query(query): Query<KcLoginQuery>,
) -> Response {
    let mut ctx = SessionContext::load(&state, &headers, connect_info, None).await;
    if !state.config.keycloak.is_enabled() {
        let mut resp = redirect_302(&format!("{}/pages/login", state.config.base_url));
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    }

    let action = query.action.as_deref().unwrap_or("login");
    let silent = query.silent.as_deref() == Some("1") && action != "register";
    let state_token = random_hex(16);
    let safe_return = safe_return_url(query.return_url.as_deref(), &state.config.base_url);

    ctx.data.kc_state = Some(state_token.clone());
    ctx.data.kc_silent = silent;
    ctx.data.kc_return_url = Some(safe_return);
    ctx.dirty = true;

    let redirect_uri = format!(
        "{}{}/auth/keycloak-callback.php",
        ctx.meta.canonical_origin, state.config.base_url
    );
    let endpoint = state.config.keycloak.auth_endpoint(action == "register");

    let mut params = vec![
        ("client_id", state.config.keycloak.client_id.as_str()),
        ("response_type", "code"),
        ("redirect_uri", redirect_uri.as_str()),
        ("scope", state.config.keycloak.scopes.as_str()),
        ("state", state_token.as_str()),
    ];
    if silent {
        params.push(("prompt", "none"));
    }

    let mut target = url::Url::parse(&endpoint).unwrap_or_else(|_| {
        url::Url::parse("https://localhost/invalid").expect("fallback url")
    });
    {
        let mut pairs = target.query_pairs_mut();
        for (k, v) in params {
            pairs.append_pair(k, v);
        }
    }

    let mut resp = redirect_302(target.as_str());
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    ctx.commit(&state, resp.headers_mut()).await;
    resp
}

#[derive(Debug, Deserialize)]
pub struct KcCallbackQuery {
    pub state: Option<String>,
    pub code: Option<String>,
    pub error: Option<String>,
}

/// `GET /auth/keycloak-callback` and `/auth/keycloak-callback.php`
/// (exact port of `auth/keycloak-callback.php`).
pub async fn handle_callback(
    State(state): State<Arc<HostState>>,
    headers: HeaderMap,
    connect_info: OptionalConnectInfo,
    Query(query): Query<KcCallbackQuery>,
) -> Response {
    let mut ctx = SessionContext::load(&state, &headers, connect_info, None).await;
    let silent = ctx.data.kc_silent;
    ctx.data.kc_silent = false;
    ctx.dirty = true;

    let fail_redirect = |ctx: &mut SessionContext, code: &str| -> String {
        if silent {
            let url = safe_return_url(ctx.data.kc_return_url.as_deref(), &state.config.base_url);
            ctx.data.kc_return_url = None;
            ctx.data.kc_state = None;
            url
        } else {
            format!(
                "{}/pages/login?kc_error={}",
                state.config.base_url,
                normalize_callback_error(Some(code))
            )
        }
    };

    if !state.config.keycloak.is_enabled() {
        let loc = if silent {
            fail_redirect(&mut ctx, "auth_failed")
        } else {
            format!("{}/pages/login", state.config.base_url)
        };
        let mut resp = redirect_302(&loc);
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    }

    // Constant-time anti-CSRF OAuth state validation
    let expected_state = ctx.data.kc_state.take();
    let state_ok = match (query.state.as_deref(), expected_state.as_deref()) {
        (Some(got), Some(exp)) if !got.is_empty() && !exp.is_empty() => constant_time_eq(exp, got),
        _ => false,
    };
    if !state_ok {
        warn!("Keycloak callback: invalid or missing OAuth state parameter");
        let loc = fail_redirect(&mut ctx, "invalid_state");
        let mut resp = redirect_302(&loc);
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    }

    if let Some(ref err) = query.error
        && !err.is_empty()
    {
        let loc = fail_redirect(&mut ctx, err);
        let mut resp = redirect_302(&loc);
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    }

    let code = query.code.as_deref().unwrap_or("");
    if code.is_empty() {
        let loc = if silent {
            fail_redirect(&mut ctx, "auth_failed")
        } else {
            format!("{}/pages/login", state.config.base_url)
        };
        let mut resp = redirect_302(&loc);
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    }

    let redirect_uri = format!(
        "{}{}/auth/keycloak-callback.php",
        ctx.meta.canonical_origin, state.config.base_url
    );

    // Exchange authorization code for tokens
    let token_res = state
        .http
        .post(state.config.keycloak.token_endpoint())
        .form(&[
            ("grant_type", "authorization_code"),
            ("code", code),
            ("redirect_uri", redirect_uri.as_str()),
            ("client_id", state.config.keycloak.client_id.as_str()),
            ("client_secret", state.config.keycloak.client_secret.as_str()),
        ])
        .send()
        .await;

    let tokens: KcTokenResponse = match token_res {
        Ok(r) => match r.json::<KcTokenResponse>().await {
            Ok(t) if t.access_token.as_deref().is_some_and(|s| !s.is_empty()) => t,
            Ok(t) => {
                warn!(err = ?t.error, "Keycloak callback: missing access token");
                let loc = fail_redirect(&mut ctx, "token_exchange_failed");
                let mut resp = redirect_302(&loc);
                ctx.commit(&state, resp.headers_mut()).await;
                return resp;
            }
            Err(e) => {
                warn!(error = %e, "Keycloak callback: invalid JSON from token endpoint");
                let loc = fail_redirect(&mut ctx, "token_exchange_failed");
                let mut resp = redirect_302(&loc);
                ctx.commit(&state, resp.headers_mut()).await;
                return resp;
            }
        },
        Err(e) => {
            warn!(error = %e, "Keycloak callback: token exchange transport error");
            let loc = fail_redirect(&mut ctx, "token_exchange_failed");
            let mut resp = redirect_302(&loc);
            ctx.commit(&state, resp.headers_mut()).await;
            return resp;
        }
    };

    // Fetch userinfo
    let access_token = tokens.access_token.as_deref().unwrap_or("");
    let user_info: Value = match state
        .http
        .get(state.config.keycloak.userinfo_endpoint())
        .bearer_auth(access_token)
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => match r.json::<Value>().await {
            Ok(v) if v.get("sub").and_then(Value::as_str).is_some_and(|s| !s.is_empty()) => v,
            _ => {
                let loc = fail_redirect(&mut ctx, "userinfo_failed");
                let mut resp = redirect_302(&loc);
                ctx.commit(&state, resp.headers_mut()).await;
                return resp;
            }
        },
        _ => {
            let loc = fail_redirect(&mut ctx, "userinfo_failed");
            let mut resp = redirect_302(&loc);
            ctx.commit(&state, resp.headers_mut()).await;
            return resp;
        }
    };

    let sub = user_info["sub"].as_str().unwrap_or("").to_string();
    let email = user_info
        .get("email")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let username = extract_kc_username(&user_info, &email);

    // Upsert local user record in MySQL
    let Some(ref db) = state.db else {
        let loc = fail_redirect(&mut ctx, "auth_failed");
        let mut resp = redirect_302(&loc);
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    };

    let upsert_res = if state.config.keycloak.store_user_data {
        let sql = db.q(
            "INSERT INTO {users} (kc_sub, email, username) VALUES (?, ?, ?) \
             ON DUPLICATE KEY UPDATE email = VALUES(email), username = VALUES(username)",
        );
        sqlx::query(&sql)
            .bind(&sub)
            .bind(&email)
            .bind(&username)
            .execute(db.pool())
            .await
    } else {
        let sql = db.q("INSERT IGNORE INTO {users} (kc_sub) VALUES (?)");
        sqlx::query(&sql).bind(&sub).execute(db.pool()).await
    };
    if let Err(err) = upsert_res {
        warn!(error = %err, "Keycloak callback: user upsert failed");
        let loc = fail_redirect(&mut ctx, "auth_failed");
        let mut resp = redirect_302(&loc);
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    }

    let local_user_id: i64 = sqlx::query_scalar::<_, i32>(
        &db.q("SELECT id FROM {users} WHERE kc_sub = ? LIMIT 1"),
    )
    .bind(&sub)
    .fetch_optional(db.pool())
    .await
    .ok()
    .flatten()
    .map(i64::from)
    .unwrap_or(0);

    if local_user_id <= 0 {
        let loc = fail_redirect(&mut ctx, "auth_failed");
        let mut resp = redirect_302(&loc);
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    }

    let return_url = safe_return_url(ctx.data.kc_return_url.as_deref(), &state.config.base_url);
    ctx.data.clear_auth();
    ctx.regenerate_id(&state).await;

    let now = unix_now();
    let _ = save_tokens(&state, &mut ctx.data, local_user_id, &tokens, now).await;
    if let Some(epoch) = load_kc_remember_epoch(&state, local_user_id).await
        && let Some(cookie) = build_kc_remember_cookie(
            &state,
            local_user_id,
            &epoch,
            ctx.meta.cookie("ac_global_logout"),
            ctx.meta.is_https,
            now,
        )
    {
        ctx.pending_cookies.push(cookie);
    }

    let global_logout_at = ctx
        .meta
        .cookie("ac_global_logout")
        .and_then(|s| s.trim().parse::<i64>().ok())
        .unwrap_or(0);
    ctx.data.kc_logged_in = true;
    ctx.data.kc_logged_in_at = now.max(global_logout_at + 1);
    ctx.data.user_id = Some(local_user_id);
    ctx.data.kc_sub = Some(sub);
    ctx.data.kc_email = Some(email);
    ctx.data.kc_username = Some(username);
    ctx.data
        .set_kc_id_token(&state.cipher, tokens.id_token.as_deref());
    ctx.dirty = true;

    let mut resp = redirect_302(&return_url);
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    ctx.commit(&state, resp.headers_mut()).await;
    resp
}

/// `POST /auth/keycloak-logout` (exact port of `auth/keycloak-logout.php`).
pub async fn handle_logout(
    State(state): State<Arc<HostState>>,
    method: Method,
    headers: HeaderMap,
    connect_info: OptionalConnectInfo,
    body: axum::body::Bytes,
) -> Response {
    let wants_json = RequestMeta::wants_json(&headers);
    if method != Method::POST {
        let mut resp = if wants_json {
            (
                StatusCode::METHOD_NOT_ALLOWED,
                Json(json!({ "ok": false, "error": "Method not allowed." })),
            )
                .into_response()
        } else {
            StatusCode::METHOD_NOT_ALLOWED.into_response()
        };
        resp.headers_mut()
            .insert(header::ALLOW, HeaderValue::from_static("POST"));
        return resp;
    }

    let mut ctx = SessionContext::load(&state, &headers, connect_info, None).await;
    if !state.config.keycloak.is_enabled() {
        return auth_fail_response(
            &state,
            ctx,
            wants_json,
            StatusCode::NOT_FOUND,
            "Keycloak authentication is not enabled.",
            "/",
        )
        .await;
    }

    let csrf = extract_csrf_from_body_or_header(&headers, &body);
    if !ctx.data.csrf_valid(csrf.as_deref()) {
        return auth_fail_response(
            &state,
            ctx,
            wants_json,
            StatusCode::FORBIDDEN,
            "Invalid form token.",
            "/",
        )
        .await;
    }

    let now = unix_now();
    let id_token = ctx.data.kc_id_token_plain(&state.cipher).unwrap_or_default();
    let mut user_id = ctx.data.user_id.unwrap_or(0);
    let mut recovered_rtf: Option<String> = None;

    if user_id <= 0
        && let Some(rem) = ctx.meta.cookie("kc_remember")
        && let Some(payload) = KcRememberPayload::decode(&state.cipher, rem)
        && payload.uid > 0
        && let Some(rtf) = payload.rtf.filter(|s| !s.is_empty())
    {
        user_id = payload.uid;
        recovered_rtf = Some(rtf);
    }

    ctx.pending_cookies
        .push(build_global_logout_cookie(now, ctx.meta.is_https));
    ctx.destroy(&state).await;
    expire_kc_remember_cookies(&state, ctx.meta.is_https, &mut ctx.pending_cookies);

    if user_id > 0
        && let Some(ref db) = state.db
    {
        let mut allow_drop = true;
        if let Some(ref expected_rtf) = recovered_rtf {
            let sql = db.q("SELECT kc_remember_epoch FROM {users} WHERE id = ? LIMIT 1");
            let stored: Option<String> = sqlx::query_scalar::<_, Option<String>>(&sql)
                .bind(user_id)
                .fetch_optional(db.pool())
                .await
                .ok()
                .flatten()
                .flatten();
            let actual_rtf = stored
                .as_deref()
                .filter(|s| !s.is_empty())
                .map(|s| state.cipher.remember_token_fingerprint(s))
                .unwrap_or_default();
            allow_drop = !actual_rtf.is_empty() && constant_time_eq(&actual_rtf, expected_rtf);
        }
        if allow_drop {
            let sql = db.q(
                "UPDATE {users} SET kc_refresh_token = NULL, kc_token_expiry = 0, kc_remember_epoch = NULL WHERE id = ?",
            );
            if let Err(err) = sqlx::query(&sql).bind(user_id).execute(db.pool()).await {
                tracing::warn!(user_id, error = %err, "clear kc remember token failed");
            }
        }
    }

    let post_logout = format!("{}{}/", ctx.meta.canonical_origin, state.config.base_url);
    let mut logout_url = url::Url::parse(&state.config.keycloak.logout_endpoint())
        .unwrap_or_else(|_| url::Url::parse("https://localhost/logout").expect("fallback url"));
    {
        let mut pairs = logout_url.query_pairs_mut();
        pairs.append_pair("post_logout_redirect_uri", &post_logout);
        pairs.append_pair("client_id", &state.config.keycloak.client_id);
        if !id_token.is_empty() {
            pairs.append_pair("id_token_hint", &id_token);
        }
    }
    let logout_str = logout_url.to_string();

    let mut resp = if wants_json {
        (
            StatusCode::OK,
            Json(json!({ "ok": true, "redirectUrl": logout_str })),
        )
            .into_response()
    } else {
        redirect_302(&logout_str)
    };
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    resp.headers_mut().insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    ctx.commit(&state, resp.headers_mut()).await;
    resp
}

pub(crate) fn extract_csrf_from_body_or_header(headers: &HeaderMap, body: &[u8]) -> Option<String> {
    if let Some(h) = headers
        .get("x-csrf-token")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return Some(h.to_string());
    }
    let ct = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    if ct.contains("json")
        && let Ok(val) = serde_json::from_slice::<Value>(body)
        && let Some(s) = val.get("csrf_token").and_then(Value::as_str)
    {
        return Some(s.to_string());
    }
    if ct.contains("application/x-www-form-urlencoded")
        && let Ok(form) = serde_urlencoded::from_bytes::<HashMap<String, String>>(body)
        && let Some(s) = form.get("csrf_token")
    {
        return Some(s.clone());
    }
    None
}

async fn auth_fail_response(
    state: &HostState,
    mut ctx: SessionContext,
    wants_json: bool,
    status: StatusCode,
    msg: &str,
    redirect_path: &str,
) -> Response {
    if wants_json {
        let mut resp = (status, Json(json!({ "ok": false, "error": msg }))).into_response();
        resp.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("private, no-store"),
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    ctx.data.set_flash(msg, "danger");
    ctx.dirty = true;
    let mut resp = redirect_302(&format!("{}{redirect_path}", state.config.base_url));
    ctx.commit(state, resp.headers_mut()).await;
    resp
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_callback_error_strict_allowlist() {
        assert_eq!(normalize_callback_error(Some("access_denied")), "access_denied");
        assert_eq!(normalize_callback_error(Some("  LOGIN_REQUIRED  ")), "login_required");
        assert_eq!(normalize_callback_error(Some("invalid_state")), "invalid_state");
        assert_eq!(
            normalize_callback_error(Some("<script>alert(1)</script>")),
            "auth_failed"
        );
        assert_eq!(normalize_callback_error(None), "auth_failed");
    }

    #[test]
    fn kc_remember_cookie_binds_to_shared_epoch() {
        let cfg = crate::config::AppConfig::from_map(&std::collections::HashMap::from([(
            "ENCRYPTION_KEY".into(),
            "4f3c2a1b0d9e8f70615243342536271809a1b2c3d4e5f60718293a4b5c6d7e8f".into(),
        )]))
        .expect("valid test config");
        let state = HostState::for_tests(
            cfg,
            crate::db::settings::SettingsCache::from_in_memory(std::collections::HashMap::new()),
            crate::search::SearchRuntime::warming_for_tests(None),
        );
        let extract_val = |cookie_hdr: String| -> String {
            cookie::Cookie::parse_encoded(cookie_hdr)
                .expect("valid Set-Cookie header")
                .value()
                .to_string()
        };
        let c1 = build_kc_remember_cookie(&state, 42, "epoch_a", None, true, 1_700_000_000)
            .expect("cookie 1");
        let c2 = build_kc_remember_cookie(&state, 42, "epoch_a", None, true, 1_700_000_100)
            .expect("cookie 2");
        let c3 = build_kc_remember_cookie(&state, 42, "epoch_b", None, true, 1_700_000_200)
            .expect("cookie 3");

        let p1 = KcRememberPayload::decode(&state.cipher, &extract_val(c1)).expect("decode 1");
        let p2 = KcRememberPayload::decode(&state.cipher, &extract_val(c2)).expect("decode 2");
        let p3 = KcRememberPayload::decode(&state.cipher, &extract_val(c3)).expect("decode 3");

        assert_eq!(p1.rtf, p2.rtf, "same epoch keeps first device cookie valid");
        assert_ne!(p1.rtf, p3.rtf, "rotated epoch after logout invalidates prior cookie");
    }
}
