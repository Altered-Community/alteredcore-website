pub mod cipher;
pub mod extractors;
pub mod keycloak;
pub mod local;
pub mod rbac;
pub mod session;

use std::sync::Arc;

use axum::Router;
use axum::routing::{any, get};

use crate::state::HostState;

/// Mount all `/auth/*` routes (both extensionless and `.php` legacy aliases such as
/// `/auth/keycloak-callback.php` required by existing Keycloak client redirect URIs).
pub fn router() -> Router<Arc<HostState>> {
    Router::new()
        .route("/auth/keycloak-login", get(keycloak::handle_login))
        .route("/auth/keycloak-login.php", get(keycloak::handle_login))
        .route("/auth/keycloak-callback", get(keycloak::handle_callback))
        .route("/auth/keycloak-callback.php", get(keycloak::handle_callback))
        .route("/auth/keycloak-logout", any(keycloak::handle_logout))
        .route("/auth/keycloak-logout.php", any(keycloak::handle_logout))
        .route("/auth/local-login", any(local::handle_login))
        .route("/auth/local-login.php", any(local::handle_login))
        .route("/auth/local-register", any(local::handle_register))
        .route("/auth/local-register.php", any(local::handle_register))
        .route("/auth/local-logout", any(local::handle_logout))
        .route("/auth/local-logout.php", any(local::handle_logout))
}
