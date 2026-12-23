use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use axum::http::{Method, StatusCode};
use axum::response::{IntoResponse, Response};
use content_html::raw_url_encode;
use serde_json::{Value, json};

use crate::api::features::{MultiQuery, authed_service_request};
use crate::auth::extractors::SessionContext;
use crate::error::ApiError;
use crate::state::HostState;

use super::{
    adapt_card_v2, expand_keyword_codes, filter_items_by_cost_relation, filter_items_by_name,
    filter_items_by_numeric, filter_items_by_out_of_faction, filter_items_by_subtypes,
    is_unique_reference, looks_like_card_reference, looks_like_collector_number,
    normalize_account_item, owned_uniques_wanted, paginate_account_items, parse_cost_relation,
    parse_out_of_faction, plan_numeric_filter, search_error, stat_filters,
    unique_card_v2_as_ownership_item,
};

/// The owned Uniques that match the page's filters. They are applied by SearchApi because the
/// Ownership API does not know the characteristics of a Unique.
async fn fetch_owned_uniques(
    state: &HostState,
    owned: &HashMap<String, i64>,
    query: &MultiQuery,
    locale: &str,
) -> reqwest::Result<Vec<Value>> {
    let mut refs: Vec<String> = owned.keys().cloned().collect();
    let mut filters = vec![("kind".to_string(), "unique".to_string())];
    let name = query.scalar("name").map(str::trim).unwrap_or("");
    if looks_like_card_reference(name) {
        let needle = name.to_ascii_lowercase();
        refs.retain(|r| r.to_ascii_lowercase().contains(&needle));
    } else if looks_like_collector_number(name) {
        filters.push(("collectorNumber[]".to_string(), name.to_ascii_uppercase()));
    } else if !name.is_empty() {
        filters.push(("name".to_string(), name.to_string()));
    }
    for key in ["faction", "subTypes"] {
        let values = query.values(key).into_iter();
        filters.extend(values.map(|value| (format!("{key}[]"), value)));
    }
    for key in ["mainCost", "recallCost", "forestPower", "mountainPower", "oceanPower"] {
        filters.extend(stat_filters(query, key));
    }

    let cards = state.search.cards_by_refs(&refs, &filters).await?;
    Ok(cards
        .iter()
        .filter_map(|card| {
            let quantity = *owned.get(&card.reference)?;
            Some(unique_card_v2_as_ownership_item(card, quantity, locale))
        })
        .collect())
}

/// Cards described by [`hydrate_cards`].
pub(super) struct HydratedCards {
    pub cards: Vec<Value>,
    /// SearchApi failed, and some of the cards asked for are missing: do not take them for unknown
    /// cards.
    pub search_error: Option<reqwest::Error>,
}

/// Describe the cards of `refs` for `favorites-search` and `deck-image`: from SearchApi, then from
/// CardApi / CardsApi for those it does not know, or for all of them when it is unavailable.
pub(super) async fn hydrate_cards(
    state: &HostState,
    refs: &[String],
    locale: &str,
) -> HydratedCards {
    let mut seen = HashSet::new();
    let mut missing: Vec<String> = refs
        .iter()
        .map(|r| r.trim().to_ascii_uppercase())
        .filter(|r| !r.is_empty() && seen.insert(r.clone()))
        .collect();

    let (mut cards, search_error) = match state.search.cards_by_refs(&missing, &[]).await {
        Ok(found) => (found.iter().map(adapt_card_v2).collect(), None),
        Err(err) => {
            tracing::warn!(error = ?err, "SearchApi is unavailable; describing cards from CardApi");
            (Vec::new(), Some(err))
        }
    };
    retain_missing(&mut missing, &cards);
    if !missing.is_empty() {
        let found = fetch_cards_from_card_api(state, &missing, locale).await;
        retain_missing(&mut missing, &found);
        cards.extend(found);
    }
    HydratedCards {
        cards,
        search_error: search_error.filter(|_| !missing.is_empty()),
    }
}

fn retain_missing(refs: &mut Vec<String>, found: &[Value]) {
    let found: HashSet<String> = found
        .iter()
        .filter_map(|card| card.get("reference")?.as_str())
        .map(str::to_ascii_uppercase)
        .collect();
    refs.retain(|r| !found.contains(r));
}

fn normalize_localized_field(val: &Value, default_locale: &str, expand_kw: bool) -> Value {
    let short_default = default_locale
        .get(..2)
        .unwrap_or("en")
        .to_ascii_lowercase();
    match val {
        Value::String(s) if !s.is_empty() => {
            let mut map = serde_json::Map::new();
            let text = if expand_kw {
                expand_keyword_codes(s, &short_default)
            } else {
                s.clone()
            };
            map.insert(short_default, Value::String(text));
            Value::Object(map)
        }
        Value::Object(obj) => {
            let mut map = serde_json::Map::new();
            for (k, v) in obj {
                if let Some(s) = v.as_str()
                    && !s.is_empty()
                    && k.len() >= 2
                {
                    let short = k[..2].to_ascii_lowercase();
                    let text = if expand_kw {
                        expand_keyword_codes(s, &short)
                    } else {
                        s.to_string()
                    };
                    map.insert(short, Value::String(text));
                }
            }
            Value::Object(map)
        }
        _ => Value::Object(serde_json::Map::new()),
    }
}

/// Normalize a CardApi / legacy CardsApi batch DTO so it matches [`adapt_card_v2`]'s shape
/// (short-locale maps for `name`/`mainEffect`/`echoEffect`/`cardType.name`/`cardSubTypes[].name`,
/// `faction`, `set`, `collectorNumberFormatedId`, `artists`).
pub(super) fn normalize_card_api_dto(mut card: Value, locale: &str) -> Value {
    let Some(obj) = card.as_object_mut() else {
        return card;
    };
    if let Some(name) = obj.get("name").cloned() {
        obj.insert(
            "name".to_string(),
            normalize_localized_field(&name, locale, false),
        );
    }
    if let Some(main_eff) = obj
        .get("mainEffect")
        .or_else(|| obj.get("elements").and_then(|e| e.get("MAIN_EFFECT")))
        .cloned()
    {
        obj.insert(
            "mainEffect".to_string(),
            normalize_localized_field(&main_eff, locale, true),
        );
    }
    if let Some(echo_eff) = obj
        .get("echoEffect")
        .or_else(|| obj.get("elements").and_then(|e| e.get("ECHO_EFFECT")))
        .cloned()
    {
        obj.insert(
            "echoEffect".to_string(),
            normalize_localized_field(&echo_eff, locale, true),
        );
    }
    if !obj.contains_key("faction")
        && let Some(mf) = obj.get("mainFaction").and_then(Value::as_object)
    {
        let code = mf
            .get("code")
            .or_else(|| mf.get("reference"))
            .and_then(Value::as_str)
            .unwrap_or("");
        let name = mf
            .get("name")
            .and_then(|v| {
                v.as_str().or_else(|| {
                    v.as_object()
                        .and_then(|m| m.get(locale).or_else(|| m.get("en")).and_then(Value::as_str))
                })
            })
            .unwrap_or(code);
        obj.insert("faction".to_string(), json!({ "code": code, "name": name }));
    }
    if !obj.contains_key("set")
        && let Some(card_set) = obj.get("cardSet").cloned()
    {
        obj.insert("set".to_string(), card_set);
    }
    if !obj.contains_key("collectorNumberFormatedId")
        && let Some(cn) = obj
            .get("collectorNumber")
            .or_else(|| obj.get("collectorNumberFormatted"))
            .cloned()
    {
        obj.insert("collectorNumberFormatedId".to_string(), cn);
    }
    if !obj.contains_key("artists")
        && let Some(artist) = obj.get("artist").and_then(Value::as_str).filter(|s| !s.is_empty())
    {
        obj.insert("artists".to_string(), json!([{ "name": artist }]));
    }
    if let Some(Value::Object(ct)) = obj.get_mut("cardType")
        && let Some(ct_name) = ct.get("name").cloned()
    {
        ct.insert(
            "name".to_string(),
            normalize_localized_field(&ct_name, locale, false),
        );
    }
    if let Some(Value::Array(subtypes)) = obj.get_mut("cardSubTypes") {
        for st in subtypes {
            if let Some(st_obj) = st.as_object_mut()
                && let Some(st_name) = st_obj.get("name").cloned()
            {
                st_obj.insert(
                    "name".to_string(),
                    normalize_localized_field(&st_name, locale, false),
                );
            }
        }
    }
    card
}

async fn fetch_cards_from_card_api(
    state: &HostState,
    refs: &[String],
    locale: &str,
) -> Vec<Value> {
    const BATCH_SIZE: usize = 200;
    let services = &state.config.services;
    let base = [&services.cardapi_url, &services.cards_api_url]
        .into_iter()
        .map(|url| url.trim().trim_end_matches('/'))
        .find(|url| !url.is_empty());
    let Some(base) = base else {
        return Vec::new();
    };
    let url = format!("{base}/api/cards/batch?locale={}", raw_url_encode(locale));
    let mut cards = Vec::new();
    for chunk in refs.chunks(BATCH_SIZE) {
        let request = state.http.post(&url).json(&json!({ "references": chunk }));
        let data: reqwest::Result<Value> = async {
            request.send().await?.error_for_status()?.json().await
        }
        .await;
        match data {
            Ok(Value::Array(found)) => {
                cards.extend(found.into_iter().map(|c| normalize_card_api_dto(c, locale)));
            }
            Ok(data) => {
                let found = data.get("cards").or_else(|| data.get("member"));
                let found = found.and_then(Value::as_array);
                cards.extend(
                    found
                        .into_iter()
                        .flatten()
                        .cloned()
                        .map(|c| normalize_card_api_dto(c, locale)),
                );
            }
            Err(err) => {
                tracing::warn!(error = ?err, "card batch lookup failed");
                break;
            }
        }
    }
    cards
}

/// `GET /api/cards/collection-search` — exact port of `features/cards/api/collection-search.php`.
pub async fn handle_collection_search(
    state: &Arc<HostState>,
    ctx: &mut SessionContext,
    query: &MultiQuery,
) -> Response {
    if !state.config.keycloak.is_enabled() {
        return ApiError::unauthenticated(false).into_response();
    }
    let Some(base) = state.config.services.proxy_target("collection") else {
        return ApiError::service_unavailable("Collection API not configured").into_response();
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

    let res = authed_service_request(state, ctx, Method::GET, &url, None, 15).await;
    if res.status == 401 {
        return ApiError::unauthenticated(res.auth_expired).into_response();
    }
    let Some(raw) = res.body.filter(|_| !res.unreachable && (200..400).contains(&res.status))
    else {
        return ApiError::bad_gateway("Collection API error").into_response();
    };
    let Ok(Value::Array(arr)) = serde_json::from_str::<Value>(&raw) else {
        return ApiError::bad_gateway("Collection API error").into_response();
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
    (StatusCode::OK, axum::Json(payload)).into_response()
}

/// `GET /api/cards/ownership-search` — exact port of `features/cards/api/ownership-search.php`,
/// with the owned Uniques filtered by SearchApi.
pub async fn handle_ownership_search(
    state: &Arc<HostState>,
    ctx: &mut SessionContext,
    query: &MultiQuery,
) -> Response {
    if !state.config.keycloak.is_enabled() {
        return ApiError::unauthenticated(false).into_response();
    }
    let Some(base) = state.config.services.proxy_target("ownership") else {
        return ApiError::service_unavailable("Ownership API not configured").into_response();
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
    let need_unfiltered = upstream_filtered && owned_uniques_wanted(query);

    let filtered_url = format!("{base}/api/collection?{}", parts.join("&"));
    let all_url = format!("{base}/api/collection?locale={}", raw_url_encode(loc));

    let filtered_res =
        authed_service_request(state, ctx, Method::GET, &filtered_url, None, 15).await;
    if filtered_res.status == 401 {
        return ApiError::unauthenticated(filtered_res.auth_expired).into_response();
    }
    let Some(raw) = filtered_res
        .body
        .filter(|_| !filtered_res.unreachable && (200..400).contains(&filtered_res.status))
    else {
        return ApiError::bad_gateway("Ownership API error").into_response();
    };
    let Ok(Value::Array(arr)) = serde_json::from_str::<Value>(&raw) else {
        return ApiError::bad_gateway("Ownership API error").into_response();
    };

    let mut items: Vec<Value> = arr.into_iter().map(normalize_account_item).collect();
    items = filter_items_by_numeric(items, &num_plan.local_filters);
    let mut degraded = false;

    if need_unfiltered {
        let all_res = authed_service_request(state, ctx, Method::GET, &all_url, None, 15).await;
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
                    Err(err) if err.status() == Some(StatusCode::BAD_REQUEST) => {
                        return search_error(&err).into_response();
                    }
                    Err(err) => {
                        tracing::warn!(
                            error = ?err,
                            "SearchApi unavailable during ownership-search; returning non-Uniques in degraded mode"
                        );
                        degraded = true;
                    }
                }
            }
        }
    }

    items = filter_items_by_cost_relation(items, parse_cost_relation(query));
    items = filter_items_by_name(items, query.scalar("name"));
    items = filter_items_by_out_of_faction(items, parse_out_of_faction(query));

    let mut payload = paginate_account_items(items, page, per_page);
    if degraded
        && let Some(obj) = payload.as_object_mut()
    {
        obj.insert("degraded".to_string(), Value::Bool(true));
    }
    (StatusCode::OK, axum::Json(payload)).into_response()
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use axum::Router;
    use axum::extract::{Form, State};
    use axum::http::header;
    use axum::routing::post;

    use super::*;
    use crate::config::AppConfig;
    use crate::db::settings::SettingsCache;

    type FormPairs = Vec<(String, String)>;

    /// SearchApi and CardApi on one server. SearchApi knows the references that contain `_U_`.
    #[derive(Clone, Default)]
    struct Upstream {
        search_status: Arc<Mutex<StatusCode>>,
        search_batches: Arc<Mutex<Vec<usize>>>,
        card_api_refs: Arc<Mutex<Vec<String>>>,
    }

    async fn search(State(up): State<Upstream>, Form(form): Form<FormPairs>) -> Response {
        let refs: Vec<_> = form
            .into_iter()
            .filter_map(|(k, v)| (k == "ref[]").then_some(v))
            .collect();
        up.search_batches.lock().unwrap().push(refs.len());
        let cards: Vec<Value> = refs
            .iter()
            .filter(|r| r.contains("_U_"))
            .map(|r| {
                json!({
                    "reference": r,
                    "name": { "en_US": "Unique" },
                    "set": { "reference": "CORE", "name": "Core" },
                    "faction": { "code": "AX", "name": "Axiom" },
                })
            })
            .collect();
        let status = *up.search_status.lock().unwrap();
        (status, axum::Json(json!({ "cards": cards }))).into_response()
    }

    async fn card_batch(State(up): State<Upstream>, body: axum::Json<Value>) -> axum::Json<Value> {
        let refs = body["references"].as_array().unwrap().iter();
        let refs: Vec<String> = refs.map(|r| r.as_str().unwrap().to_string()).collect();
        let known = refs.iter().filter(|r| !r.contains("_NONE_"));
        let cards = known.map(|r| json!({ "reference": r })).collect();
        up.card_api_refs.lock().unwrap().extend(refs);
        axum::Json(cards)
    }

    async fn state_with_upstream() -> (Arc<HostState>, Upstream) {
        let upstream = Upstream::default();
        let router = Router::new()
            .route("/api/v2/search", post(search))
            .route("/api/cards/batch", post(card_batch))
            .with_state(upstream.clone());
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, router).await });
        let config = AppConfig::from_map(&HashMap::from([
            ("UNIQUES_API_URL".into(), url.clone()),
            ("CARDAPI_URL".into(), url),
        ]))
        .unwrap();
        let settings = SettingsCache::from_in_memory(HashMap::new());
        (HostState::for_tests(config, settings), upstream)
    }

    fn references(cards: &[Value]) -> Vec<&str> {
        cards.iter().map(|c| c["reference"].as_str().unwrap()).collect()
    }

    fn strings<const N: usize>(refs: [&str; N]) -> Vec<String> {
        refs.map(String::from).to_vec()
    }

    #[tokio::test]
    async fn hydration_asks_card_api_for_what_search_api_does_not_know() {
        let (state, upstream) = state_with_upstream().await;
        let refs = strings(["alt_core_b_ax_04_u_1", "ALT_CORE_B_AX_04_U_1", " ", "ALT_NEW_C"]);
        let hydrated = hydrate_cards(&state, &refs, "en").await;
        assert_eq!(references(&hydrated.cards), ["ALT_CORE_B_AX_04_U_1", "ALT_NEW_C"]);
        assert!(hydrated.search_error.is_none());
        assert_eq!(*upstream.card_api_refs.lock().unwrap(), ["ALT_NEW_C"]);
    }

    #[tokio::test]
    async fn hydration_reports_cards_left_out_by_a_search_api_failure() {
        let (state, upstream) = state_with_upstream().await;
        *upstream.search_status.lock().unwrap() = StatusCode::BAD_GATEWAY;

        let hydrated = hydrate_cards(&state, &strings(["ALT_A_C", "ALT_B_C"]), "en").await;
        assert_eq!(references(&hydrated.cards), ["ALT_A_C", "ALT_B_C"]);
        assert!(hydrated.search_error.is_none(), "CardApi knew every card");

        let hydrated = hydrate_cards(&state, &strings(["ALT_A_C", "ALT_NONE_C"]), "en").await;
        assert_eq!(references(&hydrated.cards), ["ALT_A_C"]);
        let error = hydrated.search_error.expect("ALT_NONE_C may exist");
        let response = search_error(&error).into_response();
        assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
        assert!(response.headers().contains_key(header::RETRY_AFTER));
    }

    #[tokio::test]
    async fn owned_uniques_are_asked_by_batches() {
        let (state, upstream) = state_with_upstream().await;
        let owned: HashMap<String, i64> =
            (0..450).map(|i| (format!("ALT_CORE_B_AX_04_U_{i}"), i)).collect();
        let query = MultiQuery::parse(Some("name=kelon"));
        let items = fetch_owned_uniques(&state, &owned, &query, "en").await.unwrap();
        assert_eq!(items.len(), 450);
        for item in &items {
            let reference = item["reference"].as_str().unwrap();
            assert_eq!(item["quantity"].as_i64(), owned.get(reference).copied());
        }
        let mut batches = std::mem::take(&mut *upstream.search_batches.lock().unwrap());
        batches.sort_unstable();
        assert_eq!(batches, [50, 200, 200]);

        // A reference typed as a name narrows the list, without a request when nothing is left.
        let query = MultiQuery::parse(Some("name=ALT_CORE_B_BR"));
        let items = fetch_owned_uniques(&state, &owned, &query, "en").await.unwrap();
        assert!(items.is_empty());
        assert!(upstream.search_batches.lock().unwrap().is_empty());

        // SearchApi refuses some filters.
        *upstream.search_status.lock().unwrap() = StatusCode::BAD_REQUEST;
        let query = MultiQuery::parse(Some("mainCost=99"));
        let error = fetch_owned_uniques(&state, &owned, &query, "en").await.unwrap_err();
        let response = search_error(&error).into_response();
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    }

    #[test]
    fn normalize_card_api_dto_aligns_shape_with_adapt_card_v2() {
        let raw = json!({
            "reference": "ALT_CORE_B_AX_01_C",
            "name": { "en_US": "Kelon Elemental", "fr_FR": "Élémentaire de Kelon" },
            "cardSet": { "reference": "CORE", "name": "Beyond the Gates" },
            "cardType": { "reference": "CHARACTER", "name": { "en_US": "Character" } },
            "cardSubTypes": [{ "reference": "ELEMENTAL", "name": { "en_US": "Elemental" } }],
            "rarity": { "reference": "COMMON", "name": "Common" },
            "mainFaction": { "reference": "AX", "name": { "en": "Axiom" } },
            "collectorNumberFormatted": "001/291",
            "artist": "Jane Doe",
            "elements": {
                "MAIN_COST": "2",
                "RECALL_COST": "3",
                "MAIN_EFFECT": "{J} Gain [ANCHORED]."
            }
        });

        let normalized = normalize_card_api_dto(raw, "en");
        assert_eq!(normalized["name"]["en"], "Kelon Elemental");
        assert_eq!(normalized["name"]["fr"], "Élémentaire de Kelon");
        assert_eq!(normalized["set"]["reference"], "CORE");
        assert_eq!(normalized["faction"]["code"], "AX");
        assert_eq!(normalized["faction"]["name"], "Axiom");
        assert_eq!(normalized["cardType"]["name"]["en"], "Character");
        assert_eq!(normalized["cardSubTypes"][0]["name"]["en"], "Elemental");
        assert_eq!(normalized["collectorNumberFormatedId"], "001/291");
        assert_eq!(normalized["artists"], json!([{ "name": "Jane Doe" }]));
        assert_eq!(normalized["mainEffect"]["en"], "{J} Gain [Anchored].");
    }
}
