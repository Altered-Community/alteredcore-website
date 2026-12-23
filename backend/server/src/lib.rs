pub mod api;
pub mod auth;
pub mod config;
pub mod db;
pub mod error;
pub mod policy;
pub mod repositories;
pub mod search;
pub mod state;
pub mod web;

use std::sync::Arc;

use axum::Router;
use axum::middleware;
use tower_http::compression::CompressionLayer;
use tower_http::trace::TraceLayer;

use crate::state::HostState;

/// Build the complete Axum router of the website, wrapped with security headers,
/// tracing, and gzip compression.
pub fn build_router(state: Arc<HostState>) -> Router {
    let host_routes = Router::new()
        .merge(web::health_router())
        .merge(auth::router())
        .merge(api::router())
        .merge(web::web_router());

    let app: Router = host_routes.with_state(Arc::clone(&state));

    // `/healthz/*` stays at the server root with a `BASE_URL`.
    let base = state.config.base_url.trim_end_matches('/').to_string();
    let app = if !base.is_empty() && base != "/" {
        Router::new()
            .merge(web::health_router().with_state(Arc::clone(&state)))
            .nest(&base, app)
    } else {
        app
    };

    app.layer(middleware::from_fn(auth::extractors::session_commit_middleware))
        .layer(middleware::from_fn_with_state(
            state,
            web::security::security_headers_middleware,
        ))
        .layer(CompressionLayer::new())
        .layer(TraceLayer::new_for_http())
}
