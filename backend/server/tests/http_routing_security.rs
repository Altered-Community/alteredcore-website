mod common;

use std::collections::HashMap;
use std::sync::Arc;

use axum::body::Body;
use axum::http::{Method, Request, StatusCode, header};
use serde_json::Value;
use tower::ServiceExt;

use alteredcore_server::auth::session::{SessionData, SessionStore, unix_now};
use alteredcore_server::build_router;
use alteredcore_server::config::AppConfig;
use alteredcore_server::db::settings::SettingsCache;
use alteredcore_server::search::SearchRuntime;
use alteredcore_server::state::HostState;
use common::{
    MINIMAL_INDEX_FIXTURE, TEST_ENC_KEY, body_string, make_state, wait_search_ready,
};

#[tokio::test]
async fn healthz_and_server_roles_gating() {
    // 1. All roles with Search warming up -> /live 200, /ready 503, /api/v2/* 503 + Retry-After: 2
    let warming_state = make_state(
        HashMap::from([("INDEX__RELOAD__API_KEY".into(), "secret-reload-key".into())]),
        HashMap::new(),
        SearchRuntime::warming_for_tests(Some("secret-reload-key")),
    );
    let app = build_router(Arc::clone(&warming_state));

    let live = app
        .clone()
        .oneshot(Request::get("/healthz/live").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(live.status(), StatusCode::OK);

    let ready = app
        .clone()
        .oneshot(Request::get("/healthz/ready").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(ready.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(ready.headers().get(header::RETRY_AFTER).unwrap(), "2");

    let search_warm = app
        .clone()
        .oneshot(
            Request::get("/api/v2/search")
                .header(header::ORIGIN, "https://example.com")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(search_warm.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(search_warm.headers().get(header::RETRY_AFTER).unwrap(), "2");
    assert_eq!(
        search_warm
            .headers()
            .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
            .and_then(|v| v.to_str().ok()),
        Some("*"),
        "embedded SearchApi /api/v2/* must apply permissive CorsLayer when HTTP__CORS_ALLOWED_ORIGINS defaults to '*'"
    );
    let body: Value = serde_json::from_str(&body_string(search_warm).await).unwrap();
    assert_eq!(body["error"], "index_warming_up");

    // /internal/reload enforces auth before returning 503 while warming
    let bad_reload = app
        .clone()
        .oneshot(
            Request::post("/internal/reload")
                .header("x-api-key", "wrong")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(bad_reload.status(), StatusCode::UNAUTHORIZED);

    let warm_reload = app
        .clone()
        .oneshot(
            Request::post("/internal/reload")
                .header("x-api-key", "secret-reload-key")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(warm_reload.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(warm_reload.headers().get(header::RETRY_AFTER).unwrap(), "2");

    // 2. Real async background warmup via SearchRuntime::start (uniques_http_api::SearchRuntime)
    let bg_cfg = AppConfig::from_map(&HashMap::from([
        ("ENCRYPTION_KEY".into(), TEST_ENC_KEY.into()),
        ("SERVER_ROLES".into(), "all".into()),
    ]))
    .expect("valid bg search config");
    let bg_settings = uniques_http_api::Settings {
        index: uniques_http_api::IndexSettings {
            source: uniques_http_api::IndexSourceKind::Disk,
            path: Some(MINIMAL_INDEX_FIXTURE.into()),
            reload: uniques_http_api::ReloadSettings {
                enabled: false,
                interval_secs: None,
                api_key: Some("secret-reload-key".into()),
            },
            ..uniques_http_api::IndexSettings::default()
        },
        ..uniques_http_api::Settings::default()
    };
    let bg_search = SearchRuntime::start(bg_settings).expect("init embedded SearchRuntime");
    let bg_state = HostState::for_tests(
        bg_cfg,
        SettingsCache::from_in_memory(HashMap::new()),
        bg_search,
    );
    let bg_app = build_router(Arc::clone(&bg_state));

    // Wait up to 5s for background warmup task to finish installing minimal_index snapshot
    wait_search_ready(&bg_state.search).await;

    // With roles.web=true and no MySQL pool configured, /healthz/ready must fail closed (503)
    // even once embedded SearchApi is ready.
    let ready2 = bg_app
        .clone()
        .oneshot(Request::get("/healthz/ready").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(ready2.status(), StatusCode::SERVICE_UNAVAILABLE);
    let ready2_body: Value = serde_json::from_str(&body_string(ready2).await).unwrap();
    assert_eq!(ready2_body["db"], "unconfigured");
    assert_eq!(ready2_body["search"], "ok");

    // Real embedded /api/v2/card/:ref + /api/v2/search + /internal/reload
    let card_resp = bg_app
        .clone()
        .oneshot(
            Request::get("/api/v2/card/ALT_TEST_B_AX_04_U_1")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(card_resp.status(), StatusCode::OK);
    // HTML-only security headers must be scoped away from /api/v2/* JSON responses.
    assert_eq!(
        card_resp.headers().get(header::X_CONTENT_TYPE_OPTIONS).unwrap(),
        "nosniff"
    );
    assert!(!card_resp.headers().contains_key("content-security-policy-report-only"));
    assert!(!card_resp.headers().contains_key(header::X_FRAME_OPTIONS));
    assert!(!card_resp.headers().contains_key("permissions-policy"));
    let card_json: Value = serde_json::from_str(&body_string(card_resp).await).unwrap();
    assert_eq!(card_json["reference"], "ALT_TEST_B_AX_04_U_1");

    let search_ok = bg_app
        .clone()
        .oneshot(Request::get("/api/v2/search").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(search_ok.status(), StatusCode::OK);

    let ok_reload = bg_app
        .oneshot(
            Request::post("/internal/reload")
                .header("x-api-key", "secret-reload-key")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(ok_reload.status(), StatusCode::OK);

    // Direct zero-HTTP in-process QuerySnapshot lookup works cleanly
    let snap = bg_state.search.snapshot().expect("snapshot installed");
    let direct_card = snap
        .card_by_reference("ALT_TEST_B_AX_04_U_1", false)
        .expect("direct lookup succeeds");
    assert_eq!(direct_card.reference, "ALT_TEST_B_AX_04_U_1");

    // 3. SERVER_ROLES=web disables /api/v2/* and /internal/reload; without DB /ready is 503
    let web_only = make_state(
        HashMap::from([("SERVER_ROLES".into(), "web".into())]),
        HashMap::new(),
        SearchRuntime::disabled(),
    );
    let web_app = build_router(web_only);
    let no_search = web_app
        .clone()
        .oneshot(Request::get("/api/v2/search").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(no_search.status(), StatusCode::NOT_FOUND);
    let ready_web = web_app
        .oneshot(Request::get("/healthz/ready").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(ready_web.status(), StatusCode::SERVICE_UNAVAILABLE);
    let ready_web_body: Value = serde_json::from_str(&body_string(ready_web).await).unwrap();
    assert_eq!(ready_web_body["db"], "unconfigured");
    assert_eq!(ready_web_body["search"], "disabled");

    // 4. SERVER_ROLES=search serves /api/v2/*, disables web routes, and skips web-only subsystems
    let search_only = make_state(
        HashMap::from([("SERVER_ROLES".into(), "search".into())]),
        HashMap::new(),
        SearchRuntime::from_snapshot_for_tests((*snap).clone(), None),
    );
    assert!(search_only.features.is_none());
    assert!(search_only.events.is_none());
    assert!(search_only.deck_image_cache.is_none());
    let search_app = build_router(search_only);
    let ready_search = search_app
        .clone()
        .oneshot(Request::get("/healthz/ready").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(ready_search.status(), StatusCode::OK);
    let search_only_card = search_app
        .clone()
        .oneshot(
            Request::get("/api/v2/card/ALT_TEST_B_AX_04_U_1")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(search_only_card.status(), StatusCode::OK);
    let no_web = search_app
        .oneshot(Request::get("/pages/news").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(no_web.status(), StatusCode::NOT_FOUND);

    // 5. BASE_URL nesting keeps /api/v2/* and /internal/reload mounted at root
    let base_search_cfg = AppConfig::from_map(&HashMap::from([
        ("SERVER_ROLES".into(), "search".into()),
        ("BASE_URL".into(), "/altered".into()),
    ]))
    .expect("valid base_url search cfg");
    let base_search_state = HostState::for_tests(
        base_search_cfg,
        SettingsCache::from_in_memory(HashMap::new()),
        SearchRuntime::from_snapshot_for_tests((*snap).clone(), Some("k")),
    );
    let base_app = build_router(base_search_state);
    let root_v2 = base_app
        .clone()
        .oneshot(
            Request::get("/api/v2/card/ALT_TEST_B_AX_04_U_1")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(root_v2.status(), StatusCode::OK);
    let prefixed_v2 = base_app
        .oneshot(
            Request::get("/altered/api/v2/card/ALT_TEST_B_AX_04_U_1")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(prefixed_v2.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn security_headers_and_hsts_behavior() {
    let state = make_state(
        HashMap::from([("TRUSTED_PROXIES".into(), "10.0.0.0/8".into())]),
        HashMap::new(),
        SearchRuntime::disabled(),
    );
    let app = build_router(state);

    // Plain HTTP: security headers present, no HSTS
    let resp = app
        .clone()
        .oneshot(Request::get("/healthz/live").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(
        resp.headers().get(header::X_CONTENT_TYPE_OPTIONS).unwrap(),
        "nosniff"
    );
    assert_eq!(
        resp.headers().get(header::X_FRAME_OPTIONS).unwrap(),
        "SAMEORIGIN"
    );
    assert_eq!(
        resp.headers().get(header::REFERRER_POLICY).unwrap(),
        "strict-origin-when-cross-origin"
    );
    assert!(resp.headers().contains_key("content-security-policy-report-only"));
    assert!(resp.headers().contains_key("permissions-policy"));
    assert!(!resp.headers().contains_key(header::STRICT_TRANSPORT_SECURITY));

    // FORCE_HTTPS -> HSTS emitted
    let https_state = make_state(
        HashMap::from([("FORCE_HTTPS".into(), "1".into())]),
        HashMap::new(),
        SearchRuntime::disabled(),
    );
    let https_app = build_router(https_state);
    let https_resp = https_app
        .oneshot(Request::get("/healthz/live").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(
        https_resp
            .headers()
            .get(header::STRICT_TRANSPORT_SECURITY)
            .unwrap(),
        "max-age=31536000; includeSubDomains"
    );
}

#[tokio::test]
async fn spa_shell_seo_status_codes_redirects_and_maintenance() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(dir.path().join("frontend/dist")).unwrap();
    std::fs::create_dir_all(dir.path().join("design-system/tokens")).unwrap();
    std::fs::create_dir_all(dir.path().join("design-system/css/components")).unwrap();
    std::fs::write(
        dir.path().join("design-system/tokens/tokens.css"),
        ":root {\n  --ac-header-bg: #1a6fd9;\n  --ac-color-bg-app: #f0f6ff;\n}\n",
    )
    .unwrap();
    std::fs::write(
        dir.path().join("frontend/dist/app-manifest.json"),
        r#"{"version":2,"base":"browser/","js":["main-TEST1234.js"],"css":["app.css?v=1"],"preload":{"*":["chunk-AAAA1111.js"]}}"#,
    )
    .unwrap();

    let state = make_state(
        HashMap::from([
            (
                "AC_STATIC_DIR".into(),
                dir.path().to_string_lossy().into_owned(),
            ),
            ("SITE_URL".into(), "https://altered.re".into()),
            ("CDN_URL".into(), "https://cdn.alteredcore.org".into()),
        ]),
        HashMap::from([("features_disabled".into(), r#"["events"]"#.into())]),
        SearchRuntime::disabled(),
    );
    let app = build_router(Arc::clone(&state));

    // 1. Home page: 200, canonical, hreflang, modulepreload, #ac-bootstrap, anti-FOUC
    let home = app
        .clone()
        .oneshot(Request::get("/").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(home.status(), StatusCode::OK);
    assert_eq!(
        home.headers().get(header::CACHE_CONTROL).unwrap(),
        "private, no-store, max-age=0"
    );
    let html = body_string(home).await;
    assert!(html.contains("<ac-root></ac-root>"));
    assert!(html.contains(r#"<link rel="canonical"  href="https://altered.re/">"#));
    assert!(html.contains(r#"<link rel="alternate"  hreflang="fr""#));
    assert!(
        html.contains(r#"<link rel="modulepreload" href="/frontend/dist/browser/chunk-AAAA1111.js">"#)
    );
    assert!(
        html.contains(r#"<script type="module" src="/frontend/dist/browser/main-TEST1234.js"></script>"#)
    );
    assert!(html.contains(r#"id="ac-bootstrap""#));
    assert!(html.contains("data-density"));
    assert!(html.contains("acTheme"));

    // 2. Card detail route: OG article + unique artwork image
    let card = app
        .clone()
        .oneshot(
            Request::get("/pages/card?ref=ALT_CORE_B_AX_01_U_42")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(card.status(), StatusCode::OK);
    let card_html = body_string(card).await;
    assert!(card_html.contains(r#"property="og:type"        content="article""#));
    assert!(card_html.contains(
        r#"property="og:image"       content="https://cdn.alteredcore.org/cards/assets/CORE/ALT_CORE_B_AX_01_U.webp""#
    ));

    // 3. Disabled feature returns 404 + X-Robots-Tag: noindex, nofollow + no canonical
    let disabled = app
        .clone()
        .oneshot(Request::get("/pages/events").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(disabled.status(), StatusCode::NOT_FOUND);
    assert_eq!(
        disabled.headers().get("x-robots-tag").unwrap(),
        "noindex, nofollow"
    );
    let disabled_html = body_string(disabled).await;
    assert!(!disabled_html.contains(r#"rel="canonical""#));

    // 3b. Legacy raw_php admin-only page returns 404 + noindex (never 200 SPA shell)
    let raw_bga = app
        .clone()
        .oneshot(
            Request::get("/pages/re-bga-json-download")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(raw_bga.status(), StatusCode::NOT_FOUND);
    assert_eq!(
        raw_bga.headers().get("x-robots-tag").unwrap(),
        "noindex, nofollow"
    );

    // 3c. Feature API write without CSRF rejects with 403 csrf before auth 401
    let no_csrf_fav = app
        .clone()
        .oneshot(
            Request::post("/api/cards/favorites-toggle")
                .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded")
                .body(Body::from("card_ref=x"))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(no_csrf_fav.status(), StatusCode::FORBIDDEN);

    // 4. Legacy 301 redirects
    let tr_card = app
        .clone()
        .oneshot(
            Request::get("/pages/tr-card.php?ref=ALT_CORE_B_AX_01_C&card_lang=fr")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(tr_card.status(), StatusCode::MOVED_PERMANENTLY);
    assert_eq!(
        tr_card.headers().get(header::LOCATION).unwrap(),
        "/pages/card?ref=ALT_CORE_B_AX_01_C&card_lang=fr"
    );

    let php_slug = app
        .clone()
        .oneshot(
            Request::get("/pages/news.php?cat=lore")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(php_slug.status(), StatusCode::MOVED_PERMANENTLY);
    assert_eq!(
        php_slug.headers().get(header::LOCATION).unwrap(),
        "/pages/news?cat=lore"
    );

    // 5. Admin SPA route: unauthenticated guests get 302 to login; authenticated admins get 200 + noindex
    let guest_admin = app
        .clone()
        .oneshot(Request::get("/admin/dashboard").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(guest_admin.status(), StatusCode::FOUND);
    assert_eq!(
        guest_admin.headers().get(header::LOCATION).unwrap(),
        "/pages/login?redirect=%2Fadmin%2Fdashboard"
    );

    let admin_tok = SessionStore::generate_token();
    let mut admin_sess = SessionData {
        user_id: Some(1),
        admin_logged_in: true,
        admin_logged_in_at: unix_now(),
        admin_username: Some("admin".into()),
        ..Default::default()
    };
    admin_sess.ensure_csrf_token();
    state
        .sessions
        .save(&admin_tok, &admin_sess, unix_now() + 3600)
        .await
        .unwrap();
    let cookie_name = state.config.session_cookie_name();

    let admin_page = app
        .clone()
        .oneshot(
            Request::get("/admin/dashboard")
                .header(header::COOKIE, format!("{cookie_name}={admin_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(admin_page.status(), StatusCode::OK);
    assert_eq!(
        admin_page.headers().get("x-robots-tag").unwrap(),
        "noindex, nofollow"
    );

    // 6. Maintenance mode -> 503 + Retry-After: 3600, bypassed on /pages/login
    state
        .settings
        .set("maintenance_enabled", Some("1"))
        .await
        .unwrap();
    let maint = app
        .clone()
        .oneshot(Request::get("/pages/news").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(maint.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(maint.headers().get(header::RETRY_AFTER).unwrap(), "3600");

    let login_bypass = app
        .clone()
        .oneshot(Request::get("/pages/login").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(login_bypass.status(), StatusCode::OK);

    // Feature API router enforces 503 + Retry-After: 3600 during maintenance for guests
    // (before feature/method/CSRF checks, matching includes/_api_router.php:44-52)
    let maint_feat_api = app
        .clone()
        .oneshot(
            Request::post("/api/cards/favorites-toggle")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(maint_feat_api.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(
        maint_feat_api.headers().get(header::RETRY_AFTER).unwrap(),
        "3600"
    );

    // Browser POST-redirect-GET to /auth/local-login emits 302 Found (never 307)
    let prg_login = app
        .oneshot(
            Request::post("/auth/local-login")
                .header(header::ACCEPT, "text/html")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(prg_login.status(), StatusCode::FOUND);
    assert_eq!(
        prg_login.headers().get(header::LOCATION).unwrap(),
        "/pages/login"
    );
}

#[tokio::test]
async fn pwa_endpoints_and_rss_feed() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(dir.path().join("design-system/tokens")).unwrap();
    std::fs::write(
        dir.path().join("design-system/tokens/tokens.css"),
        ":root {\n  --ac-header-bg: #1a6fd9;\n  --ac-color-bg-app: #f0f6ff;\n}\n",
    )
    .unwrap();

    // Without SITE_URL -> RSS emits Vary: Host
    let state_no_site = make_state(
        HashMap::from([(
            "AC_STATIC_DIR".into(),
            dir.path().to_string_lossy().into_owned(),
        )]),
        HashMap::new(),
        SearchRuntime::disabled(),
    );
    let app = build_router(state_no_site);

    let sw = app
        .clone()
        .oneshot(Request::get("/sw.js").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(sw.status(), StatusCode::OK);
    assert!(
        sw.headers()
            .get(header::CONTENT_TYPE)
            .unwrap()
            .to_str()
            .unwrap()
            .contains("javascript")
    );
    assert_eq!(sw.headers().get(header::CACHE_CONTROL).unwrap(), "no-cache");

    let offline = app
        .clone()
        .oneshot(Request::get("/offline").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(offline.status(), StatusCode::OK);
    assert_eq!(offline.headers().get("x-robots-tag").unwrap(), "noindex");
    assert!(!offline.headers().contains_key(header::SET_COOKIE));

    let manifest = app
        .clone()
        .oneshot(
            Request::get("/assets/favicon/manifest.php?lang=fr")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(manifest.status(), StatusCode::OK);
    assert_eq!(
        manifest.headers().get(header::CONTENT_TYPE).unwrap(),
        "application/manifest+json"
    );
    let m_json: Value = serde_json::from_str(&body_string(manifest).await).unwrap();
    assert_eq!(m_json["lang"], "fr");
    assert_eq!(m_json["theme_color"], "#1a6fd9");
    assert_eq!(m_json["background_color"], "#f0f6ff");

    let rss = app
        .oneshot(
            Request::get("/pages/rss?lang=en")
                .header(header::HOST, "altered.re")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(rss.status(), StatusCode::OK);
    assert_eq!(rss.headers().get(header::VARY).unwrap(), "Host");
    assert!(
        rss.headers()
            .get(header::CONTENT_TYPE)
            .unwrap()
            .to_str()
            .unwrap()
            .contains("application/rss+xml")
    );
    let xml = body_string(rss).await;
    assert!(xml.contains("<rss version=\"2.0\""));
    assert!(xml.contains("<link>http://altered.re</link>"));
}

#[tokio::test]
async fn static_files_cache_control_and_security_denials() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(dir.path().join("design-system/fonts")).unwrap();
    std::fs::create_dir_all(dir.path().join("frontend/dist/browser")).unwrap();
    std::fs::create_dir_all(dir.path().join("css")).unwrap();
    std::fs::create_dir_all(dir.path().join("uploads")).unwrap();
    std::fs::write(
        dir.path().join("design-system/fonts/test.woff2"),
        b"fontdata",
    )
    .unwrap();
    std::fs::write(dir.path().join("css/style.css"), b"body{}").unwrap();
    std::fs::write(
        dir.path().join("frontend/dist/browser/main-ABCD1234.js"),
        b"console.log(1);",
    )
    .unwrap();
    std::fs::write(dir.path().join("uploads/.env"), b"SECRET=1").unwrap();
    std::fs::write(dir.path().join("uploads/shell.php"), b"<?php echo 1;").unwrap();

    let state = make_state(
        HashMap::from([(
            "AC_STATIC_DIR".into(),
            dir.path().to_string_lossy().into_owned(),
        )]),
        HashMap::new(),
        SearchRuntime::disabled(),
    );
    let app = build_router(state);

    let font = app
        .clone()
        .oneshot(
            Request::get("/design-system/fonts/test.woff2")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(font.status(), StatusCode::OK);
    assert_eq!(
        font.headers().get(header::CACHE_CONTROL).unwrap(),
        "public, max-age=2592000"
    );

    let css = app
        .clone()
        .oneshot(
            Request::get("/css/style.css?v=12345")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(css.status(), StatusCode::OK);
    assert_eq!(
        css.headers().get(header::CACHE_CONTROL).unwrap(),
        "public, max-age=604800"
    );

    let angular_js = app
        .clone()
        .oneshot(
            Request::get("/frontend/dist/browser/main-ABCD1234.js")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(angular_js.status(), StatusCode::OK);
    assert_eq!(
        angular_js.headers().get(header::CACHE_CONTROL).unwrap(),
        "public, max-age=31536000, immutable"
    );

    let dotfile = app
        .clone()
        .oneshot(Request::get("/uploads/.env").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(dotfile.status(), StatusCode::NOT_FOUND);

    let php = app
        .clone()
        .oneshot(
            Request::get("/uploads/shell.php")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(php.status(), StatusCode::NOT_FOUND);

    // Distinct AC_SITE_ROOT vs AC_STATIC_DIR (matching production Docker `/app` vs `/app/static`)
    let site_root = tempfile::tempdir().unwrap();
    let static_dir = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(site_root.path().join("features/ownership/assets/boosters")).unwrap();
    std::fs::write(
        site_root
            .path()
            .join("features/ownership/assets/boosters/core.webp"),
        b"RIFF\x00\x00\x00\x00WEBP",
    )
    .unwrap();
    std::fs::write(
        site_root.path().join("features/ownership/assets/secret.json"),
        b"{}",
    )
    .unwrap();
    std::fs::create_dir_all(static_dir.path().join("docker/stack")).unwrap();
    std::fs::write(
        static_dir.path().join("docker/stack/reunion-logo.png"),
        b"\x89PNG\r\n\x1a\n",
    )
    .unwrap();
    std::fs::write(
        static_dir.path().join("docker/stack/players-realm.json"),
        b"{\"realm\":\"players\"}",
    )
    .unwrap();

    let split_state = make_state(
        HashMap::from([
            (
                "AC_SITE_ROOT".into(),
                site_root.path().to_string_lossy().into_owned(),
            ),
            (
                "AC_STATIC_DIR".into(),
                static_dir.path().to_string_lossy().into_owned(),
            ),
        ]),
        HashMap::new(),
        SearchRuntime::disabled(),
    );
    let split_app = build_router(split_state);

    let booster = split_app
        .clone()
        .oneshot(
            Request::get("/features/ownership/assets/boosters/core.webp")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(booster.status(), StatusCode::OK);
    assert_eq!(
        booster.headers().get(header::CONTENT_TYPE).unwrap(),
        "image/webp"
    );

    let booster_trav = split_app
        .clone()
        .oneshot(
            Request::get("/features/ownership/assets/boosters/..%2Fsecret.json")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(booster_trav.status(), StatusCode::NOT_FOUND);

    let logo = split_app
        .clone()
        .oneshot(
            Request::get("/docker/stack/reunion-logo.png")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(logo.status(), StatusCode::OK);
    assert_eq!(
        logo.headers().get(header::CONTENT_TYPE).unwrap(),
        "image/png"
    );

    let realm = split_app
        .oneshot(
            Request::get("/docker/stack/players-realm.json")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(realm.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn cors_only_on_embedded_api_v2_and_respects_allowlist() {
    let cfg = AppConfig::from_map(&HashMap::from([
        ("ENCRYPTION_KEY".into(), TEST_ENC_KEY.into()),
        ("SERVER_ROLES".into(), "all".into()),
    ]))
    .expect("valid cfg");
    let settings = uniques_http_api::Settings {
        http: uniques_http_api::HttpSettings {
            cors_allowed_origins: vec!["https://allowed.example".into()],
        },
        index: uniques_http_api::IndexSettings {
            source: uniques_http_api::IndexSourceKind::Disk,
            path: Some(MINIMAL_INDEX_FIXTURE.into()),
            reload: uniques_http_api::ReloadSettings {
                enabled: false,
                interval_secs: None,
                api_key: Some("secret-reload-key".into()),
            },
            ..uniques_http_api::IndexSettings::default()
        },
        ..uniques_http_api::Settings::default()
    };
    let search = SearchRuntime::start(settings).expect("init search");
    let state = HostState::for_tests(cfg, SettingsCache::from_in_memory(HashMap::new()), search);
    let app = build_router(state);

    // /api/v2/* allows configured origin
    let v2_ok = app
        .clone()
        .oneshot(
            Request::get("/api/v2/search")
                .header(header::ORIGIN, "https://allowed.example")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(
        v2_ok
            .headers()
            .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
            .and_then(|v| v.to_str().ok()),
        Some("https://allowed.example")
    );

    // /api/v2/* omits ACAO for disallowed origin
    let v2_deny = app
        .clone()
        .oneshot(
            Request::get("/api/v2/search")
                .header(header::ORIGIN, "https://evil.example")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert!(
        v2_deny
            .headers()
            .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
            .is_none()
    );

    // /api/v1/*, /auth/*, and /internal/reload must NEVER emit CORS headers
    for (method, uri) in [
        (Method::GET, "/api/v1/site/home"),
        (Method::GET, "/auth/local-login"),
        (Method::POST, "/internal/reload"),
    ] {
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(method)
                    .uri(uri)
                    .header(header::ORIGIN, "https://allowed.example")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert!(
            resp.headers()
                .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
                .is_none(),
            "{uri} must not emit Access-Control-Allow-Origin"
        );
    }
}
