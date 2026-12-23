use std::marker::PhantomData;
use std::sync::Arc;

use axum::extract::{FromRequestParts, Request};
use axum::http::request::Parts;
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::de::DeserializeOwned;
use serde_json::Value;
use url::Url;

use crate::api::API_JSON_MAX_BODY;
use crate::auth::extractors::{OptionalConnectInfo, SessionContext};
use crate::auth::rbac::UserGroup;
use crate::db::Database;
use crate::error::{ApiError, AppError};
use crate::state::HostState;

pub use crate::repositories::{
    row_bool, row_datetime_opt, row_i64, row_opt_i64, swap_sort_order,
};

// ---------------------------------------------------------------------------
// Admin Session Auto-Commit Middleware & Typed RBAC Extractors
// ---------------------------------------------------------------------------

/// Request-scoped commit slot installed by [`admin_session_middleware`].
/// Extractors return their [`ManagedSession`] to this slot on drop or rejection
/// so cookies are committed once and security headers are applied unconditionally.
type SessionSlotCell = Arc<std::sync::Mutex<Option<(Arc<HostState>, SessionContext)>>>;

#[derive(Clone, Default)]
pub struct AdminSessionSlot(SessionSlotCell);

impl AdminSessionSlot {
    pub fn store(&self, state: Arc<HostState>, ctx: SessionContext) {
        let mut guard = self.0.lock().unwrap_or_else(|e| e.into_inner());
        *guard = Some((state, ctx));
    }

    fn take(&self) -> Option<(Arc<HostState>, SessionContext)> {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).take()
    }
}

/// Deref wrapper over [`SessionContext`] that hands the session back to
/// [`AdminSessionSlot`] on drop so handlers returning `Result<_, AppError>` never lose cookies.
pub struct ManagedSession {
    inner: Option<SessionContext>,
    slot: Option<AdminSessionSlot>,
    state: Arc<HostState>,
}

impl ManagedSession {
    fn new(state: Arc<HostState>, ctx: SessionContext, slot: Option<AdminSessionSlot>) -> Self {
        Self {
            inner: Some(ctx),
            slot,
            state,
        }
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
                    "ManagedSession dropped without AdminSessionSlot; ensure admin_session_middleware is mounted"
                );
            }
        }
    }
}

/// Axum middleware mounted on `/api/v1/admin/*` that installs [`AdminSessionSlot`],
/// auto-commits any extracted [`SessionContext`] (including on `Err` rejections),
/// and enforces `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`.
pub async fn admin_session_middleware(mut req: Request, next: Next) -> Response {
    let slot = AdminSessionSlot::default();
    req.extensions_mut().insert(slot.clone());
    let mut resp = next.run(req).await;
    let headers = resp.headers_mut();
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    if let Some((state, ctx)) = slot.take() {
        ctx.commit(&state, headers).await;
    }
    resp
}

/// Marker trait naming an admin RBAC section key for [`AdminRead`]/[`AdminWrite`] extractors.
pub trait AdminSection: Send + Sync + 'static {
    const NAME: &'static str;
}

/// Marker trait naming a write capability (`create` | `edit` | `publish` | `delete`).
pub trait WriteCap: Send + Sync + 'static {
    const NAME: &'static str;
}

/// Write capability markers for [`AdminWrite`] / [`AdminWriteDb`].
pub mod cap {
    use super::WriteCap;

    pub struct Create;
    impl WriteCap for Create {
        const NAME: &'static str = "create";
    }

    pub struct Edit;
    impl WriteCap for Edit {
        const NAME: &'static str = "edit";
    }

    pub struct Publish;
    impl WriteCap for Publish {
        const NAME: &'static str = "publish";
    }

    pub struct Delete;
    impl WriteCap for Delete {
        const NAME: &'static str = "delete";
    }
}

macro_rules! define_admin_sections {
    ($( $ty:ident => $name:literal ),* $(,)?) => {
        /// Core and feature admin RBAC section markers for [`AdminRead`] / [`AdminWrite`] extractors.
        pub mod section {
            use super::AdminSection;
            $(
                pub struct $ty;
                impl AdminSection for $ty {
                    const NAME: &'static str = $name;
                }
            )*
        }
    };
}

define_admin_sections! {
    Dashboard => "dashboard",
    News => "news",
    Categories => "categories",
    NewsCategories => "news-categories",
    Rss => "rss",
    Pages => "pages",
    Homepage => "homepage",
    Banner => "banner",
    Announcement => "announcement",
    Logo => "logo",
    Nav => "nav",
    Sidebar => "sidebar",
    UserMenu => "user-menu",
    Footer => "footer",
    Privacy => "privacy",
    Media => "media",
    Shortcodes => "shortcodes",
    Maintenance => "maintenance",
    Projects => "projects",
    ProjectCategories => "project-categories",
    CommunityBuilders => "community-builders",
    Users => "users",
    Groups => "groups",
    UserGroups => "user-groups",
    Settings => "settings",
    Features => "features",
    Roles => "roles",
    AlteredJson => "altered-json",
    UniquesFormat => "uniques-format",
    EventsSettings => "events-settings",
    TournamentManage => "tournament-manage",
    TournamentSettings => "tournament-settings",
    TournamentRanking => "tournament-ranking",
    DeckVote => "deck-vote",
}

async fn load_managed_session(parts: &mut Parts, state: &Arc<HostState>) -> ManagedSession {
    let connect_info = OptionalConnectInfo::from_request_parts(parts, state)
        .await
        .unwrap_or_default();
    let slot = parts.extensions.get::<AdminSessionSlot>().cloned();
    let ctx = SessionContext::load(state, &parts.headers, connect_info, None).await;
    ManagedSession::new(Arc::clone(state), ctx, slot)
}

/// Extractor verifying admin panel access (`can_view_admin_panel()`) without requiring a specific section or DB.
pub struct AdminPanel {
    pub state: Arc<HostState>,
    pub ctx: ManagedSession,
}

impl AdminPanel {
    pub fn db(&self) -> Result<&Database, AppError> {
        require_db(&self.state)
    }
}

impl FromRequestParts<Arc<HostState>> for AdminPanel {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &Arc<HostState>,
    ) -> Result<Self, Self::Rejection> {
        let ctx = load_managed_session(parts, state).await;
        require_admin_panel(&ctx)?;
        Ok(Self {
            state: Arc::clone(state),
            ctx,
        })
    }
}

/// Extractor verifying admin panel access and `X-CSRF-Token`.
pub struct AdminPanelCsrf {
    pub state: Arc<HostState>,
    pub ctx: ManagedSession,
}

impl AdminPanelCsrf {
    pub fn db(&self) -> Result<&Database, AppError> {
        require_db(&self.state)
    }
}

impl FromRequestParts<Arc<HostState>> for AdminPanelCsrf {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &Arc<HostState>,
    ) -> Result<Self, Self::Rejection> {
        let ctx = load_managed_session(parts, state).await;
        require_admin_panel(&ctx)?;
        require_admin_csrf(&ctx, &parts.headers)?;
        Ok(Self {
            state: Arc::clone(state),
            ctx,
        })
    }
}

/// Extractor verifying read access to admin section `S` (DB optional).
pub struct AdminRead<S: AdminSection> {
    pub state: Arc<HostState>,
    pub ctx: ManagedSession,
    _section: PhantomData<fn() -> S>,
}

impl<S: AdminSection> AdminRead<S> {
    pub fn db(&self) -> Result<&Database, AppError> {
        require_db(&self.state)
    }
}

impl<S: AdminSection> FromRequestParts<Arc<HostState>> for AdminRead<S> {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &Arc<HostState>,
    ) -> Result<Self, Self::Rejection> {
        let ctx = load_managed_session(parts, state).await;
        require_section_read(&ctx, S::NAME)?;
        Ok(Self {
            state: Arc::clone(state),
            ctx,
            _section: PhantomData,
        })
    }
}

/// Extractor verifying read access to admin section `S` and requiring MySQL DB availability.
pub struct AdminReadDb<S: AdminSection> {
    pub state: Arc<HostState>,
    pub ctx: ManagedSession,
    _section: PhantomData<fn() -> S>,
}

impl<S: AdminSection> AdminReadDb<S> {
    pub fn db(&self) -> &Database {
        self.state.db.as_ref().expect("AdminReadDb verified db")
    }
}

impl<S: AdminSection> FromRequestParts<Arc<HostState>> for AdminReadDb<S> {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &Arc<HostState>,
    ) -> Result<Self, Self::Rejection> {
        let ctx = load_managed_session(parts, state).await;
        require_section_read(&ctx, S::NAME)?;
        require_db(state)?;
        Ok(Self {
            state: Arc::clone(state),
            ctx,
            _section: PhantomData,
        })
    }
}

/// Extractor verifying write capability `C` on admin section `S` and `X-CSRF-Token` (DB optional).
pub struct AdminWrite<S: AdminSection, C: WriteCap = cap::Edit> {
    pub state: Arc<HostState>,
    pub ctx: ManagedSession,
    _marker: PhantomData<fn() -> (S, C)>,
}

impl<S: AdminSection, C: WriteCap> AdminWrite<S, C> {
    pub fn db(&self) -> Result<&Database, AppError> {
        require_db(&self.state)
    }
}

impl<S: AdminSection, C: WriteCap> FromRequestParts<Arc<HostState>> for AdminWrite<S, C> {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &Arc<HostState>,
    ) -> Result<Self, Self::Rejection> {
        let ctx = load_managed_session(parts, state).await;
        require_section_write(&ctx, S::NAME, C::NAME)?;
        require_admin_csrf(&ctx, &parts.headers)?;
        Ok(Self {
            state: Arc::clone(state),
            ctx,
            _marker: PhantomData,
        })
    }
}

/// Extractor verifying write capability `C` on admin section `S`, `X-CSRF-Token`, and MySQL DB availability.
pub struct AdminWriteDb<S: AdminSection, C: WriteCap = cap::Edit> {
    pub state: Arc<HostState>,
    pub ctx: ManagedSession,
    _marker: PhantomData<fn() -> (S, C)>,
}

impl<S: AdminSection, C: WriteCap> AdminWriteDb<S, C> {
    pub fn db(&self) -> &Database {
        self.state.db.as_ref().expect("AdminWriteDb verified db")
    }
}

impl<S: AdminSection, C: WriteCap> FromRequestParts<Arc<HostState>> for AdminWriteDb<S, C> {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &Arc<HostState>,
    ) -> Result<Self, Self::Rejection> {
        let ctx = load_managed_session(parts, state).await;
        require_section_write(&ctx, S::NAME, C::NAME)?;
        require_admin_csrf(&ctx, &parts.headers)?;
        require_db(state)?;
        Ok(Self {
            state: Arc::clone(state),
            ctx,
            _marker: PhantomData,
        })
    }
}

// ---------------------------------------------------------------------------
// Standard Admin Response & Guard Helpers
// ---------------------------------------------------------------------------

/// Standard admin error response matching `docs/admin-api-contract.md` Section 1.3.
pub fn admin_error(status: StatusCode, error: &str, code: &str) -> AppError {
    AppError::coded(status, error, code)
}

/// Standard 400 validation error carrying a `details` list.
pub fn admin_validation_error(details: Vec<String>) -> AppError {
    AppError::validation(details)
}

/// Map an Axum `MultipartError` to `413 Payload Too Large` when the body limit is exceeded
/// or `400 Bad Request` on malformed multipart input.
pub fn multipart_error_to_admin(err: axum::extract::multipart::MultipartError) -> ApiError {
    if err.status() == StatusCode::PAYLOAD_TOO_LARGE {
        admin_error(
            StatusCode::PAYLOAD_TOO_LARGE,
            "Upload payload exceeds maximum allowed size.",
            "payload_too_large",
        )
    } else {
        admin_error(
            StatusCode::BAD_REQUEST,
            "Malformed multipart upload payload.",
            "malformed_multipart",
        )
    }
}

/// Apply standard no-store / nosniff security headers and commit session cookies.
pub async fn finish_admin_response(
    state: &HostState,
    ctx: SessionContext,
    mut resp: Response,
) -> Response {
    let headers = resp.headers_mut();
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    ctx.commit(state, headers).await;
    resp
}

/// Build a JSON `Response` with security headers and committed session cookies.
pub async fn admin_json(
    state: &HostState,
    ctx: SessionContext,
    status: StatusCode,
    payload: Value,
) -> Response {
    let resp = (status, Json(payload)).into_response();
    finish_admin_response(state, ctx, resp).await
}

/// Convert an `ApiError` into a committed admin `Response`.
pub async fn admin_err_resp(state: &HostState, ctx: SessionContext, err: ApiError) -> Response {
    finish_admin_response(state, ctx, err.into_response()).await
}

/// Guard verifying caller has real admin panel access (`canViewAdminPanel()`).
pub fn require_admin_panel(ctx: &SessionContext) -> Result<(), ApiError> {
    if ctx.admin.can_view_admin_panel() {
        return Ok(());
    }
    if ctx.is_logged_in() {
        Err(admin_error(
            StatusCode::FORBIDDEN,
            "Admin access required.",
            "admin_access_required",
        ))
    } else {
        Err(admin_error(
            StatusCode::UNAUTHORIZED,
            "Authentication required.",
            "unauthenticated",
        ))
    }
}

/// Guard verifying `X-CSRF-Token` on all mutating `/api/v1/admin/*` requests.
pub fn require_admin_csrf(ctx: &SessionContext, headers: &HeaderMap) -> Result<(), ApiError> {
    let token = headers.get("x-csrf-token").and_then(|v| v.to_str().ok());
    if ctx.data.csrf_valid(token) {
        Ok(())
    } else {
        Err(admin_error(
            StatusCode::FORBIDDEN,
            "Invalid CSRF token.",
            "csrf_invalid",
        ))
    }
}

/// Guard verifying read access to an admin section.
pub fn require_section_read(ctx: &SessionContext, section: &str) -> Result<(), ApiError> {
    require_admin_panel(ctx)?;
    if ctx.admin.has_section(section) {
        Ok(())
    } else {
        Err(admin_error(StatusCode::FORBIDDEN, "Forbidden.", "forbidden"))
    }
}

/// Guard verifying read access to at least one of `sections`.
pub fn require_any_section_read(ctx: &SessionContext, sections: &[&str]) -> Result<(), ApiError> {
    require_admin_panel(ctx)?;
    if sections.iter().any(|s| ctx.admin.has_section(s)) {
        Ok(())
    } else {
        Err(admin_error(StatusCode::FORBIDDEN, "Forbidden.", "forbidden"))
    }
}

/// Guard verifying a write capability (`create` | `edit` | `publish` | `delete`) on a section.
pub fn require_section_write(
    ctx: &SessionContext,
    section: &str,
    capability: &str,
) -> Result<(), ApiError> {
    require_admin_panel(ctx)?;
    let allowed = match capability {
        "create" => ctx.admin.can_create(section),
        "edit" => ctx.admin.can_edit(section),
        "publish" => ctx.admin.can_publish(section),
        "delete" => ctx.admin.can_delete(section),
        _ => false,
    };
    if allowed {
        Ok(())
    } else {
        Err(admin_error(StatusCode::FORBIDDEN, "Forbidden.", "forbidden"))
    }
}

/// Guard verifying `create` or `edit` capability on at least one of `sections`.
pub fn require_any_section_create_or_edit(
    ctx: &SessionContext,
    sections: &[&str],
) -> Result<(), ApiError> {
    require_admin_panel(ctx)?;
    if sections
        .iter()
        .any(|s| ctx.admin.can_create(s) || ctx.admin.can_edit(s))
    {
        Ok(())
    } else {
        Err(admin_error(StatusCode::FORBIDDEN, "Forbidden.", "forbidden"))
    }
}

/// True when caller is a real Super Admin NOT currently previewing a lower group.
pub fn is_true_super_admin(ctx: &SessionContext) -> bool {
    ctx.admin.is_super_admin && !ctx.admin.is_previewing
}

/// Guard requiring true Super Admin (non-previewing).
pub fn require_true_super_admin(ctx: &SessionContext) -> Result<(), ApiError> {
    require_admin_panel(ctx)?;
    if is_true_super_admin(ctx) {
        Ok(())
    } else {
        Err(admin_error(
            StatusCode::FORBIDDEN,
            "Super Admin access required.",
            "super_admin_required",
        ))
    }
}

/// Extract required MySQL database handle or return `503 db_unavailable`.
pub fn require_db(state: &HostState) -> Result<&Database, ApiError> {
    state.db.as_ref().ok_or_else(|| {
        admin_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "Database unavailable.",
            "db_unavailable",
        )
    })
}

/// Strictly decode a bounded JSON request body (rejects > 1 MiB with 413 and invalid JSON with 400).
pub fn parse_admin_json<T: DeserializeOwned>(body: &[u8]) -> Result<T, ApiError> {
    if body.len() > API_JSON_MAX_BODY {
        return Err(admin_error(
            StatusCode::PAYLOAD_TOO_LARGE,
            "Request body too large.",
            "body_too_large",
        ));
    }
    if body.is_empty() {
        return serde_json::from_value(Value::Object(Default::default())).map_err(|_| {
            admin_error(
                StatusCode::BAD_REQUEST,
                "Invalid JSON payload.",
                "invalid_json",
            )
        });
    }
    serde_json::from_slice(body).map_err(|_| {
        admin_error(
            StatusCode::BAD_REQUEST,
            "Invalid JSON payload.",
            "invalid_json",
        )
    })
}

/// Convert a SQLx error into a sanitized 500 admin error (never leaks SQL text).
pub fn db_err(err: sqlx::Error) -> AppError {
    AppError::admin_db_error(err)
}

// ---------------------------------------------------------------------------
// Shared Security & Validation Helpers (exact parity with security-helpers.php)
// ---------------------------------------------------------------------------

/// Clamp sort_order to MySQL SMALLINT range (`-32768..=32767`).
pub fn clamp_sort_order(v: i32) -> i32 {
    v.clamp(-32768, 32767)
}

/// Convert text into a clean ASCII lowercase hyphenated slug.
pub fn slugify(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut prev_dash = true;
    for ch in input.trim().chars() {
        let mapped = match ch {
            'À' | 'Á' | 'Â' | 'Ã' | 'Ä' | 'Å' | 'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' => Some('a'),
            'Ç' | 'ç' => Some('c'),
            'È' | 'É' | 'Ê' | 'Ë' | 'è' | 'é' | 'ê' | 'ë' => Some('e'),
            'Ì' | 'Í' | 'Î' | 'Ï' | 'ì' | 'í' | 'î' | 'ï' => Some('i'),
            'Ñ' | 'ñ' => Some('n'),
            'Ò' | 'Ó' | 'Ô' | 'Õ' | 'Ö' | 'Ø' | 'ò' | 'ó' | 'ô' | 'õ' | 'ö' | 'ø' => Some('o'),
            'Ù' | 'Ú' | 'Û' | 'Ü' | 'ù' | 'ú' | 'û' | 'ü' => Some('u'),
            'Ý' | 'ý' | 'ÿ' => Some('y'),
            c if c.is_ascii_alphanumeric() => Some(c.to_ascii_lowercase()),
            _ => None,
        };
        if let Some(c) = mapped {
            out.push(c);
            prev_dash = false;
        } else if !prev_dash {
            out.push('-');
            prev_dash = true;
        }
    }
    out.trim_matches('-').to_string()
}

/// True iff `raw` is a valid `http://` or `https://` URL with non-empty host and no control chars.
pub fn is_safe_http_url(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed
            .bytes()
            .any(|b| b <= 0x1f || b == 0x7f || b == b'\\')
    {
        return false;
    }
    let Ok(parsed) = Url::parse(trimmed) else {
        return false;
    };
    let scheme = parsed.scheme().to_ascii_lowercase();
    (scheme == "http" || scheme == "https")
        && parsed.host_str().is_some_and(|h| !h.is_empty())
}

/// Validate a URL matching PHP `adminIsSafeUrl($url, $allowRelative, $allowHash, $allowMailto)`.
pub fn is_safe_url(raw: &str, allow_relative: bool, allow_hash: bool, allow_mailto: bool) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed
            .bytes()
            .any(|b| b <= 0x1f || b == 0x7f || b == b'\\')
    {
        return false;
    }
    if allow_hash && trimmed == "#" {
        return true;
    }
    if allow_relative && trimmed.starts_with('/') && !trimmed.starts_with("//") {
        return true;
    }
    if allow_mailto && trimmed.to_ascii_lowercase().starts_with("mailto:") {
        let addr = trimmed[7..].trim();
        return !addr.is_empty() && !addr.bytes().any(|b| b.is_ascii_whitespace());
    }
    is_safe_http_url(trimmed)
}

/// Compare two `UserGroup` definitions: true iff `target` holds any capability or section
/// that `caller` does NOT hold (anti-privilege-escalation check matching PHP `adminGroupExceedsCaller`).
pub fn group_exceeds_caller(target: &UserGroup, caller: &UserGroup) -> bool {
    let cap_exceeds = (target.can_access_admin && !caller.can_access_admin)
        || (target.can_create && !caller.can_create)
        || (target.can_edit && !caller.can_edit)
        || (target.can_publish && !caller.can_publish)
        || (target.can_delete && !caller.can_delete)
        || (target.can_readonly_all && !caller.can_readonly_all)
        || (target.can_preview && !caller.can_preview);
    if cap_exceeds {
        return true;
    }
    target
        .sections
        .iter()
        .any(|s| !caller.sections.iter().any(|cs| cs == s))
}
