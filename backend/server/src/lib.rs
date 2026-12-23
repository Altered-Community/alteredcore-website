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

/// Build the complete Axum router gated by `state.config.roles` (`SERVER_ROLES`),
/// wrapped with security headers, tracing, and gzip compression.
pub fn build_router(state: Arc<HostState>) -> Router {
    let mut host_routes = Router::new().merge(web::health_router());

    if state.config.roles.web {
        host_routes = host_routes
            .merge(auth::router())
            .merge(api::router())
            .merge(web::web_router());
    }

    let app: Router = host_routes.with_state(Arc::clone(&state));

    // Apply `BASE_URL` nesting only to website routes; keep `/api/v2/*` and `/internal/reload`
    // (embedded SearchApi) plus `/healthz/*` mounted at the server root.
    let base = state.config.base_url.trim_end_matches('/').to_string();
    let mut app = if !base.is_empty() && base != "/" {
        Router::new()
            .merge(web::health_router().with_state(Arc::clone(&state)))
            .nest(&base, app)
    } else {
        app
    };

    if state.config.roles.search {
        app = app.merge(search::router(&state));
    }

    app.layer(middleware::from_fn_with_state(
        state,
        web::security::security_headers_middleware,
    ))
    .layer(CompressionLayer::new())
    .layer(TraceLayer::new_for_http())
}
