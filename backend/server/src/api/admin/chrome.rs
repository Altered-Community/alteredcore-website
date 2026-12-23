mod announcements;
mod footer;
mod menus;
mod shortcodes;
mod site_chrome;

use std::sync::Arc;

use axum::Router;
use axum::routing::{get, post, put};

use crate::state::HostState;

pub fn router() -> Router<Arc<HostState>> {
    Router::new()
        // Site Settings
        .route(
            "/api/v1/admin/settings",
            get(site_chrome::get_settings).put(site_chrome::save_settings),
        )
        // Banner
        .route(
            "/api/v1/admin/banner",
            get(site_chrome::get_banner).put(site_chrome::save_banner),
        )
        // Announcements
        .route(
            "/api/v1/admin/announcements",
            get(announcements::list_announcements).post(announcements::create_announcement),
        )
        .route(
            "/api/v1/admin/announcements/{id}",
            get(announcements::get_announcement)
                .put(announcements::update_announcement)
                .delete(announcements::delete_announcement),
        )
        .route(
            "/api/v1/admin/announcements/{id}/toggle-active",
            post(announcements::toggle_announcement_active),
        )
        // Logo
        .route(
            "/api/v1/admin/logo",
            get(site_chrome::get_logo)
                .put(site_chrome::save_logo)
                .delete(site_chrome::delete_logo),
        )
        // Navigation
        .route(
            "/api/v1/admin/nav",
            get(menus::list_nav).post(menus::create_nav),
        )
        .route(
            "/api/v1/admin/nav/{id}",
            get(menus::get_nav)
                .put(menus::update_nav)
                .delete(menus::delete_nav),
        )
        .route("/api/v1/admin/nav/{id}/toggle", post(menus::toggle_nav))
        .route("/api/v1/admin/nav/{id}/move", post(menus::move_nav))
        // Sidebar
        .route(
            "/api/v1/admin/sidebar",
            get(menus::list_sidebar).post(menus::create_sidebar),
        )
        .route(
            "/api/v1/admin/sidebar/{id}",
            get(menus::get_sidebar)
                .put(menus::update_sidebar)
                .delete(menus::delete_sidebar),
        )
        .route(
            "/api/v1/admin/sidebar/{id}/toggle",
            post(menus::toggle_sidebar),
        )
        .route("/api/v1/admin/sidebar/{id}/move", post(menus::move_sidebar))
        // User Menu
        .route(
            "/api/v1/admin/user-menu",
            get(menus::list_user_menu).post(menus::create_user_menu),
        )
        .route(
            "/api/v1/admin/user-menu/{id}",
            get(menus::get_user_menu)
                .put(menus::update_user_menu)
                .delete(menus::delete_user_menu),
        )
        .route(
            "/api/v1/admin/user-menu/{id}/toggle",
            post(menus::toggle_user_menu),
        )
        .route(
            "/api/v1/admin/user-menu/{id}/move",
            post(menus::move_user_menu),
        )
        // Footer
        .route("/api/v1/admin/footer", get(footer::get_footer))
        .route(
            "/api/v1/admin/footer/tagline",
            put(footer::save_footer_tagline),
        )
        .route("/api/v1/admin/footer/legal", put(footer::save_footer_legal))
        .route(
            "/api/v1/admin/footer/columns/titles",
            put(footer::save_footer_column_titles),
        )
        .route(
            "/api/v1/admin/footer/columns/content",
            put(footer::save_footer_column_content),
        )
        .route(
            "/api/v1/admin/footer/links",
            post(footer::create_footer_link),
        )
        .route(
            "/api/v1/admin/footer/links/{id}",
            put(footer::update_footer_link).delete(footer::delete_footer_link),
        )
        .route(
            "/api/v1/admin/footer/links/{id}/move",
            post(footer::move_footer_link),
        )
        // Privacy
        .route(
            "/api/v1/admin/privacy",
            get(site_chrome::get_privacy).put(site_chrome::save_privacy),
        )
        // Shortcodes
        .route(
            "/api/v1/admin/shortcodes",
            get(shortcodes::list_shortcodes).post(shortcodes::create_shortcode),
        )
        .route(
            "/api/v1/admin/shortcodes/{tag}",
            get(shortcodes::get_shortcode)
                .put(shortcodes::update_shortcode)
                .delete(shortcodes::delete_shortcode),
        )
        // Maintenance
        .route(
            "/api/v1/admin/maintenance",
            get(site_chrome::get_maintenance).put(site_chrome::save_maintenance),
        )
}
