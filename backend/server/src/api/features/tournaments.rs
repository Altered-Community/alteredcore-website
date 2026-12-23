use std::collections::HashMap;
use std::sync::Arc;

use axum::http::{HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use chrono::DateTime;
use content_html::raw_url_encode;
use safe_http::{SafeHttpPolicy, SystemDnsResolver, resolve_safe_url};
use serde_json::{Value, json};
use tracing::warn;

use crate::api::features::{MultiQuery, ServiceCallResult, authed_service_request_with_client};
use crate::auth::extractors::SessionContext;
use crate::error::ApiError;
use crate::state::HostState;

const PAGE_SIZE: i64 = 20;

pub(crate) fn is_valid_path_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

pub(crate) fn mode_display(mode: Option<&str>, ui_lang: &str) -> Value {
    let Some(raw) = mode.map(str::trim).filter(|s| !s.is_empty()) else {
        return json!({ "label": "", "color": "var(--ac-color-text-muted)" });
    };
    let is_fr = ui_lang == "fr";
    let (label, color) = match raw.to_ascii_uppercase().as_str() {
        "STANDARD" => ("Standard All Uniques", "var(--ac-color-primary)"),
        "FRONTIER" => ("Frontier", "var(--ac-tournaments-mode-frontier)"),
        "NO_UNIQUE" => ("Standard No Unique", "var(--ac-tournaments-mode-no-unique)"),
        "SINGLETON" => ("Singleton", "var(--ac-tournaments-mode-singleton)"),
        "SINGLETON_NO_UNIQUE" => (
            "Singleton No Unique",
            "var(--ac-tournaments-mode-singleton)",
        ),
        "SANDBOX" => ("Sandbox", "var(--ac-tournaments-mode-sandbox)"),
        "TEST" => ("Test", "var(--ac-tournaments-mode-sandbox)"),
        "SEALED" => (
            if is_fr { "Scellé" } else { "Sealed" },
            "var(--ac-tournaments-mode-sealed)",
        ),
        "DEMO" => (
            if is_fr { "Démo" } else { "Demo" },
            "var(--ac-tournaments-mode-demo)",
        ),
        _ => return json!({ "label": raw, "color": "var(--ac-color-text-muted)" }),
    };
    json!({ "label": label, "color": color })
}

fn deck_format_for_mode(mode: Option<&str>) -> &'static str {
    match mode.map(|m| m.trim().to_ascii_uppercase()).as_deref() {
        Some("FRONTIER") => "frontier",
        Some("NO_UNIQUE") => "no_unique",
        Some("SINGLETON") => "singleton",
        Some("SINGLETON_NO_UNIQUE") => "singleton_no_unique",
        Some("SANDBOX" | "TEST") => "sandbox",
        _ => "standard",
    }
}

fn format_api_date(raw: Option<&str>, ui_lang: &str) -> Option<String> {
    let s = raw?.trim();
    if s.is_empty() {
        return None;
    }
    let dt = DateTime::parse_from_rfc3339(s)
        .ok()
        .map(|d| d.naive_utc())
        .or_else(|| chrono::NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M:%S").ok())
        .or_else(|| {
            chrono::NaiveDate::parse_from_str(s, "%Y-%m-%d")
                .ok()
                .and_then(|d| d.and_hms_opt(0, 0, 0))
        })?;
    let fmt = if ui_lang == "fr" { "%d/%m/%Y" } else { "%Y-%m-%d" };
    Some(dt.format(fmt).to_string())
}

/// Resolve GameApi base URL + reusable HTTP client (env URL uses `state.http`; DB URL enforces
/// strict HTTPS/443 SSRF validation via `safe_http` and reuses `state.safe_http_https`).
/// Returns `(base_url, client_override, is_env_managed)`.
pub(crate) async fn resolve_tournaments_api_target(
    state: &HostState,
    settings: &HashMap<String, String>,
) -> Result<(String, Option<reqwest::Client>, bool), &'static str> {
    let env_url = state
        .config
        .services
        .tournaments_api_url
        .trim()
        .trim_end_matches('/');
    if !env_url.is_empty() {
        return Ok((env_url.to_string(), None, true));
    }
    let db_url = settings
        .get("tr_api_url")
        .map(|s| s.trim().trim_end_matches('/'))
        .unwrap_or("");
    if db_url.is_empty() {
        return Err("GameApi URL is not configured.");
    }
    let policy = SafeHttpPolicy {
        allowed_schemes: vec!["https".to_string()],
        allowed_ports: vec![443],
        forbid_query_or_fragment: true,
        ..SafeHttpPolicy::strict()
    };
    let Ok(resolved) = resolve_safe_url(db_url, &policy, &SystemDnsResolver).await else {
        warn!(url = db_url, "refused unsafe DB GameApi URL");
        return Err("GameApi URL configuration is invalid.");
    };
    Ok((
        resolved.raw_url.trim_end_matches('/').to_string(),
        Some(state.safe_http_https.clone()),
        false,
    ))
}

async fn resolve_game_api_target(
    state: &HostState,
    settings: &HashMap<String, String>,
) -> Result<(String, Option<reqwest::Client>), &'static str> {
    let (base, client, _) = resolve_tournaments_api_target(state, settings).await?;
    Ok((base, client))
}

fn localize_tr_error(err: &str, ui_lang: &str, default_fr: &str, default_en: &str) -> String {
    let is_fr = ui_lang == "fr";
    match err {
        "GameApi URL is not configured." => if is_fr {
            "Le service de tournois n’est pas configuré."
        } else {
            "The tournaments service is not configured."
        }
        .to_string(),
        "GameApi URL configuration is invalid." => if is_fr {
            "La configuration du service de tournois est invalide."
        } else {
            "The tournaments service configuration is invalid."
        }
        .to_string(),
        "" => if is_fr { default_fr } else { default_en }.to_string(),
        other => other.to_string(),
    }
}

fn parse_gameapi_result(res: ServiceCallResult) -> Result<Value, (u16, bool, String)> {
    if res.status == 401 && res.auth_expired {
        return Err((
            401,
            true,
            "Unable to obtain an access token for your session.".to_string(),
        ));
    }
    if res.unreachable || res.status == 0 {
        return Err((502, false, "GameApi is currently unreachable.".to_string()));
    }
    if !(200..300).contains(&res.status) {
        return Err((
            res.status,
            false,
            format!("GameApi error (HTTP {}).", res.status),
        ));
    }
    let Some(body) = res.body else {
        return Err((502, false, "Invalid GameApi response.".to_string()));
    };
    serde_json::from_str::<Value>(&body)
        .map_err(|_| (502, false, "Invalid GameApi response.".to_string()))
}

/// `GET /api/tournaments/list` — exact port of `features/tournaments/api/list.php`.
pub async fn handle_list(
    state: &Arc<HostState>,
    mut ctx: SessionContext,
    settings: &HashMap<String, String>,
    query: &MultiQuery,
) -> Response {
    let ui_lang = ctx.ui_lang();
    let selected_mode = query.scalar("mode").map(str::trim).unwrap_or("");
    let raw_min = query
        .scalar("minPlayers")
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(0);
    let selected_min_players = match raw_min {
        0 | 25 | 50 | 100 => raw_min,
        _ => 0,
    };
    let current_page = query
        .scalar("page")
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(1)
        .max(1);

    if !ctx.is_logged_in() {
        return commit_json(
            state,
            ctx,
            StatusCode::OK,
            json!({
                "loggedIn": false,
                "modes": [],
                "tournaments": [],
                "totalCount": 0,
                "totalPages": 0,
                "page": 1,
                "error": Value::Null,
            }),
        )
        .await;
    }

    let kc_mode = state.config.keycloak.is_enabled();
    let (api_base, pinned_client) = match resolve_game_api_target(state, settings).await {
        Ok(pair) => pair,
        Err(msg) => {
            return commit_json(
                state,
                ctx,
                StatusCode::OK,
                json!({
                    "loggedIn": true,
                    "modes": [],
                    "tournaments": [],
                    "totalCount": 0,
                    "totalPages": 0,
                    "page": current_page,
                    "error": localize_tr_error(msg, ui_lang, "Erreur inconnue.", "Unknown error."),
                }),
            )
            .await;
        }
    };
    let http = pinned_client.as_ref().unwrap_or(&state.http);

    let mut q_parts = vec![
        format!("minPlayers={selected_min_players}"),
        format!("page={current_page}"),
        format!("pageSize={PAGE_SIZE}"),
    ];
    if !selected_mode.is_empty() {
        q_parts.push(format!(
            "mode={}",
            raw_url_encode(selected_mode)
        ));
    }
    let modes_url = format!("{api_base}/api/tournaments/modes");
    let index_url = format!("{api_base}/api/tournaments?{}", q_parts.join("&"));

    let modes_res =
        authed_service_request_with_client(state, http, &mut ctx, Method::GET, &modes_url, None, 15)
            .await;
    let modes_parsed = parse_gameapi_result(modes_res);
    if let Err((_, true, ref err_msg)) = modes_parsed {
        if kc_mode {
            let mut resp = ApiError::unauthenticated(true).into_response();
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        }
        return commit_json(
            state,
            ctx,
            StatusCode::OK,
            json!({
                "loggedIn": true,
                "modes": [],
                "tournaments": [],
                "totalCount": 0,
                "totalPages": 0,
                "page": current_page,
                "error": err_msg,
            }),
        )
        .await;
    }

    let mut modes: Vec<Value> = Vec::new();
    if let Ok(ref data) = modes_parsed
        && let Some(arr) = data.get("modes").and_then(Value::as_array)
    {
        for m in arr {
            if let Some(ms) = m.as_str() {
                let d = mode_display(Some(ms), ui_lang);
                modes.push(json!({
                    "id": ms,
                    "label": d["label"],
                    "color": d["color"],
                }));
            }
        }
    }

    let index_res =
        authed_service_request_with_client(state, http, &mut ctx, Method::GET, &index_url, None, 15)
            .await;
    let index_data = match parse_gameapi_result(index_res) {
        Ok(d) => d,
        Err((_, auth_exp, err_msg)) => {
            if auth_exp && kc_mode {
                let mut resp = ApiError::unauthenticated(true).into_response();
                ctx.commit(state, resp.headers_mut()).await;
                return resp;
            }
            return commit_json(
                state,
                ctx,
                StatusCode::OK,
                json!({
                    "loggedIn": true,
                    "modes": modes,
                    "tournaments": [],
                    "totalCount": 0,
                    "totalPages": 0,
                    "page": current_page,
                    "error": localize_tr_error(&err_msg, ui_lang, "Erreur inconnue.", "Unknown error."),
                }),
            )
            .await;
        }
    };

    let total_count = index_data
        .get("totalCount")
        .and_then(Value::as_i64)
        .unwrap_or(0);
    let total_pages = if total_count > 0 {
        (total_count + PAGE_SIZE - 1) / PAGE_SIZE
    } else {
        0
    };

    let mut tournaments = Vec::new();
    if let Some(arr) = index_data.get("tournaments").and_then(Value::as_array) {
        for entry in arr {
            let tid = entry
                .get("tournamentParentId")
                .and_then(Value::as_str)
                .unwrap_or("");
            if tid.is_empty() {
                continue;
            }
            let raw_mode = entry.get("mode").and_then(Value::as_str);
            tournaments.push(json!({
                "id": tid,
                "name": entry.get("tournamentParentName").and_then(Value::as_str).unwrap_or(""),
                "players": entry.get("totalPlayers").and_then(Value::as_i64).unwrap_or(0),
                "games": entry.get("totalGames").and_then(Value::as_i64).unwrap_or(0),
                "mode": mode_display(raw_mode, ui_lang),
                "lastGameAt": format_api_date(entry.get("lastGameAt").and_then(Value::as_str), ui_lang),
            }));
        }
    }

    commit_json(
        state,
        ctx,
        StatusCode::OK,
        json!({
            "loggedIn": true,
            "modes": modes,
            "tournaments": tournaments,
            "totalCount": total_count,
            "totalPages": total_pages,
            "page": current_page,
            "error": Value::Null,
        }),
    )
    .await
}

/// `GET /api/tournaments/detail?id=...` — exact port of `features/tournaments/api/detail.php`
/// using `state.deckfmt` (`crates/deckfmt`) to decode GameApi binary Deckfmt blobs.
pub async fn handle_detail(
    state: &Arc<HostState>,
    mut ctx: SessionContext,
    settings: &HashMap<String, String>,
    query: &MultiQuery,
) -> Response {
    let ui_lang = ctx.ui_lang();
    let tid = query.scalar("id").map(str::trim).unwrap_or("");
    if tid.is_empty() {
        let mut resp = ApiError::bad_request("Missing tournament id").into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    if !is_valid_path_id(tid) {
        let mut resp = ApiError::bad_request("Invalid tournament id").into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }

    if !ctx.is_logged_in() {
        return commit_json(
            state,
            ctx,
            StatusCode::OK,
            json!({
                "loggedIn": false,
                "tournamentId": tid,
                "error": Value::Null,
            }),
        )
        .await;
    }

    let kc_mode = state.config.keycloak.is_enabled();
    let (api_base, pinned_client) = match resolve_game_api_target(state, settings).await {
        Ok(pair) => pair,
        Err(msg) => {
            return commit_json(
                state,
                ctx,
                StatusCode::SERVICE_UNAVAILABLE,
                json!({
                    "loggedIn": true,
                    "tournamentId": tid,
                    "error": localize_tr_error(msg, ui_lang, "Tournoi introuvable.", "Tournament not found."),
                }),
            )
            .await;
        }
    };
    let http = pinned_client.as_ref().unwrap_or(&state.http);

    let enc_id = raw_url_encode(tid);
    let idx_url = format!("{api_base}/api/tournaments?tournamentParentId={enc_id}&pageSize=1");
    let idx_res =
        authed_service_request_with_client(state, http, &mut ctx, Method::GET, &idx_url, None, 15)
            .await;
    let idx_data = match parse_gameapi_result(idx_res) {
        Ok(d) => d,
        Err((status_code, auth_exp, err_msg)) => {
            return detail_error_response(
                state,
                ctx,
                DetailError {
                    tid,
                    kc_mode,
                    ui_lang,
                    status_code,
                    auth_expired: auth_exp,
                    err_msg: &err_msg,
                },
            )
            .await;
        }
    };

    let Some(entry) = idx_data
        .get("tournaments")
        .and_then(Value::as_array)
        .and_then(|arr| arr.first())
        .cloned()
    else {
        return detail_error_response(
            state,
            ctx,
            DetailError {
                tid,
                kc_mode,
                ui_lang,
                status_code: 404,
                auth_expired: false,
                err_msg: "",
            },
        )
        .await;
    };

    let players_url = format!("{api_base}/api/tournaments/{enc_id}/players");
    let players_res =
        authed_service_request_with_client(state, http, &mut ctx, Method::GET, &players_url, None, 15)
            .await;
    let players_data = match parse_gameapi_result(players_res) {
        Ok(d) => d,
        Err((status_code, auth_exp, err_msg)) => {
            return detail_error_response(
                state,
                ctx,
                DetailError {
                    tid,
                    kc_mode,
                    ui_lang,
                    status_code,
                    auth_expired: auth_exp,
                    err_msg: &err_msg,
                },
            )
            .await;
        }
    };

    let raw_players = players_data
        .get("players")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    struct Standing {
        id: String,
        name: String,
        faction: String,
        hero: Option<String>,
        wins: i64,
        losses: i64,
        games_played: i64,
        decks: Vec<(String, i64)>,
    }

    let mut standings: Vec<Standing> = raw_players
        .iter()
        .map(|p| {
            let id = p
                .get("bgaUserId")
                .and_then(|v| v.as_str().map(str::to_string).or_else(|| v.as_i64().map(|n| n.to_string())))
                .unwrap_or_default();
            let name = p
                .get("bgaName")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| id.clone());
            let wins = p.get("wins").and_then(Value::as_i64).unwrap_or(0)
                + p.get("adminWinsAdjustment")
                    .and_then(Value::as_i64)
                    .unwrap_or(0);
            let losses = p.get("losses").and_then(Value::as_i64).unwrap_or(0)
                + p.get("adminLossesAdjustment")
                    .and_then(Value::as_i64)
                    .unwrap_or(0);
            let decks: Vec<(String, i64)> = p
                .get("decks")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .filter_map(|v| {
                            let blob = v.get("deck").and_then(Value::as_str)?.trim();
                            let games = v.get("games").and_then(Value::as_i64).unwrap_or(0);
                            (!blob.is_empty()).then(|| (blob.to_string(), games))
                        })
                        .collect()
                })
                .unwrap_or_default();
            let games_played: i64 = decks.iter().map(|(_, g)| *g).sum();
            let hero = p
                .get("hero")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            Standing {
                id,
                name,
                faction: p
                    .get("faction")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string(),
                hero,
                wins,
                losses,
                games_played,
                decks,
            }
        })
        .collect();

    // Sort: wins DESC, games_played DESC, losses DESC (matches trStandingsFromGameApiPlayers).
    standings.sort_by(|a, b| {
        b.wins
            .cmp(&a.wins)
            .then_with(|| b.games_played.cmp(&a.games_played))
            .then_with(|| b.losses.cmp(&a.losses))
    });

    let mut out_players = Vec::with_capacity(standings.len());
    for (idx, s) in standings.into_iter().enumerate() {
        let mut decoded_decks = Vec::new();
        for (blob, games) in s.decks {
            if let Ok(cards) = state.deckfmt().decode(&blob).await
                && !cards.is_empty()
            {
                let cards_json: Vec<Value> = cards
                    .into_iter()
                    .map(|c| json!({ "reference": c.reference, "quantity": c.quantity }))
                    .collect();
                decoded_decks.push(json!({ "cards": cards_json, "games": games }));
            }
        }
        out_players.push(json!({
            "rank": idx + 1,
            "id": s.id,
            "name": s.name,
            "faction": s.faction,
            "hero": s.hero,
            "wins": s.wins,
            "losses": s.losses,
            "decks": decoded_decks,
        }));
    }

    let raw_mode = entry.get("mode").and_then(Value::as_str);
    commit_json(
        state,
        ctx,
        StatusCode::OK,
        json!({
            "loggedIn": true,
            "tournamentId": tid,
            "tournamentName": entry.get("tournamentParentName").and_then(Value::as_str).unwrap_or(""),
            "localization": "",
            "description": "",
            "totalGames": entry.get("totalGames").and_then(Value::as_i64).unwrap_or(0),
            "deckFormat": deck_format_for_mode(raw_mode),
            "mode": mode_display(raw_mode, ui_lang),
            "bgaUrl": format!("https://boardgamearena.com/tournament?id={enc_id}"),
            "players": out_players,
            "error": Value::Null,
        }),
    )
    .await
}

struct DetailError<'a> {
    tid: &'a str,
    kc_mode: bool,
    ui_lang: &'a str,
    status_code: u16,
    auth_expired: bool,
    err_msg: &'a str,
}

async fn detail_error_response(
    state: &HostState,
    ctx: SessionContext,
    err: DetailError<'_>,
) -> Response {
    let DetailError {
        tid,
        kc_mode,
        ui_lang,
        status_code,
        auth_expired,
        err_msg,
    } = err;
    if auth_expired {
        let payload = json!({
            "loggedIn": !kc_mode,
            "tournamentId": tid,
            "error": if err_msg.is_empty() { "Unauthorized" } else { err_msg },
        });
        let mut resp = if kc_mode {
            ApiError::with_body(StatusCode::UNAUTHORIZED, payload)
                .with_auth_expired()
                .into_response()
        } else {
            ApiError::with_body(StatusCode::UNAUTHORIZED, payload).into_response()
        };
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    let http_status = match status_code {
        404 => StatusCode::NOT_FOUND,
        503 => StatusCode::SERVICE_UNAVAILABLE,
        _ => StatusCode::BAD_GATEWAY,
    };
    commit_json(
        state,
        ctx,
        http_status,
        json!({
            "loggedIn": true,
            "tournamentId": tid,
            "error": localize_tr_error(err_msg, ui_lang, "Tournoi introuvable.", "Tournament not found."),
        }),
    )
    .await
}

async fn commit_json(
    state: &HostState,
    ctx: SessionContext,
    status: StatusCode,
    payload: Value,
) -> Response {
    let mut resp = (status, axum::Json(payload)).into_response();
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    ctx.commit(state, resp.headers_mut()).await;
    resp
}
