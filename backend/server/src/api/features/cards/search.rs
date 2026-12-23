use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use axum::http::{Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use content_html::raw_url_encode;
use serde_json::{Value, json};
use uniques_http_api::{CardSearchFilter, KindFilter};

use crate::api::features::{MultiQuery, authed_service_request};
use crate::auth::extractors::SessionContext;
use crate::error::ApiError;
use crate::state::HostState;

use super::{
    SearchLookupError, adapt_card_v2, adapt_v2_card, build_cost_predicate,
    filter_items_by_cost_relation, filter_items_by_name, filter_items_by_numeric,
    filter_items_by_out_of_faction, filter_items_by_subtypes, is_unique_reference,
    looks_like_card_reference, looks_like_collector_number, normalize_account_item,
    owned_uniques_wanted, paginate_account_items, parse_cost_relation, parse_out_of_faction,
    plan_numeric_filter, unique_card_v2_as_ownership_item, unique_v2_as_ownership_item,
};

/// Filter owned Uniques using embedded `state.search.snapshot()` directly in-process when enabled
/// (returning `503 + Retry-After: 2` while warming and NEVER falling back to loopback HTTP),
/// falling back to HTTP `UNIQUES_API_URL` only in web-only mode (`!state.search.is_enabled()`).
async fn fetch_owned_uniques(
    state: &HostState,
    owned: &HashMap<String, i64>,
    query: &MultiQuery,
    locale: &str,
) -> Result<Vec<Value>, SearchLookupError> {
    if owned.is_empty() {
        return Ok(Vec::new());
    }
    let raw_name = query.scalar("name").map(str::trim).unwrap_or("");
    let mut refs: Vec<String> = owned.keys().cloned().collect();
    if !raw_name.is_empty() && looks_like_card_reference(raw_name) {
        let needle = raw_name.to_ascii_lowercase();
        refs.retain(|r| r.to_ascii_lowercase().contains(&needle));
        if refs.is_empty() {
            return Ok(Vec::new());
        }
    }

    // Embedded SearchApi mode: strictly in-process, offloaded via spawn_blocking.
    if state.search.is_enabled() {
        let Some(snapshot) = state.search.snapshot() else {
            return Err(SearchLookupError::Warming);
        };
        let mut filter = CardSearchFilter {
            kind: KindFilter::UniqueOnly,
            factions: query.values("faction"),
            sub_types: query.values("subTypes"),
            main_cost: build_cost_predicate(query, "mainCost"),
            recall_cost: build_cost_predicate(query, "recallCost"),
            forest_power: build_cost_predicate(query, "forestPower"),
            mountain_power: build_cost_predicate(query, "mountainPower"),
            ocean_power: build_cost_predicate(query, "oceanPower"),
            ..CardSearchFilter::default()
        };
        if !raw_name.is_empty() && !looks_like_card_reference(raw_name) {
            if looks_like_collector_number(raw_name) {
                filter.collector_numbers = vec![raw_name.to_ascii_uppercase()];
            } else {
                filter.name = Some(raw_name.to_string());
            }
        }
        let matches =
            tokio::task::spawn_blocking(move || snapshot.filter_cards_by_refs(&refs, &filter))
                .await
                .map_err(|err| {
                    tracing::error!(error = %err, "embedded SearchApi filter_cards_by_refs task panicked");
                    SearchLookupError::Failed
                })?
                .map_err(|err| {
                    tracing::warn!(error = %err, "embedded SearchApi filter_cards_by_refs failed");
                    SearchLookupError::Failed
                })?;
        let mut items = Vec::with_capacity(matches.len());
        for card in &matches {
            if let Some(&qty) = owned.get(&card.reference) {
                items.push(unique_card_v2_as_ownership_item(card, qty, locale));
            }
        }
        return Ok(items);
    }

    // Fallback strictly for `SERVER_ROLES=web` nodes without embedded SearchApi.
    let base = state
        .config
        .services
        .uniques_api_url
        .trim()
        .trim_end_matches('/');
    if base.is_empty() {
        return Ok(Vec::new());
    }
    let url = format!("{base}/api/v2/search");
    let num_fields = [
        ("mainCost", "mainCost"),
        ("recallCost", "recallCost"),
        ("forestPower", "forestPower"),
        ("mountainPower", "mountainPower"),
        ("oceanPower", "oceanPower"),
    ];
    let num_plan = plan_numeric_filter(query, &num_fields);

    let mut items = Vec::new();
    let mut cursor: Option<i64> = None;
    for _ in 0..100 {
        let mut parts = vec!["kind=unique".to_string(), "limit=200".to_string()];
        if let Some(c) = cursor {
            parts.push(format!("cursor={c}"));
        }
        for r in &refs {
            parts.push(format!("ref[]={}", raw_url_encode(r)));
        }
        for f in query.values("faction") {
            parts.push(format!("faction[]={}", raw_url_encode(&f)));
        }
        for s in query.values("subTypes") {
            parts.push(format!("subTypes[]={}", raw_url_encode(&s)));
        }
        parts.extend(num_plan.query_parts.iter().cloned());
        if !raw_name.is_empty() && !looks_like_card_reference(raw_name) {
            if looks_like_collector_number(raw_name) {
                parts.push(format!(
                    "collectorNumber[]={}",
                    raw_url_encode(&raw_name.to_ascii_uppercase())
                ));
            } else {
                parts.push(format!("name={}", raw_url_encode(raw_name)));
            }
        }
        let body = parts.join("&");
        let resp = match state
            .http
            .post(&url)
            .header(header::ACCEPT, "application/json")
            .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded")
            .body(body)
            .send()
            .await
        {
            Ok(r) => r,
            Err(err) => {
                tracing::warn!(url = %url, error = %err, "UNIQUES_API_URL ownership search failed");
                return Err(SearchLookupError::Failed);
            }
        };
        if !resp.status().is_success() {
            tracing::warn!(url = %url, status = %resp.status(), "UNIQUES_API_URL ownership search returned non-2xx");
            return Err(SearchLookupError::Failed);
        }
        let data: Value = match resp.json().await {
            Ok(v) => v,
            Err(err) => {
                tracing::warn!(url = %url, error = %err, "UNIQUES_API_URL ownership search returned invalid JSON");
                return Err(SearchLookupError::Failed);
            }
        };
        let cards_raw = data
            .get("cards")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let has_cards = !cards_raw.is_empty();
        let filtered = filter_items_by_numeric(cards_raw, &num_plan.local_filters);
        for card in filtered {
            if let Some(r) = card.get("reference").and_then(Value::as_str)
                && let Some(&qty) = owned.get(r)
            {
                items.push(unique_v2_as_ownership_item(&card, qty, locale));
            }
        }
        let next = data.pointer("/iter/cursor").and_then(Value::as_i64);
        if next.is_none() || !has_cards {
            break;
        }
        cursor = next;
    }
    Ok(items)
}

/// Hydrate card references for `favorites-search` (embedded SearchApi strictly when enabled,
/// never falling back to HTTP loopback; HTTP `UNIQUES_API_URL` only in web-only mode).
pub(super) async fn batch_hydrate_cards(
    state: &HostState,
    refs: &[String],
    locale: &str,
) -> Result<Vec<Value>, SearchLookupError> {
    let mut deduped = Vec::new();
    let mut seen = HashSet::new();
    for r in refs {
        let up = r.trim().to_ascii_uppercase();
        if !up.is_empty() && seen.insert(up.clone()) {
            deduped.push(up);
        }
    }
    if deduped.is_empty() {
        return Ok(Vec::new());
    }

    let mut out = Vec::new();
    let mut found_refs: HashSet<String> = HashSet::new();

    // 1. In-process embedded SearchApi lookup (handles both Uniques and non-Uniques).
    if state.search.is_enabled() {
        let Some(snapshot) = state.search.snapshot() else {
            return Err(SearchLookupError::Warming);
        };
        let lookup_refs = deduped.clone();
        let cards = tokio::task::spawn_blocking(move || snapshot.cards_by_references(&lookup_refs))
            .await
            .map_err(|err| {
                tracing::error!(error = %err, "embedded SearchApi cards_by_references task panicked");
                SearchLookupError::Failed
            })?
            .map_err(|err| {
                tracing::warn!(error = %err, "embedded SearchApi cards_by_references failed");
                SearchLookupError::Failed
            })?;
        for c in &cards {
            found_refs.insert(c.reference.to_ascii_uppercase());
            out.push(adapt_card_v2(c));
        }
    } else {
        // Fallback HTTP UNIQUES_API_URL batch strictly for `SERVER_ROLES=web` nodes
        let ubase = state
            .config
            .services
            .uniques_api_url
            .trim()
            .trim_end_matches('/');
        if !ubase.is_empty() {
            let url = format!("{ubase}/api/v2/search");
            for chunk in deduped.chunks(200) {
                let mut parts: Vec<String> = chunk
                    .iter()
                    .map(|r| format!("ref[]={}", raw_url_encode(r)))
                    .collect();
                parts.push(format!("limit={}", chunk.len()));
                if let Ok(resp) = state
                    .http
                    .post(&url)
                    .header(header::ACCEPT, "application/json")
                    .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded")
                    .body(parts.join("&"))
                    .send()
                    .await
                    && resp.status().is_success()
                    && let Ok(data) = resp.json::<Value>().await
                    && let Some(arr) = data.get("cards").and_then(Value::as_array)
                {
                    for c in arr {
                        if let Some(r) = c.get("reference").and_then(Value::as_str) {
                            found_refs.insert(r.to_ascii_uppercase());
                            out.push(adapt_v2_card(c));
                        }
                    }
                }
            }
        }
    }

    // 2. Fallback to CardApi / CardsApi for any still-missing refs.
    let missing: Vec<String> = deduped
        .into_iter()
        .filter(|r| !found_refs.contains(r))
        .collect();
    if !missing.is_empty() {
        let base = if !state.config.services.cardapi_url.trim().is_empty() {
            state.config.services.cardapi_url.trim().trim_end_matches('/')
        } else {
            state.config.services.cards_api_url.trim().trim_end_matches('/')
        };
        if !base.is_empty() {
            let url = format!(
                "{base}/api/cards/batch?locale={}",
                raw_url_encode(locale)
            );
            if let Ok(resp) = state
                .http
                .post(&url)
                .header(header::ACCEPT, "application/json")
                .json(&json!({ "references": missing }))
                .send()
                .await
                && resp.status().is_success()
                && let Ok(data) = resp.json::<Value>().await
            {
                let items = data
                    .as_array()
                    .or_else(|| data.get("cards").and_then(Value::as_array))
                    .or_else(|| data.get("member").and_then(Value::as_array));
                if let Some(arr) = items {
                    out.extend(arr.iter().cloned());
                }
            }
        }
    }

    Ok(out)
}

/// `GET /api/cards/collection-search` — exact port of `features/cards/api/collection-search.php`.
pub async fn handle_collection_search(
    state: &Arc<HostState>,
    mut ctx: SessionContext,
    query: &MultiQuery,
) -> Response {
    if !state.config.keycloak.is_enabled() {
        let mut resp = ApiError::unauthenticated(false).into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    let Some(base) = state.config.services.proxy_target("collection") else {
        let mut resp =
            ApiError::service_unavailable("Collection API not configured").into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };

    let per_page = query
        .scalar("itemsPerPage")
        .and_then(|s| s.parse::<usize>().ok())
        .unwrap_or(30)
        .clamp(1, 200);
    let page = query
        .scalar("page")
        .and_then(|s| s.parse::<usize>().ok())
        .unwrap_or(1)
        .max(1);

    let types = query.values("cardType");
    let variations = query.values("variation");
    let subtypes = query.values("subTypes");

    let mut parts = Vec::new();
    for k in ["faction", "rarity", "cardSet"] {
        for v in query.values(k) {
            parts.push(format!("{k}[]={}", raw_url_encode(&v)));
        }
    }
    if types.len() == 1 {
        parts.push(format!("cardType[]={}", raw_url_encode(&types[0])));
    }
    for k in ["isFoil", "cardReference", "locale"] {
        if let Some(v) = query.scalar(k).filter(|s| !s.is_empty()) {
            parts.push(format!("{k}={}", raw_url_encode(v)));
        }
    }
    if variations.len() == 1 {
        parts.push(format!("variation={}", raw_url_encode(&variations[0])));
    }
    if subtypes.len() == 1 {
        parts.push(format!("subTypes={}", raw_url_encode(&subtypes[0])));
    }

    let num_fields = [
        ("mainCost", "mainCost"),
        ("recallCost", "recallCost"),
        ("oceanPower", "oceanPower"),
        ("mountainPower", "mountainPower"),
        ("forestPower", "forestPower"),
    ];
    let num_plan = plan_numeric_filter(query, &num_fields);
    parts.extend(num_plan.query_parts);

    let qs = parts.join("&");
    let url = if qs.is_empty() {
        format!("{base}/api/collection")
    } else {
        format!("{base}/api/collection?{qs}")
    };

    let res = authed_service_request(state, &mut ctx, Method::GET, &url, None, 15).await;
    if res.status == 401 {
        let mut resp = ApiError::unauthenticated(res.auth_expired).into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    let Some(raw) = res.body.filter(|_| !res.unreachable && (200..400).contains(&res.status))
    else {
        let mut resp = ApiError::bad_gateway("Collection API error").into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };
    let Ok(Value::Array(arr)) = serde_json::from_str::<Value>(&raw) else {
        let mut resp = ApiError::bad_gateway("Collection API error").into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };

    let mut items: Vec<Value> = arr.into_iter().map(normalize_account_item).collect();
    if types.len() > 1 {
        items.retain(|it| {
            it.get("cardType")
                .and_then(Value::as_str)
                .is_some_and(|ct| types.iter().any(|t| t == ct))
        });
    }
    if variations.len() > 1 {
        let lower_vars: Vec<String> = variations.iter().map(|v| v.to_ascii_lowercase()).collect();
        items.retain(|it| {
            it.get("variation")
                .and_then(Value::as_str)
                .is_some_and(|v| lower_vars.contains(&v.to_ascii_lowercase()))
        });
    }
    if subtypes.len() > 1 {
        items = filter_items_by_subtypes(items, &subtypes);
    }
    items = filter_items_by_numeric(items, &num_plan.local_filters);
    items = filter_items_by_cost_relation(items, parse_cost_relation(query));
    items = filter_items_by_name(items, query.scalar("name"));
    items = filter_items_by_out_of_faction(items, parse_out_of_faction(query));

    let payload = paginate_account_items(items, page, per_page);
    let mut resp = (StatusCode::OK, axum::Json(payload)).into_response();
    ctx.commit(state, resp.headers_mut()).await;
    resp
}

/// `GET /api/cards/ownership-search` — exact port of `features/cards/api/ownership-search.php`,
/// querying embedded `state.search.snapshot()` directly in-process for owned Uniques.
pub async fn handle_ownership_search(
    state: &Arc<HostState>,
    mut ctx: SessionContext,
    query: &MultiQuery,
) -> Response {
    if !state.config.keycloak.is_enabled() {
        let mut resp = ApiError::unauthenticated(false).into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    let Some(base) = state.config.services.proxy_target("ownership") else {
        let mut resp =
            ApiError::service_unavailable("Ownership API not configured").into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };

    let per_page = query
        .scalar("itemsPerPage")
        .and_then(|s| s.parse::<usize>().ok())
        .unwrap_or(30)
        .clamp(1, 200);
    let page = query
        .scalar("page")
        .and_then(|s| s.parse::<usize>().ok())
        .unwrap_or(1)
        .max(1);

    let loc = query.scalar("locale").unwrap_or("en");
    let mut parts = vec![format!("locale={}", raw_url_encode(loc))];

    for (in_k, out_k) in [
        ("faction", "faction[]"),
        ("cardType", "type[]"),
        ("rarity", "rarity[]"),
        ("cardSet", "set[]"),
        ("set", "set[]"),
        ("subTypes", "subtype[]"),
        ("variation", "variation[]"),
    ] {
        for v in query.values(in_k) {
            parts.push(format!("{out_k}={}", raw_url_encode(&v)));
        }
    }

    let num_fields = [
        ("mainCost", "mainCost"),
        ("recallCost", "recallCost"),
        ("forestPower", "forest"),
        ("mountainPower", "mountain"),
        ("oceanPower", "ocean"),
    ];
    let num_plan = plan_numeric_filter(query, &num_fields);
    parts.extend(num_plan.query_parts);

    let upstream_filtered = parts.len() > 1;
    let has_search = state.search.is_enabled()
        || !state.config.services.uniques_api_url.trim().is_empty();
    let need_unfiltered = has_search && upstream_filtered && owned_uniques_wanted(query);

    let filtered_url = format!("{base}/api/collection?{}", parts.join("&"));
    let all_url = format!("{base}/api/collection?locale={}", raw_url_encode(loc));

    let filtered_res =
        authed_service_request(state, &mut ctx, Method::GET, &filtered_url, None, 15).await;
    if filtered_res.status == 401 {
        let mut resp = ApiError::unauthenticated(filtered_res.auth_expired).into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    let Some(raw) = filtered_res
        .body
        .filter(|_| !filtered_res.unreachable && (200..400).contains(&filtered_res.status))
    else {
        let mut resp = ApiError::bad_gateway("Ownership API error").into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };
    let Ok(Value::Array(arr)) = serde_json::from_str::<Value>(&raw) else {
        let mut resp = ApiError::bad_gateway("Ownership API error").into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };

    let mut items: Vec<Value> = arr.into_iter().map(normalize_account_item).collect();
    items = filter_items_by_numeric(items, &num_plan.local_filters);

    if need_unfiltered {
        let all_res = authed_service_request(state, &mut ctx, Method::GET, &all_url, None, 15).await;
        if !all_res.unreachable
            && (200..400).contains(&all_res.status)
            && let Some(all_raw) = all_res.body
            && let Ok(Value::Array(all_arr)) = serde_json::from_str::<Value>(&all_raw)
        {
            let listed: HashSet<String> = items
                .iter()
                .filter_map(|it| {
                    it.get("cardReference")
                        .and_then(Value::as_str)
                        .map(str::to_string)
                })
                .collect();
            let mut sets = query.values("cardSet");
            for s in query.values("set") {
                if !sets.contains(&s) {
                    sets.push(s);
                }
            }
            let mut owned_candidates: HashMap<String, i64> = HashMap::new();
            for it in all_arr {
                let ref_str = it
                    .get("reference")
                    .and_then(Value::as_str)
                    .or_else(|| it.get("cardReference").and_then(Value::as_str))
                    .unwrap_or("");
                if ref_str.is_empty() || listed.contains(ref_str) {
                    continue;
                }
                let is_u = it
                    .get("isUnique")
                    .and_then(Value::as_bool)
                    .unwrap_or(false)
                    || is_unique_reference(ref_str);
                if !is_u {
                    continue;
                }
                if !sets.is_empty() {
                    let ref_set = ref_str.split('_').nth(1).unwrap_or("");
                    if !sets.iter().any(|s| s == ref_set) {
                        continue;
                    }
                }
                let qty = it.get("quantity").and_then(Value::as_i64).unwrap_or(1).max(1);
                owned_candidates.insert(ref_str.to_string(), qty);
            }
            if !owned_candidates.is_empty() {
                match fetch_owned_uniques(state, &owned_candidates, query, loc).await {
                    Ok(uniques) => {
                        for u in uniques {
                            items.push(normalize_account_item(u));
                        }
                    }
                    Err(err) => {
                        let mut resp = err.into_response();
                        ctx.commit(state, resp.headers_mut()).await;
                        return resp;
                    }
                }
            }
        }
    }

    items = filter_items_by_cost_relation(items, parse_cost_relation(query));
    items = filter_items_by_name(items, query.scalar("name"));
    items = filter_items_by_out_of_faction(items, parse_out_of_faction(query));

    let payload = paginate_account_items(items, page, per_page);
    let mut resp = (StatusCode::OK, axum::Json(payload)).into_response();
    ctx.commit(state, resp.headers_mut()).await;
    resp
}
