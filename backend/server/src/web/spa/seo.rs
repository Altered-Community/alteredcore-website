use std::collections::HashMap;
use std::sync::OnceLock;

use axum::http::header;
use md5::{Digest, Md5};
use regex::Regex;
use serde_json::Value;
use sql_macros::sql;
use sqlx::Row;

use crate::policy::features::{FeaturePageInfo, FeaturePolicy};
use crate::policy::maintenance::strip_base_url;
use crate::state::HostState;

pub fn resolve_url_lang(raw: &str, lang: &str) -> String {
    let full = match lang {
        "fr" => "fr-fr",
        "es" => "es-es",
        "it" => "it-it",
        "de" => "de-de",
        _ => "en-us",
    };
    raw.replace("{lang}", lang)
        .replace("{LANG}", &lang.to_ascii_uppercase())
        .replace("{langfull}", full)
        .replace("{LANGFULL}", &full.to_ascii_uppercase())
}

pub fn resolve_nav_url(raw_url: &str, id: i64, is_iframe: bool, base_url: &str, lang: &str) -> String {
    if is_iframe && id > 0 {
        return format!("{base_url}/pages/iframe?nav={id}");
    }
    if raw_url.is_empty() || raw_url == "#" {
        return raw_url.to_string();
    }
    let resolved = resolve_url_lang(raw_url, lang);
    if !base_url.is_empty()
        && resolved.starts_with('/')
        && !resolved.starts_with("//")
        && !resolved.starts_with(&format!("{base_url}/"))
        && resolved != base_url
    {
        return format!("{base_url}{resolved}");
    }
    resolved
}

/// Legacy `.php` and `/pages/tr-card` 301 permanent redirects matching `.htaccess`.
pub fn legacy_301_redirect(
    request_path: &str,
    query: Option<&str>,
    base_url: &str,
) -> Option<String> {
    let base = base_url.trim_end_matches('/');
    let rel = strip_base_url(request_path, base);
    let qs = query
        .filter(|q| !q.is_empty())
        .map(|q| format!("?{q}"))
        .unwrap_or_default();

    // `/pages/tr-card(.php)?/?` -> `/pages/card`
    static TR_CARD_RE: OnceLock<Regex> = OnceLock::new();
    if TR_CARD_RE
        .get_or_init(|| Regex::new(r"(?i)^/pages/tr-card(?:\.php)?/?$").unwrap())
        .is_match(rel)
    {
        return Some(format!("{base}/pages/card{qs}"));
    }

    // `/pages/{slug}.php` -> `/pages/{slug}` (excluding rss.php which is a dedicated XML route)
    static PHP_PAGE_RE: OnceLock<Regex> = OnceLock::new();
    if let Some(caps) = PHP_PAGE_RE
        .get_or_init(|| Regex::new(r"(?i)^/pages/([a-z0-9_-]+)\.php$").unwrap())
        .captures(rel)
    {
        let slug = caps[1].to_ascii_lowercase();
        if slug != "rss" {
            return Some(format!("{base}/pages/{slug}{qs}"));
        }
    }
    None
}

/// Feature pre-render 302 redirects (`card-scan` `/pages/qrscan?r=...` and `rebuilder` `/pages/rebuilder/*`).
pub fn feature_redirect_url(
    request_path: &str,
    query: &HashMap<String, String>,
    base_url: &str,
    policy: &FeaturePolicy,
) -> Option<String> {
    let base = base_url.trim_end_matches('/');
    let rel = format!(
        "/{}",
        strip_base_url(request_path, base)
            .trim_end_matches('/')
            .trim_start_matches('/')
    );

    // 1. features/card-scan/spa-hooks.php: /pages/qrscan?r=<ref>&l=<lang>
    if rel.eq_ignore_ascii_case("/pages/qrscan")
        && let Some(raw_r) = query.get("r").filter(|s| !s.is_empty())
    {
        if !policy.is_feature_active("card-scan")
            || policy.is_page_blocked("qrscan")
            || policy.is_page_blocked("card")
        {
            return None;
        }
        let ref_enc = content_html::raw_url_encode(raw_r);
        let ql = query
            .get("l")
            .filter(|s| !s.is_empty())
            .map(String::as_str)
            .unwrap_or("en");
        let ql_enc = content_html::raw_url_encode(ql);
        return Some(format!("{base}/pages/card?ref={ref_enc}&card_lang={ql_enc}"));
    }

    // 2. features/rebuilder/spa-hooks.php: /pages/rebuilder/*
    static REBUILDER_RE: OnceLock<Regex> = OnceLock::new();
    if let Some(caps) = REBUILDER_RE
        .get_or_init(|| Regex::new(r"^/pages/rebuilder(?:/(.*))?$").unwrap())
        .captures(&rel)
    {
        if !policy.is_feature_active("rebuilder") || policy.is_page_blocked("rebuilder") {
            return None;
        }
        let sub = caps
            .get(1)
            .map(|m| m.as_str().trim_matches('/'))
            .unwrap_or("");
        let id = query.get("id").map(String::as_str).unwrap_or("");
        let mut params: Vec<(String, String)> = Vec::new();

        static DECK_VIEW_RE: OnceLock<Regex> = OnceLock::new();
        static DECK_EDIT_RE: OnceLock<Regex> = OnceLock::new();

        let page = if sub.is_empty() && !id.is_empty() {
            params.push(("id".into(), id.into()));
            "deckbuilder"
        } else if sub == "deck" && !id.is_empty() {
            params.push(("id".into(), id.into()));
            "deck"
        } else if sub == "decks/new" {
            "deckbuilder"
        } else if let Some(dm) = DECK_VIEW_RE
            .get_or_init(|| Regex::new(r"^decks/([^/]+)(?:/(deck|description|main|cartes))?$").unwrap())
            .captures(sub)
        {
            let decoded_id = percent_encoding::percent_decode_str(&dm[1])
                .decode_utf8_lossy()
                .into_owned();
            params.push(("id".into(), decoded_id));
            if let Some(tab) = dm.get(2).map(|m| m.as_str())
                && tab != "cartes"
            {
                params.push(("tab".into(), tab.into()));
            }
            "deck"
        } else {
            let em = DECK_EDIT_RE
                .get_or_init(|| Regex::new(r"^decks/([^/]+)/edit(?:/(apercu|deck|main))?$").unwrap())
                .captures(sub)?;
            let decoded_id = percent_encoding::percent_decode_str(&em[1])
                .decode_utf8_lossy()
                .into_owned();
            params.push(("id".into(), decoded_id));
            if let Some(view) = em.get(2).map(|m| m.as_str()) {
                params.push(("view".into(), view.into()));
            }
            "deckbuilder"
        };

        for (k, v) in query {
            if k != "id" && !params.iter().any(|(pk, _)| pk == k) {
                params.push((k.clone(), v.clone()));
            }
        }
        let qs = serde_urlencoded::to_string(&params).unwrap_or_default();
        return Some(if qs.is_empty() {
            format!("{base}/pages/{page}")
        } else {
            format!("{base}/pages/{page}?{qs}")
        });
    }

    None
}

/// Validate subpaths under `/pages/{slug}/{subpath}` matching `features/rebuilder/spa-hooks.php`.
pub fn subpath_is_valid(slug: &str, sub_path: &str, policy: &FeaturePolicy) -> bool {
    if !policy.is_feature_active("rebuilder") {
        return false;
    }
    static DECKS_SUB_RE: OnceLock<Regex> = OnceLock::new();
    static REBUILDER_SUB_RE: OnceLock<Regex> = OnceLock::new();
    match slug {
        "decks" => {
            sub_path == "new"
                || DECKS_SUB_RE
                    .get_or_init(|| {
                        Regex::new(r"^[^/]+(?:/(?:cartes|deck|description|main|edit(?:/(?:apercu|deck|main))?))?$")
                            .unwrap()
                    })
                    .is_match(sub_path)
        }
        "rebuilder" => {
            matches!(sub_path, "decks" | "decks/new" | "deck" | "deckbuilder")
                || REBUILDER_SUB_RE
                    .get_or_init(|| {
                        Regex::new(r"^decks/[^/]+(?:/(?:cartes|deck|description|main|edit(?:/(?:apercu|deck|main))?))?$")
                            .unwrap()
                    })
                    .is_match(sub_path)
        }
        _ => false,
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RouteMeta {
    pub status: u16,
    pub title: String,
    pub og_title: String,
    pub description: String,
    pub image: String,
    pub theme_color: String,
    pub oembed_url: String,
    pub preload_image: String,
    pub robots: String,
}

impl Default for RouteMeta {
    fn default() -> Self {
        Self {
            status: 200,
            title: String::new(),
            og_title: String::new(),
            description: String::new(),
            image: String::new(),
            theme_color: String::new(),
            oembed_url: String::new(),
            preload_image: String::new(),
            robots: "index, follow".to_string(),
        }
    }
}

#[derive(Debug, Clone)]
pub struct NewsMetaRow {
    pub title_en: String,
    pub title_fr: String,
    pub excerpt_en: String,
    pub excerpt_fr: String,
    pub image: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ContentPageMetaRow {
    pub title_en: String,
    pub title_fr: String,
    pub is_visible: bool,
}

#[derive(Debug, Clone)]
pub struct RouteMetaInput<'a> {
    pub lang: &'a str,
    pub ui_lang: &'a str,
    pub base_url: &'a str,
    pub is_admin: bool,
    pub can_view_draft_pages: bool,
    pub maintenance_title: &'a str,
    pub cdn_public_url: &'a str,
    pub banner_bg_image: Option<&'a str>,
    pub deck_meta: Option<RouteMeta>,
    pub news_row: Option<NewsMetaRow>,
    pub content_page: Option<ContentPageMetaRow>,
    pub policy: &'a FeaturePolicy,
    pub feature_pages: &'a [FeaturePageInfo],
    pub alias_groups: &'a [Vec<String>],
}

/// Pure route-metadata & HTTP status code resolver matching `includes/spa-shell.php::spaResolveRouteMetaWith()`.
pub fn resolve_route_meta_pure(
    request_path: &str,
    query: &HashMap<String, String>,
    ctx: &RouteMetaInput<'_>,
) -> RouteMeta {
    let mut meta = RouteMeta::default();
    let base = ctx.base_url.trim_end_matches('/');
    let rel = format!("/{}", strip_base_url(request_path, base).trim_start_matches('/'));
    let rel_trimmed = if rel == "/" {
        "/"
    } else {
        rel.trim_end_matches('/')
    };

    // Unified Angular 22 Admin UI routes (/admin and /admin/*)
    if rel_trimmed == "/admin" || rel_trimmed.starts_with("/admin/") {
        meta.title = "Admin".to_string();
        meta.robots = "noindex, nofollow".to_string();
        return meta;
    }

    if matches!(
        rel_trimmed,
        "/" | "/index.php" | "/pages/index" | "/pages/home"
    ) {
        if let Some(bg) = ctx.banner_bg_image.filter(|s| !s.is_empty()) {
            meta.preload_image = format!("{base}/{}", bg.trim_start_matches('/'));
        }
        return meta;
    }

    static PAGES_RE: OnceLock<Regex> = OnceLock::new();
    let Some(caps) = PAGES_RE
        .get_or_init(|| Regex::new(r"(?i)^/pages/([a-z0-9_-]+)(?:/(.*))?$").unwrap())
        .captures(rel_trimmed)
    else {
        meta.status = 404;
        meta.robots = "noindex, nofollow".to_string();
        return meta;
    };

    let slug = caps[1].to_ascii_lowercase();
    let sub_path = caps.get(2).map(|m| m.as_str()).unwrap_or("");

    // Disabled feature -> 404 even for admins
    if ctx.policy.is_page_disabled(&slug) {
        meta.status = 404;
        meta.robots = "noindex, nofollow".to_string();
        return meta;
    }
    // Hidden feature -> 404 for non-admins
    if ctx.policy.hidden_slug_set().contains(&slug) && !ctx.is_admin {
        meta.status = 404;
        meta.robots = "noindex, nofollow".to_string();
        return meta;
    }

    if !sub_path.is_empty() && !subpath_is_valid(&slug, sub_path, ctx.policy) {
        meta.status = 404;
        meta.robots = "noindex, nofollow".to_string();
        return meta;
    }

    // Feature hook: cards (/pages/card?ref=...)
    if slug == "card" && sub_path.is_empty() && ctx.policy.is_feature_active("cards") {
        let raw_ref = query
            .get("ref")
            .or_else(|| query.get("id"))
            .map(|s| s.trim())
            .unwrap_or("");
        static REF_RE: OnceLock<Regex> = OnceLock::new();
        if !raw_ref.is_empty()
            && REF_RE
                .get_or_init(|| Regex::new(r"^[A-Za-z0-9_-]+$").unwrap())
                .is_match(raw_ref)
        {
            let parts: Vec<&str> = raw_ref.split('_').collect();
            let set = parts.get(1).copied().unwrap_or("");
            if !set.is_empty() && !ctx.cdn_public_url.is_empty() {
                let is_unique = parts
                    .get(5)
                    .and_then(|s| s.chars().next())
                    .is_some_and(|c| c.eq_ignore_ascii_case(&'U'));
                let asset_ref = if is_unique {
                    static TRAILING_NUM_RE: OnceLock<Regex> = OnceLock::new();
                    TRAILING_NUM_RE
                        .get_or_init(|| Regex::new(r"_\d+$").unwrap())
                        .replace(raw_ref, "")
                        .into_owned()
                } else {
                    raw_ref.to_string()
                };
                let title = if ctx.lang == "fr" { "Carte" } else { "Card" };
                meta.title = title.to_string();
                meta.og_title = title.to_string();
                meta.image = format!(
                    "{}/cards/assets/{set}/{asset_ref}.webp",
                    ctx.cdn_public_url.trim_end_matches('/')
                );
                return meta;
            }
        }
    }

    // Feature hook: rebuilder deck OG metadata (if resolved from Decks API)
    if let Some(ref dm) = ctx.deck_meta
        && (!dm.title.trim().is_empty() || !dm.image.is_empty())
    {
        if !dm.title.trim().is_empty() {
            meta.title = dm.title.clone();
            meta.og_title = dm.title.clone();
        }
        if !dm.image.is_empty() {
            meta.description = dm.description.clone();
            meta.image = dm.image.clone();
            meta.theme_color = dm.theme_color.clone();
            meta.oembed_url = dm.oembed_url.clone();
        }
        if !meta.title.is_empty() {
            return meta;
        }
    }

    // news-detail
    if slug == "news-detail" {
        let Some(ref news) = ctx.news_row else {
            meta.status = 404;
            meta.robots = "noindex, nofollow".to_string();
            return meta;
        };
        meta.title = if ctx.ui_lang == "fr" && !news.title_fr.is_empty() {
            news.title_fr.clone()
        } else {
            news.title_en.clone()
        };
        meta.description = if ctx.ui_lang == "fr" && !news.excerpt_fr.is_empty() {
            news.excerpt_fr.clone()
        } else {
            news.excerpt_en.clone()
        };
        if let Some(ref img) = news.image
            && !img.is_empty()
        {
            meta.image = if img.starts_with("http://") || img.starts_with("https://") {
                img.clone()
            } else {
                format!("{base}/{}", img.trim_start_matches('/'))
            };
        }
        return meta;
    }

    // Feature pages: exact match first, then alias group fallback.
    // Raw legacy PHP download pages (moved to /api/v1/admin/*) and admin-only pages for non-admins
    // are never served as public 200 SPA shells.
    for fp in ctx.feature_pages {
        if fp.slug == slug {
            if fp.raw_php || (fp.admin_only && !ctx.is_admin) {
                meta.status = 404;
                meta.robots = "noindex, nofollow".to_string();
                return meta;
            }
            meta.title = pick_lang_title(&fp.title_en, &fp.title_fr, ctx.ui_lang);
            return meta;
        }
    }
    let expanded =
        crate::policy::features::expand_slugs(std::slice::from_ref(&slug), ctx.alias_groups);
    for fp in ctx.feature_pages {
        if expanded.contains(&fp.slug) {
            if fp.raw_php || (fp.admin_only && !ctx.is_admin) {
                meta.status = 404;
                meta.robots = "noindex, nofollow".to_string();
                return meta;
            }
            meta.title = pick_lang_title(&fp.title_en, &fp.title_fr, ctx.ui_lang);
            return meta;
        }
    }

    // Maintenance route
    if slug == "maintenance" {
        meta.title = if !ctx.maintenance_title.trim().is_empty() {
            ctx.maintenance_title.trim().to_string()
        } else if ctx.ui_lang == "fr" {
            "Maintenance en cours".to_string()
        } else {
            "Under Maintenance".to_string()
        };
        meta.robots = "noindex, nofollow".to_string();
        return meta;
    }

    // Core SPA titles
    if let Some((en, fr)) = core_page_titles(&slug) {
        meta.title = if ctx.ui_lang == "fr" { fr } else { en }.to_string();
        if matches!(
            slug.as_str(),
            "design-system" | "login" | "register" | "account" | "feedback" | "iframe"
        ) {
            meta.robots = "noindex, nofollow".to_string();
        } else if slug == "discover" {
            meta.description = if ctx.ui_lang == "fr" {
                "Un jeu de cartes, gratuit en ligne, maintenu par une communauté."
            } else {
                "A card game, free to play online, maintained by a community."
            }
            .to_string();
        }
        return meta;
    }

    // Custom CMS content page
    if let Some(ref page) = ctx.content_page {
        if !page.is_visible && !ctx.can_view_draft_pages {
            meta.status = 404;
            meta.robots = "noindex, nofollow".to_string();
            return meta;
        }
        meta.title = pick_lang_title(&page.title_en, &page.title_fr, ctx.ui_lang);
        return meta;
    }

    meta.status = 404;
    meta.robots = "noindex, nofollow".to_string();
    meta
}

fn pick_lang_title(en: &str, fr: &str, ui_lang: &str) -> String {
    if ui_lang == "fr" && !fr.is_empty() {
        fr.to_string()
    } else {
        en.to_string()
    }
}

fn core_page_titles(slug: &str) -> Option<(&'static str, &'static str)> {
    Some(match slug {
        "home" => ("Home", "Accueil"),
        "news" => ("News", "Actualités"),
        "projects" => ("Community Projects", "Projets communautaires"),
        "discover" => ("Discover Altered", "Découvrir Altered"),
        "account" => ("Account", "Mon compte"),
        "feedback" => ("Feedback", "Feedback"),
        "login" => ("Sign in", "Connexion"),
        "register" => ("Register", "Créer un compte"),
        "privacy" => ("Privacy Policy", "Politique de confidentialité"),
        "iframe" => ("External content", "Contenu externe"),
        "design-system" => ("Design system", "Design system"),
        _ => return None,
    })
}

/// Extract deck UUID if the request targets a deck route (`/pages/deck`, `/pages/deckbuilder`,
/// `/pages/decks/:id`, `/pages/rebuilder/decks/:id`).
pub(super) fn extract_deck_id_for_meta(
    request_path: &str,
    query: &HashMap<String, String>,
    base_url: &str,
) -> Option<String> {
    let rel = format!(
        "/{}",
        strip_base_url(request_path, base_url)
            .trim_end_matches('/')
            .trim_start_matches('/')
    );
    static PAGES_RE: OnceLock<Regex> = OnceLock::new();
    let caps = PAGES_RE
        .get_or_init(|| Regex::new(r"(?i)^/pages/([a-z0-9_-]+)(?:/(.*))?$").unwrap())
        .captures(&rel)?;
    let slug = caps[1].to_ascii_lowercase();
    let sub = caps.get(2).map(|m| m.as_str()).unwrap_or("");
    let candidate = if matches!(slug.as_str(), "deck" | "deckbuilder") {
        query.get("id").cloned().unwrap_or_default()
    } else if slug == "decks" && !sub.is_empty() {
        let first = sub.split('/').next().unwrap_or("");
        if first.is_empty() || first == "new" {
            String::new()
        } else {
            percent_encoding::percent_decode_str(first)
                .decode_utf8_lossy()
                .into_owned()
        }
    } else {
        String::new()
    };

    static UUID_RE: OnceLock<Regex> = OnceLock::new();
    if UUID_RE
        .get_or_init(|| {
            Regex::new(r"(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
                .unwrap()
        })
        .is_match(&candidate)
    {
        Some(candidate)
    } else {
        None
    }
}

/// Parse DeckApi JSON into SSR OG/oEmbed route metadata.
///
/// Returns `None` for non-public decks (defense-in-depth alongside DeckApi auth) or decks with an
/// empty name. Hashes `updatedAt` (falling back to `createdAt` when `updatedAt` is `null` or empty)
/// to match `deck_image::deck_preview_version`.
pub(crate) fn parse_deck_route_meta(
    deck: &Value,
    deck_id: &str,
    lang: &str,
    base_url: &str,
) -> Option<RouteMeta> {
    if !deck.get("isPublic").and_then(Value::as_bool).unwrap_or(false) {
        return None;
    }
    let name = deck.get("name").and_then(Value::as_str)?.trim().to_string();
    if name.is_empty() {
        return None;
    }
    let mut meta = RouteMeta {
        title: name.clone(),
        og_title: name,
        ..Default::default()
    };

    let preview_lang = if matches!(lang, "en" | "fr" | "es" | "it" | "de") {
        lang
    } else {
        "en"
    };
    let hero_name = deck
        .pointer("/stats/hero/name")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if !hero_name.is_empty() {
        meta.description = hero_name.to_string();
    }

    let updated = deck
        .get("updatedAt")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            deck.get("createdAt")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
        })
        .unwrap_or("");
    let ver = &hex::encode(Md5::digest(updated.as_bytes()))[..10];
    meta.image = format!(
        "{base_url}/api/cards/deck-image?id={deck_id}&lang={preview_lang}&v={ver}"
    );

    let author = deck
        .pointer("/owner/pseudo")
        .and_then(Value::as_str)
        .or_else(|| deck.pointer("/user/username").and_then(Value::as_str))
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if author.is_some() {
        meta.oembed_url = format!(
            "{base_url}/api/cards/deck-oembed?id={deck_id}&lang={preview_lang}"
        );
    }
    Some(meta)
}

/// Fetch public deck preview OG/oEmbed metadata from Decks API (matching `features/rebuilder/spa-hooks.php` + `preview.php`).
pub(super) async fn fetch_deck_route_meta(
    state: &HostState,
    deck_id: &str,
    lang: &str,
) -> Option<RouteMeta> {
    let decks_base = state.config.services.decks_api_url.trim().trim_end_matches('/');
    if decks_base.is_empty() {
        return None;
    }
    // Pass `trackView=false` so SSR OG fetches & social bots do not double-count deck views.
    let url = format!("{decks_base}/api/decks/{deck_id}?trackView=false");
    let resp = state
        .http
        .get(&url)
        .header(header::ACCEPT, "application/json")
        .header(header::ACCEPT_LANGUAGE, lang)
        .timeout(std::time::Duration::from_secs(4))
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let deck: Value = resp.json().await.ok()?;
    parse_deck_route_meta(&deck, deck_id, lang, &state.config.base_url)
}

pub(super) async fn load_banner_bg_image(db: Option<&crate::db::Database>) -> Option<String> {
    let db = db?;
    sqlx::query_scalar::<_, Option<String>>(&db.q(sql!("SELECT bg_image FROM {banner} WHERE id = 1")))
        .fetch_optional(db.pool())
        .await
        .ok()
        .flatten()
        .flatten()
}

pub(super) async fn load_news_meta(
    db: Option<&crate::db::Database>,
    slug: Option<&str>,
    id: i64,
    published_only: bool,
) -> Option<NewsMetaRow> {
    let db = db?;
    let row = if let Some(s) = slug.filter(|s| !s.is_empty()) {
        let sql = db.q(sql!(
            "SELECT n.title_en, n.title_fr, n.excerpt_en, n.excerpt_fr, n.image \
             FROM {news} n LEFT JOIN {news_categories} c ON n.category_id = c.id \
             WHERE n.slug = ?{pub_filter} LIMIT 1",
            pub_filter = if published_only {
                " AND n.is_published = 1 AND (n.published_at IS NULL OR n.published_at <= NOW()) \
                  AND (c.is_hidden = 0 OR c.id IS NULL)"
            } else {
                ""
            },
        ));
        sqlx::query(&sql).bind(s).fetch_optional(db.pool()).await.ok()??
    } else if id > 0 {
        let sql = db.q(sql!(
            "SELECT n.title_en, n.title_fr, n.excerpt_en, n.excerpt_fr, n.image \
             FROM {news} n LEFT JOIN {news_categories} c ON n.category_id = c.id \
             WHERE n.id = ?{pub_filter} LIMIT 1",
            pub_filter = if published_only {
                " AND n.is_published = 1 AND (n.published_at IS NULL OR n.published_at <= NOW()) \
                  AND (c.is_hidden = 0 OR c.id IS NULL)"
            } else {
                ""
            },
        ));
        sqlx::query(&sql).bind(id).fetch_optional(db.pool()).await.ok()??
    } else {
        return None;
    };
    Some(NewsMetaRow {
        title_en: row.try_get::<Option<String>, _>(0).ok().flatten().unwrap_or_default(),
        title_fr: row.try_get::<Option<String>, _>(1).ok().flatten().unwrap_or_default(),
        excerpt_en: row.try_get::<Option<String>, _>(2).ok().flatten().unwrap_or_default(),
        excerpt_fr: row.try_get::<Option<String>, _>(3).ok().flatten().unwrap_or_default(),
        image: row.try_get::<Option<String>, _>(4).ok().flatten(),
    })
}

pub(super) async fn load_content_page_meta(
    db: Option<&crate::db::Database>,
    slug: &str,
) -> Option<ContentPageMetaRow> {
    let db = db?;
    let sql = db.q(sql!(
        "SELECT title_en, title_fr, is_visible FROM {pages} \
         WHERE slug = ? AND type = 'content' LIMIT 1"
    ));
    let row = sqlx::query(&sql)
        .bind(slug)
        .fetch_optional(db.pool())
        .await
        .ok()??;
    Some(ContentPageMetaRow {
        title_en: row.try_get::<Option<String>, _>(0).ok().flatten().unwrap_or_default(),
        title_fr: row.try_get::<Option<String>, _>(1).ok().flatten().unwrap_or_default(),
        is_visible: row.try_get::<i8, _>(2).unwrap_or(1) != 0,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::policy::features::FeatureRegistry;

    #[test]
    fn route_meta_status_codes_seo_and_legacy_redirects() {
        let reg = FeatureRegistry::embedded_default();
        let policy = reg.from_snapshot(&["events".into()], &["ownership-history".into()], false, "/sub", "");
        let pages = policy.all_pages();

        let base_input = RouteMetaInput {
            lang: "en",
            ui_lang: "en",
            base_url: "/sub",
            is_admin: false,
            can_view_draft_pages: false,
            maintenance_title: "Custom Maint",
            cdn_public_url: "https://cdn.alteredcore.org",
            banner_bg_image: Some("assets/hero.webp"),
            deck_meta: None,
            news_row: None,
            content_page: None,
            policy: &policy,
            feature_pages: &pages,
            alias_groups: reg.alias_groups(),
        };

        // Home preloads hero banner
        let home = resolve_route_meta_pure("/sub/pages/home", &HashMap::new(), &base_input);
        assert_eq!(home.status, 200);
        assert_eq!(home.preload_image, "/sub/assets/hero.webp");

        // Disabled feature returns 404 + noindex
        let disabled = resolve_route_meta_pure("/sub/pages/events", &HashMap::new(), &base_input);
        assert_eq!(disabled.status, 404);
        assert_eq!(disabled.robots, "noindex, nofollow");

        // Hidden alias returns 404 to guest
        let hidden = resolve_route_meta_pure("/sub/pages/history", &HashMap::new(), &base_input);
        assert_eq!(hidden.status, 404);

        // Card OG artwork resolves unique strip
        let card = resolve_route_meta_pure(
            "/sub/pages/card",
            &HashMap::from([("ref".into(), "ALT_CORE_B_AX_01_U_99".into())]),
            &base_input,
        );
        assert_eq!(card.status, 200);
        assert_eq!(
            card.image,
            "https://cdn.alteredcore.org/cards/assets/CORE/ALT_CORE_B_AX_01_U.webp"
        );

        // Legacy redirects
        assert_eq!(
            legacy_301_redirect("/sub/pages/tr-card.php", Some("ref=ABC"), "/sub").as_deref(),
            Some("/sub/pages/card?ref=ABC")
        );
        assert_eq!(
            legacy_301_redirect("/pages/faq.php", Some("lang=fr"), "").as_deref(),
            Some("/pages/faq?lang=fr")
        );
        assert_eq!(legacy_301_redirect("/pages/rss.php", None, ""), None);

        // QR redirect hook
        let qr = feature_redirect_url(
            "/pages/qrscan/",
            &HashMap::from([("r".into(), "ALT_CORE_B_AX_01_C".into()), ("l".into(), "fr".into())]),
            "",
            &policy,
        );
        assert_eq!(
            qr.as_deref(),
            Some("/pages/card?ref=ALT_CORE_B_AX_01_C&card_lang=fr")
        );
    }

    #[test]
    fn parse_deck_route_meta_hashes_created_at_when_updated_at_null_and_blocks_private() {
        let deck_id = "01960000-0000-7000-8000-000000000001";
        let created = "2026-12-27T15:00:00Z";
        let expected_created_ver = &hex::encode(Md5::digest(created.as_bytes()))[..10];
        assert_ne!(expected_created_ver, "d41d8cd98f");

        // Brand-new public deck with updatedAt: null must fall back to createdAt
        let newly_created = serde_json::json!({
            "name": "Fresh Axiom",
            "isPublic": true,
            "updatedAt": null,
            "createdAt": created,
            "stats": { "hero": { "name": "Sierra & Oddball" } },
            "owner": { "pseudo": "Alice" }
        });
        let meta = parse_deck_route_meta(&newly_created, deck_id, "en", "").expect("public deck");
        assert_eq!(meta.title, "Fresh Axiom");
        assert_eq!(meta.description, "Sierra & Oddball");
        assert_eq!(
            meta.image,
            format!("/api/cards/deck-image?id={deck_id}&lang=en&v={expected_created_ver}")
        );
        assert_eq!(
            meta.oembed_url,
            format!("/api/cards/deck-oembed?id={deck_id}&lang=en")
        );

        // Updated public deck hashes updatedAt
        let updated = "2026-12-28T09:30:00Z";
        let expected_updated_ver = &hex::encode(Md5::digest(updated.as_bytes()))[..10];
        let edited = serde_json::json!({
            "name": "Edited Axiom",
            "isPublic": true,
            "updatedAt": updated,
            "createdAt": created
        });
        let meta_edited = parse_deck_route_meta(&edited, deck_id, "fr", "/sub").expect("edited deck");
        assert_eq!(
            meta_edited.image,
            format!("/sub/api/cards/deck-image?id={deck_id}&lang=fr&v={expected_updated_ver}")
        );

        // Private deck (isPublic: false) returns None (defense-in-depth, zero title leak)
        let private_deck = serde_json::json!({
            "name": "Secret Tech",
            "isPublic": false,
            "updatedAt": null,
            "createdAt": created
        });
        assert_eq!(parse_deck_route_meta(&private_deck, deck_id, "en", ""), None);

        // Missing isPublic also returns None
        let missing_flag = serde_json::json!({
            "name": "Unflagged Deck",
            "createdAt": created
        });
        assert_eq!(parse_deck_route_meta(&missing_flag, deck_id, "en", ""), None);
    }
}
