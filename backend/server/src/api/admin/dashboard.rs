use std::collections::HashMap;
use std::sync::Arc;

use axum::routing::get;
use axum::{Json, Router};
use chrono::{Duration, Utc};
use serde_json::{Value, json};
use sql_macros::sql;
use sqlx::Row;

use crate::db::Database;
use crate::error::AppError;
use crate::state::HostState;

use super::{AdminPanel, row_datetime_opt, row_i64};

pub fn router() -> Router<Arc<HostState>> {
    Router::new().route("/api/v1/admin/dashboard", get(handle_dashboard))
}

#[derive(Default)]
struct DashboardCounts {
    total_news: i64,
    published_news: i64,
    news_categories: i64,
    total_users: i64,
    kc_users: i64,
    admin_users: i64,
}

#[derive(Default)]
struct DashboardVisits {
    views_today: i64,
    views_7d: i64,
    views_30d: i64,
    unique_today: i64,
    unique_7d: i64,
    unique_30d: i64,
}

/// `GET /api/v1/admin/dashboard` — counts, visits, 30-day zero-filled chart, top 8 pages,
/// and RBAC-gated pending review items (news, projects, community-builders).
///
/// Reference handler pattern using [`AdminPanel`], [`AppError`], conditional aggregations,
/// and `tokio::try_join!` (auto-committed by `admin_session_middleware`).
async fn handle_dashboard(admin: AdminPanel) -> Result<Json<Value>, AppError> {
    let can_view_dashboard = admin.ctx.admin.has_section("dashboard");

    let mut counts = DashboardCounts::default();
    let mut visits = DashboardVisits::default();
    let mut top_pages: Vec<Value> = Vec::new();
    let mut chart_map: HashMap<String, (i64, i64)> = HashMap::new();
    let mut pending_news: Vec<Value> = Vec::new();
    let mut pending_projects: Vec<Value> = Vec::new();
    let mut pending_builders: Vec<Value> = Vec::new();

    if let Some(ref db) = admin.state.db {
        let can_pub_news = admin.ctx.admin.can_publish("news");
        let can_pub_projects = admin.ctx.admin.can_publish("projects");
        let can_pub_builders = if admin.ctx.admin.can_publish("community-builders") {
            let settings = admin.state.settings.all().await;
            let policy = admin.state.features().evaluate(
                &settings,
                admin.ctx.admin.can_view_admin_panel_effective(),
                &admin.state.config.base_url,
                &admin.ctx.meta.host,
            );
            policy.is_core_admin_section_active("community-builders")
        } else {
            false
        };

        let (
            (next_counts, next_visits, next_top, next_chart),
            (next_news, next_projects, next_builders),
        ) = tokio::try_join!(
            fetch_dashboard_stats(db, can_view_dashboard),
            fetch_pending_items(db, can_pub_news, can_pub_projects, can_pub_builders),
        )?;

        counts = next_counts;
        visits = next_visits;
        top_pages = next_top;
        chart_map = next_chart;
        pending_news = next_news;
        pending_projects = next_projects;
        pending_builders = next_builders;
    }

    // Build 30-day zero-filled chart array matching `admin/index.php`
    let today = Utc::now().date_naive();
    let mut chart = Vec::with_capacity(30);
    for days_ago in (0..30).rev() {
        let d = today - Duration::days(days_ago);
        let iso = d.format("%Y-%m-%d").to_string();
        let label = d.format("%d/%m").to_string();
        let (views, uniques) = chart_map.get(&iso).copied().unwrap_or((0, 0));
        chart.push(json!({
            "date": iso,
            "label": label,
            "views": views,
            "uniques": uniques,
        }));
    }

    Ok(Json(json!({
        "canViewDashboard": can_view_dashboard,
        "counts": {
            "totalNews": counts.total_news,
            "publishedNews": counts.published_news,
            "newsCategories": counts.news_categories,
            "totalUsers": counts.total_users,
            "kcUsers": counts.kc_users,
            "adminUsers": counts.admin_users,
        },
        "visits": {
            "viewsToday": visits.views_today,
            "views7d": visits.views_7d,
            "views30d": visits.views_30d,
            "uniqueToday": visits.unique_today,
            "unique7d": visits.unique_7d,
            "unique30d": visits.unique_30d,
        },
        "topPages": top_pages,
        "chart": chart,
        "pending": {
            "news": pending_news,
            "projects": pending_projects,
            "builders": pending_builders,
        },
    })))
}

async fn fetch_dashboard_stats(
    db: &Database,
    enabled: bool,
) -> Result<(DashboardCounts, DashboardVisits, Vec<Value>, HashMap<String, (i64, i64)>), AppError> {
    if !enabled {
        return Ok((
            DashboardCounts::default(),
            DashboardVisits::default(),
            Vec::new(),
            HashMap::new(),
        ));
    }

    let pool = db.pool();
    let news_sql = db.q(sql!(
        "SELECT COUNT(*) AS total_news, \
                CAST(COALESCE(SUM(CASE WHEN is_published = 1 THEN 1 ELSE 0 END), 0) AS SIGNED) AS published_news, \
                (SELECT COUNT(*) FROM {news_categories}) AS news_categories \
         FROM {news}"
    ));
    let users_sql = db.q(sql!(
        "SELECT COUNT(*) AS total_users, \
                CAST(COALESCE(SUM(CASE WHEN kc_sub IS NOT NULL THEN 1 ELSE 0 END), 0) AS SIGNED) AS kc_users, \
                CAST(COALESCE(SUM(CASE WHEN is_admin = 1 THEN 1 ELSE 0 END), 0) AS SIGNED) AS admin_users \
         FROM {users}"
    ));
    let views_sql = db.q(sql!(
        "SELECT CAST(COALESCE(SUM(CASE WHEN date = CURDATE() THEN views ELSE 0 END), 0) AS SIGNED) AS views_today, \
                CAST(COALESCE(SUM(CASE WHEN date >= CURDATE() - INTERVAL 6 DAY THEN views ELSE 0 END), 0) AS SIGNED) AS views_7d, \
                CAST(COALESCE(SUM(views), 0) AS SIGNED) AS views_30d \
         FROM {page_views} \
         WHERE date >= CURDATE() - INTERVAL 29 DAY"
    ));
    let visitors_sql = db.q(sql!(
        "SELECT COUNT(CASE WHEN date = CURDATE() THEN 1 END) AS unique_today, \
                COUNT(DISTINCT CASE WHEN date >= CURDATE() - INTERVAL 6 DAY THEN visitor_id END) AS unique_7d, \
                COUNT(DISTINCT visitor_id) AS unique_30d \
         FROM {visitor_log} \
         WHERE date >= CURDATE() - INTERVAL 29 DAY"
    ));
    let top_sql = db.q(sql!(
        "SELECT page, CAST(SUM(views) AS SIGNED) AS total \
         FROM {page_views} WHERE date >= CURDATE() - INTERVAL 29 DAY \
         GROUP BY page ORDER BY total DESC LIMIT 8"
    ));
    // Pre-aggregated subqueries avoid the P x N cartesian product (ADM-018).
    let chart_sql = db.q(sql!(
        "SELECT CAST(d.date AS CHAR) AS day_str, \
                CAST(COALESCE(p.views, 0) AS SIGNED) AS views, \
                CAST(COALESCE(v.uniques, 0) AS SIGNED) AS uniques \
         FROM ( \
             SELECT date FROM {page_views} WHERE date >= CURDATE() - INTERVAL 29 DAY \
             UNION \
             SELECT date FROM {visitor_log} WHERE date >= CURDATE() - INTERVAL 29 DAY \
         ) d \
         LEFT JOIN ( \
             SELECT date, SUM(views) AS views \
             FROM {page_views} WHERE date >= CURDATE() - INTERVAL 29 DAY \
             GROUP BY date \
         ) p ON p.date = d.date \
         LEFT JOIN ( \
             SELECT date, COUNT(DISTINCT visitor_id) AS uniques \
             FROM {visitor_log} WHERE date >= CURDATE() - INTERVAL 29 DAY \
             GROUP BY date \
         ) v ON v.date = d.date \
         ORDER BY d.date ASC"
    ));

    let (news_row, users_row, views_row, visitors_row, top_rows, chart_rows) = tokio::try_join!(
        sqlx::query(&news_sql).fetch_one(pool),
        sqlx::query(&users_sql).fetch_one(pool),
        sqlx::query(&views_sql).fetch_one(pool),
        sqlx::query(&visitors_sql).fetch_one(pool),
        sqlx::query(&top_sql).fetch_all(pool),
        sqlx::query(&chart_sql).fetch_all(pool),
    )?;

    let counts = DashboardCounts {
        total_news: row_i64(&news_row, "total_news"),
        published_news: row_i64(&news_row, "published_news"),
        news_categories: row_i64(&news_row, "news_categories"),
        total_users: row_i64(&users_row, "total_users"),
        kc_users: row_i64(&users_row, "kc_users"),
        admin_users: row_i64(&users_row, "admin_users"),
    };
    let visits = DashboardVisits {
        views_today: row_i64(&views_row, "views_today"),
        views_7d: row_i64(&views_row, "views_7d"),
        views_30d: row_i64(&views_row, "views_30d"),
        unique_today: row_i64(&visitors_row, "unique_today"),
        unique_7d: row_i64(&visitors_row, "unique_7d"),
        unique_30d: row_i64(&visitors_row, "unique_30d"),
    };

    let top_pages = top_rows
        .into_iter()
        .map(|r| {
            json!({
                "page": r.try_get::<String, _>("page").unwrap_or_default(),
                "total": row_i64(&r, "total"),
            })
        })
        .collect();

    let mut chart_map = HashMap::with_capacity(chart_rows.len());
    for r in chart_rows {
        let day: String = r.try_get("day_str").unwrap_or_default();
        let views = row_i64(&r, "views");
        let uniques = row_i64(&r, "uniques");
        if !day.is_empty() {
            chart_map.insert(day, (views, uniques));
        }
    }

    Ok((counts, visits, top_pages, chart_map))
}

async fn fetch_pending_items(
    db: &Database,
    can_pub_news: bool,
    can_pub_projects: bool,
    can_pub_builders: bool,
) -> Result<(Vec<Value>, Vec<Value>, Vec<Value>), AppError> {
    let pool = db.pool();

    let news_fut = async {
        if !can_pub_news {
            return Ok::<_, sqlx::Error>(Vec::new());
        }
        let sql = db.q(sql!(
            "SELECT n.id, COALESCE(NULLIF(n.title_en, ''), NULLIF(n.title_fr, ''), '(no title)') AS title, \
                    c.name_en AS category, n.created_at \
             FROM {news} n LEFT JOIN {news_categories} c ON c.id = n.category_id \
             WHERE n.is_published = 0 ORDER BY n.created_at DESC LIMIT 10"
        ));
        let rows = sqlx::query(&sql).fetch_all(pool).await?;
        Ok(rows
            .into_iter()
            .map(|r| {
                json!({
                    "id": row_i64(&r, "id"),
                    "title": r.try_get::<String, _>("title").unwrap_or_else(|_| "(no title)".into()),
                    "category": r.try_get::<Option<String>, _>("category").ok().flatten(),
                    "createdAt": row_datetime_opt(&r, "created_at").unwrap_or_default(),
                })
            })
            .collect())
    };

    let projects_fut = async {
        if !can_pub_projects {
            return Ok::<_, sqlx::Error>(Vec::new());
        }
        let sql = db.q(sql!(
            "SELECT p.id, p.title, pc.name_en AS category, p.submitted_by, p.created_at \
             FROM {projects} p LEFT JOIN {project_categories} pc ON pc.id = p.category_id \
             WHERE p.is_approved = 0 ORDER BY p.created_at DESC LIMIT 10"
        ));
        let rows = sqlx::query(&sql).fetch_all(pool).await?;
        Ok(rows
            .into_iter()
            .map(|r| {
                json!({
                    "id": row_i64(&r, "id"),
                    "title": r.try_get::<String, _>("title").unwrap_or_default(),
                    "category": r.try_get::<Option<String>, _>("category").ok().flatten(),
                    "submittedBy": r.try_get::<Option<String>, _>("submitted_by").ok().flatten(),
                    "createdAt": row_datetime_opt(&r, "created_at").unwrap_or_default(),
                })
            })
            .collect())
    };

    let builders_fut = async {
        if !can_pub_builders {
            return Ok::<_, sqlx::Error>(Vec::new());
        }
        let sql = db.q(sql!(
            "SELECT id, title, created_at FROM {community_builders} \
             WHERE is_visible = 0 ORDER BY created_at DESC LIMIT 10"
        ));
        let rows = sqlx::query(&sql).fetch_all(pool).await?;
        Ok(rows
            .into_iter()
            .map(|r| {
                json!({
                    "id": row_i64(&r, "id"),
                    "title": r.try_get::<String, _>("title").unwrap_or_default(),
                    "createdAt": row_datetime_opt(&r, "created_at").unwrap_or_default(),
                })
            })
            .collect())
    };

    let (news, projects, builders) = tokio::try_join!(news_fut, projects_fut, builders_fut)?;
    Ok((news, projects, builders))
}
