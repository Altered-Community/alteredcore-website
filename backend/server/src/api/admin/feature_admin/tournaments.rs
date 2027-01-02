use std::sync::Arc;

use axum::Json;
use axum::body::Bytes;
use axum::extract::{Path, Query};
use axum::http::{StatusCode, header};
use safe_http::{SafeHttpPolicy, SystemDnsResolver, resolve_safe_url};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::api::admin::{
    AdminRead, AdminWrite, admin_error, admin_validation_error, cap, parse_admin_json, section,
};
use crate::api::features::tournaments;
use crate::auth::extractors::SessionContext;
use crate::auth::keycloak;
use crate::auth::session::unix_now;
use crate::error::AppError;
use crate::state::HostState;

use super::is_feature_active_now;

// ---------------------------------------------------------------------------
// Tournaments Admin (Live GameApi + Settings)
// ---------------------------------------------------------------------------

fn is_valid_tournament_path_id(id: &str) -> bool {
    tournaments::is_valid_path_id(id)
}

fn tournament_mode_badge(raw_mode: &str, ui_lang: &str) -> Value {
    let key = raw_mode.trim();
    let display = tournaments::mode_display(Some(key), ui_lang);
    json!({
        "key": key,
        "label": display["label"],
        "color": display["color"],
    })
}

async fn resolve_tournaments_api(
    state: &HostState,
) -> Result<(String, reqwest::Client, bool), String> {
    let settings = state.settings.all().await;
    let (base, client_opt, env_managed) =
        tournaments::resolve_tournaments_api_target(state, &settings)
            .await
            .map_err(str::to_string)?;
    let client = client_opt.unwrap_or_else(|| state.http.clone());
    Ok((base, client, env_managed))
}

async fn gameapi_get_json(
    state: &Arc<HostState>,
    ctx: &mut SessionContext,
    path: &str,
) -> Result<Value, (StatusCode, String)> {
    let (base, client, _) = resolve_tournaments_api(state)
        .await
        .map_err(|msg| (StatusCode::SERVICE_UNAVAILABLE, msg))?;

    let mut bearer: Option<String> = None;
    let uid = ctx.user_id();
    if state.config.keycloak.is_enabled() {
        if uid <= 0 {
            return Err((
                StatusCode::UNAUTHORIZED,
                "Unable to obtain an access token for your session.".to_string(),
            ));
        }
        let now = unix_now();
        let global_logout = ctx.meta.cookie("ac_global_logout").map(str::to_string);
        let has_rem = ctx.meta.cookie("kc_remember").is_some();
        let is_https = ctx.meta.is_https;
        bearer = keycloak::get_access_token(
            state,
            keycloak::AccessTokenRequest {
                session: &mut ctx.data,
                user_id: uid,
                force_refresh: false,
                global_logout_cookie: global_logout.as_deref(),
                has_remember_cookie: has_rem,
                is_https,
                pending_cookies: &mut ctx.pending_cookies,
                dirty: &mut ctx.dirty,
                now,
            },
        )
        .await;
        if bearer.is_none() {
            return Err((
                StatusCode::UNAUTHORIZED,
                "Unable to obtain an access token for your session.".to_string(),
            ));
        }
    }

    let url = format!("{base}{path}");
    let mut req = client.get(&url).header(header::ACCEPT, "application/json");
    if let Some(ref tok) = bearer {
        req = req.bearer_auth(tok);
    }
    let mut resp = req.send().await.map_err(|_| {
        (
            StatusCode::BAD_GATEWAY,
            "GameApi is currently unreachable.".to_string(),
        )
    })?;

    // Single 401 refresh-and-retry
    if resp.status() == StatusCode::UNAUTHORIZED && state.config.keycloak.is_enabled() && uid > 0 {
        let now = unix_now();
        let global_logout = ctx.meta.cookie("ac_global_logout").map(str::to_string);
        let has_rem = ctx.meta.cookie("kc_remember").is_some();
        let is_https = ctx.meta.is_https;
        if let Some(fresh) = keycloak::get_access_token(
            state,
            keycloak::AccessTokenRequest {
                session: &mut ctx.data,
                user_id: uid,
                force_refresh: true,
                global_logout_cookie: global_logout.as_deref(),
                has_remember_cookie: has_rem,
                is_https,
                pending_cookies: &mut ctx.pending_cookies,
                dirty: &mut ctx.dirty,
                now,
            },
        )
        .await
        {
            resp = client
                .get(&url)
                .header(header::ACCEPT, "application/json")
                .bearer_auth(&fresh)
                .send()
                .await
                .map_err(|_| {
                    (
                        StatusCode::BAD_GATEWAY,
                        "GameApi is currently unreachable.".to_string(),
                    )
                })?;
        }
    }

    if !resp.status().is_success() {
        let code = resp.status();
        return Err((code, format!("GameApi error (HTTP {}).", code.as_u16())));
    }
    resp.json::<Value>()
        .await
        .map_err(|_| (StatusCode::BAD_GATEWAY, "Invalid GameApi response.".to_string()))
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct TournamentsListQuery {
    mode: Option<String>,
    min_players: Option<i64>,
    page: Option<i64>,
    page_size: Option<i64>,
}

pub(super) async fn list_tournaments(
    mut admin: AdminRead<section::TournamentManage>,
    Query(query): Query<TournamentsListQuery>,
) -> Result<Json<Value>, AppError> {
    let feature_active = is_feature_active_now(&admin.state, &admin.ctx, "tournaments").await;
    let ui_lang = admin.ctx.ui_lang().to_string();
    let page = query.page.unwrap_or(1).max(1);
    let page_size = query.page_size.unwrap_or(20).clamp(1, 100);

    let env_url = admin.state.config.services.tournaments_api_url.trim();
    let db_url = admin.state.settings.get("tr_api_url", "").await;
    let configured = !env_url.is_empty() || !db_url.trim().is_empty();
    if !configured {
        return Ok(Json(json!({
            "configured": false,
            "featureActive": feature_active,
            "error": Value::Null,
            "modes": [],
            "items": [],
            "totalCount": 0,
            "page": page,
            "pageSize": page_size,
            "totalPages": 1,
        })));
    }

    let mut qs_parts: Vec<(String, String)> = vec![
        ("page".into(), page.to_string()),
        ("pageSize".into(), page_size.to_string()),
    ];
    if let Some(ref m) = query.mode
        && !m.trim().is_empty()
    {
        qs_parts.push(("mode".into(), m.trim().to_string()));
    }
    if let Some(mp) = query.min_players
        && mp > 0
    {
        qs_parts.push(("minPlayers".into(), mp.to_string()));
    }
    let qs = serde_urlencoded::to_string(&qs_parts).unwrap_or_default();
    let index_path = format!("/api/tournaments?{qs}");

    let modes_res = gameapi_get_json(&admin.state, &mut admin.ctx, "/api/tournaments/modes").await;
    let index_res = gameapi_get_json(&admin.state, &mut admin.ctx, &index_path).await;

    let modes: Vec<Value> = modes_res
        .ok()
        .and_then(|v| v.get("modes").and_then(Value::as_array).cloned())
        .unwrap_or_default()
        .into_iter()
        .filter_map(|v| v.as_str().map(|s| tournament_mode_badge(s, &ui_lang)))
        .collect();

    match index_res {
        Ok(data) => {
            let total_count = data
                .get("totalCount")
                .and_then(Value::as_i64)
                .unwrap_or(0);
            let total_pages = ((total_count + page_size - 1) / page_size).max(1);
            let items: Vec<Value> = data
                .get("tournaments")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default()
                .into_iter()
                .map(|t| {
                    let mode_raw = t.get("mode").and_then(Value::as_str).unwrap_or("");
                    json!({
                        "tournamentId": t.get("tournamentParentId").and_then(Value::as_str).unwrap_or(""),
                        "tournamentName": t.get("tournamentParentName").and_then(Value::as_str).unwrap_or(""),
                        "totalGames": t.get("totalGames").and_then(Value::as_i64).unwrap_or(0),
                        "mode": tournament_mode_badge(mode_raw, &ui_lang),
                        "lastGameAt": t.get("lastGameAt").and_then(Value::as_str),
                    })
                })
                .collect();

            Ok(Json(json!({
                "configured": true,
                "featureActive": feature_active,
                "error": Value::Null,
                "modes": modes,
                "items": items,
                "totalCount": total_count,
                "page": page,
                "pageSize": page_size,
                "totalPages": total_pages,
            })))
        }
        Err((_status, msg)) => Ok(Json(json!({
            "configured": true,
            "featureActive": feature_active,
            "error": msg,
            "modes": modes,
            "items": [],
            "totalCount": 0,
            "page": page,
            "pageSize": page_size,
            "totalPages": 1,
        }))),
    }
}

pub(super) async fn get_tournament_ranking(
    mut admin: AdminRead<section::TournamentRanking>,
    Path(id): Path<String>,
) -> Result<Json<Value>, AppError> {
    if !is_valid_tournament_path_id(&id) {
        return Err(admin_validation_error(vec![
            "Invalid tournament ID.".to_string(),
        ]));
    }

    let feature_active = is_feature_active_now(&admin.state, &admin.ctx, "tournaments").await;
    let idx_path = format!(
        "/api/tournaments?tournamentParentId={}&pageSize=1",
        percent_encoding::utf8_percent_encode(&id, percent_encoding::NON_ALPHANUMERIC)
    );
    let idx_data = gameapi_get_json(&admin.state, &mut admin.ctx, &idx_path)
        .await
        .map_err(|(status, msg)| admin_error(status, &msg, "gameapi_error"))?;
    let Some(entry) = idx_data
        .get("tournaments")
        .and_then(Value::as_array)
        .and_then(|arr| arr.first())
    else {
        return Err(admin_error(
            StatusCode::NOT_FOUND,
            "Tournament not found.",
            "not_found",
        ));
    };
    let tournament_name = entry
        .get("tournamentParentName")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();

    let players_path = format!("/api/tournaments/{id}/players");
    let players_data = gameapi_get_json(&admin.state, &mut admin.ctx, &players_path)
        .await
        .map_err(|(status, msg)| admin_error(status, &msg, "gameapi_error"))?;

    let mut standings: Vec<(i64, i64, i64, Value)> = players_data
        .get("players")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .map(|p| {
            let wins_adj = p
                .get("adminWinsAdjustment")
                .and_then(Value::as_i64)
                .unwrap_or(0);
            let losses_adj = p
                .get("adminLossesAdjustment")
                .and_then(Value::as_i64)
                .unwrap_or(0);
            let wins = p.get("wins").and_then(Value::as_i64).unwrap_or(0) + wins_adj;
            let losses = p.get("losses").and_then(Value::as_i64).unwrap_or(0) + losses_adj;
            let games_played: i64 = p
                .get("decks")
                .and_then(Value::as_array)
                .map(|decks| {
                    decks
                        .iter()
                        .filter_map(|d| d.get("games").and_then(Value::as_i64))
                        .sum()
                })
                .unwrap_or(0);
            let bga_id = p
                .get("bgaUserId")
                .and_then(|v| {
                    v.as_str()
                        .map(str::to_string)
                        .or_else(|| v.as_i64().map(|n| n.to_string()))
                })
                .unwrap_or_default();
            let name = p
                .get("bgaName")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| bga_id.clone());
            let hero = p.get("hero").and_then(Value::as_str).map(str::to_string);
            let faction = p.get("faction").and_then(Value::as_str).map(str::to_string);
            let note = p
                .get("adminAdjustmentNote")
                .and_then(Value::as_str)
                .map(str::to_string);
            (
                wins,
                games_played,
                losses,
                json!({
                    "id": bga_id,
                    "name": name,
                    "hero": hero,
                    "faction": faction,
                    "wins": wins,
                    "losses": losses,
                    "gamesPlayed": games_played,
                    "adminWinsAdjustment": wins_adj,
                    "adminLossesAdjustment": losses_adj,
                    "adminAdjustmentNote": note,
                }),
            )
        })
        .collect();

    standings.sort_by(|a, b| {
        b.0.cmp(&a.0)
            .then_with(|| b.1.cmp(&a.1))
            .then_with(|| b.2.cmp(&a.2))
    });
    let standings_json: Vec<Value> = standings.into_iter().map(|(_, _, _, v)| v).collect();

    Ok(Json(json!({
        "tournamentId": id,
        "tournamentName": tournament_name,
        "featureActive": feature_active,
        "standings": standings_json,
    })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TournamentAdjustmentPayload {
    #[serde(default)]
    bga_user_id: String,
    #[serde(default)]
    wins_adjustment: i32,
    #[serde(default)]
    losses_adjustment: i32,
    #[serde(default, alias = "note")]
    adjustment_note: String,
}

pub(super) async fn submit_tournament_adjustment(
    admin: AdminWrite<section::TournamentRanking, cap::Edit>,
    Path(id): Path<String>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let payload: TournamentAdjustmentPayload = parse_admin_json(&body)?;

    let bga_user_id = payload.bga_user_id.trim();
    let note = payload.adjustment_note.trim();
    if !is_valid_tournament_path_id(&id) || !is_valid_tournament_path_id(bga_user_id) {
        return Err(admin_validation_error(vec![
            "Invalid tournament or player identifier.".to_string(),
        ]));
    }
    if note.is_empty() {
        return Err(admin_validation_error(vec![
            "A note is required.".to_string(),
        ]));
    }

    let (base, client, _) = resolve_tournaments_api(&admin.state)
        .await
        .map_err(|msg| {
            admin_error(
                StatusCode::SERVICE_UNAVAILABLE,
                &msg,
                "gameapi_unconfigured",
            )
        })?;

    let env_key = admin.state.config.services.tournaments_api_key.trim();
    let raw_key = if !env_key.is_empty() {
        env_key.to_string()
    } else {
        admin.state.settings.get("tr_api_key", "").await
    };
    let clean_key: String = raw_key
        .trim()
        .chars()
        .filter(|c| !c.is_control())
        .collect();
    if clean_key.is_empty() {
        return Err(admin_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "GameApi adjustment key is not configured.",
            "gameapi_key_missing",
        ));
    }

    let url = format!("{base}/api/tournaments/{id}/players/{bga_user_id}/adjustment");
    let resp = client
        .post(&url)
        .header(header::ACCEPT, "application/json")
        .bearer_auth(&clean_key)
        .json(&json!({
            "winsAdjustment": payload.wins_adjustment,
            "lossesAdjustment": payload.losses_adjustment,
            "note": note,
        }))
        .send()
        .await;

    match resp {
        Ok(r) if r.status().is_success() => Ok(Json(json!({ "ok": true }))),
        Ok(r) => {
            let status = r.status();
            Err(admin_error(
                StatusCode::BAD_GATEWAY,
                &format!("GameApi error (HTTP {}).", status.as_u16()),
                "gameapi_error",
            ))
        }
        Err(_) => Err(admin_error(
            StatusCode::BAD_GATEWAY,
            "GameApi is currently unreachable.",
            "gameapi_unreachable",
        )),
    }
}

async fn build_tournament_settings_payload(state: &HostState, ctx: &SessionContext) -> Value {
    let url_managed = !state.config.services.tournaments_api_url.trim().is_empty();
    let key_managed = !state.config.services.tournaments_api_key.trim().is_empty();
    // Never expose raw server-configured TOURNAMENTS_API_URL (which may be an internal container
    // host like http://altered-gameapi:8080); only return a URL explicitly saved by an admin.
    let api_url = if url_managed {
        String::new()
    } else {
        state
            .settings
            .get("tr_api_url", "")
            .await
            .trim()
            .trim_end_matches('/')
            .to_string()
    };
    let db_key = state.settings.get("tr_api_key", "").await;
    let api_key_configured = key_managed || !db_key.trim().is_empty();
    let feature_active = is_feature_active_now(state, ctx, "tournaments").await;

    json!({
        "apiUrl": api_url,
        "apiUrlManagedByConfig": url_managed,
        "apiKeyConfigured": api_key_configured,
        "apiKeyManagedByConfig": key_managed,
        "featureActive": feature_active,
    })
}

pub(super) async fn get_tournament_settings(
    admin: AdminRead<section::TournamentSettings>,
) -> Result<Json<Value>, AppError> {
    let out = build_tournament_settings_payload(&admin.state, &admin.ctx).await;
    Ok(Json(out))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TournamentSettingsWritePayload {
    #[serde(default)]
    api_url: Option<String>,
    #[serde(default)]
    api_key: Option<String>,
    #[serde(default)]
    clear_api_key: bool,
}

pub(super) async fn save_tournament_settings(
    admin: AdminWrite<section::TournamentSettings, cap::Edit>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let payload: TournamentSettingsWritePayload = parse_admin_json(&body)?;

    let url_managed = !admin
        .state
        .config
        .services
        .tournaments_api_url
        .trim()
        .is_empty();
    let key_managed = !admin
        .state
        .config
        .services
        .tournaments_api_key
        .trim()
        .is_empty();

    let new_key_raw = payload.api_key.as_deref().unwrap_or("").trim();
    if new_key_raw.bytes().any(|b| b <= 0x1f || b == 0x7f) {
        return Err(admin_validation_error(vec![
            "API key must not contain control characters.".to_string(),
        ]));
    }

    let mut url_changed = false;
    let mut setting_updates: Vec<(&str, Option<&str>)> = Vec::new();
    let mut trimmed_url_owned: Option<String> = None;
    if !url_managed
        && let Some(ref raw_url) = payload.api_url
    {
        let trimmed = raw_url.trim().trim_end_matches('/');
        let prev_url = admin
            .state
            .settings
            .get("tr_api_url", "")
            .await
            .trim()
            .trim_end_matches('/')
            .to_string();
        if !trimmed.is_empty() {
            let policy = SafeHttpPolicy {
                allowed_schemes: vec!["https".to_string()],
                allowed_ports: vec![443],
                forbid_query_or_fragment: true,
                ..SafeHttpPolicy::strict()
            };
            if resolve_safe_url(trimmed, &policy, &SystemDnsResolver)
                .await
                .is_err()
            {
                return Err(admin_validation_error(vec![
                    "GameApi URL must be a public https:// base URL (no credentials, query strings, fragments, or private/local hosts)."
                        .to_string(),
                ]));
            }
        }
        url_changed = trimmed != prev_url;
        trimmed_url_owned = Some(trimmed.to_string());
    }
    if let Some(ref u) = trimmed_url_owned {
        setting_updates.push(("tr_api_url", Some(u.as_str())));
    }

    if !key_managed {
        if payload.clear_api_key {
            setting_updates.push(("tr_api_key", Some("")));
        } else if !new_key_raw.is_empty() {
            setting_updates.push(("tr_api_key", Some(new_key_raw)));
        } else if url_changed {
            // Security invariant: never forward a previously saved API key to a newly changed URL.
            setting_updates.push(("tr_api_key", Some("")));
        }
    }

    if let Err(err) = admin.state.settings.set_many(&setting_updates).await {
        tracing::warn!(error = %err, "save tournament settings failed");
        return Err(admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not save tournament settings.",
            "save_failed",
        ));
    }

    let out = build_tournament_settings_payload(&admin.state, &admin.ctx).await;
    Ok(Json(out))
}
