use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use axum::http::{HeaderMap, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use content_html::raw_url_encode;
use serde_json::{Value, json};
use sqlx::Row;

use crate::api::features::{MultiQuery, authed_service_request, relay_service_json};
use crate::api::site::{read_input_object, site_str};
use crate::auth::extractors::SessionContext;
use crate::error::ApiError;
use crate::state::HostState;

use super::search::hydrate_cards;
use super::search_error;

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
    ctx: SessionContext,
    query: &MultiQuery,
) -> Response {
    let user_id = ctx.user_id();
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
        let mut resp = (
            StatusCode::OK,
            axum::Json(json!({ "member": [], "totalItems": 0, "lastPage": 1 })),
        )
            .into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };

    let mut where_sql = String::new();
    let mut bind_vals: Vec<String> = Vec::new();
    for (col, list) in [
        ("faction", &factions),
        ("rarity", &rarities),
        ("card_set", &sets),
    ] {
        if !list.is_empty() {
            let ph = vec!["?"; list.len()].join(",");
            where_sql.push_str(&format!(" AND {col} IN ({ph})"));
            bind_vals.extend(list.iter().cloned());
        }
    }

    let count_sql = db.q(&format!(
        "SELECT COUNT(*) FROM {{plugin_cac_favorites}} WHERE user_id = ?{where_sql}"
    ));
    let mut cq = sqlx::query_scalar::<_, i64>(&count_sql).bind(user_id);
    for b in &bind_vals {
        cq = cq.bind(b);
    }
    let total = match cq.fetch_one(db.pool()).await {
        Ok(n) => n.max(0) as usize,
        Err(_) => {
            let mut resp = ApiError::internal("Database error").into_response();
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        }
    };

    let last_page = if total > 0 {
        total.div_ceil(per_page)
    } else {
        1
    };
    let clamped = page.clamp(1, last_page);
    let offset = (clamped - 1) * per_page;

    let page_sql = db.q(&format!(
        "SELECT card_ref, (faction = '' OR rarity = '' OR card_set = '') AS needs_backfill \
         FROM {{plugin_cac_favorites}} \
         WHERE user_id = ?{where_sql} \
         ORDER BY created_at DESC, card_ref ASC \
         LIMIT ? OFFSET ?"
    ));
    let mut pq = sqlx::query(&page_sql).bind(user_id);
    for b in &bind_vals {
        pq = pq.bind(b);
    }
    pq = pq.bind(per_page as i64).bind(offset as i64);
    let rows = match pq.fetch_all(db.pool()).await {
        Ok(r) => r,
        Err(_) => {
            let mut resp = ApiError::internal("Database error").into_response();
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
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
    if let Some(err) = hydrated.search_error {
        let mut resp = search_error(&err).into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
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
                    let upd = db.q(
                        "UPDATE {plugin_cac_favorites} \
                         SET faction  = CASE WHEN faction  = '' AND ? <> '' THEN ? ELSE faction  END, \
                             rarity   = CASE WHEN rarity   = '' AND ? <> '' THEN ? ELSE rarity   END, \
                             card_set = CASE WHEN card_set = '' AND ? <> '' THEN ? ELSE card_set END \
                         WHERE user_id = ? AND card_ref = ? \
                           AND (faction = '' OR rarity = '' OR card_set = '')",
                    );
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

    let mut resp = (
        StatusCode::OK,
        axum::Json(json!({
            "member": member,
            "totalItems": total,
            "lastPage": last_page,
        })),
    )
        .into_response();
    ctx.commit(state, resp.headers_mut()).await;
    resp
}

/// `POST /api/cards/favorites-toggle` — exact port of `features/cards/api/favorites-toggle.php`.
pub async fn handle_favorites_toggle(
    state: &Arc<HostState>,
    ctx: SessionContext,
    headers: &HeaderMap,
    body: &[u8],
) -> Response {
    let user_id = ctx.user_id();
    let input = match read_input_object(headers, body) {
        Ok(m) => m,
        Err(err) => {
            let mut resp = err.into_response();
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        }
    };
    let raw_ref = site_str(input.get("card_ref"), "");
    let norm_ref = normalize_fav_ref(&raw_ref);
    if user_id <= 0 || norm_ref.is_empty() {
        let mut resp = ApiError::with_body(
            StatusCode::BAD_REQUEST,
            json!({ "ok": false, "error": "Invalid ref", "code": "FT03" }),
        )
        .into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }

    let faction = normalize_fav_code(&site_str(input.get("faction"), ""), MAX_FAV_FACTION_LEN);
    let rarity = normalize_fav_code(&site_str(input.get("rarity"), ""), MAX_FAV_CODE_LEN);
    let card_set = normalize_fav_code(&site_str(input.get("card_set"), ""), MAX_FAV_CODE_LEN);

    let Some(ref db) = state.db else {
        let mut resp = ApiError::with_body(
            StatusCode::INTERNAL_SERVER_ERROR,
            json!({ "ok": false, "error": "Unable to update favorite", "code": "FT05" }),
        )
        .into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };

    let del_sql = db.q("DELETE FROM {plugin_cac_favorites} WHERE user_id = ? AND card_ref = ?");
    let favorited = match sqlx::query(&del_sql)
        .bind(user_id)
        .bind(&norm_ref)
        .execute(db.pool())
        .await
    {
        Ok(res) if res.rows_affected() > 0 => false,
        Ok(_) => {
            let ins_sql = db.q(
                "INSERT INTO {plugin_cac_favorites} (user_id, card_ref, faction, rarity, card_set, created_at) \
                 VALUES (?, ?, ?, ?, ?, NOW()) \
                 ON DUPLICATE KEY UPDATE faction = VALUES(faction), rarity = VALUES(rarity), card_set = VALUES(card_set)",
            );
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
                    let mut resp = ApiError::with_body(
                        StatusCode::INTERNAL_SERVER_ERROR,
                        json!({ "ok": false, "error": "Unable to update favorite", "code": "FT05" }),
                    )
                    .into_response();
                    ctx.commit(state, resp.headers_mut()).await;
                    return resp;
                }
            }
        }
        Err(_) => {
            let mut resp = ApiError::with_body(
                StatusCode::INTERNAL_SERVER_ERROR,
                json!({ "ok": false, "error": "Unable to update favorite", "code": "FT05" }),
            )
            .into_response();
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        }
    };

    let mut resp = (
        StatusCode::OK,
        axum::Json(json!({ "ok": true, "favorited": favorited, "ref": norm_ref })),
    )
        .into_response();
    ctx.commit(state, resp.headers_mut()).await;
    resp
}

/// `GET /api/cards/playset` — exact port of `features/cards/api/playset.php`.
pub async fn handle_playset(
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
    let loc = query.scalar("locale").unwrap_or("en");
    let mut parts = vec![format!("locale={}", raw_url_encode(loc))];
    for v in query.values("rarity") {
        if matches!(v.as_str(), "COMMON" | "RARE" | "EXALTED") {
            parts.push(format!("rarity[]={}", raw_url_encode(&v)));
        }
    }
    let url = format!("{base}/api/collection/playset?{}", parts.join("&"));
    let res = authed_service_request(state, &mut ctx, Method::GET, &url, None, 15).await;
    let mut resp = relay_service_json(res, "Collection API error");
    ctx.commit(state, resp.headers_mut()).await;
    resp
}

/// `GET /api/cards/playset-cards` — exact port of `features/cards/api/playset-cards.php`.
pub async fn handle_playset_cards(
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
    let loc = query.scalar("locale").unwrap_or("en");
    let page = query
        .scalar("page")
        .and_then(|s| s.parse::<u32>().ok())
        .unwrap_or(1)
        .max(1);
    let per_page = query
        .scalar("itemsPerPage")
        .and_then(|s| s.parse::<u32>().ok())
        .unwrap_or(30)
        .clamp(1, 100);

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
    let res = authed_service_request(state, &mut ctx, Method::GET, &url, None, 15).await;
    let mut resp = relay_service_json(res, "Collection API error");
    ctx.commit(state, resp.headers_mut()).await;
    resp
}
