use std::collections::HashMap;

use serde_json::{Map, Value, json};
use sql_macros::sql;
use sqlx::Row;

use crate::auth::extractors::SessionContext;
use crate::policy::features::{FooterLinkItem, RawNavItem, RawSidebarItem, RawUserMenuItem};
use crate::policy::maintenance::{is_maintenance_enabled, maintenance_content};
use crate::state::HostState;

use super::analytics::extract_tracked_page_slug;
use super::manifest::{
    AppManifest, PreloadLink, build_spa_shell_document_stylesheets, ds_density_script, ds_url,
    file_mtime_secs, read_local_logo_dimensions,
};
use super::seo::{RouteMeta, resolve_nav_url, resolve_url_lang};
use super::{SPA_APP_CONTRACT_VERSION, html_escape, safe_json_for_script};

const SITE_DESCRIPTION_EN: &str = "Unofficial community website";
const SITE_DESCRIPTION_FR: &str = "Site communautaire non officiel";

/// Build the full `#ac-bootstrap` / `GET /api/v1/site/bootstrap` JSON payload.
/// Matches `includes/spa-shell.php::spaSiteBootstrapPayload()`.
pub async fn build_site_bootstrap_payload(
    state: &HostState,
    ctx: &mut SessionContext,
    consume_flash: bool,
    maintenance_enforced: bool,
) -> Value {
    let settings = state.settings.all().await;
    let base = &state.config.base_url;
    let ui_lang = ctx.ui_lang();
    let lang = ctx.lang.clone();
    let is_admin = ctx.admin.can_view_admin_panel_effective();
    let site_name = settings
        .get("site_name")
        .filter(|s| !s.is_empty())
        .cloned()
        .unwrap_or_else(|| state.config.site_name.clone());

    let csrf = ctx.ensure_csrf();
    let raw_logo = settings.get("logo_path").cloned().unwrap_or_default();
    let logo_path = crate::api::site::asset_url(base, &raw_logo);
    let sprite_version = file_mtime_secs(&state.config.static_dir.join("design-system/icons/sprite.svg"))
        .map(|t| t.to_string())
        .unwrap_or_default();

    let kc_mode = state.config.keycloak.is_enabled();
    let auth_obj = json!({
        "provider": if kc_mode { "keycloak" } else { "local" },
        "loginUrl": if kc_mode { format!("{base}/auth/keycloak-login") } else { format!("{base}/pages/login") },
        "logoutUrl": if kc_mode { format!("{base}/auth/keycloak-logout") } else { format!("{base}/auth/local-logout") },
        "allowRegister": state.config.local_allow_register,
        "keycloakOrigin": state.config.keycloak.origin(),
    });

    if maintenance_enforced {
        let mc = maintenance_content(&settings, ui_lang);
        return json!({
            "version": SPA_APP_CONTRACT_VERSION,
            "baseUrl": base,
            "spriteVersion": sprite_version,
            "siteName": site_name,
            "logoPath": logo_path,
            "logoWidth": Value::Null,
            "logoHeight": Value::Null,
            "lang": lang,
            "uiLang": ui_lang,
            "user": Value::Null,
            "csrf": csrf,
            "auth": auth_obj,
            "services": {},
            "flags": {
                "isAdmin": false,
                "collectionMode": false,
                "showNewsletter": false,
                "hiddenFeatureSlugs": [],
                "disabledFeatures": [],
                "disabledFeatureSlugs": [],
                "maintenanceEnabled": true,
                "maintenanceTitle": mc.title,
                "maintenanceText": mc.text,
                "codePageSlugs": [],
            },
            "nav": [],
            "sidebar": [],
            "userMenu": [],
            "footer": { "columns": [], "rights": "" },
            "cookieConsent": { "needed": false, "message": "" },
            "flash": Value::Null,
        });
    }

    let user_val = if let Some(ref u) = ctx.resolved_user {
        json!({
            "id": u.id,
            "username": u.username,
            "email": u.email,
            "sub": u.sub,
            "isAdmin": is_admin,
        })
    } else if ctx.admin.is_super_admin {
        json!({
            "id": ctx.data.user_id.unwrap_or(0),
            "username": ctx.data.admin_username.as_deref()
                .or(ctx.data.local_username.as_deref())
                .unwrap_or("admin"),
            "email": Value::Null,
            "sub": Value::Null,
            "isAdmin": is_admin,
        })
    } else {
        Value::Null
    };

    let policy = state
        .features()
        .evaluate(&settings, is_admin, base, &ctx.meta.host);

    let mut services_map = Map::new();
    services_map.insert("cards".into(), Value::String(state.config.services.public_cards()));
    services_map.insert("cardApi".into(), Value::String(state.config.services.public_card_api()));
    services_map.insert("cdn".into(), Value::String(state.config.services.public_cdn()));
    services_map.insert(
        "communityCdn".into(),
        Value::String(state.config.services.public_community_cdn()),
    );
    services_map.insert(
        "uniques".into(),
        Value::String(state.config.services.public_uniques()),
    );

    for name in state.config.services.proxy_targets().keys() {
        if policy.is_service_available(name) {
            services_map.insert(
                (*name).to_string(),
                Value::String(format!("{base}/api/v1/services/{name}")),
            );
        }
    }

    let resolve_url = |raw: &str, id: i64, is_iframe: bool| -> String {
        resolve_nav_url(raw, id, is_iframe, base, &lang)
    };

    let raw_nav = load_nav_items(state.db.as_ref(), ui_lang).await;
    let nav = policy.filter_nav_items(&raw_nav, &resolve_url);

    let raw_sidebar = load_sidebar_items(state.db.as_ref(), ui_lang).await;
    let sidebar = policy.filter_sidebar_items(&raw_sidebar, &resolve_url);

    let raw_user_menu = load_user_menu_items(state.db.as_ref(), ui_lang).await;
    let user_menu = policy.filter_user_menu_items(&raw_user_menu, &resolve_url);

    let footer_links = policy.filter_footer_links(load_footer_links(state.db.as_ref(), ui_lang, base, &lang).await);
    let mut footer_cols: Vec<Value> = (1..=4)
        .map(|col| {
            let title = settings
                .get(&format!("footer_col{col}_title_{ui_lang}"))
                .cloned()
                .unwrap_or_default();
            let raw_content = settings
                .get(&format!("footer_col{col}_content_{ui_lang}"))
                .cloned()
                .unwrap_or_default();
            let content = policy.sanitize_html_links(&raw_content);
            let links: Vec<&FooterLinkItem> = footer_links
                .iter()
                .filter(|fl| fl.column == col)
                .collect();
            json!({
                "title": title,
                "content": content,
                "links": links,
            })
        })
        .collect();
    let _ = &mut footer_cols;

    let consent_default = if ui_lang == "fr" {
        "Ce site utilise des cookies nécessaires à son fonctionnement (session, préférence de langue). Aucun cookie de suivi ou publicitaire n'est utilisé."
    } else {
        "This site uses cookies necessary for it to function (session, language preference). No tracking or advertising cookies are used."
    };
    let consent_msg = settings
        .get(&format!("cookie_consent_{lang}"))
        .filter(|s| !s.is_empty())
        .or_else(|| {
            settings
                .get(&format!("cookie_consent_{ui_lang}"))
                .filter(|s| !s.is_empty())
        })
        .map(String::as_str)
        .unwrap_or(consent_default);

    let rights_default = if ui_lang == "fr" {
        "Tous droits réservés."
    } else {
        "All rights reserved."
    };
    let rights = settings
        .get(&format!("footer_rights_{ui_lang}"))
        .filter(|s| !s.is_empty())
        .map(String::as_str)
        .unwrap_or(rights_default);

    let flash = if consume_flash {
        let f = ctx.data.take_flash();
        if f.is_some() {
            ctx.dirty = true;
        }
        f
    } else {
        ctx.data.flash.clone()
    };

    let maint = maintenance_content(&settings, ui_lang);

    let mut disabled_slugs: Vec<String> = policy.disabled_slug_set().iter().cloned().collect();
    disabled_slugs.sort();
    let mut hidden_slugs: Vec<String> = policy.hidden_slug_set().iter().cloned().collect();
    hidden_slugs.sort();

    // Feature bootstrap extensions & flags matching `features/*/spa-hooks.php`
    let cards_active = policy.is_feature_active("cards");
    let ownership_active = policy.is_feature_active("ownership")
        && !state.config.services.ownership_api_url.trim().is_empty();
    let card_scan_active = policy.is_feature_active("card-scan");

    let mut flags = json!({
        "isAdmin": is_admin,
        "collectionMode": cards_active && state.config.collection_mode,
        "showNewsletter": state.config.show_newsletter,
        "hiddenFeatureSlugs": hidden_slugs,
        "disabledFeatures": policy.disabled_feature_ids(),
        "disabledFeatureSlugs": disabled_slugs,
        "maintenanceEnabled": is_maintenance_enabled(&settings),
        "maintenanceTitle": maint.title,
        "maintenanceText": maint.text,
        "codePageSlugs": [],
        "ownershipActive": ownership_active,
        "cardScanPages": if card_scan_active { state.config.services.card_scan_pages.clone() } else { Vec::new() },
        "cardScanApiUrl": state.config.services.card_scan_api_url,
    });
    let _ = &mut flags;

    let (logo_width, logo_height) = read_local_logo_dimensions(&state.config.static_dir, &raw_logo);

    let mut payload = json!({
        "version": SPA_APP_CONTRACT_VERSION,
        "baseUrl": base,
        "spriteVersion": sprite_version,
        "siteName": site_name,
        "logoPath": logo_path,
        "logoWidth": logo_width,
        "logoHeight": logo_height,
        "lang": lang,
        "uiLang": ui_lang,
        "user": user_val,
        "csrf": csrf,
        "auth": auth_obj,
        "services": services_map,
        "flags": flags,
        "nav": nav,
        "sidebar": sidebar,
        "userMenu": user_menu,
        "footer": {
            "columns": footer_cols,
            "rights": rights,
        },
        "cookieConsent": {
            "needed": ctx.meta.cookie("alteredcore_consent").is_none_or(str::is_empty),
            "message": consent_msg,
        },
        "flash": flash,
    });

    if let Some(obj) = payload.as_object_mut() {
        if cards_active {
            let frontier = state
                .resolve_uniques_frontier_format(&settings)
                .await
                .unwrap_or_default();
            obj.insert("uniquesFrontierFormat".into(), Value::String(frontier));
        }
        if policy.is_feature_active("ownership") {
            let ow = state.config.services.ownership_web_url.trim().trim_end_matches('/');
            let ow_val = if ow.is_empty() {
                String::new()
            } else {
                format!("{ow}/")
            };
            obj.insert("ownershipWebUrl".into(), Value::String(ow_val));
        }
    }

    payload
}

pub(super) struct SpaRenderParams<'a> {
    pub(super) settings: &'a HashMap<String, String>,
    pub(super) ctx: &'a SessionContext,
    pub(super) request_path: &'a str,
    pub(super) query: &'a HashMap<String, String>,
    pub(super) site_name: &'a str,
    pub(super) route_meta: &'a RouteMeta,
    pub(super) manifest: &'a AppManifest,
    pub(super) preloads: &'a [PreloadLink],
    pub(super) bootstrap: &'a Value,
    pub(super) is_admin: bool,
}

pub(super) fn render_spa_html(state: &HostState, params: SpaRenderParams<'_>) -> String {
    let SpaRenderParams {
        settings,
        ctx,
        request_path,
        query,
        site_name,
        route_meta,
        manifest,
        preloads,
        bootstrap,
        is_admin,
    } = params;
    let base = &state.config.base_url;
    let lang = &ctx.lang;
    let ui_lang = ctx.ui_lang();
    let http_status = route_meta.status;

    let meta_title = if route_meta.title.is_empty() {
        site_name.to_string()
    } else {
        format!("{} — {site_name}", route_meta.title)
    };
    let og_title = if route_meta.og_title.is_empty() {
        meta_title.clone()
    } else {
        route_meta.og_title.clone()
    };
    let default_desc = if lang == "fr" {
        SITE_DESCRIPTION_FR
    } else {
        SITE_DESCRIPTION_EN
    };
    let meta_desc = if !route_meta.description.is_empty() {
        route_meta.description.clone()
    } else {
        settings
            .get(&format!("meta_description_{lang}"))
            .filter(|s| !s.is_empty())
            .or_else(|| {
                settings
                    .get(&format!("meta_description_{ui_lang}"))
                    .filter(|s| !s.is_empty())
            })
            .cloned()
            .unwrap_or_else(|| default_desc.to_string())
    };
    let tw_handle = settings.get("twitter_handle").cloned().unwrap_or_default();
    let meta_author = settings.get("meta_author").cloned().unwrap_or_default();
    let meta_kw = settings.get("meta_keywords").cloned().unwrap_or_default();
    let theme_color = if !route_meta.theme_color.is_empty() {
        route_meta.theme_color.clone()
    } else {
        state
            .cached_ds_token("--ac-header-bg", "light")
            .unwrap_or_else(|| "#1a6fd9".to_string())
    };

    let host = &ctx.meta.canonical_origin;
    const CANONICAL_PARAMS: &[&str] = &["slug", "id", "ref", "card_lang", "cat", "page", "nav"];
    let mut qp: Vec<(&str, &str)> = Vec::new();
    for &k in CANONICAL_PARAMS {
        if let Some(v) = query.get(k)
            && !v.is_empty()
        {
            qp.push((k, v.as_str()));
        }
    }
    let qs = serde_urlencoded::to_string(&qp).unwrap_or_default();
    let canonical_url = if qs.is_empty() {
        format!("{host}{request_path}")
    } else {
        format!("{host}{request_path}?{qs}")
    };
    let sep = if qs.is_empty() { "?" } else { "&" };
    let rel_slug = extract_tracked_page_slug(request_path, base);
    let og_type = if matches!(
        rel_slug.as_str(),
        "news-detail" | "deck" | "card" | "tournament"
    ) {
        "article"
    } else {
        "website"
    };
    let og_locale = if lang == "fr" { "fr_FR" } else { "en_US" };

    let og_raw = if !route_meta.image.is_empty() {
        route_meta.image.clone()
    } else if let Some(og) = settings.get("og_image").filter(|s| !s.is_empty()) {
        format!("{base}/{}", og.trim_start_matches('/'))
    } else {
        String::new()
    };
    let og_image = if !og_raw.is_empty() {
        if og_raw.contains("//") {
            og_raw
        } else {
            format!("{host}{og_raw}")
        }
    } else {
        format!("{host}{base}/assets/favicon/web-app-manifest-512x512.png")
    };

    let mut head_extra = String::with_capacity(2048);
    if !meta_kw.is_empty() {
        head_extra.push_str(&format!(
            "    <meta name=\"keywords\"    content=\"{}\">\n",
            html_escape(&meta_kw)
        ));
    }
    if !meta_author.is_empty() {
        head_extra.push_str(&format!(
            "    <meta name=\"author\"      content=\"{}\">\n",
            html_escape(&meta_author)
        ));
    }
    if http_status == 200 {
        head_extra.push_str(&format!(
            "    <!-- Canonical + hreflang -->\n\
             \x20   <link rel=\"canonical\"  href=\"{c}\">\n\
             \x20   <link rel=\"alternate\"  hreflang=\"x-default\" href=\"{c}\">\n\
             \x20   <link rel=\"alternate\"  hreflang=\"en\"        href=\"{c}{sep}lang=en\">\n\
             \x20   <link rel=\"alternate\"  hreflang=\"fr\"        href=\"{c}{sep}lang=fr\">\n",
            c = html_escape(&canonical_url),
        ));
    }
    let oembed_tag = if !route_meta.oembed_url.is_empty() {
        let href = if route_meta.oembed_url.contains("//") {
            route_meta.oembed_url.clone()
        } else {
            format!("{host}{}", route_meta.oembed_url)
        };
        format!(
            "    <link rel=\"alternate\" type=\"application/json+oembed\" href=\"{}\">\n",
            html_escape(&href)
        )
    } else {
        String::new()
    };
    let tw_site_tag = if !tw_handle.is_empty() {
        format!(
            "    <meta name=\"twitter:site\"        content=\"{}\">\n",
            html_escape(&tw_handle)
        )
    } else {
        String::new()
    };
    let hero_preload_tag = if !route_meta.preload_image.is_empty() {
        format!(
            "    <link rel=\"preload\" as=\"image\" fetchpriority=\"high\" href=\"{}\">\n",
            html_escape(&route_meta.preload_image)
        )
    } else {
        String::new()
    };

    let mut css_tags = String::new();
    let component_files = state.cached_ds_component_files();
    for ds_css in build_spa_shell_document_stylesheets(&component_files) {
        let href = ds_url(&state.config.static_dir, base, &ds_css);
        css_tags.push_str(&format!(
            "    <link rel=\"stylesheet\" href=\"{}\">\n",
            html_escape(&href)
        ));
    }
    let site_style_v = file_mtime_secs(&state.config.static_dir.join("css/style.css"))
        .map(|t| format!("?v={t}"))
        .unwrap_or_default();
    css_tags.push_str(&format!(
        "    <link rel=\"stylesheet\" href=\"{}\">\n",
        html_escape(&format!("{base}/css/style.css{site_style_v}"))
    ));
    let icons_v = file_mtime_secs(&state.config.static_dir.join("assets/font/alteredicons.css"))
        .map(|t| format!("?v={t}"))
        .unwrap_or_default();
    css_tags.push_str(&format!(
        "    <link rel=\"stylesheet\" href=\"{}\">\n",
        html_escape(&format!("{base}/assets/font/alteredicons.css{icons_v}"))
    ));
    for css_href in &manifest.css {
        css_tags.push_str(&format!(
            "    <link rel=\"stylesheet\" href=\"{}\">\n",
            html_escape(css_href)
        ));
    }
    for cf_href in &manifest.card_fonts_css {
        let esc = html_escape(cf_href);
        css_tags.push_str(&format!(
            "    <link rel=\"preload\" href=\"{esc}\" as=\"style\" onload=\"this.onload=null;this.rel='stylesheet'\">\n\
             \x20   <noscript><link rel=\"stylesheet\" href=\"{esc}\"></noscript>\n"
        ));
    }
    for p in preloads {
        if p.as_kind == "module" {
            css_tags.push_str(&format!(
                "    <link rel=\"modulepreload\" href=\"{}\">\n",
                html_escape(&p.href)
            ));
        }
    }

    let scripts_html = if let Some(ref err) = manifest.error {
        let msg = if ui_lang == "fr" {
            "Le front-end n’est pas encore compilé."
        } else {
            "The front-end bundle has not been built yet."
        };
        let detail = if is_admin {
            format!("<br><small>{}</small>", html_escape(err))
        } else {
            String::new()
        };
        format!(
            "    <div class=\"ac-page\">\n\
             \x20       <div class=\"ac-notice ac-notice--warning\" role=\"alert\">{msg}{detail}</div>\n\
             \x20   </div>\n"
        )
    } else {
        manifest
            .js
            .iter()
            .map(|src| {
                format!(
                    "    <script type=\"module\" src=\"{}\"></script>\n",
                    html_escape(src)
                )
            })
            .collect()
    };

    let noscript_msg = if ui_lang == "fr" {
        "Cette application nécessite JavaScript."
    } else {
        "This application requires JavaScript."
    };
    let bootstrap_json = safe_json_for_script(bootstrap);

    format!(
        r#"<!DOCTYPE html>
<html lang="{lang_esc}">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5, viewport-fit=cover">
    <title>{title_esc}</title>
    <meta name="description" content="{desc_esc}">
    <meta name="robots"      content="{robots_esc}">
{head_extra}
    <!-- Open Graph -->
    <meta property="og:type"        content="{og_type}">
    <meta property="og:site_name"   content="{site_esc}">
    <meta property="og:title"       content="{og_title_esc}">
    <meta property="og:description" content="{desc_esc}">
    <meta property="og:url"         content="{og_url_esc}">
    <meta property="og:locale"      content="{og_locale}">
    <meta property="og:image"       content="{og_img_esc}">
{oembed_tag}
    <!-- Twitter Card -->
    <meta name="twitter:card"        content="summary_large_image">
    <meta name="twitter:title"       content="{og_title_esc}">
    <meta name="twitter:description" content="{desc_esc}">
    <meta name="twitter:image"       content="{og_img_esc}">
{tw_site_tag}
    <!-- Favicons -->
    <link rel="apple-touch-icon" sizes="180x180" href="{base_esc}/assets/favicon/apple-touch-icon.png">
    <link rel="icon" type="image/png" sizes="96x96" href="{base_esc}/assets/favicon/favicon-96x96.png">
    <link rel="icon" type="image/png" sizes="32x32" href="{base_esc}/assets/favicon/favicon-32x32.png">
    <link rel="icon" type="image/png" sizes="16x16" href="{base_esc}/assets/favicon/favicon-16x16.png">
    <link rel="manifest"      href="{base_esc}/manifest.webmanifest?lang={ui_lang}">
    <link rel="shortcut icon" href="{base_esc}/assets/favicon/favicon.ico">
    <meta name="apple-mobile-web-app-title"            content="{site_esc}">
    <meta name="apple-mobile-web-app-capable"          content="yes">
    <meta name="apple-mobile-web-app-status-bar-style" content="default">
    <meta name="mobile-web-app-capable"                content="yes">
    <meta name="application-name"                      content="{site_esc}">
    <meta name="theme-color"                           content="{theme_color_esc}" data-ac-auto>

    <!-- Density and theme before first paint -->
    <script>{density_script}</script>
    <script>(function(){{var p=new URLSearchParams(location.search),u=p.get('theme'),v=(u==='dark'||u==='light')?u:null,s=null;try{{s=localStorage.getItem('acTheme');}}catch(e){{}}var t=v||s;if(u!==null){{if(v){{try{{localStorage.setItem('acTheme',v);}}catch(e){{}}}}p.delete('theme');var qs=p.toString();history.replaceState(null,'',location.pathname+(qs?'?'+qs:'')+location.hash);}}if(t==='dark')document.documentElement.setAttribute('data-theme','dark');}}());</script>
{hero_preload_tag}
    <!-- Design system & fonts -->
    <link rel="preload" href="{base_esc}/design-system/fonts/figtree/figtree-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
{css_tags}</head>
<body>
    <ac-root></ac-root>
    <noscript>
        <div class="ac-page">
            <div class="ac-notice ac-notice--warning">{noscript_msg}</div>
        </div>
    </noscript>
    <script type="application/json" id="ac-bootstrap">{bootstrap_json}</script>
{scripts_html}</body>
</html>
"#,
        lang_esc = html_escape(lang),
        title_esc = html_escape(&meta_title),
        desc_esc = html_escape(&meta_desc),
        robots_esc = html_escape(&route_meta.robots),
        site_esc = html_escape(site_name),
        og_title_esc = html_escape(&og_title),
        og_url_esc = html_escape(&canonical_url),
        og_img_esc = html_escape(&og_image),
        base_esc = html_escape(base),
        theme_color_esc = html_escape(&theme_color),
        density_script = ds_density_script(),
    )
}

async fn load_nav_items(db: Option<&crate::db::Database>, ui_lang: &str) -> Vec<RawNavItem> {
    let Some(db) = db else {
        return Vec::new();
    };
    let sql = db.q(sql!(
        "SELECT id, parent_id, label_{col} AS label, description_{col} AS description, \
                url, icon, is_iframe, is_blank, is_fullwidth, hide_label, \
                is_sidebar_toggle, is_separator, is_section_header \
         FROM {nav_items} WHERE is_visible = 1 ORDER BY sort_order, id",
        col = if ui_lang == "fr" { "fr" } else { "en" },
    ));
    let Ok(rows) = sqlx::query(&sql).fetch_all(db.pool()).await else {
        return Vec::new();
    };
    let mut parents: Vec<RawNavItem> = Vec::new();
    let mut children_map: HashMap<i64, Vec<RawNavItem>> = HashMap::new();
    for row in rows {
        let item = RawNavItem {
            id: row.try_get::<i32, _>("id").map(i64::from).unwrap_or(0),
            label: row.try_get("label").unwrap_or_default(),
            description: row.try_get("description").unwrap_or_default(),
            url: row.try_get("url").unwrap_or_default(),
            icon: row.try_get("icon").unwrap_or_default(),
            hide_label: row.try_get::<i8, _>("hide_label").unwrap_or(0) != 0,
            is_blank: row.try_get::<i8, _>("is_blank").unwrap_or(0) != 0,
            is_iframe: row.try_get::<i8, _>("is_iframe").unwrap_or(0) != 0,
            is_fullwidth: row.try_get::<i8, _>("is_fullwidth").unwrap_or(0) != 0,
            is_sidebar_toggle: row.try_get::<i8, _>("is_sidebar_toggle").unwrap_or(0) != 0,
            is_section_header: row.try_get::<i8, _>("is_section_header").unwrap_or(0) != 0,
            is_separator: row.try_get::<i8, _>("is_separator").unwrap_or(0) != 0,
            children: Vec::new(),
        };
        let parent_id: Option<i32> = row.try_get("parent_id").ok().flatten();
        if let Some(pid) = parent_id.filter(|&p| p > 0) {
            children_map.entry(i64::from(pid)).or_default().push(item);
        } else {
            parents.push(item);
        }
    }
    for p in &mut parents {
        if let Some(ch) = children_map.remove(&p.id) {
            p.children = ch;
        }
    }
    parents
}

async fn load_sidebar_items(db: Option<&crate::db::Database>, ui_lang: &str) -> Vec<RawSidebarItem> {
    let Some(db) = db else {
        return Vec::new();
    };
    let sql = db.q(sql!(
        "SELECT id, label_{col} AS label, url, icon, is_separator, is_section_header, is_blank \
         FROM {sidebar_items} WHERE is_visible = 1 ORDER BY sort_order, id",
        col = if ui_lang == "fr" { "fr" } else { "en" },
    ));
    let Ok(rows) = sqlx::query(&sql).fetch_all(db.pool()).await else {
        return Vec::new();
    };
    rows.into_iter()
        .map(|row| RawSidebarItem {
            id: row.try_get::<i32, _>("id").map(i64::from).unwrap_or(0),
            label: row.try_get("label").unwrap_or_default(),
            url: row.try_get("url").unwrap_or_default(),
            icon: row.try_get("icon").unwrap_or_default(),
            is_blank: row.try_get::<i8, _>("is_blank").unwrap_or(0) != 0,
            is_section_header: row.try_get::<i8, _>("is_section_header").unwrap_or(0) != 0,
            is_separator: row.try_get::<i8, _>("is_separator").unwrap_or(0) != 0,
        })
        .collect()
}

pub fn default_user_menu_items(ui_lang: &str) -> Vec<RawUserMenuItem> {
    let is_fr = ui_lang == "fr";
    vec![
        RawUserMenuItem {
            item_type: "system".into(),
            system_key: Some("email_display".into()),
            ..Default::default()
        },
        RawUserMenuItem {
            item_type: "system".into(),
            system_key: Some("account".into()),
            label: if is_fr { "Mon compte" } else { "My account" }.into(),
            icon: Some("circle-user".into()),
            ..Default::default()
        },
        RawUserMenuItem {
            item_type: "system".into(),
            system_key: Some("admin".into()),
            label: "Admin".into(),
            icon: Some("gauge".into()),
            admin_only: true,
            ..Default::default()
        },
        RawUserMenuItem {
            item_type: "separator".into(),
            ..Default::default()
        },
        RawUserMenuItem {
            item_type: "system".into(),
            system_key: Some("theme".into()),
            label: if is_fr { "Thème" } else { "Theme" }.into(),
            icon: Some("contrast".into()),
            ..Default::default()
        },
        RawUserMenuItem {
            item_type: "system".into(),
            system_key: Some("language".into()),
            label: if is_fr { "Langue" } else { "Language" }.into(),
            icon: Some("globe".into()),
            ..Default::default()
        },
        RawUserMenuItem {
            item_type: "separator".into(),
            ..Default::default()
        },
        RawUserMenuItem {
            item_type: "system".into(),
            system_key: Some("logout".into()),
            label: if is_fr { "Déconnexion" } else { "Sign out" }.into(),
            icon: Some("log-out".into()),
            ..Default::default()
        },
    ]
}

async fn load_user_menu_items(
    db: Option<&crate::db::Database>,
    ui_lang: &str,
) -> Vec<RawUserMenuItem> {
    let Some(db) = db else {
        return default_user_menu_items(ui_lang);
    };
    let sql = db.q(sql!(
        "SELECT id, type, system_key, COALESCE(NULLIF(label_{col}, ''), label_en, '') AS label, \
                url, icon, is_visible, admin_only \
         FROM {user_menu_items} ORDER BY sort_order, id",
        col = if ui_lang == "fr" { "fr" } else { "en" },
    ));
    let Ok(rows) = sqlx::query(&sql).fetch_all(db.pool()).await else {
        return default_user_menu_items(ui_lang);
    };
    if rows.is_empty() {
        return Vec::new();
    }
    rows.into_iter()
        .filter(|row| row.try_get::<i8, _>("is_visible").unwrap_or(1) != 0)
        .map(|row| RawUserMenuItem {
            item_type: row.try_get("type").unwrap_or_else(|_| "link".into()),
            system_key: row
                .try_get::<Option<String>, _>("system_key")
                .ok()
                .flatten()
                .filter(|s| !s.is_empty()),
            label: row.try_get("label").unwrap_or_default(),
            url: row.try_get::<Option<String>, _>("url").ok().flatten(),
            icon: row.try_get::<Option<String>, _>("icon").ok().flatten(),
            admin_only: row.try_get::<i8, _>("admin_only").unwrap_or(0) != 0,
        })
        .collect()
}

async fn load_footer_links(
    db: Option<&crate::db::Database>,
    ui_lang: &str,
    base_url: &str,
    lang: &str,
) -> Vec<FooterLinkItem> {
    let Some(db) = db else {
        return Vec::new();
    };
    let sql = db.q(sql!(
        "SELECT id, label_{col} AS label, url, icon, column_num \
         FROM {footer_links} ORDER BY sort_order, id",
        col = if ui_lang == "fr" { "fr" } else { "en" },
    ));
    let Ok(rows) = sqlx::query(&sql).fetch_all(db.pool()).await else {
        return Vec::new();
    };
    rows.into_iter()
        .map(|row| {
            let mut url = resolve_url_lang(&row.try_get::<String, _>("url").unwrap_or_default(), lang);
            if !url.is_empty()
                && !url.starts_with('#')
                && !url.starts_with("http://")
                && !url.starts_with("https://")
                && !url.starts_with("mailto:")
                && !url.starts_with("//")
                && (base_url.is_empty()
                    || (url != base_url && !url.starts_with(&format!("{base_url}/"))))
            {
                url = format!("{base_url}/{}", url.trim_start_matches('/'));
            }
            let col_num = row.try_get::<i8, _>("column_num").map(i32::from).unwrap_or(2);
            let column = if (1..=4).contains(&col_num) { col_num } else { 2 };
            FooterLinkItem {
                id: row.try_get::<i32, _>("id").map(i64::from).unwrap_or(0),
                column,
                label: row.try_get("label").unwrap_or_default(),
                url,
                icon: row.try_get::<Option<String>, _>("icon").ok().flatten().unwrap_or_default(),
            }
        })
        .collect()
}
