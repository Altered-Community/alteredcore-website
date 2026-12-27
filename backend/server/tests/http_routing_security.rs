mod common;

use std::collections::HashMap;
use std::sync::Arc;

use axum::body::Body;
use axum::http::{Method, Request, StatusCode, header};
use serde_json::Value;
use tower::ServiceExt;

use alteredcore_server::auth::session::{SessionData, SessionStore, unix_now};
use alteredcore_server::build_router;
use common::{body_string, make_state};

#[tokio::test]
async fn health_probes_depend_on_the_database_only() {
    for base_url in ["", "/altered"] {
        let state = make_state(
            HashMap::from([("BASE_URL".into(), base_url.into())]),
            HashMap::new(),
        );
        let app = build_router(state);
        let get = |uri: &'static str| {
            let app = app.clone();
            async move {
                app.oneshot(Request::get(uri).body(Body::empty()).unwrap())
                    .await
                    .unwrap()
            }
        };

        assert_eq!(get("/healthz/live").await.status(), StatusCode::OK);

        // No MySQL pool is configured.
        let ready = get("/healthz/ready").await;
        assert_eq!(ready.status(), StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(ready.headers().get(header::RETRY_AFTER).unwrap(), "2");
        let body: Value = serde_json::from_str(&body_string(ready).await).unwrap();
        assert_eq!(
            body,
            serde_json::json!({ "status": "not_ready", "db": "unconfigured" })
        );
    }
}

#[tokio::test]
async fn security_headers_and_hsts_behavior() {
    let state = make_state(
        HashMap::from([("TRUSTED_PROXIES".into(), "10.0.0.0/8".into())]),
        HashMap::new(),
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
async fn site_api_and_auth_never_emit_cors_headers() {
    let app = build_router(make_state(HashMap::new(), HashMap::new()));
    for (method, uri) in [
        (Method::GET, "/api/v1/site/home"),
        (Method::GET, "/auth/local-login"),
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

#[tokio::test]
async fn legacy_rules_assets_redirect_301_and_blocks_traversal() {
    let state = make_state(HashMap::new(), HashMap::new());
    let app = build_router(state);

    let ok_resp = app
        .clone()
        .oneshot(
            Request::get("/plugins/rules/assets/style.css")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(ok_resp.status(), StatusCode::MOVED_PERMANENTLY);
    assert_eq!(
        ok_resp.headers().get(header::LOCATION).and_then(|v| v.to_str().ok()),
        Some("/assets/rules/style.css")
    );

    let bad_resp = app
        .oneshot(
            Request::get("/plugins/rules/assets/..%2F..%2Fetc/passwd")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(bad_resp.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn spa_html_links_webmanifest_not_manifest_php() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(dir.path().join("frontend/dist/browser")).unwrap();
    std::fs::write(
        dir.path().join("frontend/dist/browser/index.html"),
        "<!doctype html><html><head><title>App</title></head><body><app-root></app-root></body></html>",
    )
    .unwrap();

    let state = make_state(
        HashMap::from([(
            "AC_STATIC_DIR".into(),
            dir.path().to_string_lossy().into_owned(),
        )]),
        HashMap::new(),
    );
    let app = build_router(state);
    let resp = app
        .oneshot(Request::get("/?lang=fr").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let html = body_string(resp).await;
    assert!(
        html.contains("/manifest.webmanifest?lang=fr"),
        "SSR HTML must reference /manifest.webmanifest"
    );
    assert!(
        !html.contains("manifest.php"),
        "SSR HTML must not contain legacy manifest.php links"
    );
}

#[tokio::test]
async fn decks_redirects_and_unmatched_routes_serve_html_or_json_404() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(dir.path().join("frontend/dist")).unwrap();
    std::fs::write(
        dir.path().join("frontend/dist/app-manifest.json"),
        r#"{"version":2,"base":"browser/","js":["main-TEST1234.js"],"css":["app.css?v=1"]}"#,
    )
    .unwrap();

    let state = make_state(
        HashMap::from([(
            "AC_STATIC_DIR".into(),
            dir.path().to_string_lossy().into_owned(),
        )]),
        HashMap::new(),
    );
    let app = build_router(state);

    // 1. /decks and /decks/ redirect to /pages/decks, preserving query string
    for (uri, expected_location) in [
        ("/decks", "/pages/decks"),
        ("/decks/", "/pages/decks"),
        (
            "/decks?tab=community&faction=AX",
            "/pages/decks?tab=community&faction=AX",
        ),
        ("/decks/?sort=recent", "/pages/decks?sort=recent"),
    ] {
        let resp = app
            .clone()
            .oneshot(Request::get(uri).body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::FOUND, "{uri}");
        assert_eq!(
            resp.headers()
                .get(header::LOCATION)
                .and_then(|v| v.to_str().ok()),
            Some(expected_location),
            "{uri}"
        );
    }

    // 2. Unmatched browser path serves the SPA HTML shell with HTTP 404 + text/html (no 0-byte download)
    let unmatched = app
        .clone()
        .oneshot(
            Request::get("/nonexistent-route-test")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(unmatched.status(), StatusCode::NOT_FOUND);
    let ct = unmatched
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    assert!(
        ct.starts_with("text/html"),
        "expected text/html Content-Type on unmatched browser route, got {ct:?}"
    );
    assert_eq!(
        unmatched.headers().get("x-robots-tag").unwrap(),
        "noindex, nofollow"
    );
    let html = body_string(unmatched).await;
    assert!(html.contains("<ac-root></ac-root>"));
    assert!(!html.contains(r#"rel="canonical""#));

    // 3. Unmatched API / PAPI / Auth routes stay JSON 404 (never SPA HTML)
    for (uri, expected_error) in [
        ("/api/v1/does-not-exist", None),
        ("/api/v1/does/not/exist", Some("not_found")),
        ("/papi/does-not-exist", Some("not_found")),
        ("/auth/does-not-exist", Some("not_found")),
    ] {
        let resp = app
            .clone()
            .oneshot(Request::get(uri).body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::NOT_FOUND, "{uri}");
        let api_ct = resp
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        assert!(
            api_ct.contains("application/json"),
            "expected application/json on {uri}, got {api_ct:?}"
        );
        let payload: Value = serde_json::from_str(&body_string(resp).await).unwrap();
        if let Some(expected) = expected_error {
            assert_eq!(payload["error"], expected, "{uri}");
        } else {
            assert!(
                payload["error"].as_str().is_some_and(|s| !s.is_empty()),
                "expected JSON error message on {uri}, got {payload}"
            );
        }
    }

    // 4. Non-GET/HEAD unmatched browser path returns text/plain 404 (with Content-Type)
    let post_unmatched = app
        .clone()
        .oneshot(
            Request::post("/nonexistent-route-test")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(post_unmatched.status(), StatusCode::NOT_FOUND);
    assert_eq!(
        post_unmatched
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok()),
        Some("text/plain; charset=utf-8")
    );

    // 5. BASE_URL prefix respected on /decks redirect
    let sub_state = make_state(
        HashMap::from([("BASE_URL".into(), "/sub".into())]),
        HashMap::new(),
    );
    let sub_app = build_router(sub_state);
    let sub_decks = sub_app
        .oneshot(
            Request::get("/sub/decks?tab=mine")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(sub_decks.status(), StatusCode::FOUND);
    assert_eq!(
        sub_decks
            .headers()
            .get(header::LOCATION)
            .and_then(|v| v.to_str().ok()),
        Some("/sub/pages/decks?tab=mine")
    );
}

#[tokio::test]
async fn spa_shell_i18n_ui_lang_fallback_and_case_insensitive_query_lang() {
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
        r#"{"version":2,"base":"browser/","js":["main-TEST1234.js"],"css":["app.css?v=1"],"preload":{}}"#,
    )
    .unwrap();

    let state = make_state(
        HashMap::from([
            (
                "AC_STATIC_DIR".into(),
                dir.path().to_string_lossy().into_owned(),
            ),
            ("SITE_URL".into(), "https://altered.re".into()),
        ]),
        HashMap::from([
            (
                "meta_description_en".into(),
                "Configured EN meta description".into(),
            ),
            (
                "cookie_consent_en".into(),
                "Configured EN cookie consent".into(),
            ),
        ]),
    );
    let app = build_router(state);

    // Non-FR languages (es, it, de) fall back to configured EN meta_description & cookie_consent via ui_lang
    for lang in ["es", "it", "de"] {
        let resp = app
            .clone()
            .oneshot(
                Request::get(format!("/?lang={lang}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK, "lang={lang}");
        let html = body_string(resp).await;
        assert!(
            html.contains(&format!(r#"<html lang="{lang}""#)),
            "expected html lang={lang}"
        );
        assert!(
            html.contains(r#"content="Configured EN meta description""#),
            "expected EN meta_description fallback for lang={lang}"
        );
        assert!(
            html.contains("Configured EN cookie consent"),
            "expected EN cookie_consent fallback for lang={lang}"
        );
    }

    // Uppercase ?lang=FR is honored case-insensitively on SSR entry
    let upper_fr = app
        .clone()
        .oneshot(
            Request::get("/?lang=FR")
                .header(header::ACCEPT_LANGUAGE, "en-US,en;q=0.9")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(upper_fr.status(), StatusCode::OK);
    let upper_html = body_string(upper_fr).await;
    assert!(upper_html.contains(r#"<html lang="fr""#));
}

#[tokio::test]
async fn robots_txt_and_sitemap_xml_serve_public_crawler_routes() {
    let state = make_state(
        HashMap::from([("SITE_URL".into(), "https://altered.re".into())]),
        HashMap::from([
            ("features_disabled".into(), r#"["events"]"#.into()),
            ("plugin_pages_hidden".into(), r#"["deck-vote"]"#.into()),
        ]),
    );
    let app = build_router(state);

    // 1. /robots.txt
    let robots = app
        .clone()
        .oneshot(Request::get("/robots.txt").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(robots.status(), StatusCode::OK);
    assert_eq!(
        robots.headers().get(header::CONTENT_TYPE).unwrap(),
        "text/plain; charset=UTF-8"
    );
    assert!(robots.headers().get("x-robots-tag").is_none());
    let robots_body = body_string(robots).await;
    assert!(robots_body.contains("User-agent: *"));
    assert!(robots_body.contains("Disallow: /admin/"));
    assert!(robots_body.contains("Disallow: /api/v1/admin/"));
    assert!(robots_body.contains("Sitemap: https://altered.re/sitemap.xml"));
    assert!(!robots_body.contains("localhost"));

    // 2. /sitemap.xml
    let sitemap = app
        .clone()
        .oneshot(Request::get("/sitemap.xml").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(sitemap.status(), StatusCode::OK);
    assert_eq!(
        sitemap.headers().get(header::CONTENT_TYPE).unwrap(),
        "application/xml; charset=UTF-8"
    );
    assert!(sitemap.headers().get("x-robots-tag").is_none());
    let xml = body_string(sitemap).await;
    assert!(xml.starts_with("<?xml version=\"1.0\" encoding=\"UTF-8\"?>"));
    assert!(xml.contains("<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">"));
    assert!(xml.contains("<loc>https://altered.re/</loc>"));
    assert!(xml.contains("<loc>https://altered.re/pages/news</loc>"));
    assert!(xml.contains("<loc>https://altered.re/pages/cards</loc>"));
    assert!(xml.contains("<loc>https://altered.re/pages/decks</loc>"));
    assert!(xml.contains("<loc>https://altered.re/pages/rules</loc>"));
    // Disabled / hidden / admin / auth / private pages must not be listed
    assert!(!xml.contains("/pages/events"));
    assert!(!xml.contains("/pages/deck-vote"));
    assert!(!xml.contains("/pages/re-bga-json-download"));
    assert!(!xml.contains("/pages/login"));
    assert!(!xml.contains("/pages/account"));
    assert!(!xml.contains("/pages/ownership"));
    assert!(!xml.contains("/pages/collection"));
    assert!(!xml.contains("/admin"));
    assert!(!xml.contains("localhost"));

    // 3. Without SITE_URL, Vary: Host is emitted and Host header is honored
    let dynamic_state = make_state(HashMap::new(), HashMap::new());
    let dynamic_app = build_router(dynamic_state);
    let dyn_robots = dynamic_app
        .clone()
        .oneshot(
            Request::get("/robots.txt")
                .header(header::HOST, "website.altered.local.gd")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(dyn_robots.status(), StatusCode::OK);
    assert_eq!(dyn_robots.headers().get(header::VARY).unwrap(), "Host");
    let dyn_body = body_string(dyn_robots).await;
    assert!(dyn_body.contains("Sitemap: http://website.altered.local.gd/sitemap.xml"));
    assert!(!dyn_body.contains("localhost"));
}

#[tokio::test]
async fn ssr_deck_meta_skips_view_count_hashes_created_at_and_guards_private_decks() {
    use std::sync::Mutex;

    use axum::Router;
    use axum::extract::{Path, Query};
    use axum::routing::get;
    use md5::{Digest, Md5};
    use serde_json::json;

    type RecordedDeckQuery = (String, HashMap<String, String>);
    let seen_queries: Arc<Mutex<Vec<RecordedDeckQuery>>> = Arc::new(Mutex::new(Vec::new()));
    let seen_clone = Arc::clone(&seen_queries);

    let created_at = "2026-12-27T15:00:00Z";
    let expected_ver = hex::encode(Md5::digest(created_at.as_bytes()))[..10].to_string();
    assert_ne!(expected_ver, "d41d8cd98f");

    let pub_id = "01960000-0000-7000-8000-000000000001";
    let priv_id = "01960000-0000-7000-8000-000000000002";

    let mock_decks = Router::new().route(
        "/api/decks/{id}",
        get(
            move |Path(id): Path<String>, Query(q): Query<HashMap<String, String>>| {
                let seen = Arc::clone(&seen_clone);
                async move {
                    seen.lock().unwrap().push((id.clone(), q));
                    if id == priv_id {
                        axum::Json(json!({
                            "id": id,
                            "name": "Top Secret Private Deck",
                            "isPublic": false,
                            "updatedAt": null,
                            "createdAt": created_at,
                        }))
                    } else {
                        axum::Json(json!({
                            "id": id,
                            "name": "Fresh Public Axiom",
                            "isPublic": true,
                            "updatedAt": null,
                            "createdAt": created_at,
                            "stats": { "hero": { "name": "Sierra & Oddball" } },
                            "owner": { "pseudo": "Alice" },
                        }))
                    }
                }
            },
        ),
    );
    let decks_url = common::spawn_mock_server(mock_decks).await;

    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(dir.path().join("frontend/dist")).unwrap();
    std::fs::create_dir_all(dir.path().join("design-system/tokens")).unwrap();
    std::fs::create_dir_all(dir.path().join("design-system/css/components")).unwrap();
    std::fs::write(
        dir.path().join("design-system/tokens/tokens.css"),
        ":root { --ac-header-bg: #1a6fd9; --ac-color-bg-app: #f0f6ff; }\n",
    )
    .unwrap();
    std::fs::write(
        dir.path().join("frontend/dist/app-manifest.json"),
        r#"{"version":2,"base":"browser/","js":["main-TEST1234.js"],"css":[],"preload":{}}"#,
    )
    .unwrap();

    let state = make_state(
        HashMap::from([
            (
                "AC_STATIC_DIR".into(),
                dir.path().to_string_lossy().into_owned(),
            ),
            ("SITE_URL".into(), "https://altered.re".into()),
            ("DECKS_API_URL".into(), decks_url),
        ]),
        HashMap::new(),
    );
    let app = build_router(state);

    // 1. Newly created public deck: SSR passes trackView=false and hashes createdAt (not empty string)
    let pub_resp = app
        .clone()
        .oneshot(
            Request::get(format!("/pages/decks/{pub_id}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(pub_resp.status(), StatusCode::OK);
    let pub_html = body_string(pub_resp).await;
    assert!(pub_html.contains("Fresh Public Axiom"));
    assert!(
        pub_html.contains(&format!("/api/cards/deck-image?id={pub_id}&amp;lang=en&amp;v={expected_ver}")),
        "expected og:image with createdAt hash v={expected_ver}, got:\n{pub_html}"
    );
    assert!(!pub_html.contains("v=d41d8cd98f"));

    // 2. Private deck (defense-in-depth): SSR returns generic page without leaking private deck name
    let priv_resp = app
        .clone()
        .oneshot(
            Request::get(format!("/pages/decks/{priv_id}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(priv_resp.status(), StatusCode::OK);
    let priv_html = body_string(priv_resp).await;
    assert!(
        !priv_html.contains("Top Secret Private Deck"),
        "private deck name must never leak into SSR HTML"
    );

    // 3. oEmbed preview fetch also passes trackView=false
    let oembed_resp = app
        .clone()
        .oneshot(
            Request::get(format!("/api/cards/deck-oembed?id={pub_id}&lang=en"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(oembed_resp.status(), StatusCode::OK);

    // Every DeckApi fetch made by SSR / oEmbed must include trackView=false
    let queries = seen_queries.lock().unwrap();
    assert_eq!(queries.len(), 3, "expected 3 DeckApi calls: {queries:?}");
    for (id, q) in queries.iter() {
        assert_eq!(
            q.get("trackView").map(String::as_str),
            Some("false"),
            "DeckApi call for {id} must pass trackView=false, got {q:?}"
        );
    }
}
