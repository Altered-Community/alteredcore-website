use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;

use ::deck_image::{
    CardImageMeta, DeckImageCacheKey, DeckInput, RenderOrCachedRequest, UniqueCardData,
    UniqueCardProvider, deck_preview_lang, deck_preview_valid_id, deck_preview_version,
    parse_guest_deck,
};
use axum::http::{HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use content_html::raw_url_encode;
use serde_json::Value;

use crate::api::features::{MultiQuery, authed_service_request, send_service_once};
use crate::auth::extractors::SessionContext;
use crate::auth::session::unix_now;
use crate::state::HostState;

use super::search::hydrate_cards;

struct SearchCardProvider {
    state: Arc<HostState>,
    prefetched: tokio::sync::Mutex<Option<HashMap<String, Value>>>,
}

impl SearchCardProvider {
    fn new(state: Arc<HostState>) -> Self {
        Self {
            state,
            prefetched: tokio::sync::Mutex::new(None),
        }
    }

    async fn lookup_cards(&self, refs: &[String], lang: &str) -> Vec<Value> {
        let mut missing = Vec::new();
        let mut out = Vec::new();
        {
            let guard = self.prefetched.lock().await;
            if let Some(ref map) = *guard {
                for r in refs {
                    let key = r.trim().to_ascii_uppercase();
                    if let Some(card) = map.get(&key) {
                        out.push(card.clone());
                    }
                }
                return out;
            }
        }
        missing.extend_from_slice(refs);
        hydrate_cards(&self.state, &missing, lang).await.cards
    }
}

impl UniqueCardProvider for SearchCardProvider {
    fn prefetch_cards<'life0, 'life1, 'life2, 'async_trait>(
        &'life0 self,
        refs: &'life1 [String],
        lang: &'life2 str,
    ) -> Pin<Box<dyn Future<Output = ()> + Send + 'async_trait>>
    where
        'life0: 'async_trait,
        'life1: 'async_trait,
        'life2: 'async_trait,
        Self: 'async_trait,
    {
        let refs_owned = refs.to_vec();
        let lang_owned = lang.to_string();
        Box::pin(async move {
            let cards = hydrate_cards(&self.state, &refs_owned, &lang_owned)
                .await
                .cards;
            let mut map = HashMap::with_capacity(cards.len());
            for c in cards {
                if let Some(r) = c.get("reference").and_then(Value::as_str) {
                    map.insert(r.trim().to_ascii_uppercase(), c);
                }
            }
            *self.prefetched.lock().await = Some(map);
        })
    }

    fn fetch_uniques<'life0, 'life1, 'life2, 'async_trait>(
        &'life0 self,
        refs: &'life1 [String],
        lang: &'life2 str,
    ) -> Pin<Box<dyn Future<Output = HashMap<String, UniqueCardData>> + Send + 'async_trait>>
    where
        'life0: 'async_trait,
        'life1: 'async_trait,
        'life2: 'async_trait,
        Self: 'async_trait,
    {
        let refs_owned = refs.to_vec();
        let lang_owned = lang.to_string();
        Box::pin(async move {
            let cards = self.lookup_cards(&refs_owned, &lang_owned).await;
            let mut map = HashMap::new();
            for c in cards {
                if let Some(r) = c.get("reference").and_then(Value::as_str)
                    && let Ok(parsed) = serde_json::from_value::<UniqueCardData>(c.clone())
                {
                    map.insert(r.to_string(), parsed);
                }
            }
            map
        })
    }

    fn fetch_card_meta<'life0, 'life1, 'life2, 'async_trait>(
        &'life0 self,
        refs: &'life1 [String],
        lang: &'life2 str,
    ) -> Pin<Box<dyn Future<Output = HashMap<String, CardImageMeta>> + Send + 'async_trait>>
    where
        'life0: 'async_trait,
        'life1: 'async_trait,
        'life2: 'async_trait,
        Self: 'async_trait,
    {
        let refs_owned = refs.to_vec();
        let lang_owned = lang.to_string();
        Box::pin(async move {
            let cards = self.lookup_cards(&refs_owned, &lang_owned).await;
            let mut map = HashMap::new();
            for c in cards {
                if let Some(r) = c.get("reference").and_then(Value::as_str) {
                    map.insert(
                        r.to_string(),
                        CardImageMeta {
                            has_community_images: c
                                .get("hasCommunityImages")
                                .and_then(Value::as_bool)
                                .unwrap_or(false),
                            image_version: c
                                .get("imageVersion")
                                .and_then(Value::as_u64)
                                .unwrap_or(0) as u32,
                        },
                    );
                }
            }
            map
        })
    }
}

fn guest_deck_image_rate_limit(state: &HostState, ip_hash: &str, now: i64) -> bool {
    let mut map = state
        .guest_deck_image_buckets
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    let cutoff = now - 60;
    let q = map.entry(ip_hash.to_string()).or_default();
    while let Some(&ts) = q.front() {
        if ts <= cutoff {
            q.pop_front();
        } else {
            break;
        }
    }
    if q.len() >= 12 {
        return false;
    }
    q.push_back(now);
    if map.len() > 1024 {
        map.retain(|_, v| v.back().is_some_and(|&t| t > cutoff));
    }
    true
}

fn deck_image_fail(status: StatusCode, msg: &'static str) -> Response {
    let mut resp = (status, msg).into_response();
    resp.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("text/plain; charset=UTF-8"),
    );
    resp.headers_mut().insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    if matches!(
        status,
        StatusCode::SERVICE_UNAVAILABLE | StatusCode::TOO_MANY_REQUESTS
    ) {
        resp.headers_mut()
            .insert(header::RETRY_AFTER, HeaderValue::from_static("60"));
    }
    resp
}

fn deck_image_send_jpeg(bytes: Vec<u8>, cache_control: &str, vary_host: bool, head_only: bool) -> Response {
    let len = bytes.len();
    let mut resp = if head_only {
        (StatusCode::OK, axum::body::Body::empty()).into_response()
    } else {
        (StatusCode::OK, bytes).into_response()
    };
    resp.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("image/jpeg"),
    );
    resp.headers_mut().insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    if let Ok(cl) = HeaderValue::from_str(&len.to_string()) {
        resp.headers_mut().insert(header::CONTENT_LENGTH, cl);
    }
    if vary_host {
        resp.headers_mut()
            .insert(header::VARY, HeaderValue::from_static("Host"));
    }
    if let Ok(cc) = HeaderValue::from_str(cache_control) {
        resp.headers_mut().insert(header::CACHE_CONTROL, cc);
    }
    resp
}

pub(super) async fn fetch_deck_json(
    state: &HostState,
    ctx: &mut SessionContext,
    deck_id: &str,
    lang: &str,
    use_auth: bool,
) -> (Option<Value>, u16) {
    let Some(base) = state.config.services.proxy_target("decks") else {
        return (None, 503);
    };
    let enc_id = raw_url_encode(deck_id);
    let enc_lang = raw_url_encode(lang);
    let url = format!("{base}/api/decks/{enc_id}?locale={enc_lang}&trackView=false");

    let res = if use_auth {
        authed_service_request(state, ctx, Method::GET, &url, None, 4).await
    } else {
        send_service_once(&state.http, Method::GET, &url, None, None, 4).await
    };

    if res.unreachable || res.status == 0 {
        return (None, 503);
    }
    if !(200..300).contains(&res.status) {
        return (None, res.status);
    }
    let parsed = res
        .body
        .as_deref()
        .and_then(|b| serde_json::from_str::<Value>(b).ok());
    (parsed, res.status)
}

/// `GET` / `HEAD` / `POST /api/cards/deck-image` — exact port of `features/cards/api/deck-image.php`.
pub async fn handle_deck_image(
    state: &Arc<HostState>,
    ctx: &mut SessionContext,
    method: &Method,
    query: &MultiQuery,
    body: &[u8],
) -> Response {
    let lang = deck_preview_lang(query.scalar("lang").unwrap_or(""));
    let head_only = *method == Method::HEAD;
    let site_url = ctx.meta.canonical_origin.clone();
    let has_configured_site_url = state
        .config
        .site_url
        .as_deref()
        .is_some_and(|s| !s.trim().is_empty());
    let vary_host = !has_configured_site_url;

    // Guest deck POST rendering (stateless, never cached, 64 KiB cap, rate limited).
    if *method == Method::POST {
        if !guest_deck_image_rate_limit(state, &ctx.meta.client_ip_hash, unix_now()) {
            return deck_image_fail(StatusCode::TOO_MANY_REQUESTS, "Too many requests");
        }
        if body.len() > 65_536 {
            return deck_image_fail(StatusCode::BAD_REQUEST, "Invalid deck");
        }
        let Ok(raw_json) = serde_json::from_slice::<Value>(body) else {
            return deck_image_fail(StatusCode::BAD_REQUEST, "Invalid deck");
        };
        let Some(ref renderer) = state.deck_image else {
            return deck_image_fail(StatusCode::INTERNAL_SERVER_ERROR, "Image unavailable");
        };
        let Some(deck) = parse_guest_deck(&raw_json, lang, &renderer.assets().catalog) else {
            return deck_image_fail(StatusCode::BAD_REQUEST, "Invalid deck");
        };
        let provider = SearchCardProvider::new(Arc::clone(state));
        return match renderer
            .render_deck(
                &deck,
                lang,
                "",
                state.deck_image_loader().as_ref(),
                Some(&provider),
            )
            .await
        {
            Ok(out) => deck_image_send_jpeg(out.jpeg, "private, no-store", false, false),
            Err(_) => deck_image_fail(StatusCode::INTERNAL_SERVER_ERROR, "Image unavailable"),
        };
    }

    // GET / HEAD public or private deck image
    let id = query.scalar("id").unwrap_or("");
    if !deck_preview_valid_id(id) {
        return deck_image_fail(StatusCode::NOT_FOUND, "Deck not found");
    }
    let raw_ver = query.scalar("v").unwrap_or("");
    let version = (raw_ver.len() == 10
        && raw_ver
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)))
    .then_some(raw_ver);

    let ttl_secs = state.deck_image_cache().ttl().as_secs();
    let http_max_age = if ttl_secs > 0 {
        ttl_secs.clamp(60, 604_800)
    } else {
        0
    };

    if let Some(v) = version {
        let key = DeckImageCacheKey::new(id, lang, v, &site_url);
        if let Some(bytes) = state.deck_image_cache().read_fresh_async(&key).await {
            return deck_image_send_jpeg(
                bytes,
                &format!("public, max-age={http_max_age}"),
                vary_host,
                head_only,
            );
        }
    }

    let mut use_auth = ctx.user_id() > 0 && state.config.keycloak.is_enabled();
    let (mut deck_val, mut status) = fetch_deck_json(state, ctx, id, lang, use_auth).await;
    if deck_val.is_none() && use_auth && status == 401 {
        use_auth = false;
        let retry = fetch_deck_json(state, ctx, id, lang, false).await;
        deck_val = retry.0;
        status = retry.1;
    }

    let Some(deck_json) = deck_val else {
        if matches!(status, 401 | 403 | 404) {
            state.deck_image_cache().purge_deck_async(id).await;
            return deck_image_fail(StatusCode::NOT_FOUND, "Deck not found");
        }
        return deck_image_fail(StatusCode::SERVICE_UNAVAILABLE, "Deck API unavailable");
    };

    let is_public = deck_json
        .get("isPublic")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    if !is_public {
        state.deck_image_cache().purge_deck_async(id).await;
        if !use_auth {
            return deck_image_fail(StatusCode::NOT_FOUND, "Deck not found");
        }
    }

    let deck = match serde_json::from_value::<DeckInput>(deck_json) {
        Ok(d) => d,
        Err(err) => {
            tracing::warn!(
                error = %err,
                deck_id = id,
                "failed to deserialize DeckApi response into DeckInput"
            );
            return deck_image_fail(StatusCode::INTERNAL_SERVER_ERROR, "Image unavailable");
        }
    };

    // Expired cache revalidation fast-path
    if is_public
        && ttl_secs > 0
        && let Some(v) = version
        && deck_preview_version(&deck) == v
    {
        let key = DeckImageCacheKey::new(id, lang, v, &site_url);
        if let Some(bytes) = state.deck_image_cache().revalidate_and_read_async(&key).await {
            state.deck_image_cache().purge_stale_async(20).await;
            return deck_image_send_jpeg(
                bytes,
                &format!("public, max-age={http_max_age}"),
                vary_host,
                head_only,
            );
        }
    }

    let Some(ref renderer) = state.deck_image else {
        return deck_image_fail(StatusCode::INTERNAL_SERVER_ERROR, "Image unavailable");
    };
    let provider = SearchCardProvider::new(Arc::clone(state));
    let allow_cache = is_public && ttl_secs > 0;
    let out = match renderer
        .render_or_cached(RenderOrCachedRequest {
            cache: state.deck_image_cache(),
            deck: &deck,
            lang,
            site_url: &site_url,
            base_url: &state.config.base_url,
            allow_cache,
            image_loader: state.deck_image_loader().as_ref(),
            unique_provider: Some(&provider),
        })
        .await
    {
        Ok(o) => o,
        Err(_) => return deck_image_fail(StatusCode::INTERNAL_SERVER_ERROR, "Image unavailable"),
    };

    let cache_header = if !is_public || !out.complete {
        "private, no-store".to_string()
    } else if version.is_some() && http_max_age > 0 {
        format!("public, max-age={http_max_age}")
    } else {
        "public, max-age=300".to_string()
    };

    deck_image_send_jpeg(out.jpeg, &cache_header, is_public && vary_host, head_only)
}
