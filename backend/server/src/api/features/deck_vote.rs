use std::collections::HashMap;
use std::sync::Arc;

use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use chrono::{DateTime, FixedOffset, NaiveDateTime, Utc};
use content_html::raw_url_encode;
use deck_image::CardRef;
use safe_http::{SafeHttpPolicy, SystemDnsResolver, resolve_safe_url};
use serde_json::{Map, Value, json};
use sqlx::Row;

use crate::api::{API_JSON_MAX_BODY, decode_json_body};
use crate::auth::extractors::SessionContext;
use crate::auth::session::unix_now;
use crate::db::Database;
use crate::policy::features::FeaturePolicy;
use crate::state::HostState;

const DCV_TIERS: &[(i64, &str)] = &[(5, "S"), (4, "A"), (3, "B"), (2, "C"), (1, "D")];

/// Convert a UTC instant into `Europe/Paris` wall-clock time with exact IANA DST offset via `events_sync`.
fn utc_to_paris(utc: DateTime<Utc>) -> DateTime<FixedOffset> {
    let paris_tz = events_sync::resolve_bga_datetime_source_tz(&Map::new(), None);
    let secs = events_sync::utc_offset_seconds_at(paris_tz, utc);
    let offset = FixedOffset::east_opt(secs).expect("valid Europe/Paris offset");
    utc.with_timezone(&offset)
}

fn parse_paris_datetime(raw: Option<&str>) -> Option<DateTime<FixedOffset>> {
    let s = raw?.trim();
    if s.is_empty() {
        return None;
    }
    if let Ok(dt) = DateTime::parse_from_rfc3339(s) {
        return Some(utc_to_paris(dt.with_timezone(&Utc)));
    }
    let naive = NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M:%S")
        .or_else(|_| NaiveDateTime::parse_from_str(s, "%Y-%m-%dT%H:%M:%S"))
        .or_else(|_| NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M"))
        .ok()?;
    let paris_tz = events_sync::resolve_bga_datetime_source_tz(&Map::new(), None);
    let iso_naive = naive.format("%Y-%m-%dT%H:%M:%S").to_string();
    let utc_iso = events_sync::bga_start_instant_iso(Some(&iso_naive), paris_tz)?;
    let utc = DateTime::parse_from_rfc3339(&utc_iso)
        .ok()?
        .with_timezone(&Utc);
    Some(utc_to_paris(utc))
}

pub fn dcv_window(
    settings: &HashMap<String, String>,
) -> (Option<DateTime<FixedOffset>>, Option<DateTime<FixedOffset>>) {
    let opens = parse_paris_datetime(settings.get("dcv_opens_at").map(String::as_str));
    let closes = parse_paris_datetime(settings.get("dcv_closes_at").map(String::as_str));
    (opens, closes)
}

/// `'before' | 'open' | 'closed'`. Fails closed when both bounds are missing/invalid.
pub fn dcv_state(settings: &HashMap<String, String>, now_utc: DateTime<Utc>) -> &'static str {
    let (opens, closes) = dcv_window(settings);
    if opens.is_none() && closes.is_none() {
        return "closed";
    }
    if let Some(o) = opens
        && now_utc < o.with_timezone(&Utc)
    {
        return "before";
    }
    if let Some(c) = closes
        && now_utc > c.with_timezone(&Utc)
    {
        return "closed";
    }
    "open"
}

/// Per-user/IP sliding-window in-memory rate limiter (60 votes / 60s, matching `dcvVoteRateLimitAllow`).
fn dcv_rate_limit_allow(state: &HostState, user_id: i64, ip_hash: &str, now: i64) -> bool {
    let mut map = state
        .dcv_vote_buckets
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    let key = if user_id > 0 {
        format!("u:{user_id}")
    } else {
        format!("ip:{ip_hash}")
    };
    let cutoff = now - 60;
    let stamps = map.entry(key).or_default();
    while let Some(&front) = stamps.front() {
        if front <= cutoff {
            stamps.pop_front();
        } else {
            break;
        }
    }
    if stamps.len() >= 60 {
        return false;
    }
    stamps.push_back(now);
    if map.len() > 2048 {
        map.retain(|_, q| q.back().is_some_and(|&t| t > cutoff));
    }
    true
}

#[derive(Debug, Clone)]
struct DcvDeckRow {
    id: String,
    faction: String,
    hero: String,
    author: String,
    difficulty: String,
    archetype: String,
    url: String,
    deck_uuid: String,
    explanation: String,
    data: Option<String>,
}

async fn load_active_decks(db: &Database) -> Vec<DcvDeckRow> {
    let sql = db.q(
        "SELECT id, faction, hero, author, difficulty, archetype, url, deck_uuid, explanation, data \
         FROM {plugin_dcv_decks} WHERE active = 1 ORDER BY position ASC",
    );
    sqlx::query(&sql)
        .fetch_all(db.pool())
        .await
        .unwrap_or_default()
        .into_iter()
        .map(|r| DcvDeckRow {
            id: r.try_get("id").unwrap_or_default(),
            faction: r.try_get("faction").unwrap_or_default(),
            hero: r.try_get("hero").unwrap_or_default(),
            author: r.try_get("author").unwrap_or_default(),
            difficulty: r.try_get("difficulty").unwrap_or_default(),
            archetype: r.try_get("archetype").unwrap_or_default(),
            url: r.try_get("url").unwrap_or_default(),
            deck_uuid: r.try_get("deck_uuid").unwrap_or_default(),
            explanation: r
                .try_get::<Option<String>, _>("explanation")
                .ok()
                .flatten()
                .unwrap_or_default(),
            data: r.try_get::<Option<String>, _>("data").ok().flatten(),
        })
        .collect()
}

fn compact_deck_from_api(api: &Value) -> Value {
    let hero = api.pointer("/stats/hero");
    let hero_name = hero
        .and_then(|h| h.get("name"))
        .and_then(Value::as_str)
        .unwrap_or("");
    let hero_ref = hero
        .and_then(|h| h.get("reference"))
        .and_then(Value::as_str)
        .unwrap_or("");

    let mut cards: Vec<(String, i64, String, Value)> = Vec::new();
    if let Some(arr) = api.get("cards").and_then(Value::as_array) {
        for c in arr {
            let ctype = c
                .get("cardTypeReference")
                .and_then(Value::as_str)
                .unwrap_or("");
            if ctype == "HERO" {
                continue;
            }
            let name = c.get("name").and_then(Value::as_str).unwrap_or("");
            let qty = c.get("quantity").and_then(Value::as_i64).unwrap_or(1);
            let cost = c.get("mainCost").and_then(Value::as_i64).unwrap_or(0);
            let reference = c.get("cardReference").and_then(Value::as_str).unwrap_or("");
            let rarity = CardRef::parse(reference)
                .map(|r| r.rarity_gem)
                .unwrap_or_default();
            cards.push((
                ctype.to_string(),
                cost,
                name.to_string(),
                json!({
                    "name": name,
                    "qty": qty,
                    "cost": cost,
                    "type": ctype,
                    "rarity": rarity,
                    "ref": reference,
                }),
            ));
        }
    }
    cards.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.cmp(&b.1)).then(a.2.cmp(&b.2)));
    let sorted: Vec<Value> = cards.into_iter().map(|(_, _, _, v)| v).collect();
    json!({
        "hero": hero_name,
        "hero_ref": hero_ref,
        "cards": sorted,
    })
}

async fn resolve_decks_api_target<'a>(
    state: &'a HostState,
    settings: &HashMap<String, String>,
) -> (String, &'a reqwest::Client) {
    let env_url = state
        .config
        .services
        .decks_api_url
        .trim()
        .trim_end_matches('/');
    if !env_url.is_empty() {
        return (env_url.to_string(), &state.http);
    }
    if let Some(db_url) = settings
        .get("dcv_decks_api_url")
        .map(|s| s.trim().trim_end_matches('/'))
        .filter(|s| !s.is_empty())
    {
        let policy = SafeHttpPolicy {
            allowed_schemes: vec!["https".to_string()],
            allowed_ports: vec![443],
            forbid_query_or_fragment: true,
            ..SafeHttpPolicy::strict()
        };
        if let Ok(resolved) = resolve_safe_url(db_url, &policy, &SystemDnsResolver).await {
            return (
                resolved.raw_url.trim_end_matches('/').to_string(),
                &state.safe_http_https,
            );
        }
    }
    ("https://decks.alteredcore.org".to_string(), &state.safe_http_https)
}

/// Lazily hydrate any decks missing cached `"hero_ref"` decklists, with 180s failure backoff.
async fn fill_missing_decks(
    state: &HostState,
    db: &Database,
    settings: &HashMap<String, String>,
    decks: Vec<DcvDeckRow>,
) -> Vec<DcvDeckRow> {
    let missing: Vec<&DcvDeckRow> = decks
        .iter()
        .filter(|d| {
            !d.deck_uuid.is_empty()
                && !d.data.as_deref().unwrap_or("").contains("\"hero_ref\"")
        })
        .collect();
    if missing.is_empty() {
        return decks;
    }

    let now = unix_now();
    {
        let last = *state
            .dcv_hydrate_last_fail
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if last > 0 && (now - last) < 180 {
            return decks;
        }
    }

    let (base, http) = resolve_decks_api_target(state, settings).await;
    let mut refreshed = 0usize;
    let upd_sql = db.q("UPDATE {plugin_dcv_decks} SET data = ?, fetched_at = NOW() WHERE id = ?");

    for d in &missing {
        let enc_uuid = raw_url_encode(&d.deck_uuid);
        let url_fr = format!("{base}/api/decks/{enc_uuid}?locale=fr");
        let url_en = format!("{base}/api/decks/{enc_uuid}?locale=en");
        let (r_fr, r_en) = tokio::join!(
            http.get(&url_fr).header(header::ACCEPT, "application/json").send(),
            http.get(&url_en).header(header::ACCEPT, "application/json").send()
        );
        let fr_val = match r_fr {
            Ok(r) if r.status().is_success() => r.json::<Value>().await.ok(),
            _ => None,
        };
        let en_val = match r_en {
            Ok(r) if r.status().is_success() => r.json::<Value>().await.ok(),
            _ => None,
        };
        if let (Some(fr), Some(en)) = (fr_val, en_val) {
            let blob = json!({
                "fr": compact_deck_from_api(&fr),
                "en": compact_deck_from_api(&en),
            });
            if let Ok(encoded) = serde_json::to_string(&blob)
                && sqlx::query(&upd_sql)
                    .bind(&encoded)
                    .bind(&d.id)
                    .execute(db.pool())
                    .await
                    .is_ok()
            {
                refreshed += 1;
            }
        }
    }

    if refreshed < missing.len() {
        *state
            .dcv_hydrate_last_fail
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = now;
    } else {
        *state
            .dcv_hydrate_last_fail
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = 0;
    }

    if refreshed == 0 {
        decks
    } else {
        load_active_decks(db).await
    }
}

async fn count_placed_votes(db: &Database, user_id: i64) -> i64 {
    let sql = db.q(
        "SELECT COUNT(*) FROM {plugin_dcv_votes} v \
         JOIN {plugin_dcv_decks} d ON d.id = v.deck_id \
         WHERE v.user_id = ? AND v.tier IS NOT NULL AND d.active = 1",
    );
    sqlx::query_scalar::<_, i64>(&sql)
        .bind(user_id)
        .fetch_one(db.pool())
        .await
        .unwrap_or(0)
}

/// `GET /api/deck-vote/state` — exact port of `features/deck-vote/api/state.php`.
pub async fn handle_state(
    state: &Arc<HostState>,
    ctx: SessionContext,
    settings: &HashMap<String, String>,
    policy: &FeaturePolicy,
) -> Response {
    let lang = ctx.ui_lang();
    let user_id = ctx.user_id();
    let now_utc = Utc::now();
    let poll_state = dcv_state(settings, now_utc);
    let (opens, _) = dcv_window(settings);
    let opens_at = opens.map(|dt| dt.format("%d/%m/%Y %H:%M").to_string());

    let mut decks_json = Vec::new();
    let mut votes_map = Map::new();
    let mut placed: i64 = 0;

    if let Some(ref db) = state.db {
        let rows = fill_missing_decks(state, db, settings, load_active_decks(db).await).await;
        for d in rows {
            let parsed_lang: Option<Value> = d
                .data
                .as_deref()
                .and_then(|s| serde_json::from_str::<Value>(s).ok())
                .and_then(|v| v.get(lang).cloned());
            let url = if !d.url.is_empty() && policy.is_url_blocked(&d.url) {
                String::new()
            } else {
                d.url.clone()
            };
            let archetypes: Vec<String> = d
                .archetype
                .split('/')
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect();
            let hero = parsed_lang
                .as_ref()
                .and_then(|v| v.get("hero"))
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .unwrap_or(&d.hero);
            let hero_ref = parsed_lang
                .as_ref()
                .and_then(|v| v.get("hero_ref"))
                .and_then(Value::as_str)
                .unwrap_or("");
            let cards = parsed_lang
                .as_ref()
                .and_then(|v| v.get("cards"))
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();

            decks_json.push(json!({
                "id": d.id,
                "faction": d.faction,
                "author": d.author,
                "difficulty": d.difficulty,
                "archetypes": archetypes,
                "url": url,
                "explanation": d.explanation,
                "hero": hero,
                "heroRef": hero_ref,
                "cards": cards,
            }));
        }

        if user_id > 0 {
            let v_sql = db.q(
                "SELECT deck_id, tier, frustrating FROM {plugin_dcv_votes} WHERE user_id = ?",
            );
            if let Ok(vrows) = sqlx::query(&v_sql).bind(user_id).fetch_all(db.pool()).await {
                for vr in vrows {
                    let did: String = vr.try_get("deck_id").unwrap_or_default();
                    let tier: Option<i8> = vr.try_get("tier").ok().flatten();
                    let frust: bool = vr.try_get::<i8, _>("frustrating").unwrap_or(0) != 0;
                    votes_map.insert(
                        did,
                        json!({
                            "tier": tier.map(i64::from),
                            "frustrating": frust,
                        }),
                    );
                }
            }
            placed = count_placed_votes(db, user_id).await;
        }
    }

    let tier_label = |letter: &str| -> &'static str {
        match (letter, lang == "fr") {
            ("S", true) => "Je le veux",
            ("S", false) => "I want it",
            ("A", true) => "Très bon",
            ("A", false) => "Very good",
            ("B", true) => "Correct",
            ("B", false) => "Fine",
            ("C", true) => "Bof",
            ("C", false) => "Meh",
            ("D", true) => "Non",
            _ => "No",
        }
    };
    let tiers: Vec<Value> = DCV_TIERS
        .iter()
        .map(|(pts, letter)| {
            json!({
                "points": pts,
                "letter": letter,
                "label": tier_label(letter),
            })
        })
        .collect();

    let mut resp = (
        StatusCode::OK,
        axum::Json(json!({
            "loggedIn": user_id > 0,
            "state": poll_state,
            "opensAt": opens_at,
            "tiers": tiers,
            "decks": decks_json,
            "votes": Value::Object(votes_map),
            "placed": placed,
            "emoji": {
                "Easy": "🟩",
                "Medium": "🟧",
                "Complex": "🟥",
                "Combo": "⚙️",
                "Aggro": "🐺",
                "Balanced": "⚖️",
                "Control": "🧠",
                "Buildup": "🏛️",
                "WIP": "🚧",
            },
        })),
    )
        .into_response();
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    ctx.commit(state, resp.headers_mut()).await;
    resp
}

/// `POST /api/deck-vote/vote` — exact port of `features/deck-vote/api/vote.php`.
pub async fn handle_vote(
    state: &Arc<HostState>,
    ctx: SessionContext,
    settings: &HashMap<String, String>,
    body: &[u8],
) -> Response {
    if dcv_state(settings, Utc::now()) != "open" {
        let mut resp = (StatusCode::CONFLICT, axum::Json(json!({ "error": "closed" })))
            .into_response();
        resp.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("private, no-store"),
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }

    let user_id = ctx.user_id();
    if user_id <= 0 {
        let mut resp = (
            StatusCode::BAD_REQUEST,
            axum::Json(json!({ "error": "invalid" })),
        )
            .into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    if !dcv_rate_limit_allow(state, user_id, &ctx.meta.client_ip_hash, unix_now()) {
        let mut resp = (
            StatusCode::TOO_MANY_REQUESTS,
            axum::Json(json!({ "error": "rate_limited" })),
        )
            .into_response();
        resp.headers_mut()
            .insert(header::RETRY_AFTER, HeaderValue::from_static("60"));
        resp.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("private, no-store"),
        );
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }

    let parsed = match decode_json_body(body, API_JSON_MAX_BODY) {
        Ok(v) => v,
        Err(_) => {
            let mut resp = (
                StatusCode::BAD_REQUEST,
                axum::Json(json!({ "error": "invalid" })),
            )
                .into_response();
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        }
    };

    let deck_id = parsed.get("deck").and_then(Value::as_str);
    let tier_val = parsed.get("tier");
    let tier: Result<Option<i64>, ()> = match tier_val {
        None | Some(Value::Null) => Ok(None),
        Some(v) => match v.as_i64() {
            Some(t) if (1..=5).contains(&t) => Ok(Some(t)),
            _ => Err(()),
        },
    };
    let frustrating: Option<bool> = match parsed.get("frustrating") {
        None => Some(false),
        Some(Value::Bool(b)) => Some(*b),
        _ => None,
    };

    let (Some(deck_id), Ok(tier), Some(frustrating)) = (deck_id, tier, frustrating) else {
        let mut resp = (
            StatusCode::BAD_REQUEST,
            axum::Json(json!({ "error": "invalid" })),
        )
            .into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };

    let Some(ref db) = state.db else {
        let mut resp = (
            StatusCode::BAD_REQUEST,
            axum::Json(json!({ "error": "invalid" })),
        )
            .into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };

    let exists_sql = db.q("SELECT 1 FROM {plugin_dcv_decks} WHERE id = ? AND active = 1 LIMIT 1");
    let exists = sqlx::query(&exists_sql)
        .bind(deck_id)
        .fetch_optional(db.pool())
        .await
        .ok()
        .flatten()
        .is_some();
    if !exists {
        let mut resp = (
            StatusCode::BAD_REQUEST,
            axum::Json(json!({ "error": "invalid" })),
        )
            .into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }

    let ok = if tier.is_none() && !frustrating {
        let del = db.q("DELETE FROM {plugin_dcv_votes} WHERE user_id = ? AND deck_id = ?");
        sqlx::query(&del)
            .bind(user_id)
            .bind(deck_id)
            .execute(db.pool())
            .await
            .is_ok()
    } else {
        let ins = db.q(
            "INSERT INTO {plugin_dcv_votes} (user_id, deck_id, tier, frustrating) VALUES (?, ?, ?, ?) \
             ON DUPLICATE KEY UPDATE tier = VALUES(tier), frustrating = VALUES(frustrating)",
        );
        sqlx::query(&ins)
            .bind(user_id)
            .bind(deck_id)
            .bind(tier.map(|t| t as i8))
            .bind(if frustrating { 1i8 } else { 0i8 })
            .execute(db.pool())
            .await
            .is_ok()
    };

    if !ok {
        let mut resp = (
            StatusCode::BAD_REQUEST,
            axum::Json(json!({ "error": "invalid" })),
        )
            .into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }

    let placed = count_placed_votes(db, user_id).await;
    let mut resp = (
        StatusCode::OK,
        axum::Json(json!({ "ok": true, "placed": placed })),
    )
        .into_response();
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    ctx.commit(state, resp.headers_mut()).await;
    resp
}

#[cfg(test)]
mod tests {
    use super::*;

    use chrono::TimeZone;

    #[test]
    fn paris_dst_and_dcv_window_match_cet_and_cest() {
        // Winter CET (+01:00): 2026-01-15 12:00 Paris == 11:00 UTC
        let winter = parse_paris_datetime(Some("2026-01-15 12:00:00")).unwrap();
        assert_eq!(winter.offset().local_minus_utc(), 3600);
        assert_eq!(
            winter.with_timezone(&Utc),
            Utc.with_ymd_and_hms(2026, 1, 15, 11, 0, 0).unwrap()
        );

        // Summer CEST (+02:00): 2026-07-15 12:00 Paris == 10:00 UTC
        let summer = parse_paris_datetime(Some("2026-07-15 12:00:00")).unwrap();
        assert_eq!(summer.offset().local_minus_utc(), 7200);
        assert_eq!(
            summer.with_timezone(&Utc),
            Utc.with_ymd_and_hms(2026, 7, 15, 10, 0, 0).unwrap()
        );

        // Window checks: fail closed when unconfigured
        let empty = HashMap::new();
        assert_eq!(
            dcv_state(&empty, Utc.with_ymd_and_hms(2026, 7, 15, 10, 0, 0).unwrap()),
            "closed"
        );

        let settings = HashMap::from([
            ("dcv_opens_at".into(), "2026-07-10 10:00:00".into()), // 08:00 UTC
            ("dcv_closes_at".into(), "2026-07-20 22:00:00".into()), // 20:00 UTC
        ]);
        assert_eq!(
            dcv_state(&settings, Utc.with_ymd_and_hms(2026, 7, 10, 7, 59, 59).unwrap()),
            "before"
        );
        assert_eq!(
            dcv_state(&settings, Utc.with_ymd_and_hms(2026, 7, 10, 8, 0, 0).unwrap()),
            "open"
        );
        assert_eq!(
            dcv_state(&settings, Utc.with_ymd_and_hms(2026, 7, 20, 20, 0, 1).unwrap()),
            "closed"
        );
    }
}
