pub mod card_referential;
pub mod cards;
pub mod deck_vote;
pub mod events;
pub mod ownership;
pub mod tournaments;

use std::collections::HashMap;
use std::sync::Arc;

use axum::Router;
use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, FromRequest, Multipart, OriginalUri, Path, Request, State};
use axum::http::{HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::any;
use serde_json::{Value, json};

use crate::auth::extractors::{OptionalConnectInfo, SessionContext};
use crate::auth::keycloak::{self, extract_csrf_from_body_or_header};
use crate::auth::session::unix_now;
use crate::error::ApiError;
use crate::policy::maintenance::is_maintenance_enabled;
use crate::state::HostState;

/// Maximum request body limit on the feature API router (25 MiB to accommodate
/// `card-referential/upload-images` & `upload-logo` multipart uploads; non-multipart
/// handlers enforce their own stricter 64 KiB / 1 MiB caps).
const FEATURE_ROUTER_MAX_BODY: usize = 25 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FeatureAuthLevel {
    None,
    User,
    Admin,
}

#[derive(Debug, Clone, Copy)]
pub struct FeatureEndpointSpec {
    pub domain: &'static str,
    pub canonical_endpoint: &'static str,
    pub methods: &'static [Method],
    pub auth: FeatureAuthLevel,
    pub service: Option<&'static str>,
    pub requires_features: &'static [&'static str],
    /// When `true`, handler performs its own multipart/granular CSRF validation (still
    /// enforces `X-CSRF-Token` or multipart `csrf_token` field before mutating anything).
    pub custom_csrf: bool,
    pub no_store: bool,
}

pub fn router() -> Router<Arc<HostState>> {
    Router::new()
        .route("/api/{domain}/{endpoint}", any(handle_feature_api))
        .route("/papi/{domain}/{endpoint}", any(handle_feature_api))
        .layer(DefaultBodyLimit::max(FEATURE_ROUTER_MAX_BODY))
}

/// Normalize legacy plugin domain names and look up the declarative contract (`includes/api.php`).
pub fn find_feature_endpoint(raw_domain: &str, endpoint: &str) -> Option<FeatureEndpointSpec> {
    let domain = match raw_domain {
        "core-altered-cards" => "cards",
        "reunion-events" => "events",
        "deck-contest-vote" => "deck-vote",
        "tournament-reports" => "tournaments",
        other => other,
    };

    Some(match (domain, endpoint) {
        ("cards", "collection-search") => FeatureEndpointSpec {
            domain: "cards",
            canonical_endpoint: "collection-search",
            methods: &[Method::GET],
            auth: FeatureAuthLevel::User,
            service: Some("collection"),
            requires_features: &[],
            custom_csrf: false,
            no_store: true,
        },
        ("cards", "ownership-search") => FeatureEndpointSpec {
            domain: "cards",
            canonical_endpoint: "ownership-search",
            methods: &[Method::GET],
            auth: FeatureAuthLevel::User,
            service: Some("ownership"),
            requires_features: &["ownership"],
            custom_csrf: false,
            no_store: true,
        },
        ("cards", "favorites-search") => FeatureEndpointSpec {
            domain: "cards",
            canonical_endpoint: "favorites-search",
            methods: &[Method::GET],
            auth: FeatureAuthLevel::User,
            service: None,
            requires_features: &[],
            custom_csrf: false,
            no_store: true,
        },
        ("cards", "favorites-toggle") => FeatureEndpointSpec {
            domain: "cards",
            canonical_endpoint: "favorites-toggle",
            methods: &[Method::POST],
            auth: FeatureAuthLevel::User,
            service: None,
            requires_features: &[],
            custom_csrf: false,
            no_store: true,
        },
        ("cards", "deck-image") => FeatureEndpointSpec {
            domain: "cards",
            canonical_endpoint: "deck-image",
            methods: &[Method::GET, Method::HEAD, Method::POST],
            auth: FeatureAuthLevel::None,
            service: None,
            requires_features: &["rebuilder"],
            custom_csrf: false,
            no_store: false,
        },
        ("cards", "deck-oembed") => FeatureEndpointSpec {
            domain: "cards",
            canonical_endpoint: "deck-oembed",
            methods: &[Method::GET, Method::HEAD],
            auth: FeatureAuthLevel::None,
            service: None,
            requires_features: &["rebuilder"],
            custom_csrf: false,
            no_store: false,
        },
        ("cards", "frontier-format") => FeatureEndpointSpec {
            domain: "cards",
            canonical_endpoint: "frontier-format",
            methods: &[Method::GET, Method::HEAD, Method::OPTIONS],
            auth: FeatureAuthLevel::None,
            service: None,
            requires_features: &[],
            custom_csrf: false,
            no_store: false,
        },
        ("cards", "playset") => FeatureEndpointSpec {
            domain: "cards",
            canonical_endpoint: "playset",
            methods: &[Method::GET],
            auth: FeatureAuthLevel::User,
            service: Some("collection"),
            requires_features: &[],
            custom_csrf: false,
            no_store: true,
        },
        ("cards", "playset-cards") => FeatureEndpointSpec {
            domain: "cards",
            canonical_endpoint: "playset-cards",
            methods: &[Method::GET],
            auth: FeatureAuthLevel::User,
            service: Some("collection"),
            requires_features: &[],
            custom_csrf: false,
            no_store: true,
        },
        ("ownership", "boosters-list") => FeatureEndpointSpec {
            domain: "ownership",
            canonical_endpoint: "boosters-list",
            methods: &[Method::GET],
            auth: FeatureAuthLevel::User,
            service: Some("ownership"),
            requires_features: &[],
            custom_csrf: false,
            no_store: true,
        },
        ("ownership", "boosters-open") => FeatureEndpointSpec {
            domain: "ownership",
            canonical_endpoint: "boosters-open",
            methods: &[Method::POST],
            auth: FeatureAuthLevel::User,
            service: Some("ownership"),
            requires_features: &[],
            custom_csrf: false,
            no_store: true,
        },
        ("rebuilder", "community-builders") => FeatureEndpointSpec {
            domain: "rebuilder",
            canonical_endpoint: "community-builders",
            methods: &[Method::GET],
            auth: FeatureAuthLevel::None,
            service: None,
            requires_features: &[],
            custom_csrf: false,
            no_store: false,
        },
        ("rebuilder", "my-deck-ids") => FeatureEndpointSpec {
            domain: "rebuilder",
            canonical_endpoint: "my-deck-ids",
            methods: &[Method::GET],
            auth: FeatureAuthLevel::User,
            service: Some("decks"),
            requires_features: &[],
            custom_csrf: false,
            no_store: true,
        },
        ("events", "events") => FeatureEndpointSpec {
            domain: "events",
            canonical_endpoint: "events",
            methods: &[Method::GET, Method::HEAD],
            auth: FeatureAuthLevel::None,
            service: None,
            requires_features: &[],
            custom_csrf: false,
            no_store: false,
        },
        ("events", "state") => FeatureEndpointSpec {
            domain: "events",
            canonical_endpoint: "state",
            methods: &[Method::GET],
            auth: FeatureAuthLevel::None,
            service: None,
            requires_features: &[],
            custom_csrf: false,
            no_store: false,
        },
        ("deck-vote", "state") => FeatureEndpointSpec {
            domain: "deck-vote",
            canonical_endpoint: "state",
            methods: &[Method::GET],
            auth: FeatureAuthLevel::None,
            service: None,
            requires_features: &[],
            custom_csrf: false,
            no_store: true,
        },
        ("deck-vote", "vote") => FeatureEndpointSpec {
            domain: "deck-vote",
            canonical_endpoint: "vote",
            methods: &[Method::POST],
            auth: FeatureAuthLevel::User,
            service: None,
            requires_features: &[],
            custom_csrf: false,
            no_store: true,
        },
        ("tournaments", "list") => FeatureEndpointSpec {
            domain: "tournaments",
            canonical_endpoint: "list",
            methods: &[Method::GET],
            auth: FeatureAuthLevel::None,
            service: None,
            requires_features: &[],
            custom_csrf: false,
            no_store: true,
        },
        ("tournaments", "detail") => FeatureEndpointSpec {
            domain: "tournaments",
            canonical_endpoint: "detail",
            methods: &[Method::GET],
            auth: FeatureAuthLevel::None,
            service: None,
            requires_features: &[],
            custom_csrf: false,
            no_store: true,
        },
        ("card-referential", "cardapi") => FeatureEndpointSpec {
            domain: "card-referential",
            canonical_endpoint: "cardapi",
            methods: &[
                Method::GET,
                Method::POST,
                Method::PATCH,
                Method::PUT,
                Method::DELETE,
            ],
            auth: FeatureAuthLevel::Admin,
            service: None,
            requires_features: &[],
            custom_csrf: true,
            no_store: true,
        },
        ("card-referential", "context") => FeatureEndpointSpec {
            domain: "card-referential",
            canonical_endpoint: "context",
            methods: &[Method::GET],
            auth: FeatureAuthLevel::Admin,
            service: None,
            requires_features: &[],
            custom_csrf: false,
            no_store: true,
        },
        ("card-referential", "source-art") => FeatureEndpointSpec {
            domain: "card-referential",
            canonical_endpoint: "source-art",
            methods: &[Method::GET],
            auth: FeatureAuthLevel::Admin,
            service: None,
            requires_features: &[],
            custom_csrf: false,
            no_store: true,
        },
        ("card-referential", "upload-images") => FeatureEndpointSpec {
            domain: "card-referential",
            canonical_endpoint: "upload-images",
            methods: &[Method::POST],
            auth: FeatureAuthLevel::Admin,
            service: None,
            requires_features: &[],
            custom_csrf: true,
            no_store: true,
        },
        ("card-referential", "upload-logo") => FeatureEndpointSpec {
            domain: "card-referential",
            canonical_endpoint: "upload-logo",
            methods: &[Method::POST],
            auth: FeatureAuthLevel::Admin,
            service: None,
            requires_features: &[],
            custom_csrf: true,
            no_store: true,
        },
        ("card-referential", "revert") => FeatureEndpointSpec {
            domain: "card-referential",
            canonical_endpoint: "revert",
            methods: &[Method::POST],
            auth: FeatureAuthLevel::Admin,
            service: None,
            requires_features: &[],
            custom_csrf: true,
            no_store: true,
        },
        _ => return None,
    })
}

fn service_label(service: &str) -> &'static str {
    match service {
        "decks" => "Decks API",
        "collection" => "Collection API",
        "ownership" => "Ownership API",
        _ => "Upstream API",
    }
}

/// Multi-valued PHP-compatible query string representation (`key=v`, `key[]=v`, `key[op]=v`).
#[derive(Debug, Default, Clone)]
pub struct MultiQuery {
    pub raw_pairs: Vec<(String, String)>,
    pub scalars: HashMap<String, String>,
    pub lists: HashMap<String, Vec<String>>,
    pub maps: HashMap<String, HashMap<String, String>>,
}

impl MultiQuery {
    pub fn parse(raw_query: Option<&str>) -> Self {
        let mut out = Self::default();
        let Some(q) = raw_query else {
            return out;
        };
        for (k, v) in url::form_urlencoded::parse(q.as_bytes()) {
            let key = k.into_owned();
            let val = v.into_owned();
            out.raw_pairs.push((key.clone(), val.clone()));
            if let Some(base) = key.strip_suffix("[]") {
                out.lists.entry(base.to_string()).or_default().push(val);
            } else if let Some(bracket) = key.find('[')
                && key.ends_with(']')
            {
                let base = &key[..bracket];
                let sub = &key[bracket + 1..key.len() - 1];
                if !base.is_empty() && !sub.is_empty() {
                    out.maps
                        .entry(base.to_string())
                        .or_default()
                        .insert(sub.to_string(), val);
                }
            } else {
                out.scalars.entry(key.clone()).or_insert_with(|| val.clone());
                out.lists.entry(key).or_default().push(val);
            }
        }
        out
    }

    pub fn scalar(&self, key: &str) -> Option<&str> {
        self.scalars.get(key).map(String::as_str)
    }

    pub fn values(&self, key: &str) -> Vec<String> {
        self.lists
            .get(key)
            .map(|v| {
                v.iter()
                    .filter(|s| !s.is_empty())
                    .cloned()
                    .collect()
            })
            .unwrap_or_default()
    }

    pub fn sub_map(&self, key: &str) -> Option<&HashMap<String, String>> {
        self.maps.get(key)
    }

    pub fn has_any(&self, key: &str) -> bool {
        self.scalars.contains_key(key)
            || self.lists.contains_key(key)
            || self.maps.contains_key(key)
    }
}

/// Result of an authenticated upstream service call with automatic 401 token refresh-and-retry.
#[derive(Debug)]
pub struct ServiceCallResult {
    pub status: u16,
    pub body: Option<String>,
    pub auth_expired: bool,
    pub unreachable: bool,
}

/// Execute an authenticated HTTP request to an upstream service (`decks`, `collection`, `ownership`,
/// `GameApi`), acquiring the user's Keycloak bearer token and retrying ONCE on upstream `401`
/// after force-refreshing the token (exact parity with `includes/service-client.php`).
pub async fn authed_service_request(
    state: &HostState,
    ctx: &mut SessionContext,
    method: Method,
    url: &str,
    json_body: Option<&Value>,
    timeout_secs: u64,
) -> ServiceCallResult {
    authed_service_request_with_client(state, &state.http, ctx, method, url, json_body, timeout_secs)
        .await
}

/// Same as [`authed_service_request`] but sends through an explicit HTTP client (e.g. a
/// DNS-pinned `reqwest::Client` for DB-configured URLs).
pub async fn authed_service_request_with_client(
    state: &HostState,
    http: &reqwest::Client,
    ctx: &mut SessionContext,
    method: Method,
    url: &str,
    json_body: Option<&Value>,
    timeout_secs: u64,
) -> ServiceCallResult {
    let user_id = ctx.user_id();
    if user_id <= 0 {
        return ServiceCallResult {
            status: 401,
            body: None,
            auth_expired: true,
            unreachable: false,
        };
    }

    let now = unix_now();
    let global_logout = ctx.meta.cookie("ac_global_logout").map(str::to_string);
    let has_remember = ctx.meta.cookie("kc_remember").is_some();

    let Some(token) = keycloak::get_access_token(
        state,
        keycloak::AccessTokenRequest {
            session: &mut ctx.data,
            user_id,
            force_refresh: false,
            global_logout_cookie: global_logout.as_deref(),
            has_remember_cookie: has_remember,
            is_https: ctx.meta.is_https,
            pending_cookies: &mut ctx.pending_cookies,
            dirty: &mut ctx.dirty,
            now,
        },
    )
    .await
    else {
        return ServiceCallResult {
            status: 401,
            body: None,
            auth_expired: true,
            unreachable: false,
        };
    };

    let first = send_service_once(http, method.clone(), url, Some(&token), json_body, timeout_secs).await;
    if first.status != 401 || first.unreachable {
        return first;
    }

    // Retry once after force-refreshing the Keycloak access token.
    let Some(refreshed) = keycloak::get_access_token(
        state,
        keycloak::AccessTokenRequest {
            session: &mut ctx.data,
            user_id,
            force_refresh: true,
            global_logout_cookie: global_logout.as_deref(),
            has_remember_cookie: has_remember,
            is_https: ctx.meta.is_https,
            pending_cookies: &mut ctx.pending_cookies,
            dirty: &mut ctx.dirty,
            now: unix_now(),
        },
    )
    .await
    else {
        return ServiceCallResult {
            status: 401,
            body: None,
            auth_expired: true,
            unreachable: false,
        };
    };

    send_service_once(http, method, url, Some(&refreshed), json_body, timeout_secs).await
}

pub async fn send_service_once(
    http: &reqwest::Client,
    method: Method,
    url: &str,
    bearer: Option<&str>,
    json_body: Option<&Value>,
    timeout_secs: u64,
) -> ServiceCallResult {
    let mut req = http
        .request(method, url)
        .header(header::ACCEPT, "application/json")
        .timeout(std::time::Duration::from_secs(timeout_secs));
    if let Some(tok) = bearer {
        req = req.bearer_auth(tok);
    }
    if let Some(body) = json_body {
        req = req.json(body);
    }
    match req.send().await {
        Ok(resp) => {
            let status = resp.status().as_u16();
            let body = resp.text().await.ok();
            ServiceCallResult {
                status,
                body,
                auth_expired: false,
                unreachable: false,
            }
        }
        Err(_) => ServiceCallResult {
            status: 0,
            body: None,
            auth_expired: false,
            unreachable: true,
        },
    }
}

/// Relay a `ServiceCallResult` JSON response with `X-Ac-Auth-State: unauthenticated` when expired.
pub fn relay_service_json(res: ServiceCallResult, error_label: &str) -> Response {
    if res.status == 401 {
        return ApiError::unauthenticated(res.auth_expired).into_response();
    }
    if res.unreachable || res.status == 0 {
        return ApiError::bad_gateway(error_label).into_response();
    }
    let Some(body) = res.body else {
        return ApiError::bad_gateway(error_label).into_response();
    };
    if res.status >= 200 && res.status < 300 {
        let status = StatusCode::from_u16(res.status).unwrap_or(StatusCode::OK);
        let mut resp = (status, body).into_response();
        resp.headers_mut().insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("application/json; charset=UTF-8"),
        );
        resp.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("private, no-store"),
        );
        return resp;
    }
    let status = StatusCode::from_u16(res.status).unwrap_or(StatusCode::BAD_GATEWAY);
    if serde_json::from_str::<Value>(&body).is_ok() {
        let mut resp = (status, body).into_response();
        resp.headers_mut().insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("application/json; charset=UTF-8"),
        );
        resp.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("private, no-store"),
        );
        resp
    } else {
        ApiError::with_body(status, json!({ "error": error_label })).into_response()
    }
}

/// Unified Feature API handler enforcing `includes/_api_router.php` + `includes/api.php` guards
/// and dispatching to the domain modules.
async fn handle_feature_api(
    State(state): State<Arc<HostState>>,
    Path((domain, endpoint)): Path<(String, String)>,
    OriginalUri(uri): OriginalUri,
    connect_info: OptionalConnectInfo,
    req: Request,
) -> Response {
    let Some(spec) = find_feature_endpoint(&domain, &endpoint) else {
        return ApiError::not_found("Feature API endpoint not found").into_response();
    };

    let method = req.method().clone();
    let headers = req.headers().clone();
    let query = MultiQuery::parse(uri.query());
    let settings = state.settings.all().await;
    let ctx = SessionContext::load(&state, &headers, connect_info, query.scalar("lang")).await;
    let is_admin = ctx.admin.can_view_admin_panel_effective();

    // Enforce maintenance mode before feature/method/CSRF checks (matching includes/_api_router.php:44-52).
    if is_maintenance_enabled(&settings) && !is_admin {
        let mut resp = ApiError::maintenance().into_response();
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    }

    let policy = state
        .features()
        .evaluate(&settings, is_admin, &state.config.base_url, &ctx.meta.host);

    if !policy.is_feature_active(spec.domain)
        || spec
            .requires_features
            .iter()
            .any(|rf| !policy.is_feature_active(rf))
    {
        let mut resp = ApiError::not_found("feature_disabled").into_response();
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

    if let Some(svc) = spec.service
        && state.config.services.proxy_target(svc).is_none()
    {
        let mut resp =
            ApiError::service_unavailable(format!("{} not configured", service_label(svc)))
                .into_response();
        ctx.commit(&state, resp.headers_mut()).await;
        return resp;
    }

    // Multipart upload endpoints (`custom_csrf == true`) enforce auth BEFORE parsing large
    // multipart payloads, then validate CSRF inside the handler (from header or multipart field).
    if spec.domain == "card-referential"
        && matches!(spec.canonical_endpoint, "upload-images" | "upload-logo")
    {
        if !is_admin {
            let mut resp = if ctx.is_logged_in() {
                ApiError::forbidden("forbidden").into_response()
            } else {
                ApiError::unauthenticated(true).into_response()
            };
            ctx.commit(&state, resp.headers_mut()).await;
            return resp;
        }
        let multipart = match Multipart::from_request(req, &state).await {
            Ok(mp) => mp,
            Err(_) => {
                let mut resp = card_referential::cr_error_response(
                    StatusCode::UNPROCESSABLE_ENTITY,
                    "upload_error",
                    "Expected a valid multipart/form-data payload.",
                );
                ctx.commit(&state, resp.headers_mut()).await;
                return resp;
            }
        };
        let mut resp = if spec.canonical_endpoint == "upload-images" {
            card_referential::handle_upload_images(&state, ctx, &headers, &query, multipart).await
        } else {
            card_referential::handle_upload_logo(&state, ctx, &headers, &query, multipart).await
        };
        if spec.no_store && !resp.headers().contains_key(header::CACHE_CONTROL) {
            resp.headers_mut().insert(
                header::CACHE_CONTROL,
                HeaderValue::from_static("private, no-store"),
            );
        }
        return resp;
    }

    let body = match Bytes::from_request(req, &state).await {
        Ok(b) => b,
        Err(_) => {
            let mut resp = ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "Payload too large")
                .into_response();
            ctx.commit(&state, resp.headers_mut()).await;
            return resp;
        }
    };

    // Enforce router-level CSRF on non-safe methods BEFORE auth (matching includes/_api_router.php).
    if !spec.custom_csrf && !matches!(method, Method::GET | Method::HEAD | Method::OPTIONS) {
        let csrf = extract_csrf_from_body_or_header(&headers, &body);
        if !ctx.data.csrf_valid(csrf.as_deref()) {
            let mut resp = ApiError::forbidden("csrf").into_response();
            ctx.commit(&state, resp.headers_mut()).await;
            return resp;
        }
    }

    match spec.auth {
        FeatureAuthLevel::None => {}
        FeatureAuthLevel::User => {
            if !ctx.is_logged_in() {
                let mut resp = ApiError::unauthenticated(true).into_response();
                ctx.commit(&state, resp.headers_mut()).await;
                return resp;
            }
        }
        FeatureAuthLevel::Admin => {
            if !is_admin {
                let mut resp = if ctx.is_logged_in() {
                    ApiError::forbidden("forbidden").into_response()
                } else {
                    ApiError::unauthenticated(true).into_response()
                };
                ctx.commit(&state, resp.headers_mut()).await;
                return resp;
            }
        }
    }

    let mut resp = match (spec.domain, spec.canonical_endpoint) {
        ("cards", "collection-search") => {
            cards::handle_collection_search(&state, ctx, &query).await
        }
        ("cards", "ownership-search") => {
            cards::handle_ownership_search(&state, ctx, &query).await
        }
        ("cards", "favorites-search") => {
            cards::handle_favorites_search(&state, ctx, &query).await
        }
        ("cards", "favorites-toggle") => {
            cards::handle_favorites_toggle(&state, ctx, &headers, &body).await
        }
        ("cards", "playset") => cards::handle_playset(&state, ctx, &query).await,
        ("cards", "playset-cards") => cards::handle_playset_cards(&state, ctx, &query).await,
        ("cards", "deck-image") => {
            cards::handle_deck_image(&state, ctx, &method, &query, &body).await
        }
        ("cards", "deck-oembed") => cards::handle_deck_oembed(&state, ctx, &query).await,
        ("cards", "frontier-format") => {
            cards::handle_frontier_format(&state, ctx, &method, &settings).await
        }
        ("rebuilder", "community-builders") => {
            cards::handle_community_builders(&state, ctx, &query).await
        }
        ("rebuilder", "my-deck-ids") => cards::handle_my_deck_ids(&state, ctx).await,
        ("ownership", "boosters-list") => ownership::handle_boosters_list(&state, ctx).await,
        ("ownership", "boosters-open") => {
            ownership::handle_boosters_open(&state, ctx, &body).await
        }
        ("tournaments", "list") => {
            tournaments::handle_list(&state, ctx, &settings, &query).await
        }
        ("tournaments", "detail") => {
            tournaments::handle_detail(&state, ctx, &settings, &query).await
        }
        ("events", "events") => events::handle_events_data(&state, ctx, &settings).await,
        ("events", "state") => events::handle_events_state(&state, ctx, &settings, &query).await,
        ("deck-vote", "state") => {
            deck_vote::handle_state(&state, ctx, &settings, &policy).await
        }
        ("deck-vote", "vote") => deck_vote::handle_vote(&state, ctx, &settings, &body).await,
        ("card-referential", "cardapi") => {
            card_referential::handle_cardapi(&state, ctx, &method, &headers, &query, &body).await
        }
        ("card-referential", "context") => card_referential::handle_context(&state, ctx).await,
        ("card-referential", "source-art") => {
            card_referential::handle_source_art(&state, ctx, &query).await
        }
        ("card-referential", "revert") => {
            card_referential::handle_revert(&state, ctx, &headers, &body).await
        }
        _ => ApiError::not_found("Feature API endpoint not found").into_response(),
    };

    if spec.no_store && !resp.headers().contains_key(header::CACHE_CONTROL) {
        resp.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("private, no-store"),
        );
    }
    // `any()` routes do not auto-strip response bodies for `HEAD` requests; strip cleanly while
    // preserving status code and all response headers.
    if method == Method::HEAD {
        let (parts, _body) = resp.into_parts();
        return Response::from_parts(parts, axum::body::Body::empty());
    }
    resp
}
