use std::collections::HashMap;
use std::sync::OnceLock;

use axum::Json;
use axum::body::Bytes;
use axum::extract::Path;
use axum::http::{StatusCode, header};
use chrono::{DateTime, NaiveDateTime, Utc};
use events_sync::{utc_offset_seconds_at, validate_iana_timezone};
use regex::Regex;
use safe_http::{SafeHttpPolicy, SystemDnsResolver, resolve_safe_url};
use serde::Deserialize;
use serde_json::{Value, json};
use sql_macros::sql;
use sqlx::Row;

use crate::api::admin::{
    AdminRead, AdminWrite, AdminWriteDb, admin_error, admin_validation_error, cap, db_err,
    parse_admin_json, row_bool, row_i64, section,
};
use crate::auth::session::unix_now;
use crate::error::AppError;

use super::is_feature_active_now;

const DCV_TZ: &str = "Europe/Paris";

// ---------------------------------------------------------------------------
// Deck Contest Vote Admin
// ---------------------------------------------------------------------------

/// Parse a `YYYY-MM-DD HH:MM:SS` or `YYYY-MM-DDTHH:MM` wall-clock time in `Europe/Paris`
/// into a UTC Unix timestamp (handling CET/CEST transitions cleanly via `events_sync`).
fn parse_paris_datetime_to_utc_ts(raw: &str) -> Option<(i64, NaiveDateTime)> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let naive = NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%d %H:%M:%S")
        .or_else(|_| NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%dT%H:%M:%S"))
        .or_else(|_| NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%dT%H:%M"))
        .ok()?;
    let approx_utc = naive.and_utc().timestamp();
    // Iterate twice to converge around CET/CEST transitions
    let tz = validate_iana_timezone(DCV_TZ)?;
    let off1 = DateTime::<Utc>::from_timestamp(approx_utc, 0)
        .map(|dt| utc_offset_seconds_at(tz, dt) as i64)
        .unwrap_or(3600);
    let guess1 = approx_utc - off1;
    let off2 = DateTime::<Utc>::from_timestamp(guess1, 0)
        .map(|dt| utc_offset_seconds_at(tz, dt) as i64)
        .unwrap_or(off1);
    Some((approx_utc - off2, naive))
}

fn compute_dcv_state(
    opens_raw: &str,
    closes_raw: &str,
    now_ts: i64,
) -> (&'static str, String, String) {
    let opens = parse_paris_datetime_to_utc_ts(opens_raw);
    let closes = parse_paris_datetime_to_utc_ts(closes_raw);
    let opens_input = opens
        .map(|(_, dt)| dt.format("%Y-%m-%dT%H:%M").to_string())
        .unwrap_or_default();
    let closes_input = closes
        .map(|(_, dt)| dt.format("%Y-%m-%dT%H:%M").to_string())
        .unwrap_or_default();

    let state = match (opens, closes) {
        (None, None) => "closed",
        (Some((o, _)), _) if now_ts < o => "before",
        (_, Some((c, _))) if now_ts > c => "closed",
        _ => "open",
    };
    (state, opens_input, closes_input)
}

pub(super) async fn get_deck_vote(
    admin: AdminRead<section::DeckVote>,
) -> Result<Json<Value>, AppError> {
    let feature_active = is_feature_active_now(&admin.state, &admin.ctx, "deck-vote").await;
    let opens_raw = admin.state.settings.get("dcv_opens_at", "").await;
    let closes_raw = admin.state.settings.get("dcv_closes_at", "").await;
    let (dcv_state, opens_at, closes_at) = compute_dcv_state(&opens_raw, &closes_raw, unix_now());

    let mut voters: i64 = 0;
    let mut factions: Vec<Value> = Vec::new();

    if let Some(ref db) = admin.state.db {
        let voters_sql = db.q(sql!(
            "SELECT COUNT(DISTINCT user_id) AS n FROM {plugin_dcv_votes} WHERE tier IS NOT NULL"
        ));
        voters = sqlx::query_scalar::<_, i64>(&voters_sql)
            .fetch_one(db.pool())
            .await
            .unwrap_or(0);

        let stats_sql = db.q(sql!(
            "SELECT deck_id, COUNT(tier) AS placed, CAST(COALESCE(SUM(tier), 0) AS SIGNED) AS points, \
                    CAST(AVG(tier) AS DOUBLE) AS mean, \
                    CAST(COALESCE(SUM(frustrating), 0) AS SIGNED) AS frustrating_n \
             FROM {plugin_dcv_votes} GROUP BY deck_id"
        ));
        let mut stats: HashMap<String, (i64, i64, Option<f64>, i64)> = HashMap::new();
        if let Ok(rows) = sqlx::query(&stats_sql).fetch_all(db.pool()).await {
            for r in rows {
                let did: String = r.try_get("deck_id").unwrap_or_default();
                let placed = row_i64(&r, "placed");
                let points = row_i64(&r, "points");
                let mean: Option<f64> = r.try_get("mean").ok().flatten();
                let frustrating = row_i64(&r, "frustrating_n");
                stats.insert(did, (placed, points, mean, frustrating));
            }
        }

        let decks_sql = db.q(sql!("SELECT * FROM {plugin_dcv_decks} ORDER BY position"));
        if let Ok(rows) = sqlx::query(&decks_sql).fetch_all(db.pool()).await {
            let mut faction_order: Vec<String> = Vec::new();
            let mut by_faction: HashMap<String, Vec<sqlx::mysql::MySqlRow>> = HashMap::new();
            for r in rows {
                let faction: String = r.try_get("faction").unwrap_or_default();
                if !by_faction.contains_key(&faction) {
                    faction_order.push(faction.clone());
                }
                by_faction.entry(faction).or_default().push(r);
            }

            for faction in faction_order {
                let Some(frows) = by_faction.remove(&faction) else {
                    continue;
                };
                let mut total_points: i64 = 0;
                for r in &frows {
                    if row_bool(r, "active") {
                        let did: String = r.try_get("id").unwrap_or_default();
                        total_points += stats.get(&did).map(|s| s.1).unwrap_or(0);
                    }
                }
                let mut deck_entries: Vec<(f64, Value)> = frows
                    .into_iter()
                    .map(|r| {
                        let did: String = r.try_get("id").unwrap_or_default();
                        let active = row_bool(&r, "active");
                        let (placed, points, mean, frustrating) =
                            stats.get(&did).copied().unwrap_or((0, 0, None, 0));
                        let share: Option<f64> = if active && total_points > 0 {
                            Some(points as f64 / total_points as f64)
                        } else {
                            None
                        };
                        let sort_key = share.unwrap_or(-1.0);
                        (
                            sort_key,
                            json!({
                                "id": did,
                                "faction": faction,
                                "hero": r.try_get::<String, _>("hero").unwrap_or_default(),
                                "author": r.try_get::<String, _>("author").unwrap_or_default(),
                                "difficulty": r.try_get::<String, _>("difficulty").unwrap_or_default(),
                                "archetype": r.try_get::<String, _>("archetype").unwrap_or_default(),
                                "url": r.try_get::<Option<String>, _>("url").ok().flatten().unwrap_or_default(),
                                "active": active,
                                "placed": placed,
                                "points": points,
                                "mean": mean,
                                "frustrating": frustrating,
                                "share": share,
                            }),
                        )
                    })
                    .collect();
                deck_entries
                    .sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
                let decks_json: Vec<Value> = deck_entries.into_iter().map(|(_, v)| v).collect();
                factions.push(json!({
                    "faction": faction,
                    "decks": decks_json,
                }));
            }
        }
    }

    Ok(Json(json!({
        "featureActive": feature_active,
        "state": dcv_state,
        "opensAt": opens_at,
        "closesAt": closes_at,
        "voters": voters,
        "factions": factions,
    })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeckVoteWindowPayload {
    #[serde(default)]
    opens_at: String,
    #[serde(default)]
    closes_at: String,
}

pub(super) async fn save_deck_vote_window(
    admin: AdminWrite<section::DeckVote, cap::Edit>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let payload: DeckVoteWindowPayload = parse_admin_json(&body)?;

    static DT_RE: OnceLock<Regex> = OnceLock::new();
    let dt_re = DT_RE.get_or_init(|| Regex::new(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$").unwrap());

    let opens_raw = payload.opens_at.trim();
    let closes_raw = payload.closes_at.trim();

    let opens = if opens_raw.is_empty() {
        None
    } else if !dt_re.is_match(opens_raw) {
        return Err(admin_validation_error(vec![
            "Invalid opening date format (use YYYY-MM-DDTHH:MM).".to_string(),
        ]));
    } else {
        Some(
            parse_paris_datetime_to_utc_ts(opens_raw)
                .ok_or_else(|| admin_validation_error(vec!["Invalid opening date.".to_string()]))?,
        )
    };

    let closes = if closes_raw.is_empty() {
        None
    } else if !dt_re.is_match(closes_raw) {
        return Err(admin_validation_error(vec![
            "Invalid closing date format (use YYYY-MM-DDTHH:MM).".to_string(),
        ]));
    } else {
        Some(
            parse_paris_datetime_to_utc_ts(closes_raw)
                .ok_or_else(|| admin_validation_error(vec!["Invalid closing date.".to_string()]))?,
        )
    };

    if let (Some((o_ts, _)), Some((c_ts, _))) = (opens, closes)
        && o_ts > c_ts
    {
        return Err(admin_validation_error(vec![
            "Opening date must be on or before closing date.".to_string(),
        ]));
    }

    let opens_db = opens
        .map(|(_, dt)| dt.format("%Y-%m-%d %H:%M:%S").to_string())
        .unwrap_or_default();
    let closes_db = closes
        .map(|(_, dt)| dt.format("%Y-%m-%d %H:%M:%S").to_string())
        .unwrap_or_default();

    if let Err(err) = admin
        .state
        .settings
        .set_many(&[
            ("dcv_opens_at", Some(&opens_db)),
            ("dcv_closes_at", Some(&closes_db)),
        ])
        .await
    {
        tracing::warn!(error = %err, "save dcv window settings failed");
        return Err(admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not save voting window settings.",
            "save_failed",
        ));
    }

    let (dcv_state, opens_out, closes_out) = compute_dcv_state(&opens_db, &closes_db, unix_now());
    Ok(Json(json!({
        "state": dcv_state,
        "opensAt": opens_out,
        "closesAt": closes_out,
    })))
}

pub(super) async fn toggle_deck_vote_deck(
    admin: AdminWriteDb<section::DeckVote, cap::Edit>,
    Path(id): Path<String>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();

    let upd = db.q(sql!("UPDATE {plugin_dcv_decks} SET active = 1 - active WHERE id = ?"));
    let res = sqlx::query(&upd)
        .bind(&id)
        .execute(db.pool())
        .await
        .map_err(db_err)?;
    if res.rows_affected() == 0 {
        return Err(admin_error(
            StatusCode::NOT_FOUND,
            "Deck not found.",
            "not_found",
        ));
    }

    let sel = db.q(sql!("SELECT active FROM {plugin_dcv_decks} WHERE id = ?"));
    let active = sqlx::query_scalar::<_, i8>(&sel)
        .bind(&id)
        .fetch_optional(db.pool())
        .await
        .ok()
        .flatten()
        .unwrap_or(0)
        != 0;
    Ok(Json(json!({ "id": id, "active": active })))
}

fn dcv_rarity_gem(reference: &str) -> String {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"_([CRUE])(?:_?\d+)?$").unwrap())
        .captures(&reference.trim().to_ascii_uppercase())
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().to_string())
        .unwrap_or_default()
}

fn compact_dcv_deck(api: &Value) -> Value {
    let hero_obj = api.get("stats").and_then(|s| s.get("hero"));
    let hero_name = hero_obj
        .and_then(|h| h.get("name"))
        .and_then(Value::as_str)
        .unwrap_or("");
    let hero_ref = hero_obj
        .and_then(|h| h.get("reference"))
        .and_then(Value::as_str)
        .unwrap_or("");
    let mut cards: Vec<(String, i64, String, Value)> = api
        .get("cards")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|c| {
            let ctype = c
                .get("cardTypeReference")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            if ctype == "HERO" {
                return None;
            }
            let name = c
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let qty = c.get("quantity").and_then(Value::as_i64).unwrap_or(1);
            let cost = c.get("mainCost").and_then(Value::as_i64).unwrap_or(0);
            let reference = c
                .get("cardReference")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let rarity = dcv_rarity_gem(&reference);
            Some((
                ctype.clone(),
                cost,
                name.clone(),
                json!({
                    "name": name,
                    "qty": qty,
                    "cost": cost,
                    "type": ctype,
                    "rarity": rarity,
                    "ref": reference,
                }),
            ))
        })
        .collect();
    cards.sort_by(|a, b| {
        a.0.cmp(&b.0)
            .then_with(|| a.1.cmp(&b.1))
            .then_with(|| a.2.cmp(&b.2))
    });
    let cards_json: Vec<Value> = cards.into_iter().map(|(_, _, _, v)| v).collect();
    json!({
        "hero": hero_name,
        "hero_ref": hero_ref,
        "cards": cards_json,
    })
}

pub(super) async fn refresh_deck_vote_decks(
    admin: AdminWriteDb<section::DeckVote, cap::Edit>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();

    let sel = db.q(sql!("SELECT id, deck_uuid FROM {plugin_dcv_decks} ORDER BY position"));
    let rows = sqlx::query(&sel)
        .fetch_all(db.pool())
        .await
        .map_err(db_err)?;
    let total = rows.len();

    let (base, client) = if !admin.state.config.services.decks_api_url.trim().is_empty() {
        (
            admin
                .state
                .config
                .services
                .decks_api_url
                .trim()
                .trim_end_matches('/')
                .to_string(),
            admin.state.http.clone(),
        )
    } else {
        let db_url = admin.state.settings.get("dcv_decks_api_url", "").await;
        let trimmed = db_url.trim().trim_end_matches('/');
        if !trimmed.is_empty() {
            let policy = SafeHttpPolicy {
                allowed_schemes: vec!["https".to_string()],
                allowed_ports: vec![443],
                forbid_query_or_fragment: true,
                ..SafeHttpPolicy::strict()
            };
            if let Ok(resolved) = resolve_safe_url(trimmed, &policy, &SystemDnsResolver).await {
                (
                    resolved.raw_url.trim_end_matches('/').to_string(),
                    admin.state.safe_http_https.clone(),
                )
            } else {
                (
                    "https://decks.alteredcore.org".to_string(),
                    admin.state.safe_http_https.clone(),
                )
            }
        } else {
            (
                "https://decks.alteredcore.org".to_string(),
                admin.state.http.clone(),
            )
        }
    };

    let upd = db.q(sql!("UPDATE {plugin_dcv_decks} SET data = ?, fetched_at = NOW() WHERE id = ?"));
    let mut refreshed = 0usize;

    for row in rows {
        let deck_id: String = row.try_get("id").unwrap_or_default();
        let deck_uuid: String = row.try_get("deck_uuid").unwrap_or_default();
        if deck_uuid.trim().is_empty() {
            continue;
        }
        let encoded_uuid = percent_encoding::utf8_percent_encode(
            deck_uuid.trim(),
            percent_encoding::NON_ALPHANUMERIC,
        );
        let mut lang_map = serde_json::Map::new();
        for lang in ["fr", "en"] {
            let url = format!("{base}/api/decks/{encoded_uuid}?locale={lang}&trackView=false");
            if let Ok(resp) = client
                .get(&url)
                .header(header::ACCEPT, "application/json")
                .send()
                .await
                && resp.status().is_success()
                && let Ok(api) = resp.json::<Value>().await
            {
                lang_map.insert(lang.to_string(), compact_dcv_deck(&api));
            }
        }
        if lang_map.len() == 2
            && let Ok(encoded) = serde_json::to_string(&Value::Object(lang_map))
            && sqlx::query(&upd)
                .bind(&encoded)
                .bind(&deck_id)
                .execute(db.pool())
                .await
                .is_ok()
        {
            refreshed += 1;
        }
    }

    Ok(Json(json!({ "refreshed": refreshed, "total": total })))
}
