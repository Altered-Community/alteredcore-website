use std::collections::HashMap;
use std::convert::Infallible;
use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;

use axum::extract::{ConnectInfo, FromRequestParts, Request};
use axum::http::request::Parts;
use axum::http::{HeaderMap, HeaderValue, header};
use axum::middleware::Next;
use axum::response::Response;
use sql_macros::sql;

/// Infallible Axum extractor yielding `Some(SocketAddr)` when served via
/// `into_make_service_with_connect_info` and `None` in `tower::ServiceExt::oneshot` tests.
#[derive(Debug, Clone, Copy, Default)]
pub struct OptionalConnectInfo(pub Option<SocketAddr>);

impl<S> FromRequestParts<S> for OptionalConnectInfo
where
    S: Send + Sync,
{
    type Rejection = Infallible;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        let addr = parts
            .extensions
            .get::<ConnectInfo<SocketAddr>>()
            .map(|ci| ci.0);
        Ok(Self(addr))
    }
}

use crate::auth::cipher::sha256_hex;
use crate::auth::keycloak;
use crate::auth::local;
use crate::auth::rbac::{self, AdminAccess};
use crate::auth::session::{
    SessionData, SessionLoadOutcome, SessionStore, build_expired_cookie, build_session_set_cookie,
    parse_request_cookies, unix_now,
};
use crate::config::AppConfig;
use crate::policy::request_policy::{canonical_origin, ip_matches_allowlist};
use crate::state::HostState;

/// Derived transport/origin metadata for an incoming HTTP request.
#[derive(Debug, Clone)]
pub struct RequestMeta {
    pub is_https: bool,
    pub host: String,
    pub canonical_origin: String,
    pub remote_ip: Option<String>,
    pub client_ip_hash: String,
    pub cookies: HashMap<String, String>,
    pub accept_language: String,
    pub user_agent: String,
}

impl RequestMeta {
    pub fn from_headers(
        cfg: &AppConfig,
        headers: &HeaderMap,
        connect_info: OptionalConnectInfo,
    ) -> Self {
        let remote_ip = connect_info.0.map(|addr| addr.ip().to_string());
        let is_https = detect_is_https(cfg.force_https, &cfg.trusted_proxies, headers, remote_ip.as_deref());

        let raw_host = headers
            .get(header::HOST)
            .and_then(|v| v.to_str().ok())
            .map(str::trim)
            .unwrap_or("");
        let origin = canonical_origin(
            cfg.site_url.as_deref(),
            is_https,
            (!raw_host.is_empty()).then_some(raw_host),
            &cfg.trusted_hosts,
        );

        let xff = headers
            .get("x-forwarded-for")
            .and_then(|v| v.to_str().ok());
        let client_ip_hash = compute_client_ip_hash(
            &cfg.trusted_proxies,
            remote_ip.as_deref(),
            xff,
        );

        let cookies = parse_request_cookies(headers);
        let accept_language = headers
            .get(header::ACCEPT_LANGUAGE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_string();
        let user_agent = headers
            .get(header::USER_AGENT)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_string();

        Self {
            is_https,
            host: raw_host.to_string(),
            canonical_origin: origin,
            remote_ip,
            client_ip_hash,
            cookies,
            accept_language,
            user_agent,
        }
    }

    pub fn cookie(&self, name: &str) -> Option<&str> {
        self.cookies.get(name).map(String::as_str)
    }

    pub fn wants_json(headers: &HeaderMap) -> bool {
        let accept = headers
            .get(header::ACCEPT)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        let ct = headers
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        let xrw = headers
            .get("x-requested-with")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        accept.to_ascii_lowercase().contains("application/json")
            || ct.to_ascii_lowercase().contains("application/json")
            || xrw == "fetch"
    }
}

pub fn should_trust_forwarded(trusted_proxies: &[String], remote_ip: Option<&str>) -> bool {
    if trusted_proxies.is_empty() {
        return false;
    }
    remote_ip.is_some_and(|ip| ip_matches_allowlist(ip, trusted_proxies))
}

/// Determine whether the incoming request arrived over HTTPS, honoring
/// `X-Forwarded-Proto` (first hop) and `X-Forwarded-Ssl: on` only when
/// `remote_ip` matches `trusted_proxies`.
pub fn detect_is_https(
    force_https: bool,
    trusted_proxies: &[String],
    headers: &HeaderMap,
    remote_ip: Option<&str>,
) -> bool {
    if force_https {
        return true;
    }
    if !should_trust_forwarded(trusted_proxies, remote_ip) {
        return false;
    }
    let proto_https = headers
        .get("x-forwarded-proto")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(',').next())
        .is_some_and(|p| p.trim().eq_ignore_ascii_case("https"));
    let ssl_on = headers
        .get("x-forwarded-ssl")
        .and_then(|v| v.to_str().ok())
        .is_some_and(|s| s.trim().eq_ignore_ascii_case("on"));
    proto_https || ssl_on
}

/// Privacy-preserving client IP SHA-256 hex digest (exact port of `auth/_local-helpers.php::localAuthClientIpHash`).
/// Honors `X-Forwarded-For` ONLY when `TRUSTED_PROXIES` is non-empty and `remote_ip` matches it.
pub fn compute_client_ip_hash(
    trusted_proxies: &[String],
    remote_ip: Option<&str>,
    x_forwarded_for: Option<&str>,
) -> String {
    let mut ip = remote_ip.unwrap_or("").trim().to_string();
    if ip.is_empty() {
        return String::new();
    }
    if !trusted_proxies.is_empty()
        && ip_matches_allowlist(&ip, trusted_proxies)
        && let Some(xff) = x_forwarded_for
    {
        for hop in xff.split(',').rev().map(str::trim) {
            if hop.parse::<IpAddr>().is_err() {
                continue;
            }
            if !ip_matches_allowlist(hop, trusted_proxies) {
                ip = hop.to_string();
                break;
            }
        }
    }
    sha256_hex(&ip)
}

pub const SUPPORTED_LANGS: &[&str] = &["en", "fr", "es", "it", "de"];

/// Parse a valid RFC 9110 §12.4.2 `qvalue` in `0.0..=1.0`, rejecting non-finite,
/// negative, `> 1`, signed, scientific-notation, or malformed values.
fn parse_qvalue(raw: &str) -> Option<f64> {
    let s = raw.trim();
    if s.is_empty() {
        return None;
    }
    let bytes = s.as_bytes();
    if !bytes[0].is_ascii_digit() {
        return None;
    }
    let mut dot_seen = false;
    for &b in bytes {
        if b == b'.' {
            if dot_seen {
                return None;
            }
            dot_seen = true;
        } else if !b.is_ascii_digit() {
            return None;
        }
    }
    let parsed = s.parse::<f64>().ok()?;
    (parsed.is_finite() && (0.0..=1.0).contains(&parsed)).then_some(parsed)
}

/// RFC 9110 q-weighted `Accept-Language` negotiation matching `includes/lang.php::negotiateAcceptLanguage()`.
pub fn negotiate_accept_language(accept: &str, default_lang: &str) -> String {
    let mut best_lang = default_lang.to_string();
    let mut best_q = -1.0f64;

    for raw_part in accept.split(',') {
        let part = raw_part.trim();
        if part.is_empty() {
            continue;
        }
        let mut pieces = part.split(';');
        let tag = pieces.next().unwrap_or("").trim().to_ascii_lowercase();
        let primary = tag.split('-').next().unwrap_or("");
        let mut q = 1.0f64;
        let mut valid_q = true;
        for param in pieces {
            let trimmed = param.trim();
            if let Some((k, v)) = trimmed.split_once('=')
                && k.trim().eq_ignore_ascii_case("q")
            {
                match parse_qvalue(v) {
                    Some(parsed) => q = parsed,
                    None => valid_q = false,
                }
                break;
            }
        }
        if !valid_q || q <= 0.0 {
            continue;
        }
        if SUPPORTED_LANGS.contains(&primary) && q > best_q {
            best_q = q;
            best_lang = primary.to_string();
        }
    }
    best_lang
}

/// Pure helper mirroring `includes/lang.php::syncSessionLangForUser()` so DB-backed and
/// unit-test callers share identical precedence rules:
/// 1. Explicit persisted DB `lang_pref` wins over any pre-login session language.
/// 2. Otherwise (`NULL` / Auto / unsupported), preserve an explicit guest choice
///    (`lang_explicit = true`) once and clear the flag.
/// 3. Otherwise clear any stale auto-detected/legacy session language so `Accept-Language` applies.
pub fn apply_synced_user_lang(
    session: &mut SessionData,
    db_pref: Option<&str>,
    accept_language: &str,
    default_lang: &str,
) -> String {
    if let Some(pref) = db_pref
        && SUPPORTED_LANGS.contains(&pref)
    {
        session.lang = Some(pref.to_string());
        session.lang_explicit = false;
        return pref.to_string();
    }
    if session.lang_explicit
        && let Some(existing) = session.lang.as_deref()
        && SUPPORTED_LANGS.contains(&existing)
    {
        let kept = existing.to_string();
        session.lang_explicit = false;
        return kept;
    }
    session.lang = None;
    session.lang_explicit = false;
    negotiate_accept_language(accept_language, default_lang)
}

/// Synchronize session language after interactive login (Keycloak callback or local auth)
/// with the authenticated user's persisted `{users}.lang_pref`.
pub async fn sync_session_lang_for_user(
    state: &HostState,
    ctx: &mut SessionContext,
    user_id: i64,
) {
    if user_id <= 0 {
        return;
    }
    let db_pref: Option<String> = if let Some(ref db) = state.db {
        let sql = db.q(sql!("SELECT lang_pref FROM {users} WHERE id = ? LIMIT 1"));
        sqlx::query_scalar::<_, Option<String>>(&sql)
            .bind(user_id)
            .fetch_optional(db.pool())
            .await
            .ok()
            .flatten()
            .flatten()
    } else {
        None
    };
    ctx.lang = apply_synced_user_lang(
        &mut ctx.data,
        db_pref.as_deref(),
        &ctx.meta.accept_language,
        &state.config.default_lang,
    );
    ctx.dirty = true;
}

pub fn to_ui_lang(lang: &str) -> &'static str {
    if lang == "fr" { "fr" } else { "en" }
}

/// Active authenticated user identity for the request.
#[derive(Debug, Clone)]
pub struct ResolvedUser {
    pub id: i64,
    pub username: String,
    pub email: Option<String>,
    pub sub: Option<String>,
}

/// Per-request session + resolved authentication + RBAC handle.
/// Tracks cookie mutations and optimistic concurrency baseline so [`session_commit_middleware`]
/// commits them cleanly onto any HTTP response.
#[derive(Debug)]
pub struct SessionContext {
    pub token: String,
    pub had_session_cookie: bool,
    pub data: SessionData,
    pub base_data: SessionData,
    pub loaded_version: Option<u64>,
    pub load_error: bool,
    pub dirty: bool,
    pub destroyed: bool,
    pub pending_cookies: Vec<String>,
    pub meta: RequestMeta,
    pub resolved_user: Option<ResolvedUser>,
    pub admin: AdminAccess,
    pub lang: String,
}

/// Request-scoped commit slot installed globally by [`session_commit_middleware`].
/// Every [`ManagedSession`] returns its [`SessionContext`] to this slot on drop
/// (including early returns and `Err` rejections) so session writes and `Set-Cookie`
/// headers are committed once unconditionally.
type SessionSlotCell = Arc<std::sync::Mutex<Option<(Arc<HostState>, SessionContext)>>>;

#[derive(Clone, Default)]
pub struct SessionSlot(SessionSlotCell);

impl SessionSlot {
    pub fn store(&self, state: Arc<HostState>, ctx: SessionContext) {
        let mut guard = self.0.lock().unwrap_or_else(|e| e.into_inner());
        *guard = Some((state, ctx));
    }

    pub fn take(&self) -> Option<(Arc<HostState>, SessionContext)> {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).take()
    }
}

/// Infallible extractor returning the request's [`SessionSlot`] if [`session_commit_middleware`]
/// is mounted.
#[derive(Clone, Default)]
pub struct OptionalSessionSlot(pub Option<SessionSlot>);

impl<S> FromRequestParts<S> for OptionalSessionSlot
where
    S: Send + Sync,
{
    type Rejection = Infallible;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        Ok(Self(parts.extensions.get::<SessionSlot>().cloned()))
    }
}

/// Deref wrapper over [`SessionContext`] that hands the session back to [`SessionSlot`] on drop
/// so handlers can never forget `ctx.commit()` on early returns or `Result::Err` paths.
pub struct ManagedSession {
    inner: Option<SessionContext>,
    slot: Option<SessionSlot>,
    state: Arc<HostState>,
}

impl ManagedSession {
    pub fn new(state: Arc<HostState>, ctx: SessionContext, slot: Option<SessionSlot>) -> Self {
        Self {
            inner: Some(ctx),
            slot,
            state,
        }
    }

    pub async fn load(
        state: &Arc<HostState>,
        headers: &HeaderMap,
        connect_info: OptionalConnectInfo,
        query_lang: Option<&str>,
        slot: Option<SessionSlot>,
    ) -> Self {
        let ctx = SessionContext::load(state, headers, connect_info, query_lang).await;
        Self::new(Arc::clone(state), ctx, slot)
    }
}

impl std::ops::Deref for ManagedSession {
    type Target = SessionContext;

    fn deref(&self) -> &Self::Target {
        self.inner.as_ref().expect("ManagedSession active")
    }
}

impl std::ops::DerefMut for ManagedSession {
    fn deref_mut(&mut self) -> &mut Self::Target {
        self.inner.as_mut().expect("ManagedSession active")
    }
}

impl Drop for ManagedSession {
    fn drop(&mut self) {
        if let Some(ctx) = self.inner.take() {
            if let Some(slot) = self.slot.take() {
                slot.store(Arc::clone(&self.state), ctx);
            } else if ctx.dirty || !ctx.pending_cookies.is_empty() {
                tracing::warn!(
                    "ManagedSession dropped without SessionSlot; ensure session_commit_middleware is mounted"
                );
            }
        }
    }
}

impl FromRequestParts<Arc<HostState>> for ManagedSession {
    type Rejection = Infallible;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &Arc<HostState>,
    ) -> Result<Self, Self::Rejection> {
        let connect_info = OptionalConnectInfo::from_request_parts(parts, state)
            .await
            .unwrap_or_default();
        let slot = parts.extensions.get::<SessionSlot>().cloned();
        Ok(Self::load(state, &parts.headers, connect_info, None, slot).await)
    }
}

/// Global Axum middleware that installs [`SessionSlot`] on every request and automatically
/// commits any extracted [`ManagedSession`] (session row CAS save + `Set-Cookie` headers)
/// onto the outgoing HTTP response, including on early returns and errors.
pub async fn session_commit_middleware(mut req: Request, next: Next) -> Response {
    let slot = SessionSlot::default();
    req.extensions_mut().insert(slot.clone());
    let mut resp = next.run(req).await;
    if let Some((state, ctx)) = slot.take() {
        ctx.commit(&state, resp.headers_mut()).await;
    }
    resp
}

impl SessionContext {
    /// Load session from cookie, validate active auth (including remember-cookie auto-restore
    /// and global/force logout checks), resolve RBAC (with preview clamping), and initialize language.
    pub async fn load(
        state: &Arc<HostState>,
        headers: &HeaderMap,
        connect_info: OptionalConnectInfo,
        query_lang: Option<&str>,
    ) -> Self {
        let meta = RequestMeta::from_headers(&state.config, headers, connect_info);
        let now = unix_now();
        let cookie_name = state.config.session_cookie_name();
        let existing_cookie = meta.cookie(&cookie_name).map(str::to_string);
        let had_session_cookie = existing_cookie.is_some();

        let (mut token, mut data, mut base_data, mut loaded_version, mut load_error, mut dirty) =
            match existing_cookie {
                Some(tok) => match state.sessions.load_with_version(&tok, now).await {
                    SessionLoadOutcome::Found(loaded) => (
                        tok,
                        loaded.data.clone(),
                        loaded.data,
                        Some(loaded.version),
                        false,
                        false,
                    ),
                    SessionLoadOutcome::NotFound => (
                        SessionStore::generate_token(),
                        SessionData::default(),
                        SessionData::default(),
                        None,
                        false,
                        false,
                    ),
                    SessionLoadOutcome::StorageError(_) => (
                        tok,
                        SessionData::default(),
                        SessionData::default(),
                        None,
                        true,
                        false,
                    ),
                },
                None => (
                    SessionStore::generate_token(),
                    SessionData::default(),
                    SessionData::default(),
                    None,
                    false,
                    false,
                ),
            };

        let mut pending_cookies: Vec<String> = Vec::new();
        let force_logout = state.settings.get("kc_force_logout_at", "").await;
        let global_logout = meta.cookie("ac_global_logout").map(str::to_string);

        // 1. Validate / restore primary user session (Keycloak or Local mode)
        let was_logged_in = data.kc_logged_in || data.local_logged_in;
        let mut resolved_user = if state.config.keycloak.is_enabled() {
            keycloak::validate_or_restore_session(
                state,
                &mut data,
                &meta,
                &force_logout,
                &mut pending_cookies,
                &mut dirty,
                now,
            )
            .await
        } else {
            local::validate_or_restore_session(
                state,
                &mut data,
                &meta,
                &force_logout,
                &mut pending_cookies,
                &mut dirty,
                now,
            )
            .await
        };

        // Mitigate session fixation (RAA-029): whenever a remember cookie restores an
        // unauthenticated session into a logged-in one, delete the pre-auth session row
        // and rotate to a fresh session ID (matching `session_regenerate_id(true)`).
        if !was_logged_in && resolved_user.is_some() {
            let _ = state.sessions.delete(&token).await;
            token = SessionStore::generate_token();
            loaded_version = None;
            base_data = SessionData::default();
            load_error = false;
            dirty = true;
        }

        // 2. Validate break-glass local Super Admin session
        let is_super_admin = if data.admin_logged_in {
            let ok = rbac::verify_admin_session(
                &data,
                global_logout.as_deref(),
                &force_logout,
                state.db.as_ref(),
            )
            .await;
            if !ok {
                data.clear_auth();
                for path in state.config.remember_cookie_expire_paths() {
                    pending_cookies.push(build_expired_cookie(
                        "kc_remember",
                        &path,
                        meta.is_https,
                    ));
                    pending_cookies.push(build_expired_cookie(
                        "local_remember",
                        &path,
                        meta.is_https,
                    ));
                }
                dirty = true;
                resolved_user = None;
            }
            ok
        } else {
            false
        };

        // 3. Resolve RBAC (real group vs previewed group with clamping)
        let real_group = match (resolved_user.as_ref(), state.db.as_ref()) {
            (Some(u), Some(db)) if u.id > 0 => rbac::load_real_user_group(db, u.id).await,
            _ => None,
        };
        let preview_group = match (data.sa_preview_group_id, state.db.as_ref()) {
            (Some(gid), Some(db)) if gid > 0 => rbac::load_group_by_id(db, gid).await,
            _ => None,
        };
        // The access token was renewed above if it was about to expire.
        let card_sections = if resolved_user.is_some() && state.config.keycloak.is_enabled() {
            data.kc_access_token_plain(&state.cipher)
                .map(|token| rbac::card_sections_of_token(&token))
                .unwrap_or_default()
        } else {
            Vec::new()
        };
        let admin = AdminAccess::resolve(is_super_admin, real_group, preview_group)
            .with_card_sections(card_sections);

        // 4. Resolve language (query ?lang= -> session -> DB lang_pref -> Accept-Language)
        let lang = resolve_request_lang(
            state,
            &mut data,
            resolved_user.as_ref().map(|u| u.id).unwrap_or(0),
            query_lang,
            &meta.accept_language,
            &mut dirty,
        )
        .await;

        Self {
            token,
            had_session_cookie,
            data,
            base_data,
            loaded_version,
            load_error,
            dirty,
            destroyed: false,
            pending_cookies,
            meta,
            resolved_user,
            admin,
            lang,
        }
    }

    pub fn ui_lang(&self) -> &'static str {
        to_ui_lang(&self.lang)
    }

    pub fn is_logged_in(&self) -> bool {
        self.resolved_user.is_some()
    }

    pub fn user_id(&self) -> i64 {
        self.resolved_user.as_ref().map(|u| u.id).unwrap_or(0)
    }

    pub fn ensure_csrf(&mut self) -> String {
        let had = self.data.csrf_token.is_some();
        let tok = self.data.ensure_csrf_token();
        if !had {
            self.dirty = true;
        }
        tok
    }

    /// Regenerate the session ID (mitigates session fixation on login / restore).
    pub async fn regenerate_id(&mut self, state: &HostState) {
        let _ = state.sessions.delete(&self.token).await;
        self.token = SessionStore::generate_token();
        self.loaded_version = None;
        self.base_data = SessionData::default();
        self.load_error = false;
        self.dirty = true;
    }

    /// Destroy the current session row and queue cookie expiry headers.
    pub async fn destroy(&mut self, state: &HostState) {
        let _ = state.sessions.delete(&self.token).await;
        self.data = SessionData::default();
        self.base_data = SessionData::default();
        self.loaded_version = None;
        self.load_error = false;
        self.destroyed = true;
        self.dirty = false;
        self.pending_cookies.push(build_expired_cookie(
            &state.config.session_cookie_name(),
            &state.config.session_cookie_path(),
            self.meta.is_https,
        ));
    }

    /// Persist dirty session data with optimistic concurrency (`version` CAS + merge/retry)
    /// and attach all `Set-Cookie` headers onto `headers`.
    pub async fn commit(self, state: &HostState, headers: &mut HeaderMap) {
        let mut cookies_to_send = self.pending_cookies;
        if !self.destroyed && self.dirty {
            if self.load_error && self.loaded_version.is_none() {
                tracing::warn!(
                    "skipping session write because initial session load hit a storage error"
                );
            } else {
                let now = unix_now();
                let expires_at = now + (state.config.session_lifetime_days as i64) * 86_400;
                match state
                    .sessions
                    .save_cas(
                        &self.token,
                        &self.base_data,
                        &self.data,
                        self.loaded_version,
                        expires_at,
                        now,
                    )
                    .await
                {
                    Ok(()) => {
                        cookies_to_send.push(build_session_set_cookie(
                            &state.config,
                            &self.token,
                            self.meta.is_https,
                        ));
                    }
                    Err(err) => {
                        tracing::warn!(error = %err, "failed to persist session");
                    }
                }
            }
        }
        for c in cookies_to_send {
            if let Ok(val) = HeaderValue::from_str(&c) {
                headers.append(header::SET_COOKIE, val);
            }
        }
    }
}

async fn resolve_request_lang(
    state: &HostState,
    session: &mut SessionData,
    user_id: i64,
    query_lang: Option<&str>,
    accept_language: &str,
    dirty: &mut bool,
) -> String {
    if let Some(raw_ql) = query_lang {
        let ql = raw_ql.trim().to_ascii_lowercase();
        if SUPPORTED_LANGS.contains(&ql.as_str()) {
            let want_explicit = user_id <= 0;
            if session.lang.as_deref() != Some(ql.as_str())
                || session.lang_explicit != want_explicit
            {
                session.lang = Some(ql.clone());
                session.lang_explicit = want_explicit;
                *dirty = true;
            }
            return ql;
        }
    }
    if let Some(ref existing) = session.lang
        && SUPPORTED_LANGS.contains(&existing.as_str())
    {
        return existing.clone();
    }
    if user_id > 0
        && let Some(ref db) = state.db
    {
        let sql = db.q(sql!("SELECT lang_pref FROM {users} WHERE id = ? LIMIT 1"));
        if let Ok(Some(Some(pref))) = sqlx::query_scalar::<_, Option<String>>(&sql)
            .bind(user_id)
            .fetch_optional(db.pool())
            .await
            && SUPPORTED_LANGS.contains(&pref.as_str())
        {
            session.lang = Some(pref.clone());
            session.lang_explicit = false;
            *dirty = true;
            return pref;
        }
    }
    negotiate_accept_language(accept_language, &state.config.default_lang)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accept_language_q_weighted_negotiation() {
        assert_eq!(
            negotiate_accept_language("en-US,en;q=0.9,fr;q=0.5", "en"),
            "en"
        );
        assert_eq!(
            negotiate_accept_language("en-CA,en;q=0.9,fr-CA;q=0.8", "en"),
            "en"
        );
        assert_eq!(
            negotiate_accept_language("en-FR,en;q=0.9", "en"),
            "en"
        );
        assert_eq!(
            negotiate_accept_language("de-DE;q=0.5, fr-FR;q=0.9, en;q=0.8", "en"),
            "fr"
        );
        assert_eq!(negotiate_accept_language("ja-JP, zh;q=0.8", "en"), "en");
        assert_eq!(negotiate_accept_language("fr;q=0, es;q=0.7", "en"), "es");
        assert_eq!(negotiate_accept_language("fr;q=0", "en"), "en");
        assert_eq!(negotiate_accept_language("en;q=0.8, fr;q=0.8", "fr"), "en");
        assert_eq!(
            negotiate_accept_language("pt-BR, es-ES;q=0.7, fr;q=0.5", "en"),
            "es"
        );
        // Invalid RFC 9110 qvalues (NaN, non-numeric, Infinity, <0, >1) are rejected rather than promoted to 1.0.
        assert_eq!(negotiate_accept_language("fr;q=1.5, en;q=1.0", "en"), "en");
        assert_eq!(negotiate_accept_language("fr;q=1.5, en;q=0.5", "en"), "en");
        assert_eq!(negotiate_accept_language("en;q=0.5, fr;q=1.5", "en"), "en");
        assert_eq!(negotiate_accept_language("fr;q=NaN, en;q=0.9", "en"), "en");
        assert_eq!(negotiate_accept_language("fr;q=abc, en;q=0.9", "en"), "en");
        assert_eq!(
            negotiate_accept_language("fr;q=Infinity, en;q=0.9", "en"),
            "en"
        );
        assert_eq!(
            negotiate_accept_language("fr;q=-0.2, en;q=0.5", "en"),
            "en"
        );
        assert_eq!(negotiate_accept_language("fr;q=, en;q=0.5", "en"), "en");
        assert_eq!(negotiate_accept_language("fr;q=1.5", "en"), "en");
        assert_eq!(negotiate_accept_language("", "fr"), "fr");
    }

    #[test]
    fn sync_user_lang_precedence_and_explicit_guest_choice() {
        // Explicit DB lang_pref overrides stale session language
        let mut s = SessionData {
            lang: Some("fr".into()),
            lang_explicit: false,
            ..Default::default()
        };
        assert_eq!(apply_synced_user_lang(&mut s, Some("en"), "fr-FR", "en"), "en");
        assert_eq!(s.lang.as_deref(), Some("en"));
        assert!(!s.lang_explicit);

        // Explicit DB lang_pref overrides even explicit pre-login guest choice
        let mut s = SessionData {
            lang: Some("fr".into()),
            lang_explicit: true,
            ..Default::default()
        };
        assert_eq!(apply_synced_user_lang(&mut s, Some("en"), "fr-FR", "en"), "en");
        assert_eq!(s.lang.as_deref(), Some("en"));
        assert!(!s.lang_explicit);

        // Auto (NULL lang_pref) preserves explicit pre-login guest choice and consumes flag
        let mut s = SessionData {
            lang: Some("fr".into()),
            lang_explicit: true,
            ..Default::default()
        };
        assert_eq!(
            apply_synced_user_lang(&mut s, None, "en-US,en;q=0.9", "en"),
            "fr"
        );
        assert_eq!(s.lang.as_deref(), Some("fr"));
        assert!(!s.lang_explicit);

        // Auto (NULL lang_pref) clears non-explicit/stale session language and negotiates Accept-Language
        let mut s = SessionData {
            lang: Some("fr".into()),
            lang_explicit: false,
            ..Default::default()
        };
        assert_eq!(
            apply_synced_user_lang(&mut s, None, "en-US,en;q=0.9,fr;q=0.5", "en"),
            "en"
        );
        assert_eq!(s.lang, None);
        assert!(!s.lang_explicit);

        // Unsupported DB lang_pref treated as Auto
        let mut s = SessionData {
            lang: Some("fr".into()),
            lang_explicit: false,
            ..Default::default()
        };
        assert_eq!(apply_synced_user_lang(&mut s, Some("xx"), "es-ES", "en"), "es");
        assert_eq!(s.lang, None);
        assert!(!s.lang_explicit);
    }

    #[test]
    fn client_ip_hash_honors_xff_only_for_trusted_proxies() {
        let untrusted = compute_client_ip_hash(&[], Some("198.51.100.1"), Some("203.0.113.9"));
        assert_eq!(untrusted, sha256_hex("198.51.100.1"));

        let trusted = compute_client_ip_hash(
            &["10.0.0.0/8".into()],
            Some("10.1.2.3"),
            Some("203.0.113.9, 10.0.0.5"),
        );
        assert_eq!(trusted, sha256_hex("203.0.113.9"));

        let spoofed = compute_client_ip_hash(
            &["10.0.0.0/8".into()],
            Some("198.51.100.1"),
            Some("203.0.113.9"),
        );
        assert_eq!(spoofed, sha256_hex("198.51.100.1"));
    }

    #[test]
    fn should_trust_forwarded_is_fail_closed_without_trusted_proxies() {
        assert!(!should_trust_forwarded(&[], None));
        assert!(!should_trust_forwarded(&[], Some("127.0.0.1")));
        assert!(!should_trust_forwarded(&[], Some("10.0.0.5")));

        let proxies = vec!["10.0.0.0/8".to_string()];
        assert!(!should_trust_forwarded(&proxies, None));
        assert!(!should_trust_forwarded(&proxies, Some("198.51.100.1")));
        assert!(should_trust_forwarded(&proxies, Some("10.1.2.3")));

        let mut headers = HeaderMap::new();
        headers.insert("x-forwarded-proto", HeaderValue::from_static("https"));
        let empty_cfg = AppConfig::from_map(&HashMap::new()).unwrap();
        let meta_untrusted = RequestMeta::from_headers(
            &empty_cfg,
            &headers,
            OptionalConnectInfo(Some("10.1.2.3:1234".parse().unwrap())),
        );
        assert!(!meta_untrusted.is_https);

        let trusted_cfg = AppConfig::from_map(&HashMap::from([(
            "TRUSTED_PROXIES".into(),
            "10.0.0.0/8".into(),
        )]))
        .unwrap();
        let meta_trusted = RequestMeta::from_headers(
            &trusted_cfg,
            &headers,
            OptionalConnectInfo(Some("10.1.2.3:1234".parse().unwrap())),
        );
        assert!(meta_trusted.is_https);
    }

    #[test]
    fn detect_is_https_handles_force_proto_list_and_ssl_header() {
        let proxies = vec!["10.0.0.0/8".to_string()];
        let empty = HeaderMap::new();

        assert!(detect_is_https(true, &[], &empty, None));
        assert!(!detect_is_https(false, &proxies, &empty, Some("10.1.2.3")));

        let mut proto_chain = HeaderMap::new();
        proto_chain.insert(
            "x-forwarded-proto",
            HeaderValue::from_static("https, http"),
        );
        assert!(detect_is_https(false, &proxies, &proto_chain, Some("10.1.2.3")));
        assert!(!detect_is_https(false, &proxies, &proto_chain, Some("198.51.100.1")));

        let mut http_first = HeaderMap::new();
        http_first.insert("x-forwarded-proto", HeaderValue::from_static("http, https"));
        assert!(!detect_is_https(false, &proxies, &http_first, Some("10.1.2.3")));

        let mut ssl_on = HeaderMap::new();
        ssl_on.insert("x-forwarded-ssl", HeaderValue::from_static("ON"));
        assert!(detect_is_https(false, &proxies, &ssl_on, Some("10.1.2.3")));
        assert!(!detect_is_https(false, &[], &ssl_on, Some("10.1.2.3")));
    }
}
