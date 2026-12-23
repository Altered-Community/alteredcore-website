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
use serde_json::{Map, Value, json};
use sqlx::Row;
use uniques_http_api::{CardV2, CompareOp, CostPredicate};

use crate::api::features::{MultiQuery, authed_service_request};
use crate::api::site::{asset_url, search_matches};
use crate::auth::extractors::SessionContext;
use crate::error::ApiError;
use crate::state::HostState;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum SearchLookupError {
    /// Embedded SearchApi is enabled on this node and still warming up its initial snapshot.
    Warming,
    /// Embedded SearchApi query or blocking task failed.
    Failed,
}

impl SearchLookupError {
    fn into_response(self) -> Response {
        match self {
            Self::Warming => {
                let mut resp = ApiError::with_body(
                    StatusCode::SERVICE_UNAVAILABLE,
                    json!({ "error": "index_warming_up" }),
                )
                .into_response();
                resp.headers_mut()
                    .insert(header::RETRY_AFTER, HeaderValue::from_static("2"));
                resp
            }
            Self::Failed => ApiError::with_body(
                StatusCode::SERVICE_UNAVAILABLE,
                json!({ "error": "search_unavailable" }),
            )
            .into_response(),
        }
    }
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

fn build_cost_predicate(query: &MultiQuery, in_key: &str) -> Option<CostPredicate> {
    if let Some(sub) = query.sub_map(in_key) {
        let mut bounds = Vec::new();
        for (op_name, cmp) in [
            ("gte", CompareOp::Gte),
            ("lte", CompareOp::Lte),
            ("gt", CompareOp::Gt),
            ("lt", CompareOp::Lt),
        ] {
            if let Some(raw) = sub.get(op_name)
                && let Ok(n) = raw.trim().parse::<u8>()
            {
                bounds.push((cmp, n));
            }
        }
        if !bounds.is_empty() {
            return Some(CostPredicate::RangeBounds(bounds));
        }
    }
    let mut vals: Vec<u8> = query
        .values(in_key)
        .iter()
        .filter_map(|v| {
            let t = v.trim();
            (!t.is_empty() && t.bytes().all(|b| b.is_ascii_digit()))
                .then(|| t.parse::<u8>().ok())
                .flatten()
        })
        .collect();
    vals.sort_unstable();
    vals.dedup();
    match vals.len() {
        0 => None,
        1 => Some(CostPredicate::Exact(vals[0])),
        _ => Some(CostPredicate::AnyOf(vals)),
    }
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
                let n = obj.get(field).and_then(|v| {
                    v.as_i64()
                        .or_else(|| v.as_str().and_then(|s| s.trim().parse::<i64>().ok()))
                });
                n.is_some_and(|val| allowed.contains(&val))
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
            let main = obj.get("mainCost").and_then(|v| {
                v.as_i64()
                    .or_else(|| v.as_str().and_then(|s| s.trim().parse::<i64>().ok()))
            });
            let recall = obj.get("recallCost").and_then(|v| {
                v.as_i64()
                    .or_else(|| v.as_str().and_then(|s| s.trim().parse::<i64>().ok()))
            });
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

fn paginate_account_items(items: Vec<Value>, page: usize, per_page: usize) -> Value {
    let total = items.len();
    let last_page = if total > 0 {
        total.div_ceil(per_page)
    } else {
        1
    };
    let clamped = page.clamp(1, last_page);
    let offset = (clamped - 1) * per_page;
    let slice: Vec<Value> = items.into_iter().skip(offset).take(per_page).collect();
    json!({
        "member": slice,
        "totalItems": total,
        "lastPage": last_page,
    })
}

/// Convert a `CardV2` JSON object from SearchApi into an ownership-search item (`cacUniqueAsOwnershipItem`).
/// Map a [`CardV2`] struct directly to an ownership search item without JSON round-tripping.
fn unique_card_v2_as_ownership_item(card: &CardV2, quantity: i64, locale: &str) -> Value {
    let pref = locale.get(..2).unwrap_or("en");
    let localized = |map: &std::collections::BTreeMap<String, String>| -> Option<String> {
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

fn unique_v2_as_ownership_item(card: &Value, quantity: i64, locale: &str) -> Value {
    let ref_str = card
        .get("reference")
        .and_then(Value::as_str)
        .unwrap_or("");
    let localized = |map: Option<&Value>| -> Option<String> {
        let obj = map?.as_object()?;
        let pref = locale.get(..2).unwrap_or("en");
        for (k, v) in obj {
            if let Some(text) = v.as_str()
                && !text.is_empty()
                && k.len() >= 2
                && k[..2].eq_ignore_ascii_case(pref)
            {
                return Some(text.to_string());
            }
        }
        obj.get("en_US")
            .and_then(Value::as_str)
            .map(str::to_string)
            .or_else(|| {
                obj.values()
                    .find_map(|v| v.as_str().filter(|s| !s.is_empty()).map(str::to_string))
            })
    };

    let sub_types: Vec<Value> = card
        .get("cardSubTypes")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|s| s.get("reference").and_then(Value::as_str))
                .map(|r| Value::String(r.to_string()))
                .collect()
        })
        .unwrap_or_default();

    let set_ref = card
        .pointer("/set/reference")
        .and_then(Value::as_str)
        .map(str::to_string)
        .or_else(|| ref_str.split('_').nth(1).map(str::to_string));

    json!({
        "reference": ref_str,
        "cardReference": ref_str,
        "quantity": quantity,
        "isUnique": true,
        "name": localized(card.get("name")),
        "collectorNumber": card.get("collectorNumber").and_then(Value::as_str),
        "imagePath": Value::Null,
        "set": set_ref,
        "faction": card.pointer("/faction/code").and_then(Value::as_str),
        "rarity": "UNIQUE",
        "cardType": card.pointer("/cardType/reference").and_then(Value::as_str).unwrap_or("CHARACTER"),
        "variation": "standard",
        "subTypes": sub_types,
        "isBanned": card.get("isBanned").cloned().unwrap_or(Value::Null),
        "isSuspended": card.get("isSuspended").cloned().unwrap_or(Value::Null),
        "mainCost": card.get("mainCost").cloned().unwrap_or(Value::Null),
        "recallCost": card.get("recallCost").cloned().unwrap_or(Value::Null),
        "forest": card.get("forestPower").cloned().unwrap_or(Value::Null),
        "mountain": card.get("mountainPower").cloned().unwrap_or(Value::Null),
        "ocean": card.get("oceanPower").cloned().unwrap_or(Value::Null),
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

/// Convert a [`CardV2`] struct directly into legacy `card:read` format without JSON round-tripping.
fn adapt_card_v2(card: &CardV2) -> Value {
    let to_short_map = |src: &std::collections::BTreeMap<String, String>, expand_kw: bool| -> Value {
        let mut out = Map::new();
        for (k, v) in src {
            if !v.is_empty() && k.len() >= 2 {
                let short = k[..2].to_ascii_lowercase();
                let val_str = if expand_kw {
                    expand_keyword_codes(v, &short)
                } else {
                    v.clone()
                };
                out.insert(short, Value::String(val_str));
            }
        }
        Value::Object(out)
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

/// Convert `CardV2` JSON into legacy `card:read` format expected by `favorites-search` (`cacAdaptV2Card`).
fn adapt_v2_card(card: &Value) -> Value {
    let to_short_map = |val: Option<&Value>, expand_kw: bool| -> Value {
        let mut out = Map::new();
        if let Some(obj) = val.and_then(Value::as_object) {
            for (k, v) in obj {
                if let Some(s) = v.as_str()
                    && !s.is_empty()
                    && k.len() >= 2
                {
                    let short = k[..2].to_ascii_lowercase();
                    let val_str = if expand_kw {
                        expand_keyword_codes(s, &short)
                    } else {
                        s.to_string()
                    };
                    out.insert(short, Value::String(val_str));
                }
            }
        }
        Value::Object(out)
    };

    let ref_str = card.get("reference").and_then(Value::as_str).unwrap_or("");
    let rarity_ref = card
        .pointer("/rarity/reference")
        .and_then(Value::as_str)
        .unwrap_or("UNIQUE");
    let card_type_ref = card
        .pointer("/cardType/reference")
        .and_then(Value::as_str)
        .unwrap_or("CHARACTER");
    let card_type_name = match card.pointer("/cardType/name").and_then(Value::as_object) {
        Some(m) if !m.is_empty() => to_short_map(card.pointer("/cardType/name"), false),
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
        .get("cardSubTypes")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .map(|st| {
                    json!({
                        "reference": st.get("reference").and_then(Value::as_str).unwrap_or(""),
                        "name": to_short_map(st.get("name"), false),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let artists: Vec<Value> = card
        .get("artist")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(|a| vec![json!({ "name": a })])
        .unwrap_or_default();

    let legal_formats: Vec<String> = card
        .get("legalFormats")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(str::to_string))
                .collect()
        })
        .unwrap_or_default();

    let mut out = json!({
        "reference": ref_str,
        "name": to_short_map(card.get("name"), false),
        "faction": card.get("faction").cloned().unwrap_or(Value::Null),
        "rarity": {
            "reference": rarity_ref,
            "name": card.pointer("/rarity/name").and_then(Value::as_str).unwrap_or(rarity_ref),
        },
        "cardType": {
            "reference": card_type_ref,
            "name": card_type_name,
        },
        "cardSubTypes": sub_types,
        "set": card.get("set").cloned().unwrap_or(Value::Null),
        "mainCost": card.get("mainCost").cloned().unwrap_or(Value::Null),
        "recallCost": card.get("recallCost").cloned().unwrap_or(Value::Null),
        "forestPower": card.get("forestPower").cloned().unwrap_or(Value::Null),
        "mountainPower": card.get("mountainPower").cloned().unwrap_or(Value::Null),
        "oceanPower": card.get("oceanPower").cloned().unwrap_or(Value::Null),
        "mainEffect": to_short_map(card.get("mainEffect"), true),
        "echoEffect": to_short_map(card.get("echoEffect"), true),
        "collectorNumberFormatedId": card.get("collectorNumber").and_then(Value::as_str).unwrap_or(""),
        "artists": artists,
        "isBanned": card.get("isBanned").and_then(Value::as_bool).unwrap_or(false),
        "isErrated": card.get("isErrated").and_then(Value::as_bool).unwrap_or(false),
        "isSuspended": card.get("isSuspended").and_then(Value::as_bool).unwrap_or(false),
        "hasCommunityImages": card.get("hasCommunityImages").and_then(Value::as_bool).unwrap_or(false),
        "imageVersion": card.get("imageVersion").and_then(Value::as_i64).unwrap_or(0).max(0),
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
    _state: &Arc<HostState>,
    _ctx: SessionContext,
    method: &Method,
    settings: &HashMap<String, String>,
) -> Response {
    let format_id = settings
        .get("uniques_frontier_format")
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .unwrap_or("frontier_s04");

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
    ctx: SessionContext,
    query: &MultiQuery,
) -> Response {
    let lang = match query.scalar("locale") {
        Some("fr") => "fr",
        Some("en") => "en",
        _ => ctx.ui_lang(),
    };
    let Some(ref db) = state.db else {
        let mut resp = (StatusCode::OK, axum::Json(json!([]))).into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };

    let sql = db.q(
        "SELECT title, desc_en, desc_fr, image, url \
         FROM {community_builders} \
         WHERE is_visible = 1 ORDER BY sort_order ASC, created_at ASC",
    );
    let rows = match sqlx::query(&sql).fetch_all(db.pool()).await {
        Ok(r) => r,
        Err(_) => {
            let mut resp = ApiError::internal("Database error").into_response();
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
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

    let mut resp = (StatusCode::OK, axum::Json(Value::Array(builders))).into_response();
    ctx.commit(state, resp.headers_mut()).await;
    resp
}

/// `GET /api/rebuilder/my-deck-ids` — exact port of `features/cards/api/my-deck-ids.php`.
pub async fn handle_my_deck_ids(state: &Arc<HostState>, mut ctx: SessionContext) -> Response {
    if !state.config.keycloak.is_enabled() {
        let mut resp =
            ApiError::with_body(StatusCode::UNAUTHORIZED, json!({ "error": "unauthenticated" }))
                .into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    let Some(base) = state.config.services.proxy_target("decks") else {
        let mut resp = ApiError::service_unavailable("Decks API not configured").into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };

    let url = format!("{base}/api/decks?page=1&itemsPerPage=1000");
    let res = authed_service_request(state, &mut ctx, Method::GET, &url, None, 20).await;
    if res.unreachable || res.status == 0 {
        let mut resp = ApiError::with_body(
            StatusCode::BAD_GATEWAY,
            json!({ "error": "service_unreachable" }),
        )
        .into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    if res.status == 401 && res.auth_expired {
        let mut resp = ApiError::with_body(
            StatusCode::UNAUTHORIZED,
            json!({ "error": "decks_api", "status": 401 }),
        )
        .with_auth_expired()
        .into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    if !(200..300).contains(&res.status) {
        let st = StatusCode::from_u16(res.status).unwrap_or(StatusCode::BAD_GATEWAY);
        let mut resp =
            ApiError::with_body(st, json!({ "error": "decks_api", "status": res.status }))
                .into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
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

    let mut resp = (StatusCode::OK, axum::Json(json!({ "ids": ids }))).into_response();
    ctx.commit(state, resp.headers_mut()).await;
    resp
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
    fn adapt_v2_card_expands_effects_and_maps_locales() {
        let raw = json!({
            "reference": "ALT_TEST_B_AX_04_U_1",
            "name": { "en_US": "Test Bot", "fr_FR": "Robot Test" },
            "rarity": { "reference": "UNIQUE", "name": "Unique" },
            "cardType": { "reference": "CHARACTER" },
            "mainEffect": { "en_US": "[FLEETING]", "fr_FR": "[FLEETING]" },
            "echoEffect": { "en_US": "[TOUGH_3]", "fr_FR": "[TOUGH_3]" },
            "legalFormats": ["standard", "frontier"]
        });
        let adapted = adapt_v2_card(&raw);
        assert_eq!(adapted["name"]["en"], "Test Bot");
        assert_eq!(adapted["name"]["fr"], "Robot Test");
        assert_eq!(adapted["mainEffect"]["en"], "[Fleeting]");
        assert_eq!(adapted["mainEffect"]["fr"], "[Fugace]");
        assert_eq!(adapted["echoEffect"]["fr"], "[Coriace 3]");
        assert_eq!(adapted["gameplayFormat"], json!(["STANDARD", "FRONTIER"]));
    }
}
