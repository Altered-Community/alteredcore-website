use std::sync::Arc;

use ::deck_image::{DeckInput, deck_preview_by_line, deck_preview_lang, deck_preview_valid_id};
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};

use crate::api::features::MultiQuery;
use crate::auth::extractors::SessionContext;
use crate::error::ApiError;
use crate::state::HostState;

use super::deck_image::fetch_deck_json;

/// `GET` / `HEAD /api/cards/deck-oembed` — exact port of `features/cards/api/deck-oembed.php`.
pub async fn handle_deck_oembed(
    state: &Arc<HostState>,
    ctx: &mut SessionContext,
    query: &MultiQuery,
) -> Response {
    let id = query.scalar("id").unwrap_or("");
    if !deck_preview_valid_id(id) {
        return ApiError::not_found("Deck not found").into_response();
    }
    let lang = deck_preview_lang(query.scalar("lang").unwrap_or(""));
    let (deck_opt, _) = fetch_deck_json(state, ctx, id, lang, false).await;
    let Some(deck_json) = deck_opt else {
        return ApiError::not_found("Deck not found").into_response();
    };
    if !deck_json
        .get("isPublic")
        .and_then(Value::as_bool)
        .unwrap_or(false)
    {
        return ApiError::not_found("Deck not found").into_response();
    }

    let site_name = state
        .settings
        .get("site_name", &state.config.site_name)
        .await;
    let has_configured_site_url = state
        .config
        .site_url
        .as_deref()
        .is_some_and(|s| !s.trim().is_empty());
    let site_url = ctx.meta.canonical_origin.clone();
    let title = deck_json
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string();

    let mut out = json!({
        "version": "1.0",
        "type": "link",
        "title": title,
        "provider_name": site_name,
        "provider_url": format!("{site_url}{}/", state.config.base_url),
    });
    match serde_json::from_value::<DeckInput>(deck_json) {
        Ok(deck_input) => {
            if let Some(by_line) = deck_preview_by_line(&deck_input, lang)
                && let Some(obj) = out.as_object_mut()
            {
                obj.insert("author_name".to_string(), Value::String(by_line));
            }
        }
        Err(err) => {
            tracing::warn!(
                error = %err,
                deck_id = id,
                "failed to deserialize DeckApi response for deck-oembed"
            );
        }
    }

    let mut resp = (StatusCode::OK, axum::Json(out)).into_response();
    if has_configured_site_url {
        resp.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("public, max-age=3600"),
        );
    } else if !site_url.is_empty() {
        resp.headers_mut()
            .insert(header::VARY, HeaderValue::from_static("Host"));
        resp.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("public, max-age=3600"),
        );
    } else {
        resp.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("private, no-store"),
        );
    }
    resp
}
