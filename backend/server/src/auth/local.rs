use std::collections::HashMap;
use std::sync::{Arc, OnceLock};

use axum::Json;
use axum::extract::State;
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use regex::Regex;
use serde_json::{Value, json};
use sqlx::Row;
use tracing::warn;

use crate::auth::cipher::{random_hex, sha256_hex};
use crate::auth::extractors::{OptionalConnectInfo, RequestMeta, ResolvedUser, SessionContext};
use crate::auth::session::{
    SessionData, build_expired_cookie, build_global_logout_cookie, build_http_cookie,
    parse_timestamp_setting, unix_now,
};
use crate::db::{AdvisoryLockGuard, Database};
use crate::policy::maintenance;
use crate::policy::request_policy::safe_return_url;
use crate::state::HostState;
use crate::web::redirect_302;

const FAIL_WINDOW_SECS: i64 = 300;
const SESSION_LOGIN_MAX: usize = 10;
const IP_LOGIN_MAX: u32 = 60;
const ID_LOGIN_MAX: u32 = 20;
const SESSION_REG_MAX: usize = 5;
const IP_REG_MAX: u32 = 10;

/// Validate an active local session or restore via SHA-256-hashed `local_remember` cookie.
/// Exact port of `AuthSessionManager::isLocalLoggedIn()` + `restoreLocalSession()`.
pub async fn validate_or_restore_session(
    state: &Arc<HostState>,
    session: &mut SessionData,
    meta: &RequestMeta,
    force_logout_setting: &str,
    pending_cookies: &mut Vec<String>,
    dirty: &mut bool,
    now: i64,
) -> Option<ResolvedUser> {
    if !session.local_logged_in {
        if let Some(raw_token) = meta.cookie("local_remember") {
            return restore_local_session(
                state,
                raw_token,
                RestoreLocalCtx {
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
        session.clear_local();
        expire_local_remember_cookies(state, meta.is_https, pending_cookies);
        *dirty = true;
        return None;
    }

    let force_at = parse_timestamp_setting(force_logout_setting);
    if force_at > 0 && session.local_logged_in_at <= force_at {
        session.clear_local();
        expire_local_remember_cookies(state, meta.is_https, pending_cookies);
        *dirty = true;
        return None;
    }

    if !session.global_logout_is_valid(meta.cookie("ac_global_logout")) {
        session.clear_local();
        expire_local_remember_cookies(state, meta.is_https, pending_cookies);
        *dirty = true;
        return None;
    }

    if let Some(ref db) = state.db {
        let sql = db.q("SELECT 1 FROM {users} WHERE id = ? LIMIT 1");
        let exists = sqlx::query(&sql)
            .bind(user_id)
            .fetch_optional(db.pool())
            .await
            .ok()
            .flatten()
            .is_some();
        if !exists {
            session.clear_local();
            expire_local_remember_cookies(state, meta.is_https, pending_cookies);
            *dirty = true;
            return None;
        }
    }

    Some(ResolvedUser {
        id: user_id,
        username: session.local_username.clone().unwrap_or_default(),
        email: session.local_email.clone().filter(|s| !s.is_empty()),
        sub: None,
    })
}

struct RestoreLocalCtx<'a> {
    session: &'a mut SessionData,
    meta: &'a RequestMeta,
    force_logout_setting: &'a str,
    pending_cookies: &'a mut Vec<String>,
    dirty: &'a mut bool,
    now: i64,
}

async fn restore_local_session(
    state: &Arc<HostState>,
    raw_token: &str,
    ctx: RestoreLocalCtx<'_>,
) -> Option<ResolvedUser> {
    let RestoreLocalCtx {
        session,
        meta,
        force_logout_setting,
        pending_cookies,
        dirty,
        now,
    } = ctx;
    if raw_token.len() != 64 || !raw_token.bytes().all(|b| b.is_ascii_hexdigit()) {
        expire_local_remember_cookies(state, meta.is_https, pending_cookies);
        return None;
    }
    let db = state.db.as_ref()?;
    let tok_hash = sha256_hex(raw_token);
    let sql = db.q(
        "SELECT id, email, username, local_remember_expiry \
         FROM {users} WHERE local_remember_token = ? AND local_remember_expiry > ? LIMIT 1",
    );
    let initial_row = match sqlx::query(&sql)
        .bind(&tok_hash)
        .bind(now)
        .fetch_optional(db.pool())
        .await
    {
        Ok(Some(r)) => r,
        Ok(None) => {
            expire_local_remember_cookies(state, meta.is_https, pending_cookies);
            return None;
        }
        Err(_) => return None,
    };
    let user_id: i64 = initial_row.try_get::<i32, _>(0).map(i64::from).unwrap_or(0);
    if user_id <= 0 {
        expire_local_remember_cookies(state, meta.is_https, pending_cookies);
        return None;
    }

    // Acquire per-user MySQL advisory lock matching `includes/auth-session.php:831` so parallel
    // requests carrying the same `local_remember` cookie do not race on token rotation.
    // `AdvisoryLockGuard` detaches & closes the connection if this future is cancelled.
    let lock_name = format!("ac_auth_u_{user_id}");
    let mut lock_guard = match AdvisoryLockGuard::acquire(db.pool(), &lock_name, 5).await {
        Ok(Some(g)) => g,
        _ => return None,
    };

    let result = async {
        // Re-verify the remember token row under the advisory lock before rotating.
        let recheck_sql = db.q(
            "SELECT id, email, username, local_remember_expiry \
             FROM {users} WHERE id = ? AND local_remember_token = ? AND local_remember_expiry > ? LIMIT 1",
        );
        let row = match sqlx::query(&recheck_sql)
            .bind(user_id)
            .bind(&tok_hash)
            .bind(now)
            .fetch_optional(lock_guard.conn_mut())
            .await
        {
            Ok(Some(r)) => r,
            Ok(None) => {
                expire_local_remember_cookies(state, meta.is_https, pending_cookies);
                return None;
            }
            Err(_) => return None,
        };
        let email: String = row.try_get::<Option<String>, _>(1).ok().flatten().unwrap_or_default();
        let username: String = row.try_get::<Option<String>, _>(2).ok().flatten().unwrap_or_default();
        let expiry: i64 = row.try_get::<Option<i32>, _>(3).ok().flatten().map(i64::from).unwrap_or(0);

        let lifetime_secs = (state.config.session_lifetime_days as i64) * 86_400;
        let token_iat = expiry - lifetime_secs;
        let logout_at = meta
            .cookie("ac_global_logout")
            .and_then(|s| s.trim().parse::<i64>().ok())
            .unwrap_or(0);
        let force_at = parse_timestamp_setting(force_logout_setting);
        if (logout_at > 0 && token_iat <= logout_at) || (force_at > 0 && token_iat <= force_at) {
            session.clear_local();
            expire_local_remember_cookies(state, meta.is_https, pending_cookies);
            *dirty = true;
            return None;
        }

        // Rotate remember token on restore and persist only SHA-256 hash in DB.
        let new_token = random_hex(32);
        let new_expiry = now.max(logout_at + 1) + lifetime_secs;
        let upd_sql = db.q("UPDATE {users} SET local_remember_token = ?, local_remember_expiry = ? WHERE id = ?");
        if sqlx::query(&upd_sql)
            .bind(sha256_hex(&new_token))
            .bind(new_expiry)
            .bind(user_id)
            .execute(lock_guard.conn_mut())
            .await
            .is_ok()
        {
            pending_cookies.push(build_http_cookie(
                "local_remember",
                new_token,
                state.config.remember_cookie_path(),
                Some(lifetime_secs),
                meta.is_https,
                true,
            ));
        }

        session.csrf_token = None;
        session.clear_admin();
        session.local_logged_in = true;
        session.local_logged_in_at = now.max(logout_at + 1);
        session.user_id = Some(user_id);
        session.local_email = Some(email.clone());
        session.local_username = Some(username.clone());
        *dirty = true;

        Some(ResolvedUser {
            id: user_id,
            username,
            email: (!email.is_empty()).then_some(email),
            sub: None,
        })
    }
    .await;

    lock_guard.release().await;

    result
}

fn expire_local_remember_cookies(
    state: &HostState,
    is_https: bool,
    pending_cookies: &mut Vec<String>,
) {
    for path in state.config.remember_cookie_expire_paths() {
        pending_cookies.push(build_expired_cookie("local_remember", &path, is_https));
    }
}

/// Derive CHAR(64) SHA-256 throttle bucket key scoped to `(ip_hash, normalized_identifier)`.
pub fn identifier_throttle_key(ip_hash: &str, identifier: &str) -> String {
    let norm = identifier.trim().to_ascii_lowercase();
    if ip_hash.is_empty() || norm.is_empty() {
        return String::new();
    }
    sha256_hex(&format!("id:{ip_hash}:{norm}"))
}

async fn ip_throttle_check(
    db: Option<&Database>,
    ip_hash: &str,
    now: i64,
    window: i64,
    max: u32,
) -> i64 {
    let Some(db) = db else {
        return 0;
    };
    if ip_hash.is_empty() {
        return 0;
    }
    let sql = db.q("SELECT attempts, window_start FROM {login_rate_limit} WHERE ip_hash = ? LIMIT 1");
    let Ok(Some(row)) = sqlx::query(&sql)
        .bind(ip_hash)
        .fetch_optional(db.pool())
        .await
    else {
        return 0;
    };
    let attempts: u32 = row.try_get::<u32, _>(0).unwrap_or(0);
    let window_start: i64 = row.try_get::<u32, _>(1).map(i64::from).unwrap_or(0);
    if now - window_start >= window {
        return 0;
    }
    if attempts >= max {
        return (window - (now - window_start)).max(1);
    }
    0
}

async fn ip_throttle_record(db: Option<&Database>, ip_hash: &str, now: i64, window: i64) {
    let Some(db) = db else {
        return;
    };
    if ip_hash.is_empty() {
        return;
    }
    let cutoff = (now - window).max(0) as u32;
    let now_u32 = now.max(0) as u32;
    let sql = db.q(
        "INSERT INTO {login_rate_limit} (ip_hash, attempts, window_start) VALUES (?, 1, ?) \
         ON DUPLICATE KEY UPDATE \
           attempts     = IF(window_start <= ?, 1, attempts + 1), \
           window_start = IF(window_start <= ?, ?, window_start)",
    );
    if let Err(err) = sqlx::query(&sql)
        .bind(ip_hash)
        .bind(now_u32)
        .bind(cutoff)
        .bind(cutoff)
        .bind(now_u32)
        .execute(db.pool())
        .await
    {
        tracing::warn!(error = %err, "record local login attempt failed");
    }
}

/// Hash a password with bcrypt on Tokio's blocking thread pool so async workers are never stalled.
pub async fn hash_password_blocking(password: String) -> anyhow::Result<String> {
    tokio::task::spawn_blocking(move || bcrypt::hash(password, bcrypt::DEFAULT_COST))
        .await
        .map_err(|err| anyhow::anyhow!("bcrypt task join failed: {err}"))?
        .map_err(|err| anyhow::anyhow!("bcrypt hash failed: {err}"))
}

/// Parse JSON or form-urlencoded payload into a string map.
fn parse_input_map(headers: &HeaderMap, body: &[u8]) -> HashMap<String, String> {
    let ct = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    if ct.contains("json")
        && let Ok(Value::Object(obj)) = serde_json::from_slice::<Value>(body)
    {
        return obj
            .into_iter()
            .filter_map(|(k, v)| match v {
                Value::String(s) => Some((k, s)),
                Value::Bool(b) => Some((k, if b { "1".into() } else { String::new() })),
                Value::Number(n) => Some((k, n.to_string())),
                _ => None,
            })
            .collect();
    }
    serde_urlencoded::from_bytes::<HashMap<String, String>>(body).unwrap_or_default()
}

/// `POST /auth/local-login` (exact port of `auth/local-login.php`).
pub async fn handle_login(
    State(state): State<Arc<HostState>>,
    method: Method,
    headers: HeaderMap,
    connect_info: OptionalConnectInfo,
    body: axum::body::Bytes,
) -> Response {
    let wants_json = RequestMeta::wants_json(&headers);
    if method != Method::POST {
        if wants_json {
            let mut resp = (
                StatusCode::METHOD_NOT_ALLOWED,
                Json(json!({ "ok": false, "error": "Method not allowed." })),
            )
                .into_response();
            resp.headers_mut()
                .insert(header::ALLOW, HeaderValue::from_static("POST"));
            return resp;
        }
        return redirect_302(&format!("{}/pages/login", state.config.base_url));
    }

    let mut ctx = SessionContext::load(&state, &headers, connect_info, None).await;
    let input = parse_input_map(&headers, &body);
    let csrf = input
        .get("csrf_token")
        .cloned()
        .or_else(|| {
            headers
                .get("x-csrf-token")
                .and_then(|v| v.to_str().ok())
                .map(str::to_string)
        });
    if !ctx.data.csrf_valid(csrf.as_deref()) {
        return local_fail(
            &state,
            ctx,
            wants_json,
            StatusCode::FORBIDDEN,
            "Invalid form token.",
            "/pages/login",
            None,
        )
        .await;
    }

    let now = unix_now();
    ctx.data
        .login_fails
        .retain(|&ts| (now - ts) < FAIL_WINDOW_SECS);
    if ctx.data.login_fails.len() >= SESSION_LOGIN_MAX {
        let retry = (FAIL_WINDOW_SECS - (now - ctx.data.login_fails[0])).max(1);
        return local_fail(
            &state,
            ctx,
            wants_json,
            StatusCode::TOO_MANY_REQUESTS,
            "Too many login attempts. Please try again shortly.",
            "/pages/login",
            Some(retry),
        )
        .await;
    }

    let identifier = input
        .get("identifier")
        .map(|s| s.trim().to_string())
        .unwrap_or_default();
    let password = input.get("password").cloned().unwrap_or_default();
    let remember = input
        .get("remember_me")
        .is_some_and(|v| !v.is_empty() && v != "0" && !v.eq_ignore_ascii_case("false"));

    if identifier.is_empty() || password.is_empty() {
        return local_fail(
            &state,
            ctx,
            wants_json,
            StatusCode::UNPROCESSABLE_ENTITY,
            "Please fill in all fields.",
            "/pages/login",
            None,
        )
        .await;
    }

    let id_key = identifier_throttle_key(&ctx.meta.client_ip_hash, &identifier);
    let retry_after = ip_throttle_check(
        state.db.as_ref(),
        &ctx.meta.client_ip_hash,
        now,
        FAIL_WINDOW_SECS,
        IP_LOGIN_MAX,
    )
    .await
    .max(
        ip_throttle_check(
            state.db.as_ref(),
            &id_key,
            now,
            FAIL_WINDOW_SECS,
            ID_LOGIN_MAX,
        )
        .await,
    );
    if retry_after > 0 {
        return local_fail(
            &state,
            ctx,
            wants_json,
            StatusCode::TOO_MANY_REQUESTS,
            "Too many login attempts. Please try again shortly.",
            "/pages/login",
            Some(retry_after),
        )
        .await;
    }

    if identifier.len() > 254 || password.len() > 256 {
        ctx.data.login_fails.push(now);
        ctx.dirty = true;
        ip_throttle_record(state.db.as_ref(), &ctx.meta.client_ip_hash, now, FAIL_WINDOW_SECS).await;
        ip_throttle_record(state.db.as_ref(), &id_key, now, FAIL_WINDOW_SECS).await;
        return local_fail(
            &state,
            ctx,
            wants_json,
            StatusCode::UNAUTHORIZED,
            "Incorrect credentials.",
            "/pages/login",
            None,
        )
        .await;
    }

    let Some(ref db) = state.db else {
        return local_fail(
            &state,
            ctx,
            wants_json,
            StatusCode::SERVICE_UNAVAILABLE,
            "Service temporarily unavailable.",
            "/pages/login",
            None,
        )
        .await;
    };

    // 1. Break-glass Super Admin account (`admin_username` + `is_admin = 1` + `admin_password_hash`)
    let admin_sql = db.q(
        "SELECT id, admin_password_hash FROM {users} \
         WHERE admin_username = ? AND is_admin = 1 AND admin_password_hash IS NOT NULL LIMIT 1",
    );
    if let Ok(Some(row)) = sqlx::query(&admin_sql)
        .bind(&identifier)
        .fetch_optional(db.pool())
        .await
    {
        let admin_id: i64 = row.try_get::<i32, _>(0).map(i64::from).unwrap_or(0);
        let admin_hash: String = row.try_get(1).unwrap_or_default();
        if verify_bcrypt(&password, &admin_hash).await {
            let return_url =
                safe_return_url(ctx.data.kc_return_url.as_deref(), &state.config.base_url);
            let global_logout_at = ctx
                .meta
                .cookie("ac_global_logout")
                .and_then(|s| s.trim().parse::<i64>().ok())
                .unwrap_or(0);
            ctx.data.clear_auth();
            ctx.data.login_fails.clear();
            ctx.regenerate_id(&state).await;

            let login_ts = now.max(global_logout_at + 1);
            ctx.data.local_logged_in = true;
            ctx.data.local_logged_in_at = login_ts;
            ctx.data.user_id = Some(admin_id);
            ctx.data.local_username = Some(identifier.clone());
            ctx.data.admin_logged_in = true;
            ctx.data.admin_logged_in_at = login_ts;
            ctx.data.admin_username = Some(identifier.clone());
            ctx.data.admin_pw_fp = Some(sha256_hex(&admin_hash)[..16].to_string());
            ctx.dirty = true;

            return local_success(
                &state,
                ctx,
                LocalSuccessParams {
                    wants_json,
                    user_id: admin_id,
                    username: &identifier,
                    email: None,
                    return_url: &return_url,
                    is_admin: true,
                },
            )
            .await;
        }
    }

    // In Keycloak mode, ONLY break-glass super-admin accounts may sign in here.
    if state.config.keycloak.is_enabled() {
        ctx.data.login_fails.push(now);
        ctx.dirty = true;
        ip_throttle_record(Some(db), &ctx.meta.client_ip_hash, now, FAIL_WINDOW_SECS).await;
        ip_throttle_record(Some(db), &id_key, now, FAIL_WINDOW_SECS).await;
        return local_fail(
            &state,
            ctx,
            wants_json,
            StatusCode::UNAUTHORIZED,
            "Incorrect credentials.",
            "/pages/login",
            None,
        )
        .await;
    }

    // 2. Regular local account (email or username + local_password_hash)
    let user_sql = db.q(
        "SELECT id, email, username, local_password_hash FROM {users} \
         WHERE (email = ? OR username = ?) AND local_password_hash IS NOT NULL LIMIT 1",
    );
    let user_row = sqlx::query(&user_sql)
        .bind(&identifier)
        .bind(&identifier)
        .fetch_optional(db.pool())
        .await
        .ok()
        .flatten();

    let Some(row) = user_row else {
        ctx.data.login_fails.push(now);
        ctx.dirty = true;
        ip_throttle_record(Some(db), &ctx.meta.client_ip_hash, now, FAIL_WINDOW_SECS).await;
        ip_throttle_record(Some(db), &id_key, now, FAIL_WINDOW_SECS).await;
        return local_fail(
            &state,
            ctx,
            wants_json,
            StatusCode::UNAUTHORIZED,
            "Incorrect credentials.",
            "/pages/login",
            None,
        )
        .await;
    };

    let user_id: i64 = row.try_get::<i32, _>(0).map(i64::from).unwrap_or(0);
    let email: String = row.try_get::<Option<String>, _>(1).ok().flatten().unwrap_or_default();
    let username: String = row.try_get::<Option<String>, _>(2).ok().flatten().unwrap_or_default();
    let pw_hash: String = row.try_get(3).unwrap_or_default();

    if !verify_bcrypt(&password, &pw_hash).await {
        ctx.data.login_fails.push(now);
        ctx.dirty = true;
        ip_throttle_record(Some(db), &ctx.meta.client_ip_hash, now, FAIL_WINDOW_SECS).await;
        ip_throttle_record(Some(db), &id_key, now, FAIL_WINDOW_SECS).await;
        return local_fail(
            &state,
            ctx,
            wants_json,
            StatusCode::UNAUTHORIZED,
            "Incorrect credentials.",
            "/pages/login",
            None,
        )
        .await;
    }

    let return_url = safe_return_url(ctx.data.kc_return_url.as_deref(), &state.config.base_url);
    let global_logout_at = ctx
        .meta
        .cookie("ac_global_logout")
        .and_then(|s| s.trim().parse::<i64>().ok())
        .unwrap_or(0);
    ctx.data.clear_auth();
    ctx.data.login_fails.clear();
    ctx.regenerate_id(&state).await;

    ctx.data.local_logged_in = true;
    ctx.data.local_logged_in_at = now.max(global_logout_at + 1);
    ctx.data.user_id = Some(user_id);
    ctx.data.local_username = Some(username.clone());
    ctx.data.local_email = Some(email.clone());
    ctx.dirty = true;

    if remember {
        let token = random_hex(32);
        let lifetime_secs = (state.config.session_lifetime_days as i64) * 86_400;
        let expiry = now.max(global_logout_at + 1) + lifetime_secs;
        let upd = db.q(
            "UPDATE {users} SET local_remember_token = ?, local_remember_expiry = ? WHERE id = ?",
        );
        if sqlx::query(&upd)
            .bind(sha256_hex(&token))
            .bind(expiry)
            .bind(user_id)
            .execute(db.pool())
            .await
            .is_ok()
        {
            ctx.pending_cookies.push(build_http_cookie(
                "local_remember",
                token,
                state.config.remember_cookie_path(),
                Some(lifetime_secs),
                ctx.meta.is_https,
                true,
            ));
        }
    }

    let real_group = crate::auth::rbac::load_real_user_group(db, user_id).await;
    let is_admin = real_group.is_some_and(|g| g.can_access_admin);

    local_success(
        &state,
        ctx,
        LocalSuccessParams {
            wants_json,
            user_id,
            username: &username,
            email: (!email.is_empty()).then_some(email.as_str()),
            return_url: &return_url,
            is_admin,
        },
    )
    .await
}

/// `POST /auth/local-register` (exact port of `auth/local-register.php`).
pub async fn handle_register(
    State(state): State<Arc<HostState>>,
    method: Method,
    headers: HeaderMap,
    connect_info: OptionalConnectInfo,
    body: axum::body::Bytes,
) -> Response {
    let wants_json = RequestMeta::wants_json(&headers);
    if method != Method::POST {
        if wants_json {
            let mut resp = (
                StatusCode::METHOD_NOT_ALLOWED,
                Json(json!({ "ok": false, "error": "Method not allowed." })),
            )
                .into_response();
            resp.headers_mut()
                .insert(header::ALLOW, HeaderValue::from_static("POST"));
            return resp;
        }
        return redirect_302(&format!("{}/pages/register", state.config.base_url));
    }

    let mut ctx = SessionContext::load(&state, &headers, connect_info, None).await;
    if state.config.keycloak.is_enabled() {
        return local_fail(
            &state,
            ctx,
            wants_json,
            StatusCode::FORBIDDEN,
            "Registration is disabled when Keycloak authentication is enabled.",
            "/pages/register",
            None,
        )
        .await;
    }
    if !state.config.local_allow_register {
        return local_fail(
            &state,
            ctx,
            wants_json,
            StatusCode::FORBIDDEN,
            "Registration is currently disabled.",
            "/pages/register",
            None,
        )
        .await;
    }

    let settings = state.settings.all().await;
    if maintenance::is_maintenance_enabled(&settings)
        && !ctx.admin.can_view_admin_panel_effective()
    {
        return local_fail(
            &state,
            ctx,
            wants_json,
            StatusCode::SERVICE_UNAVAILABLE,
            "Site is currently under maintenance.",
            "/pages/maintenance",
            Some(3600),
        )
        .await;
    }

    let input = parse_input_map(&headers, &body);
    let csrf = input
        .get("csrf_token")
        .cloned()
        .or_else(|| {
            headers
                .get("x-csrf-token")
                .and_then(|v| v.to_str().ok())
                .map(str::to_string)
        });
    if !ctx.data.csrf_valid(csrf.as_deref()) {
        return local_fail(
            &state,
            ctx,
            wants_json,
            StatusCode::FORBIDDEN,
            "Invalid form token.",
            "/pages/register",
            None,
        )
        .await;
    }

    let now = unix_now();
    let reg_ip_key = if ctx.meta.client_ip_hash.is_empty() {
        String::new()
    } else {
        sha256_hex(&format!("register:{}", ctx.meta.client_ip_hash))
    };
    ctx.data
        .reg_attempts
        .retain(|&ts| (now - ts) < FAIL_WINDOW_SECS);
    if ctx.data.reg_attempts.len() >= SESSION_REG_MAX {
        let retry = (FAIL_WINDOW_SECS - (now - ctx.data.reg_attempts[0])).max(1);
        return local_fail(
            &state,
            ctx,
            wants_json,
            StatusCode::TOO_MANY_REQUESTS,
            "Too many registration attempts. Please try again shortly.",
            "/pages/register",
            Some(retry),
        )
        .await;
    }
    let ip_retry = ip_throttle_check(
        state.db.as_ref(),
        &reg_ip_key,
        now,
        FAIL_WINDOW_SECS,
        IP_REG_MAX,
    )
    .await;
    if ip_retry > 0 {
        return local_fail(
            &state,
            ctx,
            wants_json,
            StatusCode::TOO_MANY_REQUESTS,
            "Too many registration attempts. Please try again shortly.",
            "/pages/register",
            Some(ip_retry),
        )
        .await;
    }
    ctx.data.reg_attempts.push(now);
    ctx.dirty = true;
    ip_throttle_record(state.db.as_ref(), &reg_ip_key, now, FAIL_WINDOW_SECS).await;

    let username = input
        .get("username")
        .map(|s| s.trim().to_string())
        .unwrap_or_default();
    let email = input
        .get("email")
        .map(|s| s.trim().to_string())
        .unwrap_or_default();
    let password = input.get("password").cloned().unwrap_or_default();
    let confirm = input.get("password_confirm").cloned().unwrap_or_default();

    let errors = validate_registration(&username, &email, &password, &confirm);
    if !errors.is_empty() {
        if wants_json {
            let mut resp = (
                StatusCode::UNPROCESSABLE_ENTITY,
                Json(json!({ "ok": false, "error": errors[0], "errors": errors })),
            )
                .into_response();
            resp.headers_mut().insert(
                header::CACHE_CONTROL,
                HeaderValue::from_static("private, no-store"),
            );
            ctx.commit(&state, resp.headers_mut()).await;
            return resp;
        }
        ctx.data.set_flash(errors[0].clone(), "danger");
        ctx.dirty = true;
        let mut resp = redirect_302(&format!("{}/pages/register", state.config.base_url));
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    }

    let Some(ref db) = state.db else {
        return local_fail(
            &state,
            ctx,
            wants_json,
            StatusCode::SERVICE_UNAVAILABLE,
            "Service temporarily unavailable.",
            "/pages/register",
            None,
        )
        .await;
    };

    let Ok(pw_hash) = hash_password_blocking(password.clone()).await else {
        return local_fail(
            &state,
            ctx,
            wants_json,
            StatusCode::INTERNAL_SERVER_ERROR,
            "Account creation failed. Please try again.",
            "/pages/register",
            None,
        )
        .await;
    };

    let mut lock_guard = match AdvisoryLockGuard::acquire(db.pool(), "ac_local_register", 5).await {
        Ok(Some(g)) => g,
        _ => {
            return local_fail(
                &state,
                ctx,
                wants_json,
                StatusCode::SERVICE_UNAVAILABLE,
                "Registration is busy. Please try again shortly.",
                "/pages/register",
                None,
            )
            .await;
        }
    };

    let insert_outcome = async {
        let chk_sql = db.q(
            "SELECT COUNT(*) FROM {users} WHERE username = ? OR admin_username = ? OR email = ?",
        );
        let existing: i64 = sqlx::query_scalar(&chk_sql)
            .bind(&username)
            .bind(&username)
            .bind(&email)
            .fetch_one(lock_guard.conn_mut())
            .await
            .unwrap_or(1);
        if existing > 0 {
            return Err(StatusCode::CONFLICT);
        }
        let ins_sql =
            db.q("INSERT INTO {users} (username, email, local_password_hash) VALUES (?, ?, ?)");
        match sqlx::query(&ins_sql)
            .bind(&username)
            .bind(&email)
            .bind(&pw_hash)
            .execute(lock_guard.conn_mut())
            .await
        {
            Ok(done) => Ok(done.last_insert_id() as i64),
            Err(err) => {
                warn!(error = %err, "local-register insert failed");
                Err(StatusCode::INTERNAL_SERVER_ERROR)
            }
        }
    }
    .await;

    lock_guard.release().await;

    let new_id = match insert_outcome {
        Ok(id) if id > 0 => id,
        Err(StatusCode::CONFLICT) => {
            let msg = "This username or email address is already registered.";
            if wants_json {
                let mut resp = (
                    StatusCode::CONFLICT,
                    Json(json!({ "ok": false, "error": msg, "errors": [msg] })),
                )
                    .into_response();
                resp.headers_mut().insert(
                    header::CACHE_CONTROL,
                    HeaderValue::from_static("private, no-store"),
                );
                ctx.commit(&state, resp.headers_mut()).await;
                return resp;
            }
            return local_fail(
                &state,
                ctx,
                false,
                StatusCode::CONFLICT,
                msg,
                "/pages/register",
                None,
            )
            .await;
        }
        _ => {
            return local_fail(
                &state,
                ctx,
                wants_json,
                StatusCode::INTERNAL_SERVER_ERROR,
                "Account creation failed. Please try again.",
                "/pages/register",
                None,
            )
            .await;
        }
    };

    let global_logout_at = ctx
        .meta
        .cookie("ac_global_logout")
        .and_then(|s| s.trim().parse::<i64>().ok())
        .unwrap_or(0);
    ctx.data.clear_auth();
    ctx.regenerate_id(&state).await;
    ctx.data.local_logged_in = true;
    ctx.data.local_logged_in_at = now.max(global_logout_at + 1);
    ctx.data.user_id = Some(new_id);
    ctx.data.local_username = Some(username.clone());
    ctx.data.local_email = Some(email.clone());
    ctx.dirty = true;

    let home = format!("{}/", state.config.base_url);
    local_success(
        &state,
        ctx,
        LocalSuccessParams {
            wants_json,
            user_id: new_id,
            username: &username,
            email: Some(&email),
            return_url: &home,
            is_admin: false,
        },
    )
    .await
}

/// `POST /auth/local-logout` (exact port of `auth/local-logout.php`).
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
    let csrf = crate::auth::keycloak::extract_csrf_from_body_or_header(&headers, &body);
    if !ctx.data.csrf_valid(csrf.as_deref()) {
        return local_fail(
            &state,
            ctx,
            wants_json,
            StatusCode::FORBIDDEN,
            "Invalid form token.",
            "/",
            None,
        )
        .await;
    }

    let now = unix_now();
    let user_id = ctx.data.user_id.unwrap_or(0);
    let raw_rem = ctx.meta.cookie("local_remember").map(str::to_string);

    ctx.pending_cookies
        .push(build_global_logout_cookie(now, ctx.meta.is_https));
    ctx.destroy(&state).await;
    expire_local_remember_cookies(&state, ctx.meta.is_https, &mut ctx.pending_cookies);

    if let Some(ref db) = state.db {
        if user_id > 0 {
            let sql = db.q(
                "UPDATE {users} SET local_remember_token = NULL, local_remember_expiry = NULL WHERE id = ?",
            );
            if let Err(err) = sqlx::query(&sql).bind(user_id).execute(db.pool()).await {
                tracing::warn!(user_id, error = %err, "revoke local remember token failed");
            }
        } else if let Some(ref raw) = raw_rem
            && raw.len() == 64
            && raw.bytes().all(|b| b.is_ascii_hexdigit())
        {
            let sql = db.q(
                "UPDATE {users} SET local_remember_token = NULL, local_remember_expiry = NULL WHERE local_remember_token = ?",
            );
            if let Err(err) = sqlx::query(&sql)
                .bind(sha256_hex(raw))
                .execute(db.pool())
                .await
            {
                tracing::warn!(error = %err, "revoke local remember token by hash failed");
            }
        }
    }

    let mut resp = if wants_json {
        (StatusCode::OK, Json(json!({ "ok": true }))).into_response()
    } else {
        redirect_302(&format!("{}/", state.config.base_url))
    };
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    ctx.commit(&state, resp.headers_mut()).await;
    resp
}

pub fn validate_registration(
    username: &str,
    email: &str,
    password: &str,
    confirm: &str,
) -> Vec<String> {
    let mut errors = Vec::new();
    if username.is_empty() || email.is_empty() || password.is_empty() {
        errors.push("All fields are required.".to_string());
    }
    static USER_RE: OnceLock<Regex> = OnceLock::new();
    let user_re = USER_RE.get_or_init(|| Regex::new(r"^[a-zA-Z0-9_.-]{3,50}$").unwrap());
    if !username.is_empty() && !user_re.is_match(username) {
        errors.push("Username must be 3–50 characters (letters, numbers, _ . - only).".to_string());
    }
    if !email.is_empty() && (email.len() > 254 || !is_valid_email(email)) {
        errors.push("Invalid email address.".to_string());
    }
    if password.len() < 8 {
        errors.push("Password must be at least 8 characters.".to_string());
    } else if password.len() > 72 {
        errors.push("Password must not exceed 72 bytes.".to_string());
    }
    if password != confirm {
        errors.push("Passwords do not match.".to_string());
    }
    errors
}

fn is_valid_email(email: &str) -> bool {
    let Some((local, domain)) = email.split_once('@') else {
        return false;
    };
    if local.is_empty() || domain.is_empty() || domain.contains('@') || !domain.contains('.') {
        return false;
    }
    if email.bytes().any(|b| b <= 0x20 || b == 0x7f) {
        return false;
    }
    !domain.starts_with('.') && !domain.ends_with('.') && !domain.contains("..")
}

/// Verify a password against a PHP/bcrypt `$2y$` / `$2b$` / `$2a$` hash on the blocking threadpool.
pub async fn verify_bcrypt(password: &str, hash: &str) -> bool {
    let pw = password.to_string();
    let h = hash.to_string();
    tokio::task::spawn_blocking(move || bcrypt::verify(pw, &h).unwrap_or(false))
        .await
        .unwrap_or(false)
}

async fn local_fail(
    state: &HostState,
    mut ctx: SessionContext,
    wants_json: bool,
    status: StatusCode,
    msg: &str,
    redirect_path: &str,
    retry_after: Option<i64>,
) -> Response {
    if wants_json {
        let mut resp = (status, Json(json!({ "ok": false, "error": msg }))).into_response();
        resp.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("private, no-store"),
        );
        if let Some(secs) = retry_after
            && let Ok(v) = HeaderValue::from_str(&secs.to_string())
        {
            resp.headers_mut().insert(header::RETRY_AFTER, v);
        }
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    ctx.data.set_flash(msg, "danger");
    ctx.dirty = true;
    let mut resp = redirect_302(&format!("{}{redirect_path}", state.config.base_url));
    if let Some(secs) = retry_after
        && let Ok(v) = HeaderValue::from_str(&secs.to_string())
    {
        resp.headers_mut().insert(header::RETRY_AFTER, v);
    }
    ctx.commit(state, resp.headers_mut()).await;
    resp
}

struct LocalSuccessParams<'a> {
    wants_json: bool,
    user_id: i64,
    username: &'a str,
    email: Option<&'a str>,
    return_url: &'a str,
    is_admin: bool,
}

async fn local_success(
    state: &HostState,
    mut ctx: SessionContext,
    params: LocalSuccessParams<'_>,
) -> Response {
    let LocalSuccessParams {
        wants_json,
        user_id,
        username,
        email,
        return_url,
        is_admin,
    } = params;
    if wants_json {
        let csrf = ctx.ensure_csrf();
        let mut resp = (
            StatusCode::OK,
            Json(json!({
                "ok": true,
                "returnUrl": return_url,
                "csrf": csrf,
                "user": {
                    "id": user_id,
                    "username": username,
                    "email": email,
                    "sub": Value::Null,
                    "isAdmin": is_admin,
                }
            })),
        )
            .into_response();
        resp.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("private, no-store"),
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    let mut resp = redirect_302(return_url);
    ctx.commit(state, resp.headers_mut()).await;
    resp
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn verifies_php_2y_bcrypt_hash() {
        // Real PHP `password_hash('TestPassword1234', PASSWORD_BCRYPT)` ($2y$10$...)
        let php_hash = bcrypt::hash_with_result("TestPassword1234", 4)
            .unwrap()
            .format_for_version(bcrypt::Version::TwoY);
        assert!(php_hash.starts_with("$2y$"));
        assert!(verify_bcrypt("TestPassword1234", &php_hash).await);
        assert!(!verify_bcrypt("WrongPassword", &php_hash).await);
    }

    #[test]
    fn registration_validation_rules() {
        assert!(validate_registration("alice_1", "alice@example.com", "password123", "password123").is_empty());
        assert!(!validate_registration("ab", "alice@example.com", "password123", "password123").is_empty());
        assert!(!validate_registration("alice", "bad-email", "password123", "password123").is_empty());
        assert!(!validate_registration("alice", "a@b.co", "short", "short").is_empty());
        assert!(!validate_registration("alice", "a@b.co", &"x".repeat(73), &"x".repeat(73)).is_empty());
        assert!(!validate_registration("alice", "a@b.co", "password123", "mismatch123").is_empty());
    }
}
