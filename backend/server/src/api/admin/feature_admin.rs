mod cards;
mod deck_vote;
mod events;
mod tournaments;

use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::DefaultBodyLimit;
use axum::routing::{get, post, put};
use axum::{Json, Router};
use chrono::{DateTime, Utc};
use serde_json::Value;

use crate::auth::extractors::SessionContext;
use crate::error::AppError;
use crate::state::HostState;

use super::{ADMIN_MULTIPART_MAX_BODY, AdminWrite, cap, section};

pub fn router() -> Router<Arc<HostState>> {
    Router::new()
        // Cards JSON
        .route(
            "/api/v1/admin/features/cards/json",
            get(cards::get_cards_json).put(cards::save_cards_json),
        )
        // Uniques Frontier Format
        .route(
            "/api/v1/admin/features/cards/uniques-format",
            get(cards::get_uniques_format).put(cards::save_uniques_format),
        )
        // Events Admin
        .route(
            "/api/v1/admin/features/events",
            get(events::get_events_settings).put(toggle_events_feature),
        )
        .route(
            "/api/v1/admin/features/events/api-key",
            put(events::save_events_api_key),
        )
        .route(
            "/api/v1/admin/features/events/api-key/test",
            post(events::test_events_api_key),
        )
        .route(
            "/api/v1/admin/features/events/bga/upload",
            post(events::upload_events_bga).layer(DefaultBodyLimit::max(ADMIN_MULTIPART_MAX_BODY)),
        )
        .route(
            "/api/v1/admin/features/events/bga/download",
            get(events::download_events_bga),
        )
        .route(
            "/api/v1/admin/features/events/bga/tournaments",
            post(events::add_events_bga_tournament),
        )
        .route(
            "/api/v1/admin/features/events/frontier-seasons",
            post(events::create_frontier_season),
        )
        .route(
            "/api/v1/admin/features/events/frontier-seasons/{id}",
            put(events::update_frontier_season).delete(events::remove_frontier_season),
        )
        .route(
            "/api/v1/admin/features/events/frontier-logo",
            post(events::upload_frontier_logo)
                .delete(events::delete_frontier_logo)
                .layer(DefaultBodyLimit::max(ADMIN_MULTIPART_MAX_BODY)),
        )
        .route(
            "/api/v1/admin/features/events/brands",
            post(events::create_event_brand).layer(DefaultBodyLimit::max(ADMIN_MULTIPART_MAX_BODY)),
        )
        .route(
            "/api/v1/admin/features/events/brands/{id}",
            put(events::update_event_brand)
                .delete(events::remove_event_brand)
                .layer(DefaultBodyLimit::max(ADMIN_MULTIPART_MAX_BODY)),
        )
        // Tournaments Admin
        .route(
            "/api/v1/admin/features/tournaments",
            get(tournaments::list_tournaments).put(toggle_tournaments_feature),
        )
        .route(
            "/api/v1/admin/features/tournaments/settings",
            get(tournaments::get_tournament_settings).put(tournaments::save_tournament_settings),
        )
        .route(
            "/api/v1/admin/features/tournaments/{id}/ranking",
            get(tournaments::get_tournament_ranking),
        )
        .route(
            "/api/v1/admin/features/tournaments/{id}/ranking/adjustments",
            post(tournaments::submit_tournament_adjustment),
        )
        // Deck Vote Admin
        .route(
            "/api/v1/admin/features/deck-vote",
            get(deck_vote::get_deck_vote).put(toggle_deck_vote_feature),
        )
        .route(
            "/api/v1/admin/features/deck-vote/window",
            put(deck_vote::save_deck_vote_window),
        )
        .route(
            "/api/v1/admin/features/deck-vote/decks/{id}/toggle",
            post(deck_vote::toggle_deck_vote_deck),
        )
        .route(
            "/api/v1/admin/features/deck-vote/refresh",
            post(deck_vote::refresh_deck_vote_decks),
        )
}

async fn toggle_events_feature(
    admin: AdminWrite<section::Features, cap::Edit>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    super::access::set_feature_active_by_id(admin, "events".to_string(), body).await
}

async fn toggle_tournaments_feature(
    admin: AdminWrite<section::Features, cap::Edit>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    super::access::set_feature_active_by_id(admin, "tournaments".to_string(), body).await
}

async fn toggle_deck_vote_feature(
    admin: AdminWrite<section::Features, cap::Edit>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    super::access::set_feature_active_by_id(admin, "deck-vote".to_string(), body).await
}

async fn is_feature_active_now(
    state: &HostState,
    ctx: &SessionContext,
    feature_id: &str,
) -> bool {
    let settings = state.settings.all().await;
    let policy = state.features().evaluate(
        &settings,
        ctx.admin.can_view_admin_panel_effective(),
        &state.config.base_url,
        &ctx.meta.host,
    );
    policy.is_feature_active(feature_id)
}

fn format_mtime(meta: &std::fs::Metadata) -> Option<String> {
    let mtime = meta.modified().ok()?;
    let dt: DateTime<Utc> = mtime.into();
    Some(dt.format("%Y-%m-%d %H:%M:%S").to_string())
}
