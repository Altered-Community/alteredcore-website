use std::collections::HashMap;
use std::sync::Arc;

use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use chrono::Utc;
use serde_json::{Value, json};
use sqlx::Row;

use crate::api::site::{
    asset_url, format_date_localized, format_people_list, json_ok_with_session, news_url,
    parse_mysql_datetime, parse_people_list, render_rich_shortcodes, resolve_url_lang,
    search_matches, spawn_rss_background_refresh, youtube_embed_url,
};
use crate::auth::extractors::SessionContext;
use crate::db::Database;
use crate::error::ApiError;
use crate::state::HostState;

#[derive(Debug, Clone)]
struct BannerData {
    title: String,
    subtitle: String,
    btn_label: String,
    btn_url: String,
    bg_image: Option<String>,
}

#[derive(Debug, Clone)]
struct AnnouncementData {
    color: String,
    icon: String,
    title: String,
    text: String,
    link_url: String,
    link_label: String,
    link_target: String,
}

const HOME_NEWS_COUNT: i64 = 6;
const NEWS_PER_ROW: i64 = 3;
const NEWS_PER_PAGE: i64 = 9;

#[derive(Debug, Clone)]
struct NewsItemRow {
    id: i64,
    slug: String,
    category_id: Option<i64>,
    title: String,
    excerpt: String,
    image: Option<String>,
    youtube_url: Option<String>,
    published_at: Option<String>,
    created_at: Option<String>,
    category_name: String,
    rss_link: Option<String>,
    source_name: Option<String>,
    source_type: String,
    is_pinned: bool,
}

fn serialize_news_item(
    item: &NewsItemRow,
    base_url: &str,
    lang: &str,
    site_name: &str,
) -> Value {
    let is_rss = item.source_type == "rss";
    let date = item
        .published_at
        .as_deref()
        .filter(|s| !s.is_empty())
        .or(item.created_at.as_deref())
        .unwrap_or("");
    let img_url = item
        .image
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| {
            if s.starts_with("http://") || s.starts_with("https://") {
                s.to_string()
            } else {
                asset_url(base_url, s)
            }
        });
    let yt_url = if !is_rss {
        item.youtube_url
            .as_deref()
            .and_then(youtube_embed_url)
    } else {
        None
    };

    let safe_rss_link = if is_rss {
        let raw = item.rss_link.as_deref().map(str::trim).unwrap_or("");
        if raw.starts_with("http://") || raw.starts_with("https://") {
            raw.to_string()
        } else {
            "#".to_string()
        }
    } else {
        String::new()
    };

    let date_iso = if !date.is_empty() {
        parse_mysql_datetime(date)
            .unwrap_or_else(Utc::now)
            .to_rfc3339()
    } else {
        String::new()
    };

    json!({
        "id": item.id,
        "slug": item.slug,
        "title": item.title,
        "excerpt": item.excerpt,
        "dateFormatted": format_date_localized(date, lang),
        "dateIso": date_iso,
        "isPinned": item.is_pinned,
        "isRss": is_rss,
        "rssLink": if is_rss { Value::String(safe_rss_link.clone()) } else { Value::Null },
        "url": if is_rss { safe_rss_link } else { news_url(base_url, item.id, &item.slug) },
        "imageUrl": img_url,
        "youtubeEmbedUrl": yt_url,
        "categoryId": item.category_id,
        "categoryName": item.category_name,
        "sourceName": if is_rss {
            item.source_name.clone().unwrap_or_default()
        } else {
            site_name.to_string()
        },
    })
}

async fn load_banner(
    db: Option<&Database>,
    base_url: &str,
    ui_lang: &str,
    lang: &str,
) -> BannerData {
    let default_title = "Altered TCG";
    let default_sub = if ui_lang == "fr" {
        "Actualités, cartes, decks et communauté Altered TCG"
    } else {
        "Altered TCG news, cards, decks and community"
    };
    let default_cta = if ui_lang == "fr" {
        "Découvrir"
    } else {
        "Discover"
    };
    let default_url = format!("{base_url}/pages/discover");

    let Some(db) = db else {
        return BannerData {
            title: default_title.to_string(),
            subtitle: default_sub.to_string(),
            btn_label: default_cta.to_string(),
            btn_url: default_url,
            bg_image: None,
        };
    };

    let col = if ui_lang == "fr" { "fr" } else { "en" };
    let sql = db.q(&format!(
        "SELECT title_{col} AS title, subtitle_{col} AS subtitle, \
                btn_label_{col} AS btn_label, btn_url, bg_image \
         FROM {{banner}} ORDER BY id ASC LIMIT 1"
    ));
    let Ok(Some(row)) = sqlx::query(&sql).fetch_optional(db.pool()).await else {
        return BannerData {
            title: default_title.to_string(),
            subtitle: default_sub.to_string(),
            btn_label: default_cta.to_string(),
            btn_url: default_url,
            bg_image: None,
        };
    };

    let title: String = row
        .try_get::<Option<String>, _>("title")
        .ok()
        .flatten()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| default_title.to_string());
    let subtitle: String = row
        .try_get::<Option<String>, _>("subtitle")
        .ok()
        .flatten()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| default_sub.to_string());
    let btn_label: String = row
        .try_get::<Option<String>, _>("btn_label")
        .ok()
        .flatten()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| default_cta.to_string());
    let raw_url: String = row
        .try_get::<Option<String>, _>("btn_url")
        .ok()
        .flatten()
        .unwrap_or_default();
    let btn_url = if raw_url.trim().is_empty() {
        default_url
    } else {
        let resolved = resolve_url_lang(raw_url.trim(), lang);
        if resolved.starts_with("http://") || resolved.starts_with("https://") {
            resolved
        } else {
            asset_url(base_url, &resolved)
        }
    };
    let bg_image: Option<String> = row
        .try_get::<Option<String>, _>("bg_image")
        .ok()
        .flatten()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    BannerData {
        title,
        subtitle,
        btn_label,
        btn_url,
        bg_image,
    }
}

async fn load_active_announcement(
    db: Option<&Database>,
    ui_lang: &str,
) -> Option<AnnouncementData> {
    let db = db?;
    let col = if ui_lang == "fr" { "fr" } else { "en" };
    let sql = db.q(&format!(
        "SELECT title_{col} AS title, text_{col} AS text, color, icon, \
                link_url, link_target, link_label_{col} AS link_label \
         FROM {{announcements}} WHERE is_active = 1 ORDER BY sort_order ASC, id ASC LIMIT 1"
    ));
    let row = sqlx::query(&sql)
        .fetch_optional(db.pool())
        .await
        .ok()??;
    Some(AnnouncementData {
        color: row
            .try_get::<Option<String>, _>("color")
            .ok()
            .flatten()
            .unwrap_or_else(|| "info".to_string()),
        icon: row
            .try_get::<Option<String>, _>("icon")
            .ok()
            .flatten()
            .unwrap_or_default(),
        title: row
            .try_get::<Option<String>, _>("title")
            .ok()
            .flatten()
            .unwrap_or_default(),
        text: row
            .try_get::<Option<String>, _>("text")
            .ok()
            .flatten()
            .unwrap_or_default(),
        link_url: row
            .try_get::<Option<String>, _>("link_url")
            .ok()
            .flatten()
            .unwrap_or_default(),
        link_label: row
            .try_get::<Option<String>, _>("link_label")
            .ok()
            .flatten()
            .unwrap_or_default(),
        link_target: row
            .try_get::<Option<String>, _>("link_target")
            .ok()
            .flatten()
            .unwrap_or_else(|| "_self".to_string()),
    })
}

async fn load_news_list(
    db: Option<&Database>,
    ui_lang: &str,
    limit: i64,
    category_id: Option<i64>,
    offset: i64,
) -> Vec<NewsItemRow> {
    let Some(db) = db else {
        return Vec::new();
    };
    let col = if ui_lang == "fr" { "fr" } else { "en" };
    let cat_n = if category_id.is_some() {
        " AND n.category_id = ?"
    } else {
        ""
    };
    let cat_r = if category_id.is_some() {
        " AND f.category_id = ?"
    } else {
        ""
    };
    let lim = if limit > 0 { " LIMIT ? OFFSET ?" } else { "" };

    let merged_sql = db.q(&format!(
        "(SELECT n.id, n.slug, n.category_id, \
                 n.title_{col} AS title, n.excerpt_{col} AS excerpt, \
                 n.image, n.youtube_url, \
                 CAST(n.published_at AS CHAR) AS published_at, \
                 CAST(n.created_at AS CHAR) AS created_at, \
                 c.name_{col} AS category_name, \
                 NULL AS rss_link, NULL AS source_name, 'native' AS source_type, \
                 n.is_pinned, \
                 COALESCE(n.published_at, n.created_at) AS sort_dt \
          FROM {{news}} n \
          LEFT JOIN {{news_categories}} c ON n.category_id = c.id \
          WHERE n.is_published = 1 \
            AND (n.published_at IS NULL OR n.published_at <= NOW()) \
            AND (c.is_hidden = 0 OR c.id IS NULL){cat_n}) \
         UNION ALL \
         (SELECT rc.id, NULL AS slug, f.category_id, \
                 rc.title, rc.description AS excerpt, \
                 rc.image, NULL AS youtube_url, \
                 CAST(rc.published_at AS CHAR) AS published_at, \
                 CAST(rc.fetched_at AS CHAR) AS created_at, \
                 c.name_{col} AS category_name, \
                 rc.link AS rss_link, f.name AS source_name, 'rss' AS source_type, \
                 0 AS is_pinned, \
                 COALESCE(rc.published_at, rc.fetched_at) AS sort_dt \
          FROM {{rss_cache}} rc \
          JOIN {{rss_feeds}} f ON f.id = rc.feed_id AND f.is_visible = 1 \
          LEFT JOIN {{news_categories}} c ON c.id = f.category_id \
          WHERE (rc.lang = '' OR rc.lang = ?) \
            AND (c.is_hidden = 0 OR c.id IS NULL){cat_r}) \
         ORDER BY is_pinned DESC, sort_dt DESC{lim}"
    ));

    let mut q = sqlx::query(&merged_sql);
    if let Some(cid) = category_id {
        q = q.bind(cid);
    }
    q = q.bind(ui_lang);
    if let Some(cid) = category_id {
        q = q.bind(cid);
    }
    if limit > 0 {
        q = q.bind(limit).bind(offset);
    }

    let rows = match q.fetch_all(db.pool()).await {
        Ok(r) => r,
        Err(_) => {
            // Fallback to native news only when RSS tables are absent.
            let native_sql = db.q(&format!(
                "SELECT n.id, n.slug, n.category_id, \
                        n.title_{col} AS title, n.excerpt_{col} AS excerpt, \
                        n.image, n.youtube_url, \
                        CAST(n.published_at AS CHAR) AS published_at, \
                        CAST(n.created_at AS CHAR) AS created_at, \
                        c.name_{col} AS category_name, \
                        NULL AS rss_link, NULL AS source_name, 'native' AS source_type, \
                        n.is_pinned \
                 FROM {{news}} n \
                 LEFT JOIN {{news_categories}} c ON n.category_id = c.id \
                 WHERE n.is_published = 1 \
                   AND (n.published_at IS NULL OR n.published_at <= NOW()) \
                   AND (c.is_hidden = 0 OR c.id IS NULL){cat_n} \
                 ORDER BY n.is_pinned DESC, COALESCE(n.published_at, n.created_at) DESC{lim}"
            ));
            let mut nq = sqlx::query(&native_sql);
            if let Some(cid) = category_id {
                nq = nq.bind(cid);
            }
            if limit > 0 {
                nq = nq.bind(limit).bind(offset);
            }
            nq.fetch_all(db.pool()).await.unwrap_or_default()
        }
    };

    rows.into_iter().map(map_news_row).collect()
}

fn map_news_row(r: sqlx::mysql::MySqlRow) -> NewsItemRow {
    NewsItemRow {
        id: r.try_get::<i32, _>("id").map(i64::from).unwrap_or(0),
        slug: r
            .try_get::<Option<String>, _>("slug")
            .ok()
            .flatten()
            .unwrap_or_default(),
        category_id: r
            .try_get::<Option<i32>, _>("category_id")
            .ok()
            .flatten()
            .map(i64::from)
            .filter(|&v| v > 0),
        title: r
            .try_get::<Option<String>, _>("title")
            .ok()
            .flatten()
            .unwrap_or_default(),
        excerpt: r
            .try_get::<Option<String>, _>("excerpt")
            .ok()
            .flatten()
            .unwrap_or_default(),
        image: r.try_get::<Option<String>, _>("image").ok().flatten(),
        youtube_url: r.try_get::<Option<String>, _>("youtube_url").ok().flatten(),
        published_at: r.try_get::<Option<String>, _>("published_at").ok().flatten(),
        created_at: r.try_get::<Option<String>, _>("created_at").ok().flatten(),
        category_name: r
            .try_get::<Option<String>, _>("category_name")
            .ok()
            .flatten()
            .unwrap_or_default(),
        rss_link: r.try_get::<Option<String>, _>("rss_link").ok().flatten(),
        source_name: r.try_get::<Option<String>, _>("source_name").ok().flatten(),
        source_type: r
            .try_get::<Option<String>, _>("source_type")
            .ok()
            .flatten()
            .unwrap_or_else(|| "native".to_string()),
        is_pinned: r.try_get::<i8, _>("is_pinned").unwrap_or(0) != 0,
    }
}

async fn count_news(db: Option<&Database>, ui_lang: &str, category_id: Option<i64>) -> i64 {
    let Some(db) = db else {
        return 0;
    };
    let cat_n = if category_id.is_some() {
        " AND n.category_id = ?"
    } else {
        ""
    };
    let cat_r = if category_id.is_some() {
        " AND f.category_id = ?"
    } else {
        ""
    };
    let merged_sql = db.q(&format!(
        "SELECT COUNT(*) FROM ( \
            (SELECT 1 FROM {{news}} n \
             LEFT JOIN {{news_categories}} c ON n.category_id = c.id \
             WHERE n.is_published = 1 \
               AND (n.published_at IS NULL OR n.published_at <= NOW()) \
               AND (c.is_hidden = 0 OR c.id IS NULL){cat_n}) \
            UNION ALL \
            (SELECT 1 FROM {{rss_cache}} rc \
             JOIN {{rss_feeds}} f ON f.id = rc.feed_id AND f.is_visible = 1 \
             LEFT JOIN {{news_categories}} c ON c.id = f.category_id \
             WHERE (rc.lang = '' OR rc.lang = ?) \
               AND (c.is_hidden = 0 OR c.id IS NULL){cat_r}) \
         ) AS merged"
    ));
    let mut q = sqlx::query_scalar::<_, i64>(&merged_sql);
    if let Some(cid) = category_id {
        q = q.bind(cid);
    }
    q = q.bind(ui_lang);
    if let Some(cid) = category_id {
        q = q.bind(cid);
    }
    if let Ok(n) = q.fetch_one(db.pool()).await {
        return n;
    }

    let fallback_sql = db.q(&format!(
        "SELECT COUNT(*) FROM {{news}} n \
         LEFT JOIN {{news_categories}} c ON n.category_id = c.id \
         WHERE n.is_published = 1 \
           AND (n.published_at IS NULL OR n.published_at <= NOW()) \
           AND (c.is_hidden = 0 OR c.id IS NULL){cat_n}"
    ));
    let mut fq = sqlx::query_scalar::<_, i64>(&fallback_sql);
    if let Some(cid) = category_id {
        fq = fq.bind(cid);
    }
    fq.fetch_one(db.pool()).await.unwrap_or(0)
}

async fn load_news_categories(db: Option<&Database>, ui_lang: &str) -> Vec<Value> {
    let Some(db) = db else {
        return Vec::new();
    };
    let col = if ui_lang == "fr" { "fr" } else { "en" };
    let sql = db.q(&format!(
        "SELECT id, name_{col} AS name FROM {{news_categories}} WHERE is_hidden = 0 ORDER BY sort_order, name_{col}"
    ));
    sqlx::query(&sql)
        .fetch_all(db.pool())
        .await
        .unwrap_or_default()
        .into_iter()
        .map(|r| {
            json!({
                "id": r.try_get::<i32, _>("id").unwrap_or(0),
                "name": r.try_get::<String, _>("name").unwrap_or_default(),
            })
        })
        .collect()
}

/// `GET /api/v1/site/home` — exact port of `api/v1/site/home.php`.
pub async fn handle_home(
    state: &Arc<HostState>,
    ctx: SessionContext,
    settings: &HashMap<String, String>,
) -> Response {
    let ui_lang = ctx.ui_lang();
    let lang = ctx.lang.clone();
    let is_admin = ctx.admin.can_view_admin_panel_effective();
    let policy = state
        .features()
        .evaluate(settings, is_admin, &state.config.base_url, &ctx.meta.host);

    let has_account_email = ctx
        .resolved_user
        .as_ref()
        .and_then(|u| u.email.as_deref())
        .is_some_and(integrations::listmonk::is_valid_email);

    let site_name = settings
        .get("site_name")
        .filter(|s| !s.is_empty())
        .cloned()
        .unwrap_or_else(|| state.config.site_name.clone());

    let mut banner = load_banner(state.db.as_ref(), &state.config.base_url, ui_lang, &lang).await;
    if !banner.btn_url.is_empty() && policy.is_url_blocked(&banner.btn_url) {
        banner.btn_url.clear();
        banner.btn_label.clear();
    }
    let announcement = load_active_announcement(state.db.as_ref(), ui_lang)
        .await
        .map(|mut a| {
            if !a.link_url.is_empty() && policy.is_url_blocked(&a.link_url) {
                if a.text.contains("{link}") {
                    a.text = a.text.replace("{link}", &a.link_label);
                }
                a.link_url.clear();
                a.link_label.clear();
            }
            a
        });

    let news_rows = load_news_list(state.db.as_ref(), ui_lang, HOME_NEWS_COUNT, None, 0).await;
    let news_list: Vec<Value> = news_rows
        .iter()
        .map(|n| serialize_news_item(n, &state.config.base_url, &lang, &site_name))
        .collect();

    let raw_home_html = if ui_lang == "fr" {
        settings
            .get("homepage_content_fr")
            .filter(|s| !s.is_empty())
            .or_else(|| settings.get("homepage_content_en"))
            .map(String::as_str)
            .unwrap_or("")
    } else {
        settings
            .get("homepage_content_en")
            .map(String::as_str)
            .unwrap_or("")
    };
    let content_html = if raw_home_html.is_empty() {
        String::new()
    } else {
        render_rich_shortcodes(state, &policy, &lang, raw_home_html)
    };

    let bg_image_url = banner.bg_image.as_deref().map(|img| {
        format!(
            "{}/{}",
            state.config.base_url,
            img.trim_start_matches('/')
        )
    });

    let announcement_json = announcement.map(|a| {
        json!({
            "color": a.color,
            "icon": a.icon,
            "title": a.title,
            "text": a.text,
            "linkUrl": a.link_url,
            "linkLabel": a.link_label,
            "linkTarget": a.link_target,
        })
    });

    spawn_rss_background_refresh(state);

    json_ok_with_session(
        state,
        ctx,
        StatusCode::OK,
        json!({
            "banner": {
                "title": banner.title,
                "subtitle": banner.subtitle,
                "btnLabel": banner.btn_label,
                "btnUrl": banner.btn_url,
                "bgImageUrl": bg_image_url,
            },
            "announcement": announcement_json,
            "shop": {
                "imageUrl": format!("{}/assets/img/shop/woollyback.jpg", state.config.base_url),
                "url": if ui_lang == "fr" { "https://shop.altered.re/fr" } else { "https://shop.altered.re" },
            },
            "news": news_list,
            "perRow": NEWS_PER_ROW,
            "contentHtml": content_html,
            "showNewsletter": state.config.show_newsletter,
            "hasAccountEmail": has_account_email,
        }),
    )
    .await
}

/// `GET /api/v1/site/news` — exact port of `api/v1/site/news.php`.
pub async fn handle_news(
    state: &Arc<HostState>,
    ctx: SessionContext,
    settings: &HashMap<String, String>,
    query: &HashMap<String, String>,
) -> Response {
    let ui_lang = ctx.ui_lang();
    let lang = ctx.lang.clone();
    let site_name = settings
        .get("site_name")
        .filter(|s| !s.is_empty())
        .cloned()
        .unwrap_or_else(|| state.config.site_name.clone());

    let cat_id: Option<i64> = query
        .get("cat")
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .and_then(|s| s.parse::<i64>().ok());
    let page: i64 = query
        .get("page")
        .or_else(|| query.get("p"))
        .and_then(|s| s.trim().parse::<i64>().ok())
        .unwrap_or(1)
        .clamp(1, 10_000);
    let per_page: i64 = query
        .get("limit")
        .and_then(|s| s.trim().parse::<i64>().ok())
        .unwrap_or(NEWS_PER_PAGE)
        .clamp(1, 48);
    let search = query.get("q").map(|s| s.trim()).unwrap_or("");

    let categories = load_news_categories(state.db.as_ref(), ui_lang).await;

    let (items, total) = if !search.is_empty() {
        let all = load_news_list(state.db.as_ref(), ui_lang, 500, cat_id, 0).await;
        let filtered: Vec<NewsItemRow> = all
            .into_iter()
            .filter(|n| {
                let hay = format!("{} {} {}", n.title, n.excerpt, n.category_name);
                search_matches(&hay, search)
            })
            .collect();
        let total = filtered.len() as i64;
        let offset = ((page - 1) * per_page) as usize;
        let page_items: Vec<Value> = filtered
            .into_iter()
            .skip(offset)
            .take(per_page as usize)
            .map(|n| serialize_news_item(&n, &state.config.base_url, &lang, &site_name))
            .collect();
        (page_items, total)
    } else {
        let offset = (page - 1) * per_page;
        let rows = load_news_list(state.db.as_ref(), ui_lang, per_page, cat_id, offset).await;
        let total = count_news(state.db.as_ref(), ui_lang, cat_id).await;
        let page_items = rows
            .iter()
            .map(|n| serialize_news_item(n, &state.config.base_url, &lang, &site_name))
            .collect();
        (page_items, total)
    };

    let total_pages = ((total + per_page - 1) / per_page).max(1);
    spawn_rss_background_refresh(state);

    json_ok_with_session(
        state,
        ctx,
        StatusCode::OK,
        json!({
            "items": items,
            "total": total,
            "page": page,
            "perPage": per_page,
            "totalPages": total_pages,
            "perRow": NEWS_PER_ROW,
            "categories": categories,
        }),
    )
    .await
}

/// `GET /api/v1/site/news-detail` — exact port of `api/v1/site/news-detail.php`.
pub async fn handle_news_detail(
    state: &Arc<HostState>,
    ctx: SessionContext,
    settings: &HashMap<String, String>,
    query: &HashMap<String, String>,
) -> Response {
    let slug = query.get("slug").map(|s| s.trim()).unwrap_or("");
    let id = query
        .get("id")
        .and_then(|s| s.trim().parse::<i64>().ok())
        .unwrap_or(0);
    let is_preview = query
        .get("preview")
        .is_some_and(|v| !v.is_empty() && v != "0")
        && ctx.admin.has_section("news");
    let lang = ctx.lang.clone();
    let ui_lang = ctx.ui_lang();
    let is_admin = ctx.admin.can_view_admin_panel_effective();
    let policy = state
        .features()
        .evaluate(settings, is_admin, &state.config.base_url, &ctx.meta.host);

    let Some(ref db) = state.db else {
        let mut resp = ApiError::not_found("News article not found.").into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };

    let col_ui = if ui_lang == "fr" { "fr" } else { "en" };
    let pub_filter = if is_preview {
        ""
    } else {
        " AND n.is_published = 1 AND (n.published_at IS NULL OR n.published_at <= NOW()) \
          AND (c.is_hidden = 0 OR c.id IS NULL)"
    };

    let row = if !slug.is_empty() {
        let sql = db.q(&format!(
            "SELECT n.id, n.slug, n.category_id, n.title_en, n.title_fr, \
                    n.excerpt_en, n.excerpt_fr, n.content_en, n.content_fr, \
                    n.image, n.youtube_url, n.authors, n.translators, \
                    CAST(n.published_at AS CHAR) AS published_at, \
                    CAST(n.created_at AS CHAR) AS created_at, \
                    c.name_{col_ui} AS category_name \
             FROM {{news}} n \
             LEFT JOIN {{news_categories}} c ON n.category_id = c.id \
             WHERE n.slug = ?{pub_filter} LIMIT 1"
        ));
        sqlx::query(&sql)
            .bind(slug)
            .fetch_optional(db.pool())
            .await
            .ok()
            .flatten()
    } else if id > 0 {
        let sql = db.q(&format!(
            "SELECT n.id, n.slug, n.category_id, n.title_en, n.title_fr, \
                    n.excerpt_en, n.excerpt_fr, n.content_en, n.content_fr, \
                    n.image, n.youtube_url, n.authors, n.translators, \
                    CAST(n.published_at AS CHAR) AS published_at, \
                    CAST(n.created_at AS CHAR) AS created_at, \
                    c.name_{col_ui} AS category_name \
             FROM {{news}} n \
             LEFT JOIN {{news_categories}} c ON n.category_id = c.id \
             WHERE n.id = ?{pub_filter} LIMIT 1"
        ));
        sqlx::query(&sql)
            .bind(id)
            .fetch_optional(db.pool())
            .await
            .ok()
            .flatten()
    } else {
        None
    };

    let Some(r) = row else {
        let mut resp = ApiError::not_found("News article not found.").into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };

    let pick = |fr_col: &str, en_col: &str| -> String {
        let fr: String = r.try_get::<Option<String>, _>(fr_col).ok().flatten().unwrap_or_default();
        let en: String = r.try_get::<Option<String>, _>(en_col).ok().flatten().unwrap_or_default();
        if lang == "fr" && !fr.is_empty() {
            fr
        } else {
            en
        }
    };

    let title = pick("title_fr", "title_en");
    let excerpt = pick("excerpt_fr", "excerpt_en");
    let content = pick("content_fr", "content_en");
    let pub_at = r.try_get::<Option<String>, _>("published_at").ok().flatten();
    let created_at = r.try_get::<Option<String>, _>("created_at").ok().flatten();
    let date = pub_at
        .as_deref()
        .filter(|s| !s.is_empty())
        .or(created_at.as_deref())
        .unwrap_or("");
    let date_iso = if !date.is_empty() {
        parse_mysql_datetime(date)
            .unwrap_or_else(Utc::now)
            .to_rfc3339()
    } else {
        String::new()
    };

    let raw_img: String = r
        .try_get::<Option<String>, _>("image")
        .ok()
        .flatten()
        .unwrap_or_default();
    let image_url = if raw_img.trim().is_empty() {
        None
    } else if raw_img.starts_with("http://") || raw_img.starts_with("https://") {
        Some(raw_img)
    } else {
        Some(asset_url(&state.config.base_url, &raw_img))
    };

    let yt = r
        .try_get::<Option<String>, _>("youtube_url")
        .ok()
        .flatten()
        .as_deref()
        .and_then(youtube_embed_url);

    let authors_raw = r.try_get::<Option<String>, _>("authors").ok().flatten();
    let translators_raw = r.try_get::<Option<String>, _>("translators").ok().flatten();
    let authors = format_people_list(&parse_people_list(authors_raw.as_deref()), ui_lang);
    let translators =
        format_people_list(&parse_people_list(translators_raw.as_deref()), ui_lang);

    let site_name = settings
        .get("site_name")
        .filter(|s| !s.is_empty())
        .cloned()
        .unwrap_or_else(|| state.config.site_name.clone());

    let news_id = r.try_get::<i32, _>("id").map(i64::from).unwrap_or(0);
    let news_slug: String = r
        .try_get::<Option<String>, _>("slug")
        .ok()
        .flatten()
        .unwrap_or_default();
    let category_id = r
        .try_get::<Option<i32>, _>("category_id")
        .ok()
        .flatten()
        .map(i64::from)
        .filter(|&v| v > 0);
    let category_name: String = r
        .try_get::<Option<String>, _>("category_name")
        .ok()
        .flatten()
        .unwrap_or_default();

    json_ok_with_session(
        state,
        ctx,
        StatusCode::OK,
        json!({
            "id": news_id,
            "slug": news_slug,
            "title": title,
            "excerpt": excerpt,
            "contentHtml": render_rich_shortcodes(state, &policy, &lang, &content),
            "imageUrl": image_url,
            "youtubeEmbedUrl": yt,
            "dateFormatted": format_date_localized(date, &lang),
            "dateIso": date_iso,
            "categoryId": category_id,
            "categoryName": category_name,
            "siteName": site_name,
            "authors": authors,
            "translators": translators,
        }),
    )
    .await
}

/// `GET /api/v1/site/page` — exact port of `api/v1/site/page.php`.
pub async fn handle_page(
    state: &Arc<HostState>,
    ctx: SessionContext,
    settings: &HashMap<String, String>,
    query: &HashMap<String, String>,
) -> Response {
    let lang = ctx.lang.clone();
    let ui_lang = ctx.ui_lang();
    let is_admin = ctx.admin.can_view_admin_panel_effective();
    let can_view_draft = is_admin && ctx.admin.has_section("pages");
    let policy = state
        .features()
        .evaluate(settings, is_admin, &state.config.base_url, &ctx.meta.host);

    let slug = query.get("slug").map(|s| s.trim()).unwrap_or("");
    let nav_id = query
        .get("nav")
        .and_then(|s| s.trim().parse::<i64>().ok())
        .unwrap_or(0);

    // 1. Privacy policy page
    if slug == "privacy" {
        let key_lang = format!("privacy_content_{lang}");
        let key_ui = format!("privacy_content_{ui_lang}");
        let raw = settings
            .get(&key_lang)
            .filter(|s| !s.is_empty())
            .or_else(|| settings.get(&key_ui).filter(|s| !s.is_empty()))
            .or_else(|| settings.get("privacy_content_en"))
            .map(String::as_str)
            .unwrap_or("");
        let rendered = if raw.is_empty() {
            String::new()
        } else {
            render_rich_shortcodes(state, &policy, &lang, raw)
        };
        return json_ok_with_session(
            state,
            ctx,
            StatusCode::OK,
            json!({
                "type": "privacy",
                "slug": "privacy",
                "title": if ui_lang == "fr" { "Politique de confidentialité" } else { "Privacy Policy" },
                "contentHtml": rendered,
            }),
        )
        .await;
    }

    // 2. Iframe nav page
    if nav_id > 0 || slug == "iframe" {
        if nav_id <= 0 {
            let mut resp = ApiError::not_found("Iframe page not found.").into_response();
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        }
        let Some(ref db) = state.db else {
            let mut resp = ApiError::not_found("Iframe page not found.").into_response();
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        };
        let sql = db.q(
            "SELECT label_en, label_fr, url, is_fullwidth FROM {nav_items} \
             WHERE id = ? AND is_iframe = 1 AND is_visible = 1 LIMIT 1",
        );
        let Ok(Some(row)) = sqlx::query(&sql)
            .bind(nav_id)
            .fetch_optional(db.pool())
            .await
        else {
            let mut resp = ApiError::not_found("Iframe page not found.").into_response();
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        };
        let raw_url: String = row.try_get("url").unwrap_or_default();
        let iframe_url = resolve_url_lang(&raw_url, &lang);
        if policy.is_url_blocked(&iframe_url) {
            let mut resp = ApiError::not_found("Iframe page not found.").into_response();
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        }
        let label_fr: String = row.try_get("label_fr").unwrap_or_default();
        let label_en: String = row.try_get("label_en").unwrap_or_default();
        let nav_title = if lang == "fr" && !label_fr.is_empty() {
            label_fr
        } else {
            label_en
        };
        let is_fullwidth = row.try_get::<i8, _>("is_fullwidth").unwrap_or(0) != 0;
        return json_ok_with_session(
            state,
            ctx,
            StatusCode::OK,
            json!({
                "type": "iframe",
                "navId": nav_id,
                "title": nav_title,
                "iframeUrl": iframe_url,
                "isFullwidth": is_fullwidth,
            }),
        )
        .await;
    }

    // 3. Custom CMS content page
    if slug.is_empty()
        || !slug
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'-')
    {
        let mut resp = ApiError::not_found("Page not found.").into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }
    let Some(ref db) = state.db else {
        let mut resp = ApiError::not_found("Page not found.").into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };
    let sql = db.q(
        "SELECT title_en, title_fr, content_en, content_fr, is_visible, allow_scripts \
         FROM {pages} WHERE slug = ? AND type = 'content' LIMIT 1",
    );
    let Ok(Some(row)) = sqlx::query(&sql)
        .bind(slug)
        .fetch_optional(db.pool())
        .await
    else {
        let mut resp = ApiError::not_found("Page not found.").into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    };

    let is_visible = row.try_get::<i8, _>("is_visible").unwrap_or(0) != 0;
    if !is_visible && !can_view_draft {
        let mut resp = ApiError::not_found("Page not found.").into_response();
        ctx.commit(state, resp.headers_mut()).await;
        return resp;
    }

    let title_en: String = row.try_get("title_en").unwrap_or_default();
    let title_fr: String = row.try_get("title_fr").unwrap_or_default();
    let content_en: String = row
        .try_get::<Option<String>, _>("content_en")
        .ok()
        .flatten()
        .unwrap_or_default();
    let content_fr: String = row
        .try_get::<Option<String>, _>("content_fr")
        .ok()
        .flatten()
        .unwrap_or_default();

    let title = if ui_lang == "fr" && !title_fr.is_empty() {
        title_fr
    } else {
        title_en
    };
    let content = if ui_lang == "fr" && !content_fr.is_empty() {
        content_fr
    } else {
        content_en
    };
    let allow_scripts = slug != "privacy" && row.try_get::<i8, _>("allow_scripts").unwrap_or(0) != 0;

    json_ok_with_session(
        state,
        ctx,
        StatusCode::OK,
        json!({
            "type": "content",
            "slug": slug,
            "title": title,
            "contentHtml": render_rich_shortcodes(state, &policy, &lang, &content),
            "allowScripts": allow_scripts,
        }),
    )
    .await
}
