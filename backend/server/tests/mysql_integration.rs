mod common;

use std::collections::HashMap;
use std::path::PathBuf;
use std::time::Duration;

use axum::body::Body;
use axum::http::{Method, Request, StatusCode, header};
use chrono::{Duration as ChronoDuration, Utc};
use serde_json::json;
use sqlx::mysql::{MySqlConnectOptions, MySqlPoolOptions};
use sqlx::{MySqlPool, Row};
use stack_tools::{BootstrapOptions, run_bootstrap, validate_table_prefix};
use tempfile::TempDir;
use tower::ServiceExt;

use alteredcore_server::auth::session::{SessionData, SessionStore, unix_now};
use alteredcore_server::db::settings::SettingsCache;
use alteredcore_server::db::{AdvisoryLockGuard, Database, rewrite_table_placeholders};
use common::{TestHarness, extract_set_cookie, read_json};

/// SQL written by a test, outside the compile-time check of `sql!`.
fn raw_sql(db: &Database, sql: &str) -> String {
    rewrite_table_placeholders(sql, db.prefix())
}

fn repo_root() -> PathBuf {
    // server -> backend -> alteredcore-website
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("backend dir")
        .parent()
        .expect("alteredcore-website dir")
        .to_path_buf()
}

fn env_truthy(key: &str) -> bool {
    std::env::var(key)
        .map(|v| {
            matches!(
                v.trim().to_ascii_lowercase().as_str(),
                "1" | "true" | "yes" | "on"
            )
        })
        .unwrap_or(false)
}

fn test_database_url(test_name: &str) -> Option<String> {
    match std::env::var("TEST_DATABASE_URL") {
        Ok(val) if !val.trim().is_empty() => Some(val.trim().to_string()),
        _ if env_truthy("CI") || env_truthy("REQUIRE_MYSQL_TESTS") => {
            panic!(
                "{test_name} requires TEST_DATABASE_URL in CI (or when REQUIRE_MYSQL_TESTS=1); refusing to skip silently"
            );
        }
        _ => {
            eprintln!("SKIPPING {test_name}: TEST_DATABASE_URL is not set");
            None
        }
    }
}

fn extract_db_name(url: &str) -> String {
    let parsed = url::Url::parse(url).expect("valid TEST_DATABASE_URL");
    let db = parsed.path().trim_start_matches('/').trim();
    assert!(
        !db.is_empty(),
        "TEST_DATABASE_URL must specify a database name in the path"
    );
    db.to_string()
}

async fn connect_pool(url: &str) -> MySqlPool {
    let opts: MySqlConnectOptions = url
        .parse::<MySqlConnectOptions>()
        .expect("parse TEST_DATABASE_URL")
        .charset("utf8mb4");
    MySqlPoolOptions::new()
        .max_connections(10)
        .acquire_timeout(Duration::from_secs(15))
        .connect_with(opts)
        .await
        .expect("connect to live MySQL 8.0")
}

async fn drop_prefixed_tables(pool: &MySqlPool, db_name: &str, prefix: &str) {
    validate_table_prefix(prefix).expect("valid test prefix");
    let rows = sqlx::query(
        "SELECT CAST(table_name AS CHAR) FROM information_schema.tables \
         WHERE table_schema = ? AND LEFT(table_name, CHAR_LENGTH(?)) = ?",
    )
    .bind(db_name)
    .bind(prefix)
    .bind(prefix)
    .fetch_all(pool)
    .await
    .expect("list prefixed tables");

    if rows.is_empty() {
        return;
    }

    let mut conn = pool.acquire().await.expect("acquire cleanup conn");
    sqlx::query("SET FOREIGN_KEY_CHECKS = 0")
        .execute(&mut *conn)
        .await
        .expect("disable FK checks");
    for row in rows {
        let name: String = row.try_get(0).expect("table_name");
        assert!(name.starts_with(prefix) && !name.contains('`'));
        sqlx::query(&format!("DROP TABLE IF EXISTS `{name}`"))
            .execute(&mut *conn)
            .await
            .unwrap_or_else(|e| panic!("drop `{name}` failed: {e}"));
    }
    sqlx::query("SET FOREIGN_KEY_CHECKS = 1")
        .execute(&mut *conn)
        .await
        .expect("re-enable FK checks");
}

async fn setup_bootstrapped_db(url: &str, prefix: &str) -> (String, Database, TempDir) {
    let db_name = extract_db_name(url);
    let pool = connect_pool(url).await;
    drop_prefixed_tables(&pool, &db_name, prefix).await;

    let tmp_root = TempDir::new().expect("tempdir for bootstrap");
    let mut opts = BootstrapOptions::new(&db_name, prefix, tmp_root.path());
    opts.sql_dir = repo_root().join("sql");
    opts.init_admin_password = Some("TestRootAdmin123!".into());
    opts.generate_admin_password_if_missing = false;
    run_bootstrap(&pool, &opts)
        .await
        .expect("bootstrap isolated test schema");

    let db = Database::from_pool(pool, prefix.to_string()).expect("wrap Database");
    (db_name, db, tmp_root)
}

async fn teardown_db(db: Database, db_name: &str, prefix: &str) {
    drop_prefixed_tables(db.pool(), db_name, prefix).await;
    db.pool().close().await;
}

// ===========================================================================
// 1. SettingsCache: cold set(), atomic set_many(), invalidate()
// ===========================================================================

#[tokio::test]
async fn mysql_settings_cache_cold_set_atomic_set_many_and_invalidate() {
    let Some(url) =
        test_database_url("mysql_settings_cache_cold_set_atomic_set_many_and_invalidate")
    else {
        return;
    };
    let prefix = "t_mi_set_";
    let (db_name, db, _tmp) = setup_bootstrapped_db(&url, prefix).await;

    // Seed initial rows directly in MySQL
    let seed_sql = raw_sql(&db, "INSERT INTO {site_settings} (`key`, `value`) VALUES (?, ?), (?, ?)");
    sqlx::query(&seed_sql)
        .bind("alpha")
        .bind("1")
        .bind("beta")
        .bind("2")
        .execute(db.pool())
        .await
        .expect("seed site_settings");

    // Cold cache: set() must NOT replace the full map with a single-key partial snapshot
    let cache = SettingsCache::new(Some(db.clone()));
    cache
        .set("gamma", Some("3"))
        .await
        .expect("cold cache set succeeds");

    let all = cache.all().await;
    assert_eq!(all.get("alpha").map(String::as_str), Some("1"));
    assert_eq!(all.get("beta").map(String::as_str), Some("2"));
    assert_eq!(all.get("gamma").map(String::as_str), Some("3"));

    // Atomic set_many() commits both updates and updates warm cache
    cache
        .set_many(&[("alpha", Some("10")), ("delta", Some("4"))])
        .await
        .expect("set_many commits transaction");
    assert_eq!(cache.get("alpha", "").await, "10");
    assert_eq!(cache.get("delta", "").await, "4");

    // Verify both rows exist directly in MySQL
    let db_alpha: String =
        sqlx::query_scalar(&raw_sql(&db, "SELECT `value` FROM {site_settings} WHERE `key` = 'alpha'"))
            .fetch_one(db.pool())
            .await
            .unwrap();
    let db_delta: String =
        sqlx::query_scalar(&raw_sql(&db, "SELECT `value` FROM {site_settings} WHERE `key` = 'delta'"))
            .fetch_one(db.pool())
            .await
            .unwrap();
    assert_eq!(db_alpha, "10");
    assert_eq!(db_delta, "4");

    // Mutate DB behind cache's back; warm cache stays stale until invalidate()
    sqlx::query(&raw_sql(&db, "UPDATE {site_settings} SET `value` = '99' WHERE `key` = 'beta'"))
        .execute(db.pool())
        .await
        .unwrap();
    assert_eq!(cache.get("beta", "").await, "2");

    cache.invalidate().await;
    assert_eq!(cache.get("beta", "").await, "99");
    assert_eq!(cache.get("alpha", "").await, "10");
    assert_eq!(cache.get("gamma", "").await, "3");
    assert_eq!(cache.get("delta", "").await, "4");

    teardown_db(db, &db_name, prefix).await;
}

// ===========================================================================
// 2. Lazy anonymous sessions, persistence & batched cleanup_expired
// ===========================================================================

#[tokio::test]
async fn mysql_lazy_anonymous_sessions_persistence_and_batched_cleanup() {
    let Some(url) =
        test_database_url("mysql_lazy_anonymous_sessions_persistence_and_batched_cleanup")
    else {
        return;
    };
    let prefix = "t_mi_ses_";
    let (db_name, db, _tmp) = setup_bootstrapped_db(&url, prefix).await;
    let h = TestHarness::new_with_db(db.clone(), prefix, HashMap::new()).await;
    let cookie_name = h.state.config.session_cookie_name();

    let count_sessions = || async {
        sqlx::query_scalar::<_, i64>(&raw_sql(&db, "SELECT COUNT(*) FROM {sessions}"))
            .fetch_one(db.pool())
            .await
            .unwrap()
    };

    let baseline = count_sessions().await;
    assert_eq!(baseline, 1, "only seeded admin session should exist");

    // Anonymous cookieless GET /api/v1/site/home and /api/v1/site/news insert 0 rows
    for uri in ["/api/v1/site/home", "/api/v1/site/news"] {
        let resp = h
            .app
            .clone()
            .oneshot(
                Request::get(uri)
                    .header(header::ACCEPT_LANGUAGE, "fr-FR,fr;q=0.9")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK, "{uri} status");
        assert!(
            extract_set_cookie(&resp, &cookie_name).is_none(),
            "{uri} must not emit session Set-Cookie for anonymous GET"
        );
        assert_eq!(
            count_sessions().await,
            baseline,
            "{uri} must insert 0 rows into {{prefix}}sessions"
        );
    }

    // Mutating / CSRF-issuing requests persist sessions in MySQL
    let boot = h
        .app
        .clone()
        .oneshot(
            Request::get("/api/v1/site/bootstrap")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(boot.status(), StatusCode::OK);
    let tok = extract_set_cookie(&boot, &cookie_name).expect("bootstrap emits session cookie");
    let csrf = read_json(boot).await["csrf"].as_str().unwrap().to_string();
    assert_eq!(csrf.len(), 64);
    assert_eq!(count_sessions().await, baseline + 1);

    let set_lang = h
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/site/lang")
                .header(header::COOKIE, format!("{cookie_name}={tok}"))
                .header("x-csrf-token", &csrf)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"lang":"fr"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(set_lang.status(), StatusCode::OK);
    let loaded = h
        .state
        .sessions
        .load(&tok, unix_now())
        .await
        .expect("persisted session loads from MySQL");
    assert_eq!(loaded.lang.as_deref(), Some("fr"));

    // Batched cleanup_expired drains > 1000 expired rows across multiple batches while preserving active rows
    let now = unix_now();
    let expired_at = (now - 120) as u64;
    let total_expired: usize = 1_205;
    for chunk_start in (0..total_expired).step_by(200) {
        let chunk_end = (chunk_start + 200).min(total_expired);
        let placeholders = vec!["(?, NULL, '{}', ?)"; chunk_end - chunk_start].join(",");
        let sql = raw_sql(&db, &format!(
            "INSERT INTO {{sessions}} (id, user_id, data, expires_at) VALUES {placeholders}"
        ));
        let mut q = sqlx::query(&sql);
        for i in chunk_start..chunk_end {
            let id = format!("{i:064x}");
            q = q.bind(id).bind(expired_at);
        }
        q.execute(db.pool()).await.expect("bulk insert expired");
    }

    let before_cleanup = count_sessions().await;
    assert_eq!(before_cleanup, baseline + 1 + total_expired as i64);

    let removed = h
        .state
        .sessions
        .cleanup_expired(now)
        .await
        .expect("cleanup_expired succeeds");
    assert_eq!(removed, total_expired as u64);
    assert_eq!(count_sessions().await, baseline + 1);

    // Active session survived cleanup
    assert!(h.state.sessions.load(&tok, now).await.is_some());

    teardown_db(db, &db_name, prefix).await;
}

// ===========================================================================
// 3. Admin CRUD, RBAC enforcement, swap_sort_order, no INSERT on GET
// ===========================================================================

#[tokio::test]
async fn mysql_admin_crud_rbac_and_chrome_no_insert_side_effects() {
    let Some(url) =
        test_database_url("mysql_admin_crud_rbac_and_chrome_no_insert_side_effects")
    else {
        return;
    };
    let prefix = "t_mi_crud_";
    let (db_name, db, _tmp) = setup_bootstrapped_db(&url, prefix).await;
    let h = TestHarness::new_with_db(db.clone(), prefix, HashMap::new()).await;

    // 1. Banner & sidebar GET on empty tables have ZERO INSERT side-effects
    let banner_before: i64 = sqlx::query_scalar(&raw_sql(&db, "SELECT COUNT(*) FROM {banner}"))
        .fetch_one(db.pool())
        .await
        .unwrap();
    let sidebar_before: i64 = sqlx::query_scalar(&raw_sql(&db, "SELECT COUNT(*) FROM {sidebar_items}"))
        .fetch_one(db.pool())
        .await
        .unwrap();
    assert_eq!(h.admin_get("/api/v1/admin/banner").await.status(), StatusCode::OK);
    assert_eq!(h.admin_get("/api/v1/admin/sidebar").await.status(), StatusCode::OK);
    let banner_after: i64 = sqlx::query_scalar(&raw_sql(&db, "SELECT COUNT(*) FROM {banner}"))
        .fetch_one(db.pool())
        .await
        .unwrap();
    let sidebar_after: i64 = sqlx::query_scalar(&raw_sql(&db, "SELECT COUNT(*) FROM {sidebar_items}"))
        .fetch_one(db.pool())
        .await
        .unwrap();
    assert_eq!(banner_after, banner_before, "GET /banner must not INSERT");
    assert_eq!(sidebar_after, sidebar_before, "GET /sidebar must not INSERT");

    // 2. Groups CRUD (create Editor group without canDelete or users section)
    let grp_create = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/groups",
            json!({
                "name": "News Editors",
                "color": "#2563eb",
                "icon": "fa-solid fa-pen",
                "canAccessAdmin": true,
                "canCreate": true,
                "canEdit": true,
                "canPublish": false,
                "canDelete": false,
                "canReadonlyAll": false,
                "canPreview": false,
                "sections": ["news", "pages"]
            }),
        )
        .await;
    assert_eq!(grp_create.status(), StatusCode::CREATED);
    let grp_id = read_json(grp_create).await["item"]["id"].as_i64().unwrap();
    assert_eq!(
        h.admin_get("/api/v1/admin/groups").await.status(),
        StatusCode::OK
    );
    let grp_upd = h
        .admin_json_req(
            Method::PUT,
            &format!("/api/v1/admin/groups/{grp_id}"),
            json!({
                "name": "Senior News Editors",
                "color": "#1d4ed8",
                "icon": "fa-solid fa-pen",
                "canAccessAdmin": true,
                "canCreate": true,
                "canEdit": true,
                "canPublish": false,
                "canDelete": false,
                "sections": ["news", "pages"]
            }),
        )
        .await;
    assert_eq!(grp_upd.status(), StatusCode::OK);
    assert_eq!(read_json(grp_upd).await["item"]["name"], "Senior News Editors");

    // 3. Users CRUD + group patch
    let user_create = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/users",
            json!({
                "username": "editor_alice",
                "email": "editor@example.com",
                "langPref": "en",
                "isAdmin": false,
                "groupId": grp_id,
                "adminUsername": "editor_alice",
                "password": "StrongEditorPassword1!",
                "confirmPassword": "StrongEditorPassword1!"
            }),
        )
        .await;
    assert_eq!(user_create.status(), StatusCode::CREATED);
    let editor_id = read_json(user_create).await["id"].as_i64().unwrap();
    let user_get = h.admin_get(&format!("/api/v1/admin/users/{editor_id}")).await;
    assert_eq!(user_get.status(), StatusCode::OK);
    assert_eq!(read_json(user_get).await["item"]["username"], "editor_alice");

    let patch_grp = h
        .admin_json_req(
            Method::PATCH,
            &format!("/api/v1/admin/users/{editor_id}/group"),
            json!({ "groupId": grp_id }),
        )
        .await;
    assert_eq!(patch_grp.status(), StatusCode::OK);

    // 4. News Categories & News CRUD
    let cat_c = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/categories",
            json!({ "nameEn": "Guides", "nameFr": "Guides", "slug": "guides", "isHidden": false }),
        )
        .await;
    assert_eq!(cat_c.status(), StatusCode::CREATED);
    let cat_id = read_json(cat_c).await["item"]["id"].as_i64().unwrap();

    let news_c = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/news",
            json!({
                "categoryId": cat_id,
                "titleEn": "Live MySQL Article",
                "titleFr": "Article MySQL en direct",
                "contentEn": "<p>Body EN</p><script>alert(1)</script>",
                "contentFr": "<p>Corps FR</p>",
                "isPublished": true
            }),
        )
        .await;
    assert_eq!(news_c.status(), StatusCode::CREATED);
    let news_json = read_json(news_c).await;
    let news_id = news_json["item"]["id"].as_i64().unwrap();
    assert!(!news_json["item"]["contentEn"].as_str().unwrap_or("").contains("<script"));

    let news_upd = h
        .admin_json_req(
            Method::PUT,
            &format!("/api/v1/admin/news/{news_id}"),
            json!({
                "categoryId": cat_id,
                "titleEn": "Updated MySQL Article",
                "titleFr": "Article MySQL mis a jour",
                "contentEn": "<p>Updated</p>",
                "contentFr": "<p>Mis a jour</p>",
                "isPublished": true
            }),
        )
        .await;
    assert_eq!(news_upd.status(), StatusCode::OK);
    assert_eq!(read_json(news_upd).await["item"]["titleEn"], "Updated MySQL Article");

    // 5. RBAC enforcement on real DB user: editor can read news, CANNOT read users, CANNOT delete news
    let ed_tok = SessionStore::generate_token();
    let mut ed_sess = SessionData {
        user_id: Some(editor_id),
        local_logged_in: true,
        local_logged_in_at: unix_now(),
        local_username: Some("editor_alice".into()),
        ..Default::default()
    };
    let ed_csrf = ed_sess.ensure_csrf_token();
    h.state
        .sessions
        .save(&ed_tok, &ed_sess, unix_now() + 3600)
        .await
        .unwrap();
    let ed_cookie = format!("{}={ed_tok}", h.state.config.session_cookie_name());

    let ed_news_get = h
        .app
        .clone()
        .oneshot(
            Request::get("/api/v1/admin/news")
                .header(header::COOKIE, &ed_cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(ed_news_get.status(), StatusCode::OK);

    let ed_users_get = h
        .app
        .clone()
        .oneshot(
            Request::get("/api/v1/admin/users")
                .header(header::COOKIE, &ed_cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(ed_users_get.status(), StatusCode::FORBIDDEN);

    let ed_news_del = h
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::DELETE)
                .uri(format!("/api/v1/admin/news/{news_id}"))
                .header(header::COOKIE, &ed_cookie)
                .header("x-csrf-token", &ed_csrf)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(ed_news_del.status(), StatusCode::FORBIDDEN);

    // Super admin deletes news
    assert_eq!(
        h.admin_delete(&format!("/api/v1/admin/news/{news_id}"))
            .await
            .status(),
        StatusCode::OK
    );

    // 6. Pages CRUD (content-only)
    let page_c = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/pages",
            json!({
                "slug": "mysql-about",
                "type": "content",
                "titleEn": "About MySQL Test",
                "titleFr": "A propos MySQL",
                "contentEn": "<p>Hello</p>",
                "contentFr": "<p>Bonjour</p>",
                "isVisible": true,
                "sortOrder": 10
            }),
        )
        .await;
    assert_eq!(page_c.status(), StatusCode::CREATED);
    let page_id = read_json(page_c).await["item"]["id"].as_i64().unwrap();
    assert_eq!(
        h.admin_get(&format!("/api/v1/admin/pages/{page_id}"))
            .await
            .status(),
        StatusCode::OK
    );
    assert_eq!(
        h.admin_delete(&format!("/api/v1/admin/pages/{page_id}"))
            .await
            .status(),
        StatusCode::OK
    );

    // 7. Menus (nav) CRUD + transactional swap_sort_order up/down
    let mut nav_ids = Vec::new();
    for (idx, label) in ["NavA", "NavB", "NavC"].iter().enumerate() {
        let r = h
            .admin_json_req(
                Method::POST,
                "/api/v1/admin/nav",
                json!({
                    "itemType": "link",
                    "labelEn": label,
                    "labelFr": label,
                    "url": format!("/{idx}"),
                    "sortOrder": 900 + (idx as i32) * 10,
                    "isVisible": true
                }),
            )
            .await;
        assert_eq!(r.status(), StatusCode::CREATED, "create {label}");
        nav_ids.push(read_json(r).await["item"]["id"].as_i64().unwrap());
    }
    let read_nav_order = || async {
        let ids_csv = nav_ids
            .iter()
            .map(i64::to_string)
            .collect::<Vec<_>>()
            .join(",");
        let rows = sqlx::query(&raw_sql(&db, &format!(
            "SELECT label_en FROM {{nav_items}} WHERE id IN ({ids_csv}) ORDER BY sort_order ASC, id ASC"
        )))
        .fetch_all(db.pool())
        .await
        .unwrap();
        rows.into_iter()
            .map(|r| r.try_get::<String, _>(0).unwrap())
            .collect::<Vec<_>>()
    };

    assert_eq!(read_nav_order().await, vec!["NavA", "NavB", "NavC"]);

    // Move B UP -> B, A, C
    let mv_up = h
        .admin_json_req(
            Method::POST,
            &format!("/api/v1/admin/nav/{}/move", nav_ids[1]),
            json!({ "direction": "up" }),
        )
        .await;
    assert_eq!(mv_up.status(), StatusCode::OK);
    assert_eq!(read_nav_order().await, vec!["NavB", "NavA", "NavC"]);

    // Move B DOWN -> A, B, C
    let mv_dn = h
        .admin_json_req(
            Method::POST,
            &format!("/api/v1/admin/nav/{}/move", nav_ids[1]),
            json!({ "direction": "down" }),
        )
        .await;
    assert_eq!(mv_dn.status(), StatusCode::OK);
    assert_eq!(read_nav_order().await, vec!["NavA", "NavB", "NavC"]);

    for nid in nav_ids {
        assert_eq!(
            h.admin_delete(&format!("/api/v1/admin/nav/{nid}"))
                .await
                .status(),
            StatusCode::OK
        );
    }

    // 8. Projects CRUD
    let pcat_c = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/project-categories",
            json!({ "nameEn": "Tools", "nameFr": "Outils", "slug": "tools" }),
        )
        .await;
    assert_eq!(pcat_c.status(), StatusCode::CREATED);
    let pcat_id = read_json(pcat_c).await["item"]["id"].as_i64().unwrap();

    let proj_c = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/projects",
            json!({
                "categoryId": pcat_id,
                "title": "Deck Tracker",
                "description": "Tracks stats",
                "url": "https://example.org/tracker",
                "source": "admin",
                "isApproved": true,
                "isVisible": true,
                "sortOrder": 1
            }),
        )
        .await;
    assert_eq!(proj_c.status(), StatusCode::CREATED);
    let proj_id = read_json(proj_c).await["item"]["id"].as_i64().unwrap();
    let proj_upd = h
        .admin_json_req(
            Method::PUT,
            &format!("/api/v1/admin/projects/{proj_id}"),
            json!({
                "categoryId": pcat_id,
                "title": "Deck Tracker v2",
                "description": "Updated",
                "url": "https://example.org/tracker",
                "source": "admin",
                "isApproved": true,
                "isVisible": true,
                "sortOrder": 1
            }),
        )
        .await;
    assert_eq!(proj_upd.status(), StatusCode::OK);
    assert_eq!(read_json(proj_upd).await["item"]["title"], "Deck Tracker v2");
    assert_eq!(
        h.admin_delete(&format!("/api/v1/admin/projects/{proj_id}"))
            .await
            .status(),
        StatusCode::OK
    );

    // 9. Site settings persist across SettingsCache::invalidate()
    let set_put = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/settings",
            json!({ "siteName": "AlteredCore Live DB", "metaDescEn": "Real MySQL" }),
        )
        .await;
    assert_eq!(set_put.status(), StatusCode::OK);
    h.state.settings.invalidate().await;
    assert_eq!(
        h.state.settings.get("site_name", "").await,
        "AlteredCore Live DB"
    );

    // 10. Announcements CRUD
    let ann_c = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/announcements",
            json!({
                "titleEn": "Maintenance",
                "titleFr": "Maintenance",
                "textEn": "Tonight at 22:00 UTC",
                "textFr": "Ce soir",
                "color": "info",
                "icon": "fa-solid fa-circle-info",
                "sortOrder": 1
            }),
        )
        .await;
    assert_eq!(ann_c.status(), StatusCode::CREATED);
    let ann_id = read_json(ann_c).await["item"]["id"].as_i64().unwrap();
    assert_eq!(
        h.admin_json_req(
            Method::POST,
            &format!("/api/v1/admin/announcements/{ann_id}/toggle-active"),
            json!({}),
        )
        .await
        .status(),
        StatusCode::OK
    );
    assert_eq!(
        h.admin_delete(&format!("/api/v1/admin/announcements/{ann_id}"))
            .await
            .status(),
        StatusCode::OK
    );

    // Cleanup test user & group via admin API
    assert_eq!(
        h.admin_delete(&format!("/api/v1/admin/users/{editor_id}"))
            .await
            .status(),
        StatusCode::OK
    );
    assert_eq!(
        h.admin_delete(&format!("/api/v1/admin/groups/{grp_id}"))
            .await
            .status(),
        StatusCode::OK
    );

    teardown_db(db, &db_name, prefix).await;
}

// ===========================================================================
// 4. Local auth register, duplicate 409, login, lockout & AdvisoryLockGuard
// ===========================================================================

#[tokio::test]
async fn mysql_local_auth_register_dup_409_login_lockout_and_advisory_lock() {
    let Some(url) =
        test_database_url("mysql_local_auth_register_dup_409_login_lockout_and_advisory_lock")
    else {
        return;
    };
    let prefix = "t_mi_auth_";
    let (db_name, db, _tmp) = setup_bootstrapped_db(&url, prefix).await;
    let h = TestHarness::new_with_db(
        db.clone(),
        prefix,
        HashMap::from([("LOCAL_ALLOW_REGISTER".into(), "1".into())]),
    )
    .await;
    let cookie_name = h.state.config.session_cookie_name();

    // Bootstrap session + CSRF
    let boot = h
        .app
        .clone()
        .oneshot(
            Request::get("/api/v1/site/bootstrap")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let tok = extract_set_cookie(&boot, &cookie_name).unwrap();
    let csrf = read_json(boot).await["csrf"].as_str().unwrap().to_string();
    let cookie = format!("{cookie_name}={tok}");

    let reg_body = json!({
        "username": "playerone",
        "email": "playerone@example.com",
        "password": "ValidPassword123!",
        "password_confirm": "ValidPassword123!"
    });

    // 1. Register succeeds
    let reg1 = h
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/auth/local-register")
                .header(header::ACCEPT, "application/json")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &csrf)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(serde_json::to_vec(&reg_body).unwrap()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert!(
        reg1.status() == StatusCode::OK || reg1.status() == StatusCode::CREATED,
        "register status: {}",
        reg1.status()
    );

    // 2. Duplicate registration in a fresh session -> 409 Conflict
    //    (reg1 rotated the session ID and cleared the old CSRF token on login to prevent fixation.)
    let boot_dup = h
        .app
        .clone()
        .oneshot(
            Request::get("/api/v1/site/bootstrap")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let tok_dup = extract_set_cookie(&boot_dup, &cookie_name).unwrap();
    let csrf_dup = read_json(boot_dup).await["csrf"].as_str().unwrap().to_string();
    let cookie_dup = format!("{cookie_name}={tok_dup}");

    let reg_dup = h
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/auth/local-register")
                .header(header::ACCEPT, "application/json")
                .header(header::COOKIE, &cookie_dup)
                .header("x-csrf-token", &csrf_dup)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(serde_json::to_vec(&reg_body).unwrap()))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(reg_dup.status(), StatusCode::CONFLICT);

    // 3. Valid login succeeds in a fresh session
    let boot2 = h
        .app
        .clone()
        .oneshot(
            Request::get("/api/v1/site/bootstrap")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let tok2 = extract_set_cookie(&boot2, &cookie_name).unwrap();
    let csrf2 = read_json(boot2).await["csrf"].as_str().unwrap().to_string();
    let cookie2 = format!("{cookie_name}={tok2}");

    let login_ok = h
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/auth/local-login")
                .header(header::ACCEPT, "application/json")
                .header(header::COOKIE, &cookie2)
                .header("x-csrf-token", &csrf2)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::to_vec(&json!({
                        "identifier": "playerone",
                        "password": "ValidPassword123!"
                    }))
                    .unwrap(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(login_ok.status(), StatusCode::OK);

    // 4. Invalid-password lockout (SESSION_LOGIN_MAX = 10 -> 11th returns 429)
    let boot3 = h
        .app
        .clone()
        .oneshot(
            Request::get("/api/v1/site/bootstrap")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let tok3 = extract_set_cookie(&boot3, &cookie_name).unwrap();
    let csrf3 = read_json(boot3).await["csrf"].as_str().unwrap().to_string();
    let cookie3 = format!("{cookie_name}={tok3}");

    for attempt in 1..=10 {
        let bad = h
            .app
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::POST)
                    .uri("/auth/local-login")
                    .header(header::ACCEPT, "application/json")
                    .header(header::COOKIE, &cookie3)
                    .header("x-csrf-token", &csrf3)
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        serde_json::to_vec(&json!({
                            "identifier": "playerone",
                            "password": "WrongPassword!"
                        }))
                        .unwrap(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(
            bad.status(),
            StatusCode::UNAUTHORIZED,
            "attempt #{attempt} should return 401"
        );
    }
    let locked = h
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/auth/local-login")
                .header(header::ACCEPT, "application/json")
                .header(header::COOKIE, &cookie3)
                .header("x-csrf-token", &csrf3)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    serde_json::to_vec(&json!({
                        "identifier": "playerone",
                        "password": "ValidPassword123!"
                    }))
                    .unwrap(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(locked.status(), StatusCode::TOO_MANY_REQUESTS);
    assert!(locked.headers().get(header::RETRY_AFTER).is_some());

    // 5. AdvisoryLockGuard contention, explicit release(), and reuse
    let lock_name = "ac_test_advisory_guard_mi";
    let g1 = AdvisoryLockGuard::acquire(db.pool(), lock_name, 2)
        .await
        .expect("acquire 1 ok")
        .expect("lock 1 acquired");
    let g_busy = AdvisoryLockGuard::acquire(db.pool(), lock_name, 0)
        .await
        .expect("acquire busy ok");
    assert!(g_busy.is_none(), "second acquire must see lock held");
    g1.release().await;

    let g2 = AdvisoryLockGuard::acquire(db.pool(), lock_name, 2)
        .await
        .expect("acquire 2 ok")
        .expect("lock reusable after release");
    // Drop without release() detaches/closes connection and frees the lock
    drop(g2);
    let mut reacquired = false;
    for _ in 0..20 {
        if let Some(g3) = AdvisoryLockGuard::acquire(db.pool(), lock_name, 0)
            .await
            .expect("acquire 3 ok")
        {
            g3.release().await;
            reacquired = true;
            break;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    assert!(reacquired, "dropping AdvisoryLockGuard must release lock");

    teardown_db(db, &db_name, prefix).await;
}

// ===========================================================================
// 5. Parallel conditional-aggregation dashboard query against populated DB
// ===========================================================================

#[tokio::test]
async fn mysql_dashboard_parallel_conditional_aggregation() {
    let Some(url) = test_database_url("mysql_dashboard_parallel_conditional_aggregation") else {
        return;
    };
    let prefix = "t_mi_dash_";
    let (db_name, db, _tmp) = setup_bootstrapped_db(&url, prefix).await;
    let h = TestHarness::new_with_db(db.clone(), prefix, HashMap::new()).await;

    // Clear seeded rows so conditional-aggregation assertions are exact
    for tbl in [
        "news",
        "news_categories",
        "page_views",
        "visitor_log",
        "projects",
        "community_builders",
    ] {
        sqlx::query(&raw_sql(&db, &format!("DELETE FROM {{{tbl}}}")))
            .execute(db.pool())
            .await
            .unwrap();
    }

    // Seed 2 categories & 3 news items (2 published, 1 draft)
    sqlx::query(&raw_sql(
        &db,
        "INSERT INTO {news_categories} (id, name_en, name_fr, slug) VALUES \
         (1, 'News', 'Actus', 'news'), (2, 'Lore', 'Lore', 'lore')",
    ))
    .execute(db.pool())
    .await
    .unwrap();
    sqlx::query(&raw_sql(
        &db,
        "INSERT INTO {news} (category_id, slug, title_en, title_fr, content_en, content_fr, is_published) VALUES \
         (1, 'pub-1', 'Pub 1', 'Pub 1', '<p>1</p>', '<p>1</p>', 1), \
         (1, 'pub-2', 'Pub 2', 'Pub 2', '<p>2</p>', '<p>2</p>', 1), \
         (2, 'draft-1', 'Draft 1', 'Brouillon 1', '<p>3</p>', '<p>3</p>', 0)",
    ))
    .execute(db.pool())
    .await
    .unwrap();

    // Seed 2 KC users + 1 local user (on top of 1 seeded admin = 4 total)
    sqlx::query(&raw_sql(
        &db,
        "INSERT INTO {users} (kc_sub, email, username, is_admin) VALUES \
         ('kc-1', 'u1@example.com', 'kcuser1', 0), \
         ('kc-2', 'u2@example.com', 'kcuser2', 0), \
         (NULL, 'u3@example.com', 'localuser1', 0)",
    ))
    .execute(db.pool())
    .await
    .unwrap();

    // Seed page_views across today, -5d, -20d, and -40d (excluded from 30d window)
    let today = Utc::now().date_naive();
    let d_today = today.format("%Y-%m-%d").to_string();
    let d_5 = (today - ChronoDuration::days(5)).format("%Y-%m-%d").to_string();
    let d_20 = (today - ChronoDuration::days(20)).format("%Y-%m-%d").to_string();
    let d_40 = (today - ChronoDuration::days(40)).format("%Y-%m-%d").to_string();

    sqlx::query(&raw_sql(
        &db,
        "INSERT INTO {page_views} (page, date, views) VALUES \
         ('home', ?, 10), ('news', ?, 4), \
         ('home', ?, 20), ('home', ?, 7), ('news', ?, 99)",
    ))
    .bind(&d_today)
    .bind(&d_today)
    .bind(&d_5)
    .bind(&d_20)
    .bind(&d_40)
    .execute(db.pool())
    .await
    .unwrap();

    // Seed visitor_log with overlapping visitor IDs to verify COUNT(DISTINCT)
    sqlx::query(&raw_sql(
        &db,
        "INSERT INTO {visitor_log} (visitor_id, date) VALUES \
         ('v1', ?), ('v2', ?), \
         ('v1', ?), ('v3', ?), \
         ('v1', ?), ('v4', ?), ('v9', ?)",
    ))
    .bind(&d_today)
    .bind(&d_today)
    .bind(&d_5)
    .bind(&d_5)
    .bind(&d_20)
    .bind(&d_20)
    .bind(&d_40)
    .execute(db.pool())
    .await
    .unwrap();

    // Pending project & community builder
    sqlx::query(&raw_sql(
        &db,
        "INSERT INTO {projects} (title, url, is_approved, is_visible, submitted_by) \
         VALUES ('Pending Tool', 'https://example.org/p', 0, 1, 'bob')",
    ))
    .execute(db.pool())
    .await
    .unwrap();
    sqlx::query(&raw_sql(
        &db,
        "INSERT INTO {community_builders} (title, url, is_visible) \
         VALUES ('Hidden Builder', 'https://example.org/b', 0)",
    ))
    .execute(db.pool())
    .await
    .unwrap();

    let resp = h.admin_get("/api/v1/admin/dashboard").await;
    assert_eq!(resp.status(), StatusCode::OK);
    let body = read_json(resp).await;

    assert_eq!(body["canViewDashboard"], true);
    assert_eq!(body["counts"]["totalNews"], 3);
    assert_eq!(body["counts"]["publishedNews"], 2);
    assert_eq!(body["counts"]["newsCategories"], 2);
    assert_eq!(body["counts"]["totalUsers"], 4);
    assert_eq!(body["counts"]["kcUsers"], 2);
    assert_eq!(body["counts"]["adminUsers"], 1);

    assert_eq!(body["visits"]["viewsToday"], 14);
    assert_eq!(body["visits"]["views7d"], 34);
    assert_eq!(body["visits"]["views30d"], 41);
    assert_eq!(body["visits"]["uniqueToday"], 2);
    assert_eq!(body["visits"]["unique7d"], 3);
    assert_eq!(body["visits"]["unique30d"], 4);

    let top = body["topPages"].as_array().unwrap();
    assert_eq!(top[0]["page"], "home");
    assert_eq!(top[0]["total"], 37);
    assert_eq!(top[1]["page"], "news");
    assert_eq!(top[1]["total"], 4);

    let chart = body["chart"].as_array().unwrap();
    assert_eq!(chart.len(), 30);
    let today_pt = chart.iter().find(|p| p["date"] == d_today).unwrap();
    assert_eq!(today_pt["views"], 14);
    assert_eq!(today_pt["uniques"], 2);
    let d5_pt = chart.iter().find(|p| p["date"] == d_5).unwrap();
    assert_eq!(d5_pt["views"], 20);
    assert_eq!(d5_pt["uniques"], 2);

    assert_eq!(body["pending"]["news"].as_array().unwrap().len(), 1);
    assert_eq!(body["pending"]["news"][0]["title"], "Draft 1");
    assert_eq!(body["pending"]["projects"].as_array().unwrap().len(), 1);
    assert_eq!(body["pending"]["projects"][0]["title"], "Pending Tool");
    assert_eq!(body["pending"]["builders"].as_array().unwrap().len(), 1);
    assert_eq!(body["pending"]["builders"][0]["title"], "Hidden Builder");

    teardown_db(db, &db_name, prefix).await;
}

// ===========================================================================
// 6. Concurrent MySQL `{prefix}sessions` CAS writes prevent lost updates
// ===========================================================================

#[tokio::test]
async fn mysql_concurrent_session_writes_preserve_both_updates_via_cas() {
    let Some(url) =
        test_database_url("mysql_concurrent_session_writes_preserve_both_updates_via_cas")
    else {
        return;
    };
    let prefix = "t_mi_cas_";
    let (db_name, db, _tmp_root) = setup_bootstrapped_db(&url, prefix).await;
    let store = SessionStore::mysql(db.clone());
    let tok = SessionStore::generate_token();
    let now = unix_now();
    let exp = now + 3600;

    let mut initial = SessionData {
        user_id: Some(1),
        lang: Some("en".into()),
        ..Default::default()
    };
    initial.ensure_csrf_token();
    store.save(&tok, &initial, exp).await.unwrap();

    // Two concurrent requests load the exact same session version.
    let alteredcore_server::auth::session::SessionLoadOutcome::Found(loaded_a) =
        store.load_with_version(&tok, now).await
    else {
        panic!("expected initial session for writer A");
    };
    let alteredcore_server::auth::session::SessionLoadOutcome::Found(loaded_b) =
        store.load_with_version(&tok, now).await
    else {
        panic!("expected initial session for writer B");
    };
    assert_eq!(loaded_a.version, 1);
    assert_eq!(loaded_b.version, 1);

    let mut desired_a = loaded_a.data.clone();
    desired_a.lang = Some("fr".into());
    desired_a.rate_limits.insert("projects".into(), now);

    let mut desired_b = loaded_b.data.clone();
    desired_b.set_flash("Welcome back", "success");
    desired_b.rate_limits.insert("newsletter".into(), now + 1);

    // Run both CAS saves concurrently against real MySQL 8.0.
    let (res_a, res_b) = tokio::join!(
        store.save_cas(&tok, &loaded_a.data, &desired_a, Some(loaded_a.version), exp, now),
        store.save_cas(&tok, &loaded_b.data, &desired_b, Some(loaded_b.version), exp, now),
    );
    res_a.expect("writer A save_cas");
    res_b.expect("writer B save_cas");

    let alteredcore_server::auth::session::SessionLoadOutcome::Found(final_state) =
        store.load_with_version(&tok, now).await
    else {
        panic!("expected final merged session");
    };
    assert_eq!(final_state.version, 3, "both writes should have incremented version");
    assert_eq!(final_state.data.lang.as_deref(), Some("fr"), "writer A lang preserved");
    assert_eq!(
        final_state.data.flash.as_ref().map(|f| f.msg.as_str()),
        Some("Welcome back"),
        "writer B flash preserved"
    );
    assert_eq!(final_state.data.rate_limits.get("projects"), Some(&now));
    assert_eq!(final_state.data.rate_limits.get("newsletter"), Some(&(now + 1)));

    // Concurrent logout (delete) must NOT be resurrected by a racing CAS write.
    store.delete(&tok).await.unwrap();
    let mut stale_desired = final_state.data.clone();
    stale_desired.lang = Some("de".into());
    store
        .save_cas(
            &tok,
            &final_state.data,
            &stale_desired,
            Some(final_state.version),
            exp,
            now,
        )
        .await
        .expect("CAS after delete should no-op cleanly");
    assert!(matches!(
        store.load_with_version(&tok, now).await,
        alteredcore_server::auth::session::SessionLoadOutcome::NotFound
    ));

    teardown_db(db, &db_name, prefix).await;
}
