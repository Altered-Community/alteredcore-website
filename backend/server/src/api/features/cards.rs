mod collection;
mod deck_image;
mod oembed;
mod search;

pub use collection::{
    handle_favorites_search, handle_favorites_toggle, handle_playset, handle_playset_cards,
};
pub use deck_image::handle_deck_image;
pub use oembed::handle_deck_oembed;
pub use search::{handle_collection_search, handle_ownership_search};

use std::collections::HashMap;
use std::sync::{Arc, OnceLock};

use axum::http::{HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use regex::Regex;
use serde::Serialize;
use serde_json::{Map, Value, json};
use sql_macros::sql;
use sqlx::Row;

use crate::api::features::{MultiQuery, ServiceCallResult, authed_service_request};
use crate::api::site::{asset_url, search_matches};
use crate::auth::extractors::SessionContext;
use crate::error::ApiError;
use crate::search::{Localized, SearchCard};
use crate::state::HostState;

/// Shared paginated card-list response payload matching `member` / `totalItems` / `lastPage`
/// (with optional `degraded: true` when SearchApi fallback could not hydrate Uniques).
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PaginatedItems {
    member: Vec<Value>,
    total_items: usize,
    last_page: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    degraded: Option<bool>,
}

/// Parse `(page, itemsPerPage)` from a query string with consistent defaults and clamping.
fn parse_pagination(query: &MultiQuery, default_per_page: usize, max_per_page: usize) -> (usize, usize) {
    let per_page = query
        .scalar("itemsPerPage")
        .and_then(|s| s.parse::<usize>().ok())
        .unwrap_or(default_per_page)
        .clamp(1, max_per_page);
    let page = query
        .scalar("page")
        .and_then(|s| s.parse::<usize>().ok())
        .unwrap_or(1)
        .max(1);
    (page, per_page)
}

/// Enforce Keycloak mode and look up the configured base URL for an authenticated upstream API.
fn require_service_base(state: &HostState, service: &str, label: &str) -> Result<String, ApiError> {
    if !state.config.keycloak.is_enabled() {
        return Err(ApiError::unauthenticated(false));
    }
    state
        .config
        .services
        .proxy_target(service)
        .ok_or_else(|| ApiError::service_unavailable(format!("{label} not configured")))
}

/// Decode a `ServiceCallResult` expected to contain a JSON array, mapping 401/network/parse errors.
fn parse_json_array_response(res: ServiceCallResult, error_label: &str) -> Result<Vec<Value>, ApiError> {
    if res.status == 401 {
        return Err(ApiError::unauthenticated(res.auth_expired));
    }
    let Some(raw) = res
        .body
        .filter(|_| !res.unreachable && (200..400).contains(&res.status))
    else {
        return Err(ApiError::bad_gateway(error_label));
    };
    match serde_json::from_str::<Value>(&raw) {
        Ok(Value::Array(arr)) => Ok(arr),
        _ => Err(ApiError::bad_gateway(error_label)),
    }
}

fn parse_item_i64(obj: &Map<String, Value>, field: &str) -> Option<i64> {
    obj.get(field).and_then(|v| {
        v.as_i64()
            .or_else(|| v.as_str().and_then(|s| s.trim().parse::<i64>().ok()))
    })
}

/// Collapse full locale keys (`en_US`, `fr_FR`, ...) into 2-letter lowercase keys, optionally
/// expanding `[KEYWORD_CODE]` placeholders for effect text.
fn normalize_short_locale_pairs<'a>(
    pairs: impl IntoIterator<Item = (&'a str, &'a str)>,
    expand_kw: bool,
) -> Value {
    let mut out = Map::new();
    for (k, v) in pairs {
        if !v.is_empty() && k.len() >= 2 {
            let short = k[..2].to_ascii_lowercase();
            let text = if expand_kw {
                expand_keyword_codes(v, &short)
            } else {
                v.to_string()
            };
            out.insert(short, Value::String(text));
        }
    }
    Value::Object(out)
}

/// Response to a failed SearchApi request.
fn search_error(err: &reqwest::Error) -> ApiError {
    if err.status() == Some(StatusCode::BAD_REQUEST) {
        // The filters come from the page's query string, and SearchApi is stricter on them.
        return ApiError::bad_request("invalid_search_filters");
    }
    tracing::warn!(error = ?err, "SearchApi request failed");
    ApiError::service_unavailable("search_unavailable").with_header(header::RETRY_AFTER, "5")
}

// ─── Shared Account-Card-Search Filtering Helpers ────────────────────────────

#[derive(Debug, Default)]
struct NumericFilterPlan {
    query_parts: Vec<String>,
    local_filters: HashMap<String, Vec<i64>>,
}

fn plan_numeric_filter(query: &MultiQuery, field_map: &[(&str, &str)]) -> NumericFilterPlan {
    let mut plan = NumericFilterPlan::default();
    for &(in_key, out_key) in field_map {
        if let Some(sub) = query.sub_map(in_key) {
            let mut op_parts = Vec::new();
            for op in ["gte", "lte", "gt", "lt"] {
                if let Some(raw) = sub.get(op)
                    && let Ok(n) = raw.trim().parse::<u32>()
                {
                    op_parts.push(format!("{out_key}[{op}]={n}"));
                }
            }
            if !op_parts.is_empty() {
                plan.query_parts.extend(op_parts);
                continue;
            }
        }

        let vals = query.values(in_key);
        if vals.is_empty() {
            continue;
        }
        let mut nums: Vec<i64> = vals
            .iter()
            .filter_map(|v| {
                let t = v.trim();
                (!t.is_empty() && t.bytes().all(|b| b.is_ascii_digit()))
                    .then(|| t.parse::<i64>().ok())
                    .flatten()
            })
            .collect();
        nums.sort_unstable();
        nums.dedup();
        if nums.is_empty() {
            continue;
        }
        if nums.len() == 1 {
            plan.query_parts.push(format!("{out_key}={}", nums[0]));
        } else {
            let min = nums[0];
            let max = nums[nums.len() - 1];
            plan.query_parts.push(format!("{out_key}[gte]={min}"));
            plan.query_parts.push(format!("{out_key}[lte]={max}"));
            if (nums.len() as i64) < (max - min + 1) {
                plan.local_filters.insert(out_key.to_string(), nums);
            }
        }
    }
    plan
}

/// Filters of `/api/v2/search` for a cost or a power: bounds, or a list of accepted values.
fn stat_filters(query: &MultiQuery, key: &str) -> Vec<(String, String)> {
    let number = |raw: &str| raw.trim().parse::<u8>().ok().map(|n| n.to_string());
    let bounds: Vec<_> = ["gte", "lte", "gt", "lt"]
        .into_iter()
        .filter_map(|op| {
            let value = number(query.sub_map(key)?.get(op)?)?;
            Some((format!("{key}[{op}]"), value))
        })
        .collect();
    if !bounds.is_empty() {
        return bounds;
    }
    query
        .values(key)
        .iter()
        .filter_map(|raw| Some((format!("{key}[]"), number(raw)?)))
        .collect()
}

fn parse_cost_relation(query: &MultiQuery) -> Option<&'static str> {
    match query.scalar("costRelation").map(str::trim) {
        Some("eq" | "equal") => Some("equal"),
        Some("main_gt" | "mainHigher") => Some("mainHigher"),
        Some("recall_gt" | "recallHigher") => Some("recallHigher"),
        _ => None,
    }
}

fn parse_out_of_faction(query: &MultiQuery) -> Option<bool> {
    match query.scalar("outOfFaction") {
        Some("true") => Some(true),
        Some("false") => Some(false),
        _ => None,
    }
}

fn normalize_account_item(mut it: Value) -> Value {
    if let Some(obj) = it.as_object_mut() {
        let ref_str = obj
            .get("reference")
            .and_then(Value::as_str)
            .or_else(|| obj.get("cardReference").and_then(Value::as_str))
            .unwrap_or("")
            .to_string();
        if !ref_str.is_empty() {
            obj.insert("reference".to_string(), Value::String(ref_str.clone()));
            obj.insert("cardReference".to_string(), Value::String(ref_str));
        }
    }
    it
}

fn is_unique_reference(reference: &str) -> bool {
    let parts: Vec<&str> = reference.split('_').collect();
    if parts.len() >= 7 && parts[5] == "U" {
        return true;
    }
    parts.len() == 6 && !parts[5].is_empty() && parts[5].bytes().all(|b| b.is_ascii_digit())
}

fn looks_like_card_reference(q: &str) -> bool {
    let t = q.trim();
    (t.starts_with("ALT_") || t.starts_with("alt_") || t.starts_with("FAN_") || t.starts_with("fan_"))
        && t.len() > 4
        && t.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

fn looks_like_collector_number(q: &str) -> bool {
    static CN_RE: OnceLock<Regex> = OnceLock::new();
    let re = CN_RE.get_or_init(|| {
        Regex::new(r"(?i)^[A-Z]{3,6}(?:-[A-Z]{2})?-\d{1,4}(?:-[A-Z]{1,2}\d?(?:-\d+)?)?(?:-[A-Z]{2})?$")
            .unwrap()
    });
    re.is_match(q.trim())
}

fn owned_uniques_wanted(query: &MultiQuery) -> bool {
    let allows = |key: &str, val: &str| {
        let vals = query.values(key);
        vals.is_empty() || vals.iter().any(|v| v == val)
    };
    allows("rarity", "UNIQUE") && allows("cardType", "CHARACTER") && allows("variation", "standard")
}

fn filter_items_by_subtypes(items: Vec<Value>, wanted: &[String]) -> Vec<Value> {
    if wanted.is_empty() {
        return items;
    }
    let upper_wanted: Vec<String> = wanted.iter().map(|s| s.to_ascii_uppercase()).collect();
    items
        .into_iter()
        .filter(|it| {
            let Some(obj) = it.as_object() else {
                return false;
            };
            let raw = match obj.get("cardSubTypes").or_else(|| obj.get("subTypes")) {
                Some(v) => v,
                None => return true,
            };
            match raw {
                Value::Null => false,
                Value::String(s) => s
                    .split(',')
                    .map(|p| p.trim().to_ascii_uppercase())
                    .any(|c| !c.is_empty() && upper_wanted.contains(&c)),
                Value::Array(arr) => arr.iter().any(|entry| {
                    let code = entry
                        .as_str()
                        .or_else(|| entry.get("reference").and_then(Value::as_str))
                        .unwrap_or("")
                        .trim()
                        .to_ascii_uppercase();
                    !code.is_empty() && upper_wanted.contains(&code)
                }),
                _ => false,
            }
        })
        .collect()
}

fn filter_items_by_numeric(items: Vec<Value>, local: &HashMap<String, Vec<i64>>) -> Vec<Value> {
    if local.is_empty() {
        return items;
    }
    items
        .into_iter()
        .filter(|it| {
            let Some(obj) = it.as_object() else {
                return false;
            };
            local.iter().all(|(field, allowed)| {
                parse_item_i64(obj, field).is_some_and(|val| allowed.contains(&val))
            })
        })
        .collect()
}

fn filter_items_by_cost_relation(items: Vec<Value>, relation: Option<&str>) -> Vec<Value> {
    let Some(rel) = relation else {
        return items;
    };
    items
        .into_iter()
        .filter(|it| {
            let Some(obj) = it.as_object() else {
                return false;
            };
            let main = parse_item_i64(obj, "mainCost");
            let recall = parse_item_i64(obj, "recallCost");
            match (main, recall) {
                (Some(m), Some(r)) => match rel {
                    "equal" => m == r,
                    "mainHigher" => m > r,
                    "recallHigher" => r > m,
                    _ => true,
                },
                _ => false,
            }
        })
        .collect()
}

fn filter_items_by_name(items: Vec<Value>, name_query: Option<&str>) -> Vec<Value> {
    let Some(q) = name_query.map(str::trim).filter(|s| !s.is_empty()) else {
        return items;
    };
    static CN_PREFIX_RE: OnceLock<Regex> = OnceLock::new();
    let cn_re = CN_PREFIX_RE.get_or_init(|| Regex::new(r"(?i)^([A-Z]{3,6})-(\d.*)$").unwrap());

    items
        .into_iter()
        .filter(|it| {
            let Some(obj) = it.as_object() else {
                return false;
            };
            let mut haystacks = Vec::new();
            match obj.get("name") {
                Some(Value::String(s)) if !s.is_empty() => haystacks.push(s.clone()),
                Some(Value::Object(map)) => {
                    for v in map.values() {
                        if let Some(s) = v.as_str()
                            && !s.is_empty()
                        {
                            haystacks.push(s.to_string());
                        }
                    }
                }
                _ => {}
            }
            let ref_str = obj
                .get("reference")
                .and_then(Value::as_str)
                .or_else(|| obj.get("cardReference").and_then(Value::as_str))
                .unwrap_or("");
            if !ref_str.is_empty() {
                haystacks.push(ref_str.to_string());
            }
            if let Some(cn) = obj
                .get("collectorNumber")
                .or_else(|| obj.get("collectorNumberFormatedId"))
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
            {
                haystacks.push(cn.to_string());
                if let Some(caps) = cn_re.captures(cn) {
                    let set_part = caps[1].to_ascii_uppercase();
                    let rest = &caps[2];
                    let mut factions = Vec::new();
                    let ref_parts: Vec<&str> = ref_str.split('_').collect();
                    if ref_parts.len() >= 4
                        && ref_parts[3].len() == 2
                        && ref_parts[3].bytes().all(|b| b.is_ascii_alphabetic())
                    {
                        factions.push(ref_parts[3].to_ascii_uppercase());
                    }
                    let item_fac = obj
                        .get("faction")
                        .and_then(|f| {
                            f.as_str()
                                .or_else(|| f.get("code").and_then(Value::as_str))
                        })
                        .unwrap_or("");
                    if item_fac.len() == 2 && item_fac.bytes().all(|b| b.is_ascii_alphabetic()) {
                        let up = item_fac.to_ascii_uppercase();
                        if !factions.contains(&up) {
                            factions.push(up);
                        }
                    }
                    for fac in factions {
                        haystacks.push(format!("{set_part}-{fac}-{rest}"));
                    }
                }
            }
            !haystacks.is_empty() && search_matches(&haystacks.join(" "), q)
        })
        .collect()
}

fn is_out_of_faction(item: &Value) -> bool {
    let Some(obj) = item.as_object() else {
        return false;
    };
    let ref_str = obj
        .get("cardReference")
        .and_then(Value::as_str)
        .or_else(|| obj.get("reference").and_then(Value::as_str))
        .unwrap_or("");
    let parts: Vec<&str> = ref_str.split('_').collect();
    if parts.get(5).copied() == Some("R2") {
        return true;
    }
    let faction = obj.get("faction").and_then(|f| {
        f.as_str()
            .or_else(|| f.get("code").and_then(Value::as_str))
    });
    match (faction, parts.get(3).copied()) {
        (Some(f), Some(ref_fac)) if !f.is_empty() => f != ref_fac,
        _ => false,
    }
}

fn filter_items_by_out_of_faction(items: Vec<Value>, wanted: Option<bool>) -> Vec<Value> {
    let Some(want) = wanted else {
        return items;
    };
    items
        .into_iter()
        .filter(|it| is_out_of_faction(it) == want)
        .collect()
}

fn paginate_account_items(items: Vec<Value>, page: usize, per_page: usize, degraded: bool) -> PaginatedItems {
    let total = items.len();
    let last_page = if total > 0 {
        total.div_ceil(per_page)
    } else {
        1
    };
    let page = page.max(1);
    let offset = (page - 1).saturating_mul(per_page);
    let slice: Vec<Value> = if offset < total {
        items.into_iter().skip(offset).take(per_page).collect()
    } else {
        Vec::new()
    };
    PaginatedItems {
        member: slice,
        total_items: total,
        last_page,
        degraded: degraded.then_some(true),
    }
}

/// Convert a card from SearchApi into an ownership-search item (`cacUniqueAsOwnershipItem`).
fn unique_card_v2_as_ownership_item(card: &SearchCard, quantity: i64, locale: &str) -> Value {
    let pref = locale.get(..2).unwrap_or("en");
    let localized = |map: &Localized| -> Option<String> {
        for (k, v) in map {
            if !v.is_empty() && k.len() >= 2 && k[..2].eq_ignore_ascii_case(pref) {
                return Some(v.clone());
            }
        }
        map.get("en_US")
            .filter(|s| !s.is_empty())
            .cloned()
            .or_else(|| map.values().find(|s| !s.is_empty()).cloned())
    };
    let sub_types: Vec<Value> = card
        .card_sub_types
        .iter()
        .map(|s| Value::String(s.reference.clone()))
        .collect();
    let set_ref = if !card.set.reference.is_empty() {
        Some(card.set.reference.clone())
    } else {
        card.reference.split('_').nth(1).map(str::to_string)
    };
    let card_type_ref = card
        .card_type
        .as_ref()
        .map(|t| t.reference.as_str())
        .unwrap_or("CHARACTER");

    json!({
        "reference": card.reference,
        "cardReference": card.reference,
        "quantity": quantity,
        "isUnique": true,
        "name": localized(&card.name),
        "collectorNumber": card.collector_number,
        "imagePath": Value::Null,
        "set": set_ref,
        "faction": card.faction.code,
        "rarity": "UNIQUE",
        "cardType": card_type_ref,
        "variation": "standard",
        "subTypes": sub_types,
        "isBanned": card.is_banned,
        "isSuspended": card.is_suspended,
        "mainCost": card.main_cost,
        "recallCost": card.recall_cost,
        "forest": card.forest_power,
        "mountain": card.mountain_power,
        "ocean": card.ocean_power,
    })
}

const KEYWORD_CODES_JSON: &str =
    include_str!("../../../../../features/cards/data/keyword_codes.json");

fn keyword_codes() -> &'static HashMap<String, HashMap<String, String>> {
    static CODES: OnceLock<HashMap<String, HashMap<String, String>>> = OnceLock::new();
    CODES.get_or_init(|| {
        let raw = KEYWORD_CODES_JSON.trim_start_matches('\u{FEFF}');
        serde_json::from_str(raw).unwrap_or_default()
    })
}

/// Expand `[KEYWORD_CODE]` placeholders from uniques-search-api texts into localized printed labels
/// (`[FLEETING]` -> `[Fugace]`, `[TOUGH_7]` -> `[Coriace 7]`), matching `cacPrintKeywordCodes`.
fn expand_keyword_codes(text: &str, locale: &str) -> String {
    if text.is_empty() || !text.contains('[') {
        return text.to_string();
    }
    let codes = keyword_codes();
    if codes.is_empty() {
        return text.to_string();
    }
    let short = locale.get(..2).unwrap_or(locale).to_ascii_lowercase();
    static KW_RE: OnceLock<Regex> = OnceLock::new();
    static NUM_RE: OnceLock<Regex> = OnceLock::new();
    let kw_re = KW_RE.get_or_init(|| Regex::new(r"\[([A-Z][A-Z0-9_]*)\]").unwrap());
    let num_re = NUM_RE.get_or_init(|| Regex::new(r"^(.+?)_(\d+)$").unwrap());

    fn pick_label<'a>(entry: &'a HashMap<String, String>, short: &str) -> Option<&'a str> {
        entry
            .get(short)
            .or_else(|| entry.get("en"))
            .or_else(|| entry.values().next())
            .map(String::as_str)
            .filter(|s| !s.is_empty())
    }

    kw_re
        .replace_all(text, |caps: &regex::Captures<'_>| {
            let full = &caps[0];
            let code = &caps[1];
            if let Some(entry) = codes.get(code)
                && let Some(label) = pick_label(entry, &short)
            {
                return format!("[{label}]");
            }
            let (base, num) = if let Some(nm) = num_re.captures(code) {
                (nm[1].to_string(), nm[2].to_string())
            } else {
                (code.to_string(), String::new())
            };
            let parts: Vec<&str> = base.split('_').collect();
            for i in (1..=parts.len()).rev() {
                let prefix = parts[..i].join("_");
                let (entry, strip_one) = if let Some(e) = codes.get(&prefix) {
                    (Some(e), false)
                } else if let Some(e) = codes.get(&format!("{prefix}_1")) {
                    (Some(e), true)
                } else {
                    (None, false)
                };
                if let Some(e) = entry
                    && let Some(label) = pick_label(e, &short)
                {
                    let cleaned = if strip_one {
                        label
                            .trim_end_matches('1')
                            .trim_end_matches([' ', '\u{00A0}'])
                    } else {
                        label
                    };
                    return if !num.is_empty() {
                        format!("[{cleaned} {num}]")
                    } else {
                        format!("[{cleaned}]")
                    };
                }
            }
            full.to_string()
        })
        .into_owned()
}

/// Convert a card from SearchApi into the legacy `card:read` format.
fn adapt_card_v2(card: &SearchCard) -> Value {
    let to_short_map = |src: &Localized, expand_kw: bool| -> Value {
        normalize_short_locale_pairs(src.iter().map(|(k, v)| (k.as_str(), v.as_str())), expand_kw)
    };

    let rarity_ref = card
        .rarity
        .as_ref()
        .map(|r| r.reference.as_str())
        .unwrap_or("UNIQUE");
    let rarity_name = card
        .rarity
        .as_ref()
        .map(|r| r.name.as_str())
        .unwrap_or(rarity_ref);
    let card_type_ref = card
        .card_type
        .as_ref()
        .map(|t| t.reference.as_str())
        .unwrap_or("CHARACTER");
    let card_type_name = match card.card_type.as_ref().map(|t| &t.name) {
        Some(m) if !m.is_empty() => to_short_map(m, false),
        _ if card_type_ref == "CHARACTER" => json!({
            "en": "Character",
            "fr": "Personnage",
            "de": "Charakter",
            "es": "Personaje",
            "it": "Personaggio",
        }),
        _ => json!({}),
    };
    let sub_types: Vec<Value> = card
        .card_sub_types
        .iter()
        .map(|st| {
            json!({
                "reference": st.reference,
                "name": to_short_map(&st.name, false),
            })
        })
        .collect();
    let artists: Vec<Value> = if !card.artist.is_empty() {
        vec![json!({ "name": card.artist })]
    } else {
        Vec::new()
    };
    let legal_formats = card.legal_formats.clone().unwrap_or_default();

    let mut out = json!({
        "reference": card.reference,
        "name": to_short_map(&card.name, false),
        "faction": {
            "code": card.faction.code,
            "name": card.faction.name,
        },
        "rarity": {
            "reference": rarity_ref,
            "name": rarity_name,
        },
        "cardType": {
            "reference": card_type_ref,
            "name": card_type_name,
        },
        "cardSubTypes": sub_types,
        "set": {
            "reference": card.set.reference,
            "name": card.set.name,
            "code": card.set.code,
        },
        "mainCost": card.main_cost,
        "recallCost": card.recall_cost,
        "forestPower": card.forest_power,
        "mountainPower": card.mountain_power,
        "oceanPower": card.ocean_power,
        "mainEffect": to_short_map(&card.main_effect, true),
        "echoEffect": to_short_map(&card.echo_effect, true),
        "collectorNumberFormatedId": card.collector_number.as_deref().unwrap_or(""),
        "artists": artists,
        "isBanned": card.is_banned.unwrap_or(false),
        "isErrated": card.is_errated.unwrap_or(false),
        "isSuspended": card.is_suspended.unwrap_or(false),
        "hasCommunityImages": card.has_community_images,
        "imageVersion": card.image_version,
        "legalFormats": legal_formats,
    });
    if !legal_formats.is_empty()
        && let Some(obj) = out.as_object_mut()
    {
        let upper: Vec<Value> = legal_formats
            .iter()
            .map(|f| Value::String(f.to_ascii_uppercase()))
            .collect();
        obj.insert("gameplayFormat".to_string(), Value::Array(upper));
    }
    out
}

// ─── Route Handlers ──────────────────────────────────────────────────────────

/// `GET` / `HEAD` / `OPTIONS /api/cards/frontier-format` — exact port of `features/cards/api/frontier-format.php`.
pub async fn handle_frontier_format(
    state: &Arc<HostState>,
    _ctx: &SessionContext,
    method: &Method,
    settings: &HashMap<String, String>,
) -> Response {
    let format_id = state
        .resolve_uniques_frontier_format(settings)
        .await
        .unwrap_or_default();

    let mut resp = if *method == Method::OPTIONS {
        StatusCode::NO_CONTENT.into_response()
    } else {
        (
            StatusCode::OK,
            axum::Json(json!({ "frontierFormat": format_id })),
        )
            .into_response()
    };
    resp.headers_mut()
        .insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
    resp.headers_mut().insert(
        header::ACCESS_CONTROL_ALLOW_METHODS,
        HeaderValue::from_static("GET, HEAD, OPTIONS"),
    );
    resp.headers_mut()
        .insert(header::ACCESS_CONTROL_MAX_AGE, HeaderValue::from_static("86400"));
    resp.headers_mut()
        .insert(header::VARY, HeaderValue::from_static("Origin"));
    if *method != Method::OPTIONS {
        resp.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("public, max-age=300"),
        );
    }
    resp
}

/// `GET /api/rebuilder/community-builders` — exact port of `features/cards/api/community-builders.php`.
pub async fn handle_community_builders(
    state: &Arc<HostState>,
    ctx: &SessionContext,
    query: &MultiQuery,
) -> Response {
    let lang = match query.scalar("locale") {
        Some("fr") => "fr",
        Some("en") => "en",
        _ => ctx.ui_lang(),
    };
    let Some(ref db) = state.db else {
        return (StatusCode::OK, axum::Json(json!([]))).into_response();
    };

    let sql = db.q(sql!(
        "SELECT title, desc_en, desc_fr, image, url \
         FROM {community_builders} \
         WHERE is_visible = 1 ORDER BY sort_order ASC, created_at ASC"
    ));
    let rows = match sqlx::query(&sql).fetch_all(db.pool()).await {
        Ok(r) => r,
        Err(_) => {
            return ApiError::internal("Database error").into_response();
        }
    };

    let builders: Vec<Value> = rows
        .into_iter()
        .map(|r| {
            let desc_en: String = r
                .try_get::<Option<String>, _>("desc_en")
                .ok()
                .flatten()
                .unwrap_or_default();
            let desc_fr: String = r
                .try_get::<Option<String>, _>("desc_fr")
                .ok()
                .flatten()
                .unwrap_or_default();
            let description = if lang == "fr" && !desc_fr.is_empty() {
                desc_fr
            } else {
                desc_en
            };
            let image = r
                .try_get::<Option<String>, _>("image")
                .ok()
                .flatten()
                .filter(|s| !s.trim().is_empty())
                .map(|s| asset_url(&state.config.base_url, &s));
            json!({
                "title": r.try_get::<String, _>("title").unwrap_or_default(),
                "description": description,
                "image": image,
                "url": r.try_get::<String, _>("url").unwrap_or_default(),
            })
        })
        .collect();

    (StatusCode::OK, axum::Json(Value::Array(builders))).into_response()
}

/// `GET /api/rebuilder/my-deck-ids` — exact port of `features/cards/api/my-deck-ids.php`.
pub async fn handle_my_deck_ids(state: &Arc<HostState>, ctx: &mut SessionContext) -> Response {
    if !state.config.keycloak.is_enabled() {
        return ApiError::with_body(StatusCode::UNAUTHORIZED, json!({ "error": "unauthenticated" }))
            .into_response();
    }
    let Some(base) = state.config.services.proxy_target("decks") else {
        return ApiError::service_unavailable("Decks API not configured").into_response();
    };

    let url = format!("{base}/api/decks?page=1&itemsPerPage=1000");
    let res = authed_service_request(state, ctx, Method::GET, &url, None, 20).await;
    if res.unreachable || res.status == 0 {
        return ApiError::with_body(
            StatusCode::BAD_GATEWAY,
            json!({ "error": "service_unreachable" }),
        )
        .into_response();
    }
    if res.status == 401 && res.auth_expired {
        return ApiError::with_body(
            StatusCode::UNAUTHORIZED,
            json!({ "error": "decks_api", "status": 401 }),
        )
        .with_auth_expired()
        .into_response();
    }
    if !(200..300).contains(&res.status) {
        let st = StatusCode::from_u16(res.status).unwrap_or(StatusCode::BAD_GATEWAY);
        return ApiError::with_body(st, json!({ "error": "decks_api", "status": res.status }))
            .into_response();
    }
    let parsed = res
        .body
        .as_deref()
        .and_then(|b| serde_json::from_str::<Value>(b).ok());
    let items = parsed.as_ref().and_then(|v| {
        v.get("member")
            .or_else(|| v.get("hydra:member"))
            .or_else(|| v.get("data"))
            .or(Some(v))
            .and_then(Value::as_array)
    });
    let ids: Vec<Value> = items
        .map(|arr| {
            arr.iter()
                .filter_map(|d| d.get("id").and_then(Value::as_str))
                .filter(|s| !s.is_empty())
                .map(|s| Value::String(s.to_string()))
                .collect()
        })
        .unwrap_or_default();

    (StatusCode::OK, axum::Json(json!({ "ids": ids }))).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keyword_codes_expand_exact_and_suffixed_variants() {
        assert_eq!(expand_keyword_codes("Gain [FLEETING].", "en"), "Gain [Fleeting].");
        assert_eq!(expand_keyword_codes("Gagne [FLEETING].", "fr"), "Gagne [Fugace].");
        assert_eq!(expand_keyword_codes("[TOUGH_7]", "fr"), "[Coriace 7]");
        assert_eq!(expand_keyword_codes("[TOUGH_7]", "en"), "[Tough 7]");
        assert_eq!(expand_keyword_codes("[UNKNOWN_XYZ]", "en"), "[UNKNOWN_XYZ]");
    }

    #[test]
    fn stat_filters_send_bounds_or_a_list() {
        let filters = |query| stat_filters(&MultiQuery::parse(Some(query)), "mainCost");
        let pair = |k: &str, v: &str| (k.to_string(), v.to_string());
        assert_eq!(filters("mainCost=2"), [pair("mainCost[]", "2")]);
        assert_eq!(
            filters("mainCost[]=1&mainCost[]=x&mainCost[]=4"),
            [pair("mainCost[]", "1"), pair("mainCost[]", "4")]
        );
        assert_eq!(
            filters("mainCost[gte]=1&mainCost[lt]=4"),
            [pair("mainCost[gte]", "1"), pair("mainCost[lt]", "4")]
        );
        assert!(filters("recallCost=2").is_empty());
    }

    #[test]
    fn search_cards_become_legacy_cards() {
        // Fields that SearchApi leaves out when empty, or that older versions do not send.
        let minimal = json!({
            "reference": "ALT_TEST_B_AX_04_U_1",
            "name": { "en_US": "Test Bot", "fr_FR": "Robot Test" },
            "set": { "reference": "TEST", "name": "Test" },
            "faction": { "code": "AX", "name": "Axiom" },
        });
        let adapted = adapt_card_v2(&serde_json::from_value(minimal.clone()).unwrap());
        assert_eq!(adapted["name"], json!({ "en": "Test Bot", "fr": "Robot Test" }));
        assert_eq!(adapted["rarity"]["reference"], "UNIQUE");
        assert_eq!(adapted["cardType"]["name"]["fr"], "Personnage");
        assert_eq!(adapted["hasCommunityImages"], false);
        assert_eq!(adapted["imageVersion"], 0);
        assert!(adapted.get("gameplayFormat").is_none());

        let mut full = minimal;
        for (key, value) in [
            ("mainEffect", json!({ "en_US": "[FLEETING]", "fr_FR": "[FLEETING]" })),
            ("legalFormats", json!(["standard", "frontier"])),
            ("hasCommunityImages", json!(true)),
            ("imageVersion", json!(3)),
        ] {
            full[key] = value;
        }
        let adapted = adapt_card_v2(&serde_json::from_value(full).unwrap());
        assert_eq!(adapted["mainEffect"], json!({ "en": "[Fleeting]", "fr": "[Fugace]" }));
        assert_eq!(adapted["gameplayFormat"], json!(["STANDARD", "FRONTIER"]));
        assert_eq!(adapted["hasCommunityImages"], true);
        assert_eq!(adapted["imageVersion"], 3);
    }

    #[test]
    fn paginate_account_items_returns_empty_beyond_last_page() {
        let items: Vec<Value> = (1..=5).map(|i| json!({ "reference": format!("R{i}") })).collect();

        let p1 = paginate_account_items(items.clone(), 1, 2, false);
        assert_eq!(p1.total_items, 5);
        assert_eq!(p1.last_page, 3);
        assert_eq!(p1.member.len(), 2);
        assert_eq!(p1.member[0]["reference"], "R1");

        let p3 = paginate_account_items(items.clone(), 3, 2, false);
        assert_eq!(p3.member.len(), 1);
        assert_eq!(p3.member[0]["reference"], "R5");

        // Out-of-range page must return empty member instead of repeating page 3
        let p4 = paginate_account_items(items.clone(), 4, 2, false);
        assert_eq!(p4.total_items, 5);
        assert_eq!(p4.last_page, 3);
        assert!(p4.member.is_empty());

        // Page 0 normalizes to page 1; empty list has last_page = 1 and empty member
        let p0 = paginate_account_items(items, 0, 2, false);
        assert_eq!(p0.member.len(), 2);
        assert_eq!(p0.member[0]["reference"], "R1");

        let empty = paginate_account_items(Vec::new(), 1, 2, true);
        assert_eq!(empty.total_items, 0);
        assert_eq!(empty.last_page, 1);
        assert!(empty.member.is_empty());
        assert_eq!(empty.degraded, Some(true));
    }
}
