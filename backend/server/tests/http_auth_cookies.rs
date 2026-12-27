mod common;

use std::collections::HashMap;
use std::sync::Arc;

use axum::body::Body;
use axum::http::{Method, Request, StatusCode, header};
use serde_json::Value;
use tower::ServiceExt;

use alteredcore_server::auth::session::{SessionData, SessionStore, unix_now};
use alteredcore_server::build_router;
use common::{body_string, extract_set_cookie, make_state};

#[tokio::test]
async fn site_bootstrap_csrf_lang_and_logout_flow() {
    let state = make_state(HashMap::new(), HashMap::new());
    let cookie_name = state.config.session_cookie_name();
    let app = build_router(state);

    // 1. Bootstrap creates session + CSRF token
    let boot = app
        .clone()
        .oneshot(
            Request::get("/api/v1/site/bootstrap")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(boot.status(), StatusCode::OK);
    let sess_tok = extract_set_cookie(&boot, &cookie_name).expect("session cookie set");
    let boot_json: Value = serde_json::from_str(&body_string(boot).await).unwrap();
    let csrf = boot_json["csrf"].as_str().unwrap().to_string();
    assert_eq!(csrf.len(), 64);

    // 2. POST /api/v1/site/lang without CSRF -> 403
    let bad_lang = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/site/lang")
                .header(header::COOKIE, format!("{cookie_name}={sess_tok}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"lang":"fr"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(bad_lang.status(), StatusCode::FORBIDDEN);

    // 3. POST /api/v1/site/lang with valid CSRF -> 200 & updates session
    let ok_lang = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/site/lang")
                .header(header::COOKIE, format!("{cookie_name}={sess_tok}"))
                .header("x-csrf-token", &csrf)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"lang":"fr"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(ok_lang.status(), StatusCode::OK);
    let lang_json: Value = serde_json::from_str(&body_string(ok_lang).await).unwrap();
    assert_eq!(lang_json["ok"], true);
    assert_eq!(lang_json["lang"], "fr");
    assert_eq!(lang_json["uiLang"], "fr");

    // 4. POST /auth/local-logout with valid CSRF destroys session and sets ac_global_logout
    let logout = app
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/auth/local-logout")
                .header(header::ACCEPT, "application/json")
                .header(header::COOKIE, format!("{cookie_name}={sess_tok}"))
                .header("x-csrf-token", &csrf)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(logout.status(), StatusCode::OK);
    assert!(extract_set_cookie(&logout, "ac_global_logout").is_some());
}

#[tokio::test]
async fn keycloak_login_state_and_open_redirect_protection() {
    let state = make_state(
        HashMap::from([
            ("KC_URL".into(), "https://auth.altered.local.gd".into()),
            ("KC_REALM".into(), "players".into()),
            ("KC_CLIENT_ID".into(), "main-site".into()),
            ("KC_CLIENT_SECRET".into(), "dev-secret".into()),
            ("KC_SCOPES".into(), "openid profile email".into()),
            ("SITE_URL".into(), "https://website.altered.local.gd".into()),
        ]),
        HashMap::new(),
    );
    let cookie_name = state.config.session_cookie_name();
    let app = build_router(state);

    let login = app
        .clone()
        .oneshot(
            Request::get("/auth/keycloak-login?return=//evil.example/phish")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(login.status(), StatusCode::FOUND);
    let loc = login.headers().get(header::LOCATION).unwrap().to_str().unwrap();
    assert!(loc.starts_with(
        "https://auth.altered.local.gd/realms/players/protocol/openid-connect/auth?"
    ));
    assert!(loc.contains(
        "redirect_uri=https%3A%2F%2Fwebsite.altered.local.gd%2Fauth%2Fkeycloak-callback.php"
    ));
    let sess_tok = extract_set_cookie(&login, &cookie_name).unwrap();

    // Callback with wrong state must fail cleanly with allowlisted invalid_state
    let bad_cb = app
        .oneshot(
            Request::get("/auth/keycloak-callback.php?state=wrong&code=abc")
                .header(header::COOKIE, format!("{cookie_name}={sess_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(bad_cb.status(), StatusCode::FOUND);
    assert_eq!(
        bad_cb.headers().get(header::LOCATION).unwrap(),
        "/pages/login?kc_error=invalid_state"
    );
}

#[tokio::test]
async fn admin_session_rbac_and_service_proxy_security() {
    let state = make_state(
        HashMap::from([
            ("KC_URL".into(), "https://auth.altered.local.gd".into()),
            ("DECKS_API_URL".into(), "http://decks.internal".into()),
        ]),
        HashMap::new(),
    );
    let cookie_name = state.config.session_cookie_name();

    // Seed an active Super Admin session directly in the in-memory SessionStore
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

    let app = build_router(Arc::clone(&state));

    // Guest hits /admin/ in Keycloak mode -> 302 directly to /auth/keycloak-login?return=%2Fadmin%2F
    let kc_guest_admin = app
        .clone()
        .oneshot(Request::get("/admin/").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(kc_guest_admin.status(), StatusCode::FOUND);
    assert_eq!(
        kc_guest_admin.headers().get(header::LOCATION).unwrap(),
        "/auth/keycloak-login?return=%2Fadmin%2F"
    );

    // Guest hits /api/v1/admin/session -> 401
    let anon_admin = app
        .clone()
        .oneshot(
            Request::get("/api/v1/admin/session")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(anon_admin.status(), StatusCode::UNAUTHORIZED);

    // Super Admin hits /api/v1/admin/session -> 200 with full effective sections
    let sa_resp = app
        .clone()
        .oneshot(
            Request::get("/api/v1/admin/session")
                .header(header::COOKIE, format!("{cookie_name}={admin_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(sa_resp.status(), StatusCode::OK);
    let sa_json: Value = serde_json::from_str(&body_string(sa_resp).await).unwrap();
    assert_eq!(sa_json["isTrueSuperAdmin"], true);
    assert_eq!(sa_json["effective"]["canAccessAdmin"], true);
    assert_eq!(sa_json["preview"]["enabled"], true);

    // Service proxy security checks
    let bad_path = app
        .clone()
        .oneshot(
            Request::get("/api/v1/services/decks/api/admin/users")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(bad_path.status(), StatusCode::BAD_REQUEST);
    assert!(
        bad_path
            .headers()
            .get(header::CONTENT_SECURITY_POLICY)
            .unwrap()
            .to_str()
            .unwrap()
            .contains("sandbox")
    );

    let guest_post = app
        .clone()
        .oneshot(
            Request::post("/api/v1/services/decks/api/decks")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(guest_post.status(), StatusCode::FORBIDDEN);

    // Guest GET on non-public route (user's own deck list `api/decks`) fails closed with 401
    let guest_private = app
        .oneshot(
            Request::get("/api/v1/services/decks/api/decks")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(guest_private.status(), StatusCode::UNAUTHORIZED);
    assert_eq!(
        guest_private.headers().get("x-ac-auth-state").unwrap(),
        "unauthenticated"
    );
}

#[tokio::test]
async fn base_url_subdirectory_nesting_and_auth_guards() {
    let state = make_state(
        HashMap::from([("BASE_URL".into(), "/altered".into())]),
        HashMap::new(),
    );
    let cookie_name = state.config.session_cookie_name();
    let app = build_router(Arc::clone(&state));

    // Root /healthz/live stays reachable even under BASE_URL=/altered
    let root_live = app
        .clone()
        .oneshot(Request::get("/healthz/live").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(root_live.status(), StatusCode::OK);

    // Subdirectory bootstrap & CSRF work under /altered
    let boot = app
        .clone()
        .oneshot(
            Request::get("/altered/api/v1/site/bootstrap")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(boot.status(), StatusCode::OK);
    let sess_tok = extract_set_cookie(&boot, &cookie_name).expect("session cookie set");
    let boot_json: Value = serde_json::from_str(&body_string(boot).await).unwrap();
    let csrf = boot_json["csrf"].as_str().unwrap().to_string();

    // Legacy .php redirect respects BASE_URL
    let legacy = app
        .clone()
        .oneshot(
            Request::get("/altered/pages/tr-card.php?ref=ALT_CORE_B_AX_01_C")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(legacy.status(), StatusCode::MOVED_PERMANENTLY);
    assert_eq!(
        legacy.headers().get(header::LOCATION).unwrap(),
        "/altered/pages/card?ref=ALT_CORE_B_AX_01_C"
    );

    // Local login rejects GET (405 JSON) and empty credentials (422 JSON with valid CSRF)
    let get_login = app
        .clone()
        .oneshot(
            Request::get("/altered/auth/local-login")
                .header(header::ACCEPT, "application/json")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(get_login.status(), StatusCode::METHOD_NOT_ALLOWED);

    let empty_login = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/altered/auth/local-login")
                .header(header::ACCEPT, "application/json")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::COOKIE, format!("{cookie_name}={sess_tok}"))
                .header("x-csrf-token", &csrf)
                .body(Body::from(r#"{"identifier":"","password":""}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(empty_login.status(), StatusCode::UNPROCESSABLE_ENTITY);

    // Admin preview endpoint enforces CSRF before clearing preview
    let admin_tok = SessionStore::generate_token();
    let mut admin_sess = SessionData {
        user_id: Some(1),
        admin_logged_in: true,
        admin_logged_in_at: unix_now(),
        admin_username: Some("admin".into()),
        sa_preview_group_id: Some(2),
        ..Default::default()
    };
    let admin_csrf = admin_sess.ensure_csrf_token();
    state
        .sessions
        .save(&admin_tok, &admin_sess, unix_now() + 3600)
        .await
        .unwrap();

    let no_csrf_preview = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/altered/api/v1/admin/session/preview")
                .header(header::COOKIE, format!("{cookie_name}={admin_tok}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"groupId":null}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(no_csrf_preview.status(), StatusCode::FORBIDDEN);

    let clear_preview = app
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/altered/api/v1/admin/session/preview")
                .header(header::COOKIE, format!("{cookie_name}={admin_tok}"))
                .header("x-csrf-token", &admin_csrf)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"groupId":null}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(clear_preview.status(), StatusCode::OK);
    let cleared_json: Value = serde_json::from_str(&body_string(clear_preview).await).unwrap();
    assert_eq!(cleared_json["isTrueSuperAdmin"], true);
    assert!(cleared_json["preview"]["activeGroupId"].is_null());
}

#[tokio::test]
async fn anonymous_get_is_lazy_and_does_not_persist_session_or_cookie() {
    let state = make_state(HashMap::new(), HashMap::new());
    let app = build_router(Arc::clone(&state));
    let cookie_name = state.config.session_cookie_name();

    // Anonymous cookieless GET with Accept-Language must not create a session row or Set-Cookie
    let anon = app
        .clone()
        .oneshot(
            Request::get("/api/v1/site/home")
                .header(header::ACCEPT_LANGUAGE, "fr-FR,fr;q=0.9")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(anon.status(), StatusCode::OK);
    assert!(
        extract_set_cookie(&anon, &cookie_name).is_none(),
        "anonymous GET must not emit session Set-Cookie"
    );
    let SessionStore::Memory(ref map) = state.sessions else {
        panic!("expected in-memory store");
    };
    assert_eq!(
        map.read().await.len(),
        0,
        "anonymous GET must not persist a session row"
    );

    // Explicit ?lang=fr DOES persist the preference and emits Set-Cookie
    let lang_req = app
        .clone()
        .oneshot(
            Request::get("/api/v1/site/home?lang=fr")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(lang_req.status(), StatusCode::OK);
    assert!(extract_set_cookie(&lang_req, &cookie_name).is_some());
    assert_eq!(map.read().await.len(), 1);

    // Bootstrap (CSRF issuance) persists and emits Set-Cookie
    let boot = app
        .oneshot(
            Request::get("/api/v1/site/bootstrap")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(boot.status(), StatusCode::OK);
    assert!(extract_set_cookie(&boot, &cookie_name).is_some());
    assert_eq!(map.read().await.len(), 2);
}

#[tokio::test]
async fn lang_explicit_flag_distinguishes_guest_vs_authenticated_choices() {
    let state = make_state(HashMap::new(), HashMap::new());
    let cookie_name = state.config.session_cookie_name();
    let app = build_router(Arc::clone(&state));
    let now = unix_now();

    // 1. Guest ?lang=fr marks session.lang_explicit = true
    let guest_q = app
        .clone()
        .oneshot(
            Request::get("/api/v1/site/home?lang=fr")
                .header(header::ACCEPT_LANGUAGE, "en-US,en;q=0.9")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(guest_q.status(), StatusCode::OK);
    let guest_tok = extract_set_cookie(&guest_q, &cookie_name).expect("guest session cookie");
    let loaded = state.sessions.load(&guest_tok, now).await.expect("guest session saved");
    assert_eq!(loaded.lang.as_deref(), Some("fr"));
    assert!(loaded.lang_explicit);

    // 2. Guest POST /api/v1/site/lang keeps lang_explicit = true
    let boot = app
        .clone()
        .oneshot(
            Request::get("/api/v1/site/bootstrap")
                .header(header::COOKIE, format!("{cookie_name}={guest_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let boot_json: Value = serde_json::from_str(&body_string(boot).await).unwrap();
    let csrf = boot_json["csrf"].as_str().unwrap().to_string();

    let guest_post = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/site/lang")
                .header(header::COOKIE, format!("{cookie_name}={guest_tok}"))
                .header("x-csrf-token", &csrf)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"lang":"de"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(guest_post.status(), StatusCode::OK);
    let loaded = state.sessions.load(&guest_tok, now).await.expect("guest session updated");
    assert_eq!(loaded.lang.as_deref(), Some("de"));
    assert!(loaded.lang_explicit);

    // 3. Authenticated user POST /api/v1/site/lang and ?lang= clear lang_explicit
    let user_tok = SessionStore::generate_token();
    let mut user_sess = SessionData {
        user_id: Some(7),
        local_logged_in: true,
        local_logged_in_at: now,
        local_username: Some("player7".into()),
        lang: Some("fr".into()),
        lang_explicit: true,
        ..Default::default()
    };
    let user_csrf = user_sess.ensure_csrf_token();
    state.sessions.save(&user_tok, &user_sess, now + 3600).await.unwrap();

    let auth_post = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/site/lang")
                .header(header::COOKIE, format!("{cookie_name}={user_tok}"))
                .header("x-csrf-token", &user_csrf)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"lang":"es"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(auth_post.status(), StatusCode::OK);
    let loaded = state.sessions.load(&user_tok, now).await.expect("user session updated");
    assert_eq!(loaded.lang.as_deref(), Some("es"));
    assert!(!loaded.lang_explicit);

    let auth_q = app
        .oneshot(
            Request::get("/api/v1/site/home?lang=it")
                .header(header::COOKIE, format!("{cookie_name}={user_tok}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(auth_q.status(), StatusCode::OK);
    let loaded = state.sessions.load(&user_tok, now).await.expect("user session updated via query");
    assert_eq!(loaded.lang.as_deref(), Some("it"));
    assert!(!loaded.lang_explicit);
}
