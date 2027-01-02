use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use axum::http::{HeaderMap, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use content_html::raw_url_encode;
use serde_json::{Value, json};
use sql_macros::sql;
use sqlx::Row;

use crate::api::features::{MultiQuery, authed_service_request, relay_service_json};
use crate::api::site::{read_input_object, site_str};
use crate::auth::extractors::SessionContext;
use crate::error::ApiError;
use crate::state::HostState;

use super::search::hydrate_cards;
use super::{PaginatedItems, parse_pagination, require_service_base};

const MAX_FAV_REF_LEN: usize = 100;
const MAX_FAV_FACTION_LEN: usize = 8;
const MAX_FAV_CODE_LEN: usize = 16;

fn normalize_fav_ref(raw: &str) -> String {
    let up = raw.trim().to_ascii_uppercase();
    if up.len() <= MAX_FAV_REF_LEN
        && (up.starts_with("ALT_") || up.starts_with("FAN_"))
        && up.len() > 4
        && up.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
    {
        up
    } else {
        String::new()
    }
}

fn normalize_fav_code(raw: &str, max_len: usize) -> String {
    let up = raw.trim().to_ascii_uppercase();
    if up.len() <= max_len && up.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_') {
        up
    } else {
        String::new()
    }
}

/// `GET /api/cards/favorites-search` — exact port of `features/cards/api/favorites-search.php`.
pub async fn handle_favorites_search(
    state: &Arc<HostState>,
    ctx: &SessionContext,
    query: &MultiQuery,
) -> Response {
    let user_id = ctx.user_id();
    let (page, per_page) = parse_pagination(query, 30, 200);
    let raw_loc = query.scalar("locale").unwrap_or("en");
    let locale = if raw_loc.len() == 2 && raw_loc.bytes().all(|b| b.is_ascii_lowercase()) {
        raw_loc
    } else {
        "en"
    };

    let factions: Vec<String> = query
        .values("faction")
        .iter()
        .map(|s| normalize_fav_code(s, MAX_FAV_FACTION_LEN))
        .filter(|s| !s.is_empty())
        .collect();
    let rarities: Vec<String> = query
        .values("rarity")
        .iter()
        .map(|s| normalize_fav_code(s, MAX_FAV_CODE_LEN))
        .filter(|s| !s.is_empty())
        .collect();
    let raw_sets = {
        let s = query.values("set");
        if s.is_empty() {
            query.values("cardSet")
        } else {
            s
        }
    };
    let sets: Vec<String> = raw_sets
        .iter()
        .map(|s| normalize_fav_code(s, MAX_FAV_CODE_LEN))
        .filter(|s| !s.is_empty())
        .collect();
    let has_filter = !factions.is_empty() || !rarities.is_empty() || !sets.is_empty();

    let Some(ref db) = state.db else {
        return (
            StatusCode::OK,
            axum::Json(PaginatedItems {
                member: Vec::new(),
                total_items: 0,
                last_page: 1,
                degraded: None,
            }),
        )
            .into_response();
    };

    let bind_vals: Vec<&String> = factions.iter().chain(&rarities).chain(&sets).collect();

    macro_rules! filtered {
        ($sql:literal) => {
            db.q(sql!(
                $sql,
                by_faction = if factions.is_empty() { "" } else { " AND faction IN ({factions})" },
                by_rarity = if rarities.is_empty() { "" } else { " AND rarity IN ({rarities})" },
                by_set = if sets.is_empty() { "" } else { " AND card_set IN ({sets})" },
                factions = placeholders(factions.len()),
                rarities = placeholders(rarities.len()),
                sets = placeholders(sets.len())
            ))
        };
    }

    let count_sql = filtered!(
        "SELECT COUNT(*) AS n FROM {plugin_cac_favorites} WHERE user_id = ?{by_faction}{by_rarity}{by_set}"
    );
    let mut cq = sqlx::query_scalar::<_, i64>(&count_sql).bind(user_id);
    for &b in &bind_vals {
        cq = cq.bind(b);
    }
    let total = match cq.fetch_one(db.pool()).await {
        Ok(n) => n.max(0) as usize,
        Err(_) => {
            return ApiError::internal("Database error").into_response();
        }
    };

    let last_page = if total > 0 {
        total.div_ceil(per_page)
    } else {
        1
    };
    let clamped = page.clamp(1, last_page);
    let offset = (clamped - 1) * per_page;

    let page_sql = filtered!(
        "SELECT card_ref, (faction = '' OR rarity = '' OR card_set = '') AS needs_backfill \
         FROM {plugin_cac_favorites} \
         WHERE user_id = ?{by_faction}{by_rarity}{by_set} \
         ORDER BY created_at DESC, card_ref ASC \
         LIMIT ? OFFSET ?"
    );
    let mut pq = sqlx::query(&page_sql).bind(user_id);
    for &b in &bind_vals {
        pq = pq.bind(b);
    }
    pq = pq.bind(per_page as i64).bind(offset as i64);
    let rows = match pq.fetch_all(db.pool()).await {
        Ok(r) => r,
        Err(_) => {
            return ApiError::internal("Database error").into_response();
        }
    };

    let mut refs = Vec::with_capacity(rows.len());
    let mut needs_backfill: HashSet<String> = HashSet::new();
    for r in rows {
        let cref: String = r.try_get("card_ref").unwrap_or_default();
        let nb: i64 = r
            .try_get::<i64, _>("needs_backfill")
            .or_else(|_| r.try_get::<i32, _>("needs_backfill").map(i64::from))
            .unwrap_or(0);
        if nb != 0 {
            needs_backfill.insert(cref.clone());
        }
        refs.push(cref);
    }

    let hydrated = hydrate_cards(state, &refs, locale).await;
    let degraded = if let Some(ref err) = hydrated.search_error {
        tracing::warn!(
            error = ?err,
            "SearchApi unavailable during favorites-search; returning hydrated non-Uniques and reference stubs in degraded mode"
        );
        true
    } else {
        false
    };
    let mut by_ref: HashMap<String, Value> = HashMap::new();
    for c in hydrated.cards {
        if let Some(r) = c.get("reference").and_then(Value::as_str) {
            by_ref.insert(r.to_ascii_uppercase(), c);
        }
    }

    let mut member = Vec::with_capacity(refs.len());
    for r in refs {
        let key = r.to_ascii_uppercase();
        if let Some(card) = by_ref.get(&key) {
            member.push(card.clone());
            if !has_filter && needs_backfill.contains(&r) {
                let fac = normalize_fav_code(
                    card.pointer("/faction/code").and_then(Value::as_str).unwrap_or(""),
                    MAX_FAV_FACTION_LEN,
                );
                let rar = normalize_fav_code(
                    card.pointer("/rarity/reference")
                        .and_then(Value::as_str)
                        .unwrap_or(""),
                    MAX_FAV_CODE_LEN,
                );
                let set = normalize_fav_code(
                    card.pointer("/set/reference")
                        .and_then(Value::as_str)
                        .unwrap_or(""),
                    MAX_FAV_CODE_LEN,
                );
                if !fac.is_empty() || !rar.is_empty() || !set.is_empty() {
                    let upd = db.q(sql!(
                        "UPDATE {plugin_cac_favorites} \
                         SET faction  = CASE WHEN faction  = '' AND ? <> '' THEN ? ELSE faction  END, \
                             rarity   = CASE WHEN rarity   = '' AND ? <> '' THEN ? ELSE rarity   END, \
                             card_set = CASE WHEN card_set = '' AND ? <> '' THEN ? ELSE card_set END \
                         WHERE user_id = ? AND card_ref = ? \
                           AND (faction = '' OR rarity = '' OR card_set = '')"
                    ));
                    if let Err(err) = sqlx::query(&upd)
                        .bind(&fac)
                        .bind(&fac)
                        .bind(&rar)
                        .bind(&rar)
                        .bind(&set)
                        .bind(&set)
                        .bind(user_id)
                        .bind(&r)
                        .execute(db.pool())
                        .await
                    {
                        tracing::warn!(user_id, card_ref = %r, error = %err, "backfill favorite metadata failed");
                    }
                }
            }
        } else {
            member.push(json!({ "reference": r }));
        }
    }

    let payload = PaginatedItems {
        member,
        total_items: total,
        last_page,
        degraded: degraded.then_some(true),
    };
    (StatusCode::OK, axum::Json(payload)).into_response()
}

/// `POST /api/cards/favorites-toggle` — exact port of `features/cards/api/favorites-toggle.php`.
pub async fn handle_favorites_toggle(
    state: &Arc<HostState>,
    ctx: &SessionContext,
    headers: &HeaderMap,
    body: &[u8],
) -> Response {
    let user_id = ctx.user_id();
    let input = match read_input_object(headers, body) {
        Ok(m) => m,
        Err(err) => {
            return err.into_response();
        }
    };
    let raw_ref = site_str(input.get("card_ref"), "");
    let norm_ref = normalize_fav_ref(&raw_ref);
    if user_id <= 0 || norm_ref.is_empty() {
        return ApiError::with_body(
            StatusCode::BAD_REQUEST,
            json!({ "ok": false, "error": "Invalid ref", "code": "FT03" }),
        )
        .into_response();
    }

    let faction = normalize_fav_code(&site_str(input.get("faction"), ""), MAX_FAV_FACTION_LEN);
    let rarity = normalize_fav_code(&site_str(input.get("rarity"), ""), MAX_FAV_CODE_LEN);
    let card_set = normalize_fav_code(&site_str(input.get("card_set"), ""), MAX_FAV_CODE_LEN);

    let Some(ref db) = state.db else {
        return ApiError::with_body(
            StatusCode::INTERNAL_SERVER_ERROR,
            json!({ "ok": false, "error": "Unable to update favorite", "code": "FT05" }),
        )
        .into_response();
    };

    let del_sql = db.q(sql!("DELETE FROM {plugin_cac_favorites} WHERE user_id = ? AND card_ref = ?"));
    let favorited = match sqlx::query(&del_sql)
        .bind(user_id)
        .bind(&norm_ref)
        .execute(db.pool())
        .await
    {
        Ok(res) if res.rows_affected() > 0 => false,
        Ok(_) => {
            let ins_sql = db.q(sql!(
                "INSERT INTO {plugin_cac_favorites} (user_id, card_ref, faction, rarity, card_set, created_at) \
                 VALUES (?, ?, ?, ?, ?, NOW()) \
                 ON DUPLICATE KEY UPDATE faction = VALUES(faction), rarity = VALUES(rarity), card_set = VALUES(card_set)"
            ));
            match sqlx::query(&ins_sql)
                .bind(user_id)
                .bind(&norm_ref)
                .bind(&faction)
                .bind(&rarity)
                .bind(&card_set)
                .execute(db.pool())
                .await
            {
                Ok(_) => true,
                Err(_) => {
                    return ApiError::with_body(
                        StatusCode::INTERNAL_SERVER_ERROR,
                        json!({ "ok": false, "error": "Unable to update favorite", "code": "FT05" }),
                    )
                    .into_response();
                }
            }
        }
        Err(_) => {
            return ApiError::with_body(
                StatusCode::INTERNAL_SERVER_ERROR,
                json!({ "ok": false, "error": "Unable to update favorite", "code": "FT05" }),
            )
            .into_response();
        }
    };

    (
        StatusCode::OK,
        axum::Json(json!({ "ok": true, "favorited": favorited, "ref": norm_ref })),
    )
        .into_response()
}

/// `GET /api/cards/playset` — exact port of `features/cards/api/playset.php`.
pub async fn handle_playset(
    state: &Arc<HostState>,
    ctx: &mut SessionContext,
    query: &MultiQuery,
) -> Response {
    let base = match require_service_base(state, "collection", "Collection API") {
        Ok(b) => b,
        Err(err) => return err.into_response(),
    };
    let loc = query.scalar("locale").unwrap_or("en");
    let mut parts = vec![format!("locale={}", raw_url_encode(loc))];
    for v in query.values("rarity") {
        if matches!(v.as_str(), "COMMON" | "RARE" | "EXALTED") {
            parts.push(format!("rarity[]={}", raw_url_encode(&v)));
        }
    }
    let url = format!("{base}/api/collection/playset?{}", parts.join("&"));
    let res = authed_service_request(state, ctx, Method::GET, &url, None, 15).await;
    relay_service_json(res, "Collection API error")
}

/// `GET /api/cards/playset-cards` — exact port of `features/cards/api/playset-cards.php`.
pub async fn handle_playset_cards(
    state: &Arc<HostState>,
    ctx: &mut SessionContext,
    query: &MultiQuery,
) -> Response {
    let base = match require_service_base(state, "collection", "Collection API") {
        Ok(b) => b,
        Err(err) => return err.into_response(),
    };
    let loc = query.scalar("locale").unwrap_or("en");
    let (page, per_page) = parse_pagination(query, 30, 100);

    let mut parts = vec![
        format!("locale={}", raw_url_encode(loc)),
        format!("page={page}"),
        format!("itemsPerPage={per_page}"),
    ];
    for key in ["cardSet", "faction", "cardType", "rarity", "copies"] {
        for v in query.values(key) {
            parts.push(format!("{key}[]={}", raw_url_encode(&v)));
        }
    }
    if let Some(name) = query.scalar("name").filter(|s| !s.is_empty()) {
        parts.push(format!("name={}", raw_url_encode(name)));
    }

    let url = format!("{base}/api/collection/playset/cards?{}", parts.join("&"));
    let res = authed_service_request(state, ctx, Method::GET, &url, None, 15).await;
    relay_service_json(res, "Collection API error")
}
