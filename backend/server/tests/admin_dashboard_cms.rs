mod common;

use std::collections::HashMap;

use axum::body::Body;
use axum::http::{Method, Request, StatusCode, header};
use serde_json::json;
use tower::ServiceExt;

use alteredcore_server::auth::session::{SessionData, SessionStore, unix_now};
use common::{TestHarness, assert_admin_security_headers, make_test_png, read_json};

#[tokio::test]
async fn admin_auth_csrf_and_session_contract() {
    let h = TestHarness::new(HashMap::new(), HashMap::new()).await;

    // 1. Unauthenticated -> 401 + security headers
    let unauth = h
        .app
        .clone()
        .oneshot(
            Request::get("/api/v1/admin/session")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(unauth.status(), StatusCode::UNAUTHORIZED);
    assert_admin_security_headers(&unauth);
    let body = read_json(unauth).await;
    assert_eq!(body["code"], "unauthenticated");

    // 2. Authenticated non-admin -> 403 admin_access_required
    let user_tok = SessionStore::generate_token();
    let user_data = SessionData {
        local_logged_in: true,
        local_logged_in_at: unix_now(),
        local_username: Some("regular_user".into()),
        user_id: Some(42),
        ..Default::default()
    };
    h.state
        .sessions
        .save(&user_tok, &user_data, unix_now() + 3600)
        .await
        .unwrap();
    let user_cookie = format!("{}={user_tok}", h.state.config.session_cookie_name());
    let non_admin = h
        .app
        .clone()
        .oneshot(
            Request::get("/api/v1/admin/session")
                .header(header::COOKIE, &user_cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(non_admin.status(), StatusCode::FORBIDDEN);
    assert_admin_security_headers(&non_admin);
    let body = read_json(non_admin).await;
    assert_eq!(body["code"], "admin_access_required");

    // 3. Super Admin GET /api/v1/admin/session -> exact contract
    let sess = h.admin_get("/api/v1/admin/session").await;
    assert_eq!(sess.status(), StatusCode::OK);
    assert_admin_security_headers(&sess);
    let body = read_json(sess).await;
    assert_eq!(body["isTrueSuperAdmin"], true);
    assert_eq!(body["user"]["username"], "superadmin");
    assert_eq!(body["user"]["isSuperAdmin"], true);
    assert_eq!(body["effective"]["canAccessAdmin"], true);
    assert_eq!(body["effective"]["canDelete"], true);
    assert_eq!(body["flags"]["listmonkEnabled"], false);
    assert_eq!(body["flags"]["listmonkUrl"], "");
    assert_eq!(body["flags"]["translateEnabled"], false);
    assert!(body["activeFeatures"].is_array());
    assert!(body["featureAdminSections"].is_array());

    // 4. Mutation without CSRF token -> 403 csrf_invalid
    let no_csrf = h
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PUT)
                .uri("/api/v1/admin/maintenance")
                .header(header::COOKIE, &h.session_cookie)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"enabled":true}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(no_csrf.status(), StatusCode::FORBIDDEN);
    assert_admin_security_headers(&no_csrf);
    assert_eq!(read_json(no_csrf).await["code"], "csrf_invalid");

    // 5. Mutation with wrong CSRF token -> 403 csrf_invalid
    let wrong_csrf = h
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PUT)
                .uri("/api/v1/admin/maintenance")
                .header(header::COOKIE, &h.session_cookie)
                .header("x-csrf-token", "0000000000000000")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"enabled":true}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(wrong_csrf.status(), StatusCode::FORBIDDEN);
    assert_eq!(read_json(wrong_csrf).await["code"], "csrf_invalid");

    // 6. Malformed JSON -> 400 invalid_json
    let bad_json = h
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PUT)
                .uri("/api/v1/admin/maintenance")
                .header(header::COOKIE, &h.session_cookie)
                .header("x-csrf-token", &h.csrf_token)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from("{not valid json"))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(bad_json.status(), StatusCode::BAD_REQUEST);
    assert_eq!(read_json(bad_json).await["code"], "invalid_json");

    // 7. Oversized JSON (> 1 MiB) -> 413 body_too_large
    let huge = vec![b' '; 1_048_577];
    let too_big = h
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PUT)
                .uri("/api/v1/admin/maintenance")
                .header(header::COOKIE, &h.session_cookie)
                .header("x-csrf-token", &h.csrf_token)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(huge))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(too_big.status(), StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(read_json(too_big).await["code"], "body_too_large");
}

#[tokio::test]
async fn admin_dashboard_cms_sanitization_and_code_page_block() {
    let h = TestHarness::new(HashMap::new(), HashMap::new()).await;

    // Dashboard returns 30-day zero-filled chart
    let dash = h.admin_get("/api/v1/admin/dashboard").await;
    assert_eq!(dash.status(), StatusCode::OK);
    let body = read_json(dash).await;
    assert_eq!(body["chart"].as_array().unwrap().len(), 30);
    assert!(body["counts"].is_object());
    assert!(body["visits"].is_object());
    assert!(body["pending"].is_object());

    // Homepage PUT sanitizes XSS scripts/handlers/javascript: links
    let save_hp = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/homepage",
            json!({
                "contentEn": "<p onclick=\"alert(1)\">Hello <strong>world</strong></p><script>evil()</script><a href=\"javascript:alert(2)\">bad</a>",
                "contentFr": "<p>Bonjour</p><iframe src=\"javascript:evil()\"></iframe>"
            }),
        )
        .await;
    assert_eq!(save_hp.status(), StatusCode::OK);
    let hp = read_json(save_hp).await;
    let en = hp["contentEn"].as_str().unwrap();
    assert!(en.contains("<strong>world</strong>"));
    assert!(!en.contains("<script"));
    assert!(!en.contains("onclick"));
    assert!(!en.contains("javascript:"));

    // Privacy GET/PUT sanitizes XSS
    let save_priv = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/privacy",
            json!({
                "contentEn": "<p>Privacy</p><img src=x onerror=alert(1)>",
                "contentFr": "<p>Confidentialite</p>"
            }),
        )
        .await;
    assert_eq!(save_priv.status(), StatusCode::OK);
    let priv_body = read_json(save_priv).await;
    assert!(!priv_body["contentEn"].as_str().unwrap().contains("onerror"));

    // POST /api/v1/admin/pages with type="code" -> permanently 403 code_pages_removed
    let code_page = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/pages",
            json!({
                "slug": "hack",
                "type": "code",
                "titleEn": "Hack",
                "titleFr": "Hack",
                "filePath": "/etc/passwd"
            }),
        )
        .await;
    assert_eq!(code_page.status(), StatusCode::FORBIDDEN);
    assert_eq!(read_json(code_page).await["code"], "code_pages_removed");

    // Feature page visibility toggle + unknown slug 404
    let toggle1 = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/pages/feature-visibility",
            json!({ "slug": "cards" }),
        )
        .await;
    assert_eq!(toggle1.status(), StatusCode::OK);
    assert_eq!(read_json(toggle1).await["hidden"], true);

    let toggle2 = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/pages/feature-visibility",
            json!({ "slug": "cards" }),
        )
        .await;
    assert_eq!(toggle2.status(), StatusCode::OK);
    assert_eq!(read_json(toggle2).await["hidden"], false);

    let unknown = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/pages/feature-visibility",
            json!({ "slug": "no-such-feature-page" }),
        )
        .await;
    assert_eq!(unknown.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn admin_chrome_settings_logo_footer_maintenance_and_shortcodes() {
    let h = TestHarness::new(HashMap::new(), HashMap::new()).await;

    // Settings GET/PUT + OG image validation (including protocol-relative `//` rejection & length limits)
    for bad_og in ["../etc/passwd", "//evil.com/x.png", "///evil.com/x.png", "javascript:alert(1)"] {
        let bad_og_resp = h
            .admin_json_req(
                Method::PUT,
                "/api/v1/admin/settings",
                json!({
                    "siteName": "AlteredCore",
                    "ogImage": bad_og
                }),
            )
            .await;
        assert_eq!(
            bad_og_resp.status(),
            StatusCode::BAD_REQUEST,
            "expected 400 for ogImage={bad_og}"
        );
        assert_eq!(read_json(bad_og_resp).await["code"], "validation_error");
    }

    let overlong_site_name = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/settings",
            json!({ "siteName": "A".repeat(260) }),
        )
        .await;
    assert_eq!(overlong_site_name.status(), StatusCode::BAD_REQUEST);
    assert_eq!(read_json(overlong_site_name).await["code"], "validation_error");

    let overlong_maint = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/maintenance",
            json!({ "enabled": false, "textEn": "x".repeat(70_000) }),
        )
        .await;
    assert_eq!(overlong_maint.status(), StatusCode::BAD_REQUEST);
    assert_eq!(read_json(overlong_maint).await["code"], "validation_error");

    let overlong_tagline = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/footer/tagline",
            json!({ "en": "x".repeat(70_000), "fr": "ok" }),
        )
        .await;
    assert_eq!(overlong_tagline.status(), StatusCode::BAD_REQUEST);
    assert_eq!(read_json(overlong_tagline).await["code"], "validation_error");

    let ok_set = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/settings",
            json!({
                "siteName": "AlteredCore Re:Union",
                "metaDescEn": "Community portal",
                "metaDescFr": "Portail communautaire",
                "ogImage": ""
            }),
        )
        .await;
    assert_eq!(ok_set.status(), StatusCode::OK);
    let get_set = read_json(h.admin_get("/api/v1/admin/settings").await).await;
    assert_eq!(get_set["siteName"], "AlteredCore Re:Union");

    // Logo PUT/GET/DELETE with real uploaded logo
    let logo_dir = h.state.config.uploads_dir.join("logo");
    std::fs::create_dir_all(&logo_dir).unwrap();
    std::fs::write(logo_dir.join("site.png"), make_test_png(16, 16)).unwrap();

    let bad_logo = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/logo",
            json!({ "logoPath": "uploads/other/site.png" }),
        )
        .await;
    assert_eq!(bad_logo.status(), StatusCode::BAD_REQUEST);

    let ok_logo = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/logo",
            json!({ "logoPath": "uploads/logo/site.png" }),
        )
        .await;
    assert_eq!(ok_logo.status(), StatusCode::OK);
    assert_eq!(read_json(ok_logo).await["logoPath"], "uploads/logo/site.png");

    let del_logo = h.admin_delete("/api/v1/admin/logo").await;
    assert_eq!(del_logo.status(), StatusCode::OK);
    assert!(!logo_dir.join("site.png").exists());

    // Footer tagline, legal, column titles, column content (with XSS sanitize)
    let f_tag = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/footer/tagline",
            json!({ "en": "EN Tag", "fr": "FR Tag" }),
        )
        .await;
    assert_eq!(f_tag.status(), StatusCode::OK);

    let f_col = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/footer/columns/content",
            json!({
                "columns": [
                    {
                        "num": 1,
                        "contentEn": "<p>Safe</p><script>bad()</script>",
                        "contentFr": "<p>Sur</p>"
                    }
                ]
            }),
        )
        .await;
    assert_eq!(f_col.status(), StatusCode::OK);
    let f_get = read_json(h.admin_get("/api/v1/admin/footer").await).await;
    assert_eq!(f_get["tagline"]["en"], "EN Tag");
    let col1_en = f_get["columns"][0]["contentEn"].as_str().unwrap();
    assert!(col1_en.contains("Safe"));
    assert!(!col1_en.contains("<script"));

    // Maintenance GET/PUT
    let m_put = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/maintenance",
            json!({
                "enabled": true,
                "titleEn": "Scheduled Maintenance",
                "titleFr": "Maintenance prevue",
                "textEn": "Back soon!",
                "textFr": "De retour bientot!"
            }),
        )
        .await;
    assert_eq!(m_put.status(), StatusCode::OK);
    let m_body = read_json(m_put).await;
    assert_eq!(m_body["enabled"], true);
    assert_eq!(m_body["titleEn"], "Scheduled Maintenance");
    assert_eq!(m_body["textEn"], "Back soon!");

    // Shortcodes full CRUD -> persisted atomically to data/tinymce_shortcodes.json
    let sc_create = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/shortcodes",
            json!({
                "tag": "callout",
                "label": "Callout Box",
                "description": "Highlighted note",
                "mceIcon": "info",
                "params": [
                    { "name": "title", "type": "input", "label": "Title", "required": true }
                ]
            }),
        )
        .await;
    assert_eq!(sc_create.status(), StatusCode::CREATED);
    let sc_item = read_json(sc_create).await;
    assert_eq!(sc_item["item"]["tag"], "callout");
    assert_eq!(sc_item["item"]["buttonId"], "altered_callout");

    // Duplicate tag -> 409 duplicate_tag
    let sc_dup = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/shortcodes",
            json!({ "tag": "callout", "label": "Duplicate" }),
        )
        .await;
    assert_eq!(sc_dup.status(), StatusCode::CONFLICT);
    assert_eq!(read_json(sc_dup).await["code"], "duplicate_tag");

    // Update + GET + DELETE
    let sc_upd = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/shortcodes/callout",
            json!({ "label": "Updated Callout" }),
        )
        .await;
    assert_eq!(sc_upd.status(), StatusCode::OK);
    assert_eq!(
        read_json(h.admin_get("/api/v1/admin/shortcodes/callout").await).await["item"]["label"],
        "Updated Callout"
    );

    let sc_del = h.admin_delete("/api/v1/admin/shortcodes/callout").await;
    assert_eq!(sc_del.status(), StatusCode::OK);
    assert_eq!(
        h.admin_get("/api/v1/admin/shortcodes/callout")
            .await
            .status(),
        StatusCode::NOT_FOUND
    );
}
