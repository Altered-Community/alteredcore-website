pub mod community;
pub mod content;

use std::collections::HashMap;
use std::sync::{Arc, OnceLock};

use axum::extract::{OriginalUri, Path, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{any, get, post};
use axum::{Json, Router};
use chrono::{DateTime, Datelike, NaiveDateTime, TimeZone, Utc};
use content_html::{FeatureLinkPolicy, ShortcodeContext, raw_url_encode};
use integrations::rss::{RssFieldMapping, RssFetcher, compute_failed_backoff_minutes};
use regex::Regex;
use serde_json::{Value, json};
use sqlx::Row;
use tracing::warn;

use crate::api::{API_JSON_MAX_BODY, decode_json_body};
use crate::auth::extractors::{OptionalConnectInfo, SessionContext};
use crate::auth::keycloak::extract_csrf_from_body_or_header;
use crate::auth::session::SessionData;
use crate::db::Database;
use crate::error::ApiError;
use crate::policy::features::FeaturePolicy;
use crate::policy::maintenance::is_maintenance_enabled;
use crate::state::HostState;
use crate::web::spa::build_site_bootstrap_payload;

pub fn router() -> Router<Arc<HostState>> {
    Router::new()
        .route("/api/v1/site/bootstrap", get(handle_bootstrap))
        .route("/api/v1/site/lang", post(handle_lang))
        .route("/api/v1/site/{endpoint}", any(handle_site_dispatch))
}

/// `GET /api/v1/site/bootstrap` — exact parity with `api/v1/site/bootstrap.php`.
async fn handle_bootstrap(
    State(state): State<Arc<HostState>>,
    headers: HeaderMap,
    connect_info: OptionalConnectInfo,
) -> Response {
    let mut ctx = SessionContext::load(&state, &headers, connect_info, None).await;
    let payload = build_site_bootstrap_payload(&state, &mut ctx, false, false).await;
    let mut resp = (StatusCode::OK, Json(payload)).into_response();
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    ctx.commit(&state, resp.headers_mut()).await;
    resp
}

/// `POST /api/v1/site/lang` — exact parity with `api/v1/site/lang.php`.
async fn handle_lang(
    State(state): State<Arc<HostState>>,
    headers: HeaderMap,
    connect_info: OptionalConnectInfo,
    body: axum::body::Bytes,
) -> Response {
    let mut ctx = SessionContext::load(&state, &headers, connect_info, None).await;
    let csrf = extract_csrf_from_body_or_header(&headers, &body);
    if !ctx.data.csrf_valid(csrf.as_deref()) {
        let mut resp = ApiError::forbidden("csrf").into_response();
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    }

    let json_body = match decode_json_body(&body, API_JSON_MAX_BODY) {
        Ok(v) => v,
        Err(err) => {
            let mut resp = err.into_response();
            ctx.commit(&state, resp.headers_mut()).await;
            return resp;
        }
    };
    let lang = json_body.get("lang").and_then(Value::as_str).unwrap_or("");
    if !matches!(lang, "en" | "fr" | "es" | "it" | "de") {
        let mut resp = ApiError::bad_request("Unsupported language").into_response();
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    }

    ctx.data.lang = Some(lang.to_string());
    ctx.lang = lang.to_string();
    ctx.dirty = true;

    let user_id = ctx.user_id();
    if user_id > 0
        && let Some(ref db) = state.db
    {
        let sql = db.q("UPDATE {users} SET lang_pref = ? WHERE id = ?");
        if let Err(err) = sqlx::query(&sql)
            .bind(lang)
            .bind(user_id)
            .execute(db.pool())
            .await
        {
            warn!(user_id, error = %err, "update user lang_pref failed");
        }
    }

    let mut resp = (
        StatusCode::OK,
        Json(json!({
            "ok": true,
            "lang": lang,
            "uiLang": ctx.ui_lang(),
        })),
    )
        .into_response();
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    ctx.commit(&state, resp.headers_mut()).await;
    resp
}

/// Dispatcher for `/api/v1/site/{endpoint}` enforcing maintenance mode, HTTP method,
/// CSRF on writes, and auth guards matching `api/v1/site/_router.php`.
async fn handle_site_dispatch(
    State(state): State<Arc<HostState>>,
    Path(endpoint): Path<String>,
    OriginalUri(uri): OriginalUri,
    method: Method,
    headers: HeaderMap,
    connect_info: OptionalConnectInfo,
    body: axum::body::Bytes,
) -> Response {
    struct SiteRouteSpec {
        methods: &'static [Method],
        requires_user: bool,
    }

    let spec = match endpoint.as_str() {
        "home" | "news" | "news-detail" | "page" => SiteRouteSpec {
            methods: &[Method::GET],
            requires_user: false,
        },
        "projects" => SiteRouteSpec {
            methods: &[Method::GET, Method::POST],
            requires_user: false,
        },
        "newsletter" => SiteRouteSpec {
            methods: &[Method::POST],
            requires_user: false,
        },
        "account" | "feedback" => SiteRouteSpec {
            methods: &[Method::GET, Method::POST],
            requires_user: true,
        },
        _ => return ApiError::not_found("Site API endpoint not found").into_response(),
    };

    let query = parse_query_map(uri.query());
    let ctx = SessionContext::load(
        &state,
        &headers,
        connect_info,
        query.get("lang").map(String::as_str),
    )
    .await;
    let settings = state.settings.all().await;
    if is_maintenance_enabled(&settings) && !ctx.admin.can_view_admin_panel_effective() {
        let mut resp = ApiError::maintenance().into_response();
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    }

    if !spec.methods.contains(&method) {
        let allow = spec
            .methods
            .iter()
            .map(Method::as_str)
            .collect::<Vec<_>>()
            .join(", ");
        let mut resp = ApiError::method_not_allowed(&allow).into_response();
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    }

    if !matches!(method, Method::GET | Method::HEAD | Method::OPTIONS) {
        let csrf = extract_csrf_from_body_or_header(&headers, &body);
        if !ctx.data.csrf_valid(csrf.as_deref()) {
            let mut resp = ApiError::forbidden("csrf").into_response();
            ctx.commit(&state, resp.headers_mut()).await;
            return resp;
        }
    }

    if spec.requires_user && !ctx.is_logged_in() {
        let mut resp = ApiError::unauthenticated(true).into_response();
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    }

    match endpoint.as_str() {
        "home" => content::handle_home(&state, ctx, &settings).await,
        "news" => content::handle_news(&state, ctx, &settings, &query).await,
        "news-detail" => content::handle_news_detail(&state, ctx, &settings, &query).await,
        "page" => content::handle_page(&state, ctx, &settings, &query).await,
        "projects" => community::handle_projects(&state, ctx, &method, &headers, &query, &body).await,
        "newsletter" => community::handle_newsletter(&state, ctx, &headers, &body).await,
        "feedback" => community::handle_feedback(&state, ctx, &settings, &method, &headers, &body).await,
        "account" => community::handle_account(&state, ctx, &method, &headers, &query, &body).await,
        _ => ApiError::not_found("Site API endpoint not found").into_response(),
    }
}

/// Parse URL query string into a simple key -> first value map.
pub(crate) fn parse_query_map(raw_query: Option<&str>) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Some(q) = raw_query else {
        return map;
    };
    for (k, v) in url::form_urlencoded::parse(q.as_bytes()) {
        map.entry(k.into_owned()).or_insert_with(|| v.into_owned());
    }
    map
}

/// Read JSON object body or `application/x-www-form-urlencoded` form into a `serde_json::Map`.
/// Empty or whitespace-only bodies return an empty object; malformed JSON or non-object JSON
/// payloads are rejected with `400 Bad Request`.
pub(crate) fn read_input_object(
    headers: &HeaderMap,
    body: &[u8],
) -> Result<serde_json::Map<String, Value>, ApiError> {
    if body.iter().all(|b| b.is_ascii_whitespace()) {
        return Ok(serde_json::Map::new());
    }
    let ct = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    let mime = ct.split(';').next().unwrap_or("").trim();
    if mime == "application/x-www-form-urlencoded" {
        let mut map = serde_json::Map::new();
        for (k, v) in url::form_urlencoded::parse(body) {
            map.insert(k.into_owned(), Value::String(v.into_owned()));
        }
        return Ok(map);
    }
    let is_json_ct = mime == "application/json"
        || (mime.starts_with("application/") && mime.ends_with("+json"));
    let first_non_ws = body.iter().copied().find(|b| !b.is_ascii_whitespace());
    if is_json_ct || matches!(first_non_ws, Some(b'{' | b'[' | b'"')) {
        return match serde_json::from_slice::<Value>(body) {
            Ok(Value::Object(obj)) => Ok(obj),
            _ => Err(ApiError::bad_request("invalid_json")),
        };
    }
    if body.contains(&b'=') {
        let mut map = serde_json::Map::new();
        for (k, v) in url::form_urlencoded::parse(body) {
            map.insert(k.into_owned(), Value::String(v.into_owned()));
        }
        return Ok(map);
    }
    Err(ApiError::bad_request("invalid_json"))
}

/// Safely coerce a scalar JSON value to String (arrays/objects/null -> default), matching `spaSiteStr()`.
pub(crate) fn site_str(val: Option<&Value>, default: &str) -> String {
    match val {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::Bool(b)) => if *b { "1".to_string() } else { String::new() },
        _ => default.to_string(),
    }
}

pub(crate) fn site_truthy(val: Option<&Value>) -> bool {
    match val {
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_i64().unwrap_or(0) != 0,
        Some(Value::String(s)) => {
            let t = s.trim();
            !t.is_empty() && t != "0" && !t.eq_ignore_ascii_case("false")
        }
        _ => false,
    }
}

pub(crate) fn cooldown_remaining(data: &SessionData, bucket: &str, window_secs: i64, now: i64) -> i64 {
    if window_secs <= 0 {
        return 0;
    }
    let last_at = data.rate_limits.get(bucket).copied().unwrap_or(0);
    if last_at <= 0 {
        return 0;
    }
    let elapsed = now - last_at;
    if elapsed >= 0 && elapsed < window_secs {
        window_secs - elapsed
    } else {
        0
    }
}

pub(crate) fn mark_cooldown(data: &mut SessionData, bucket: &str, now: i64) {
    data.rate_limits.insert(bucket.to_string(), now);
}

/// Mask an email address matching `design-system/php/ui.php::dsMaskEmail()`.
pub fn mask_email(email: &str) -> String {
    let Some(at) = email.rfind('@') else {
        return "•••".to_string();
    };
    if at == 0 || at >= email.len() - 1 {
        return "•••".to_string();
    }
    let first = email.chars().next().map(|c| c.to_string()).unwrap_or_default();
    format!("{first}•••{}", &email[at..])
}

/// Validate an http/https URL matching `$isHttpUrl` in `api/v1/site/projects.php`.
pub(crate) fn is_http_url(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return false;
    }
    let Ok(parsed) = url::Url::parse(trimmed) else {
        return false;
    };
    matches!(parsed.scheme(), "http" | "https") && parsed.host_str().is_some()
}

/// Resolve `{lang}` / `{LANG}` / `{langfull}` / `{LANGFULL}` placeholders in URLs (`resolveUrlLang`).
pub(crate) fn resolve_url_lang(url: &str, lang: &str) -> String {
    let full = match lang {
        "fr" => "fr-fr",
        "es" => "es-es",
        "it" => "it-it",
        "de" => "de-de",
        _ => "en-us",
    };
    url.replace("{lang}", lang)
        .replace("{LANG}", &lang.to_ascii_uppercase())
        .replace("{langfull}", full)
        .replace("{LANGFULL}", &full.to_ascii_uppercase())
}

/// Build an asset URL relative to `BASE_URL` (matching `assetUrl()`).
pub fn asset_url(base_url: &str, path: &str) -> String {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        return trimmed.to_string();
    }
    let clean = trimmed.trim_start_matches('/');
    if base_url.is_empty() {
        format!("/{clean}")
    } else {
        format!("{}/{clean}", base_url.trim_end_matches('/'))
    }
}

pub(crate) fn news_url(base_url: &str, id: i64, slug: &str) -> String {
    if !slug.is_empty() {
        let enc = raw_url_encode(slug);
        format!("{base_url}/pages/news-detail?slug={enc}")
    } else {
        format!("{base_url}/pages/news-detail?id={id}")
    }
}

/// Extract YouTube 11-char video ID and return the muted autoplay loop embed URL (`youtubeEmbedUrl`).
pub(crate) fn youtube_embed_url(url: &str) -> Option<String> {
    let id = content_html::youtube_video_id(url)?;
    Some(format!(
        "https://www.youtube.com/embed/{id}?autoplay=1&mute=1&controls=0&loop=1&playlist={id}&rel=0&modestbranding=1"
    ))
}

/// Parse MySQL datetime or RFC 3339 timestamp into `DateTime<Utc>`.
pub(crate) fn parse_mysql_datetime(raw: &str) -> Option<DateTime<Utc>> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    DateTime::parse_from_rfc3339(trimmed)
        .map(|d| d.with_timezone(&Utc))
        .ok()
        .or_else(|| {
            NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%d %H:%M:%S")
                .ok()
                .map(|n| Utc.from_utc_datetime(&n))
        })
        .or_else(|| {
            chrono::NaiveDate::parse_from_str(trimmed, "%Y-%m-%d")
                .ok()
                .and_then(|d| d.and_hms_opt(0, 0, 0))
                .map(|n| Utc.from_utc_datetime(&n))
        })
}

/// Localized human date formatting matching `includes/functions.php::formatDate()`.
pub(crate) fn format_date_localized(raw: &str, lang: &str) -> String {
    let Some(dt) = parse_mysql_datetime(raw) else {
        return String::new();
    };
    let day = dt.day();
    let month_idx = (dt.month().saturating_sub(1) as usize).min(11);
    let year = dt.year();
    match lang {
        "fr" => {
            const MONTHS: [&str; 12] = [
                "janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août",
                "septembre", "octobre", "novembre", "décembre",
            ];
            format!("{day} {} {year}", MONTHS[month_idx])
        }
        "es" => {
            const MONTHS: [&str; 12] = [
                "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto",
                "septiembre", "octubre", "noviembre", "diciembre",
            ];
            format!("{day} de {} de {year}", MONTHS[month_idx])
        }
        "it" => {
            const MONTHS: [&str; 12] = [
                "gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto",
                "settembre", "ottobre", "novembre", "dicembre",
            ];
            format!("{day} {} {year}", MONTHS[month_idx])
        }
        "de" => {
            const MONTHS: [&str; 12] = [
                "Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August",
                "September", "Oktober", "November", "Dezember",
            ];
            format!("{day}. {} {year}", MONTHS[month_idx])
        }
        _ => {
            const MONTHS: [&str; 12] = [
                "January", "February", "March", "April", "May", "June", "July", "August",
                "September", "October", "November", "December",
            ];
            format!("{} {day}, {year}", MONTHS[month_idx])
        }
    }
}

/// Case-, accent-, and ligature-folded text search normalization matching `includes/text-search.php`
/// (ICU Transliterator) and Angular `fold-to-ascii`.
pub fn normalize_search_text(text: &str) -> String {
    let s = text.trim();
    if s.is_empty() {
        return String::new();
    }
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        match ch {
            'Æ' | 'æ' => out.push_str("ae"),
            'Œ' | 'œ' => out.push_str("oe"),
            'ß' | 'ẞ' => out.push_str("ss"),
            'Þ' | 'þ' => out.push_str("th"),
            'Ĳ' | 'ĳ' => out.push_str("ij"),
            '’' | '‘' | 'ʼ' | '′' => out.push('\''),
            '“' | '”' | '″' => out.push('"'),
            'À' | 'Á' | 'Â' | 'Ã' | 'Ä' | 'Å' | 'Ā' | 'Ă' | 'Ą' | 'à' | 'á' | 'â' | 'ã' | 'ä'
            | 'å' | 'ā' | 'ă' | 'ą' => out.push('a'),
            'Ç' | 'Ć' | 'Ĉ' | 'Ċ' | 'Č' | 'ç' | 'ć' | 'ĉ' | 'ċ' | 'č' => out.push('c'),
            'Ð' | 'Ď' | 'Đ' | 'ð' | 'ď' | 'đ' => out.push('d'),
            'È' | 'É' | 'Ê' | 'Ë' | 'Ē' | 'Ĕ' | 'Ė' | 'Ę' | 'Ě' | 'è' | 'é' | 'ê' | 'ë'
            | 'ē' | 'ĕ' | 'ė' | 'ę' | 'ě' => out.push('e'),
            'Ĝ' | 'Ğ' | 'Ġ' | 'Ģ' | 'ĝ' | 'ğ' | 'ġ' | 'ģ' => out.push('g'),
            'Ĥ' | 'Ħ' | 'ĥ' | 'ħ' => out.push('h'),
            'Ì' | 'Í' | 'Î' | 'Ï' | 'Ĩ' | 'Ī' | 'Ĭ' | 'Į' | 'İ' | 'ı' | 'ì' | 'í' | 'î' | 'ï'
            | 'ĩ' | 'ī' | 'ĭ' | 'į' => out.push('i'),
            'Ĵ' | 'ĵ' => out.push('j'),
            'Ķ' | 'ķ' | 'ĸ' => out.push('k'),
            'Ĺ' | 'Ļ' | 'Ľ' | 'Ŀ' | 'Ł' | 'ĺ' | 'ļ' | 'ľ' | 'ŀ' | 'ł' => out.push('l'),
            'Ñ' | 'Ń' | 'Ņ' | 'Ň' | 'ŉ' | 'ñ' | 'ń' | 'ņ' | 'ň' => out.push('n'),
            'Ò' | 'Ó' | 'Ô' | 'Õ' | 'Ö' | 'Ø' | 'Ō' | 'Ŏ' | 'Ő' | 'ò' | 'ó' | 'ô' | 'õ' | 'ö'
            | 'ø' | 'ō' | 'ŏ' | 'ő' => out.push('o'),
            'Ŕ' | 'Ŗ' | 'Ř' | 'ŕ' | 'ŗ' | 'ř' => out.push('r'),
            'Ś' | 'Ŝ' | 'Ş' | 'Š' | 'ś' | 'ŝ' | 'ş' | 'š' => out.push('s'),
            'Ţ' | 'Ť' | 'Ŧ' | 'ţ' | 'ť' | 'ŧ' => out.push('t'),
            'Ù' | 'Ú' | 'Û' | 'Ü' | 'Ũ' | 'Ū' | 'Ŭ' | 'Ů' | 'Ű' | 'Ų' | 'ù' | 'ú' | 'û' | 'ü'
            | 'ũ' | 'ū' | 'ŭ' | 'ů' | 'ű' | 'ų' => out.push('u'),
            'Ŵ' | 'ŵ' => out.push('w'),
            'Ý' | 'Ŷ' | 'Ÿ' | 'ý' | 'ŷ' | 'ÿ' => out.push('y'),
            'Ź' | 'Ż' | 'Ž' | 'ź' | 'ż' | 'ž' => out.push('z'),
            // Strip Unicode combining diacritical marks (Mn range 0x0300..=0x036F)
            '\u{0300}'..='\u{036F}' => {}
            other => {
                for lc in other.to_lowercase() {
                    out.push(lc);
                }
            }
        }
    }
    out
}

/// Returns `true` when every whitespace-separated term in `query` appears in `haystack`
/// after case and accent folding (`acSearchMatches`).
pub fn search_matches(haystack: &str, query: &str) -> bool {
    let q = normalize_search_text(query);
    if q.is_empty() {
        return true;
    }
    let h = normalize_search_text(haystack);
    if h.is_empty() {
        return false;
    }
    q.split_whitespace().all(|term| h.contains(term))
}

struct PolicyLinkAdapter<'a>(&'a FeaturePolicy);

impl FeatureLinkPolicy for PolicyLinkAdapter<'_> {
    fn is_url_blocked(&self, url: &str) -> bool {
        self.0.is_url_blocked(url)
    }

    fn is_feature_enabled(&self, feature_id: &str) -> bool {
        self.0.is_feature_active(feature_id)
    }
}

/// Render shortcodes and strip disabled-feature HTML links using `content-html` + `FeaturePolicy`.
pub fn render_rich_shortcodes(
    state: &HostState,
    policy: &FeaturePolicy,
    lang: &str,
    html: &str,
) -> String {
    if html.is_empty() {
        return String::new();
    }
    let registry = state.cached_shortcode_registry();
    let cdn = state.config.services.public_cdn();
    let adapter = PolicyLinkAdapter(policy);
    let ctx = ShortcodeContext::new(&state.config.base_url, &cdn, lang).with_policy(&adapter);
    registry.render(html, &ctx)
}

/// Parse comma/newline-separated author or translator names (`newsPeople`).
pub(crate) fn parse_people_list(raw: Option<&str>) -> Vec<String> {
    let Some(s) = raw else {
        return Vec::new();
    };
    let trimmed = s.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }
    if trimmed.starts_with('[')
        && let Ok(arr) = serde_json::from_str::<Vec<String>>(trimmed)
    {
        return arr
            .into_iter()
            .map(|p| p.trim().to_string())
            .filter(|p| !p.is_empty())
            .collect();
    }
    trimmed
        .split([',', '\n', ';'])
        .map(|p| p.trim().to_string())
        .filter(|p| !p.is_empty())
        .collect()
}

/// Format list of people ("A", "A & B", "A, B & C", localized `et` / `&`), matching `formatPeopleList`.
pub(crate) fn format_people_list(people: &[String], ui_lang: &str) -> String {
    match people.len() {
        0 => String::new(),
        1 => people[0].clone(),
        2 => {
            let conj = if ui_lang == "fr" { " et " } else { " & " };
            format!("{}{conj}{}", people[0], people[1])
        }
        n => {
            let conj = if ui_lang == "fr" { " et " } else { " & " };
            format!("{}{conj}{}", people[..n - 1].join(", "), people[n - 1])
        }
    }
}

/// Shared RSS refresh parameters for both background stale-feed refresh and admin manual refresh.
pub(crate) struct RssRefreshTarget {
    pub feed_id: i64,
    pub url: String,
    pub url_fr: Option<String>,
    pub refresh_minutes: u16,
    pub mapping: RssFieldMapping,
}

/// Refresh a single RSS feed into `{rss_cache}`, cleaning stale `lang = ''` entries when a
/// dedicated French feed URL (`url_fr`) is configured, and updating `last_fetched_at` (with
/// failure backoff on outage). Returns `Ok(true)` if at least one target fetched cleanly.
pub(crate) async fn refresh_rss_feed(
    db: &Database,
    fetcher: &RssFetcher,
    target: &RssRefreshTarget,
) -> Result<bool, sqlx::Error> {
    if target.url_fr.is_some() {
        let del = db.q("DELETE FROM {rss_cache} WHERE feed_id = ? AND lang = ''");
        sqlx::query(&del)
            .bind(target.feed_id)
            .execute(db.pool())
            .await?;
    }

    let targets: Vec<(&str, &str)> = match target.url_fr.as_deref() {
        Some(fr_url) => vec![("en", target.url.as_str()), ("fr", fr_url)],
        None => vec![("", target.url.as_str())],
    };

    let upsert_sql = db.q(
        "INSERT INTO {rss_cache} (feed_id, lang, guid, guid_hash, title, link, description, image, published_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) \
         ON DUPLICATE KEY UPDATE \
           title = VALUES(title), link = VALUES(link), \
           description = VALUES(description), image = VALUES(image), \
           published_at = VALUES(published_at), fetched_at = NOW()",
    );

    let mut any_ok = false;
    let now = Utc::now();
    for (lang_tag, target_url) in targets {
        match fetcher.fetch_and_parse(target_url, &target.mapping, now).await {
            Ok(items) => {
                for item in items {
                    sqlx::query(&upsert_sql)
                        .bind(target.feed_id)
                        .bind(lang_tag)
                        .bind(&item.guid)
                        .bind(&item.guid_hash)
                        .bind(&item.title)
                        .bind(&item.link)
                        .bind(&item.description)
                        .bind(&item.image)
                        .bind(&item.published_at_mysql)
                        .execute(db.pool())
                        .await?;
                }
                any_ok = true;
            }
            Err(err) => {
                warn!(feed_id = target.feed_id, lang = lang_tag, error = %err, "RSS feed refresh failed");
            }
        }
    }

    if any_ok {
        let upd = db.q("UPDATE {rss_feeds} SET last_fetched_at = NOW() WHERE id = ?");
        sqlx::query(&upd)
            .bind(target.feed_id)
            .execute(db.pool())
            .await?;
    } else {
        let backoff = compute_failed_backoff_minutes(target.refresh_minutes);
        let upd = db.q(
            "UPDATE {rss_feeds} SET last_fetched_at = DATE_SUB(NOW(), INTERVAL ? MINUTE) WHERE id = ?",
        );
        sqlx::query(&upd)
            .bind(i32::from(backoff))
            .bind(target.feed_id)
            .execute(db.pool())
            .await?;
    }
    Ok(any_ok)
}

/// Spawn a non-blocking singleflight background refresh for any stale visible RSS feeds
/// (matching `spaReplyAndRefreshRss()` + `fetchRssFeed()`).
pub fn spawn_rss_background_refresh(state: &Arc<HostState>) {
    let Some(db) = state.db.clone() else {
        return;
    };
    let fetcher = Arc::clone(&state.rss_fetcher);
    let lock = Arc::clone(&state.rss_refresh_lock);
    tokio::spawn(async move {
        let Ok(_guard) = lock.try_lock() else {
            return;
        };
        let stale_sql = db.q(
            "SELECT id, url, url_fr, refresh_minutes, map_title, map_link, map_description, map_image, map_date \
             FROM {rss_feeds} \
             WHERE is_visible = 1 \
               AND (last_fetched_at IS NULL OR last_fetched_at <= DATE_SUB(NOW(), INTERVAL GREATEST(1, refresh_minutes) MINUTE))",
        );
        let rows = match sqlx::query(&stale_sql).fetch_all(db.pool()).await {
            Ok(r) => r,
            Err(err) => {
                warn!(error = %err, "query stale RSS feeds failed");
                return;
            }
        };
        for row in rows {
            let feed_id: i64 = row
                .try_get::<i64, _>("id")
                .or_else(|_| row.try_get::<i32, _>("id").map(i64::from))
                .unwrap_or(0);
            if feed_id <= 0 {
                continue;
            }
            let url: String = row.try_get("url").unwrap_or_default();
            let url_fr: Option<String> = row
                .try_get::<Option<String>, _>("url_fr")
                .ok()
                .flatten()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            let refresh_minutes: u16 = row
                .try_get::<u16, _>("refresh_minutes")
                .or_else(|_| row.try_get::<i32, _>("refresh_minutes").map(|v| v.max(1) as u16))
                .unwrap_or(60);
            let mapping = RssFieldMapping {
                map_title: row.try_get("map_title").unwrap_or_else(|_| "title".into()),
                map_link: row.try_get("map_link").unwrap_or_else(|_| "link".into()),
                map_description: row
                    .try_get("map_description")
                    .unwrap_or_else(|_| "description".into()),
                map_image: row.try_get("map_image").unwrap_or_default(),
                map_date: row.try_get("map_date").unwrap_or_else(|_| "pubDate".into()),
            };
            let target = RssRefreshTarget {
                feed_id,
                url,
                url_fr,
                refresh_minutes,
                mapping,
            };
            if let Err(err) = refresh_rss_feed(&db, &fetcher, &target).await {
                warn!(feed_id, error = %err, "background RSS DB write failed");
            }
        }
    });
}

/// Mask private contact information on public project rows (`$maskSubmittedBy`).
pub(crate) fn mask_project_submitted_by(value: &str, source: &str) -> String {
    let trimmed = value.trim();
    if source.eq_ignore_ascii_case("user") || trimmed.is_empty() {
        return String::new();
    }
    static DISCORD_TAG_RE: OnceLock<Regex> = OnceLock::new();
    static URL_RE: OnceLock<Regex> = OnceLock::new();
    static CONTACT_LABEL_RE: OnceLock<Regex> = OnceLock::new();

    let discord_re = DISCORD_TAG_RE.get_or_init(|| Regex::new(r"#\d{4}\b").unwrap());
    let url_re =
        URL_RE.get_or_init(|| Regex::new(r"(?i)(?:https?://|www\.|t\.me/|discord\.gg/)").unwrap());
    let contact_re = CONTACT_LABEL_RE.get_or_init(|| {
        Regex::new(r"(?i)\b(?:discord|telegram|whatsapp|e-?mail|mail|tel|phone|contact)\s*[:\-]")
            .unwrap()
    });

    if trimmed.contains('@')
        || discord_re.is_match(trimmed)
        || url_re.is_match(trimmed)
        || contact_re.is_match(trimmed)
    {
        return String::new();
    }
    let digit_count = trimmed.bytes().filter(u8::is_ascii_digit).count();
    if digit_count >= 6 {
        return String::new();
    }
    trimmed.to_string()
}

pub(crate) async fn json_ok_with_session(
    state: &HostState,
    ctx: SessionContext,
    status: StatusCode,
    payload: Value,
) -> Response {
    let mut resp = (status, Json(payload)).into_response();
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    ctx.commit(state, resp.headers_mut()).await;
    resp
}

#[cfg(test)]
mod tests {
    use super::{normalize_search_text, search_matches};

    #[test]
    fn normalize_search_text_folds_accents_ligatures_and_latin_ext_a() {
        assert_eq!(normalize_search_text("  Œuvre Æther Straße  "), "oeuvre aether strasse");
        assert_eq!(normalize_search_text("Łódź Čapek Şahin Őrök"), "lodz capek sahin orok");
        assert_eq!(normalize_search_text("Été\u{0301} d’Altered"), "ete d'altered");
        assert!(search_matches("L’Œuvre d’Ésmeralda — Łódź", "oeuvre esmeralda lodz"));
        assert!(!search_matches("L’Œuvre d’Ésmeralda", "bravos"));
    }
}
